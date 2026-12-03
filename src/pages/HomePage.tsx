import { useEffect, useMemo, useState } from 'react';
import type { TouchEvent } from 'react';
import { AnimatePresence, motion, useReducedMotion } from 'motion/react';
import {
  Activity,
  Award,
  Check,
  ChevronLeft,
  ChevronRight,
  Copy,
  Crown,
  ExternalLink,
  Gamepad2,
  ImageOff,
  RefreshCw,
  Server,
  ShieldCheck,
  Swords,
  Trophy,
  Users,
  Volume2,
} from 'lucide-react';
import { useNexora, type ActiveRoute } from '../context/NexoraContext';
import { formatUlaanbaatarDate } from '../i18n/translations';
import { CinematicModeCard, GAME_MODE_CARDS } from '../components/ui/CinematicModeCard';
import { RankBadge, RoleBadges } from '../components/ranks/RankBadge';
import { useInteractiveSurface } from '../hooks/useCursorEngine';
import {
  AnimatedCounter,
  AnimatedProgressBar,
  AnimatedTabs,
  EASE_EXPO,
  InteractiveCard,
  MagneticButton,
  MagneticLink,
  ScrollReveal,
  SkeletonBlock,
  SPRING_SNAPPY,
} from '../components/ui/MotionPrimitives';
import type {
  ArticleRecord,
  ClanRecord,
  CosmeticItem,
  EventRecord,
  LeaderboardEntry,
  MatchRecord,
  ServerRecord,
} from '../types/nexora';

