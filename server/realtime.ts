import type http from 'node:http';
import crypto from 'node:crypto';
import { WebSocket, WebSocketServer } from 'ws';
import { authenticateToken } from './auth.ts';
import { execute, queryAll, queryOne } from './db.ts';
import { broadcastTelemetry } from './sse.ts';

interface SocketMeta {
  ws: WebSocket;
  connectionId: string;
  userId: string | null;
  displayName: string | null;
  scopes: Set<string>;
  isAlive: boolean;
  rateTokens: number;
  lastRateReset: number;
  connectedAt: string;
}

const sockets = new Set<SocketMeta>();
const userSockets = new Map<string, Set<SocketMeta>>();
const scopeSockets = new Map<string, Set<SocketMeta>>();

let wssInstance: WebSocketServer | null = null;
let heartbeatTimer: NodeJS.Timeout | null = null;

function parseCookieHeader(cookieHeader: string | undefined): Record<string, string> {
  const out: Record<string, string> = {};
  if (!cookieHeader) return out;
  for (const part of cookieHeader.split(';')) {
    const idx = part.indexOf('=');
    if (idx <= 0) continue;
    const key = part.slice(0, idx).trim();
    const val = decodeURIComponent(part.slice(idx + 1).trim());
    out[key] = val;
  }
  return out;
}

async function canUserSubscribeScope(userId: string | null, scope: string): Promise<boolean> {
  if (scope === 'global' || scope.startsWith('tournament:')) return true;
  if (!userId) {
    if (scope.startsWith('channel:')) {
      const chId = scope.slice('channel:'.length);
      const ch = await queryOne<{ category: string; is_private: number }>(
        'SELECT category, is_private FROM chat_channels WHERE id = $1',
        [chId]
      );
      return Boolean(ch && ch.category === 'community' && ch.is_private === 0);
    }
    return false;
  }

  if (scope === `user:${userId}`) return true;
  if (scope.startsWith('user:')) return false;

  if (scope.startsWith('channel:')) {
    const chId = scope.slice('channel:'.length);
    const ch = await queryOne<{ category: string; scope_id: string | null; is_private: number }>(
      'SELECT category, scope_id, is_private FROM chat_channels WHERE id = $1',
      [chId]
    );
    if (!ch) return false;
    if (ch.category === 'community' && ch.is_private === 0) return true;
    if (ch.category === 'clan' && ch.scope_id) {
      const mem = await queryOne<{ role: string }>(
        'SELECT role FROM clan_members WHERE clan_id = $1 AND user_id = $2',
        [ch.scope_id, userId]
      );
      if (!mem) return false;
      if (chId.startsWith('ch_clan_off_') && mem.role === 'Member') return false;
      return true;
    }
    return false;
  }

  if (scope.startsWith('dm:')) {
    const convId = scope.slice('dm:'.length);
    const mem = await queryOne(
      'SELECT 1 as ok FROM conversation_members WHERE conversation_id = $1 AND user_id = $2',
      [convId, userId]
    );
    return Boolean(mem);
  }

  if (scope.startsWith('clan:')) {
    const clanId = scope.slice('clan:'.length);
    const mem = await queryOne(
      'SELECT 1 as ok FROM clan_members WHERE clan_id = $1 AND user_id = $2',
      [clanId, userId]
    );
    return Boolean(mem);
  }

  if (scope.startsWith('party:')) {
    const partyId = scope.slice('party:'.length);
    const mem = await queryOne(
      'SELECT 1 as ok FROM party_members WHERE party_id = $1 AND user_id = $2',
      [partyId, userId]
    );
    return Boolean(mem);
  }

  if (scope.startsWith('match:')) {
    const lobbyOrMatchId = scope.slice('match:'.length);
    const inLobby = await queryOne(
      'SELECT 1 as ok FROM match_lobby_players WHERE lobby_id = $1 AND user_id = $2',
      [lobbyOrMatchId, userId]
    );
    if (inLobby) return true;
    const pubLobby = await queryOne(
      "SELECT 1 as ok FROM match_lobbies WHERE (id = $1 OR match_id = $2) AND status IN ('live', 'completed')",
      [lobbyOrMatchId, lobbyOrMatchId]
    );
    return Boolean(pubLobby);
  }

  return false;
}

async function addScopeSubscription(meta: SocketMeta, scope: string): Promise<boolean> {
  if (!(await canUserSubscribeScope(meta.userId, scope))) return false;
  if (meta.scopes.size >= 40) return false;
  meta.scopes.add(scope);
  let set = scopeSockets.get(scope);
  if (!set) {
    set = new Set();
    scopeSockets.set(scope, set);
  }
  set.add(meta);
  return true;
}

