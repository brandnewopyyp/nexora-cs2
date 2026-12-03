import { useEffect, useMemo, useState } from 'react';
import { AnimatePresence, motion, useReducedMotion } from 'motion/react';
import {
  Crosshair,
  Hash,
  Palette,
  Search,
  Server,
  Shield,
  ShoppingBag,
  Sparkles,
  Swords,
  Trophy,
  UserCheck,
  Users,
  X,
} from 'lucide-react';
import { useNexora, type ActiveRoute } from '../../context/NexoraContext';
import { NEXORA_THEMES } from '../../engine/themes';
import { EASE_EXPO, SPRING_SNAPPY } from '../ui/MotionPrimitives';
import type { CosmeticItem } from '../../types/nexora';

interface SearchResponse {
  cosmetics: CosmeticItem[];
  players: Array<{ id: string; display_name: string; avatar_url: string; elo: number; division: string }>;
  friends: Array<{ id: string; display_name: string; avatar_url: string; elo: number }>;
  clans: Array<{ id: string; name: string; tag: string; elo: number; accent_color: string }>;
  servers: Array<{ id: string; name: string; mode: string; map: string; status: string }>;
  tournaments: Array<{ id: string; title: string; title_mn: string; format: string; status: string }>;
  matches: Array<{ id: string; map: string; mode: string; score_ct: number; score_t: number; status: string }>;
  channels: Array<{ id: string; slug: string; name: string; name_mn: string }>;
}

interface ActionEntry {
  key: string;
  label: string;
  meta: string;
  run: () => void;
}

