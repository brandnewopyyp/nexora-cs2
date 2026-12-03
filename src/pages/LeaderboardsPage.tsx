import { useEffect, useState } from 'react';
import { AnimatePresence, motion, useReducedMotion } from 'motion/react';
import { ExternalLink, TrendingDown, TrendingUp, Trophy, X } from 'lucide-react';
import { useNexora } from '../context/NexoraContext';
import { formatUlaanbaatarDate } from '../i18n/translations';
import { AvatarWithFrame } from '../components/profile/AvatarWithFrame';
import { EloProgressBar, RankBadge, RoleBadges } from '../components/ranks/RankBadge';
import {
  AnimatedCounter,
  AnimatedTabs,
  EASE_EXPO,
  InteractiveCard,
  MagneticButton,
  SkeletonBlock,
  SPRING_SNAPPY,
} from '../components/ui/MotionPrimitives';
import type { EloHistoryEntry, LeaderboardEntry, MatchRecord, RankDefinition } from '../types/nexora';

type LeaderboardTab = 'overall' | 'weekly' | 'monthly' | 'seasonal' | 'hof' | 'matches';

interface DistributionItem {
  rank: RankDefinition;
  count: number;
}

export function LeaderboardsPage({ initialTab = 'overall' }: { initialTab?: string | null }) {
  const { apiFetch, lang, navigate } = useNexora();
  const reduceMotion = useReducedMotion();

  const resolveInitial = (): LeaderboardTab => {
    if (
      initialTab === 'weekly' ||
      initialTab === 'monthly' ||
      initialTab === 'seasonal' ||
      initialTab === 'hof' ||
      initialTab === 'matches'
    ) {
      return initialTab;
    }
    return 'overall';
  };

  const [tab, setTab] = useState<LeaderboardTab>(resolveInitial);
  const [rankFilter, setRankFilter] = useState<string>('');
  const [entries, setEntries] = useState<LeaderboardEntry[]>([]);
  const [distribution, setDistribution] = useState<DistributionItem[]>([]);
  const [matches, setMatches] = useState<MatchRecord[]>([]);
  const [loading, setLoading] = useState(true);
  const [selectedPlayer, setSelectedPlayer] = useState<LeaderboardEntry | null>(null);
  const [playerHistory, setPlayerHistory] = useState<EloHistoryEntry[]>([]);

  useEffect(() => {
    setLoading(true);
    if (tab === 'matches') {
      apiFetch<{ matches: MatchRecord[] }>('/api/matches')
        .then((r) => setMatches(Array.isArray(r?.matches) ? r.matches : []))
        .catch(() => {})
        .finally(() => setLoading(false));
    } else {
      const q = rankFilter ? `&rankId=${encodeURIComponent(rankFilter)}` : '';
      apiFetch<{ entries: LeaderboardEntry[]; distribution?: DistributionItem[] }>(
        `/api/leaderboards?period=${tab}${q}`
      )
        .then((r) => {
          setEntries(Array.isArray(r?.entries) ? r.entries : []);
          if (Array.isArray(r?.distribution)) setDistribution(r.distribution);
        })
        .catch(() => {})
        .finally(() => setLoading(false));
    }
  }, [apiFetch, rankFilter, tab]);

  useEffect(() => {
    if (!selectedPlayer) {
      setPlayerHistory([]);
      return;
    }
    apiFetch<{ history: EloHistoryEntry[] }>(`/api/players/${selectedPlayer.userId}/elo-history`)
      .then((res) => setPlayerHistory(res.history || []))
      .catch(() => setPlayerHistory([]));
  }, [apiFetch, selectedPlayer]);

  const activeDistribution = distribution.filter((d) => d.count > 0 || d.rank.id === rankFilter);

  return (
    <div className="space-y-6">
      <div className="flex flex-col lg:flex-row lg:items-center justify-between gap-4">
        <div>
          <h1 className="font-display text-2xl font-bold">
            {lang === 'mn' ? 'Өрсөлдөөнт Чансаа ба Тоглолтууд' : 'Competitive Leaderboards & Matches'}
          </h1>
          <p className="mt-1 text-xs sm:text-sm text-[var(--nx-muted)]">
            {lang === 'mn'
              ? '1-р улирал: Талын Тэргүүн · 20 шатлалт NEXORA цолны систем'
              : 'Season 1: Steppe Vanguard · 20-Tier NEXORA Competitive Ranking'}
          </p>
        </div>

        <AnimatedTabs
          layoutGroupId="leaderboards-period-tabs"
          active={tab}
          onChange={setTab}
          className="self-start"
          items={[
            { id: 'overall', label: lang === 'mn' ? 'Нийт' : 'Overall' },
            { id: 'weekly', label: lang === 'mn' ? '7 хоног' : 'Weekly' },
            { id: 'monthly', label: lang === 'mn' ? 'Сар' : 'Monthly' },
            { id: 'seasonal', label: lang === 'mn' ? 'Улирал' : 'Seasonal' },
            { id: 'hof', label: lang === 'mn' ? 'Алдрын танхим' : 'Hall of Fame' },
            { id: 'matches', label: lang === 'mn' ? 'Тоглолтууд' : 'Matches' },
          ]}
        />
      </div>

      {/* Rank Distribution Filter Strip */}
      {tab !== 'matches' && activeDistribution.length > 0 && (
        <InteractiveCard tilt={false} className="p-3.5 space-y-2.5">
          <div className="flex items-center justify-between text-xs">
            <span className="font-semibold text-[var(--nx-muted)]">
              {lang === 'mn' ? 'Цолны тархалт (Дарж шүүнэ үү)' : 'Rank Distribution (Click to filter)'}
            </span>
            {rankFilter && (
              <button
                type="button"
                onClick={() => setRankFilter('')}
                className="text-[var(--nx-accent)] hover:underline font-medium"
              >
                {lang === 'mn' ? 'Шүүлтүүр цэвэрлэх' : 'Clear rank filter'}
              </button>
            )}
          </div>
          <div className="flex flex-wrap items-center gap-2">
            {activeDistribution.map((item) => {
              const selected = rankFilter === item.rank.id;
              return (
                <button
                  key={item.rank.id}
                  type="button"
                  onClick={() => setRankFilter((prev) => (prev === item.rank.id ? '' : item.rank.id))}
                  className={`inline-flex items-center gap-1.5 rounded-lg border px-2.5 py-1 text-xs transition-colors ${
                    selected
                      ? 'border-[var(--nx-accent)] bg-[var(--nx-accent)]/15 text-white'
                      : 'border-[var(--nx-border)] bg-[var(--nx-surface-elevated)] text-[var(--nx-text)] hover:border-white/25'
                  }`}
                >
                  <RankBadge rank={item.rank} lang={lang} size="xs" />
                  <span className="font-mono text-[11px] text-[var(--nx-muted)] tabular-nums">
                    · {item.count}
                  </span>
                </button>
              );
            })}
          </div>
        </InteractiveCard>
      )}

      {loading ? (
        <div className="space-y-2.5">
          {[0, 1, 2, 3, 4].map((i) => (
            <SkeletonBlock key={i} className="h-12" />
          ))}
        </div>
      ) : tab !== 'matches' ? (
        <InteractiveCard tilt={false} className="overflow-x-auto">
          <table className="w-full text-left text-xs">
            <thead className="border-b border-[var(--nx-border)] text-[var(--nx-muted)]">
              <tr>
                <th className="py-3 px-4">#</th>
                <th className="py-3 px-3">{lang === 'mn' ? 'Тоглогч' : 'Player'}</th>
                <th className="py-3 px-3">{lang === 'mn' ? 'Цол' : 'Rank'}</th>
                <th className="py-3 px-3 text-right">{tab === 'seasonal' ? 'Season ELO' : 'ELO'}</th>
                <th className="py-3 px-3 text-right">W / L</th>
                <th className="py-3 px-3 text-right">K/D</th>
                <th className="py-3 px-3 text-right">HS%</th>
                <th className="py-3 px-3 text-right">ADR</th>
                <th className="py-3 px-4 text-right">{lang === 'mn' ? 'Цаг' : 'Hours'}</th>
              </tr>
            </thead>
            <tbody className="divide-y divide-[var(--nx-border)]">
              {entries.map((e, idx) => (
                <motion.tr
                  key={e.userId}
                  initial={reduceMotion ? false : { opacity: 0, y: 6 }}
                  animate={{ opacity: 1, y: 0 }}
                  transition={{ duration: 0.22, delay: idx * 0.02, ease: EASE_EXPO }}
                  onClick={() => setSelectedPlayer(e)}
                  className="cursor-pointer hover:bg-white/5 transition-colors"
                >
                  <td className="py-3 px-4 font-mono font-bold tabular-nums">
                    {e.rank <= 3 ? <Trophy className="h-4 w-4 text-[#F2CB7B]" /> : `#${e.rank}`}
                  </td>
                  <td className="py-3 px-3">
                    <div className="flex flex-wrap items-center gap-2.5">
                      <AvatarWithFrame src={e.avatarUrl} alt={e.displayName} size="xs" />
                      <span className="font-semibold">
                        {e.clanTag ? <span className="font-mono text-[var(--nx-accent)] mr-1">[{e.clanTag}]</span> : null}
                        {e.displayName}
                      </span>
                      <RoleBadges roles={e.customRoles} lang={lang} max={2} />
                    </div>
                  </td>
                  <td className="py-3 px-3">
                    {e.rankInfo ? (
                      <RankBadge rank={e.rankInfo} lang={lang} size="sm" />
                    ) : (
                      <span className="text-[var(--nx-muted)]">{e.division}</span>
                    )}
                  </td>
                  <td className="py-3 px-3 text-right font-mono font-bold text-[var(--nx-accent)] tabular-nums">
                    {tab === 'seasonal' ? e.seasonalElo : e.elo}
                  </td>
                  <td className="py-3 px-3 text-right font-mono tabular-nums">
                    {e.wins}/{e.losses}
                  </td>
                  <td className="py-3 px-3 text-right font-mono tabular-nums">{e.kdRatio}</td>
                  <td className="py-3 px-3 text-right font-mono tabular-nums">{e.hsPercent}%</td>
                  <td className="py-3 px-3 text-right font-mono tabular-nums">{e.adr}</td>
                  <td className="py-3 px-4 text-right font-mono text-[var(--nx-muted)] tabular-nums">
                    {e.playtimeHours}h
                  </td>
                </motion.tr>
              ))}
            </tbody>
          </table>
        </InteractiveCard>
      ) : (
        <div className="grid grid-cols-1 md:grid-cols-2 lg:grid-cols-3 gap-4">
          {matches.map((m, idx) => (
            <InteractiveCard key={m.id} maxTilt={4} delay={idx * 0.03} className="p-4 space-y-3">
              <div className="relative z-10 flex items-center justify-between text-xs text-[var(--nx-muted)]">
                <span>{m.mode}</span>
                <span className="font-mono">{m.map}</span>
              </div>
              <div className="relative z-10 flex items-center justify-between">
                <span className="text-sm font-semibold">{m.serverName}</span>
                <span className="font-mono text-lg font-bold tabular-nums">
                  {m.scoreCt} : {m.scoreT}
                </span>
              </div>
              <div className="relative z-10 flex items-center justify-between text-xs text-[var(--nx-muted)] pt-2 border-t border-[var(--nx-border)]">
                <span>MVP: {m.mvpName || '—'}</span>
                <span>{formatUlaanbaatarDate(m.startedAt, lang)}</span>
              </div>
            </InteractiveCard>
          ))}
        </div>
      )}

      {/* Selected Player Profile Modal */}
      <AnimatePresence>
        {selectedPlayer && (
          <motion.div
            initial={reduceMotion ? false : { opacity: 0 }}
            animate={{ opacity: 1 }}
            exit={reduceMotion ? undefined : { opacity: 0 }}
            transition={{ duration: 0.18 }}
            className="fixed inset-0 z-50 flex items-center justify-center bg-black/75 p-4"
            onClick={() => setSelectedPlayer(null)}
          >
            <motion.div
              initial={reduceMotion ? false : { opacity: 0, y: 14, scale: 0.96 }}
              animate={{ opacity: 1, y: 0, scale: 1 }}
              exit={reduceMotion ? undefined : { opacity: 0, y: 10, scale: 0.96 }}
              transition={SPRING_SNAPPY}
              className="w-full max-w-lg rounded-2xl border border-white/15 nx-glass-overlay p-6 space-y-4 shadow-2xl relative max-h-[90vh] overflow-y-auto"
              onClick={(e) => e.stopPropagation()}
            >
              <button
                type="button"
                onClick={() => setSelectedPlayer(null)}
                className="absolute top-4 right-4 rounded-lg p-1 text-[var(--nx-muted)] hover:bg-white/10 hover:text-white"
              >
                <X className="h-4 w-4" />
              </button>

              <div className="flex items-center justify-between gap-3 pr-6">
                <div className="flex items-center gap-3 min-w-0">
                  <AvatarWithFrame src={selectedPlayer.avatarUrl} alt={selectedPlayer.displayName} size="lg" />
                  <div className="min-w-0">
                    <h3 className="truncate font-display text-xl font-bold text-white">
                      {selectedPlayer.clanTag ? `[${selectedPlayer.clanTag}] ` : ''}
                      {selectedPlayer.displayName}
                    </h3>
                    <div className="mt-1 flex flex-wrap items-center gap-2">
                      <RankBadge rank={selectedPlayer.rankInfo} lang={lang} size="xs" />
                      <RoleBadges roles={selectedPlayer.customRoles} lang={lang} max={3} />
                    </div>
                  </div>
                </div>
              </div>

              <EloProgressBar
                elo={selectedPlayer.elo}
                rank={selectedPlayer.rankInfo}
                nextRank={selectedPlayer.nextRank}
                lang={lang}
              />

              <div className="grid grid-cols-2 sm:grid-cols-4 gap-2.5 text-xs">
                <div className="rounded-xl bg-[#151821] p-3 border border-white/5">
                  <div className="text-[var(--nx-muted)]">Current ELO</div>
                  <div className="mt-1 font-mono text-base font-bold text-[var(--nx-accent)]">
                    <AnimatedCounter value={selectedPlayer.elo} />
                  </div>
                </div>
                <div className="rounded-xl bg-[#151821] p-3 border border-white/5">
                  <div className="text-[var(--nx-muted)]">Peak ELO</div>
                  <div className="mt-1 font-mono text-base font-bold text-[#F2CB7B]">
                    <AnimatedCounter value={selectedPlayer.peakElo} />
                  </div>
                </div>
                <div className="rounded-xl bg-[#151821] p-3 border border-white/5">
                  <div className="text-[var(--nx-muted)]">Win Rate</div>
                  <div className="mt-1 font-mono text-base font-bold">
                    <AnimatedCounter
                      value={Math.round(
                        (selectedPlayer.wins / Math.max(1, selectedPlayer.wins + selectedPlayer.losses)) * 100
                      )}
                      suffix="%"
                    />
                  </div>
                </div>
                <div className="rounded-xl bg-[#151821] p-3 border border-white/5">
                  <div className="text-[var(--nx-muted)]">K/D · HS%</div>
                  <div className="mt-1 font-mono text-sm font-bold tabular-nums">
                    {selectedPlayer.kdRatio} · {selectedPlayer.hsPercent}%
                  </div>
                </div>
              </div>

              <div className="space-y-2 border-t border-white/10 pt-3">
                <div className="text-xs font-semibold text-white">
                  {lang === 'mn' ? 'Сүүлийн ELO түүх' : 'Recent ELO Rating History'}
                </div>
                {playerHistory.length === 0 ? (
                  <p className="text-xs text-[var(--nx-muted)]">
                    {lang === 'mn' ? 'Одоогоор ELO өөрчлөлтийн бүртгэл алга.' : 'No verified match rating history recorded yet.'}
                  </p>
                ) : (
                  <div className="space-y-1.5 max-h-40 overflow-y-auto pr-1">
                    {playerHistory.slice(0, 8).map((h) => (
                      <div
                        key={h.id}
                        className="flex items-center justify-between rounded-lg bg-[#151821] px-3 py-2 text-xs"
                      >
                        <div className="min-w-0">
                          <div className="truncate font-medium text-white">{h.reason}</div>
                          <div className="text-[10px] text-[var(--nx-muted)] tabular-nums">
                            {h.eloBefore} → {h.eloAfter} · {formatUlaanbaatarDate(h.createdAt, lang)}
                          </div>
                        </div>
                        <span
                          className={`inline-flex items-center gap-1 font-mono font-bold tabular-nums ${
                            h.delta >= 0 ? 'text-[#59D98E]' : 'text-[#F05252]'
                          }`}
                        >
                          {h.delta >= 0 ? <TrendingUp className="h-3 w-3" /> : <TrendingDown className="h-3 w-3" />}
                          {h.delta >= 0 ? `+${h.delta}` : h.delta}
                        </span>
                      </div>
                    ))}
                  </div>
                )}
              </div>

              <div className="flex items-center gap-2.5">
                <MagneticButton
                  onClick={() => {
                    const targetId = selectedPlayer.userId;
                    setSelectedPlayer(null);
                    navigate('profile', targetId);
                  }}
                  className="flex-1 rounded-lg py-2 text-xs"
                >
                  <ExternalLink className="h-3.5 w-3.5" />
                  <span>{lang === 'mn' ? 'Бүтэн профайл үзэх' : 'View Full Profile'}</span>
                </MagneticButton>
                <MagneticButton
                  variant="secondary"
                  onClick={() => setSelectedPlayer(null)}
                  className="rounded-lg px-4 py-2 text-xs"
                >
                  {lang === 'mn' ? 'Хаах' : 'Close'}
                </MagneticButton>
              </div>
            </motion.div>
          </motion.div>
        )}
      </AnimatePresence>
    </div>
  );
}