function removeAllSubscriptions(meta: SocketMeta) {
  for (const scope of meta.scopes) {
    const set = scopeSockets.get(scope);
    if (set) {
      set.delete(meta);
      if (set.size === 0) scopeSockets.delete(scope);
    }
  }
  meta.scopes.clear();
}

export async function setUserPresence(
  userId: string,
  patch: {
    status?: 'online' | 'away' | 'busy' | 'in_lobby' | 'in_match' | 'invisible' | 'offline';
    manualStatus?: string;
    activityText?: string;
    lobbyId?: string | null;
    matchId?: string | null;
    serverId?: string | null;
  }
): Promise<void> {
  const now = new Date().toISOString();
  const existing = await queryOne<Record<string, unknown>>(
    'SELECT * FROM user_presence WHERE user_id = $1',
    [userId]
  );

  const manualStatus = patch.manualStatus ?? String(existing?.manual_status ?? 'auto');
  let effectiveStatus = patch.status ?? String(existing?.status ?? 'online');
  if (manualStatus === 'invisible') effectiveStatus = 'invisible';
  else if (manualStatus === 'away' && !patch.lobbyId && !patch.matchId) effectiveStatus = 'away';
  else if (manualStatus === 'busy' && !patch.lobbyId && !patch.matchId) effectiveStatus = 'busy';

  await execute(
    `INSERT INTO user_presence (user_id, status, manual_status, activity_text, lobby_id, match_id, server_id, last_heartbeat_at, updated_at)
     VALUES ($1, $2, $3, $4, $5, $6, $7, $8, $9)
     ON CONFLICT(user_id) DO UPDATE SET
       status = EXCLUDED.status,
       manual_status = EXCLUDED.manual_status,
       activity_text = EXCLUDED.activity_text,
       lobby_id = EXCLUDED.lobby_id,
       match_id = EXCLUDED.match_id,
       server_id = EXCLUDED.server_id,
       last_heartbeat_at = EXCLUDED.last_heartbeat_at,
       updated_at = EXCLUDED.updated_at`,
    [
      userId,
      effectiveStatus,
      manualStatus,
      patch.activityText ?? String(existing?.activity_text ?? ''),
      patch.lobbyId !== undefined ? patch.lobbyId : (existing?.lobby_id ? String(existing.lobby_id) : null),
      patch.matchId !== undefined ? patch.matchId : (existing?.match_id ? String(existing.match_id) : null),
      patch.serverId !== undefined ? patch.serverId : (existing?.server_id ? String(existing.server_id) : null),
      now,
      now,
    ]
  );

  await execute('UPDATE users SET last_seen_at = $1 WHERE id = $2', [now, userId]);

  const visibleStatus = effectiveStatus === 'invisible' ? 'offline' : effectiveStatus;
  await publishRealtimeEvent('global', 'presence_update', {
    userId,
    status: visibleStatus,
    activityText: patch.activityText ?? String(existing?.activity_text ?? ''),
    updatedAt: now,
  });
}

export async function getEffectiveUserPresence(
  userId: string,
  viewerId?: string | null
): Promise<{
  status: string;
  activityText: string;
  lastHeartbeatAt: string | null;
}> {
  const row = await queryOne<Record<string, unknown>>(
    `SELECT up.*, u.presence_privacy, u.last_seen_at
     FROM users u
     LEFT JOIN user_presence up ON up.user_id = u.id
     WHERE u.id = $1`,
    [userId]
  );

  if (!row) return { status: 'offline', activityText: '', lastHeartbeatAt: null };
  const isSelf = viewerId === userId;
  const privacy = String(row.presence_privacy || 'everyone');
  if (!isSelf && privacy === 'nobody') {
    return { status: 'offline', activityText: '', lastHeartbeatAt: null };
  }
  if (!isSelf && privacy === 'friends' && viewerId) {
    const fr = await queryOne(
      "SELECT 1 as ok FROM friends WHERE user_id = $1 AND friend_id = $2 AND status = 'accepted'",
      [userId, viewerId]
    );
    if (!fr) return { status: 'offline', activityText: '', lastHeartbeatAt: null };
  }

  const rawStatus = String(row.status || 'offline');
  const lastHb = row.last_heartbeat_at ? String(row.last_heartbeat_at) : null;
  const activeSockets = userSockets.get(userId)?.size ?? 0;
  const stale = !lastHb || Date.now() - new Date(lastHb).getTime() > 90_000;

  if (!isSelf && rawStatus === 'invisible') {
    return { status: 'offline', activityText: '', lastHeartbeatAt: lastHb };
  }
  if (activeSockets === 0 && stale && rawStatus !== 'offline') {
    return { status: 'offline', activityText: '', lastHeartbeatAt: lastHb };
  }

  return {
    status: isSelf ? rawStatus : rawStatus === 'invisible' ? 'offline' : rawStatus,
    activityText: String(row.activity_text || ''),
    lastHeartbeatAt: lastHb,
  };
}

