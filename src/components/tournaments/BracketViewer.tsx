import { useMemo, useState } from 'react';
import { Maximize2, Minimize2, ZoomIn, ZoomOut } from 'lucide-react';
import type { TournamentMatchNode } from '../../types/nexora';

interface BracketViewerProps {
  matches: TournamentMatchNode[];
  canManage: boolean;
  onReportMatch?: (match: TournamentMatchNode) => void;
}

export function BracketViewer({ matches, canManage, onReportMatch }: BracketViewerProps) {
  const [zoom, setZoom] = useState(1);
  const [hoveredTeamId, setHoveredTeamId] = useState<string | null>(null);

  const rounds = useMemo(() => {
    const map = new Map<number, TournamentMatchNode[]>();
    for (const m of matches) {
      const list = map.get(m.roundNum) || [];
      list.push(m);
      map.set(m.roundNum, list);
    }
    return Array.from(map.entries())
      .sort((a, b) => a[0] - b[0])
      .map(([roundNum, list]) => ({
        roundNum,
        nodes: list.sort((a, b) => a.matchOrder - b.matchOrder),
      }));
  }, [matches]);

  if (rounds.length === 0) {
    return null;
  }

  const cardW = 220;
  const cardH = 74;
  const colGap = 64;
  const baseRowGap = 24;

  const firstRoundCount = Math.max(1, rounds[0]?.nodes.length || 1);
  const svgW = rounds.length * (cardW + colGap) + 40;
  const svgH = Math.max(240, firstRoundCount * (cardH + baseRowGap) + 60);

  // Compute coordinates for each match node
  const posMap = new Map<string, { x: number; y: number }>();
  rounds.forEach((r, rIdx) => {
    const x = 20 + rIdx * (cardW + colGap);
    const span = Math.pow(2, rIdx);
    r.nodes.forEach((node, idx) => {
      const y = 32 + (idx * span + (span - 1) / 2) * (cardH + baseRowGap);
      posMap.set(node.id, { x, y });
    });
  });

  return (
    <div className="space-y-2">
      <div className="flex items-center justify-end gap-1.5 text-xs">
        <button
          type="button"
          onClick={() => setZoom((z) => Math.max(0.65, Number((z - 0.15).toFixed(2))))}
          className="rounded-lg border border-white/15 bg-white/[0.04] p-1.5 text-white hover:bg-white/10"
          title="Zoom out"
        >
          <ZoomOut className="h-3.5 w-3.5" />
        </button>
        <span className="font-mono text-[11px] text-[var(--nx-muted)] px-1.5 tabular-nums">
          {Math.round(zoom * 100)}%
        </span>
        <button
          type="button"
          onClick={() => setZoom((z) => Math.min(1.5, Number((z + 0.15).toFixed(2))))}
          className="rounded-lg border border-white/15 bg-white/[0.04] p-1.5 text-white hover:bg-white/10"
          title="Zoom in"
        >
          <ZoomIn className="h-3.5 w-3.5" />
        </button>
        <button
          type="button"
          onClick={() => setZoom(1)}
          className="rounded-lg border border-white/15 bg-white/[0.04] p-1.5 text-white hover:bg-white/10"
          title="Reset zoom"
        >
          {zoom === 1 ? <Maximize2 className="h-3.5 w-3.5" /> : <Minimize2 className="h-3.5 w-3.5" />}
        </button>
      </div>

      <div className="overflow-auto rounded-2xl border border-white/10 bg-[#06080E] p-3">
        <svg
          width={svgW * zoom}
          height={svgH * zoom}
          viewBox={`0 0 ${svgW} ${svgH}`}
          className="block select-none"
        >
          {/* Round Labels */}
          {rounds.map((r, rIdx) => (
            <text
              key={`rlabel-${r.roundNum}`}
              x={20 + rIdx * (cardW + colGap) + cardW / 2}
              y={16}
              textAnchor="middle"
              fill="rgba(255,255,255,0.55)"
              fontSize="11"
              fontFamily="monospace"
            >
              {rIdx === rounds.length - 1 ? 'GRAND FINAL' : `ROUND ${r.roundNum}`}
            </text>
          ))}

          {/* Orthogonal Connectors */}
          {matches.map((m) => {
            if (!m.nextMatchId) return null;
            const from = posMap.get(m.id);
            const to = posMap.get(m.nextMatchId);
            if (!from || !to) return null;

            const x1 = from.x + cardW;
            const y1 = from.y + cardH / 2;
            const x2 = to.x;
            const y2 = to.y + cardH / 2;
            const midX = (x1 + x2) / 2;
            const highlighted = hoveredTeamId && m.winnerTeamId === hoveredTeamId;

            return (
              <path
                key={`edge-${m.id}`}
                d={`M ${x1} ${y1} L ${midX} ${y1} L ${midX} ${y2} L ${x2} ${y2}`}
                fill="none"
                stroke={highlighted ? '#659BFF' : 'rgba(255,255,255,0.18)'}
                strokeWidth={highlighted ? 2.2 : 1.4}
              />
            );
          })}

          {/* Match Node Cards */}
          {matches.map((m) => {
            const p = posMap.get(m.id);
            if (!p) return null;
            const aWin = m.winnerTeamId && m.winnerTeamId === m.teamAId;
            const bWin = m.winnerTeamId && m.winnerTeamId === m.teamBId;
            const isHighlighted =
              hoveredTeamId && (m.teamAId === hoveredTeamId || m.teamBId === hoveredTeamId);

            return (
              <g
                key={m.id}
                transform={`translate(${p.x}, ${p.y})`}
                onClick={() => canManage && m.teamAId && m.teamBId && m.status !== 'completed' && onReportMatch?.(m)}
                className={canManage && m.teamAId && m.teamBId && m.status !== 'completed' ? 'cursor-pointer' : ''}
              >
                <rect
                  width={cardW}
                  height={cardH}
                  rx={10}
                  fill="#0D1018"
                  stroke={isHighlighted ? '#659BFF' : 'rgba(255,255,255,0.14)'}
                  strokeWidth={isHighlighted ? 1.8 : 1}
                />
                <line x1={0} y1={cardH / 2} x2={cardW} y2={cardH / 2} stroke="rgba(255,255,255,0.08)" />

                {/* Team A Row */}
                <g
                  onMouseEnter={() => m.teamAId && setHoveredTeamId(m.teamAId)}
                  onMouseLeave={() => setHoveredTeamId(null)}
                >
                  <text
                    x={10}
                    y={23}
                    fontSize="11.5"
                    fontWeight={aWin ? '700' : '500'}
                    fill={aWin ? '#59D98E' : m.teamAName ? '#F5F5F7' : 'rgba(255,255,255,0.35)'}
                  >
                    {m.teamATag ? `[${m.teamATag}] ${m.teamAName}`.slice(0, 21) : 'TBD'}
                  </text>
                  <text
                    x={cardW - 12}
                    y={23}
                    textAnchor="end"
                    fontSize="12"
                    fontFamily="monospace"
                    fontWeight="700"
                    fill={aWin ? '#59D98E' : '#94A3B8'}
                  >
                    {m.status === 'completed' ? m.scoreA : '—'}
                  </text>
                </g>

                {/* Team B Row */}
                <g
                  onMouseEnter={() => m.teamBId && setHoveredTeamId(m.teamBId)}
                  onMouseLeave={() => setHoveredTeamId(null)}
                >
                  <text
                    x={10}
                    y={58}
                    fontSize="11.5"
                    fontWeight={bWin ? '700' : '500'}
                    fill={bWin ? '#59D98E' : m.teamBName ? '#F5F5F7' : 'rgba(255,255,255,0.35)'}
                  >
                    {m.teamBTag ? `[${m.teamBTag}] ${m.teamBName}`.slice(0, 21) : 'TBD'}
                  </text>
                  <text
                    x={cardW - 12}
                    y={58}
                    textAnchor="end"
                    fontSize="12"
                    fontFamily="monospace"
                    fontWeight="700"
                    fill={bWin ? '#59D98E' : '#94A3B8'}
                  >
                    {m.status === 'completed' ? m.scoreB : '—'}
                  </text>
                </g>
              </g>
            );
          })}
        </svg>
      </div>
    </div>
  );
}