export function HomePage() {
  const { lang, t, overview, servers, navigate, apiFetch, refreshData, showToast } = useNexora();
  const reduceMotion = useReducedMotion();
  const {
    ref: heroRef,
    onMouseMove: handleHeroMove,
    onMouseLeave: handleHeroLeave,
  } = useInteractiveSurface<HTMLElement>({
    enableTilt: false,
    enableParallax: true,
  });

  const [slideIdx, setSlideIdx] = useState(0);
  const [carouselPaused, setCarouselPaused] = useState(false);
  const [touchStartX, setTouchStartX] = useState<number | null>(null);
  const [leaderTab, setLeaderTab] = useState<'players' | 'clans'>('players');
  const [serverModeFilter, setServerModeFilter] = useState<string>('All');
  const [copiedServerId, setCopiedServerId] = useState<string | null>(null);
  const [refreshingServers, setRefreshingServers] = useState(false);

  const [topPlayers, setTopPlayers] = useState<LeaderboardEntry[]>([]);
  const [topClans, setTopClans] = useState<ClanRecord[]>([]);
  const [recentMatches, setRecentMatches] = useState<MatchRecord[]>([]);
  const [articles, setArticles] = useState<ArticleRecord[]>([]);
  const [events, setEvents] = useState<EventRecord[]>([]);
  const [featuredCosmetics, setFeaturedCosmetics] = useState<CosmeticItem[]>([]);
  const [cosmeticsLoaded, setCosmeticsLoaded] = useState(false);
  const [failedCosmeticIds, setFailedCosmeticIds] = useState<Record<string, boolean>>({});

  const slides = useMemo(
    () => [
      {
        id: 'season1',
        kicker: lang === 'mn' ? '1-р улирал · Талын Тэргүүн' : 'Season 1 · Steppe Vanguard',
        title: lang === 'mn' ? 'Монголын CS2 Өрсөлдөөнт Лиг Эхэллээ' : 'Mongolian CS2 Competitive League Is Live',
        desc:
          lang === 'mn'
            ? 'Улаанбаатарын 128-тик серверүүд дээр ELO чансаагаа ахиулж, кланы газар нутгийг эзэмшээрэй.'
            : 'Climb the 128-tick Ulaanbaatar ranked ladder and compete for seasonal clan territories.',
        ctaLabel: lang === 'mn' ? 'Серверүүд харах' : 'Browse Servers',
        route: 'play' as ActiveRoute,
        image: '/assets/cs2/map_dust2_s2.webp',
        foregroundCutout: '/assets/cs2/hero_ctt_cutout.webp',
        foregroundAlt: 'Counter-Strike 2 CT and T operatives',
      },
      {
        id: 'studio3d',
        kicker: lang === 'mn' ? '3D Скин Студи' : '3D Cosmetic Studio',
        title: lang === 'mn' ? 'Хувийн Зэвсэг ба Хутганы Загвараа Бүтээ' : 'Inspect & Customize Loadouts in Real-Time 3D',
        desc:
          lang === 'mn'
            ? 'Float элэгдэл, Pattern seed, StatTrak™ тоолуур болон Name Tag-аа 360° өнцгөөс шалгаарай.'
            : 'Dial exact wear float values, pattern seeds, StatTrak™ counters, and charms in our WebGL studio.',
        ctaLabel: lang === 'mn' ? '3D Студи нээх' : 'Open 3D Studio',
        route: 'skinchanger' as ActiveRoute,
        image: '/assets/cs2/map_nuke_s2.webp',
        foregroundCutout: '/assets/cs2/agent_romanov.webp',
        foregroundAlt: "'The Doctor' Romanov | Sabre",
      },
      {
        id: 'clans',
        kicker: lang === 'mn' ? 'Кланы Дайн' : 'Clan Territory Wars',
        title: lang === 'mn' ? 'Улаанбаатар ба Талын Бүсийн Төлөө Тулалд' : 'Battle for Control Across Regional Sectors',
        desc:
          lang === 'mn'
            ? 'Өөрийн кланаа бүртгүүлж, хуваарьт 5v5 тоглолтоор бүс нутгийн эзэмшлийг авна уу.'
            : 'Form your squad, schedule territory matches, and earn daily NEX clan points.',
        ctaLabel: lang === 'mn' ? 'Кланы газрын зураг' : 'View Territory Map',
        route: 'clans' as ActiveRoute,
        image: '/assets/cs2/map_overpass_s2.webp',
        foregroundCutout: '/assets/cs2/agent_rouchard.webp',
        foregroundAlt: "Chef d'Escadron Rouchard CS2 Agent",
      },
      {
        id: 'themes',
        kicker: lang === 'mn' ? '20 Амьд WebGL Сэдэв' : '20 Live WebGL Themes',
        title: lang === 'mn' ? 'Өөрийн Дэлгэцээ Хар Торгон Урсгалаар Чим' : 'Cursor-Reactive Dark Liquid Silk Engine',
        desc:
          lang === 'mn'
            ? 'Obsidian-аас Solar хүртэл 20 өвөрмөц хөдөлгөөнт сэдвээс сонгон тохируулаарай.'
            : 'Switch effortlessly between 20 custom GLSL shader identities tailored for CS2.',
        ctaLabel: lang === 'mn' ? 'Загварын студи' : 'Open Theme Studio',
        route: 'settings-themes' as ActiveRoute,
        image: '/assets/cs2/map_anubis_canal.webp',
        foregroundCutout: null,
        foregroundAlt: '',
      },
    ],
    [lang]
  );

  useEffect(() => {
    if (carouselPaused) return;
    const id = setInterval(() => {
      setSlideIdx((prev) => (prev + 1) % slides.length);
    }, 6200);
    return () => clearInterval(id);
  }, [carouselPaused, slides.length]);

  useEffect(() => {
    Promise.all([
      apiFetch<{ entries: LeaderboardEntry[] }>('/api/leaderboards?period=overall'),
      apiFetch<{ clans: ClanRecord[] }>('/api/clans'),
      apiFetch<{ matches: MatchRecord[] }>('/api/matches'),
      apiFetch<{ articles: ArticleRecord[]; events: EventRecord[] }>('/api/social/feed'),
      apiFetch<{ cosmetics: CosmeticItem[] }>('/api/cosmetics/featured'),
    ])
      .then(([lb, cl, mt, fd, cs]) => {
        setTopPlayers(Array.isArray(lb?.entries) ? lb.entries.slice(0, 5) : []);
        setTopClans(Array.isArray(cl?.clans) ? cl.clans.slice(0, 5) : []);
        setRecentMatches(Array.isArray(mt?.matches) ? mt.matches.slice(0, 4) : []);
        setArticles(Array.isArray(fd?.articles) ? fd.articles.slice(0, 3) : []);
        setEvents(Array.isArray(fd?.events) ? fd.events.slice(0, 3) : []);
        setFeaturedCosmetics(Array.isArray(cs?.cosmetics) ? cs.cosmetics.slice(0, 5) : []);
      })
      .catch(() => {})
      .finally(() => setCosmeticsLoaded(true));
  }, [apiFetch]);

  const currentSlide = slides[slideIdx] || slides[0];

  // Exactly 6 curated high-signal statistics cards in a single desktop row
  const kpiCards = [
    {
      label: t('kpiTotalPlayers'),
      value: overview?.totalPlayers,
      icon: Users,
      valueClass: 'text-[#F5F7FA]',
      iconClass: 'text-[#CBD5E1]',
    },
    {
      label: t('kpiOnlineNow'),
      value: overview?.currentlyOnline,
      icon: Gamepad2,
      valueClass: 'text-[#59D98E]',
      iconClass: 'text-[#59D98E]',
    },
    {
      label: t('kpiActiveServers'),
      value: overview ? overview.activeServers : null,
      suffix: overview ? `/${overview.totalServers}` : '',
      icon: Server,
      valueClass: 'text-[#F5F7FA]',
      iconClass: 'text-[var(--nx-accent)]',
    },
    {
      label: t('kpiActiveMatches'),
      value: overview?.activeMatches,
      icon: Swords,
      valueClass: 'text-[var(--nx-accent)]',
      iconClass: 'text-[var(--nx-accent)]',
    },
    {
      label: t('kpiVipMembers'),
      value: overview?.vipMembers,
      icon: Crown,
      valueClass: 'text-[#F2CB7B]',
      iconClass: 'text-[#F2CB7B]',
    },
    {
      label: t('kpiClans'),
      value: overview?.registeredClans,
      icon: ShieldCheck,
      valueClass: 'text-[#F5F7FA]',
      iconClass: 'text-[#CBD5E1]',
    },
  ];

  const visibleServers = useMemo(() => {
    const safeServers = Array.isArray(servers) ? servers : [];
    const filtered =
      serverModeFilter === 'All'
        ? safeServers
        : safeServers.filter((s) => s.mode.toLowerCase().includes(serverModeFilter.toLowerCase()));
    return filtered.slice(0, 6);
  }, [serverModeFilter, servers]);

  const handleCopyServerIp = async (srv: ServerRecord) => {
    const cmd = `connect ${srv.host}:${srv.port}`;
    try {
      await navigator.clipboard.writeText(cmd);
      setCopiedServerId(srv.id);
      showToast(`${t('copied')}: ${cmd}`);
      window.setTimeout(() => setCopiedServerId((prev) => (prev === srv.id ? null : prev)), 1800);
    } catch {
      showToast(cmd);
    }
  };

  const handleRefreshServers = async () => {
    setRefreshingServers(true);
    try {
      await refreshData();
    } finally {
      setRefreshingServers(false);
    }
  };

  const handleTouchStart = (e: TouchEvent) => setTouchStartX(e.touches[0].clientX);
  const handleTouchEnd = (e: TouchEvent) => {
    if (touchStartX === null) return;
    const dx = e.changedTouches[0].clientX - touchStartX;
    if (Math.abs(dx) > 45) {
      setSlideIdx((prev) => (dx < 0 ? (prev + 1) % slides.length : (prev - 1 + slides.length) % slides.length));
    }
    setTouchStartX(null);
  };

  return (
    <div className="space-y-6">
      {/* 2. Six Statistics Cards in a Single Desktop Row (14–16px radius, 24–28px numbers, crisp SVG icons) */}
      <section data-testid="home-telemetry-section" aria-label="Live Community Telemetry">
        <div className="flex items-center justify-between mb-2.5">
          <span className="inline-flex items-center gap-2 text-xs font-medium text-[#CBD5E1]">
            <Activity className="h-3.5 w-3.5 text-[#59D98E]" />
            <span>
              {t('liveTelemetry')} · {overview ? formatUlaanbaatarDate(overview.lastTelemetryAt, lang) : t('unavailable')}
            </span>
          </span>
          <button
            type="button"
            onClick={() => navigate('play')}
            className="text-xs font-semibold text-[var(--nx-accent)] hover:underline whitespace-nowrap"
          >
            {t('subAllServers')} →
          </button>
        </div>

        <div className="grid grid-cols-2 sm:grid-cols-3 lg:grid-cols-6 gap-3">
          {kpiCards.map((kpi, idx) => {
            const Icon = kpi.icon;
            return (
              <InteractiveCard
                key={kpi.label}
                maxTilt={3}
                delay={idx * 0.025}
                style={{ borderRadius: '15px' }}
                className="rounded-[15px] px-3.5 py-3 flex items-center justify-between gap-2"
              >
                <div className="relative z-10 min-w-0 flex-1">
                  <div className="text-[11px] font-medium text-[#CBD5E1] leading-snug truncate" title={kpi.label}>
                    {kpi.label}
                  </div>
                  <motion.div
                    key={`${kpi.label}-${kpi.value ?? 'na'}`}
                    initial={reduceMotion ? false : { opacity: 0.72, y: 3 }}
                    animate={{ opacity: 1, y: 0 }}
                    transition={{ duration: 0.28, ease: EASE_EXPO }}
                    className={`mt-1.5 font-mono text-[25px] sm:text-[26px] font-bold leading-none tracking-tight tabular-nums ${kpi.valueClass}`}
                  >
                    <AnimatedCounter value={kpi.value} suffix={kpi.suffix || ''} />
                  </motion.div>
                </div>
                <div className="relative z-10 flex h-9 w-9 shrink-0 items-center justify-center rounded-[10px] border border-white/10 bg-white/[0.04]">
                  <Icon className={`h-6 w-6 ${kpi.iconClass}`} />
                </div>
              </InteractiveCard>
            );
          })}
        </div>
      </section>

      {/* 3. Five Large Authentic CS2 Game Mode Cards (Immediately Visible Above the Fold) */}
      <section data-testid="home-gamemodes-section" aria-label="CS2 Game Modes">
        <div className="flex flex-col sm:flex-row sm:items-end justify-between gap-2 mb-3.5">
          <div>
            <h1 className="font-display text-xl sm:text-2xl font-bold text-[#F5F7FA] tracking-tight">
              {t('gameModesTitle')}
            </h1>
            <p className="text-xs sm:text-sm text-[var(--nx-muted)]">{t('gameModesSubtitle')}</p>
          </div>
          <MagneticButton
            variant="secondary"
            strength={3.5}
            onClick={() => navigate('play')}
            className="rounded-[12px] px-3.5 py-1.5 text-xs self-start sm:self-auto whitespace-nowrap"
          >
            <span>{t('subAllServers')}</span>
            <ChevronRight className="h-3.5 w-3.5" />
          </MagneticButton>
        </div>

        <div className="grid grid-cols-2 sm:grid-cols-3 lg:grid-cols-5 gap-3.5">
          {GAME_MODE_CARDS.map((card, idx) => {
            const matching = servers.filter((s) => card.matchModes.includes(s.mode));
            const onlinePlayers = matching.reduce(
              (sum, s) => sum + (s.status === 'online' ? s.playersOnline : 0),
              0
            );
            return (
              <CinematicModeCard
                key={card.id}
                card={card}
                index={idx}
                onlinePlayers={onlinePlayers}
                serverCount={matching.length}
                lang={lang}
                onSelect={() => navigate(card.route, card.modeFilter)}
              />
            );
          })}
        </div>
      </section>

      {/* 4. Community Leaderboard & Promotional Carousel (Moved Below Game Mode Cards) */}
      <ScrollReveal className="grid grid-cols-1 lg:grid-cols-12 gap-5 items-stretch">
        {/* Community Leaderboard */}
        <InteractiveCard
          tilt={false}
          style={{ borderRadius: '18px' }}
          className="lg:col-span-5 rounded-[18px] p-5 flex flex-col justify-between"
        >
          <div className="relative z-10">
            <div className="flex items-center justify-between gap-2 pb-3 border-b border-[var(--nx-border)]">
              <div className="flex items-center gap-2">
                <Trophy className="h-4.5 w-4.5 text-[#F2CB7B]" />
                <h2 className="font-display text-base font-bold text-[#F5F7FA]">
                  {t('navLeaderboards')}
                </h2>
              </div>
              <AnimatedTabs
                layoutGroupId="home-lb-tabs"
                active={leaderTab}
                onChange={setLeaderTab}
                items={[
                  { id: 'players', label: t('topPlayers') },
                  { id: 'clans', label: t('topClans') },
                ]}
              />
            </div>

            <div className="mt-3.5 space-y-2.5">
              {leaderTab === 'players' ? (
                topPlayers.length > 0 ? (
                  topPlayers.map((p) => (
                    <button
                      key={p.userId}
                      type="button"
                      onClick={() => navigate('profile', p.userId)}
                      className="w-full text-left space-y-1.5 rounded-xl p-1.5 -mx-1.5 hover:bg-white/[0.04] transition-colors"
                    >
                      <div className="flex items-center justify-between text-sm gap-2">
                        <div className="flex items-center gap-2 min-w-0">
                          <span className="font-mono text-xs w-5 text-[var(--nx-muted)] tabular-nums shrink-0">
                            #{p.rank}
                          </span>
                          <RankBadge rank={p.rankInfo} lang={lang} size="xs" showName={false} />
                          <span className="font-medium text-[#F5F7FA] truncate">
                            {p.clanTag ? `[${p.clanTag}] ` : ''}
                            {p.displayName}
                          </span>
                          <RoleBadges roles={p.customRoles} lang={lang} max={1} />
                        </div>
                        <div className="flex items-center gap-2.5 font-mono text-xs tabular-nums shrink-0">
                          <span className="text-[var(--nx-muted)]">{p.kdRatio} K/D</span>
                          <span className="font-semibold text-[var(--nx-accent)]">{p.elo}</span>
                        </div>
                      </div>
                      <AnimatedProgressBar
                        percent={Math.min(100, Math.round((p.elo / 5000) * 100))}
                        color={p.rankInfo?.color}
                        heightClass="h-1"
                      />
                    </button>
                  ))
                ) : (
                  <SkeletonBlock className="h-44 w-full" />
                )
              ) : topClans.length > 0 ? (
                topClans.map((c, idx) => (
                  <button
                    key={c.id}
                    type="button"
                    onClick={() => navigate('clans')}
                    className="w-full flex items-center justify-between rounded-xl px-2 py-2 text-sm hover:bg-white/[0.04] transition-colors"
                  >
                    <div className="flex items-center gap-2.5 min-w-0">
                      <span className="font-mono text-xs w-5 text-[var(--nx-muted)] tabular-nums shrink-0">
                        #{idx + 1}
                      </span>
                      <span
                        className="h-2.5 w-2.5 rounded-sm shrink-0"
                        style={{ backgroundColor: c.accentColor }}
                      />
                      <span className="font-mono text-xs text-[#CBD5E1]">[{c.tag}]</span>
                      <span className="font-medium text-[#F5F7FA] truncate">{c.name}</span>
                    </div>
                    <div className="flex items-center gap-3 font-mono text-xs tabular-nums shrink-0">
                      <span className="text-[var(--nx-muted)]">
                        {c.wins}W-{c.losses}L
                      </span>
                      <span className="font-semibold text-[#F2CB7B]">{c.elo} ELO</span>
                    </div>
                  </button>
                ))
              ) : (
                <SkeletonBlock className="h-44 w-full" />
              )}
            </div>
          </div>

          <div className="relative z-10 mt-4 pt-3 border-t border-[var(--nx-border)] flex items-center justify-between text-xs">
            <span className="text-[var(--nx-muted)]">
              {lang === 'mn' ? '20 өрсөлдөөнт цол · Улирлын шатлал' : '20 Competitive Tiers · Seasonal Ladder'}
            </span>
            <button
              type="button"
              onClick={() => navigate(leaderTab === 'players' ? 'leaderboards' : 'clans')}
              className="font-semibold text-[var(--nx-accent)] hover:underline whitespace-nowrap"
            >
              {lang === 'mn' ? 'Бүгдийг харах →' : 'View All →'}
            </button>
          </div>
        </InteractiveCard>

        {/* Compact Promotional Carousel */}
        <section
          ref={heroRef}
          data-testid="home-hero-carousel"
          className="lg:col-span-7 relative overflow-hidden rounded-[18px] border border-white/[0.08] bg-[#111216] shadow-[0_20px_50px_-24px_rgba(0,0,0,0.9)] min-h-[280px] sm:min-h-[300px]"
          onMouseEnter={() => setCarouselPaused(true)}
          onMouseMove={handleHeroMove}
          onMouseLeave={() => {
            setCarouselPaused(false);
            handleHeroLeave();
          }}
          onTouchStart={handleTouchStart}
          onTouchEnd={handleTouchEnd}
        >
          <div className="relative h-full min-h-[280px] sm:min-h-[300px] w-full overflow-hidden">
            <AnimatePresence initial={false}>
              <motion.div
                key={currentSlide.id}
                initial={reduceMotion ? false : { opacity: 0 }}
                animate={{ opacity: 1 }}
                exit={reduceMotion ? undefined : { opacity: 0 }}
                transition={{ duration: 0.25, ease: EASE_EXPO }}
                className="absolute inset-0"
              >
                {/* Parallax True-Color Map Backdrop */}
                <div
                  className="absolute -inset-2 transition-transform duration-200 ease-out"
                  style={{
                    transform:
                      'translate3d(calc(var(--px, 0px) * -0.45), calc(var(--py, 0px) * -0.35), 0) scale(1.02)',
                  }}
                >
                  <img
                    src={currentSlide.image}
                    alt={currentSlide.title}
                    referrerPolicy="no-referrer"
                    loading="eager"
                    className="h-full w-full object-cover"
                  />
                </div>

                {/* Parallax True-Color Foreground CS2 Character Cutout (Uncropped & Bottom-Anchored) */}
                {currentSlide.foregroundCutout && (
                  <div
                    className="pointer-events-none absolute top-4 bottom-0 right-4 sm:right-8 hidden sm:flex items-end justify-end transition-transform duration-200 ease-out"
                    style={{
                      transform: 'translate3d(calc(var(--px, 0px) * 0.55), calc(var(--py, 0px) * 0.45), 0)',
                    }}
                  >
                    <img
                      src={currentSlide.foregroundCutout}
                      alt={currentSlide.foregroundAlt}
                      referrerPolicy="no-referrer"
                      loading="eager"
                      className="h-[88%] max-h-full w-auto object-contain object-bottom drop-shadow-[0_14px_28px_rgba(0,0,0,0.82)]"
                    />
                  </div>
                )}

                {/* Neutral contrast readability scrim */}
                <div className="absolute inset-0 bg-gradient-to-r from-[#08090D]/92 via-[#08090D]/55 to-transparent" />
                <div className="absolute inset-0 bg-gradient-to-t from-[#08090D]/85 via-transparent to-transparent" />
              </motion.div>
            </AnimatePresence>

            <AnimatePresence mode="wait">
              <motion.div
                key={`${currentSlide.id}-copy`}
                initial={reduceMotion ? false : { opacity: 0, y: 12 }}
                animate={{ opacity: 1, y: 0 }}
                exit={reduceMotion ? undefined : { opacity: 0, y: -8 }}
                transition={{ duration: 0.36, ease: EASE_EXPO }}
                className="relative z-10 flex h-full flex-col justify-end p-5 pb-12 sm:p-7 sm:pb-8 max-w-lg"
              >
                <span className="text-[11px] font-semibold uppercase tracking-wider text-[var(--nx-accent)]">
                  {currentSlide.kicker}
                </span>
                <h2 className="mt-1.5 font-display text-lg sm:text-2xl font-bold text-white leading-tight drop-shadow-[0_2px_10px_rgba(0,0,0,0.75)]">
                  {currentSlide.title}
                </h2>
                <p className="mt-2 text-xs sm:text-sm text-white/85 max-w-md leading-relaxed line-clamp-2">
                  {currentSlide.desc}
                </p>
                <div className="mt-4 flex items-center gap-3">
                  <MagneticButton
                    variant="primary"
                    strength={5}
                    onClick={() => navigate(currentSlide.route)}
                    className="rounded-full px-5 py-2 text-xs sm:text-sm whitespace-nowrap"
                  >
                    <span>{currentSlide.ctaLabel}</span>
                    <ChevronRight className="h-4 w-4" />
                  </MagneticButton>
                </div>
              </motion.div>
            </AnimatePresence>

            {/* Manual Controls & Animated Slide Dots */}
            <div className="absolute bottom-4 right-5 z-20 flex items-center gap-2">
              <motion.button
                type="button"
                whileHover={{ scale: 1.08 }}
                whileTap={{ scale: 0.92 }}
                onClick={() => setSlideIdx((prev) => (prev - 1 + slides.length) % slides.length)}
                className="rounded-full border border-white/15 bg-black/55 p-1.5 text-white/85 hover:text-white transition-colors"
                aria-label="Previous slide"
              >
                <ChevronLeft className="h-4 w-4" />
              </motion.button>
              <div className="flex items-center gap-1.5 px-1">
                {slides.map((s, idx) => (
                  <button
                    key={s.id}
                    type="button"
                    onClick={() => setSlideIdx(idx)}
                    aria-label={`Slide ${idx + 1}`}
                    className="relative h-1.5 rounded-full overflow-hidden bg-white/25 transition-all"
                    style={{ width: idx === slideIdx ? 26 : 9 }}
                  >
                    {idx === slideIdx && (
                      <motion.span
                        layoutId="nx-hero-dot"
                        transition={SPRING_SNAPPY}
                        className="absolute inset-0 rounded-full bg-[var(--nx-accent)]"
                      />
                    )}
                  </button>
                ))}
              </div>
              <motion.button
                type="button"
                whileHover={{ scale: 1.08 }}
                whileTap={{ scale: 0.92 }}
                onClick={() => setSlideIdx((prev) => (prev + 1) % slides.length)}
                className="rounded-full border border-white/15 bg-black/55 p-1.5 text-white/85 hover:text-white transition-colors"
                aria-label="Next slide"
              >
                <ChevronRight className="h-4 w-4" />
              </motion.button>
            </div>
          </div>
        </section>
      </ScrollReveal>

      {/* 5. Live Server Browser */}
      <ScrollReveal>
        <section data-testid="home-live-servers" className="space-y-4">
          <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-3">
            <div>
              <h2 className="font-display text-lg sm:text-xl font-bold text-[#F5F7FA]">
                {t('popularServers')}
              </h2>
              <p className="text-xs text-[var(--nx-muted)]">
                {lang === 'mn'
                  ? 'A2S бодит цагийн хяналт · Улаанбаатарын CS2 серверүүд'
                  : 'Verified A2S live telemetry · Ulaanbaatar CS2 servers'}
              </p>
            </div>

            <div className="flex flex-wrap items-center gap-2">
              <div className="flex items-center gap-1 rounded-xl border border-[var(--nx-border)] nx-glass p-1">
                {['All', 'Competitive', 'Retake', 'Deathmatch', 'Surf'].map((m) => (
                  <button
                    key={m}
                    type="button"
                    onClick={() => setServerModeFilter(m)}
                    className={`rounded-lg px-2.5 py-1 text-xs font-medium transition-colors whitespace-nowrap ${
                      serverModeFilter === m
                        ? 'bg-[var(--nx-accent)] text-white'
                        : 'text-[#CBD5E1] hover:text-white'
                    }`}
                  >
                    {m === 'All' ? (lang === 'mn' ? 'Бүгд' : 'All') : m}
                  </button>
                ))}
              </div>

              <MagneticButton
                variant="secondary"
                strength={3}
                onClick={handleRefreshServers}
                className="rounded-xl px-3 py-1.5 text-xs whitespace-nowrap"
              >
                <RefreshCw className={`h-3.5 w-3.5 ${refreshingServers ? 'animate-spin' : ''}`} />
                <span>{t('refreshServers')}</span>
              </MagneticButton>
            </div>
          </div>

          <div className="grid grid-cols-1 md:grid-cols-2 lg:grid-cols-3 gap-4">
            {visibleServers.map((srv, idx) => {
              const capacityPct = Math.min(100, (srv.playersOnline / Math.max(1, srv.maxPlayers)) * 100);
              return (
                <InteractiveCard
                  key={srv.id}
                  maxTilt={3.5}
                  delay={idx * 0.03}
                  style={{ borderRadius: '16px' }}
                  className="rounded-[16px] p-4 flex flex-col justify-between gap-3.5"
                >
                  <div className="relative z-10 space-y-2">
                    <div className="flex items-start justify-between gap-2">
                      <div className="min-w-0">
                        <div className="text-[11px] font-semibold text-[var(--nx-accent)]">
                          {srv.mode} · {srv.region} · {srv.tickrate}T
                        </div>
                        <h3 className="mt-0.5 font-display text-sm font-bold text-[#F5F7FA] truncate">
                          {srv.name}
                        </h3>
                      </div>
                      <span
                        className={`shrink-0 text-[11px] font-semibold ${
                          srv.status === 'online'
                            ? 'text-[#59D98E]'
                            : srv.status === 'offline'
                            ? 'text-[#F05252]'
                            : 'text-[#F2CB7B]'
                        }`}
                      >
                        {srv.status === 'online'
                          ? `${srv.latencyMs ?? '—'}ms`
                          : srv.status === 'offline'
                          ? lang === 'mn'
                            ? 'Унтраалттай'
                            : 'Offline'
                          : lang === 'mn'
                          ? 'Хүлээж байна'
                          : 'Unverified'}
                      </span>
                    </div>

                    <div className="flex items-center justify-between text-xs text-[var(--nx-muted)] font-mono">
                      <span>{srv.map}</span>
                      <span className="tabular-nums text-[#F5F7FA]">
                        {srv.playersOnline}/{srv.maxPlayers}
                      </span>
                    </div>

                    <AnimatedProgressBar
                      percent={capacityPct}
                      color={srv.status === 'online' ? '#59D98E' : '#64748B'}
                    />
                  </div>

                  <div className="relative z-10 flex items-center gap-2 pt-2 border-t border-[var(--nx-border)]">
                    <MagneticLink
                      href={`steam://connect/${srv.host}:${srv.port}`}
                      strength={3.5}
                      className="flex-1 rounded-xl bg-[var(--nx-accent)] px-3 py-1.5 text-xs text-white whitespace-nowrap"
                    >
                      <ExternalLink className="h-3.5 w-3.5" />
                      <span>{t('connect')}</span>
                    </MagneticLink>
                    <MagneticButton
                      variant="secondary"
                      strength={3}
                      onClick={() => handleCopyServerIp(srv)}
                      className="rounded-xl px-2.5 py-1.5 text-xs whitespace-nowrap"
                    >
                      {copiedServerId === srv.id ? (
                        <Check className="h-3.5 w-3.5 text-[#59D98E]" />
                      ) : (
                        <Copy className="h-3.5 w-3.5" />
                      )}
                      <span>{copiedServerId === srv.id ? 'OK' : 'IP'}</span>
                    </MagneticButton>
                  </div>
                </InteractiveCard>
              );
            })}
          </div>
        </section>
      </ScrollReveal>

      {/* 6. Featured Genuine CS2 Cosmetics */}
      <ScrollReveal>
        <section data-testid="home-featured-cosmetics" className="space-y-4">
          <div className="flex items-center justify-between gap-2">
            <div>
              <h2 className="font-display text-lg sm:text-xl font-bold text-[#F5F7FA]">
                {lang === 'mn' ? 'Онцлох CS2 Скинүүд' : 'Featured Genuine CS2 Cosmetics'}
              </h2>
              <p className="text-xs text-[var(--nx-muted)]">
                {lang === 'mn'
                  ? 'Албан ёсны CS2 зэвсэг, хутга, бээлийний цуглуулга — жинхэнэ өнгөөр'
                  : 'Authentic Counter-Strike 2 weapon finishes from Steam CDN — inspect in 3D'}
              </p>
            </div>
            <button
              type="button"
              onClick={() => navigate('skinchanger')}
              className="text-xs font-semibold text-[var(--nx-accent)] hover:underline whitespace-nowrap"
            >
              {lang === 'mn' ? 'Бүх 16,800+ скин →' : 'Open Studio →'}
            </button>
          </div>

          {!cosmeticsLoaded ? (
            <div className="grid grid-cols-2 sm:grid-cols-3 lg:grid-cols-5 gap-3.5">
              {Array.from({ length: 5 }).map((_, i) => (
                <SkeletonBlock key={i} className="h-60 w-full rounded-[16px]" />
              ))}
            </div>
          ) : featuredCosmetics.length > 0 ? (
            <div className="grid grid-cols-2 sm:grid-cols-3 lg:grid-cols-5 gap-3.5">
              {featuredCosmetics.map((item, idx) => {
                const rarityHex = item.rarityColor || '#7C5CFF';
                return (
                  <InteractiveCard
                    key={item.id}
                    maxTilt={4}
                    delay={idx * 0.03}
                    onClick={() => navigate('skinchanger')}
                    style={{ borderRadius: '16px' }}
                    className="rounded-[16px] p-3.5 flex flex-col justify-between gap-3"
                  >
                    <span
                      className="pointer-events-none absolute inset-x-0 top-0 h-[2px] opacity-85"
                      style={{ background: `linear-gradient(90deg, transparent, ${rarityHex}, transparent)` }}
                      aria-hidden="true"
                    />
                    <span
                      className="pointer-events-none absolute inset-0 opacity-0 transition-opacity duration-300 group-hover:opacity-100"
                      style={{
                        background: `radial-gradient(200px circle at var(--spot-x, 50%) var(--spot-y, 45%), ${rarityHex}1E, transparent 70%)`,
                      }}
                      aria-hidden="true"
                    />
                    <div
                      className="relative flex h-32 w-full items-center justify-center overflow-hidden rounded-xl border border-white/10"
                      style={{
                        background: `radial-gradient(circle at 50% 45%, ${rarityHex}26 0%, #0C0E13 78%)`,
                      }}
                    >
                      {item.imageUrl && !failedCosmeticIds[item.id] ? (
                        <img
                          src={item.imageUrl}
                          alt={item.name}
                          referrerPolicy="no-referrer"
                          loading="lazy"
                          onError={() => setFailedCosmeticIds((prev) => ({ ...prev, [item.id]: true }))}
                          className="max-h-24 w-auto object-contain drop-shadow-[0_12px_20px_rgba(0,0,0,0.85)] transition-transform duration-300 group-hover:scale-[1.08]"
                        />
                      ) : (
                        <div className="flex flex-col items-center justify-center gap-1 text-center px-2">
                          <ImageOff className="h-5 w-5 text-white/35" />
                          <span className="text-[10px] text-white/45">
                            {lang === 'mn' ? 'Зураг олдсонгүй' : 'No preview'}
                          </span>
                        </div>
                      )}
                    </div>

                    <div className="relative z-10 space-y-1">
                      <div className="flex items-center justify-between gap-1 text-[11px]">
                        <span className="font-semibold truncate" style={{ color: rarityHex }}>
                          {item.rarity}
                        </span>
                        <span className="font-mono text-[var(--nx-muted)] shrink-0">{item.category}</span>
                      </div>
                      <h3 className="text-xs font-bold text-[#F5F7FA] line-clamp-1" title={item.name}>
                        {item.name}
                      </h3>
                      <div className="flex items-center justify-between pt-1 text-[11px] font-mono">
                        <span className="text-[#F2CB7B] font-semibold">
                          {item.pointsPrice.toLocaleString()} NEX
                        </span>
                        <span className="text-[#CBD5E1]">
                          {typeof item.minFloat === 'number' && typeof item.maxFloat === 'number'
                            ? `${item.minFloat.toFixed(2)}–${item.maxFloat.toFixed(2)}`
                            : item.collection}
                        </span>
                      </div>
                    </div>
                  </InteractiveCard>
                );
              })}
            </div>
          ) : (
            <InteractiveCard tilt={false} style={{ borderRadius: '16px' }} className="rounded-[16px] p-5 text-xs text-[var(--nx-muted)]">
              {lang === 'mn' ? 'Онцлох скин олдсонгүй.' : 'No featured cosmetics currently synced.'}
            </InteractiveCard>
          )}
        </section>
      </ScrollReveal>

      {/* 7. Community Activity */}
      <ScrollReveal>
        <section data-testid="home-community-activity" className="grid grid-cols-1 lg:grid-cols-3 gap-5">
          {/* Recent Matches */}
          <InteractiveCard tilt={false} style={{ borderRadius: '16px' }} className="rounded-[16px] p-5">
            <div className="relative z-10 flex items-center justify-between pb-3 border-b border-[var(--nx-border)]">
              <div className="flex items-center gap-2">
                <Swords className="h-4.5 w-4.5 text-[var(--nx-accent)]" />
                <h3 className="font-display text-base font-semibold text-[#F5F7FA]">
                  {t('recentMatches')}
                </h3>
              </div>
              <button
                type="button"
                onClick={() => navigate('matches')}
                className="text-xs font-semibold text-[var(--nx-accent)] hover:underline"
              >
                {lang === 'mn' ? 'Түүх →' : 'History →'}
              </button>
            </div>
            <div className="relative z-10 mt-3.5 space-y-2.5">
              {recentMatches.map((m) => (
                <div
                  key={m.id}
                  className="flex items-center justify-between rounded-xl border border-white/[0.06] bg-white/[0.02] px-3 py-2 text-xs"
                >
                  <div className="min-w-0">
                    <div className="font-semibold text-[#F5F7FA] truncate">
                      {m.map} · {m.mode}
                    </div>
                    <div className="text-[11px] text-[var(--nx-muted)] truncate">{m.serverName}</div>
                  </div>
                  <span className="font-mono text-sm font-bold text-[#F5F7FA] tabular-nums shrink-0 ml-2">
                    {m.scoreCt} : {m.scoreT}
                  </span>
                </div>
              ))}
            </div>
          </InteractiveCard>

          {/* Latest Community News */}
          <InteractiveCard tilt={false} delay={0.05} style={{ borderRadius: '16px' }} className="rounded-[16px] p-5">
            <div className="relative z-10 flex items-center justify-between pb-3 border-b border-[var(--nx-border)]">
              <div className="flex items-center gap-2">
                <Volume2 className="h-4.5 w-4.5 text-[#59D98E]" />
                <h3 className="font-display text-base font-semibold text-[#F5F7FA]">
                  {t('latestNews')}
                </h3>
              </div>
              <button
                type="button"
                onClick={() => navigate('community', 'feed')}
                className="text-xs font-semibold text-[var(--nx-accent)] hover:underline"
              >
                {lang === 'mn' ? 'Бүгд →' : 'All →'}
              </button>
            </div>
            <div className="relative z-10 mt-3.5 space-y-3">
              {articles.map((a) => (
                <div key={a.id} className="space-y-0.5 border-b border-white/[0.05] pb-2.5 last:border-b-0 last:pb-0">
                  <div className="text-[11px] font-semibold text-[var(--nx-accent)]">{a.category}</div>
                  <div className="text-sm font-medium text-[#F5F7FA] leading-snug">
                    {lang === 'mn' ? a.titleMn : a.title}
                  </div>
                </div>
              ))}
            </div>
          </InteractiveCard>

          {/* Upcoming Tournaments & Events */}
          <InteractiveCard tilt={false} delay={0.1} style={{ borderRadius: '16px' }} className="rounded-[16px] p-5">
            <div className="relative z-10 flex items-center justify-between pb-3 border-b border-[var(--nx-border)]">
              <div className="flex items-center gap-2">
                <Award className="h-4.5 w-4.5 text-[#F2CB7B]" />
                <h3 className="font-display text-base font-semibold text-[#F5F7FA]">
                  {t('upcomingEvents')}
                </h3>
              </div>
              <button
                type="button"
                onClick={() => navigate('tournaments')}
                className="text-xs font-semibold text-[var(--nx-accent)] hover:underline"
              >
                {lang === 'mn' ? 'Тэмцээн →' : 'Brackets →'}
              </button>
            </div>
            <div className="relative z-10 mt-3.5 space-y-2.5">
              {events.map((ev) => (
                <div
                  key={ev.id}
                  className="flex items-center justify-between gap-2 rounded-xl border border-white/[0.06] bg-white/[0.02] px-3 py-2 text-xs"
                >
                  <div className="min-w-0">
                    <div className="font-semibold text-[#F5F7FA] truncate">
                      {lang === 'mn' ? ev.titleMn : ev.title}
                    </div>
                    <div className="text-[11px] text-[#A1AAB8]">
                      {ev.type} · {ev.status}
                    </div>
                  </div>
                  <span className="font-mono font-semibold text-[#F2CB7B] shrink-0">
                    {ev.prizePool}
                  </span>
                </div>
              ))}
            </div>
          </InteractiveCard>
        </section>
      </ScrollReveal>
    </div>
  );
}
