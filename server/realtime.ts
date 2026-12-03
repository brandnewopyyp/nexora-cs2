import type http from 'node:http';
import crypto from 'node:crypto';
import { WebSocket, WebSocketServer } from 'ws';
import { authenticateToken } from './auth.ts';
import { db } from './db.ts';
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

function canUserSubscribeScope(userId: string | null, scope: string): boolean {
  if (scope === 'global' || scope.startsWith('tournament:')) return true;
  if (!userId) {
    // Guests may subscribe to public community channels only
    if (scope.startsWith('channel:')) {
      const chId = scope.slice('channel:'.length);
      const ch = db
        .prepare("SELECT category, is_private FROM chat_channels WHERE id = ?")
        .get(chId) as { category: string; is_private: number } | undefined;
      return Boolean(ch && ch.category === 'community' && ch.is_private === 0);
    }
    return false;
  }

  if (scope === `user:${userId}`) return true;
  if (scope.startsWith('user:')) return false;

  if (scope.startsWith('channel:')) {
    const chId = scope.slice('channel:'.length);
    const ch = db
      .prepare('SELECT category, scope_id, is_private FROM chat_channels WHERE id = ?')
      .get(chId) as { category: string; scope_id: string | null; is_private: number } | undefined;
    if (!ch) return false;
    if (ch.category === 'community' && ch.is_private === 0) return true;
    if (ch.category === 'clan' && ch.scope_id) {
      const mem = db
        .prepare('SELECT role FROM clan_members WHERE clan_id = ? AND user_id = ?')
        .get(ch.scope_id, userId) as { role: string } | undefined;
      if (!mem) return false;
      if (chId.startsWith('ch_clan_off_') && mem.role === 'Member') return false;
      return true;
    }
    return false;
  }

  if (scope.startsWith('dm:')) {
    const convId = scope.slice('dm:'.length);
    const mem = db
      .prepare('SELECT 1 FROM conversation_members WHERE conversation_id = ? AND user_id = ?')
      .get(convId, userId);
    return Boolean(mem);
  }

  if (scope.startsWith('clan:')) {
    const clanId = scope.slice('clan:'.length);
    const mem = db
      .prepare('SELECT 1 FROM clan_members WHERE clan_id = ? AND user_id = ?')
      .get(clanId, userId);
    return Boolean(mem);
  }

  if (scope.startsWith('party:')) {
    const partyId = scope.slice('party:'.length);
    const mem = db
      .prepare('SELECT 1 FROM party_members WHERE party_id = ? AND user_id = ?')
      .get(partyId, userId);
    return Boolean(mem);
  }

  if (scope.startsWith('match:')) {
    const lobbyOrMatchId = scope.slice('match:'.length);
    const inLobby = db
      .prepare('SELECT 1 FROM match_lobby_players WHERE lobby_id = ? AND user_id = ?')
      .get(lobbyOrMatchId, userId);
    if (inLobby) return true;
    // Public spectators can watch live match scoreboard scope if lobby exists
    const pubLobby = db
      .prepare("SELECT 1 FROM match_lobbies WHERE (id = ? OR match_id = ?) AND status IN ('live', 'completed')")
      .get(lobbyOrMatchId, lobbyOrMatchId);
    return Boolean(pubLobby);
  }

  return false;
}