export function CommandPalette() {
  const { commandOpen, setCommandOpen, navigate, servers, setThemeId, lang, apiFetch } = useNexora();
  const [query, setQuery] = useState('');
  const [results, setResults] = useState<SearchResponse | null>(null);
  const [recentQueries, setRecentQueries] = useState<string[]>([]);
  const [selectedIndex, setSelectedIndex] = useState(0);
  const reduceMotion = useReducedMotion();

  useEffect(() => {
    if (!commandOpen) return;
    const trimmed = query.trim();
    if (!trimmed) {
      setResults(null);
      return;
    }
    const timer = window.setTimeout(() => {
      apiFetch<SearchResponse>(`/api/search?q=${encodeURIComponent(trimmed)}`)
        .then((res) => setResults(res))
        .catch(() => setResults(null));
    }, 120);
    return () => window.clearTimeout(timer);
  }, [apiFetch, commandOpen, query]);

  const recordAndClose = (fn: () => void) => {
    const trimmed = query.trim();
    if (trimmed.length >= 2) {
      setRecentQueries((prev) => [trimmed, ...prev.filter((q) => q !== trimmed)].slice(0, 5));
    }
    fn();
    setCommandOpen(false);
  };

  const staticCommands = useMemo(() => {
    const pages: Array<{ label: string; route: ActiveRoute; icon: typeof Server }> = [
      { label: lang === 'mn' ? 'Нүүр хуудас' : 'Home Dashboard', route: 'home', icon: Trophy },
      { label: lang === 'mn' ? 'Бүх CS2 серверүүд' : 'Play & Server Browser', route: 'play', icon: Server },
      { label: lang === 'mn' ? 'Тэмцээн & Бракет' : 'Tournaments & Brackets', route: 'tournaments', icon: Trophy },
      { label: lang === 'mn' ? 'Нийгэмлэг & Чат' : 'Community Chat & DMs', route: 'community', icon: Hash },
      { label: lang === 'mn' ? '3D Скин Студи' : '3D Skinchanger Studio', route: 'skinchanger', icon: Sparkles },
      { label: lang === 'mn' ? 'NEX Онооны Дэлгүүр' : 'NEX Points Shop', route: 'shop', icon: ShoppingBag },
      { label: lang === 'mn' ? 'Чансаа ба Тоглолт' : 'Leaderboards', route: 'leaderboards', icon: Trophy },
      { label: lang === 'mn' ? 'Клан ба HQ' : 'Clans & HQ', route: 'clans', icon: Swords },
      { label: lang === 'mn' ? 'Шударга тоглолт' : 'Fair Play & Appeals', route: 'fairplay', icon: Shield },
      { label: lang === 'mn' ? 'Загварын Студи (20)' : 'Theme Studio (20)', route: 'settings-themes', icon: Palette },
      { label: lang === 'mn' ? 'Админ удирдлага' : 'Admin Dashboard', route: 'admin', icon: Shield },
    ];

    const q = query.trim().toLowerCase();
    const matchedPages = pages.filter((p) => !q || p.label.toLowerCase().includes(q));
    const matchedServers = q
      ? []
      : servers.slice(0, 4);
    const matchedThemes = NEXORA_THEMES.filter((t) => !q || t.name.toLowerCase().includes(q)).slice(0, 4);

    return { matchedPages, matchedServers, matchedThemes };
  }, [lang, query, servers]);

  // Flat list of keyboard-selectable actions
  const flatActions = useMemo<ActionEntry[]>(() => {
    const list: ActionEntry[] = [];
    if (results) {
      results.players.forEach((p) =>
        list.push({
          key: `pl-${p.id}`,
          label: p.display_name,
          meta: `${p.elo} ELO`,
          run: () => navigate('profile', p.id),
        })
      );
      results.friends.forEach((f) =>
        list.push({
          key: `fr-${f.id}`,
          label: f.display_name,
          meta: `Friend · ${f.elo} ELO`,
          run: () => navigate('profile', f.id),
        })
      );
      results.cosmetics.forEach((c) =>
        list.push({
          key: `cos-${c.id}`,
          label: c.name,
          meta: `${c.category} · ${c.pointsPrice} NEX`,
          run: () => navigate('skinchanger', c.id),
        })
      );
      results.clans.forEach((c) =>
        list.push({
          key: `clan-${c.id}`,
          label: `[${c.tag}] ${c.name}`,
          meta: `${c.elo} ELO`,
          run: () => navigate('clans', 'hq'),
        })
      );
      results.tournaments.forEach((t) =>
        list.push({
          key: `tour-${t.id}`,
          label: lang === 'mn' ? t.title_mn : t.title,
          meta: t.status,
          run: () => navigate('tournaments', t.id),
        })
      );
      results.matches.forEach((m) =>
        list.push({
          key: `m-${m.id}`,
          label: `${m.map} · ${m.score_ct}:${m.score_t}`,
          meta: m.mode,
          run: () => navigate('matches'),
        })
      );
      results.channels.forEach((ch) =>
        list.push({
          key: `ch-${ch.id}`,
          label: `#${ch.slug}`,
          meta: lang === 'mn' ? ch.name_mn : ch.name,
          run: () => navigate('community', ch.id),
        })
      );
      results.servers.forEach((s) =>
        list.push({
          key: `srv-${s.id}`,
          label: s.name,
          meta: s.map,
          run: () => navigate('play', s.mode),
        })
      );
    }

    staticCommands.matchedPages.forEach((p) =>
      list.push({
        key: `pg-${p.route}`,
        label: p.label,
        meta: 'Page',
        run: () => navigate(p.route),
      })
    );
    staticCommands.matchedThemes.forEach((th) =>
      list.push({
        key: `th-${th.id}`,
        label: lang === 'mn' ? th.nameMn : th.name,
        meta: 'Theme',
        run: () => setThemeId(th.id),
      })
    );
    return list;
  }, [lang, navigate, results, setThemeId, staticCommands]);

  useEffect(() => {
    setSelectedIndex(0);
  }, [query, commandOpen]);

  return (
    <AnimatePresence>
      {commandOpen && (
        <motion.div
          initial={reduceMotion ? false : { opacity: 0 }}
          animate={{ opacity: 1 }}
          exit={reduceMotion ? undefined : { opacity: 0 }}
          transition={{ duration: 0.18 }}
          className="fixed inset-0 z-50 flex items-start justify-center bg-black/75 pt-20 p-4"
          onClick={() => setCommandOpen(false)}
        >
          <motion.div
            initial={reduceMotion ? false : { opacity: 0, y: -12, scale: 0.97 }}
            animate={{ opacity: 1, y: 0, scale: 1 }}
            exit={reduceMotion ? undefined : { opacity: 0, y: -10, scale: 0.97 }}
            transition={SPRING_SNAPPY}
            className="w-full max-w-2xl rounded-2xl border border-white/15 nx-glass-overlay shadow-2xl overflow-hidden"
            onClick={(e) => e.stopPropagation()}
          >
            <div className="flex items-center gap-3 border-b border-white/10 px-4 py-3">
              <Search className="h-4 w-4 text-[var(--nx-accent)]" />
              <input
                autoFocus
                value={query}
                onChange={(e) => setQuery(e.target.value)}
                onKeyDown={(e) => {
                  if (e.key === 'ArrowDown') {
                    e.preventDefault();
                    setSelectedIndex((i) => Math.min(Math.max(0, flatActions.length - 1), i + 1));
                  } else if (e.key === 'ArrowUp') {
                    e.preventDefault();
                    setSelectedIndex((i) => Math.max(0, i - 1));
                  } else if (e.key === 'Enter' && flatActions[selectedIndex]) {
                    e.preventDefault();
                    recordAndClose(flatActions[selectedIndex].run);
                  } else if (e.key === 'Escape') {
                    setCommandOpen(false);
                  }
                }}
                placeholder={
                  lang === 'mn'
                    ? 'Скин, тоглогч, найз, клан, тэмцээн, суваг, сервер хайх...'
                    : 'Search cosmetics, players, friends, clans, tournaments, channels, servers...'
                }
                className="flex-1 bg-transparent text-sm text-white placeholder:text-[var(--nx-muted)] focus:outline-none"
              />
              <button
                type="button"
                onClick={() => setCommandOpen(false)}
                className="rounded p-1 text-[var(--nx-muted)] hover:text-white transition-colors"
              >
                <X className="h-4 w-4" />
              </button>
            </div>

            <div className="max-h-[440px] overflow-y-auto p-3 space-y-4">
              {!query.trim() && recentQueries.length > 0 && (
                <div>
                  <div className="px-2 pb-1 text-[11px] font-medium text-[var(--nx-muted)]">
                    {lang === 'mn' ? 'Саяхны хайлтууд' : 'Recent Searches'}
                  </div>
                  <div className="flex flex-wrap gap-1.5 px-2">
                    {recentQueries.map((rq) => (
                      <button
                        key={rq}
                        type="button"
                        onClick={() => setQuery(rq)}
                        className="rounded-md border border-white/10 bg-white/5 px-2.5 py-1 text-xs text-white/80 hover:bg-white/10"
                      >
                        {rq}
                      </button>
                    ))}
                  </div>
                </div>
              )}

              {/* Search Results Grid */}
              {results && (
                <>
                  {results.players.length > 0 && (
                    <div>
                      <div className="px-2 py-1 text-xs font-medium text-[var(--nx-muted)] flex items-center gap-1.5">
                        <Users className="h-3.5 w-3.5" /> {lang === 'mn' ? 'Тоглогчид' : 'Players'}
                      </div>
                      {results.players.map((pl) => (
                        <button
                          key={pl.id}
                          type="button"
                          onClick={() => recordAndClose(() => navigate('profile', pl.id))}
                          className="flex w-full items-center justify-between gap-3 rounded-lg px-3 py-2 text-left text-sm text-white/90 hover:bg-white/10"
                        >
                          <span className="truncate font-medium">{pl.display_name}</span>
                          <span className="font-mono text-xs text-[var(--nx-accent)] tabular-nums">{pl.elo} ELO</span>
                        </button>
                      ))}
                    </div>
                  )}

                  {results.friends.length > 0 && (
                    <div>
                      <div className="px-2 py-1 text-xs font-medium text-[var(--nx-muted)] flex items-center gap-1.5">
                        <UserCheck className="h-3.5 w-3.5 text-[#59D98E]" /> {lang === 'mn' ? 'Найзууд' : 'Friends'}
                      </div>
                      {results.friends.map((fr) => (
                        <button
                          key={fr.id}
                          type="button"
                          onClick={() => recordAndClose(() => navigate('profile', fr.id))}
                          className="flex w-full items-center justify-between gap-3 rounded-lg px-3 py-2 text-left text-sm text-white/90 hover:bg-white/10"
                        >
                          <span className="truncate font-medium">{fr.display_name}</span>
                          <span className="font-mono text-xs text-[#59D98E] tabular-nums">{fr.elo} ELO</span>
                        </button>
                      ))}
                    </div>
                  )}

                  {results.cosmetics.length > 0 && (
                    <div>
                      <div className="px-2 py-1 text-xs font-medium text-[var(--nx-muted)] flex items-center gap-1.5">
                        <Sparkles className="h-3.5 w-3.5 text-[#F2CB7B]" /> {lang === 'mn' ? 'CS2 Скинүүд' : 'CS2 Cosmetics'}
                      </div>
                      {results.cosmetics.map((c) => (
                        <button
                          key={c.id}
                          type="button"
                          onClick={() => recordAndClose(() => navigate('skinchanger', c.id))}
                          className="flex w-full items-center justify-between gap-3 rounded-lg px-3 py-2 text-left text-sm text-white/90 hover:bg-white/10"
                        >
                          <div className="flex items-center gap-3 min-w-0">
                            {c.imageUrl && (
                              <img
                                src={c.imageUrl}
                                alt={c.name}
                                referrerPolicy="no-referrer"
                                className="h-7 w-10 rounded object-contain bg-black/50 p-0.5 shrink-0"
                              />
                            )}
                            <div className="min-w-0">
                              <div className="truncate font-medium text-white">{c.name}</div>
                              <div className="truncate text-[11px] text-[var(--nx-muted)]">
                                {c.category} · <span style={{ color: c.rarityColor }}>{c.rarity}</span>
                              </div>
                            </div>
                          </div>
                          <span className="font-mono text-xs text-[#F2CB7B] tabular-nums shrink-0">{c.pointsPrice} NEX</span>
                        </button>
                      ))}
                    </div>
                  )}

                  {results.clans.length > 0 && (
                    <div>
                      <div className="px-2 py-1 text-xs font-medium text-[var(--nx-muted)] flex items-center gap-1.5">
                        <Swords className="h-3.5 w-3.5" /> {lang === 'mn' ? 'Кланууд' : 'Clans'}
                      </div>
                      {results.clans.map((c) => (
                        <button
                          key={c.id}
                          type="button"
                          onClick={() => recordAndClose(() => navigate('clans', 'hq'))}
                          className="flex w-full items-center justify-between rounded-lg px-3 py-2 text-left text-sm text-white/90 hover:bg-white/10"
                        >
                          <span className="truncate">
                            <span className="font-mono text-xs mr-1.5" style={{ color: c.accent_color }}>
                              [{c.tag}]
                            </span>
                            {c.name}
                          </span>
                          <span className="font-mono text-xs text-[#F2CB7B] tabular-nums">{c.elo} ELO</span>
                        </button>
                      ))}
                    </div>
                  )}

                  {results.tournaments.length > 0 && (
                    <div>
                      <div className="px-2 py-1 text-xs font-medium text-[var(--nx-muted)] flex items-center gap-1.5">
                        <Trophy className="h-3.5 w-3.5 text-[#F2CB7B]" /> {lang === 'mn' ? 'Тэмцээн' : 'Tournaments'}
                      </div>
                      {results.tournaments.map((t) => (
                        <button
                          key={t.id}
                          type="button"
                          onClick={() => recordAndClose(() => navigate('tournaments', t.id))}
                          className="flex w-full items-center justify-between rounded-lg px-3 py-2 text-left text-sm text-white/90 hover:bg-white/10"
                        >
                          <span className="truncate">{lang === 'mn' ? t.title_mn : t.title}</span>
                          <span className="font-mono text-xs text-[var(--nx-accent)]">{t.status}</span>
                        </button>
                      ))}
                    </div>
                  )}

                  {results.matches.length > 0 && (
                    <div>
                      <div className="px-2 py-1 text-xs font-medium text-[var(--nx-muted)] flex items-center gap-1.5">
                        <Crosshair className="h-3.5 w-3.5" /> {lang === 'mn' ? 'Тоглолтууд' : 'Matches'}
                      </div>
                      {results.matches.map((m) => (
                        <button
                          key={m.id}
                          type="button"
                          onClick={() => recordAndClose(() => navigate('matches'))}
                          className="flex w-full items-center justify-between rounded-lg px-3 py-2 text-left text-sm text-white/90 hover:bg-white/10"
                        >
                          <span className="font-mono">{m.map} · {m.score_ct}:{m.score_t}</span>
                          <span className="text-xs text-[var(--nx-muted)]">{m.mode}</span>
                        </button>
                      ))}
                    </div>
                  )}

                  {results.channels.length > 0 && (
                    <div>
                      <div className="px-2 py-1 text-xs font-medium text-[var(--nx-muted)] flex items-center gap-1.5">
                        <Hash className="h-3.5 w-3.5" /> {lang === 'mn' ? 'Чат сувгууд' : 'Channels'}
                      </div>
                      {results.channels.map((ch) => (
                        <button
                          key={ch.id}
                          type="button"
                          onClick={() => recordAndClose(() => navigate('community', ch.id))}
                          className="flex w-full items-center justify-between rounded-lg px-3 py-2 text-left text-sm text-white/90 hover:bg-white/10"
                        >
                          <span className="font-mono text-[var(--nx-accent)]">#{ch.slug}</span>
                          <span className="text-xs text-[var(--nx-muted)]">{lang === 'mn' ? ch.name_mn : ch.name}</span>
                        </button>
                      ))}
                    </div>
                  )}

                  {results.servers.length > 0 && (
                    <div>
                      <div className="px-2 py-1 text-xs font-medium text-[var(--nx-muted)] flex items-center gap-1.5">
                        <Server className="h-3.5 w-3.5" /> {lang === 'mn' ? 'Серверүүд' : 'Servers'}
                      </div>
                      {results.servers.map((s) => (
                        <button
                          key={s.id}
                          type="button"
                          onClick={() => recordAndClose(() => navigate('play', s.mode))}
                          className="flex w-full items-center justify-between rounded-lg px-3 py-2 text-left text-sm text-white/90 hover:bg-white/10"
                        >
                          <span className="truncate">{s.name}</span>
                          <span className="font-mono text-xs text-[var(--nx-muted)]">{s.map}</span>
                        </button>
                      ))}
                    </div>
                  )}
                </>
              )}

              {staticCommands.matchedPages.length > 0 && (
                <div>
                  <div className="px-2 py-1 text-xs font-medium text-[var(--nx-muted)]">
                    {lang === 'mn' ? 'Навигаци' : 'Navigation'}
                  </div>
                  {staticCommands.matchedPages.map((p, idx) => {
                    const Icon = p.icon;
                    return (
                      <motion.button
                        key={p.route}
                        type="button"
                        initial={reduceMotion ? false : { opacity: 0, x: -6 }}
                        animate={{ opacity: 1, x: 0 }}
                        transition={{ duration: 0.16, delay: idx * 0.015, ease: EASE_EXPO }}
                        onClick={() => recordAndClose(() => navigate(p.route))}
                        className="flex w-full items-center gap-3 rounded-lg px-3 py-2 text-left text-sm text-white/90 hover:bg-white/10 transition-colors"
                      >
                        <Icon className="h-4 w-4 text-[var(--nx-accent)]" />
                        <span>{p.label}</span>
                      </motion.button>
                    );
                  })}
                </div>
              )}

              {staticCommands.matchedThemes.length > 0 && (
                <div>
                  <div className="px-2 py-1 text-xs font-medium text-[var(--nx-muted)]">
                    {lang === 'mn' ? 'Шууд сэдэв солих' : 'Switch Theme'}
                  </div>
                  <div className="grid grid-cols-2 gap-1 px-1">
                    {staticCommands.matchedThemes.map((th) => (
                      <button
                        key={th.id}
                        type="button"
                        onClick={() => recordAndClose(() => setThemeId(th.id))}
                        className="flex items-center gap-2 rounded-lg px-2.5 py-1.5 text-left text-xs text-white/90 hover:bg-white/10 transition-colors"
                      >
                        <span className="h-3 w-3 rounded-full shrink-0" style={{ backgroundColor: th.accentHex }} />
                        <span>{lang === 'mn' ? th.nameMn : th.name}</span>
                      </button>
                    ))}
                  </div>
                </div>
              )}
            </div>
          </motion.div>
        </motion.div>
      )}
    </AnimatePresence>
  );
}
