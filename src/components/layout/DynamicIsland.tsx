import { useEffect, useRef, useState } from 'react';
import { AnimatePresence, motion, useReducedMotion } from 'motion/react';
import {
  Bell,
  ChevronRight,
  Crown,
  Disc3,
  Pause,
  Play,
  SkipForward,
  Swords,
  Users,
  X,
} from 'lucide-react';
import { useNexora } from '../../context/NexoraContext';
import { useMusic } from '../../context/MusicContext';
import { useRealtime } from '../../context/RealtimeContext';
import { SPRING_SNAPPY } from '../ui/MotionPrimitives';

export function DynamicIsland() {
  const { lang, navigate, networkState, activeRankUp, dismissRankUp, apiFetch, showToast } = useNexora();
  const { currentTrack, isPlaying, togglePlay, nextTrack, analyserLevels, settings: musicSettings } = useMusic();
  const {
    activeLobby,
    activeParty,
    partyInvitations,
    notifications,
    unreadNotificationCount,
    markNotificationRead,
    refreshPartyState,
  } = useRealtime();

  const reduceMotion = useReducedMotion();
  const [expanded, setExpanded] = useState(false);
  const wrapRef = useRef<HTMLDivElement>(null);

  useEffect(() => {
    const onDown = (e: MouseEvent) => {
      if (wrapRef.current && !wrapRef.current.contains(e.target as Node)) {
        setExpanded(false);
      }
    };
    const onKey = (e: KeyboardEvent) => {
      if (e.key === 'Escape') setExpanded(false);
    };
    window.addEventListener('mousedown', onDown);
    window.addEventListener('keydown', onKey);
    return () => {
      window.removeEventListener('mousedown', onDown);
      window.removeEventListener('keydown', onKey);
    };
  }, []);

  const latestUnread = notifications.find((n) => !n.read) || null;
  const firstInvite = partyInvitations[0] || null;
  const musicActive = isPlaying && !musicSettings.permanentlyDisabled && Boolean(currentTrack);

  type IslandMode = 'rank' | 'lobby' | 'invite' | 'party' | 'notif' | 'music' | 'idle';

  const mode: IslandMode = activeRankUp
    ? 'rank'
    : activeLobby
    ? 'lobby'
    : firstInvite
    ? 'invite'
    : activeParty
    ? 'party'
    : unreadNotificationCount > 0 && latestUnread
    ? 'notif'
    : musicActive
    ? 'music'
    : 'idle';

  const pillLabel = (() => {
    switch (mode) {
      case 'rank':
        return `${lang === 'mn' ? 'Шинэ цол' : 'Rank Up'}: ${
          lang === 'mn' ? activeRankUp!.newRank.nameMn : activeRankUp!.newRank.name
        }`;
      case 'lobby':
        return activeLobby!.status === 'accepting'
          ? lang === 'mn'
            ? 'Тоглолт олдлоо!'
            : 'Match Found'
          : `${activeLobby!.selectedMap || activeLobby!.mode} · ${activeLobby!.scoreCt}:${activeLobby!.scoreT}`;
      case 'invite':
        return `${firstInvite!.inviterName} · ${lang === 'mn' ? 'Бүлгийн урилга' : 'Party Invite'}`;
      case 'party':
        return `${lang === 'mn' ? 'Бүлэг' : 'Squad'} ${activeParty!.members.length}/5 · ${activeParty!.mode}`;
      case 'notif':
        return `${unreadNotificationCount} ${lang === 'mn' ? 'шинэ мэдэгдэл' : 'unread'}`;
      case 'music':
        return currentTrack!.title;
      default:
        return networkState === 'live'
          ? lang === 'mn'
            ? 'Шууд сүлжээ'
            : 'Live Sync'
          : networkState === 'connecting'
          ? lang === 'mn'
            ? 'Холбогдож байна'
            : 'Connecting'
          : lang === 'mn'
          ? 'Салсан'
          : 'Offline';
    }
  })();

  const dotColor =
    mode === 'rank'
      ? '#F2CB7B'
      : mode === 'lobby'
      ? '#59D98E'
      : mode === 'invite' || mode === 'notif'
      ? 'var(--nx-accent)'
      : mode === 'party'
      ? '#38BDF8'
      : mode === 'music'
      ? 'var(--nx-accent)'
      : networkState === 'live'
      ? '#59D98E'
      : networkState === 'connecting'
      ? '#F2CB7B'
      : '#F05252';

  return (
    <div ref={wrapRef} className="relative flex w-full max-w-full items-center justify-center min-w-0">
      <motion.button
        type="button"
        data-testid="dynamic-island"
        layout
        onClick={() => setExpanded((v) => !v)}
        whileHover={reduceMotion ? undefined : { scale: 1.025 }}
        whileTap={reduceMotion ? undefined : { scale: 0.97 }}
        transition={SPRING_SNAPPY}
        aria-expanded={expanded}
        aria-label={lang === 'mn' ? 'Төлөвийн арал' : 'Live Activity Capsule'}
        className="group relative flex h-9 w-auto max-w-full sm:max-w-[260px] items-center gap-1.5 sm:gap-2 rounded-full border border-[var(--nx-border)] nx-glass-chrome px-2.5 sm:px-3 text-xs font-medium text-[var(--nx-text)] shadow-[0_8px_28px_-8px_rgba(0,0,0,0.75)] hover:border-[var(--nx-accent)]/55 transition-colors"
      >
        {/* Activity Indicator */}
        {mode === 'music' && !musicSettings.muted ? (
          <span className="flex h-3.5 items-end gap-[2px] shrink-0" aria-hidden="true">
            {analyserLevels.slice(0, 3).map((lv, idx) => (
              <span
                key={idx}
                className="w-[2.5px] rounded-full bg-[var(--nx-accent)] transition-all duration-75"
                style={{ height: `${Math.max(4, Math.round(lv * 13))}px` }}
              />
            ))}
          </span>
        ) : (
          <span
            className="h-2 w-2 rounded-full shrink-0"
            style={{ backgroundColor: dotColor, boxShadow: `0 0 10px ${dotColor}` }}
            aria-hidden="true"
          />
        )}

        <span className="truncate whitespace-nowrap text-[11.5px] font-semibold tracking-tight">
          {pillLabel}
        </span>

        {mode === 'lobby' && (
          <Swords className="h-3 w-3 shrink-0 text-[#59D98E]" aria-hidden="true" />
        )}
      </motion.button>

      {/* Morphing Expanded Island Card */}
      <AnimatePresence>
        {expanded && (
          <motion.div
            data-testid="dynamic-island-expanded"
            initial={reduceMotion ? false : { opacity: 0, y: -6, scale: 0.92 }}
            animate={{ opacity: 1, y: 0, scale: 1 }}
            exit={reduceMotion ? undefined : { opacity: 0, y: -6, scale: 0.94 }}
            transition={SPRING_SNAPPY}
            className="absolute left-1/2 -translate-x-1/2 top-12 z-50 w-[308px] sm:w-[356px] max-w-[calc(100vw-24px)] rounded-[24px] border border-[var(--nx-border)] nx-glass-overlay nx-glass-rim p-4 text-xs text-[var(--nx-text)] shadow-[0_28px_72px_-16px_rgba(0,0,0,0.92)] space-y-3"
          >
            <div className="flex items-center justify-between border-b border-white/10 pb-2.5">
              <div className="flex items-center gap-2">
                <span
                  className="h-2 w-2 rounded-full"
                  style={{ backgroundColor: dotColor }}
                  aria-hidden="true"
                />
                <span className="font-display text-xs font-bold tracking-wide">
                  {lang === 'mn' ? 'Шууд Төлөв' : 'Live Activity'}
                </span>
              </div>
              <button
                type="button"
                onClick={() => setExpanded(false)}
                className="rounded-full p-1 text-[var(--nx-muted)] hover:bg-white/10 hover:text-white transition-colors"
                aria-label="Close"
              >
                <X className="h-3.5 w-3.5" />
              </button>
            </div>

            {/* Active Rank Up */}
            {activeRankUp && (
              <div className="rounded-2xl border border-[#F2CB7B]/35 bg-[#F2CB7B]/10 p-3 flex items-center justify-between gap-2">
                <div className="flex items-center gap-2.5 min-w-0">
                  <Crown className="h-5 w-5 text-[#F2CB7B] shrink-0" />
                  <div className="min-w-0">
                    <div className="font-bold text-white truncate">
                      {lang === 'mn' ? activeRankUp.newRank.nameMn : activeRankUp.newRank.name}
                    </div>
                    <div className="text-[11px] text-[#F2CB7B] tabular-nums">
                      +{activeRankUp.delta} ELO → {activeRankUp.newElo}
                    </div>
                  </div>
                </div>
                <button
                  type="button"
                  onClick={() => {
                    dismissRankUp();
                    setExpanded(false);
                  }}
                  className="rounded-full bg-white/15 px-2.5 py-1 text-[11px] font-semibold text-white hover:bg-white/25"
                >
                  OK
                </button>
              </div>
            )}

            {/* Active Match Lobby */}
            {activeLobby && (
              <div className="rounded-2xl border border-[#59D98E]/30 bg-[#59D98E]/10 p-3 flex items-center justify-between gap-2">
                <div className="min-w-0">
                  <div className="font-bold text-white truncate">
                    {activeLobby.mode} · {activeLobby.selectedMap || activeLobby.region}
                  </div>
                  <div className="text-[11px] text-[#59D98E] tabular-nums">
                    {activeLobby.status === 'accepting'
                      ? lang === 'mn'
                        ? 'Бэлэн болохоо баталгаажуулна уу'
                        : 'Confirm readiness'
                      : `${activeLobby.scoreCt} : ${activeLobby.scoreT} · ${activeLobby.status}`}
                  </div>
                </div>
                <button
                  type="button"
                  onClick={() => {
                    navigate('match-lobby', activeLobby.id);
                    setExpanded(false);
                  }}
                  className="inline-flex items-center gap-1 rounded-full bg-[#59D98E] px-3 py-1 text-[11px] font-bold text-black shrink-0"
                >
                  <span>{lang === 'mn' ? 'Орох' : 'Open'}</span>
                  <ChevronRight className="h-3 w-3" />
                </button>
              </div>
            )}

            {/* Pending Party Invite */}
            {firstInvite && (
              <div className="rounded-2xl border border-[var(--nx-accent)]/35 bg-[var(--nx-accent)]/10 p-3 space-y-2">
                <div className="flex items-center justify-between">
                  <span className="font-semibold text-white">
                    {firstInvite.inviterName} · {firstInvite.mode} ({firstInvite.memberCount}/5)
                  </span>
                </div>
                <div className="flex items-center gap-2">
                  <button
                    type="button"
                    onClick={async () => {
                      await apiFetch(`/api/parties/invitations/${firstInvite.id}/accept`, { method: 'POST' });
                      await refreshPartyState();
                      showToast(lang === 'mn' ? 'Бүлэгт нэгдлээ' : 'Joined squad');
                    }}
                    className="flex-1 rounded-full bg-[#59D98E] py-1.5 text-[11px] font-bold text-black"
                  >
                    {lang === 'mn' ? 'Нэгдэх' : 'Accept'}
                  </button>
                  <button
                    type="button"
                    onClick={async () => {
                      await apiFetch(`/api/parties/invitations/${firstInvite.id}/decline`, { method: 'POST' });
                      await refreshPartyState();
                    }}
                    className="flex-1 rounded-full bg-white/10 py-1.5 text-[11px] font-semibold text-white/80 hover:bg-white/15"
                  >
                    {lang === 'mn' ? 'Татгалзах' : 'Decline'}
                  </button>
                </div>
              </div>
            )}

            {/* Active Party */}
            {activeParty && (
              <div className="rounded-2xl border border-white/12 bg-white/[0.04] p-3 flex items-center justify-between gap-2">
                <div className="flex items-center gap-2.5 min-w-0">
                  <Users className="h-4 w-4 text-[var(--nx-accent)] shrink-0" />
                  <div className="min-w-0">
                    <div className="font-semibold text-white truncate">
                      {lang === 'mn' ? 'Идэвхтэй бүлэг' : 'Active Squad'} ({activeParty.members.length}/5)
                    </div>
                    <div className="text-[11px] text-[var(--nx-muted)] truncate">
                      {activeParty.mode} · {activeParty.region}
                    </div>
                  </div>
                </div>
                <button
                  type="button"
                  onClick={() => {
                    navigate('play');
                    setExpanded(false);
                  }}
                  className="rounded-full bg-white/12 px-2.5 py-1 text-[11px] font-semibold text-white hover:bg-white/20"
                >
                  {lang === 'mn' ? 'Тоглох' : 'Play'}
                </button>
              </div>
            )}

            {/* Latest Unread Notification */}
            {latestUnread && (
              <div className="rounded-2xl border border-white/12 bg-white/[0.04] p-3 flex items-start justify-between gap-2">
                <div className="flex items-start gap-2.5 min-w-0">
                  <Bell className="h-4 w-4 text-[var(--nx-accent)] mt-0.5 shrink-0" />
                  <div className="min-w-0">
                    <div className="font-semibold text-white truncate">{latestUnread.title}</div>
                    <div className="text-[11px] text-[var(--nx-muted)] line-clamp-2">{latestUnread.body}</div>
                  </div>
                </div>
                <button
                  type="button"
                  onClick={() => markNotificationRead(latestUnread.id)}
                  className="rounded-full bg-white/10 px-2 py-1 text-[10px] font-semibold text-white/80 hover:bg-white/20 shrink-0"
                >
                  {lang === 'mn' ? 'Уншсан' : 'Read'}
                </button>
              </div>
            )}

            {/* Music Mini Strip */}
            {currentTrack && !musicSettings.permanentlyDisabled && (
              <div className="rounded-2xl border border-white/12 bg-white/[0.04] p-3 flex items-center justify-between gap-2.5">
                <div className="flex items-center gap-2.5 min-w-0">
                  {currentTrack.artworkUrl ? (
                    <img
                      src={currentTrack.artworkUrl}
                      alt={currentTrack.title}
                      className="h-9 w-9 rounded-lg object-cover border border-white/10 shrink-0"
                    />
                  ) : (
                    <div className="flex h-9 w-9 items-center justify-center rounded-lg bg-[var(--nx-accent)]/20 text-[var(--nx-accent)] shrink-0">
                      <Disc3 className={`h-4 w-4 ${isPlaying ? 'animate-spin' : ''}`} />
                    </div>
                  )}
                  <div className="min-w-0">
                    <div className="font-semibold text-white truncate">{currentTrack.title}</div>
                    <div className="text-[11px] text-[var(--nx-muted)] truncate">{currentTrack.artist}</div>
                  </div>
                </div>
                <div className="flex items-center gap-1 shrink-0">
                  <button
                    type="button"
                    onClick={togglePlay}
                    className="flex h-8 w-8 items-center justify-center rounded-full bg-[var(--nx-accent)] text-white hover:brightness-110 transition-all"
                    aria-label={isPlaying ? 'Pause' : 'Play'}
                  >
                    {isPlaying ? <Pause className="h-3.5 w-3.5" /> : <Play className="h-3.5 w-3.5 ml-0.5" />}
                  </button>
                  <button
                    type="button"
                    onClick={nextTrack}
                    className="flex h-8 w-8 items-center justify-center rounded-full bg-white/10 text-white hover:bg-white/20 transition-colors"
                    aria-label="Next track"
                  >
                    <SkipForward className="h-3.5 w-3.5" />
                  </button>
                </div>
              </div>
            )}

            {/* Empty / Quiet Live Status Footer */}
            <div className="flex items-center justify-between pt-1 text-[11px] text-[var(--nx-muted)]">
              <span>
                {networkState === 'live'
                  ? lang === 'mn'
                    ? 'Бодит цагийн телеметри холбогдсон'
                    : 'Real-time SSE telemetry active'
                  : lang === 'mn'
                  ? 'Сүлжээтэй холбогдож байна'
                  : 'Telemetry synchronizing'}
              </span>
              <button
                type="button"
                onClick={() => {
                  navigate('play');
                  setExpanded(false);
                }}
                className="font-semibold text-[var(--nx-accent)] hover:underline"
              >
                {lang === 'mn' ? 'Серверүүд →' : 'Servers →'}
              </button>
            </div>
          </motion.div>
        )}
      </AnimatePresence>
    </div>
  );
}
