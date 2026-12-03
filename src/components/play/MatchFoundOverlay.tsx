import { useEffect, useState } from 'react';
import { AnimatePresence, motion } from 'motion/react';
import { Check, Swords, X } from 'lucide-react';
import { useNexora } from '../../context/NexoraContext';
import { useRealtime } from '../../context/RealtimeContext';
import { MagneticButton, SPRING_SNAPPY } from '../ui/MotionPrimitives';

export function MatchFoundOverlay() {
  const { user, apiFetch, lang, navigate, showToast } = useNexora();
  const { activeLobby, setActiveLobby, refreshActiveLobby } = useRealtime();
  const [secondsLeft, setSecondsLeft] = useState(30);
  const [busy, setBusy] = useState(false);

  const isAccepting = Boolean(user && activeLobby && activeLobby.status === 'accepting');
  const me = activeLobby?.players.find((p) => p.userId === user?.id);

  useEffect(() => {
    if (!isAccepting || !activeLobby?.acceptDeadlineAt) return;
    const updateTimer = () => {
      const rem = Math.max(0, Math.ceil((new Date(activeLobby.acceptDeadlineAt!).getTime() - Date.now()) / 1000));
      setSecondsLeft(rem);
    };
    updateTimer();
    const t = window.setInterval(updateTimer, 500);
    return () => window.clearInterval(t);
  }, [isAccepting, activeLobby?.acceptDeadlineAt]);

  const handleAccept = async () => {
    if (!activeLobby) return;
    setBusy(true);
    try {
      const res = await apiFetch<{ lobby: typeof activeLobby }>(`/api/matchmaking/lobbies/${activeLobby.id}/accept`, {
        method: 'POST',
      });
      setActiveLobby(res.lobby);
      if (res.lobby?.status === 'veto') {
        navigate('match-lobby', res.lobby.id);
      }
    } catch (err) {
      showToast((err as Error).message);
    } finally {
      setBusy(false);
    }
  };

  const handleDecline = async () => {
    if (!activeLobby) return;
    setBusy(true);
    try {
      await apiFetch(`/api/matchmaking/lobbies/${activeLobby.id}/decline`, { method: 'POST' });
      await refreshActiveLobby();
      showToast(lang === 'mn' ? 'Тоглолтыг цуцаллаа' : 'Match check declined');
    } catch (err) {
      showToast((err as Error).message);
    } finally {
      setBusy(false);
    }
  };

  const acceptedCount = activeLobby?.players.filter((p) => p.accepted).length || 0;
  const totalCount = activeLobby?.players.length || 0;

  return (
    <AnimatePresence>
      {isAccepting && activeLobby && (
        <motion.div
          initial={{ opacity: 0 }}
          animate={{ opacity: 1 }}
          exit={{ opacity: 0 }}
          className="fixed inset-0 z-50 flex items-center justify-center bg-black/80 p-4"
        >
          <motion.div
            initial={{ opacity: 0, scale: 0.92, y: 12 }}
            animate={{ opacity: 1, scale: 1, y: 0 }}
            exit={{ opacity: 0, scale: 0.94 }}
            transition={SPRING_SNAPPY}
            className="w-full max-w-md rounded-2xl border border-[var(--nx-accent)]/50 nx-glass-overlay p-6 text-center shadow-[0_30px_90px_rgba(0,0,0,0.95)] space-y-5"
          >
            <div className="mx-auto flex h-14 w-14 items-center justify-center rounded-2xl bg-[var(--nx-accent)]/15 text-[var(--nx-accent)] border border-[var(--nx-accent)]/40">
              <Swords className="h-7 w-7 animate-pulse" />
            </div>

            <div>
              <div className="text-xs font-mono uppercase tracking-widest text-[var(--nx-accent)]">
                {activeLobby.mode} · {activeLobby.region}
              </div>
              <h2 className="mt-1 font-display text-2xl font-bold text-white">
                {lang === 'mn' ? 'ТОГЛОЛТ ОЛДЛОО!' : 'MATCH FOUND'}
              </h2>
              <p className="mt-1 text-xs text-[var(--nx-muted)]">
                {lang === 'mn'
                  ? `Үлдсэн хугацаа: ${secondsLeft} секунд`
                  : `Confirm readiness within ${secondsLeft}s`}
              </p>
            </div>

            <div className="flex items-center justify-center gap-2">
              {activeLobby.players.map((p) => (
                <div
                  key={p.userId}
                  title={p.displayName}
                  className={`flex h-7 w-7 items-center justify-center rounded-lg border text-[11px] font-bold transition-colors ${
                    p.accepted
                      ? 'border-[#59D98E] bg-[#59D98E]/20 text-[#59D98E]'
                      : 'border-white/15 bg-white/[0.04] text-[var(--nx-muted)]'
                  }`}
                >
                  {p.accepted ? <Check className="h-3.5 w-3.5" /> : '·'}
                </div>
              ))}
            </div>

            <div className="font-mono text-xs text-white/80 tabular-nums">
              {acceptedCount} / {totalCount} {lang === 'mn' ? 'тоглогч бэлэн' : 'players accepted'}
            </div>

            <div className="flex items-center gap-3 pt-1">
              <button
                type="button"
                disabled={busy}
                onClick={handleDecline}
                className="flex-1 rounded-xl border border-white/15 py-3 text-xs font-semibold text-white/80 hover:bg-white/10 inline-flex items-center justify-center gap-1.5"
              >
                <X className="h-4 w-4 text-[#F05252]" />
                <span>{lang === 'mn' ? 'Татгалзах' : 'Decline'}</span>
              </button>

              <MagneticButton
                disabled={busy || Boolean(me?.accepted)}
                onClick={handleAccept}
                className="flex-[2] rounded-xl py-3 text-sm font-bold"
              >
                <Check className="h-4 w-4" />
                <span>
                  {me?.accepted
                    ? lang === 'mn'
                      ? 'Зөвшөөрсөн...'
                      : 'Accepted...'
                    : lang === 'mn'
                    ? 'ЗӨВШӨӨРӨХ'
                    : 'ACCEPT MATCH'}
                </span>
              </MagneticButton>
            </div>
          </motion.div>
        </motion.div>
      )}
    </AnimatePresence>
  );
}