export async function publishRealtimeEvent(scope: string, eventType: string, payload: unknown): Promise<number> {
  const now = new Date().toISOString();
  const payloadJson = JSON.stringify(payload ?? {});
  const inserted = await queryOne<{ seq: number }>(
    `INSERT INTO realtime_events (scope, event_type, payload_json, created_at)
     VALUES ($1, $2, $3, $4)
     RETURNING seq`,
    [scope, eventType, payloadJson, now]
  );
  const seq = Number(inserted?.seq ?? 0);

  if (seq > 0 && seq % 200 === 0) {
    await execute('DELETE FROM realtime_events WHERE seq < $1', [seq - 2500]);
  }

  const frame = JSON.stringify({
    type: 'event',
    seq,
    scope,
    eventType,
    payload,
    timestamp: now,
  });

  if (scope === 'global') {
    for (const meta of sockets) {
      if (meta.ws.readyState === WebSocket.OPEN && meta.ws.bufferedAmount < 512 * 1024) {
        meta.ws.send(frame);
      }
    }
    if (eventType === 'overview' || eventType === 'rank_up') {
      broadcastTelemetry(eventType, payload);
    }
    return seq;
  }

  if (scope.startsWith('user:')) {
    const uid = scope.slice('user:'.length);
    const targetSet = userSockets.get(uid);
    if (targetSet) {
      for (const meta of targetSet) {
        if (meta.ws.readyState === WebSocket.OPEN && meta.ws.bufferedAmount < 512 * 1024) {
          meta.ws.send(frame);
        }
      }
    }
    return seq;
  }

  const subSet = scopeSockets.get(scope);
  if (subSet) {
    for (const meta of subSet) {
      if (meta.ws.readyState === WebSocket.OPEN && meta.ws.bufferedAmount < 512 * 1024) {
        meta.ws.send(frame);
      }
    }
  }
  return seq;
}

export async function emitNotificationToUser(params: {
  userId: string;
  title: string;
  body: string;
  category: string;
  actionUrl?: string | null;
  actorId?: string | null;
  actorName?: string | null;
  actorAvatar?: string | null;
  meta?: Record<string, unknown>;
}): Promise<string> {
  const id = `ntf_${crypto.randomUUID().slice(0, 12)}`;
  const now = new Date().toISOString();
  const metaJson = JSON.stringify(params.meta ?? {});
  await execute(
    `INSERT INTO notifications (id, user_id, title, body, category, read, action_url, actor_id, actor_name, actor_avatar, meta_json, created_at)
     VALUES ($1, $2, $3, $4, $5, 0, $6, $7, $8, $9, $10, $11)`,
    [
      id,
      params.userId,
      params.title,
      params.body,
      params.category,
      params.actionUrl ?? null,
      params.actorId ?? null,
      params.actorName ?? null,
      params.actorAvatar ?? null,
      metaJson,
      now,
    ]
  );

  await publishRealtimeEvent(`user:${params.userId}`, 'notification', {
    id,
    userId: params.userId,
    title: params.title,
    body: params.body,
    category: params.category,
    read: false,
    actionUrl: params.actionUrl ?? null,
    actorId: params.actorId ?? null,
    actorName: params.actorName ?? null,
    actorAvatar: params.actorAvatar ?? null,
    meta: params.meta ?? {},
    createdAt: now,
  });
  return id;
}

export function revokeUserScopeSubscriptions(userId: string, scope: string) {
  const targetSet = userSockets.get(userId);
  if (!targetSet) return;
  for (const meta of targetSet) {
    meta.scopes.delete(scope);
    const subSet = scopeSockets.get(scope);
    if (subSet) {
      subSet.delete(meta);
      if (subSet.size === 0) scopeSockets.delete(scope);
    }
    if (meta.ws.readyState === WebSocket.OPEN) {
      meta.ws.send(JSON.stringify({ type: 'scope_revoked', scope }));
    }
  }
}

