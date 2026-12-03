import { useId } from 'react';
import {
  BadgeCheck,
  Code2,
  Crown,
  Flame,
  Gavel,
  Gem,
  Handshake,
  LifeBuoy,
  Shield,
  Sliders,
  Sparkles,
  User,
  Video,
} from 'lucide-react';
import type { Language, RankDefinition, UserCustomRole } from '../../types/nexora';

export type BadgeSize = 'xs' | 'sm' | 'md' | 'lg' | 'xl';

const SIZE_MAP: Record<BadgeSize, number> = {
  xs: 20,
  sm: 26,
  md: 36,
  lg: 54,
  xl: 88,
};

function getDivisionFamily(iconKey: string): {
  family:
    | 'bronze'
    | 'silver'
    | 'gold'
    | 'plat'
    | 'diamond'
    | 'master'
    | 'grandmaster'
    | 'elite'
    | 'immortal'
    | 'legend';
  pips: number;
} {
  if (iconKey.startsWith('bronze_')) return { family: 'bronze', pips: Number(iconKey.split('_')[1]) || 1 };
  if (iconKey.startsWith('silver_')) return { family: 'silver', pips: Number(iconKey.split('_')[1]) || 1 };
  if (iconKey.startsWith('gold_')) return { family: 'gold', pips: Number(iconKey.split('_')[1]) || 1 };
  if (iconKey.startsWith('plat_')) return { family: 'plat', pips: Number(iconKey.split('_')[1]) || 1 };
  if (iconKey.startsWith('diamond_')) return { family: 'diamond', pips: Number(iconKey.split('_')[1]) || 1 };
  if (iconKey === 'master') return { family: 'master', pips: 0 };
  if (iconKey === 'grandmaster') return { family: 'grandmaster', pips: 0 };
  if (iconKey === 'elite') return { family: 'elite', pips: 0 };
  if (iconKey === 'immortal') return { family: 'immortal', pips: 0 };
  if (iconKey === 'nexora_legend') return { family: 'legend', pips: 0 };
  return { family: 'silver', pips: 1 };
}

