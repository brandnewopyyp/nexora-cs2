import crypto from 'node:crypto';
import type { Express } from 'express';
import { z } from 'zod';
import { AuthenticatedRequest, hasMinimumRole, requireAuth } from './auth.ts';
import { execute, queryAll, queryOne, withTransaction } from './db.ts';
import { getAllRanks, resolveRankForElo } from './elo.ts';
import { asyncHandler } from './http.ts';
import { emitNotificationToUser, publishRealtimeEvent, setUserPresence } from './realtime.ts';

export const COMPETITIVE_MAP_POOL = [
  'de_mirage',
  'de_inferno',
  'de_dust2',
  'de_nuke',
  'de_overpass',
  'de_anubis',
  'de_ancient',
];

export async function getHydratedMatchLobby(lobbyId: string, viewerId?: string | null) {
  const lobby = await queryOne<Record<string, unknown>>('SELECT * FROM match_lobbies WHERE id = $1', [lobbyId]);
  if (!lobby) return null;

  const ranks = await getAllRanks();
  const playerRows = await queryAll<Record<string, unknown>>(
    `SELECT mlp.*, u.display_name, u.avatar_url, u.avatar_frame
     FROM match_lobby_players mlp
     JOIN users u ON u.id = mlp.user_id
     WHERE mlp.lobby_id = $1
     ORDER BY mlp.team ASC, mlp.elo_at_start DESC`,
    [lobbyId]
  );

  const voteRows = await queryAll<{ map_name: string; action: string }>(
    'SELECT map_name, action FROM map_votes WHERE lobby_id = $1 ORDER BY created_at ASC',
    [lobbyId]
  );

  const matchId = lobby.match_id ? String(lobby.match_id) : null;
  let scoreCt = 0;
  let scoreT = 0;
  const mpStatsByUser = new Map<string, Record<string, unknown>>();
  if (matchId) {
    const mRow = await queryOne<{ score_ct: number; score_t: number }>(
      'SELECT score_ct, score_t FROM matches WHERE id = $1',
      [matchId]
    );
    if (mRow) {
      scoreCt = Number(mRow.score_ct || 0);
      scoreT = Number(mRow.score_t || 0);
    }
    const mpRows = await queryAll<Record<string, unknown>>(
      'SELECT user_id, kills, deaths, assists, adr, hs_percent, elo_delta FROM match_players WHERE match_id = $1',
      [matchId]
    );
    mpRows.forEach((r) => mpStatsByUser.set(String(r.user_id), r));
  }

  const isParticipant = Boolean(viewerId && playerRows.some((p) => String(p.user_id) === viewerId));
  const spectatorDelaySec = Number(lobby.spectator_delay_sec || 30);
  const cutoffIso = new Date(Date.now() - spectatorDelaySec * 1000).toISOString();

  const liveEventRows = matchId
    ? isParticipant
      ? await queryAll<Record<string, unknown>>(
          'SELECT * FROM live_match_events WHERE match_id = $1 ORDER BY created_at DESC LIMIT 40',
          [matchId]
        )
      : await queryAll<Record<string, unknown>>(
          'SELECT * FROM live_match_events WHERE match_id = $1 AND created_at <= $2 ORDER BY created_at DESC LIMIT 40',
          [matchId, cutoffIso]
        )
    : [];

  return {
    id: lobbyId,
    queueId: lobby.queue_id ? String(lobby.queue_id) : null,
    matchId,
    mode: String(lobby.mode),
    region: String(lobby.region),
    status: String(lobby.status),
    mapPool: JSON.parse(String(lobby.map_pool_json || '[]')),
    bannedMaps: voteRows.filter((v) => v.action === 'ban').map((v) => v.map_name),
    selectedMap: lobby.selected_map ? String(lobby.selected_map) : null,
    serverId: lobby.server_id ? String(lobby.server_id) : null,
    connectAddress: lobby.connect_address ? String(lobby.connect_address) : null,
    serverConfigured: Boolean(lobby.connect_address),
    acceptDeadlineAt: lobby.accept_deadline_at ? String(lobby.accept_deadline_at) : null,
    vetoDeadlineAt: lobby.veto_deadline_at ? String(lobby.veto_deadline_at) : null,
    spectatorDelaySec,
    players: playerRows.map((p) => {
      const uid = String(p.user_id);
      const st = mpStatsByUser.get(uid);
      return {
        userId: uid,
        displayName: String(p.display_name),
        avatarUrl: String(p.avatar_url || ''),
        avatarFrame: String(p.avatar_frame || 'default'),
        team: String(p.team) === 'T' ? 'T' : 'CT',
        eloAtStart: Number(p.elo_at_start || 1000),
        rankInfo: resolveRankForElo(Number(p.elo_at_start || 1000), ranks).currentRank,
        accepted: Boolean(p.accepted),
        kills: st ? Number(st.kills || 0) : 0,
        deaths: st ? Number(st.deaths || 0) : 0,
        assists: st ? Number(st.assists || 0) : 0,
        adr: st ? Number(st.adr || 0) : 0,
        hsPercent: st ? Number(st.hs_percent || 0) : 0,
        eloDelta: st ? Number(st.elo_delta || 0) : 0,
      };
    }),
    scoreCt,
    scoreT,
    liveEvents: liveEventRows.reverse().map((e) => ({
      id: String(e.id),
      roundNumber: Number(e.round_number || 0),
      eventType: String(e.event_type),
      payload: JSON.parse(String(e.payload_json || '{}')),
      createdAt: String(e.created_at),
    })),
    createdAt: String(lobby.created_at),
  };
}