function addScopeSubscription(meta: SocketMeta, scope: string) {
  if (!canUserSubscribeScope(meta.userId, scope)) return false;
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

export function setUserPresence(
  userId: string,
  patch: {
    status?: 'online' | 'away' | 'busy' | 'in_lobby' | 'in_match' | 'invisible' | 'offline';
    manualStatus?: string;
    activityText?: string;
    lobbyId?: string | null;
    matchId?: string | null;
    serverId?: string | null;
  }
) {
  const now = new Date().toISOString();
  const existing = db
    .prepare('SELECT * FROM user_presence WHERE user_id = ?')
    .get(userId) as Record<string, unknown> | undefined;

  const manualStatus = patch.manualStatus ?? String(existing?.manual_status ?? 'auto');
  let effectiveStatus = patch.status ?? String(existing?.status ?? 'online');
  if (manualStatus === 'invisible') effectiveStatus = 'invisible';
  else if (manualStatus === 'away' && !patch.lobbyId && !patch.matchId) effectiveStatus = 'away';
  else if (manualStatus === 'busy' && !patch.lobbyId && !patch.matchId) effectiveStatus = 'busy';

  db.prepare(
    `INSERT INTO user_presence (user_id, status, manual_status, activity_text, lobby_id, match_id, server_id, last_heartbeat_at, updated_at)
     VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?)
     ON CONFLICT(user_id) DO UPDATE SET
       status = excluded.status,
       manual_status = excluded.manual_status,
       activity_text = excluded.activity_text,
       lobby_id = excluded.lobby_id,
       match_id = excluded.match_id,
       server_id = excluded.server_id,
       last_heartbeat_at = excluded.last_heartbeat_at,
       updated_at = excluded.updated_at`
  ).run(
    userId,
    effectiveStatus,
    manualStatus,
    patch.activityText ?? String(existing?.activity_text ?? ''),
    patch.lobbyId !== undefined ? patch.lobbyId : (existing?.lobby_id ? String(existing.lobby_id) : null),
    patch.matchId !== undefined ? patch.matchId : (existing?.match_id ? String(existing.match_id) : null),
    patch.serverId !== undefined ? patch.serverId : (existing?.server_id ? String(existing.server_id) : null),
    now,
    now
  );

  db.prepare('UPDATE users SET last_seen_at = ? WHERE id = ?').run(now, userId);

  const visibleStatus = effectiveStatus === 'invisible' ? 'offline' : effectiveStatus;
  publishRealtimeEvent('global', 'presence_update', {
    userId,
    status: visibleStatus,
    activityText: patch.activityText ?? String(existing?.activity_text ?? ''),
    updatedAt: now,
  });
}

export function getEffectiveUserPresence(userId: string, viewerId?: string | null): {
  status: string;
  activityText: string;
  lastHeartbeatAt: string | null;
} {
  const row = db
    .prepare(
      `SELECT up.*, u.presence_privacy, u.last_seen_at
       FROM users u
       LEFT JOIN user_presence up ON up.user_id = u.id
       WHERE u.id = ?`
    )
    .get(userId) as Record<string, unknown> | undefined;

  if (!row) return { status: 'offline', activityText: '', lastHeartbeatAt: null };
  const isSelf = viewerId === userId;
  const privacy = String(row.presence_privacy || 'everyone');
  if (!isSelf && privacy === 'nobody') {
    return { status: 'offline', activityText: '', lastHeartbeatAt: null };
  }
  if (!isSelf && privacy === 'friends' && viewerId) {
    const fr = db
      .prepare("SELECT 1 FROM friends WHERE user_id = ? AND friend_id = ? AND status = 'accepted'")
      .get(userId, viewerId);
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

export function publishRealtimeEvent(scope: string, eventType: string, payload: unknown): number {
  const now = new Date().toISOString();
  const payloadJson = JSON.stringify(payload ?? {});
  const info = db
    .prepare(
      `INSERT INTO realtime_events (scope, event_type, payload_json, created_at)
       VALUES (?, ?, ?, ?)`
    )
    .run(scope, eventType, payloadJson, now);
  const seq = Number(info.lastInsertRowid);

  // Prune old replay log periodically to keep SQLite compact
  if (seq % 200 === 0) {
    db.prepare('DELETE FROM realtime_events WHERE seq < ?').run(seq - 2500);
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

export function emitNotificationToUser(params: {
  userId: string;
  title: string;
  body: string;
  category: string;
  actionUrl?: string | null;
  actorId?: string | null;
  actorName?: string | null;
  actorAvatar?: string | null;
  meta?: Record<string, unknown>;
}) {
  const id = `ntf_${crypto.randomUUID().slice(0, 12)}`;
  const now = new Date().toISOString();
  const metaJson = JSON.stringify(params.meta ?? {});
  db.prepare(
    `INSERT INTO notifications (id, user_id, title, body, category, read, action_url, actor_id, actor_name, actor_avatar, meta_json, created_at)
     VALUES (?, ?, ?, ?, ?, 0, ?, ?, ?, ?, ?, ?)`
  ).run(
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
    now
  );

  publishRealtimeEvent(`user:${params.userId}`, 'notification', {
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
      // Allow other handlers (or close cleanly if unhandled)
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
    const authUser = authenticateToken(queryToken || cookieToken);

    const meta: SocketMeta = {
      ws,
      connectionId: crypto.randomUUID(),
      userId: authUser?.id ?? null,
      displayName: authUser?.displayName ?? null,
      scopes: new Set(),
      isAlive: true,
      rateTokens: 30,
      lastRateReset: Date.now(),
      connectedAt: new Date().toISOString(),
    };

    sockets.add(meta);
    if (meta.userId) {
      let set = userSockets.get(meta.userId);
      if (!set) {
        set = new Set();
        userSockets.set(meta.userId, set);
      }
      set.add(meta);
      addScopeSubscription(meta, `user:${meta.userId}`);
      setUserPresence(meta.userId, { status: 'online' });
    }
    addScopeSubscription(meta, 'global');

    const latestRow = db.prepare('SELECT COALESCE(MAX(seq), 0) as max_seq FROM realtime_events').get() as {
      max_seq: number;
    };
    ws.send(
      JSON.stringify({
        type: 'hello',
        connectionId: meta.connectionId,
        authenticated: Boolean(meta.userId),
        userId: meta.userId,
        latestSeq: latestRow.max_seq,
        serverTime: new Date().toISOString(),
      })
    );

    ws.on('pong', () => {
      meta.isAlive = true;
      if (meta.userId) {
        db.prepare('UPDATE user_presence SET last_heartbeat_at = ? WHERE user_id = ?').run(
          new Date().toISOString(),
          meta.userId
        );
      }
    });

    ws.on('message', (raw) => {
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
          db.prepare('UPDATE user_presence SET last_heartbeat_at = ? WHERE user_id = ?').run(
            new Date().toISOString(),
            meta.userId
          );
        }
        ws.send(JSON.stringify({ type: 'pong', ackId, serverTime: new Date().toISOString() }));
        return;
      }

      if (kind === 'auth' && typeof msg.token === 'string') {
        const nextUser = authenticateToken(msg.token);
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
          addScopeSubscription(meta, `user:${nextUser.id}`);
          setUserPresence(nextUser.id, { status: 'online' });
          ws.send(JSON.stringify({ type: 'auth_ok', ackId, userId: nextUser.id }));
        } else {
          ws.send(JSON.stringify({ type: 'auth_error', ackId, error: 'Invalid token' }));
        }
        return;
      }

      if (kind === 'subscribe' && Array.isArray(msg.scopes)) {
        const granted: string[] = [];
        for (const s of msg.scopes.slice(0, 20)) {
          if (typeof s === 'string' && addScopeSubscription(meta, s)) {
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
          publishRealtimeEvent(msg.scope, 'typing', {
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
        const placeholders = allowedScopes.map(() => '?').join(',');
        const events = db
          .prepare(
            `SELECT seq, scope, event_type, payload_json, created_at
             FROM realtime_events
             WHERE seq > ? AND scope IN (${placeholders})
             ORDER BY seq ASC LIMIT 100`
          )
          .all(sinceSeq, ...allowedScopes) as Array<{
          seq: number;
          scope: string;
          event_type: string;
          payload_json: string;
          created_at: string;
        }>;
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
    });

    ws.on('close', () => {
      sockets.delete(meta);
      removeAllSubscriptions(meta);
      if (meta.userId) {
        const set = userSockets.get(meta.userId);
        if (set) {
          set.delete(meta);
          if (set.size === 0) {
            userSockets.delete(meta.userId);
            setUserPresence(meta.userId, { status: 'offline' });
          }
        }
      }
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

export function getRealtimeHealthStats() {
  const uniqueUsersOnline = new Set<string>();
  for (const [uid, set] of userSockets.entries()) {
    if (set.size > 0) uniqueUsersOnline.add(uid);
  }
  const latestSeq = (db.prepare('SELECT COALESCE(MAX(seq), 0) as s FROM realtime_events').get() as { s: number }).s;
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