export function RankMedalSvg({
  rank,
  size = 'md',
  className = '',
}: {
  rank: RankDefinition;
  size?: BadgeSize;
  className?: string;
}) {
  const uid = useId().replace(/:/g, '');
  const px = SIZE_MAP[size];

  if (rank.customIconUrl) {
    return (
      <img
        src={rank.customIconUrl}
        alt={rank.name}
        width={px}
        height={px}
        referrerPolicy="no-referrer"
        className={`shrink-0 object-contain drop-shadow-[0_4px_12px_rgba(0,0,0,0.65)] ${className}`}
        style={{ width: px, height: px }}
      />
    );
  }

  const { family, pips } = getDivisionFamily(rank.iconKey);
  const c1 = rank.color || '#659BFF';
  const c2 = rank.secondaryColor || '#1E293B';
  const glow = rank.glowColor || c1;
  const isLegend = family === 'legend' || rank.iconKey === 'nexora_legend';
  const showMetallicSweep = size !== 'xs';

  return (
    <svg
      width={px}
      height={px}
      viewBox="0 0 64 64"
      className={`shrink-0 select-none ${className}`}
      aria-label={rank.name}
      style={{ filter: `drop-shadow(0 0 ${size === 'xl' ? '12px' : '5px'} ${glow}66)` }}
    >
      <defs>
        <linearGradient id={`rim-${uid}`} x1="0" y1="0" x2="1" y2="1">
          <stop offset="0%" stopColor={c1} />
          <stop offset="50%" stopColor={isLegend ? '#F2CB7B' : '#FFFFFF'} stopOpacity="0.92" />
          <stop offset="100%" stopColor={c2} />
        </linearGradient>
        <linearGradient id={`core-${uid}`} x1="0" y1="0" x2="0" y2="1">
          <stop offset="0%" stopColor={isLegend ? '#181029' : c2} />
          <stop offset="100%" stopColor="#07080D" />
        </linearGradient>
        <radialGradient id={`aura-${uid}`} cx="50%" cy="42%" r="54%">
          <stop offset="0%" stopColor={isLegend ? '#8B5CF6' : glow} stopOpacity="0.55" />
          <stop offset="100%" stopColor="#000000" stopOpacity="0" />
        </radialGradient>
        {showMetallicSweep && (
          <linearGradient id={`sheen-${uid}`} x1="-0.3" y1="0" x2="0.4" y2="1">
            <stop offset="0%" stopColor="#FFFFFF" stopOpacity="0" />
            <stop offset="46%" stopColor="#FFFFFF" stopOpacity="0" />
            <stop offset="50%" stopColor="#FFFFFF" stopOpacity="0.52" />
            <stop offset="54%" stopColor="#FFFFFF" stopOpacity="0" />
            <stop offset="100%" stopColor="#FFFFFF" stopOpacity="0" />
            <animateTransform
              attributeName="gradientTransform"
              type="translate"
              values="-1.2 0; 1.6 0; 1.6 0"
              keyTimes="0; 0.34; 1"
              dur="4.8s"
              repeatCount="indefinite"
            />
          </linearGradient>
        )}
      </defs>

      {/* Ambient Medal Aura */}
      <circle cx="32" cy="32" r="29" fill={`url(#aura-${uid})`} />

      {/* Outer Wings for Silver+, Elite, Grandmaster, Immortal, Legend */}
      {(family === 'silver' ||
        family === 'gold' ||
        family === 'plat' ||
        family === 'diamond' ||
        family === 'master' ||
        family === 'grandmaster' ||
        family === 'elite' ||
        family === 'immortal' ||
        isLegend) && (
        <g opacity={family === 'silver' ? 0.72 : 0.94}>
          <path
            d="M14 25 L4 18 L8 28 L5 34 L14 37 Z"
            fill={`url(#rim-${uid})`}
            stroke="#06070B"
            strokeWidth="0.9"
          />
          <path
            d="M50 25 L60 18 L56 28 L59 34 L50 37 Z"
            fill={`url(#rim-${uid})`}
            stroke="#06070B"
            strokeWidth="0.9"
          />
        </g>
      )}

      {/* Crown / Crest Horns for Gold+, Master+, Legend */}
      {(family === 'gold' ||
        family === 'master' ||
        family === 'grandmaster' ||
        family === 'elite' ||
        family === 'immortal' ||
        isLegend) && (
        <path
          d="M21 15 L25 7 L32 12 L39 7 L43 15 Z"
          fill={isLegend ? '#F2CB7B' : `url(#rim-${uid})`}
          stroke="#06070B"
          strokeWidth="1"
        />
      )}

      {/* Main Armored Shield / Medallion Chassis */}
      {isLegend ? (
        <>
          <polygon
            points="32,7 53,17 50,43 32,58 14,43 11,17"
            fill={`url(#core-${uid})`}
            stroke="#F2CB7B"
            strokeWidth="2.4"
          />
          <polygon
            points="32,12 48,20 45,40 32,52 19,40 16,20"
            fill="none"
            stroke="#8B5CF6"
            strokeWidth="1.6"
          />
          {/* Cosmic NEXORA Crystal & Sigil */}
          <polygon points="32,17 42,30 32,45 22,30" fill="#8B5CF6" opacity="0.88" />
          <polygon points="32,17 42,30 32,31" fill="#F2CB7B" opacity="0.75" />
          <path d="M26 35 V25 L38 35 V25" fill="none" stroke="#FFFFFF" strokeWidth="2.1" strokeLinecap="round" strokeLinejoin="round" />
          {showMetallicSweep && (
            <polygon points="32,7 53,17 50,43 32,58 14,43 11,17" fill={`url(#sheen-${uid})`} />
          )}
        </>
      ) : family === 'diamond' || family === 'plat' ? (
        <>
          <polygon
            points="32,8 52,24 44,50 20,50 12,24"
            fill={`url(#core-${uid})`}
            stroke={`url(#rim-${uid})`}
            strokeWidth="2.4"
          />
          <polygon points="32,16 44,29 32,44 20,29" fill={c1} opacity="0.82" />
          <polygon points="32,16 44,29 32,30" fill="#FFFFFF" opacity="0.52" />
          {showMetallicSweep && (
            <polygon points="32,8 52,24 44,50 20,50 12,24" fill={`url(#sheen-${uid})`} />
          )}
        </>
      ) : family === 'master' || family === 'grandmaster' || family === 'elite' || family === 'immortal' ? (
        <>
          <polygon
            points="32,9 51,19 51,41 32,55 13,41 13,19"
            fill={`url(#core-${uid})`}
            stroke={`url(#rim-${uid})`}
            strokeWidth="2.5"
          />
          <circle cx="32" cy="31" r="11" fill={c1} fillOpacity="0.22" stroke={c1} strokeWidth="1.6" />
          <polygon points="32,18 39,31 32,43 25,31" fill={`url(#rim-${uid})`} />
          {showMetallicSweep && (
            <polygon points="32,9 51,19 51,41 32,55 13,41 13,19" fill={`url(#sheen-${uid})`} />
          )}
        </>
      ) : (
        <>
          <polygon
            points="32,10 50,19 47,42 32,54 17,42 14,19"
            fill={`url(#core-${uid})`}
            stroke={`url(#rim-${uid})`}
            strokeWidth="2.3"
          />
          <path
            d="M23 34 L32 21 L41 34 L32 30 Z"
            fill={`url(#rim-${uid})`}
          />
          {showMetallicSweep && (
            <polygon points="32,10 50,19 47,42 32,54 17,42 14,19" fill={`url(#sheen-${uid})`} />
          )}
        </>
      )}

      {/* Tier Pips (I / II / III) */}
      {pips > 0 && (
        <g>
          {Array.from({ length: pips }).map((_, i) => {
            const totalW = (pips - 1) * 7;
            const cx = 32 - totalW / 2 + i * 7;
            return (
              <polygon
                key={i}
                points={`${cx},45 ${cx + 2.4},48 ${cx},51 ${cx - 2.4},48`}
                fill={c1}
                stroke="#06070B"
                strokeWidth="0.7"
              />
            );
          })}
        </g>
      )}
    </svg>
  );
}

