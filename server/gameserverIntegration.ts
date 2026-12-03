import crypto from 'node:crypto';
import type { Request, Response } from 'express';
import { z } from 'zod';
import { db, applyAtomicPointsTransaction } from './db.ts';
import { applyMatchResultElo, type MatchPlayerInput } from './elo.ts';
import { publishRealtimeEvent } from './realtime.ts';
import { broadcastTelemetry } from './sse.ts';

const EPHEMERAL_INTEGRATION_SECRET = crypto.randomBytes(32).toString('hex');

export function getGameServerSigningSecret(): { secret: string; configured: boolean } {
  if (process.env.GAMESERVER_SIGNING_SECRET && process.env.GAMESERVER_SIGNING_SECRET.length >= 16) {
    return { secret: process.env.GAMESERVER_SIGNING_SECRET, configured: true };
  }
  return { secret: EPHEMERAL_INTEGRATION_SECRET, configured: false };
}

const matchPlayerSchema = z.object({
  steamId64: z.string().min(6).max(32).optional(),
  userId: z.string().min(2).max(64).optional(),
  team: z.enum(['CT', 'T']),
  kills: z.number().int().min(0).max(200).optional(),
  deaths: z.number().int().min(0).max(200).optional(),
  assists: z.number().int().min(0).max(200).optional(),
  adr: z.number().min(0).max(500).optional(),
  hsPercent: z.number().min(0).max(100).optional(),
});

const gameServerEventSchema = z.object({
  eventId: z.string().min(8).max(128),
  timestamp: z.number().int(),
  serverId: z.string().min(2).max(64),
  type: z.enum(['heartbeat', 'match_result', 'player_session', 'moderation_sync', 'live_event']),
  payload: z.record(z.string(), z.unknown()),
});

export function verifyGameServerSignature(
  rawBody: string,
  signatureHeader: string | undefined,
  timestampHeader: string | undefined,
  eventIdHeader: string | undefined
): { valid: boolean; reason?: string } {
  const { secret, configured } = getGameServerSigningSecret();
  if (!configured) {
    return { valid: false, reason: 'GAMESERVER_SIGNING_SECRET is not configured on this instance' };
  }
  if (!signatureHeader || !timestampHeader || !eventIdHeader) {
    return { valid: false, reason: 'Missing X-Nexora-Signature, X-Nexora-Timestamp, or X-Nexora-Event-Id headers' };
  }

  const ts = Number(timestampHeader);
  if (!Number.isFinite(ts) || Math.abs(Math.floor(Date.now() / 1000) - ts) > 300) {
    return { valid: false, reason: 'Timestamp outside 300s replay window' };
  }

  const expected = crypto
    .createHmac('sha256', secret)
    .update(`${timestampHeader}.${eventIdHeader}.${rawBody}`)
    .digest('hex');

  const sigBuf = Buffer.from(signatureHeader.replace(/^sha256=/, ''), 'hex');
  const expBuf = Buffer.from(expected, 'hex');
  if (sigBuf.length !== expBuf.length || !crypto.timingSafeEqual(sigBuf, expBuf)) {
    return { valid: false, reason: 'Invalid HMAC signature' };
  }

  return { valid: true };
}