async function broadcastLobbyUpdate(lobbyId: string, eventType = 'lobby_updated') {
  const lobby = await getHydratedMatchLobby(lobbyId);
  if (!lobby) return;
  await publishRealtimeEvent(`match:${lobbyId}`, eventType, { lobby });
  for (const p of lobby.players) {
    await publishRealtimeEvent(`user:${p.userId}`, eventType, { lobby });
  }
}

async function tryAllocateLobbyFromQueue(queueId: string): Promise<string | null> {
  const queue = await queryOne<Record<string, unknown>>(
    'SELECT * FROM matchmaking_queues WHERE id = $1 AND is_enabled = 1',
    [queueId]
  );
  if (!queue) return null;

  const needed = Number(queue.max_players || 10);
  const entries = await queryAll<Record<string, unknown>>(
    "SELECT * FROM queue_entries WHERE queue_id = $1 AND status = 'queued' ORDER BY joined_at ASC LIMIT $2",
    [queueId, needed]
  );

  if (entries.length < needed) {
    return null;
  }

  const lobbyId = `lob_${crypto.randomUUID().slice(0, 10)}`;
  const now = new Date().toISOString();
  const acceptDeadline = new Date(Date.now() + 30 * 1000).toISOString();

  const sorted = [...entries].sort((a, b) => Number(b.elo_snapshot) - Number(a.elo_snapshot));

  await withTransaction(async () => {
    await execute(
      `INSERT INTO match_lobbies (id, queue_id, match_id, mode, region, status, map_pool_json, accept_deadline_at, spectator_delay_sec, created_at, updated_at)
       VALUES ($1, $2, NULL, $3, $4, 'accepting', $5, $6, 30, $7, $8)`,
      [
        lobbyId,
        queueId,
        String(queue.mode),
        String(queue.region),
        JSON.stringify(COMPETITIVE_MAP_POOL),
        acceptDeadline,
        now,
        now,
      ]
    );

    for (let idx = 0; idx < sorted.length; idx++) {
      const entry = sorted[idx];
      const team = idx % 4 === 0 || idx % 4 === 3 ? 'CT' : 'T';
      await execute(
        `INSERT INTO match_lobby_players (lobby_id, user_id, team, elo_at_start, accepted)
         VALUES ($1, $2, $3, $4, 0)`,
        [lobbyId, String(entry.user_id), team, Number(entry.elo_snapshot || 1000)]
      );
      await execute('DELETE FROM queue_entries WHERE id = $1', [String(entry.id)]);
    }
  });

  for (const entry of sorted) {
    const uid = String(entry.user_id);
    await setUserPresence(uid, { status: 'in_lobby', lobbyId, activityText: `${String(queue.mode)} Ready Check` });
    await emitNotificationToUser({
      userId: uid,
      title: 'Match Found — Ready Check',
      body: `${String(queue.name)} is ready. Accept within 30s!`,
      category: 'match_found',
      actionUrl: `#/match-lobby/${lobbyId}`,
      meta: { lobbyId },
    });
  }
  await broadcastLobbyUpdate(lobbyId, 'match_found');
  return lobbyId;
}

