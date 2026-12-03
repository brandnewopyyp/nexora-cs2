import { useState } from 'react';
import { Check, Crown, LogOut, MessageSquare, Play, ShieldAlert, UserPlus, Users, X } from 'lucide-react';
import { motion } from 'motion/react';
import { useNexora } from '../../context/NexoraContext';
import { useRealtime } from '../../context/RealtimeContext';
import { AvatarWithFrame } from '../profile/AvatarWithFrame';
import { SPRING_SNAPPY } from '../ui/MotionPrimitives';

export function PartyBar() {
  const { user, apiFetch, lang, navigate, showToast } = useNexora();
  const { activeParty, partyInvitations, refreshPartyState, setFriendsDrawerOpen, setChatDrawerOpen } = useRealtime();
  const [busy, setBusy] = useState(false);

  if (!user) return null;

  // Show pending invitations banner if any
  const pendingInvites = partyInvitations.length > 0;
  if (!activeParty && !pendingInvites) return null;

  const isLeader = activeParty?.leaderId === user.id;
  const me = activeParty?.members.find((m) => m.userId === user.id);

  const handleReadyToggle = async () => {
    if (!me) return;
    setBusy(true);
    try {
      await apiFetch('/api/parties/ready', {
        method: 'POST',
        body: JSON.stringify({ ready: !me.isReady }),
      });
      await refreshPartyState();
    } catch (err) {
      showToast((err as Error).message);
    } finally {
      setBusy(false);
    }
  };

  const handleLeave = async () => {
    setBusy(true);
    try {
      await apiFetch('/api/parties/leave', { method: 'POST' });
      await refreshPartyState();
    } catch (err) {
      showToast((err as Error).message);
    } finally {
      setBusy(false);
    }
  };

  const handleQueueParty = async () => {
    setBusy(true);
    try {
      const res = await apiFetch<{ matchedLobbyId: string | null }>('/api/matchmaking/queue/join', {
        method: 'POST',
        body: JSON.stringify({ queueId: 'q_comp_5v5' }),
      });
      await refreshPartyState();
      if (res.matchedLobbyId) {
        navigate('match-lobby', res.matchedLobbyId);
      } else {
        showToast(lang === 'mn' ? 'Бүлгээрээ дараалалд орлоо' : 'Party joined matchmaking queue');
        navigate('play');
      }
    } catch (err) {
      showToast((err as Error).message);
    } finally {
      setBusy(false);
    }
  };

  return (
    <motion.div
      initial={{ opacity: 0, y: 10 }}
      animate={{ opacity: 1, y: 0 }}
      transition={SPRING_SNAPPY}
      className="border-b border-white/12 nx-glass px-4 lg:px-6 py-2 flex flex-wrap items-center justify-between gap-3"
    >
      {/* Pending Invitations */}
      {pendingInvites && (
        <div className="flex flex-wrap items-center gap-2">
          {partyInvitations.map((inv) => (
            <div
              key={inv.id}
              className="flex items-center gap-2 rounded-lg border border-[var(--nx-accent)]/40 bg-[var(--nx-accent)]/10 px-2.5 py-1 text-xs"
            >
              <span className="font-semibold text-white">
                {inv.inviterName} · {inv.mode} ({inv.memberCount}/5)
              </span>
              <button
                type="button"
                onClick={async () => {
                  await apiFetch(`/api/parties/invitations/${inv.id}/accept`, { method: 'POST' });
                  await refreshPartyState();
                }}
                className="rounded bg-[#59D98E] px-2 py-0.5 text-[11px] font-bold text-black"
              >
                {lang === 'mn' ? 'Орох' : 'Accept'}
              </button>
              <button
                type="button"
                onClick={async () => {
                  await apiFetch(`/api/parties/invitations/${inv.id}/decline`, { method: 'POST' });
                  await refreshPartyState();
                }}
                className="rounded bg-white/10 px-1.5 py-0.5 text-[11px] text-white/80"
              >
                <X className="h-3 w-3" />
              </button>
            </div>
          ))}
        </div>
      )}

      {/* Active Party 5-Slot Bar */}
      {activeParty && (
        <div className="flex flex-1 flex-wrap items-center justify-between gap-3">
          <div className="flex items-center gap-2.5">
            <div className="flex items-center gap-1.5 text-xs font-semibold text-white">
              <Users className="h-3.5 w-3.5 text-[var(--nx-accent)]" />
              <span>
                {lang === 'mn' ? 'Бүлэг' : 'Squad'} {activeParty.members.length}/5
              </span>
              <span className="text-[var(--nx-muted)]">·</span>
              <span className="text-[11px] text-[var(--nx-muted)]">{activeParty.mode}</span>
            </div>

            <div className="flex items-center gap-1.5">
              {Array.from({ length: 5 }).map((_, idx) => {
                const mem = activeParty.members[idx];
                if (!mem) {
                  return (
                    <button
                      key={`slot-${idx}`}
                      type="button"
                      onClick={() => setFriendsDrawerOpen(true)}
                      title={lang === 'mn' ? 'Найз урих' : 'Invite player'}
                      className="flex h-8 w-8 items-center justify-center rounded-lg border border-dashed border-white/15 text-[var(--nx-muted)] hover:border-[var(--nx-accent)] hover:text-white transition-colors"
                    >
                      <UserPlus className="h-3.5 w-3.5" />
                    </button>
                  );
                }
                return (
                  <div
                    key={mem.userId}
                    className="relative group flex items-center"
                    title={`${mem.displayName} (${mem.elo} ELO)`}
                  >
                    <AvatarWithFrame
                      src={mem.avatarUrl}
                      alt={mem.displayName}
                      frameId={mem.avatarFrame}
                      size="xs"
                      isOnline={mem.presenceStatus !== 'offline'}
                    />
                    {mem.isLeader && (
                      <Crown className="absolute -top-1.5 -right-1 h-3 w-3 text-[#F2CB7B] drop-shadow" />
                    )}
                    {mem.isReady && !mem.isLeader && (
                      <span className="absolute -bottom-0.5 -right-0.5 rounded-full bg-[#59D98E] p-0.5">
                        <Check className="h-2 w-2 text-black" />
                      </span>
                    )}
                  </div>
                );
              })}
            </div>
          </div>

          <div className="flex items-center gap-2">
            {isLeader && (
              <select
                value={activeParty.mode}
                onChange={async (e) => {
                  await apiFetch('/api/parties/settings', {
                    method: 'PATCH',
                    body: JSON.stringify({ mode: e.target.value }),
                  });
                  refreshPartyState();
                }}
                className="rounded-lg border border-white/15 bg-black/40 px-2 py-1 text-[11px] text-white"
              >
                <option value="Competitive 5v5">Competitive 5v5</option>
                <option value="Solo Queue">Solo Queue</option>
                <option value="Duo Queue">Duo Queue</option>
                <option value="5-Stack">5-Stack</option>
                <option value="Unranked">Unranked</option>
                <option value="Clan War">Clan War</option>
              </select>
            )}

            <button
              type="button"
              onClick={() => setChatDrawerOpen(true)}
              className="rounded-lg border border-white/12 px-2.5 py-1 text-[11px] text-white/90 hover:bg-white/10 flex items-center gap-1"
            >
              <MessageSquare className="h-3 w-3" />
              <span>{lang === 'mn' ? 'Чат' : 'Chat'}</span>
            </button>

            {!isLeader && (
              <button
                type="button"
                disabled={busy}
                onClick={handleReadyToggle}
                className={`rounded-lg px-2.5 py-1 text-[11px] font-semibold transition-colors ${
                  me?.isReady ? 'bg-[#59D98E] text-black' : 'border border-white/15 text-white hover:bg-white/10'
                }`}
              >
                {me?.isReady ? (lang === 'mn' ? 'Бэлэн' : 'Ready') : lang === 'mn' ? 'Бэлэн биш' : 'Set Ready'}
              </button>
            )}

            {isLeader && (
              <button
                type="button"
                disabled={busy}
                onClick={handleQueueParty}
                className="rounded-lg bg-[var(--nx-accent)] px-3 py-1 text-[11px] font-bold text-black hover:opacity-90 flex items-center gap-1"
              >
                <Play className="h-3 w-3 fill-current" />
                <span>{activeParty.status === 'queuing' ? (lang === 'mn' ? 'Хайж байна...' : 'In Queue') : lang === 'mn' ? 'Тоглох' : 'Queue'}</span>
              </button>
            )}

            <button
              type="button"
              disabled={busy}
              onClick={handleLeave}
              title={lang === 'mn' ? 'Бүлгээс гарах' : 'Leave party'}
              className="rounded-lg border border-white/10 p-1.5 text-[#F05252] hover:bg-[#F05252]/15"
            >
              <LogOut className="h-3.5 w-3.5" />
            </button>
          </div>
        </div>
      )}
    </motion.div>
  );
}

void ShieldAlert;
