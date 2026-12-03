import crypto from 'node:crypto';
import type { Express } from 'express';
import { z } from 'zod';
import { AuthenticatedRequest, hasMinimumRole, requireAuth } from './auth.ts';
import { db } from './db.ts';
import { getAllRanks, resolveRankForElo } from './elo.ts';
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

export function getHydratedMatchLobby(lobbyId: string, viewerId?: string | null) {
  const lobby = db.prepare('SELECT * FROM match_lobbies WHERE id = ?').get(lobbyId) as
    | Record<string, unknown>
    | undefined;
  if (!lobby) return null;

  const ranks = getAllRanks();
  const playerRows = db
    .prepare(
      `SELECT mlp.*, u.display_name, u.avatar_url, u.avatar_frame
       FROM match_lobby_players mlp
       JOIN users u ON u.id = mlp.user_id
       WHERE mlp.lobby_id = ?
       ORDER BY mlp.team ASC, mlp.elo_at_start DESC`
    )
    .all(lobbyId) as Array<Record<string, unknown>>;

  const voteRows = db
    .prepare('SELECT map_name, action FROM map_votes WHERE lobby_id = ? ORDER BY created_at ASC')
    .all(lobbyId) as Array<{ map_name: string; action: string }>;

  const matchId = lobby.match_id ? String(lobby.match_id) : null;
  let scoreCt = 0;
  let scoreT = 0;
  const mpStatsByUser = new Map<string, Record<string, unknown>>();
  if (matchId) {
    const mRow = db.prepare('SELECT score_ct, score_t FROM matches WHERE id = ?').get(matchId) as
      | { score_ct: number; score_t: number }
      | undefined;
    if (mRow) {
      scoreCt = Number(mRow.score_ct || 0);
      scoreT = Number(mRow.score_t || 0);
    }
    const mpRows = db
      .prepare('SELECT user_id, kills, deaths, assists, adr, hs_percent, elo_delta FROM match_players WHERE match_id = ?')
      .all(matchId) as Array<Record<string, unknown>>;
    mpRows.forEach((r) => mpStatsByUser.set(String(r.user_id), r));
  }

  const isParticipant = Boolean(viewerId && playerRows.some((p) => String(p.user_id) === viewerId));
  const spectatorDelaySec = Number(lobby.spectator_delay_sec || 30);
  const cutoffIso = new Date(Date.now() - spectatorDelaySec * 1000).toISOString();

  const liveEventRows = matchId
    ? ((
        isParticipant
          ? db
              .prepare('SELECT * FROM live_match_events WHERE match_id = ? ORDER BY created_at DESC LIMIT 40')
              .all(matchId)
          : db
              .prepare(
                'SELECT * FROM live_match_events WHERE match_id = ? AND created_at <= ? ORDER BY created_at DESC LIMIT 40'
              )
              .all(matchId, cutoffIso)
      ) as Array<Record<string, unknown>>)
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

function broadcastLobbyUpdate(lobbyId: string, eventType = 'lobby_updated') {
  const lobby = getHydratedMatchLobby(lobbyId);
  if (!lobby) return;
  publishRealtimeEvent(`match:${lobbyId}`, eventType, { lobby });
  for (const p of lobby.players) {
    publishRealtimeEvent(`user:${p.userId}`, eventType, { lobby });
  }
}

function tryAllocateLobbyFromQueue(queueId: string): string | null {
  const queue = db.prepare('SELECT * FROM matchmaking_queues WHERE id = ? AND is_enabled = 1').get(queueId) as
    | Record<string, unknown>
    | undefined;
  if (!queue) return null;

  const needed = Number(queue.max_players || 10);
  const entries = db
    .prepare("SELECT * FROM queue_entries WHERE queue_id = ? AND status = 'queued' ORDER BY joined_at ASC LIMIT ?")
    .all(queueId, needed) as Array<Record<string, unknown>>;

  if (entries.length < needed) {
    return null; // Never match with fake bots — wait for real queued players
  }

  const lobbyId = `lob_${crypto.randomUUID().slice(0, 10)}`;
  const now = new Date().toISOString();
  const acceptDeadline = new Date(Date.now() + 30 * 1000).toISOString();

  // Sort by ELO snake draft to balance teams CT / T
  const sorted = [...entries].sort((a, b) => Number(b.elo_snapshot) - Number(a.elo_snapshot));

  db.transaction(() => {
    db.prepare(
      `INSERT INTO match_lobbies (id, queue_id, match_id, mode, region, status, map_pool_json, accept_deadline_at, spectator_delay_sec, created_at, updated_at)
       VALUES (?, ?, NULL, ?, ?, 'accepting', ?, ?, 30, ?, ?)`
    ).run(
      lobbyId,
      queueId,
      String(queue.mode),
      String(queue.region),
      JSON.stringify(COMPETITIVE_MAP_POOL),
      acceptDeadline,
      now,
      now
    );

    sorted.forEach((entry, idx) => {
      const team = idx % 4 === 0 || idx % 4 === 3 ? 'CT' : 'T';
      db.prepare(
        `INSERT INTO match_lobby_players (lobby_id, user_id, team, elo_at_start, accepted)
         VALUES (?, ?, ?, ?, 0)`
      ).run(lobbyId, String(entry.user_id), team, Number(entry.elo_snapshot || 1000));
      db.prepare('DELETE FROM queue_entries WHERE id = ?').run(String(entry.id));
    });
  })();

  for (const entry of sorted) {
    const uid = String(entry.user_id);
    setUserPresence(uid, { status: 'in_lobby', lobbyId, activityText: `${String(queue.mode)} Ready Check` });
    emitNotificationToUser({
      userId: uid,
      title: 'Match Found — Ready Check',
      body: `${String(queue.name)} is ready. Accept within 30s!`,
      category: 'match_found',
      actionUrl: `#/match-lobby/${lobbyId}`,
      meta: { lobbyId },
    });
  }
  broadcastLobbyUpdate(lobbyId, 'match_found');
  return lobbyId;
}

export function registerMatchmakingRoutes(app: Express) {
  app.get('/api/matchmaking/queues', (req: AuthenticatedRequest, res) => {
    const queues = db.prepare('SELECT * FROM matchmaking_queues ORDER BY team_size DESC, name ASC').all() as Array<
      Record<string, unknown>
    >;
    const counts = db
      .prepare("SELECT queue_id, COUNT(*) as c FROM queue_entries WHERE status = 'queued' GROUP BY queue_id")
      .all() as Array<{ queue_id: string; c: number }>;
    const countMap = new Map(counts.map((c) => [c.queue_id, c.c]));

    const myEntry = req.user
      ? (db.prepare("SELECT queue_id, joined_at FROM queue_entries WHERE user_id = ? AND status = 'queued'").get(req.user.id) as
          | { queue_id: string; joined_at: string }
          | undefined)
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
  });

  app.get('/api/matchmaking/active', requireAuth, (req: AuthenticatedRequest, res) => {
    const row = db
      .prepare(
        `SELECT ml.id FROM match_lobbies ml
         JOIN match_lobby_players mlp ON mlp.lobby_id = ml.id
         WHERE mlp.user_id = ? AND ml.status IN ('accepting', 'veto', 'provisioning', 'live')
         ORDER BY ml.created_at DESC LIMIT 1`
      )
      .get(req.user!.id) as { id: string } | undefined;

    res.json({
      lobby: row ? getHydratedMatchLobby(row.id, req.user!.id) : null,
    });
  });

  app.get('/api/matchmaking/lobbies/:id', (req: AuthenticatedRequest, res) => {
    const lobby = getHydratedMatchLobby(req.params.id, req.user?.id ?? null);
    if (!lobby) return res.status(404).json({ error: 'Match lobby not found' });
    res.json({ lobby });
  });

  app.post('/api/matchmaking/queue/join', requireAuth, (req: AuthenticatedRequest, res) => {
    const schema = z.object({ queueId: z.string().min(1).max(64) });
    const parsed = schema.safeParse(req.body);
    if (!parsed.success) return res.status(400).json({ error: 'Invalid queueId' });

    const queue = db.prepare('SELECT * FROM matchmaking_queues WHERE id = ?').get(parsed.data.queueId) as
      | Record<string, unknown>
      | undefined;
    if (!queue || !queue.is_enabled) return res.status(404).json({ error: 'Matchmaking queue unavailable' });

    // Check if user is in a party
    const partyMem = db.prepare('SELECT party_id FROM party_members WHERE user_id = ?').get(req.user!.id) as
      | { party_id: string }
      | undefined;
    let userIds = [req.user!.id];
    let partyId: string | null = null;

    if (partyMem) {
      const party = db.prepare('SELECT * FROM parties WHERE id = ?').get(partyMem.party_id) as Record<string, unknown>;
      if (String(party.leader_id) !== req.user!.id) {
        return res.status(403).json({ error: 'Only the party leader can start matchmaking queue' });
      }
      const members = db
        .prepare('SELECT user_id, is_ready FROM party_members WHERE party_id = ?')
        .all(partyMem.party_id) as Array<{ user_id: string; is_ready: number }>;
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
    db.transaction(() => {
      for (const uid of userIds) {
        const uRow = db.prepare('SELECT elo FROM users WHERE id = ?').get(uid) as { elo: number } | undefined;
        db.prepare('DELETE FROM queue_entries WHERE user_id = ?').run(uid);
        db.prepare(
          `INSERT INTO queue_entries (id, queue_id, user_id, party_id, elo_snapshot, region, status, joined_at)
           VALUES (?, ?, ?, ?, ?, ?, 'queued', ?)`
        ).run(
          `qe_${crypto.randomUUID().slice(0, 10)}`,
          parsed.data.queueId,
          uid,
          partyId,
          Number(uRow?.elo || 1000),
          String(queue.region),
          now
        );
      }
      if (partyId) {
        db.prepare("UPDATE parties SET status = 'queuing', updated_at = ? WHERE id = ?").run(now, partyId);
      }
    })();

    const lobbyId = tryAllocateLobbyFromQueue(parsed.data.queueId);
    publishRealtimeEvent('global', 'queue_updated', { queueId: parsed.data.queueId });
    res.json({ ok: true, matchedLobbyId: lobbyId });
  });

  app.post('/api/matchmaking/queue/leave', requireAuth, (req: AuthenticatedRequest, res) => {
    const partyMem = db.prepare('SELECT party_id FROM party_members WHERE user_id = ?').get(req.user!.id) as
      | { party_id: string }
      | undefined;

    if (partyMem) {
      const party = db.prepare('SELECT leader_id FROM parties WHERE id = ?').get(partyMem.party_id) as
        | { leader_id: string }
        | undefined;
      if (party && party.leader_id === req.user!.id) {
        db.prepare('DELETE FROM queue_entries WHERE party_id = ?').run(partyMem.party_id);
        db.prepare("UPDATE parties SET status = 'idle', updated_at = ? WHERE id = ?").run(
          new Date().toISOString(),
          partyMem.party_id
        );
      } else {
        db.prepare('DELETE FROM queue_entries WHERE user_id = ?').run(req.user!.id);
      }
    } else {
      db.prepare('DELETE FROM queue_entries WHERE user_id = ?').run(req.user!.id);
    }
    publishRealtimeEvent('global', 'queue_updated', {});
    res.json({ ok: true });
  });

  // Create an authentic real-player Custom Scrim / Duel lobby without fake bots
  app.post('/api/matchmaking/scrim', requireAuth, (req: AuthenticatedRequest, res) => {
    const schema = z.object({
      opponentUserIds: z.array(z.string().min(1)).max(5).optional(),
      mode: z.string().min(2).max(40).default('Custom Scrim'),
      region: z.string().default('MN-UB'),
    });
    const parsed = schema.safeParse(req.body || {});
    if (!parsed.success) return res.status(400).json({ error: 'Invalid scrim configuration' });

    const partyMem = db.prepare('SELECT party_id FROM party_members WHERE user_id = ?').get(req.user!.id) as
      | { party_id: string }
      | undefined;
    const ctUsers = partyMem
      ? (
          db.prepare('SELECT user_id FROM party_members WHERE party_id = ?').all(partyMem.party_id) as Array<{
            user_id: string;
          }>
        ).map((m) => m.user_id)
      : [req.user!.id];
    const tUsers = (parsed.data.opponentUserIds || []).filter((id) => !ctUsers.includes(id));

    const lobbyId = `lob_${crypto.randomUUID().slice(0, 10)}`;
    const now = new Date().toISOString();
    const vetoDeadline = new Date(Date.now() + 90 * 1000).toISOString();

    db.transaction(() => {
      db.prepare(
        `INSERT INTO match_lobbies (id, queue_id, match_id, mode, region, status, map_pool_json, veto_deadline_at, spectator_delay_sec, created_at, updated_at)
         VALUES (?, NULL, NULL, ?, ?, 'veto', ?, ?, 30, ?, ?)`
      ).run(lobbyId, parsed.data.mode, parsed.data.region, JSON.stringify(COMPETITIVE_MAP_POOL), vetoDeadline, now, now);

      for (const uid of ctUsers) {
        const u = db.prepare('SELECT elo FROM users WHERE id = ?').get(uid) as { elo: number } | undefined;
        db.prepare(
          'INSERT INTO match_lobby_players (lobby_id, user_id, team, elo_at_start, accepted, accepted_at) VALUES (?, ?, ?, ?, 1, ?)'
        ).run(lobbyId, uid, 'CT', Number(u?.elo || 1000), now);
      }
      for (const uid of tUsers) {
        const u = db.prepare('SELECT elo FROM users WHERE id = ?').get(uid) as { elo: number } | undefined;
        if (!u) continue;
        db.prepare(
          'INSERT INTO match_lobby_players (lobby_id, user_id, team, elo_at_start, accepted, accepted_at) VALUES (?, ?, ?, ?, 1, ?)'
        ).run(lobbyId, uid, 'T', Number(u.elo || 1000), now);
      }
    })();

    broadcastLobbyUpdate(lobbyId, 'match_found');
    res.json({ ok: true, lobby: getHydratedMatchLobby(lobbyId, req.user!.id) });
  });

  app.post('/api/matchmaking/lobbies/:id/accept', requireAuth, (req: AuthenticatedRequest, res) => {
    const lobbyId = req.params.id;
    const lobby = db.prepare('SELECT * FROM match_lobbies WHERE id = ?').get(lobbyId) as
      | Record<string, unknown>
      | undefined;
    if (!lobby || String(lobby.status) !== 'accepting') {
      return res.status(400).json({ error: 'Ready check is not active for this lobby' });
    }

    const now = new Date().toISOString();
    const resUpd = db
      .prepare('UPDATE match_lobby_players SET accepted = 1, accepted_at = ? WHERE lobby_id = ? AND user_id = ?')
      .run(now, lobbyId, req.user!.id);
    if (resUpd.changes === 0) return res.status(403).json({ error: 'Not a participant in this lobby' });

    const remaining = (
      db.prepare('SELECT COUNT(*) as c FROM match_lobby_players WHERE lobby_id = ? AND accepted = 0').get(lobbyId) as {
        c: number;
      }
    ).c;
    if (remaining === 0) {
      const vetoDeadline = new Date(Date.now() + 90 * 1000).toISOString();
      db.prepare("UPDATE match_lobbies SET status = 'veto', veto_deadline_at = ?, updated_at = ? WHERE id = ?").run(
        vetoDeadline,
        now,
        lobbyId
      );
    }

    broadcastLobbyUpdate(lobbyId, 'lobby_updated');
    res.json({ ok: true, lobby: getHydratedMatchLobby(lobbyId, req.user!.id) });
  });

  app.post('/api/matchmaking/lobbies/:id/decline', requireAuth, (req: AuthenticatedRequest, res) => {
    const lobbyId = req.params.id;
    const participant = db
      .prepare('SELECT 1 FROM match_lobby_players WHERE lobby_id = ? AND user_id = ?')
      .get(lobbyId, req.user!.id);
    if (!participant) return res.status(403).json({ error: 'Not in this lobby' });

    const now = new Date().toISOString();
    db.prepare("UPDATE match_lobbies SET status = 'cancelled', updated_at = ? WHERE id = ?").run(now, lobbyId);
    broadcastLobbyUpdate(lobbyId, 'lobby_updated');
    res.json({ ok: true });
  });

  app.post('/api/matchmaking/lobbies/:id/veto', requireAuth, (req: AuthenticatedRequest, res) => {
    const schema = z.object({ mapName: z.string().min(3).max(32) });
    const parsed = schema.safeParse(req.body);
    if (!parsed.success) return res.status(400).json({ error: 'Invalid mapName' });

    const lobbyId = req.params.id;
    const lobby = db.prepare('SELECT * FROM match_lobbies WHERE id = ?').get(lobbyId) as
      | Record<string, unknown>
      | undefined;
    if (!lobby || String(lobby.status) !== 'veto') {
      return res.status(400).json({ error: 'Map veto is not currently open' });
    }

    const participant = db
      .prepare('SELECT team FROM match_lobby_players WHERE lobby_id = ? AND user_id = ?')
      .get(lobbyId, req.user!.id) as { team: string } | undefined;
    if (!participant) return res.status(403).json({ error: 'Only match participants can veto maps' });

    const mapPool = JSON.parse(String(lobby.map_pool_json || '[]')) as string[];
    if (!mapPool.includes(parsed.data.mapName)) {
      return res.status(400).json({ error: 'Map is not in lobby map pool' });
    }

    const alreadyBanned = db
      .prepare('SELECT map_name FROM map_votes WHERE lobby_id = ?')
      .all(lobbyId) as Array<{ map_name: string }>;
    if (alreadyBanned.some((b) => b.map_name === parsed.data.mapName)) {
      return res.status(409).json({ error: 'Map has already been vetoed' });
    }

    const now = new Date().toISOString();
    db.prepare('INSERT INTO map_votes (lobby_id, user_id, map_name, action, created_at) VALUES (?, ?, ?, ?, ?)').run(
      lobbyId,
      req.user!.id,
      parsed.data.mapName,
      'ban',
      now
    );

    const bannedSet = new Set([...alreadyBanned.map((b) => b.map_name), parsed.data.mapName]);
    const remainingMaps = mapPool.filter((m) => !bannedSet.has(m));

    if (remainingMaps.length === 1) {
      const selectedMap = remainingMaps[0];
      // Look up a verified online server matching region/mode if configured; otherwise remain honest & unprovisioned
      const onlineServer = db
        .prepare("SELECT id, host, port FROM servers WHERE status = 'online' ORDER BY players_online ASC LIMIT 1")
        .get() as { id: string; host: string; port: number } | undefined;

      const matchId = `m_${crypto.randomUUID().slice(0, 10)}`;
      const connectAddress = onlineServer ? `${onlineServer.host}:${onlineServer.port}` : null;

      db.transaction(() => {
        db.prepare(
          `INSERT INTO matches (id, server_id, map, mode, score_ct, score_t, status, started_at)
           VALUES (?, ?, ?, ?, 0, 0, 'live', ?)`
        ).run(matchId, onlineServer?.id ?? null, selectedMap, String(lobby.mode), now);

        const lPlayers = db
          .prepare('SELECT user_id, team FROM match_lobby_players WHERE lobby_id = ?')
          .all(lobbyId) as Array<{ user_id: string; team: string }>;
        for (const lp of lPlayers) {
          db.prepare(
            `INSERT INTO match_players (match_id, user_id, team, kills, deaths, assists, adr, hs_percent, elo_delta)
             VALUES (?, ?, ?, 0, 0, 0, 0, 0, 0)`
          ).run(matchId, lp.user_id, lp.team);
        }

        db.prepare(
          `UPDATE match_lobbies
           SET selected_map = ?, match_id = ?, server_id = ?, connect_address = ?, status = 'provisioning', updated_at = ?
           WHERE id = ?`
        ).run(selectedMap, matchId, onlineServer?.id ?? null, connectAddress, now, lobbyId);
      })();
    }

    broadcastLobbyUpdate(lobbyId, 'lobby_updated');
    res.json({ ok: true, lobby: getHydratedMatchLobby(lobbyId, req.user!.id) });
  });

  app.post('/api/matchmaking/lobbies/:id/cancel', requireAuth, (req: AuthenticatedRequest, res) => {
    const lobbyId = req.params.id;
    const isStaff = hasMinimumRole(req.user!.role, 'Moderator');
    const isMember = Boolean(
      db.prepare('SELECT 1 FROM match_lobby_players WHERE lobby_id = ? AND user_id = ?').get(lobbyId, req.user!.id)
    );
    if (!isStaff && !isMember) return res.status(403).json({ error: 'Permission denied' });

    db.prepare("UPDATE match_lobbies SET status = 'cancelled', updated_at = ? WHERE id = ?").run(
      new Date().toISOString(),
      lobbyId
    );
    broadcastLobbyUpdate(lobbyId, 'lobby_updated');
    res.json({ ok: true });
  });
}