export function RankBadge({
  rank,
  lang = 'en',
  size = 'sm',
  showName = true,
  className = '',
}: {
  rank?: RankDefinition | null;
  lang?: Language;
  size?: BadgeSize;
  showName?: boolean;
  className?: string;
}) {
  if (!rank) return null;
  const label = lang === 'mn' ? rank.nameMn : rank.name;
  const isLegend = rank.iconKey === 'nexora_legend';

  return (
    <span className={`inline-flex items-center gap-1.5 min-w-0 ${className}`}>
      <RankMedalSvg rank={rank} size={size} />
      {showName && (
        <span
          className={`truncate font-semibold ${
            size === 'xs' ? 'text-[11px]' : size === 'lg' || size === 'xl' ? 'text-sm' : 'text-xs'
          }`}
          style={{
            color: isLegend ? '#F2CB7B' : rank.color,
          }}
        >
          {label}
        </span>
      )}
    </span>
  );
}

export function EloProgressBar({
  elo,
  rank,
  nextRank,
  lang = 'en',
}: {
  elo: number;
  rank?: RankDefinition;
  nextRank?: RankDefinition | null;
  lang?: Language;
}) {
  const curMin = rank?.minElo ?? 0;
  const nxtMin = nextRank?.minElo ?? curMin + 500;
  const pct = nextRank
    ? Math.max(0, Math.min(100, ((elo - curMin) / Math.max(1, nxtMin - curMin)) * 100))
    : 100;
  const needed = nextRank ? Math.max(0, nextRank.minElo - elo) : 0;
  const barColor = rank?.iconKey === 'nexora_legend' ? '#F2CB7B' : rank?.color || 'var(--nx-accent)';

  return (
    <div className="space-y-1.5">
      <div className="flex items-center justify-between text-[11px]">
        <span className="text-[var(--nx-muted)]">
          {nextRank
            ? lang === 'mn'
              ? `Дараагийн цол (${nextRank.nameMn}): ${needed} ELO дутуу`
              : `${needed} ELO to ${nextRank.name}`
            : lang === 'mn'
            ? 'Дээд зэрэглэлд хүрсэн'
            : 'Maximum Rank Achieved'}
        </span>
        <span className="font-mono font-semibold tabular-nums" style={{ color: barColor }}>
          {elo.toLocaleString()} {nextRank ? `/ ${nextRank.minElo.toLocaleString()}` : 'ELO'}
        </span>
      </div>
      <div className="h-2 w-full overflow-hidden rounded-full bg-white/10">
        <div
          className="h-full rounded-full transition-all duration-500"
          style={{
            width: `${pct}%`,
            background:
              rank?.iconKey === 'nexora_legend'
                ? 'linear-gradient(90deg, #8B5CF6, #F2CB7B)'
                : `linear-gradient(90deg, ${barColor}AA, ${barColor})`,
          }}
        />
      </div>
    </div>
  );
}

