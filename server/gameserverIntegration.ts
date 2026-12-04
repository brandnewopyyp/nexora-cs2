import crypto from 'node:crypto';
import type { Request, Response } from 'express';
import { z } from 'zod';
import { applyAtomicPointsTransaction, execute, queryOne, withTransaction } from './db.ts';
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

export async function handleGameServerEvent(req: Request, res: Response) {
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

  const alreadyProcessed = await queryOne(
    'SELECT event_id FROM integration_events WHERE event_id = $1',
    [event.eventId]
  );
  if (alreadyProcessed) {
    return res.status(409).json({ error: 'Duplicate eventId rejected (replay protection)' });
  }

  const payloadHash = crypto.createHash('sha256').update(rawBody).digest('hex');
  const now = new Date().toISOString();
  const pendingRankUps: unknown[] = [];

  try {
    await withTransaction(async () => {
      await execute(
        `INSERT INTO integration_events (event_id, source_server, event_type, payload_hash, received_at)
         VALUES ($1, $2, $3, $4, $5)`,
        [event.eventId, event.serverId, event.type, payloadHash, now]
      );

      if (event.type === 'heartbeat') {
        const playersOnline = Number(event.payload.playersOnline ?? 0);
        const map = typeof event.payload.map === 'string' ? event.payload.map : undefined;
        await execute(
          `UPDATE servers
           SET players_online = $1, map = COALESCE($2, map), status = 'online', last_checked_at = $3, query_error = NULL
           WHERE id = $4`,
          [playersOnline, map ?? null, now, event.serverId]
        );

        await execute(
          `INSERT INTO server_snapshots (id, server_id, players_online, map, latency_ms, status, recorded_at)
           VALUES ($1, $2, $3, COALESCE($4, 'de_mirage'), 12, 'online', $5)`,
          [crypto.randomUUID(), event.serverId, playersOnline, map ?? null, now]
        );
      }

      if (event.type === 'player_session') {
        const steamId64 = String(event.payload.steamId64 || '');
        const minutes = Math.max(0, Math.min(240, Number(event.payload.minutesPlayed ?? 0)));
        const user = await queryOne<{ id: string }>(
          'SELECT id FROM users WHERE steam_id64 = $1',
          [steamId64]
        );
        if (user && minutes >= 10) {
          const reward = Math.floor(minutes / 10) * 5;
          await applyAtomicPointsTransaction({
            userId: user.id,
            amount: reward,
            type: 'playtime_reward',
            description: `Verified playtime reward (${minutes}m on ${event.serverId})`,
            referenceId: `gs_${event.eventId}`,
          });
          await execute(
            'UPDATE player_statistics SET playtime_hours = playtime_hours + $1 WHERE user_id = $2',
            [minutes / 60, user.id]
          );
        }
      }

      if (event.type === 'match_result') {
        const matchId =
          typeof event.payload.matchId === 'string' && event.payload.matchId.length >= 4
            ? event.payload.matchId
            : `m_${event.eventId}`;

        const dupMatch = await queryOne('SELECT id FROM matches WHERE id = $1', [matchId]);
        if (dupMatch) {
          throw new Error('DUPLICATE_MATCH_ID');
        }

        const map = String(event.payload.map || 'de_mirage');
        const mode = String(event.payload.mode || 'Competitive 5v5');
        const scoreCt = Math.max(0, Number(event.payload.scoreCt ?? 0));
        const scoreT = Math.max(0, Number(event.payload.scoreT ?? 0));
        const mvpSteam = typeof event.payload.mvpSteamId64 === 'string' ? event.payload.mvpSteamId64 : null;
        const mvpUser = mvpSteam
          ? await queryOne<{ id: string }>('SELECT id FROM users WHERE steam_id64 = $1', [mvpSteam])
          : undefined;

        await execute(
          `INSERT INTO matches (id, server_id, season_id, map, mode, score_ct, score_t, status, mvp_user_id, started_at, ended_at)
           VALUES ($1, $2, 's1', $3, $4, $5, $6, 'completed', $7, $8, $9)`,
          [matchId, event.serverId, map, mode, scoreCt, scoreT, mvpUser?.id ?? null, now, now]
        );

        const rawPlayers = Array.isArray(event.payload.players) ? event.payload.players : [];
        const validatedPlayers: MatchPlayerInput[] = [];
        for (const item of rawPlayers) {
          const resPlayer = matchPlayerSchema.safeParse(item);
          if (resPlayer.success) {
            validatedPlayers.push(resPlayer.data);
          }
        }

        if (validatedPlayers.length > 0 && mode.toLowerCase().includes('competitive')) {
          const eloRes = await applyMatchResultElo({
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
          await execute(
            `INSERT INTO live_match_events (id, match_id, round_number, event_type, payload_json, source_server, created_at)
             VALUES ($1, $2, $3, $4, $5, $6, $7)`,
            [
              `lme_${crypto.randomUUID().slice(0, 10)}`,
              matchId,
              roundNumber,
              kind,
              JSON.stringify(event.payload),
              event.serverId,
              now,
            ]
          );

          if (typeof event.payload.scoreCt === 'number' && typeof event.payload.scoreT === 'number') {
            await execute('UPDATE matches SET score_ct = $1, score_t = $2 WHERE id = $3', [
              event.payload.scoreCt,
              event.payload.scoreT,
              matchId,
            ]);
            await execute("UPDATE match_lobbies SET status = 'live', updated_at = $1 WHERE match_id = $2", [
              now,
              matchId,
            ]);
          }
        }
      }
    });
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
    const lobbyRow = await queryOne<{ id: string }>(
      'SELECT id FROM match_lobbies WHERE match_id = $1',
      [event.payload.matchId]
    );
    if (lobbyRow) {
      await publishRealtimeEvent(`match:${lobbyRow.id}`, 'match_live_event', {
        lobbyId: lobbyRow.id,
        matchId: event.payload.matchId,
        payload: event.payload,
      });
    }
  }

  return res.json({ ok: true, eventId: event.eventId, receivedAt: now, rankUps: pendingRankUps.length });
}
