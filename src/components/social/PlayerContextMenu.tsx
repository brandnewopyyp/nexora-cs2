import { useEffect, useRef, useState } from 'react';
import { AnimatePresence, motion } from 'motion/react';
import {
  Ban,
  Flag,
  MessageSquare,
  Swords,
  UserCheck,
  UserPlus,
  UserX,
  Users,
} from 'lucide-react';
import { useNexora } from '../../context/NexoraContext';
import { useRealtime } from '../../context/RealtimeContext';
import { SPRING_SNAPPY } from '../ui/MotionPrimitives';

interface PlayerContextMenuProps {
  targetUserId: string;
  targetName: string;
  targetClanId?: string | null;
  children: React.ReactNode;
}

export function PlayerContextMenu({
  targetUserId,
  targetName,
  targetClanId,
  children,
}: PlayerContextMenuProps) {
  const { user, apiFetch, navigate, lang, showToast, setAuthModalOpen } = useNexora();
  const { refreshPartyState, setChatDrawerOpen } = useRealtime();
  const [open, setOpen] = useState(false);
  const wrapRef = useRef<HTMLDivElement | null>(null);

  useEffect(() => {
    if (!open) return;
    const onOutside = (e: MouseEvent) => {
      if (wrapRef.current && !wrapRef.current.contains(e.target as Node)) {
        setOpen(false);
      }
    };
    window.addEventListener('mousedown', onOutside);
    return () => window.removeEventListener('mousedown', onOutside);
  }, [open]);

  if (user?.id === targetUserId) {
    return (
      <button
        type="button"
        onClick={() => navigate('profile', targetUserId)}
        className="text-left focus:outline-none"
      >
        {children}
      </button>
    );
  }

  const requireLogin = () => {
    if (!user) {
      setAuthModalOpen(true);
      return false;
    }
    return true;
  };

  const handleAddFriend = async () => {
    if (!requireLogin()) return;
    try {
      const res = await apiFetch<{ status: string }>('/api/friends/request', {
        method: 'POST',
        body: JSON.stringify({ friendId: targetUserId }),
      });
      showToast(
        res.status === 'accepted'
          ? lang === 'mn'
            ? `${targetName}-тай найз боллоо`
            : `Now friends with ${targetName}`
          : lang === 'mn'
          ? 'Найзын хүсэлт илгээгдлээ'
          : 'Friend request sent'
      );
      setOpen(false);
    } catch (err) {
      showToast((err as Error).message);
    }
  };

  const handleStartDm = async () => {
    if (!requireLogin()) return;
    try {
      const res = await apiFetch<{ conversationId: string }>('/api/dms/conversations', {
        method: 'POST',
        body: JSON.stringify({ participantIds: [targetUserId] }),
      });
      setOpen(false);
      navigate('community', `dm:${res.conversationId}`);
      setChatDrawerOpen(false);
    } catch (err) {
      showToast((err as Error).message);
    }
  };

  const handleInviteParty = async () => {
    if (!requireLogin()) return;
    try {
      await apiFetch('/api/parties/invite', {
        method: 'POST',
        body: JSON.stringify({ inviteeId: targetUserId }),
      });
      await refreshPartyState();
      showToast(lang === 'mn' ? `${targetName}-г бүлэгт урилаа` : `Invited ${targetName} to party`);
      setOpen(false);
    } catch (err) {
      showToast((err as Error).message);
    }
  };

  const handleBlock = async () => {
    if (!requireLogin()) return;
    try {
      await apiFetch('/api/blocks', {
        method: 'POST',
        body: JSON.stringify({ userId: targetUserId }),
      });
      showToast(lang === 'mn' ? `${targetName} хаагдлаа` : `Blocked ${targetName}`);
      setOpen(false);
    } catch (err) {
      showToast((err as Error).message);
    }
  };

  const handleReport = async () => {
    if (!requireLogin()) return;
    try {
      await apiFetch('/api/chat/reports', {
        method: 'POST',
        body: JSON.stringify({
          targetUserId,
          reason: 'Unsportsmanlike behavior',
          details: `Reported via player menu for ${targetName}`,
        }),
      });
      showToast(lang === 'mn' ? 'Шалгах хүсэлт илгээгдлээ' : 'Report submitted to moderators');
      setOpen(false);
    } catch (err) {
      showToast((err as Error).message);
    }
  };

  return (
    <div ref={wrapRef} className="relative inline-block">
      <button
        type="button"
        onClick={() => setOpen((o) => !o)}
        className="text-left focus:outline-none hover:underline decoration-[var(--nx-accent)]/60"
      >
        {children}
      </button>

      <AnimatePresence>
        {open && (
          <motion.div
            initial={{ opacity: 0, y: 4, scale: 0.96 }}
            animate={{ opacity: 1, y: 0, scale: 1 }}
            exit={{ opacity: 0, y: 4, scale: 0.96 }}
            transition={SPRING_SNAPPY}
            className="absolute left-0 mt-1.5 w-48 rounded-xl border border-white/15 nx-glass-overlay p-1.5 shadow-2xl z-50 space-y-0.5"
          >
            <div className="px-2.5 py-1 text-[11px] font-semibold text-white/70 border-b border-white/10 truncate">
              {targetName}
            </div>
            <button
              type="button"
              onClick={() => {
                navigate('profile', targetUserId);
                setOpen(false);
              }}
              className="flex w-full items-center gap-2 rounded-lg px-2.5 py-1.5 text-xs text-white/90 hover:bg-white/10"
            >
              <UserCheck className="h-3.5 w-3.5 text-[var(--nx-accent)]" />
              <span>{lang === 'mn' ? 'Профайл харах' : 'View Profile'}</span>
            </button>
            <button
              type="button"
              onClick={handleAddFriend}
              className="flex w-full items-center gap-2 rounded-lg px-2.5 py-1.5 text-xs text-white/90 hover:bg-white/10"
            >
              <UserPlus className="h-3.5 w-3.5 text-[#59D98E]" />
              <span>{lang === 'mn' ? 'Найз нэмэх' : 'Add Friend'}</span>
            </button>
            <button
              type="button"
              onClick={handleStartDm}
              className="flex w-full items-center gap-2 rounded-lg px-2.5 py-1.5 text-xs text-white/90 hover:bg-white/10"
            >
              <MessageSquare className="h-3.5 w-3.5 text-[#38BDF8]" />
              <span>{lang === 'mn' ? 'Шууд зурвас' : 'Send Message'}</span>
            </button>
            <button
              type="button"
              onClick={handleInviteParty}
              className="flex w-full items-center gap-2 rounded-lg px-2.5 py-1.5 text-xs text-white/90 hover:bg-white/10"
            >
              <Users className="h-3.5 w-3.5 text-[#F2CB7B]" />
              <span>{lang === 'mn' ? 'Бүлэгт урих' : 'Invite to Party'}</span>
            </button>
            {targetClanId && (
              <button
                type="button"
                onClick={() => {
                  navigate('clans', targetClanId);
                  setOpen(false);
                }}
                className="flex w-full items-center gap-2 rounded-lg px-2.5 py-1.5 text-xs text-white/90 hover:bg-white/10"
              >
                <Swords className="h-3.5 w-3.5 text-[var(--nx-accent-2)]" />
                <span>{lang === 'mn' ? 'Клан харах' : 'View Clan'}</span>
              </button>
            )}
            <div className="my-1 border-t border-white/10" />
            <button
              type="button"
              onClick={handleReport}
              className="flex w-full items-center gap-2 rounded-lg px-2.5 py-1.5 text-xs text-[#F2CB7B] hover:bg-white/10"
            >
              <Flag className="h-3.5 w-3.5" />
              <span>{lang === 'mn' ? 'Мэдэгдэх' : 'Report'}</span>
            </button>
            <button
              type="button"
              onClick={handleBlock}
              className="flex w-full items-center gap-2 rounded-lg px-2.5 py-1.5 text-xs text-[#F05252] hover:bg-white/10"
            >
              <Ban className="h-3.5 w-3.5" />
              <span>{lang === 'mn' ? 'Хэрэглэгчийг хаах' : 'Block Player'}</span>
            </button>
          </motion.div>
        )}
      </AnimatePresence>
    </div>
  );
}

void UserX;
