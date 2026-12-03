import { memo, useEffect, useRef, useState } from 'react';
import { motion, useReducedMotion } from 'motion/react';
import {
  Check,
  Copy,
  Eye,
  Info,
  MapPin,
  Play,
  ShieldCheck,
  Star,
  Users,
} from 'lucide-react';
import { useInteractiveSurface } from '../../hooks/useCursorEngine';
import {
  FALLBACK_MAP_IMAGE,
  formatMapDisplayName,
  normalizeMapKey,
  resolveMapImage,
} from '../../utils/cs2Maps';
import { EASE_EXPO, MagneticButton, MagneticLink } from '../ui/MotionPrimitives';
import type { ServerRecord } from '../../types/nexora';

interface PlayServerCardProps {
  srv: ServerRecord;
  index?: number;
  lang: 'mn' | 'en';
  isCopied: boolean;
  variant?: 'grid' | 'list';
  onCopy: (srv: ServerRecord) => void;
  onToggleFav: (id: string) => void;
  onOpenDetails?: (srv: ServerRecord) => void;
  onWatchLobby?: (lobbyId: string) => void;
}

function PlayServerCardInner({
  srv,
  index = 0,
  lang,
  isCopied,
  variant = 'grid',
  onCopy,
  onToggleFav,
  onOpenDetails,
  onWatchLobby,
}: PlayServerCardProps) {
  const reduceMotion = useReducedMotion();
  const { ref, onMouseMove, onMouseLeave } = useInteractiveSurface<HTMLElement>({
    enableTilt: false,
    enableParallax: true,
  });

  // Track the last known valid active map for seamless loading/stale transitions
  const lastValidMapRef = useRef<string | null>(null);
  const activeMapInput = srv.currentMap ?? srv.map;
  const normalizedStatus = (srv.status || 'unknown').toLowerCase();

  if (normalizedStatus === 'online' || normalizedStatus === 'live') {
    const check = resolveMapImage({ status: normalizedStatus, currentMap: activeMapInput });
    if (!check.isFallback) {
      lastValidMapRef.current = check.mapKey;
    }
  }

  const resolvedMap = resolveMapImage({
    status: normalizedStatus,
    currentMap: activeMapInput,
    lastKnownValidMap: lastValidMapRef.current,
  });

  const serverMapLabel = activeMapInput
    ? formatMapDisplayName(activeMapInput)
    : resolvedMap.displayName;
  const serverMapRaw = normalizeMapKey(activeMapInput) || activeMapInput || resolvedMap.mapKey;

  const [imgSrc, setImgSrc] = useState<string>(resolvedMap.image);
  const [imgFailed, setImgFailed] = useState(false);

  useEffect(() => {
    setImgSrc(resolvedMap.image);
    setImgFailed(false);
  }, [resolvedMap.image]);

  const players = srv.playerCount ?? srv.playersOnline ?? 0;
  const maxPlayers = Math.max(1, srv.maxPlayers || 10);
  const capacityPct = Math.min(100, (players / maxPlayers) * 100);

  const isLive = normalizedStatus === 'live';
  const isOnline = normalizedStatus === 'online' || isLive;
  const isOffline = normalizedStatus === 'offline' || normalizedStatus === 'error';

  const statusLabel = isLive
    ? lang === 'mn'
      ? `ШУУД${srv.latencyMs != null ? ` · ${srv.latencyMs}ms` : ''}`
      : `LIVE${srv.latencyMs != null ? ` · ${srv.latencyMs}ms` : ''}`
    : isOnline
    ? lang === 'mn'
      ? `Онлайн${srv.latencyMs != null ? ` · ${srv.latencyMs}ms` : ''}`
      : `Online${srv.latencyMs != null ? ` · ${srv.latencyMs}ms` : ''}`
    : isOffline
    ? lang === 'mn'
      ? 'Офлайн'
      : 'Offline'
    : normalizedStatus === 'loading' || normalizedStatus === 'stale'
    ? lang === 'mn'
      ? 'Шинэчилж байна'
      : 'Refreshing'
    : lang === 'mn'
    ? 'Шалгалт хүлээж байна'
    : 'Awaiting Probe';

  const dotColor = isOnline
    ? 'bg-[#59D98E]'
    : isOffline
    ? 'bg-[#F05252]'
    : 'bg-[#F2CB7B]';

  const textStatusColor = isOnline
    ? 'text-[#59D98E]'
    : isOffline
    ? 'text-[#FCA5A5]'
    : 'text-[#F2CB7B]';

  const isCompactList = variant === 'list';

  return (
    <motion.article
      ref={ref}
      data-testid={`play-server-card-${srv.id}`}
      data-map-key={resolvedMap.mapKey}
      data-map-fallback={resolvedMap.isFallback ? 'true' : 'false'}
      initial={reduceMotion ? false : { opacity: 0, y: 12 }}
      animate={{ opacity: 1, y: 0 }}
      transition={{ duration: 0.34, delay: Math.min(index * 0.03, 0.24), ease: EASE_EXPO }}
      onMouseMove={onMouseMove}
      onMouseLeave={onMouseLeave}
      className={`group relative overflow-hidden rounded-[22px] border border-white/[0.13] bg-[#0B0D13] shadow-[inset_0_1px_0_rgba(255,255,255,0.2),0_18px_42px_-20px_rgba(0,0,0,0.9)] transition-all duration-300 hover:border-white/[0.28] hover:shadow-[inset_0_1px_0_rgba(255,255,255,0.28),0_24px_54px_-18px_rgba(0,0,0,0.95)] ${
        isCompactList ? 'min-h-[152px] sm:min-h-[146px]' : 'min-h-[172px] sm:min-h-[192px]'
      }`}
    >
      {/* Layer 1: Dynamic CS2 Map Background Image with Parallax & Subtle Zoom */}
      <div
        className="pointer-events-none absolute -inset-3 transition-transform duration-200 ease-out"
        style={{
          transform: 'translate3d(calc(var(--px, 0px) * -0.45), calc(var(--py, 0px) * -0.35), 0)',
        }}
        aria-hidden="true"
      >
        {!imgFailed ? (
          <img
            src={imgSrc}
            alt={`${resolvedMap.displayName} CS2 map background`}
            referrerPolicy="no-referrer"
            loading={index < 4 ? 'eager' : 'lazy'}
            decoding="async"
            onError={() => {
              if (imgSrc !== FALLBACK_MAP_IMAGE) {
                setImgSrc(FALLBACK_MAP_IMAGE);
              } else {
                setImgFailed(true);
              }
            }}
            className="h-full w-full object-cover object-center transition-transform duration-700 ease-out group-hover:scale-[1.06]"
          />
        ) : (
          <div
            className="h-full w-full"
            style={{
              background: `radial-gradient(circle at 75% 35%, ${resolvedMap.accentColor}26 0%, #10131B 52%, #07090E 100%)`,
            }}
          />
        )}
      </div>

      {/* Layer 2: Cinematic Readability Scrims (Left-heavy for text clarity while keeping map vivid on right) */}
      <div
        className="pointer-events-none absolute inset-0 bg-gradient-to-r from-[#07090E]/95 via-[#07090E]/74 to-[#07090E]/26"
        aria-hidden="true"
      />
      <div
        className="pointer-events-none absolute inset-0 bg-gradient-to-t from-[#07090E]/92 via-transparent to-[#07090E]/40"
        aria-hidden="true"
      />

      {/* Layer 3: Cursor-Reactive Specular Illumination */}
      <div
        className="pointer-events-none absolute inset-0 opacity-0 transition-opacity duration-300 group-hover:opacity-100"
        style={{
          background:
            'radial-gradient(240px circle at var(--spot-x, 50%) var(--spot-y, 50%), rgba(255,255,255,0.11), color-mix(in srgb, var(--nx-accent) 9%, transparent) 46%, transparent 72%)',
        }}
        aria-hidden="true"
      />

      {/* Layer 4: Foreground Content — Left Text & Stats / Right Compact Actions */}
      <div className="relative z-10 flex h-full min-h-[inherit] items-stretch justify-between gap-3 p-4 pb-5 sm:p-5 sm:pb-6">
        {/* Left Column: Status, Title, Map & Player Telemetry */}
        <div className="flex min-w-0 flex-1 flex-col justify-between gap-2.5">
          <div className="space-y-1.5">
            {/* Status Dot + Live Label + Mode / Region / Tickrate */}
            <div className="flex flex-wrap items-center gap-x-2.5 gap-y-1 text-[11px] font-medium leading-none">
              <span className={`inline-flex items-center gap-1.5 font-semibold ${textStatusColor}`}>
                <span className="relative flex h-2 w-2 shrink-0">
                  {isOnline && (
                    <span className="animate-ping absolute inline-flex h-full w-full rounded-full bg-[#59D98E] opacity-75" />
                  )}
                  <span className={`relative inline-flex h-2 w-2 rounded-full ${dotColor}`} />
                </span>
                <span>{statusLabel}</span>
              </span>
              <span className="text-[#CBD5E1] truncate">
                {srv.mode} · {srv.region} · {srv.tickrate}T
              </span>
            </div>

            {/* Server / Match Title */}
            <h3
              className="font-display text-[15px] sm:text-[17px] font-bold text-white leading-snug line-clamp-2 drop-shadow-[0_2px_10px_rgba(0,0,0,0.85)]"
              title={srv.name}
            >
              {srv.name}
            </h3>
          </div>

          {/* Bottom-Left Map Name, Player Count & Optional Live Score */}
          <div className="flex flex-wrap items-center gap-x-3 gap-y-1.5 text-xs">
            <span className="inline-flex items-center gap-1.5 font-medium text-white/95 drop-shadow-[0_1px_6px_rgba(0,0,0,0.85)]">
              <MapPin className="h-3.5 w-3.5 text-[#F2CB7B] shrink-0" />
              <span className="font-semibold">{serverMapLabel}</span>
              <span className="font-mono text-[11px] text-white/65">{serverMapRaw}</span>
            </span>

            <span className="inline-flex items-center gap-1.5 font-mono font-semibold text-white tabular-nums drop-shadow-[0_1px_6px_rgba(0,0,0,0.85)]">
              <Users className="h-3.5 w-3.5 text-[#CBD5E1] shrink-0" />
              <span>
                {players}/{maxPlayers}
              </span>
            </span>

            {srv.liveScore && (
              <span
                data-testid={`server-live-score-${srv.id}`}
                className="inline-flex items-center gap-1.5 font-mono text-xs font-bold text-[#F2CB7B] tabular-nums"
              >
                <span>CT {srv.liveScore.scoreCt}</span>
                <span className="text-white/50">:</span>
                <span>{srv.liveScore.scoreT} T</span>
              </span>
            )}

            <span className="hidden sm:inline-flex items-center gap-1 font-mono text-[11px] text-white/55">
              {srv.vacSecured && <ShieldCheck className="h-3 w-3 text-[#59D98E]/85" />}
              <span>{srv.host}:{srv.port}</span>
            </span>
          </div>
        </div>

        {/* Right Column: Top Utility Icons + Bottom Compact Action Controls */}
        <div className="flex shrink-0 flex-col items-end justify-between gap-2">
          <div className="flex items-center gap-1.5">
            {onOpenDetails && (
              <motion.button
                type="button"
                whileHover={reduceMotion ? undefined : { scale: 1.08 }}
                whileTap={reduceMotion ? undefined : { scale: 0.92 }}
                onClick={() => onOpenDetails(srv)}
                className="flex h-9 w-9 sm:h-8 sm:w-8 items-center justify-center rounded-full border border-white/15 bg-black/45 backdrop-blur-md text-white/80 hover:border-white/35 hover:text-white transition-colors"
                aria-label={lang === 'mn' ? 'Дэлгэрэнгүй' : 'Server details'}
                title={lang === 'mn' ? 'Дэлгэрэнгүй' : 'Details'}
              >
                <Info className="h-3.5 w-3.5" />
              </motion.button>
            )}

            <motion.button
              type="button"
              whileHover={reduceMotion ? undefined : { scale: 1.1 }}
              whileTap={reduceMotion ? undefined : { scale: 0.9 }}
              onClick={() => onToggleFav(srv.id)}
              className={`flex h-9 w-9 sm:h-8 sm:w-8 items-center justify-center rounded-full border backdrop-blur-md transition-colors ${
                srv.isFavorite
                  ? 'border-[#F2CB7B]/55 bg-[#F2CB7B]/15 text-[#F2CB7B]'
                  : 'border-white/15 bg-black/45 text-white/75 hover:border-white/35 hover:text-white'
              }`}
              aria-label={lang === 'mn' ? 'Дуртай серверт нэмэх' : 'Toggle favorite'}
            >
              <Star className={`h-3.5 w-3.5 ${srv.isFavorite ? 'fill-current' : ''}`} />
            </motion.button>
          </div>

          {/* Right-Aligned Compact Action Buttons */}
          <div className="flex items-center gap-1.5 sm:gap-2">
            <MagneticButton
              variant="secondary"
              strength={2.5}
              onClick={() => onCopy(srv)}
              className="h-10 sm:h-9 rounded-[12px] border border-white/20 bg-black/55 px-2.5 sm:px-3 text-xs text-white/95 backdrop-blur-md hover:border-white/40 whitespace-nowrap"
              aria-label={lang === 'mn' ? 'IP хаяг хуулах' : 'Copy connect IP'}
            >
              {isCopied ? (
                <Check className="h-3.5 w-3.5 text-[#59D98E]" />
              ) : (
                <Copy className="h-3.5 w-3.5" />
              )}
              <span>{isCopied ? 'OK' : 'IP'}</span>
            </MagneticButton>

            {isLive && srv.activeLobbyId && onWatchLobby ? (
              <MagneticButton
                variant="primary"
                strength={3.5}
                onClick={() => onWatchLobby(srv.activeLobbyId!)}
                className="h-10 sm:h-9 rounded-[12px] bg-[#F2CB7B] px-3.5 sm:px-4 text-xs font-bold text-[#08090D] shadow-[0_10px_24px_-8px_rgba(242,203,123,0.75)] hover:brightness-105 whitespace-nowrap"
              >
                <Eye className="h-3.5 w-3.5" />
                <span>{lang === 'mn' ? 'Үзэх' : 'Watch'}</span>
              </MagneticButton>
            ) : (
              <MagneticLink
                href={`steam://connect/${srv.host}:${srv.port}`}
                strength={3.5}
                className="h-10 sm:h-9 rounded-[12px] bg-[var(--nx-accent)] px-3.5 sm:px-4 text-xs font-bold text-white shadow-[0_10px_26px_-8px_color-mix(in_srgb,var(--nx-accent)_75%,transparent)] transition-all group-hover:brightness-110 whitespace-nowrap"
              >
                <Play className="h-3.5 w-3.5 fill-current" />
                <span>{lang === 'mn' ? 'Орох' : 'Join'}</span>
              </MagneticLink>
            )}
          </div>
        </div>
      </div>

      {/* Layer 5: Subtle Bottom Gold / Accent Capacity Line */}
      <div
        className="pointer-events-none absolute inset-x-0 bottom-0 z-20 h-[3px] bg-white/[0.08]"
        aria-hidden="true"
      >
        <div
          className="h-full transition-all duration-500 ease-out"
          style={{
            width: `${Math.max(capacityPct, isOnline ? 16 : 12)}%`,
            background: isLive
              ? 'linear-gradient(90deg, #F2CB7B, #F59E0B)'
              : isOnline
              ? 'linear-gradient(90deg, #59D98E, #38BDF8)'
              : 'linear-gradient(90deg, rgba(242, 203, 123, 0.52), rgba(242, 203, 123, 0.14))',
          }}
        />
      </div>
    </motion.article>
  );
}

export const PlayServerCard = memo(PlayServerCardInner, (prev, next) => {
  return (
    prev.srv.id === next.srv.id &&
    prev.srv.name === next.srv.name &&
    prev.srv.mode === next.srv.mode &&
    prev.srv.map === next.srv.map &&
    prev.srv.currentMap === next.srv.currentMap &&
    prev.srv.status === next.srv.status &&
    prev.srv.playersOnline === next.srv.playersOnline &&
    prev.srv.playerCount === next.srv.playerCount &&
    prev.srv.maxPlayers === next.srv.maxPlayers &&
    prev.srv.latencyMs === next.srv.latencyMs &&
    prev.srv.isFavorite === next.srv.isFavorite &&
    prev.srv.queryError === next.srv.queryError &&
    prev.srv.activeLobbyId === next.srv.activeLobbyId &&
    prev.srv.liveScore?.scoreCt === next.srv.liveScore?.scoreCt &&
    prev.srv.liveScore?.scoreT === next.srv.liveScore?.scoreT &&
    prev.isCopied === next.isCopied &&
    prev.lang === next.lang &&
    prev.variant === next.variant
  );
});
