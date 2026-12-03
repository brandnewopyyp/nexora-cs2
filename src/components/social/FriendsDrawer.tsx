import { useCallback, useEffect, useState } from 'react';
import { AnimatePresence, motion } from 'motion/react';
import {
  Check,
  MessageSquare,
  Search,
  Star,
  UserPlus,
  Users,
  UserX,
  X,
} from 'lucide-react';
import { useNexora } from '../../context/NexoraContext';
import { useRealtime } from '../../context/RealtimeContext';
import { AvatarWithFrame } from '../profile/AvatarWithFrame';
import { SPRING_GENTLE } from '../ui/MotionPrimitives';
import type { FriendRecord, PresenceStatus } from '../../types/nexora';

function presenceLabel(status: PresenceStatus, lang: 'mn' | 'en') {
  switch (status) {
    case 'online':
      return { text: lang === 'mn' ? 'Онлайн' : 'Online', color: '#59D98E' };
    case 'in_lobby':
      return { text: lang === 'mn' ? 'Лоббид' : 'In Lobby', color: '#38BDF8' };
    case 'in_match':
      return { text: lang === 'mn' ? 'Тоглож байна' : 'In Match', color: '#F2CB7B' };
    case 'away':
      return { text: lang === 'mn' ? 'Түр эзгүй' : 'Away', color: '#F59E0B' };
    case 'busy':
      return { text: lang === 'mn' ? 'Завгүй' : 'Busy', color: '#F05252' };
    case 'invisible':
    case 'offline':
    default:
      return { text: lang === 'mn' ? 'Офлайн' : 'Offline', color: '#64748B' };
  }
}

