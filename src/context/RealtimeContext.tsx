import { createContext, useCallback, useContext, useEffect, useRef, useState } from 'react';
import type { ReactNode } from 'react';
import { useNexora } from './NexoraContext';
import type {
  MatchLobbyRecord,
  NotificationRecord,
  PartyInvitationRecord,
  PartyRecord,
  PresenceStatus,
} from '../types/nexora';

export interface RealtimeEventEnvelope {
  seq: number;
  scope: string;
  eventType: string;
  payload: Record<string, unknown>;
  timestamp: string;
  replayed?: boolean;
}

type EventListener = (event: RealtimeEventEnvelope) => void;

interface TypingUser {
  userId: string;
  displayName: string;
  expiresAt: number;
}

interface RealtimeContextValue {
  wsStatus: 'connecting' | 'connected' | 'reconnecting' | 'offline';
  latestSeq: number;
  presenceMap: Record<string, { status: PresenceStatus; activityText: string; updatedAt?: string }>;
  typingByScope: Record<string, TypingUser[]>;
  notifications: NotificationRecord[];
  unreadNotificationCount: number;
  liveToasts: NotificationRecord[];
  dismissLiveToast: (id: string) => void;
  markNotificationRead: (id: string) => Promise<void>;
  markAllNotificationsRead: () => Promise<void>;
  deleteNotification: (id: string) => Promise<void>;
  refreshNotifications: () => Promise<void>;
  activeParty: PartyRecord | null;
  partyInvitations: PartyInvitationRecord[];
  refreshPartyState: () => Promise<void>;
  activeLobby: MatchLobbyRecord | null;
  setActiveLobby: (lobby: MatchLobbyRecord | null) => void;
  refreshActiveLobby: () => Promise<void>;
  friendsDrawerOpen: boolean;
  setFriendsDrawerOpen: (open: boolean) => void;
  chatDrawerOpen: boolean;
  setChatDrawerOpen: (open: boolean) => void;
  subscribeScopes: (scopes: string[]) => void;
  unsubscribeScopes: (scopes: string[]) => void;
  sendTyping: (scope: string, isTyping?: boolean) => void;
  onEvent: (listener: EventListener) => () => void;
  setOwnPresence: (status: 'auto' | 'online' | 'away' | 'busy' | 'invisible', activityText?: string) => Promise<void>;
}

const RealtimeContext = createContext<RealtimeContextValue | null>(null);

function playSoftNotificationTone() {
  try {
    const AudioCtx = window.AudioContext || (window as unknown as { webkitAudioContext?: typeof AudioContext }).webkitAudioContext;
    if (!AudioCtx) return;
    const ctx = new AudioCtx();
    const osc = ctx.createOscillator();
    const gain = ctx.createGain();
    osc.type = 'sine';
    osc.frequency.setValueAtTime(587.33, ctx.currentTime); // D5 gentle chime
    osc.frequency.exponentialRampToValueAtTime(880, ctx.currentTime + 0.09);
    gain.gain.setValueAtTime(0.001, ctx.currentTime);
    gain.gain.exponentialRampToValueAtTime(0.035, ctx.currentTime + 0.02);
    gain.gain.exponentialRampToValueAtTime(0.0001, ctx.currentTime + 0.24);
    osc.connect(gain);
    gain.connect(ctx.destination);
    osc.start();
    osc.stop(ctx.currentTime + 0.25);
    setTimeout(() => {
      ctx.close().catch(() => {});
    }, 320);
  } catch {
    // ignore autoplay restriction if audio context cannot unlock yet
  }
}