export function registerMatchmakingRoutes(app: Express) {
  app.get(
    '/api/matchmaking/queues',
    asyncHandler(async (req: AuthenticatedRequest, res) => {
      const queues = await queryAll<Record<string, unknown>>(
        'SELECT * FROM matchmaking_queues ORDER BY team_size DESC, name ASC'
      );
      const counts = await queryAll<{ queue_id: string; c: number }>(
        "SELECT queue_id, COUNT(*)::int as c FROM queue_entries WHERE status = 'queued' GROUP BY queue_id"
      );
      const countMap = new Map(counts.map((c) => [c.queue_id, Number(c.c || 0)]));

      const myEntry = req.user
        ? await queryOne<{ queue_id: string; joined_at: string }>(
            "SELECT queue_id, joined_at FROM queue_entries WHERE user_id = $1 AND status = 'queued'",
            [req.user.id]
          )
        : undefined;

      res.json({
        queues: queues.map((q) => ({
          id: String(q.id),
          slug: String(q.slug),
          name: String(q.name),
          nameMn: String(q.name_mn),
          mode: String(q.mode),
          teamSize: Number(q.team_size),
          maxPlayers: Number(q.max_players),
          region: String(q.region),
          minElo: Number(q.min_elo),
          isEnabled: Boolean(q.is_enabled),
          queuedCount: countMap.get(String(q.id)) || 0,
        })),
        myQueue: myEntry ? { queueId: myEntry.queue_id, joinedAt: myEntry.joined_at } : null,
      });
    })
  );

  app.get(
    '/api/matchmaking/active',
    requireAuth,
    asyncHandler(async (req: AuthenticatedRequest, res) => {
      const row = await queryOne<{ id: string }>(
        `SELECT ml.id FROM match_lobbies ml
         JOIN match_lobby_players mlp ON mlp.lobby_id = ml.id
         WHERE mlp.user_id = $1 AND ml.status IN ('accepting', 'veto', 'provisioning', 'live')
         ORDER BY ml.created_at DESC LIMIT 1`,
        [req.user!.id]
      );

      res.json({
        lobby: row ? await getHydratedMatchLobby(row.id, req.user!.id) : null,
      });
    })
  );

  app.get(
    '/api/matchmaking/lobbies/:id',
    asyncHandler(async (req: AuthenticatedRequest, res) => {
      const lobby = await getHydratedMatchLobby(req.params.id, req.user?.id ?? null);
      if (!lobby) return res.status(404).json({ error: 'Match lobby not found' });
      res.json({ lobby });
    })
  );

  app.post(
    '/api/matchmaking/queue/join',
    requireAuth,
    asyncHandler(async (req: AuthenticatedRequest, res) => {
      const schema = z.object({ queueId: z.string().min(1).max(64) });
      const parsed = schema.safeParse(req.body);
      if (!parsed.success) return res.status(400).json({ error: 'Invalid queueId' });

      const queue = await queryOne<Record<string, unknown>>('SELECT * FROM matchmaking_queues WHERE id = $1', [
        parsed.data.queueId,
      ]);
      if (!queue || !queue.is_enabled) return res.status(404).json({ error: 'Matchmaking queue unavailable' });

      const partyMem = await queryOne<{ party_id: string }>('SELECT party_id FROM party_members WHERE user_id = $1', [
        req.user!.id,
      ]);
      let userIds = [req.user!.id];
      let partyId: string | null = null;

      if (partyMem) {
        const party = await queryOne<Record<string, unknown>>('SELECT * FROM parties WHERE id = $1', [
          partyMem.party_id,
        ]);
        if (!party || String(party.leader_id) !== req.user!.id) {
          return res.status(403).json({ error: 'Only the party leader can start matchmaking queue' });
        }
        const members = await queryAll<{ user_id: string; is_ready: number }>(
          'SELECT user_id, is_ready FROM party_members WHERE party_id = $1',
          [partyMem.party_id]
        );
        if (members.length > Number(queue.team_size || 5)) {
          return res.status(400).json({ error: `Party exceeds queue team size (${queue.team_size})` });
        }
        const unready = members.filter((m) => m.user_id !== req.user!.id && !m.is_ready);
        if (unready.length > 0) {
          return res.status(400).json({ error: 'All party members must toggle Ready before queuing' });
        }
        userIds = members.map((m) => m.user_id);
        partyId = partyMem.party_id;
      }

      const now = new Date().toISOString();
      await withTransaction(async () => {
        for (const uid of userIds) {
          const uRow = await queryOne<{ elo: number }>('SELECT elo FROM users WHERE id = $1', [uid]);
          await execute('DELETE FROM queue_entries WHERE user_id = $1', [uid]);
          await execute(
            `INSERT INTO queue_entries (id, queue_id, user_id, party_id, elo_snapshot, region, status, joined_at)
             VALUES ($1, $2, $3, $4, $5, $6, 'queued', $7)`,
            [
              `qe_${crypto.randomUUID().slice(0, 10)}`,
              parsed.data.queueId,
              uid,
              partyId,
              Number(uRow?.elo || 1000),
              String(queue.region),
              now,
            ]
          );
        }
        if (partyId) {
          await execute("UPDATE parties SET status = 'queuing', updated_at = $1 WHERE id = $2", [now, partyId]);
        }
      });

      const lobbyId = await tryAllocateLobbyFromQueue(parsed.data.queueId);
      await publishRealtimeEvent('global', 'queue_updated', { queueId: parsed.data.queueId });
      res.json({ ok: true, matchedLobbyId: lobbyId });
    })
  );

  app.post(
    '/api/matchmaking/queue/leave',
    requireAuth,
    asyncHandler(async (req: AuthenticatedRequest, res) => {
      const partyMem = await queryOne<{ party_id: string }>('SELECT party_id FROM party_members WHERE user_id = $1', [
        req.user!.id,
      ]);

      if (partyMem) {
        const party = await queryOne<{ leader_id: string }>('SELECT leader_id FROM parties WHERE id = $1', [
          partyMem.party_id,
        ]);
        if (party && party.leader_id === req.user!.id) {
          await execute('DELETE FROM queue_entries WHERE party_id = $1', [partyMem.party_id]);
          await execute("UPDATE parties SET status = 'idle', updated_at = $1 WHERE id = $2", [
            new Date().toISOString(),
            partyMem.party_id,
          ]);
        } else {
          await execute('DELETE FROM queue_entries WHERE user_id = $1', [req.user!.id]);
        }
      } else {
        await execute('DELETE FROM queue_entries WHERE user_id = $1', [req.user!.id]);
      }
      await publishRealtimeEvent('global', 'queue_updated', {});
      res.json({ ok: true });
    })
  );

  app.post(
    '/api/matchmaking/scrim',
    requireAuth,
    asyncHandler(async (req: AuthenticatedRequest, res) => {
      const schema = z.object({
        opponentUserIds: z.array(z.string().min(1)).max(5).optional(),
        mode: z.string().min(2).max(40).default('Custom Scrim'),
        region: z.string().default('MN-UB'),
      });
      const parsed = schema.safeParse(req.body || {});
      if (!parsed.success) return res.status(400).json({ error: 'Invalid scrim configuration' });

      const partyMem = await queryOne<{ party_id: string }>('SELECT party_id FROM party_members WHERE user_id = $1', [
        req.user!.id,
      ]);
      const ctUsers = partyMem
        ? (await queryAll<{ user_id: string }>('SELECT user_id FROM party_members WHERE party_id = $1', [
            partyMem.party_id,
          ])).map((m) => m.user_id)
        : [req.user!.id];
      const tUsers = (parsed.data.opponentUserIds || []).filter((id) => !ctUsers.includes(id));

      const lobbyId = `lob_${crypto.randomUUID().slice(0, 10)}`;
      const now = new Date().toISOString();
      const vetoDeadline = new Date(Date.now() + 90 * 1000).toISOString();

      await withTransaction(async () => {
        await execute(
          `INSERT INTO match_lobbies (id, queue_id, match_id, mode, region, status, map_pool_json, veto_deadline_at, spectator_delay_sec, created_at, updated_at)
           VALUES ($1, NULL, NULL, $2, $3, 'veto', $4, $5, 30, $6, $7)`,
          [lobbyId, parsed.data.mode, parsed.data.region, JSON.stringify(COMPETITIVE_MAP_POOL), vetoDeadline, now, now]
        );

        for (const uid of ctUsers) {
          const u = await queryOne<{ elo: number }>('SELECT elo FROM users WHERE id = $1', [uid]);
          await execute(
            'INSERT INTO match_lobby_players (lobby_id, user_id, team, elo_at_start, accepted, accepted_at) VALUES ($1, $2, $3, $4, 1, $5)',
            [lobbyId, uid, 'CT', Number(u?.elo || 1000), now]
          );
        }
        for (const uid of tUsers) {
          const u = await queryOne<{ elo: number }>('SELECT elo FROM users WHERE id = $1', [uid]);
          if (!u) continue;
          await execute(
            'INSERT INTO match_lobby_players (lobby_id, user_id, team, elo_at_start, accepted, accepted_at) VALUES ($1, $2, $3, $4, 1, $5)',
            [lobbyId, uid, 'T', Number(u.elo || 1000), now]
          );
        }
      });

      await broadcastLobbyUpdate(lobbyId, 'match_found');
      res.json({ ok: true, lobby: await getHydratedMatchLobby(lobbyId, req.user!.id) });
    })
  );

  app.post(
    '/api/matchmaking/lobbies/:id/accept',
    requireAuth,
    asyncHandler(async (req: AuthenticatedRequest, res) => {
      const lobbyId = req.params.id;
      const lobby = await queryOne<Record<string, unknown>>('SELECT * FROM match_lobbies WHERE id = $1', [lobbyId]);
      if (!lobby || String(lobby.status) !== 'accepting') {
        return res.status(400).json({ error: 'Ready check is not active for this lobby' });
      }

      const now = new Date().toISOString();
      const resUpd = await execute(
        'UPDATE match_lobby_players SET accepted = 1, accepted_at = $1 WHERE lobby_id = $2 AND user_id = $3',
        [now, lobbyId, req.user!.id]
      );
      if ((resUpd.rowCount ?? 0) === 0) return res.status(403).json({ error: 'Not a participant in this lobby' });

      const remainingRow = await queryOne<{ c: number }>(
        'SELECT COUNT(*)::int as c FROM match_lobby_players WHERE lobby_id = $1 AND accepted = 0',
        [lobbyId]
      );
      if ((remainingRow?.c ?? 0) === 0) {
        const vetoDeadline = new Date(Date.now() + 90 * 1000).toISOString();
        await execute("UPDATE match_lobbies SET status = 'veto', veto_deadline_at = $1, updated_at = $2 WHERE id = $3", [
          vetoDeadline,
          now,
          lobbyId,
        ]);
      }

      await broadcastLobbyUpdate(lobbyId, 'lobby_updated');
      res.json({ ok: true, lobby: await getHydratedMatchLobby(lobbyId, req.user!.id) });
    })
  );

  app.post(
    '/api/matchmaking/lobbies/:id/decline',
    requireAuth,
    asyncHandler(async (req: AuthenticatedRequest, res) => {
      const lobbyId = req.params.id;
      const participant = await queryOne(
        'SELECT 1 as ok FROM match_lobby_players WHERE lobby_id = $1 AND user_id = $2',
        [lobbyId, req.user!.id]
      );
      if (!participant) return res.status(403).json({ error: 'Not in this lobby' });

      const now = new Date().toISOString();
      await execute("UPDATE match_lobbies SET status = 'cancelled', updated_at = $1 WHERE id = $2", [now, lobbyId]);
      await broadcastLobbyUpdate(lobbyId, 'lobby_updated');
      res.json({ ok: true });
    })
  );

  app.post(
    '/api/matchmaking/lobbies/:id/veto',
    requireAuth,
    asyncHandler(async (req: AuthenticatedRequest, res) => {
      const schema = z.object({ mapName: z.string().min(3).max(32) });
      const parsed = schema.safeParse(req.body);
      if (!parsed.success) return res.status(400).json({ error: 'Invalid mapName' });

      const lobbyId = req.params.id;
      const lobby = await queryOne<Record<string, unknown>>('SELECT * FROM match_lobbies WHERE id = $1', [lobbyId]);
      if (!lobby || String(lobby.status) !== 'veto') {
        return res.status(400).json({ error: 'Map veto is not currently open' });
      }

      const participant = await queryOne<{ team: string }>(
        'SELECT team FROM match_lobby_players WHERE lobby_id = $1 AND user_id = $2',
        [lobbyId, req.user!.id]
      );
      if (!participant) return res.status(403).json({ error: 'Only match participants can veto maps' });

      const mapPool = JSON.parse(String(lobby.map_pool_json || '[]')) as string[];
      if (!mapPool.includes(parsed.data.mapName)) {
        return res.status(400).json({ error: 'Map is not in lobby map pool' });
      }

      const alreadyBanned = await queryAll<{ map_name: string }>(
        'SELECT map_name FROM map_votes WHERE lobby_id = $1',
        [lobbyId]
      );
      if (alreadyBanned.some((b) => b.map_name === parsed.data.mapName)) {
        return res.status(409).json({ error: 'Map has already been vetoed' });
      }

      const now = new Date().toISOString();
      await execute('INSERT INTO map_votes (lobby_id, user_id, map_name, action, created_at) VALUES ($1, $2, $3, $4, $5)', [
        lobbyId,
        req.user!.id,
        parsed.data.mapName,
        'ban',
        now,
      ]);

      const bannedSet = new Set([...alreadyBanned.map((b) => b.map_name), parsed.data.mapName]);
      const remainingMaps = mapPool.filter((m) => !bannedSet.has(m));

      if (remainingMaps.length === 1) {
        const selectedMap = remainingMaps[0];
        const onlineServer = await queryOne<{ id: string; host: string; port: number }>(
          "SELECT id, host, port FROM servers WHERE status = 'online' ORDER BY players_online ASC LIMIT 1"
        );

        const matchId = `m_${crypto.randomUUID().slice(0, 10)}`;
        const connectAddress = onlineServer ? `${onlineServer.host}:${onlineServer.port}` : null;

        await withTransaction(async () => {
          await execute(
            `INSERT INTO matches (id, server_id, map, mode, score_ct, score_t, status, started_at)
             VALUES ($1, $2, $3, $4, 0, 0, 'live', $5)`,
            [matchId, onlineServer?.id ?? null, selectedMap, String(lobby.mode), now]
          );

          const lPlayers = await queryAll<{ user_id: string; team: string }>(
            'SELECT user_id, team FROM match_lobby_players WHERE lobby_id = $1',
            [lobbyId]
          );
          for (const lp of lPlayers) {
            await execute(
              `INSERT INTO match_players (id, match_id, user_id, team, kills, deaths, assists, adr, hs_percent, elo_delta)
               VALUES ($1, $2, $3, $4, 0, 0, 0, 0, 0, 0)`,
              [crypto.randomUUID(), matchId, lp.user_id, lp.team]
            );
          }

          await execute(
            `UPDATE match_lobbies
             SET selected_map = $1, match_id = $2, server_id = $3, connect_address = $4, status = 'provisioning', updated_at = $5
             WHERE id = $6`,
            [selectedMap, matchId, onlineServer?.id ?? null, connectAddress, now, lobbyId]
          );
        });
      }

      await broadcastLobbyUpdate(lobbyId, 'lobby_updated');
      res.json({ ok: true, lobby: await getHydratedMatchLobby(lobbyId, req.user!.id) });
    })
  );

  app.post(
    '/api/matchmaking/lobbies/:id/cancel',
    requireAuth,
    asyncHandler(async (req: AuthenticatedRequest, res) => {
      const lobbyId = req.params.id;
      const isStaff = hasMinimumRole(req.user!.role, 'Moderator');
      const isMember = Boolean(
        await queryOne('SELECT 1 as ok FROM match_lobby_players WHERE lobby_id = $1 AND user_id = $2', [
          lobbyId,
          req.user!.id,
        ])
      );
      if (!isStaff && !isMember) return res.status(403).json({ error: 'Permission denied' });

      await execute("UPDATE match_lobbies SET status = 'cancelled', updated_at = $1 WHERE id = $2", [
        new Date().toISOString(),
        lobbyId,
      ]);
      await broadcastLobbyUpdate(lobbyId, 'lobby_updated');
      res.json({ ok: true });
    })
  );
}