export function FriendsDrawer() {
  const { user, apiFetch, lang, navigate, showToast } = useNexora();
  const {
    friendsDrawerOpen,
    setFriendsDrawerOpen,
    presenceMap,
    setOwnPresence,
    refreshPartyState,
    onEvent,
  } = useRealtime();

  const [friends, setFriends] = useState<FriendRecord[]>([]);
  const [incoming, setIncoming] = useState<FriendRecord[]>([]);
  const [outgoing, setOutgoing] = useState<FriendRecord[]>([]);
  const [blocked, setBlocked] = useState<Array<{ userId: string; displayName: string; avatarUrl: string }>>([]);
  const [teammates, setTeammates] = useState<Array<{ userId: string; displayName: string; matchesTogether: number; presenceStatus: PresenceStatus }>>([]);
  const [tab, setTab] = useState<'friends' | 'requests' | 'teammates' | 'blocked'>('friends');
  const [addUsername, setAddUsername] = useState('');
  const [searchFilter, setSearchFilter] = useState('');
  const [myStatus, setMyStatus] = useState<'auto' | 'online' | 'away' | 'busy' | 'invisible'>('auto');

  const loadFriends = useCallback(async () => {
    if (!user) return;
    try {
      const res = await apiFetch<{
        friends: FriendRecord[];
        incoming: FriendRecord[];
        outgoing: FriendRecord[];
        blocked: Array<{ userId: string; displayName: string; avatarUrl: string }>;
        recentTeammates: Array<{ userId: string; displayName: string; matchesTogether: number; presenceStatus: PresenceStatus }>;
      }>('/api/friends');
      setFriends(res.friends || []);
      setIncoming(res.incoming || []);
      setOutgoing(res.outgoing || []);
      setBlocked(res.blocked || []);
      setTeammates(res.recentTeammates || []);
    } catch {
      // ignore
    }
  }, [apiFetch, user]);

  useEffect(() => {
    if (friendsDrawerOpen && user) {
      loadFriends();
    }
  }, [friendsDrawerOpen, user, loadFriends]);

  useEffect(() => {
    return onEvent((ev) => {
      if (ev.eventType === 'friend_request' || ev.eventType === 'friend_accepted') {
        loadFriends();
      }
    });
  }, [onEvent, loadFriends]);

  const handleAddFriend = async () => {
    if (!addUsername.trim()) return;
    try {
      await apiFetch('/api/friends/request', {
        method: 'POST',
        body: JSON.stringify({ username: addUsername.trim() }),
      });
      setAddUsername('');
      await loadFriends();
      showToast(lang === 'mn' ? 'Найзын хүсэлт илгээгдлээ' : 'Friend request sent');
    } catch (err) {
      showToast((err as Error).message);
    }
  };

  const handleInviteParty = async (friendId: string, name: string) => {
    try {
      await apiFetch('/api/parties/invite', {
        method: 'POST',
        body: JSON.stringify({ inviteeId: friendId }),
      });
      await refreshPartyState();
      showToast(lang === 'mn' ? `${name}-г бүлэгт урилаа` : `Invited ${name}`);
    } catch (err) {
      showToast((err as Error).message);
    }
  };

  const handleOpenDm = async (friendId: string) => {
    try {
      const res = await apiFetch<{ conversationId: string }>('/api/dms/conversations', {
        method: 'POST',
        body: JSON.stringify({ participantIds: [friendId] }),
      });
      setFriendsDrawerOpen(false);
      navigate('community', `dm:${res.conversationId}`);
    } catch (err) {
      showToast((err as Error).message);
    }
  };

  const filteredFriends = friends
    .map((f) => {
      const live = presenceMap[f.userId];
      return {
        ...f,
        presenceStatus: live ? live.status : f.presenceStatus,
        activityText: live ? live.activityText : f.activityText,
      };
    })
    .filter((f) => !searchFilter.trim() || f.displayName.toLowerCase().includes(searchFilter.toLowerCase()))
    .sort((a, b) => Number(b.isFavorite) - Number(a.isFavorite) || (a.presenceStatus === 'offline' ? 1 : -1));

  return (
    <AnimatePresence>
      {friendsDrawerOpen && (
        <div className="fixed inset-0 z-50 flex justify-end">
          <motion.div
            initial={{ opacity: 0 }}
            animate={{ opacity: 1 }}
            exit={{ opacity: 0 }}
            className="fixed inset-0 bg-black/60"
            onClick={() => setFriendsDrawerOpen(false)}
          />
          <motion.aside
            initial={{ x: '100%' }}
            animate={{ x: 0 }}
            exit={{ x: '100%' }}
            transition={SPRING_GENTLE}
            className="relative z-10 flex h-full w-full max-w-sm flex-col border-l border-white/15 nx-glass-overlay text-[var(--nx-text)] shadow-2xl"
          >
            <div className="flex items-center justify-between border-b border-white/10 px-4 py-3.5">
              <div className="flex items-center gap-2">
                <Users className="h-4 w-4 text-[var(--nx-accent)]" />
                <h2 className="font-display text-sm font-bold">
                  {lang === 'mn' ? 'Найзууд & Статус' : 'Friends & Presence'}
                </h2>
              </div>
              <button
                type="button"
                onClick={() => setFriendsDrawerOpen(false)}
                className="rounded-lg p-1.5 text-[var(--nx-muted)] hover:bg-white/10 hover:text-white"
              >
                <X className="h-4 w-4" />
              </button>
            </div>

            {!user ? (
              <div className="p-6 text-center text-xs text-[var(--nx-muted)]">
                {lang === 'mn' ? 'Найзуудын жагсаалтыг харахын тулд нэвтэрнэ үү.' : 'Sign in to view friends and send lobby invites.'}
              </div>
            ) : (
              <>
                {/* Presence Selector */}
                <div className="border-b border-white/10 px-4 py-3 space-y-2">
                  <div className="flex items-center justify-between gap-2 text-xs">
                    <span className="text-[var(--nx-muted)]">{lang === 'mn' ? 'Миний төлөв' : 'My Status'}</span>
                    <select
                      value={myStatus}
                      onChange={(e) => {
                        const val = e.target.value as typeof myStatus;
                        setMyStatus(val);
                        setOwnPresence(val).catch(() => {});
                      }}
                      className="rounded-lg border border-white/15 bg-black/50 px-2 py-1 text-xs text-white focus:outline-none"
                    >
                      <option value="auto">{lang === 'mn' ? 'Автомат (Онлайн)' : 'Auto (Online)'}</option>
                      <option value="online">{lang === 'mn' ? 'Онлайн' : 'Online'}</option>
                      <option value="away">{lang === 'mn' ? 'Түр эзгүй' : 'Away'}</option>
                      <option value="busy">{lang === 'mn' ? 'Завгүй' : 'Busy'}</option>
                      <option value="invisible">{lang === 'mn' ? 'Нууцлагдмал' : 'Invisible'}</option>
                    </select>
                  </div>

                  <div className="flex gap-1.5">
                    <input
                      value={addUsername}
                      onChange={(e) => setAddUsername(e.target.value)}
                      onKeyDown={(e) => e.key === 'Enter' && handleAddFriend()}
                      placeholder={lang === 'mn' ? 'Найз нэмэх (нэр)...' : 'Add friend by name...'}
                      className="flex-1 rounded-lg border border-white/12 bg-black/40 px-2.5 py-1.5 text-xs text-white placeholder:text-[var(--nx-muted)] focus:border-[var(--nx-accent)] focus:outline-none"
                    />
                    <button
                      type="button"
                      onClick={handleAddFriend}
                      className="rounded-lg bg-[var(--nx-accent)] px-2.5 py-1.5 text-xs font-semibold text-black hover:opacity-90"
                    >
                      <UserPlus className="h-3.5 w-3.5" />
                    </button>
                  </div>
                </div>

                {/* Filter Tabs */}
                <div className="flex border-b border-white/10 px-2 pt-2 gap-1 text-[11px]">
                  {[
                    { id: 'friends' as const, label: `${lang === 'mn' ? 'Найзууд' : 'Friends'} (${friends.length})` },
                    { id: 'requests' as const, label: `${lang === 'mn' ? 'Хүсэлт' : 'Requests'} (${incoming.length})` },
                    { id: 'teammates' as const, label: lang === 'mn' ? 'Хамт тоглосон' : 'Teammates' },
                    { id: 'blocked' as const, label: `${lang === 'mn' ? 'Хаасан' : 'Blocked'} (${blocked.length})` },
                  ].map((item) => (
                    <button
                      key={item.id}
                      type="button"
                      onClick={() => setTab(item.id)}
                      className={`px-2.5 py-1.5 rounded-t-lg font-medium whitespace-nowrap transition-colors ${
                        tab === item.id
                          ? 'bg-white/10 text-white border-b-2 border-[var(--nx-accent)]'
                          : 'text-[var(--nx-muted)] hover:text-white'
                      }`}
                    >
                      {item.label}
                    </button>
                  ))}
                </div>

                {tab === 'friends' && (
                  <div className="px-4 py-2 border-b border-white/10">
                    <div className="flex items-center gap-2 rounded-lg border border-white/10 bg-black/40 px-2.5 py-1.5">
                      <Search className="h-3.5 w-3.5 text-[var(--nx-muted)]" />
                      <input
                        value={searchFilter}
                        onChange={(e) => setSearchFilter(e.target.value)}
                        placeholder={lang === 'mn' ? 'Найз хайх...' : 'Filter friends...'}
                        className="w-full bg-transparent text-xs text-white placeholder:text-[var(--nx-muted)] focus:outline-none"
                      />
                    </div>
                  </div>
                )}

                <div className="flex-1 overflow-y-auto p-3 space-y-2">
                  {tab === 'friends' &&
                    (filteredFriends.length === 0 ? (
                      <div className="py-10 text-center text-xs text-[var(--nx-muted)]">
                        {lang === 'mn' ? 'Одоогоор найз бүртгэгдээгүй байна.' : 'No friends added yet.'}
                      </div>
                    ) : (
                      filteredFriends.map((f) => {
                        const pres = presenceLabel(f.presenceStatus, lang);
                        return (
                          <div
                            key={f.userId}
                            className="flex items-center justify-between gap-2 rounded-xl border border-white/10 bg-white/[0.03] p-2.5"
                          >
                            <button
                              type="button"
                              onClick={() => {
                                setFriendsDrawerOpen(false);
                                navigate('profile', f.userId);
                              }}
                              className="flex items-center gap-2.5 min-w-0 text-left"
                            >
                              <AvatarWithFrame
                                src={f.avatarUrl}
                                alt={f.displayName}
                                frameId={f.avatarFrame}
                                size="xs"
                                isOnline={f.presenceStatus !== 'offline'}
                              />
                              <div className="min-w-0">
                                <div className="flex items-center gap-1.5">
                                  {f.clanTag && <span className="text-[10px] font-mono text-[var(--nx-accent)]">[{f.clanTag}]</span>}
                                  <span className="truncate text-xs font-semibold text-white">{f.displayName}</span>
                                </div>
                                <div className="flex items-center gap-1.5 text-[10px] text-[var(--nx-muted)]">
                                  <span className="h-1.5 w-1.5 rounded-full" style={{ backgroundColor: pres.color }} />
                                  <span>{f.activityText || pres.text}</span>
                                  <span>·</span>
                                  <span className="tabular-nums">{f.elo} ELO</span>
                                </div>
                              </div>
                            </button>

                            <div className="flex items-center gap-1 shrink-0">
                              <button
                                type="button"
                                onClick={async () => {
                                  await apiFetch(`/api/friends/${f.userId}/favorite`, {
                                    method: 'PATCH',
                                    body: JSON.stringify({ favorite: !f.isFavorite }),
                                  });
                                  loadFriends();
                                }}
                                title={lang === 'mn' ? 'Онцлох' : 'Favorite'}
                                className="rounded-md p-1.5 text-[var(--nx-muted)] hover:bg-white/10"
                              >
                                <Star className={`h-3.5 w-3.5 ${f.isFavorite ? 'fill-[#F2CB7B] text-[#F2CB7B]' : ''}`} />
                              </button>
                              <button
                                type="button"
                                onClick={() => handleOpenDm(f.userId)}
                                title={lang === 'mn' ? 'Зурвас' : 'DM'}
                                className="rounded-md p-1.5 text-[var(--nx-muted)] hover:bg-white/10 hover:text-white"
                              >
                                <MessageSquare className="h-3.5 w-3.5" />
                              </button>
                              <button
                                type="button"
                                onClick={() => handleInviteParty(f.userId, f.displayName)}
                                title={lang === 'mn' ? 'Бүлэгт урих' : 'Invite to party'}
                                className="rounded-md p-1.5 text-[var(--nx-accent)] hover:bg-white/10"
                              >
                                <UserPlus className="h-3.5 w-3.5" />
                              </button>
                            </div>
                          </div>
                        );
                      })
                    ))}

                  {tab === 'requests' && (
                    <div className="space-y-3">
                      {incoming.length === 0 && outgoing.length === 0 ? (
                        <div className="py-10 text-center text-xs text-[var(--nx-muted)]">
                          {lang === 'mn' ? 'Идэвхтэй хүсэлт алга.' : 'No pending requests.'}
                        </div>
                      ) : (
                        <>
                          {incoming.map((req) => (
                            <div
                              key={req.userId}
                              className="flex items-center justify-between gap-2 rounded-xl border border-white/10 bg-white/[0.03] p-2.5"
                            >
                              <div className="min-w-0">
                                <div className="truncate text-xs font-semibold text-white">{req.displayName}</div>
                                <div className="text-[10px] text-[var(--nx-muted)] tabular-nums">{req.elo} ELO</div>
                              </div>
                              <div className="flex gap-1">
                                <button
                                  type="button"
                                  onClick={async () => {
                                    await apiFetch(`/api/friends/${req.userId}/accept`, { method: 'POST' });
                                    loadFriends();
                                  }}
                                  className="rounded-lg bg-[#59D98E]/20 p-1.5 text-[#59D98E] hover:bg-[#59D98E]/30"
                                >
                                  <Check className="h-3.5 w-3.5" />
                                </button>
                                <button
                                  type="button"
                                  onClick={async () => {
                                    await apiFetch(`/api/friends/${req.userId}/decline`, { method: 'POST' });
                                    loadFriends();
                                  }}
                                  className="rounded-lg bg-[#F05252]/20 p-1.5 text-[#F05252] hover:bg-[#F05252]/30"
                                >
                                  <X className="h-3.5 w-3.5" />
                                </button>
                              </div>
                            </div>
                          ))}
                          {outgoing.map((req) => (
                            <div
                              key={req.userId}
                              className="flex items-center justify-between gap-2 rounded-xl border border-white/10 bg-white/[0.02] p-2.5"
                            >
                              <div className="min-w-0">
                                <div className="truncate text-xs font-medium text-white/80">{req.displayName}</div>
                                <div className="text-[10px] text-[var(--nx-muted)]">
                                  {lang === 'mn' ? 'Хүлээгдэж буй' : 'Outgoing request'}
                                </div>
                              </div>
                              <button
                                type="button"
                                onClick={async () => {
                                  await apiFetch(`/api/friends/${req.userId}/decline`, { method: 'POST' });
                                  loadFriends();
                                }}
                                className="rounded-md px-2 py-1 text-[10px] text-[var(--nx-muted)] hover:bg-white/10 hover:text-white"
                              >
                                {lang === 'mn' ? 'Цуцлах' : 'Cancel'}
                              </button>
                            </div>
                          ))}
                        </>
                      )}
                    </div>
                  )}

                  {tab === 'teammates' &&
                    (teammates.length === 0 ? (
                      <div className="py-10 text-center text-xs text-[var(--nx-muted)]">
                        {lang === 'mn' ? 'Сүүлийн тоглолтуудын хамтрагч алга.' : 'No recent teammates recorded yet.'}
                      </div>
                    ) : (
                      teammates.map((tm) => (
                        <div
                          key={tm.userId}
                          className="flex items-center justify-between rounded-xl border border-white/10 bg-white/[0.03] p-2.5"
                        >
                          <div>
                            <div className="text-xs font-semibold text-white">{tm.displayName}</div>
                            <div className="text-[10px] text-[var(--nx-muted)]">
                              {tm.matchesTogether} {lang === 'mn' ? 'тоглолт хамт' : 'matches together'}
                            </div>
                          </div>
                          <button
                            type="button"
                            onClick={async () => {
                              await apiFetch('/api/friends/request', {
                                method: 'POST',
                                body: JSON.stringify({ friendId: tm.userId }),
                              });
                              showToast(lang === 'mn' ? 'Хүсэлт илгээлээ' : 'Request sent');
                            }}
                            className="rounded-lg border border-white/15 px-2 py-1 text-[11px] text-white hover:bg-white/10"
                          >
                            {lang === 'mn' ? 'Нэмэх' : 'Add'}
                          </button>
                        </div>
                      ))
                    ))}

                  {tab === 'blocked' &&
                    (blocked.length === 0 ? (
                      <div className="py-10 text-center text-xs text-[var(--nx-muted)]">
                        {lang === 'mn' ? 'Хаагдсан хэрэглэгч алга.' : 'No blocked users.'}
                      </div>
                    ) : (
                      blocked.map((b) => (
                        <div
                          key={b.userId}
                          className="flex items-center justify-between rounded-xl border border-white/10 bg-white/[0.03] p-2.5"
                        >
                          <div className="flex items-center gap-2">
                            <UserX className="h-3.5 w-3.5 text-[#F05252]" />
                            <span className="text-xs font-medium text-white">{b.displayName}</span>
                          </div>
                          <button
                            type="button"
                            onClick={async () => {
                              await apiFetch(`/api/blocks/${b.userId}`, { method: 'DELETE' });
                              loadFriends();
                            }}
                            className="rounded-lg border border-white/15 px-2 py-1 text-[11px] text-white hover:bg-white/10"
                          >
                            {lang === 'mn' ? 'Сэргээх' : 'Unblock'}
                          </button>
                        </div>
                      ))
                    ))}
                </div>
              </>
            )}
          </motion.aside>
        </div>
      )}
    </AnimatePresence>
  );
}