export function RealtimeProvider({ children }: { children: ReactNode }) {
  const { user, sessionToken, apiFetch, navigate } = useNexora();
  const [wsStatus, setWsStatus] = useState<'connecting' | 'connected' | 'reconnecting' | 'offline'>('connecting');
  const [latestSeq, setLatestSeq] = useState(0);
  const latestSeqRef = useRef(0);
  const [presenceMap, setPresenceMap] = useState<
    Record<string, { status: PresenceStatus; activityText: string; updatedAt?: string }>
  >({});
  const [typingByScope, setTypingByScope] = useState<Record<string, TypingUser[]>>({});
  const [notifications, setNotifications] = useState<NotificationRecord[]>([]);
  const [liveToasts, setLiveToasts] = useState<NotificationRecord[]>([]);
  const [activeParty, setActiveParty] = useState<PartyRecord | null>(null);
  const [partyInvitations, setPartyInvitations] = useState<PartyInvitationRecord[]>([]);
  const [activeLobby, setActiveLobby] = useState<MatchLobbyRecord | null>(null);
  const [friendsDrawerOpen, setFriendsDrawerOpen] = useState(false);
  const [chatDrawerOpen, setChatDrawerOpen] = useState(false);

  const wsRef = useRef<WebSocket | null>(null);
  const subscribedScopesRef = useRef<Set<string>>(new Set(['global']));
  const listenersRef = useRef<Set<EventListener>>(new Set());
  const userRef = useRef(user);
  userRef.current = user;
  const sessionTokenRef = useRef(sessionToken);
  sessionTokenRef.current = sessionToken;
  const retryAttemptRef = useRef(0);
  const reconnectTimerRef = useRef<number | null>(null);
  const lastTypingSentRef = useRef<Record<string, number>>({});

  const refreshNotifications = useCallback(async () => {
    if (!userRef.current) {
      setNotifications([]);
      return;
    }
    try {
      const res = await apiFetch<{ notifications: NotificationRecord[] }>('/api/notifications?limit=40');
      setNotifications(res.notifications || []);
    } catch {
      // ignore if offline
    }
  }, [apiFetch]);

  const refreshPartyState = useCallback(async () => {
    if (!userRef.current) {
      setActiveParty(null);
      setPartyInvitations([]);
      return;
    }
    try {
      const res = await apiFetch<{ party: PartyRecord | null; invitations: PartyInvitationRecord[] }>('/api/parties/me');
      setActiveParty(res.party || null);
      setPartyInvitations(res.invitations || []);
    } catch {
      // ignore
    }
  }, [apiFetch]);

  const refreshActiveLobby = useCallback(async () => {
    if (!userRef.current) {
      setActiveLobby(null);
      return;
    }
    try {
      const res = await apiFetch<{ lobby: MatchLobbyRecord | null }>('/api/matchmaking/active');
      setActiveLobby(res.lobby || null);
    } catch {
      // ignore
    }
  }, [apiFetch]);

  useEffect(() => {
    if (user?.id) {
      refreshNotifications();
      refreshPartyState();
      refreshActiveLobby();
    } else {
      setNotifications([]);
      setActiveParty(null);
      setPartyInvitations([]);
      setActiveLobby(null);
    }
  }, [user?.id, refreshNotifications, refreshPartyState, refreshActiveLobby]);

  const sendFrame = useCallback((obj: Record<string, unknown>) => {
    const ws = wsRef.current;
    if (ws && ws.readyState === WebSocket.OPEN) {
      ws.send(JSON.stringify(obj));
    }
  }, []);

  const subscribeScopes = useCallback(
    (scopes: string[]) => {
      const next: string[] = [];
      for (const s of scopes) {
        if (!subscribedScopesRef.current.has(s)) {
          subscribedScopesRef.current.add(s);
          next.push(s);
        }
      }
      if (next.length > 0) {
        sendFrame({ type: 'subscribe', scopes: next });
      }
    },
    [sendFrame]
  );

  const unsubscribeScopes = useCallback(
    (scopes: string[]) => {
      const removed: string[] = [];
      for (const s of scopes) {
        if (s !== 'global' && subscribedScopesRef.current.has(s)) {
          subscribedScopesRef.current.delete(s);
          removed.push(s);
        }
      }
      if (removed.length > 0) {
        sendFrame({ type: 'unsubscribe', scopes: removed });
      }
    },
    [sendFrame]
  );

  // Sync party & lobby room subscriptions automatically
  useEffect(() => {
    const toSub: string[] = [];
    if (activeParty?.id) toSub.push(`party:${activeParty.id}`);
    if (activeLobby?.id) toSub.push(`match:${activeLobby.id}`);
    if (user?.clanId) toSub.push(`clan:${user.clanId}`);
    if (toSub.length > 0) subscribeScopes(toSub);
  }, [activeParty?.id, activeLobby?.id, user?.clanId, subscribeScopes]);

  // Connect & maintain WebSocket lifecycle
  useEffect(() => {
    let disposed = false;

    const connect = () => {
      if (disposed) return;
      setWsStatus(retryAttemptRef.current > 0 ? 'reconnecting' : 'connecting');
      const proto = window.location.protocol === 'https:' ? 'wss:' : 'ws:';
      const url = `${proto}//${window.location.host}/ws`;
      let ws: WebSocket;
      try {
        ws = new WebSocket(url);
      } catch {
        setWsStatus('offline');
        return;
      }
      wsRef.current = ws;

      ws.onopen = () => {
        retryAttemptRef.current = 0;
        setWsStatus('connected');
        if (sessionTokenRef.current) {
          ws.send(JSON.stringify({ type: 'auth', token: sessionTokenRef.current }));
        }
        const scopes = Array.from(subscribedScopesRef.current);
        if (scopes.length > 0) {
          ws.send(JSON.stringify({ type: 'subscribe', scopes }));
        }
        if (latestSeqRef.current > 0) {
          ws.send(JSON.stringify({ type: 'replay', sinceSeq: latestSeqRef.current }));
        }
      };

      ws.onmessage = (evt) => {
        let data: Record<string, unknown>;
        try {
          data = JSON.parse(String(evt.data)) as Record<string, unknown>;
        } catch {
          return;
        }

        if (data.type === 'hello') {
          const srvSeq = Number(data.latestSeq || 0);
          if (latestSeqRef.current === 0 && srvSeq > 0) {
            latestSeqRef.current = srvSeq;
            setLatestSeq(srvSeq);
          }
          return;
        }

        if (data.type === 'scope_revoked' && typeof data.scope === 'string') {
          subscribedScopesRef.current.delete(data.scope);
          return;
        }

        if (data.type === 'event') {
          const seq = Number(data.seq || 0);
          if (seq > latestSeqRef.current) {
            latestSeqRef.current = seq;
            setLatestSeq(seq);
          }
          const envelope: RealtimeEventEnvelope = {
            seq,
            scope: String(data.scope || ''),
            eventType: String(data.eventType || ''),
            payload: (data.payload as Record<string, unknown>) || {},
            timestamp: String(data.timestamp || new Date().toISOString()),
            replayed: Boolean(data.replayed),
          };

          // Built-in handlers
          if (envelope.eventType === 'presence_update') {
            const uid = String(envelope.payload.userId || '');
            if (uid) {
              setPresenceMap((prev) => ({
                ...prev,
                [uid]: {
                  status: String(envelope.payload.status || 'online') as PresenceStatus,
                  activityText: String(envelope.payload.activityText || ''),
                  updatedAt: String(envelope.payload.updatedAt || envelope.timestamp),
                },
              }));
            }
          } else if (envelope.eventType === 'typing') {
            const scope = String(envelope.payload.scope || envelope.scope);
            const uid = String(envelope.payload.userId || '');
            const displayName = String(envelope.payload.displayName || 'Player');
            const isTyping = Boolean(envelope.payload.isTyping);
            if (uid && uid !== userRef.current?.id) {
              setTypingByScope((prev) => {
                const current = (prev[scope] || []).filter((t) => t.userId !== uid && t.expiresAt > Date.now());
                if (isTyping) {
                  current.push({ userId: uid, displayName, expiresAt: Date.now() + 4000 });
                }
                return { ...prev, [scope]: current };
              });
            }
          } else if (envelope.eventType === 'notification') {
            const notif = envelope.payload as unknown as NotificationRecord;
            if (notif?.id) {
              setNotifications((prev) => (prev.some((n) => n.id === notif.id) ? prev : [notif, ...prev].slice(0, 60)));
              if (!envelope.replayed && !userRef.current?.quietMode) {
                setLiveToasts((prev) => [notif, ...prev].slice(0, 4));
                setTimeout(() => {
                  setLiveToasts((prev) => prev.filter((t) => t.id !== notif.id));
                }, 5500);
                if (userRef.current?.notifSoundEnabled !== false) {
                  playSoftNotificationTone();
                }
              }
            }
          } else if (
            envelope.eventType === 'party_updated' ||
            envelope.eventType === 'party_disbanded' ||
            envelope.eventType === 'party_invite'
          ) {
            refreshPartyState();
          } else if (
            envelope.eventType === 'match_found' ||
            envelope.eventType === 'lobby_updated' ||
            envelope.eventType === 'match_live_event'
          ) {
            const lobbyPayload = envelope.payload.lobby as MatchLobbyRecord | undefined;
            if (lobbyPayload?.id) {
              setActiveLobby(lobbyPayload);
              if (envelope.eventType === 'match_found' && !envelope.replayed && lobbyPayload.status === 'veto') {
                navigate('match-lobby', lobbyPayload.id);
              }
            } else {
              refreshActiveLobby();
            }
          }

          for (const listener of listenersRef.current) {
            try {
              listener(envelope);
            } catch {
              // protect loop
            }
          }
        }
      };

      ws.onclose = () => {
        if (disposed) return;
        setWsStatus('reconnecting');
        const delay = Math.min(12000, 900 * Math.pow(1.6, retryAttemptRef.current));
        retryAttemptRef.current += 1;
        reconnectTimerRef.current = window.setTimeout(connect, delay);
      };

      ws.onerror = () => {
        // triggers onclose
      };
    };

    connect();

    const heartbeat = window.setInterval(() => {
      if (wsRef.current?.readyState === WebSocket.OPEN) {
        wsRef.current.send(JSON.stringify({ type: 'ping' }));
      }
      // Clean stale typing indicators
      setTypingByScope((prev) => {
        const now = Date.now();
        let changed = false;
        const next: Record<string, TypingUser[]> = {};
        for (const [scope, list] of Object.entries(prev)) {
          const valid = list.filter((u) => u.expiresAt > now);
          if (valid.length !== list.length) changed = true;
          if (valid.length > 0) next[scope] = valid;
        }
        return changed ? next : prev;
      });
    }, 15000);

    return () => {
      disposed = true;
      window.clearInterval(heartbeat);
      if (reconnectTimerRef.current) window.clearTimeout(reconnectTimerRef.current);
      wsRef.current?.close();
      wsRef.current = null;
    };
  }, [navigate, refreshActiveLobby, refreshPartyState]);

  // Re-authenticate active socket when user logs in via Steam/Password token
  useEffect(() => {
    if (sessionToken && wsRef.current?.readyState === WebSocket.OPEN) {
      wsRef.current.send(JSON.stringify({ type: 'auth', token: sessionToken }));
    }
  }, [sessionToken]);

  const sendTyping = useCallback(
    (scope: string, isTyping = true) => {
      if (!userRef.current) return;
      const now = Date.now();
      if (isTyping && now - (lastTypingSentRef.current[scope] || 0) < 1600) return;
      lastTypingSentRef.current[scope] = now;
      sendFrame({ type: 'typing', scope, isTyping });
    },
    [sendFrame]
  );

  const onEvent = useCallback((listener: EventListener) => {
    listenersRef.current.add(listener);
    return () => {
      listenersRef.current.delete(listener);
    };
  }, []);

  const dismissLiveToast = useCallback((id: string) => {
    setLiveToasts((prev) => prev.filter((t) => t.id !== id));
  }, []);

  const markNotificationRead = useCallback(
    async (id: string) => {
      setNotifications((prev) => prev.map((n) => (n.id === id ? { ...n, read: true } : n)));
      await apiFetch(`/api/notifications/${encodeURIComponent(id)}/read`, { method: 'PATCH' }).catch(() => {});
    },
    [apiFetch]
  );

  const markAllNotificationsRead = useCallback(async () => {
    setNotifications((prev) => prev.map((n) => ({ ...n, read: true })));
    await apiFetch('/api/notifications/read-all', { method: 'POST' }).catch(() => {});
  }, [apiFetch]);

  const deleteNotification = useCallback(
    async (id: string) => {
      setNotifications((prev) => prev.filter((n) => n.id !== id));
      await apiFetch(`/api/notifications/${encodeURIComponent(id)}`, { method: 'DELETE' }).catch(() => {});
    },
    [apiFetch]
  );

  const setOwnPresence = useCallback(
    async (status: 'auto' | 'online' | 'away' | 'busy' | 'invisible', activityText?: string) => {
      await apiFetch('/api/presence', {
        method: 'POST',
        body: JSON.stringify({ status, activityText }),
      });
    },
    [apiFetch]
  );

  const unreadNotificationCount = notifications.filter((n) => !n.read).length;

  return (
    <RealtimeContext.Provider
      value={{
        wsStatus,
        latestSeq,
        presenceMap,
        typingByScope,
        notifications,
        unreadNotificationCount,
        liveToasts,
        dismissLiveToast,
        markNotificationRead,
        markAllNotificationsRead,
        deleteNotification,
        refreshNotifications,
        activeParty,
        partyInvitations,
        refreshPartyState,
        activeLobby,
        setActiveLobby,
        refreshActiveLobby,
        friendsDrawerOpen,
        setFriendsDrawerOpen,
        chatDrawerOpen,
        setChatDrawerOpen,
        subscribeScopes,
        unsubscribeScopes,
        sendTyping,
        onEvent,
        setOwnPresence,
      }}
    >
      {children}
    </RealtimeContext.Provider>
  );
}

export function useRealtime() {
  const ctx = useContext(RealtimeContext);
  if (!ctx) throw new Error('useRealtime must be used inside RealtimeProvider');
  return ctx;
}