export function attachRealtimeWebSocket(server: http.Server) {
  const wss = new WebSocketServer({ noServer: true, maxPayload: 64 * 1024 });
  wssInstance = wss;

  server.on('upgrade', (request, socket, head) => {
    const reqUrl = new URL(request.url || '/', 'http://localhost');
    if (reqUrl.pathname !== '/ws') {
      return;
    }

    wss.handleUpgrade(request, socket, head, (ws) => {
      wss.emit('connection', ws, request);
    });
  });

  wss.on('connection', (ws, request) => {
    const reqUrl = new URL(request.url || '/ws', 'http://localhost');
    const cookies = parseCookieHeader(request.headers.cookie);
    const queryToken = reqUrl.searchParams.get('token');
    const cookieToken = cookies.nexora_session;

    const meta: SocketMeta = {
      ws,
      connectionId: crypto.randomUUID(),
      userId: null,
      displayName: null,
      scopes: new Set(),
      isAlive: true,
      rateTokens: 30,
      lastRateReset: Date.now(),
      connectedAt: new Date().toISOString(),
    };

    sockets.add(meta);

    const initPromise = (async () => {
      const authUser = await authenticateToken(queryToken || cookieToken);
      if (authUser) {
        meta.userId = authUser.id;
        meta.displayName = authUser.displayName;
        let set = userSockets.get(meta.userId);
        if (!set) {
          set = new Set();
          userSockets.set(meta.userId, set);
        }
        set.add(meta);
        await addScopeSubscription(meta, `user:${meta.userId}`);
        await setUserPresence(meta.userId, { status: 'online' });
      }
      await addScopeSubscription(meta, 'global');

      const latestRow = await queryOne<{ max_seq: number }>(
        'SELECT COALESCE(MAX(seq), 0)::int as max_seq FROM realtime_events'
      );
      if (ws.readyState === WebSocket.OPEN) {
        ws.send(
          JSON.stringify({
            type: 'hello',
            connectionId: meta.connectionId,
            authenticated: Boolean(meta.userId),
            userId: meta.userId,
            latestSeq: latestRow?.max_seq ?? 0,
            serverTime: new Date().toISOString(),
          })
        );
      }
    })().catch((err) => {
      console.error('[WS init error]', err);
    });

    ws.on('pong', () => {
      meta.isAlive = true;
      if (meta.userId) {
        void execute('UPDATE user_presence SET last_heartbeat_at = $1 WHERE user_id = $2', [
          new Date().toISOString(),
          meta.userId,
        ]).catch(() => undefined);
      }
    });

    ws.on('message', (raw) => {
      void (async () => {
        await initPromise;
        const nowMs = Date.now();
        if (nowMs - meta.lastRateReset > 10_000) {
          meta.rateTokens = 30;
          meta.lastRateReset = nowMs;
        }
        if (meta.rateTokens <= 0) {
          ws.send(JSON.stringify({ type: 'error', code: 'RATE_LIMITED', error: 'WebSocket message rate limit exceeded' }));
          return;
        }
        meta.rateTokens -= 1;

        let msg: Record<string, unknown>;
        try {
          msg = JSON.parse(String(raw)) as Record<string, unknown>;
        } catch {
          return;
        }

        const kind = String(msg.type || '');
        const ackId = typeof msg.ackId === 'string' ? msg.ackId : undefined;

        if (kind === 'ping') {
          meta.isAlive = true;
          if (meta.userId) {
            await execute('UPDATE user_presence SET last_heartbeat_at = $1 WHERE user_id = $2', [
              new Date().toISOString(),
              meta.userId,
            ]);
          }
          ws.send(JSON.stringify({ type: 'pong', ackId, serverTime: new Date().toISOString() }));
          return;
        }

        if (kind === 'auth' && typeof msg.token === 'string') {
          const nextUser = await authenticateToken(msg.token);
          if (nextUser) {
            if (meta.userId && meta.userId !== nextUser.id) {
              userSockets.get(meta.userId)?.delete(meta);
            }
            meta.userId = nextUser.id;
            meta.displayName = nextUser.displayName;
            let set = userSockets.get(nextUser.id);
            if (!set) {
              set = new Set();
              userSockets.set(nextUser.id, set);
            }
            set.add(meta);
            await addScopeSubscription(meta, `user:${nextUser.id}`);
            await setUserPresence(nextUser.id, { status: 'online' });
            ws.send(JSON.stringify({ type: 'auth_ok', ackId, userId: nextUser.id }));
          } else {
            ws.send(JSON.stringify({ type: 'auth_error', ackId, error: 'Invalid token' }));
          }
          return;
        }

        if (kind === 'subscribe' && Array.isArray(msg.scopes)) {
          const granted: string[] = [];
          for (const s of msg.scopes.slice(0, 20)) {
            if (typeof s === 'string' && (await addScopeSubscription(meta, s))) {
              granted.push(s);
            }
          }
          ws.send(JSON.stringify({ type: 'subscribed', ackId, scopes: granted }));
          return;
        }

        if (kind === 'unsubscribe' && Array.isArray(msg.scopes)) {
          for (const s of msg.scopes) {
            if (typeof s === 'string' && s !== 'global' && s !== `user:${meta.userId}`) {
              meta.scopes.delete(s);
              scopeSockets.get(s)?.delete(meta);
            }
          }
          ws.send(JSON.stringify({ type: 'unsubscribed', ackId }));
          return;
        }

        if (kind === 'typing' && meta.userId && typeof msg.scope === 'string') {
          if (meta.scopes.has(msg.scope)) {
            await publishRealtimeEvent(msg.scope, 'typing', {
              scope: msg.scope,
              userId: meta.userId,
              displayName: meta.displayName,
              isTyping: Boolean(msg.isTyping ?? true),
            });
          }
          return;
        }

        if (kind === 'replay' && typeof msg.sinceSeq === 'number') {
          const sinceSeq = Math.max(0, Math.floor(msg.sinceSeq));
          const allowedScopes = Array.from(meta.scopes);
          if (allowedScopes.length === 0) return;
          const events = await queryAll<{
            seq: number;
            scope: string;
            event_type: string;
            payload_json: string;
            created_at: string;
          }>(
            `SELECT seq, scope, event_type, payload_json, created_at
             FROM realtime_events
             WHERE seq > $1 AND scope = ANY($2::text[])
             ORDER BY seq ASC LIMIT 100`,
            [sinceSeq, allowedScopes]
          );
          for (const ev of events) {
            ws.send(
              JSON.stringify({
                type: 'event',
                seq: ev.seq,
                scope: ev.scope,
                eventType: ev.event_type,
                payload: JSON.parse(ev.payload_json || '{}'),
                timestamp: ev.created_at,
                replayed: true,
              })
            );
          }
          ws.send(JSON.stringify({ type: 'replay_done', ackId, count: events.length }));
        }
      })().catch((err) => {
        console.error('[WS message error]', err);
      });
    });

    ws.on('close', () => {
      void (async () => {
        await initPromise;
        sockets.delete(meta);
        removeAllSubscriptions(meta);
        if (meta.userId) {
          const set = userSockets.get(meta.userId);
          if (set) {
            set.delete(meta);
            if (set.size === 0) {
              userSockets.delete(meta.userId);
              await setUserPresence(meta.userId, { status: 'offline' });
            }
          }
        }
      })().catch(() => undefined);
    });
  });

  heartbeatTimer = setInterval(() => {
    for (const meta of sockets) {
      if (!meta.isAlive) {
        meta.ws.terminate();
        continue;
      }
      meta.isAlive = false;
      try {
        meta.ws.ping();
      } catch {
        // ignore ping failure
      }
    }
  }, 25000);
}

export async function getRealtimeHealthStats() {
  const uniqueUsersOnline = new Set<string>();
  for (const [uid, set] of userSockets.entries()) {
    if (set.size > 0) uniqueUsersOnline.add(uid);
  }
  const latestSeq =
    (await queryOne<{ s: number }>('SELECT COALESCE(MAX(seq), 0)::int as s FROM realtime_events'))?.s ?? 0;
  return {
    activeWebSockets: sockets.size,
    authenticatedUsersConnected: uniqueUsersOnline.size,
    activeScopeRooms: scopeSockets.size,
    latestEventSeq: latestSeq,
    uptimeSec: Math.round(process.uptime()),
  };
}

export function shutdownRealtimeWebSocket() {
  if (heartbeatTimer) {
    clearInterval(heartbeatTimer);
    heartbeatTimer = null;
  }
  if (wssInstance) {
    for (const meta of sockets) {
      try {
        meta.ws.close(1001, 'Server shutting down');
      } catch {
        // ignore
      }
    }
    wssInstance.close();
    wssInstance = null;
  }
}
