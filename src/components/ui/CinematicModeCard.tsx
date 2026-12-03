import { motion, useReducedMotion } from 'motion/react';
import type { ActiveRoute } from '../../context/NexoraContext';
import { useInteractiveSurface } from '../../hooks/useCursorEngine';
import { EASE_EXPO } from './MotionPrimitives';

export interface ModeCardDef {
  id: string;
  titleMn: string;
  titleEn: string;
  modeFilter: string;
  matchModes: string[];
  route: ActiveRoute;
  backdropImage: string;
  characterImage: string;
  characterAlt: string;
  accent: string;
}

export const GAME_MODE_CARDS: ModeCardDef[] = [
  {
    id: 'competitive',
    titleMn: 'Өрсөлдөөнт 5v5',
    titleEn: 'Competitive',
    modeFilter: 'Competitive 5v5',
    matchModes: ['Competitive 5v5'],
    route: 'play',
    backdropImage: '/assets/cs2/map_dust2_s2.webp',
    characterImage: '/assets/cs2/agent_ricksaw.webp',
    characterAlt: 'CS2 Lt. Commander Ricksaw NSWC SEAL',
    accent: '#4F7CFF',
  },
  {
    id: 'retake',
    titleMn: 'Retake',
    titleEn: 'Retake',
    modeFilter: 'Retake',
    matchModes: ['Retake'],
    route: 'play',
    backdropImage: '/assets/cs2/map_inferno.webp',
    characterImage: '/assets/cs2/agent_ava.webp',
    characterAlt: 'CS2 Special Agent Ava FBI',
    accent: '#7C5CFF',
  },
  {
    id: 'deathmatch',
    titleMn: 'Deathmatch',
    titleEn: 'Deathmatch',
    modeFilter: 'Deathmatch',
    matchModes: ['Deathmatch'],
    route: 'play',
    backdropImage: '/assets/cs2/map_inferno_banana.webp',
    characterImage: '/assets/cs2/agent_miami_darryl.webp',
    characterAlt: 'CS2 Sir Bloody Miami Darryl',
    accent: '#5B6CFF',
  },
  {
    id: 'surf',
    titleMn: 'Surf / KZ',
    titleEn: 'Surf / KZ',
    modeFilter: 'Surf',
    matchModes: ['Surf', 'KZ', 'Movement'],
    route: 'play',
    backdropImage: '/assets/cs2/map_nuke_s2.webp',
    characterImage: '/assets/cs2/agent_number_k.webp',
    characterAlt: 'CS2 Number K The Professionals',
    accent: '#38BDF8',
  },
  {
    id: 'duel',
    titleMn: 'Duel 1v1',
    titleEn: 'Duel 1v1',
    modeFilter: 'Duel 1v1',
    matchModes: ['Duel 1v1'],
    route: 'play',
    backdropImage: '/assets/cs2/map_overpass_s2.webp',
    characterImage: '/assets/cs2/agent_sas.webp',
    characterAlt: 'CS2 D Squadron Officer NZSAS',
    accent: '#8B5CF6',
  },
];