export function RoleIcon({ iconKey, className = 'h-3 w-3' }: { iconKey: string; className?: string }) {
  switch (iconKey) {
    case 'crown':
      return <Crown className={className} />;
    case 'code':
      return <Code2 className={className} />;
    case 'sliders':
      return <Sliders className={className} />;
    case 'shield':
      return <Shield className={className} />;
    case 'gavel':
      return <Gavel className={className} />;
    case 'lifebuoy':
      return <LifeBuoy className={className} />;
    case 'handshake':
      return <Handshake className={className} />;
    case 'video':
      return <Video className={className} />;
    case 'badge_check':
      return <BadgeCheck className={className} />;
    case 'gem':
      return <Gem className={className} />;
    case 'flame':
      return <Flame className={className} />;
    case 'sparkles':
      return <Sparkles className={className} />;
    default:
      return <User className={className} />;
  }
}

export function RoleBadges({
  roles,
  lang = 'en',
  max = 3,
}: {
  roles?: UserCustomRole[];
  lang?: Language;
  max?: number;
}) {
  if (!roles || roles.length === 0) return null;
  const visible = [...roles].sort((a, b) => b.priority - a.priority).slice(0, max);

  return (
    <span className="inline-flex flex-wrap items-center gap-1.5">
      {visible.map((r) => {
        const label = lang === 'mn' ? r.nameMn : r.name;
        return (
          <span
            key={r.roleId}
            className={`inline-flex items-center gap-1 text-[11px] font-semibold leading-none ${
              r.animatedGradient ? 'animate-pulse' : ''
            }`}
            style={{
              color: r.color,
            }}
            title={label}
          >
            {r.customIconUrl ? (
              <img
                src={r.customIconUrl}
                alt={label}
                referrerPolicy="no-referrer"
                className="h-3.5 w-3.5 rounded-sm object-contain"
              />
            ) : (
              <RoleIcon iconKey={r.iconKey} className="h-3 w-3 shrink-0" />
            )}
            <span
              className={r.gradientTo ? 'bg-clip-text text-transparent' : ''}
              style={
                r.gradientTo
                  ? { backgroundImage: `linear-gradient(90deg, ${r.color}, ${r.gradientTo})` }
                  : undefined
              }
            >
              {label}
            </span>
          </span>
        );
      })}
    </span>
  );
}
