import { useId, useMemo, useState } from 'react';
import { motion, useReducedMotion } from 'motion/react';
import { TrendingDown, TrendingUp } from 'lucide-react';
import { formatUlaanbaatarDate } from '../../i18n/translations';
import { AnimatedTabs, EASE_EXPO } from '../ui/MotionPrimitives';
import type { EloHistoryEntry, Language } from '../../types/nexora';

type RangeKey = '7d' | '30d' | 'seasonal' | 'all';

export function EloHistoryChart({
  history,
  currentElo,
  accentColor = '#659BFF',
  lang = 'en',
}: {
  history: EloHistoryEntry[];
  currentElo: number;
  accentColor?: string;
  lang?: Language;
}) {
  const uid = useId().replace(/:/g, '');
  const reduceMotion = useReducedMotion();
  const [range, setRange] = useState<RangeKey>('all');
  const [hoverIdx, setHoverIdx] = useState<number | null>(null);

  const orderedPoints = useMemo(() => {
    const sorted = [...history].sort(
      (a, b) => new Date(a.createdAt).getTime() - new Date(b.createdAt).getTime()
    );
    const now = Date.now();
    if (range === '7d') {
      return sorted.filter((h) => now - new Date(h.createdAt).getTime() <= 7 * 86400 * 1000);
    }
    if (range === '30d') {
      return sorted.filter((h) => now - new Date(h.createdAt).getTime() <= 30 * 86400 * 1000);
    }
    if (range === 'seasonal') {
      const s = sorted.filter((h) => (h.seasonId || 'season_1') === 'season_1');
      return s.length > 0 ? s : sorted;
    }
    return sorted;
  }, [history, range]);

  const points = useMemo(() => {
    if (orderedPoints.length === 0) return [];
    // Include initial pre-first-event baseline for clean curve when >= 1 event exists
    const list = orderedPoints.map((entry) => ({
      id: entry.id,
      elo: entry.eloAfter,
      eloBefore: entry.eloBefore,
      delta: entry.delta,
      reason: entry.reason,
      rankAfterName: entry.rankAfterName,
      createdAt: entry.createdAt,
    }));
    return list;
  }, [orderedPoints]);

  const stats = useMemo(() => {
    if (points.length === 0) {
      return { peak: currentElo, low: currentElo, net: 0 };
    }
    const elos = points.map((p) => p.elo);
    return {
      peak: Math.max(...elos),
      low: Math.min(...elos),
      net: points[points.length - 1].elo - points[0].eloBefore,
    };
  }, [currentElo, points]);

  const W = 720;
  const H = 220;
  const PAD_X = 36;
  const PAD_Y = 24;

  const coords = useMemo(() => {
    if (points.length === 0) return [];
    const elos = points.map((p) => p.elo);
    const minVal = Math.min(...elos) - 25;
    const maxVal = Math.max(...elos) + 25;
    const span = Math.max(40, maxVal - minVal);
    return points.map((pt, i) => {
      const x =
        points.length === 1
          ? W / 2
          : PAD_X + (i / (points.length - 1)) * (W - PAD_X * 2);
      const y = H - PAD_Y - ((pt.elo - minVal) / span) * (H - PAD_Y * 2);
      return { x, y, pt, minVal, maxVal };
    });
  }, [points]);

  const linePath = useMemo(() => {
    if (coords.length < 2) return '';
    return coords
      .map((c, idx) => `${idx === 0 ? 'M' : 'L'} ${c.x.toFixed(1)} ${c.y.toFixed(1)}`)
      .join(' ');
  }, [coords]);

  const areaPath = useMemo(() => {
    if (coords.length < 2) return '';
    const first = coords[0];
    const last = coords[coords.length - 1];
    return `${linePath} L ${last.x.toFixed(1)} ${(H - PAD_Y).toFixed(1)} L ${first.x.toFixed(1)} ${(H - PAD_Y).toFixed(1)} Z`;
  }, [coords, linePath]);

  const activePoint = hoverIdx !== null && coords[hoverIdx] ? coords[hoverIdx] : coords[coords.length - 1] ?? null;

  return (
    <div className="space-y-4">
      <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-3">
        <div className="space-y-0.5">
          <h3 className="font-display text-base font-bold text-[var(--nx-text)]">
            {lang === 'mn' ? 'ELO Чансааны График' : 'ELO Rating Progression'}
          </h3>
          <div className="flex flex-wrap items-center gap-3 text-xs text-[var(--nx-muted)] tabular-nums">
            <span>
              {lang === 'mn' ? 'Оргил:' : 'Peak:'}{' '}
              <strong className="font-mono text-[#F2CB7B]">{stats.peak.toLocaleString()}</strong>
            </span>
            <span aria-hidden="true">·</span>
            <span>
              {lang === 'mn' ? 'Доод:' : 'Low:'}{' '}
              <strong className="font-mono text-[var(--nx-text)]">{stats.low.toLocaleString()}</strong>
            </span>
            <span aria-hidden="true">·</span>
            <span className="inline-flex items-center gap-1">
              {stats.net >= 0 ? (
                <TrendingUp className="h-3.5 w-3.5 text-[#59D98E]" />
              ) : (
                <TrendingDown className="h-3.5 w-3.5 text-[#F05252]" />
              )}
              <strong className={`font-mono ${stats.net >= 0 ? 'text-[#59D98E]' : 'text-[#F05252]'}`}>
                {stats.net >= 0 ? `+${stats.net}` : stats.net} ELO
              </strong>
            </span>
          </div>
        </div>

        <AnimatedTabs
          layoutGroupId={`elo-range-${uid}`}
          active={range}
          onChange={(next) => {
            setHoverIdx(null);
            setRange(next);
          }}
          items={[
            { id: '7d' as const, label: '7D' },
            { id: '30d' as const, label: '30D' },
            { id: 'seasonal' as const, label: lang === 'mn' ? 'Улирал' : 'Season' },
            { id: 'all' as const, label: lang === 'mn' ? 'Бүгд' : 'All' },
          ]}
        />
      </div>

      {coords.length < 2 ? (
        <div className="flex h-48 flex-col items-center justify-center rounded-xl border border-dashed border-[var(--nx-border)] bg-[var(--nx-surface-elevated)] px-4 text-center">
          <p className="text-sm font-medium text-[var(--nx-text)]">
            {lang === 'mn' ? 'График зурахад хангалттай өгөгдөл хараахан алга' : 'Not enough match history in this range'}
          </p>
          <p className="mt-1 text-xs text-[var(--nx-muted)]">
            {lang === 'mn'
              ? 'Баталгаажсан 2-оос дээш ELO бүртгэл үүссэний дараа муруй график энд харагдана.'
              : 'At least 2 verified match ELO events are needed to plot a progression curve.'}
          </p>
        </div>
      ) : (
        <div className="relative rounded-xl border border-[var(--nx-border)] bg-[#080A10] p-3">
          {/* Active Point Summary Strip */}
          {activePoint && (
            <div className="mb-2 flex flex-wrap items-center justify-between gap-2 border-b border-white/8 pb-2 text-xs">
              <div className="min-w-0">
                <span className="font-semibold text-white">{activePoint.pt.reason}</span>
                <span className="ml-2 text-[var(--nx-muted)] tabular-nums">
                  {formatUlaanbaatarDate(activePoint.pt.createdAt, lang)}
                </span>
              </div>
              <div className="flex items-center gap-2 font-mono tabular-nums">
                <span className="text-[var(--nx-muted)]">
                  {activePoint.pt.eloBefore} → <strong className="text-white">{activePoint.pt.elo}</strong>
                </span>
                <span className={activePoint.pt.delta >= 0 ? 'font-bold text-[#59D98E]' : 'font-bold text-[#F05252]'}>
                  {activePoint.pt.delta >= 0 ? `+${activePoint.pt.delta}` : activePoint.pt.delta}
                </span>
              </div>
            </div>
          )}

          <svg
            viewBox={`0 0 ${W} ${H}`}
            className="h-52 w-full overflow-visible select-none"
            onMouseLeave={() => setHoverIdx(null)}
          >
            <defs>
              <linearGradient id={`eloArea-${uid}`} x1="0" y1="0" x2="0" y2="1">
                <stop offset="0%" stopColor={accentColor} stopOpacity="0.34" />
                <stop offset="100%" stopColor={accentColor} stopOpacity="0.0" />
              </linearGradient>
              <linearGradient id={`eloStroke-${uid}`} x1="0" y1="0" x2="1" y2="0">
                <stop offset="0%" stopColor={accentColor} />
                <stop offset="100%" stopColor="#F2CB7B" />
              </linearGradient>
            </defs>

            {/* Horizontal Grid Lines */}
            {[0.2, 0.5, 0.8].map((ratio) => {
              const y = PAD_Y + ratio * (H - PAD_Y * 2);
              const val = Math.round(
                coords[0].maxVal - ratio * (coords[0].maxVal - coords[0].minVal)
              );
              return (
                <g key={ratio}>
                  <line
                    x1={PAD_X}
                    y1={y}
                    x2={W - PAD_X}
                    y2={y}
                    stroke="rgba(255,255,255,0.06)"
                    strokeDasharray="3 4"
                  />
                  <text
                    x={PAD_X - 6}
                    y={y + 3}
                    textAnchor="end"
                    fill="rgba(255,255,255,0.42)"
                    fontSize="10"
                    fontFamily="var(--nx-font-mono)"
                  >
                    {val}
                  </text>
                </g>
              );
            })}

            {/* Area Fill */}
            <motion.path
              d={areaPath}
              fill={`url(#eloArea-${uid})`}
              initial={reduceMotion ? false : { opacity: 0 }}
              animate={{ opacity: 1 }}
              transition={{ duration: 0.45, ease: EASE_EXPO }}
            />

            {/* Animated Progression Curve */}
            <motion.path
              d={linePath}
              fill="none"
              stroke={`url(#eloStroke-${uid})`}
              strokeWidth="2.8"
              strokeLinecap="round"
              strokeLinejoin="round"
              initial={reduceMotion ? false : { pathLength: 0 }}
              animate={{ pathLength: 1 }}
              transition={{ duration: 0.75, ease: EASE_EXPO }}
            />

            {/* Hover Crosshair */}
            {activePoint && (
              <line
                x1={activePoint.x}
                y1={PAD_Y - 4}
                x2={activePoint.x}
                y2={H - PAD_Y}
                stroke="rgba(255,255,255,0.22)"
                strokeDasharray="2 3"
              />
            )}

            {/* Interactive Data Nodes */}
            {coords.map((c, idx) => {
              const isSelected = activePoint?.pt.id === c.pt.id;
              return (
                <g
                  key={c.pt.id}
                  className="cursor-pointer"
                  onMouseEnter={() => setHoverIdx(idx)}
                  onClick={() => setHoverIdx(idx)}
                >
                  <circle cx={c.x} cy={c.y} r="14" fill="transparent" />
                  <circle
                    cx={c.x}
                    cy={c.y}
                    r={isSelected ? 5.5 : 3.5}
                    fill={c.pt.delta >= 0 ? '#59D98E' : '#F05252'}
                    stroke="#080A10"
                    strokeWidth="2"
                  />
                </g>
              );
            })}
          </svg>
        </div>
      )}
    </div>
  );
}