export function handleGameServerEvent(req: Request, res: Response) {
  const rawBody = JSON.stringify(req.body);
  const sigCheck = verifyGameServerSignature(
    rawBody,
    req.header('X-Nexora-Signature'),
    req.header('X-Nexora-Timestamp'),
    req.header('X-Nexora-Event-Id')
  );

  if (!sigCheck.valid) {
    return res.status(401).json({ error: sigCheck.reason });
  }

  const parsed = gameServerEventSchema.safeParse(req.body);
  if (!parsed.success) {
    return res.status(400).json({ error: 'Invalid event payload', details: parsed.error.flatten() });
  }

  const event = parsed.data;
  if (event.eventId !== req.header('X-Nexora-Event-Id')) {
    return res.status(400).json({ error: 'Header eventId mismatch' });
  }

  // Replay protection
  const alreadyProcessed = db
    .prepare('SELECT event_id FROM integration_events WHERE event_id = ?')
    .get(event.eventId);
  if (alreadyProcessed) {
    return res.status(409).json({ error: 'Duplicate eventId rejected (replay protection)' });
  }

  const payloadHash = crypto.createHash('sha256').update(rawBody).digest('hex');
  const now = new Date().toISOString();
  const pendingRankUps: unknown[] = [];

  const processTx = db.transaction(() => {
    db.prepare(
      `INSERT INTO integration_events (event_id, source_server, event_type, payload_hash, received_at)
       VALUES (?, ?, ?, ?, ?)`
    ).run(event.eventId, event.serverId, event.type, payloadHash, now);

    if (event.type === 'heartbeat') {
      const playersOnline = Number(event.payload.playersOnline ?? 0);
      const map = typeof event.payload.map === 'string' ? event.payload.map : undefined;
      db.prepare(
        `UPDATE servers
         SET players_online = ?, map = COALESCE(?, map), status = 'online', last_checked_at = ?, query_error = NULL
         WHERE id = ?`
      ).run(playersOnline, map ?? null, now, event.serverId);

      db.prepare(
        `INSERT INTO server_snapshots (id, server_id, players_online, map, latency_ms, status, recorded_at)
         VALUES (?, ?, ?, COALESCE(?, 'de_mirage'), 12, 'online', ?)`
      ).run(crypto.randomUUID(), event.serverId, playersOnline, map ?? null, now);
    }

    if (event.type === 'player_session') {
      const steamId64 = String(event.payload.steamId64 || '');
      const minutes = Math.max(0, Math.min(240, Number(event.payload.minutesPlayed ?? 0)));
      const user = db.prepare('SELECT id FROM users WHERE steam_id64 = ?').get(steamId64) as
        | { id: string }
        | undefined;
      if (user && minutes >= 10) {
        const reward = Math.floor(minutes / 10) * 5;
        applyAtomicPointsTransaction({
          userId: user.id,
          amount: reward,
          type: 'playtime_reward',
          description: `Verified playtime reward (${minutes}m on ${event.serverId})`,
          referenceId: `gs_${event.eventId}`,
        });
        db.prepare('UPDATE player_statistics SET playtime_hours = playtime_hours + ? WHERE user_id = ?').run(
          minutes / 60,
          user.id
        );
      }
    }

    if (event.type === 'match_result') {
      const matchId = typeof event.payload.matchId === 'string' && event.payload.matchId.length >= 4
        ? event.payload.matchId
        : `m_${event.eventId}`;

      const dupMatch = db.prepare('SELECT id FROM matches WHERE id = ?').get(matchId);
      if (dupMatch) {
        throw new Error('DUPLICATE_MATCH_ID');
      }

      const map = String(event.payload.map || 'de_mirage');
      const mode = String(event.payload.mode || 'Competitive 5v5');
      const scoreCt = Math.max(0, Number(event.payload.scoreCt ?? 0));
      const scoreT = Math.max(0, Number(event.payload.scoreT ?? 0));
      const mvpSteam = typeof event.payload.mvpSteamId64 === 'string' ? event.payload.mvpSteamId64 : null;
      const mvpUser = mvpSteam
        ? (db.prepare('SELECT id FROM users WHERE steam_id64 = ?').get(mvpSteam) as { id: string } | undefined)
        : undefined;

      db.prepare(
        `INSERT INTO matches (id, server_id, season_id, map, mode, score_ct, score_t, status, mvp_user_id, started_at, ended_at)
         VALUES (?, ?, 's1', ?, ?, ?, ?, 'completed', ?, ?, ?)`
      ).run(matchId, event.serverId, map, mode, scoreCt, scoreT, mvpUser?.id ?? null, now, now);

      const rawPlayers = Array.isArray(event.payload.players) ? event.payload.players : [];
      const validatedPlayers: MatchPlayerInput[] = [];
      for (const item of rawPlayers) {
        const resPlayer = matchPlayerSchema.safeParse(item);
        if (resPlayer.success) {
          validatedPlayers.push(resPlayer.data);
        }
      }

      if (validatedPlayers.length > 0 && mode.toLowerCase().includes('competitive')) {
        const eloRes = applyMatchResultElo({
          matchId,
          scoreCt,
          scoreT,
          players: validatedPlayers,
          reasonPrefix: `${mode} on ${map} (${scoreCt}:${scoreT})`,
        });
        pendingRankUps.push(...eloRes.rankUps);
      }
    }

    if (event.type === 'live_event') {
      const matchId = typeof event.payload.matchId === 'string' ? event.payload.matchId : null;
      if (matchId) {
        const roundNumber = Math.max(0, Number(event.payload.roundNumber ?? 0));
        const kind = String(event.payload.eventType || 'round_update');
        db.prepare(
          `INSERT INTO live_match_events (id, match_id, round_number, event_type, payload_json, source_server, created_at)
           VALUES (?, ?, ?, ?, ?, ?, ?)`
        ).run(
          `lme_${crypto.randomUUID().slice(0, 10)}`,
          matchId,
          roundNumber,
          kind,
          JSON.stringify(event.payload),
          event.serverId,
          now
        );

        if (typeof event.payload.scoreCt === 'number' && typeof event.payload.scoreT === 'number') {
          db.prepare('UPDATE matches SET score_ct = ?, score_t = ? WHERE id = ?').run(
            event.payload.scoreCt,
            event.payload.scoreT,
            matchId
          );
          db.prepare("UPDATE match_lobbies SET status = 'live', updated_at = ? WHERE match_id = ?").run(now, matchId);
        }
      }
    }
  });

  try {
    processTx();
  } catch (err) {
    if ((err as Error).message === 'DUPLICATE_MATCH_ID') {
      return res.status(409).json({ error: 'Duplicate matchId rejected' });
    }
    throw err;
  }

  for (const ru of pendingRankUps) {
    broadcastTelemetry('rank_up', ru);
  }
  if (event.type === 'live_event' && typeof event.payload.matchId === 'string') {
    const lobbyRow = db
      .prepare('SELECT id FROM match_lobbies WHERE match_id = ?')
      .get(event.payload.matchId) as { id: string } | undefined;
    if (lobbyRow) {
      publishRealtimeEvent(`match:${lobbyRow.id}`, 'match_live_event', {
        lobbyId: lobbyRow.id,
        matchId: event.payload.matchId,
        payload: event.payload,
      });
    }
  }

  return res.json({ ok: true, eventId: event.eventId, receivedAt: now, rankUps: pendingRankUps.length });
}