export function CinematicModeCard({
  card,
  onlinePlayers,
  serverCount,
  lang,
  index = 0,
  compact = false,
  active = false,
  onSelect,
}: {
  card: ModeCardDef;
  onlinePlayers: number;
  serverCount: number;
  lang: 'mn' | 'en';
  index?: number;
  compact?: boolean;
  active?: boolean;
  onSelect: () => void;
}) {
  const { ref, onMouseMove, onMouseLeave } = useInteractiveSurface<HTMLButtonElement>({
    enableTilt: true,
    maxTilt: 3.5,
    liftY: -3,
    enableParallax: true,
  });
  const reduceMotion = useReducedMotion();
  const title = lang === 'mn' ? card.titleMn : card.titleEn;
  const patternId = `nx-mode-geo-${card.id}`;

  return (
    <motion.button
      ref={ref}
      type="button"
      data-testid={`mode-card-${card.id}`}
      initial={reduceMotion ? false : { opacity: 0, y: 14 }}
      animate={{ opacity: 1, y: 0 }}
      transition={{ duration: 0.34, delay: index * 0.04, ease: EASE_EXPO }}
      whileTap={reduceMotion ? undefined : { scale: 0.985 }}
      onMouseMove={onMouseMove}
      onMouseLeave={onMouseLeave}
      onClick={onSelect}
      className={`nx-interactive-card group relative flex w-full flex-col justify-between overflow-hidden rounded-[16px] text-left focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[var(--nx-accent)] ${
        compact ? 'h-[214px] sm:h-[234px]' : 'h-[224px] sm:h-[276px] lg:h-[304px] 2xl:h-[312px]'
      } ${active ? 'ring-2 ring-[var(--nx-accent)] border-[var(--nx-accent)]' : ''}`}
      style={{
        backgroundColor: '#111216',
        borderRadius: '16px',
      }}
    >
      {/* Layer 1: Dark Charcoal Studio Base (#111216) */}
      <div
        className="pointer-events-none absolute inset-0"
        style={{
          background:
            'radial-gradient(ellipse 92% 78% at 50% 62%, #171922 0%, #111216 64%, #0D0E12 100%)',
        }}
        aria-hidden="true"
      />

      {/* Layer 2: Original Crisp SVG Geometric Pattern Backdrop (LANN.MN inspired) */}
      <svg
        className="pointer-events-none absolute inset-0 h-full w-full opacity-90"
        aria-hidden="true"
      >
        <defs>
          <pattern id={patternId} width="44" height="44" patternUnits="userSpaceOnUse">
            <path
              d="M22 2 L42 22 L22 42 L2 22 Z"
              fill="none"
              stroke="rgba(255,255,255,0.036)"
              strokeWidth="1"
            />
            <path
              d="M0 22 H44 M22 0 V44"
              fill="none"
              stroke="rgba(255,255,255,0.018)"
              strokeWidth="0.75"
            />
          </pattern>
        </defs>
        <rect width="100%" height="100%" fill={`url(#${patternId})`} />
      </svg>

      {/* Layer 3: Subtle Blue Atmospheric Backlight Behind Operative */}
      <div
        className="pointer-events-none absolute inset-0 z-[4] transition-opacity duration-300 opacity-85 group-hover:opacity-100"
        style={{
          background:
            'radial-gradient(ellipse 76% 62% at 50% 68%, rgba(59, 130, 246, 0.22) 0%, rgba(79, 124, 255, 0.08) 46%, transparent 74%)',
        }}
        aria-hidden="true"
      />

      {/* Layer 4: Restrained Cursor Specular Reflection */}
      <div
        className="pointer-events-none absolute inset-0 z-[5] opacity-0 group-hover:opacity-100 transition-opacity duration-200"
        style={{
          background:
            'radial-gradient(200px circle at var(--spot-x, 50%) var(--spot-y, 55%), rgba(255, 255, 255, 0.065), transparent 70%)',
        }}
        aria-hidden="true"
      />

      {/* Layer 5: Uncropped Authentic CS2 Character Render (Scale 1, Hover <= 1.03, Parallax <= 6px) */}
      <div
        className="pointer-events-none absolute inset-x-2 bottom-0 top-[52px] sm:top-[56px] z-10 flex items-end justify-center overflow-hidden transition-transform duration-200 ease-out"
        style={{
          transform: 'translate3d(calc(var(--px, 0px) * 0.55), calc(var(--py, 0px) * 0.45), 0)',
        }}
      >
        <img
          src={card.characterImage}
          alt={card.characterAlt}
          referrerPolicy="no-referrer"
          loading="eager"
          decoding="async"
          className="h-full w-full max-h-full max-w-full object-contain object-bottom origin-bottom scale-100 drop-shadow-[0_14px_24px_rgba(0,0,0,0.82)] transition-transform duration-200 ease-out group-hover:scale-[1.03]"
        />
      </div>

      {/* Layer 6: Top Header — Mode Title + Green Online Indicator (Top-Left), Server Count (Top-Right) */}
      <div className="relative z-20 flex items-start justify-between gap-1.5 px-3 pt-3 xl:px-3.5 xl:pt-3.5">
        <div className="min-w-0">
          <h3 className="font-display text-[12.5px] xl:text-[14px] font-bold tracking-tight text-[#F5F5F7] leading-tight truncate">
            {title}
          </h3>
          <div className="mt-1 inline-flex items-center gap-1.5 font-mono text-[11px] font-semibold leading-none tabular-nums">
            <span
              className={`h-1.5 w-1.5 rounded-full shrink-0 ${
                onlinePlayers > 0
                  ? 'bg-[#59D98E] shadow-[0_0_6px_#59D98E]'
                  : 'bg-[#59D98E]/80'
              }`}
              aria-hidden="true"
            />
            <span className="text-[#59D98E]">{onlinePlayers}</span>
            <span className="font-sans text-[10px] font-medium text-[#9699A5]">
              {lang === 'mn' ? 'онлайн' : 'online'}
            </span>
          </div>
        </div>

        <div className="shrink-0 text-right font-mono text-[10.5px] xl:text-[11px] font-medium text-[#9699A5] tabular-nums whitespace-nowrap pt-0.5">
          {serverCount} {lang === 'mn' ? 'сервер' : serverCount === 1 ? 'srv' : 'srvs'}
        </div>
      </div>

      {/* Layer 7: Subtle Bottom Anchoring Vignette & 1px Hairline Border */}
      <div
        className="pointer-events-none absolute inset-x-0 bottom-0 z-[15] h-9 bg-gradient-to-t from-[#0D0E12]/75 via-[#0D0E12]/25 to-transparent"
        aria-hidden="true"
      />
      <div
        className="pointer-events-none absolute inset-0 z-30 rounded-[16px] border border-white/[0.08] transition-colors duration-200 group-hover:border-white/[0.20]"
        aria-hidden="true"
      />
    </motion.button>
  );
}
