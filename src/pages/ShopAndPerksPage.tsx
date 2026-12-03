import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import type { FormEvent, MouseEvent } from 'react';
import {
  Award,
  CalendarCheck,
  Check,
  ChevronLeft,
  ChevronRight,
  Coins,
  Eye,
  Gift,
  Heart,
  Layers,
  Search,
  ShoppingBag,
  Tag,
  Trophy,
} from 'lucide-react';
import { AnimatePresence, motion, useReducedMotion } from 'motion/react';
import { useNexora } from '../context/NexoraContext';
import { formatUlaanbaatarDate } from '../i18n/translations';
import { CosmeticCard } from '../components/cosmetics/CosmeticCard';
import {
  AnimatedCounter,
  AnimatedProgressBar,
  AnimatedTabs,
  EASE_EXPO,
  InteractiveCard,
  MagneticButton,
  SPRING_SNAPPY,
  SkeletonBlock,
} from '../components/ui/MotionPrimitives';
import type {
  AchievementRecord,
  ChallengeRecord,
  CosmeticCollectionSummary,
  CosmeticItem,
  CosmeticPaginatedResponse,
  RewardTransaction,
} from '../types/nexora';

type ShopTab = 'shop' | 'collections' | 'inventory' | 'perks' | 'ledger';

const SHOP_CATEGORIES = [
  'All',
  'Rifles',
  'Pistols',
  'SMGs',
  'Heavy',
  'Knives',
  'Gloves',
  'Agents',
  'Stickers',
  'Charms',
  'Music Kits',
  'Graffiti',
  'Patches',
  'Collections',
];

const WEAR_OPTIONS = ['All', 'Factory New', 'Minimal Wear', 'Field-Tested', 'Well-Worn', 'Battle-Scarred'];

function resolveTab(mode: 'shop' | 'perks', initialTab?: string | null): ShopTab {
  if (initialTab === 'inventory') return 'inventory';
  if (initialTab === 'collections') return 'collections';
  if (initialTab === 'ledger') return 'ledger';
  if (initialTab === 'shop') return 'shop';
  if (initialTab === 'perks' || initialTab === 'checkin' || initialTab === 'challenges' || initialTab === 'achievements') {
    return 'perks';
  }
  return mode === 'perks' ? 'perks' : 'shop';
}

export function ShopAndPerksPage({
  mode = 'shop',
  initialTab,
}: {
  mode?: 'shop' | 'perks';
  initialTab?: string | null;
}) {
  const { apiFetch, user, setAuthModalOpen, refreshData, navigate, lang, t, showToast } = useNexora();
  const reduceMotion = useReducedMotion();

  const [tab, setTab] = useState<ShopTab>(() => resolveTab(mode, initialTab));
  const [featuredItems, setFeaturedItems] = useState<CosmeticItem[]>([]);
  const [featuredIdx, setFeaturedIdx] = useState(0);
  const bannerRef = useRef<HTMLDivElement>(null);

  // Paginated catalog state
  const [items, setItems] = useState<CosmeticItem[]>([]);
  const [total, setTotal] = useState(0);
  const [page, setPage] = useState(1);
  const [totalPages, setTotalPages] = useState(1);
  const [categoryCounts, setCategoryCounts] = useState<Record<string, number>>({});
  const [rarities, setRarities] = useState<Array<{ name: string; color: string; count: number }>>([]);
  const [collections, setCollections] = useState<CosmeticCollectionSummary[]>([]);
  const [catalogLoading, setCatalogLoading] = useState(true);

  // Filters
  const [category, setCategory] = useState('All');
  const [rarityFilter, setRarityFilter] = useState('All');
  const [collectionFilter, setCollectionFilter] = useState('All');
  const [wearFilter, setWearFilter] = useState('All');
  const [stattrakOnly, setStattrakOnly] = useState(false);
  const [sortBy, setSortBy] = useState<'featured' | 'price_desc' | 'price_asc' | 'name_asc'>('featured');
  const [searchInput, setSearchInput] = useState('');
  const [debouncedQuery, setDebouncedQuery] = useState('');

  // Inventory, Wishlist, Perks, Ledger
  const [wishlistIds, setWishlistIds] = useState<string[]>([]);
  const [entitlements, setEntitlements] = useState<Array<Record<string, unknown>>>([]);
  const [promoCode, setPromoCode] = useState('');
  const [checkedInToday, setCheckedInToday] = useState(false);
  const [challenges, setChallenges] = useState<ChallengeRecord[]>([]);
  const [achievements, setAchievements] = useState<AchievementRecord[]>([]);
  const [ledger, setLedger] = useState<RewardTransaction[]>([]);

  useEffect(() => {
    setTab(resolveTab(mode, initialTab));
  }, [mode, initialTab]);

  useEffect(() => {
    const timer = window.setTimeout(() => {
      setDebouncedQuery(searchInput.trim());
      setPage(1);
    }, 220);
    return () => window.clearTimeout(timer);
  }, [searchInput]);

  const loadFeaturedAndUser = useCallback(async () => {
    try {
      const [featRes, colRes, rewRes] = await Promise.all([
        apiFetch<{ cosmetics: CosmeticItem[] }>('/api/cosmetics/featured'),
        apiFetch<{ collections: CosmeticCollectionSummary[] }>('/api/cosmetics/collections'),
        apiFetch<{
          checkedInToday: boolean;
          challenges: ChallengeRecord[];
          achievements: AchievementRecord[];
          ledger: RewardTransaction[];
        }>('/api/rewards/overview'),
      ]);
      setFeaturedItems(featRes.cosmetics || []);
      if (colRes.collections?.length) setCollections(colRes.collections);
      setCheckedInToday(rewRes.checkedInToday);
      setChallenges(rewRes.challenges);
      setAchievements(rewRes.achievements);
      setLedger(rewRes.ledger);

      if (user) {
        const invRes = await apiFetch<{ entitlements: Array<Record<string, unknown>>; wishlistIds: string[] }>(
          '/api/shop/inventory'
        );
        setEntitlements(invRes.entitlements);
        setWishlistIds(invRes.wishlistIds);
      } else {
        setEntitlements([]);
        setWishlistIds([]);
      }
    } catch {
      // handled gracefully
    }
  }, [apiFetch, user]);

  useEffect(() => {
    loadFeaturedAndUser();
  }, [loadFeaturedAndUser]);

  const loadCatalog = useCallback(async () => {
    setCatalogLoading(true);
    try {
      const params = new URLSearchParams({
        page: String(page),
        limit: '36',
        category,
        rarity: rarityFilter,
        collection: collectionFilter,
        wear: wearFilter,
        sort: sortBy,
      });
      if (stattrakOnly) params.set('stattrak', 'true');
      if (debouncedQuery) params.set('q', debouncedQuery);

      const res = await apiFetch<CosmeticPaginatedResponse>(`/api/cosmetics?${params.toString()}`);
      setItems(res.cosmetics || []);
      setTotal(res.total || 0);
      setTotalPages(res.totalPages || 1);
      setCategoryCounts(res.categoryCounts || {});
      setRarities(res.rarities || []);
      if (res.collections?.length) setCollections(res.collections);
    } catch {
      // ignore
    } finally {
      setCatalogLoading(false);
    }
  }, [apiFetch, page, category, rarityFilter, collectionFilter, wearFilter, stattrakOnly, sortBy, debouncedQuery]);

  useEffect(() => {
    loadCatalog();
  }, [loadCatalog]);

  const activeFeatured = featuredItems[featuredIdx] || featuredItems[0] || items[0] || null;
  const totalCatalogCount = useMemo(
    () => Object.values(categoryCounts).reduce((acc, n) => acc + n, 0),
    [categoryCounts]
  );

  const handleBannerMove = (e: MouseEvent<HTMLDivElement>) => {
    if (reduceMotion) return;
    const el = bannerRef.current;
    if (!el) return;
    const rect = el.getBoundingClientRect();
    if (!rect.width || !rect.height) return;
    const px = (e.clientX - rect.left) / rect.width;
    const py = (e.clientY - rect.top) / rect.height;
    el.style.setProperty('--bx', `${(px * 100).toFixed(1)}%`);
    el.style.setProperty('--by', `${(py * 100).toFixed(1)}%`);
    el.style.setProperty('--bpx', `${((px - 0.5) * 26).toFixed(1)}px`);
    el.style.setProperty('--bpy', `${((py - 0.5) * 18).toFixed(1)}px`);
  };

  const handleBannerLeave = () => {
    const el = bannerRef.current;
    if (!el) return;
    el.style.setProperty('--bpx', '0px');
    el.style.setProperty('--bpy', '0px');
  };

  const handleRedeem = async (item: CosmeticItem) => {
    if (!user) {
      setAuthModalOpen(true);
      return;
    }
    try {
      await apiFetch('/api/shop/redeem', {
        method: 'POST',
        body: JSON.stringify({ cosmeticId: item.id }),
      });
      await Promise.all([refreshData(), loadFeaturedAndUser()]);
      showToast(lang === 'mn' ? `${item.name} амжилттай авлаа` : `Redeemed ${item.name}`);
    } catch (err) {
      showToast((err as Error).message);
    }
  };

  const handleWishlist = async (cosmeticId: string) => {
    if (!user) {
      setAuthModalOpen(true);
      return;
    }
    try {
      const res = await apiFetch<{ wishlisted: boolean }>('/api/shop/wishlist', {
        method: 'POST',
        body: JSON.stringify({ cosmeticId }),
      });
      setWishlistIds((prev) =>
        res.wishlisted ? [...prev, cosmeticId] : prev.filter((id) => id !== cosmeticId)
      );
    } catch (err) {
      showToast((err as Error).message);
    }
  };

  const handlePreviewInStudio = (item: CosmeticItem) => {
    navigate('skinchanger', item.id);
  };

  const handleCheckIn = async () => {
    if (!user) {
      setAuthModalOpen(true);
      return;
    }
    try {
      const res = await apiFetch<{ awarded: number }>('/api/rewards/checkin', { method: 'POST' });
      await Promise.all([refreshData(), loadFeaturedAndUser()]);
      showToast(
        lang === 'mn' ? `Өдрийн шагнал +${res.awarded} NEX авлаа` : `Daily check-in +${res.awarded} NEX`
      );
    } catch (err) {
      showToast((err as Error).message);
    }
  };

  const handlePromoSubmit = async (e: FormEvent) => {
    e.preventDefault();
    if (!user) {
      setAuthModalOpen(true);
      return;
    }
    try {
      const res = await apiFetch<{ pointsAwarded: number }>('/api/shop/code', {
        method: 'POST',
        body: JSON.stringify({ code: promoCode }),
      });
      setPromoCode('');
      await Promise.all([refreshData(), loadFeaturedAndUser()]);
      showToast(`+${res.pointsAwarded} NEX`);
    } catch (err) {
      showToast((err as Error).message);
    }
  };

  const tabItems = useMemo(
    () =>
      [
        { id: 'shop' as const, label: t('subShop') },
        { id: 'collections' as const, label: lang === 'mn' ? 'Цуглуулга' : 'Collections' },
        { id: 'inventory' as const, label: t('subGiftInventory') },
        { id: 'perks' as const, label: t('navFreePerks') },
        { id: 'ledger' as const, label: t('subRedemptionHistory') },
      ] as const,
    [lang, t]
  );

  const featuredAccent = activeFeatured?.rarityColor || activeFeatured?.primaryColor || '#659BFF';

  return (
    <div className="space-y-6">
      <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-4">
        <div>
          <h1 className="font-display text-2xl font-bold text-[var(--nx-text)]">
            {lang === 'mn' ? 'NEX Онооны Дэлгүүр ба CS2 Скин Сан' : 'NEX Points Shop & CS2 Cosmetic Vault'}
          </h1>
          <p className="mt-1 text-xs sm:text-sm text-[var(--nx-muted)]">
            {lang === 'mn'
              ? `ByMykel CSGO-API албан ёсны CS2 эд зүйлс · ${totalCatalogCount.toLocaleString()} баталгаажсан скин`
              : `Authentic Counter-Strike 2 catalog powered by ByMykel CSGO-API · ${totalCatalogCount.toLocaleString()} verified cosmetics`}
          </p>
        </div>

        <div className="flex flex-wrap items-center gap-2.5">
          {user && (
            <div className="flex items-center gap-2 rounded-xl border border-[#F2CB7B]/35 bg-[#F2CB7B]/10 px-3.5 py-2 text-xs font-mono font-bold text-[#F2CB7B] tabular-nums">
              <Coins className="h-3.5 w-3.5" />
              <AnimatedCounter value={user.nexPoints} suffix=" NEX" />
            </div>
          )}

          <AnimatedTabs
            items={tabItems}
            active={tab}
            onChange={setTab}
            layoutGroupId="shop-perks-tabs"
          />
        </div>
      </div>

      {tab === 'shop' && (
        <>
          {/* Featured CS2 Cosmetic Banner */}
          {catalogLoading && !activeFeatured ? (
            <SkeletonBlock className="h-[360px] w-full rounded-2xl" />
          ) : (
            activeFeatured && (
              <div
                ref={bannerRef}
                onMouseMove={handleBannerMove}
                onMouseLeave={handleBannerLeave}
                className="overflow-hidden rounded-[var(--lg-radius,22px)] border border-white/14 nx-glass nx-glass-rim shadow-[0_24px_56px_-28px_rgba(0,0,0,0.9)]"
              >
                <section className="grid grid-cols-1 lg:grid-cols-12">
                  {/* Left + Center Cinematic Showcase */}
                  <div className="lg:col-span-8 relative min-h-[330px] sm:min-h-[370px] flex flex-col justify-between p-6 sm:p-8 overflow-hidden">
                    <AnimatePresence mode="wait">
                      <motion.div
                        key={activeFeatured.id}
                        initial={reduceMotion ? false : { opacity: 0 }}
                        animate={{ opacity: 1 }}
                        exit={reduceMotion ? undefined : { opacity: 0 }}
                        transition={{ duration: 0.36, ease: EASE_EXPO }}
                        className="absolute inset-0"
                        style={{
                          background: `radial-gradient(circle at var(--bx, 72%) var(--by, 46%), ${featuredAccent}44 0%, ${featuredAccent}14 38%, #07090F 82%)`,
                        }}
                      >
                        {/* Subtle ambient floating glow particles */}
                        <div className="pointer-events-none absolute inset-0 opacity-45" aria-hidden="true">
                          <span
                            className="absolute right-[18%] top-[22%] h-2 w-2 rounded-full blur-[1px]"
                            style={{ backgroundColor: featuredAccent }}
                          />
                          <span
                            className="absolute right-[32%] bottom-[26%] h-1.5 w-1.5 rounded-full blur-[1px]"
                            style={{ backgroundColor: '#F2CB7B' }}
                          />
                        </div>

                        {/* Right Floating Parallax Official CS2 Cosmetic Image */}
                        {activeFeatured.imageUrl && (
                          <div className="pointer-events-none absolute inset-y-0 right-0 flex w-full sm:w-[62%] items-center justify-center sm:justify-end pr-4 sm:pr-10">
                            <motion.img
                              key={`img-${activeFeatured.id}`}
                              initial={reduceMotion ? false : { opacity: 0, scale: 0.94, y: 10 }}
                              animate={{ opacity: 1, scale: 1, y: 0 }}
                              transition={{ duration: 0.45, ease: EASE_EXPO }}
                              src={activeFeatured.imageUrl}
                              alt={activeFeatured.name}
                              referrerPolicy="no-referrer"
                              style={{
                                transform: 'translate3d(var(--bpx, 0px), var(--bpy, 0px), 0)',
                              }}
                              className="max-h-[235px] sm:max-h-[295px] w-auto max-w-[90%] object-contain drop-shadow-[0_24px_42px_rgba(0,0,0,0.92)] transition-transform duration-150 ease-out"
                            />
                          </div>
                        )}

                        <div className="absolute inset-0 bg-gradient-to-r from-[#07090F] via-[#07090F]/82 to-transparent sm:w-[66%]" />
                        <div className="absolute inset-0 bg-gradient-to-t from-[#07090F]/90 via-transparent to-transparent" />
                      </motion.div>
                    </AnimatePresence>

                    <div className="relative z-10 flex items-center gap-2 text-[11px] font-mono uppercase tracking-[0.18em] text-white/60">
                      <span>{lang === 'mn' ? 'Онцлох CS2 Скин' : 'Featured Cosmetic'}</span>
                      <span>·</span>
                      <span style={{ color: featuredAccent }}>{activeFeatured.rarity}</span>
                    </div>

                    <AnimatePresence mode="wait">
                      <motion.div
                        key={`copy-${activeFeatured.id}`}
                        initial={reduceMotion ? false : { opacity: 0, y: 12 }}
                        animate={{ opacity: 1, y: 0 }}
                        exit={reduceMotion ? undefined : { opacity: 0, y: -8 }}
                        transition={{ duration: 0.3, ease: EASE_EXPO }}
                        className="relative z-10 max-w-lg space-y-2.5 pt-8"
                      >
                        <div className="text-xs font-semibold" style={{ color: featuredAccent }}>
                          {activeFeatured.category} · {activeFeatured.collection}
                          {typeof activeFeatured.minFloat === 'number' && typeof activeFeatured.maxFloat === 'number'
                            ? ` · ${activeFeatured.minFloat.toFixed(2)}–${activeFeatured.maxFloat.toFixed(2)}`
                            : ''}
                        </div>
                        <h2 className="font-display text-2xl sm:text-3xl font-bold tracking-tight text-white">
                          {activeFeatured.name}
                        </h2>
                        <p className="text-xs sm:text-sm leading-relaxed text-white/75 line-clamp-2">
                          {lang === 'mn' ? activeFeatured.descriptionMn : activeFeatured.description}
                        </p>
                        <div className="pt-2 flex flex-wrap items-center gap-2.5">
                          <MagneticButton
                            onClick={() => handleRedeem(activeFeatured)}
                            className="rounded-xl px-5 py-2.5 text-xs sm:text-sm text-white"
                            style={{ backgroundColor: 'var(--nx-accent)' }}
                          >
                            <ShoppingBag className="h-4 w-4" />
                            <span>
                              {t('redeem')} · {activeFeatured.pointsPrice.toLocaleString()} NEX
                            </span>
                          </MagneticButton>
                          <MagneticButton
                            variant="secondary"
                            onClick={() => handlePreviewInStudio(activeFeatured)}
                            className="rounded-xl px-4 py-2.5 text-xs sm:text-sm"
                          >
                            <Eye className="h-4 w-4" />
                            <span>{lang === 'mn' ? 'Студид үзэх' : 'Preview'}</span>
                          </MagneticButton>
                          <button
                            type="button"
                            onClick={() => handleWishlist(activeFeatured.id)}
                            className="rounded-xl border border-white/20 bg-black/45 p-2.5 text-white transition-colors hover:bg-white/10"
                            aria-label="Wishlist"
                          >
                            <Heart
                              className={`h-4 w-4 transition-transform ${
                                wishlistIds.includes(activeFeatured.id)
                                  ? 'fill-[#F05252] text-[#F05252] scale-110'
                                  : ''
                              }`}
                            />
                          </button>
                        </div>
                      </motion.div>
                    </AnimatePresence>
                  </div>

                  {/* Right Vertical Featured Selector with Real CS2 Thumbnails */}
                  <div className="lg:col-span-4 border-t lg:border-t-0 lg:border-l border-white/10 bg-[#0D1018] p-3 flex flex-col justify-center gap-1.5">
                    {featuredItems.slice(0, 5).map((fi, idx) => {
                      const selected = idx === featuredIdx;
                      const fiColor = fi.rarityColor || fi.primaryColor || '#659BFF';
                      return (
                        <button
                          key={fi.id}
                          type="button"
                          onClick={() => setFeaturedIdx(idx)}
                          className={`relative flex items-center justify-between gap-3 rounded-xl border p-2.5 text-left transition-all ${
                            selected
                              ? 'border-[var(--nx-accent)] bg-white/[0.06]'
                              : 'border-transparent hover:bg-white/[0.035]'
                          }`}
                        >
                          <div className="flex items-center gap-3 min-w-0">
                            <div
                              className="flex h-11 w-14 shrink-0 items-center justify-center overflow-hidden rounded-lg border border-white/10 p-1"
                              style={{
                                background: `radial-gradient(circle at 50% 50%, ${fiColor}36, #080A0F 85%)`,
                              }}
                            >
                              {fi.imageUrl && (
                                <img
                                  src={fi.imageUrl}
                                  alt={fi.name}
                                  referrerPolicy="no-referrer"
                                  className="h-full w-full object-contain"
                                />
                              )}
                            </div>
                            <div className="min-w-0">
                              <div className="text-xs font-semibold text-white truncate">{fi.name}</div>
                              <div className="text-[11px]" style={{ color: fiColor }}>
                                {fi.category} · {fi.rarity}
                              </div>
                            </div>
                          </div>
                          <span className="font-mono text-xs font-bold text-[#F2CB7B] shrink-0 tabular-nums">
                            {fi.pointsPrice.toLocaleString()}
                          </span>
                        </button>
                      );
                    })}
                  </div>
                </section>
              </div>
            )
          )}

          {/* Category Strip + Promo Bar */}
          <div className="space-y-3">
            <div className="flex items-center gap-1.5 overflow-x-auto rounded-xl border border-[var(--nx-border)] bg-[var(--nx-surface-panel)] p-1.5">
              {SHOP_CATEGORIES.map((cat) => {
                const active = category === cat;
                const count = cat === 'All' ? totalCatalogCount : categoryCounts[cat] || 0;
                return (
                  <button
                    key={cat}
                    type="button"
                    onClick={() => {
                      setCategory(cat);
                      setPage(1);
                    }}
                    className={`relative flex items-center gap-1.5 rounded-lg px-3 py-1.5 text-xs font-semibold transition-colors whitespace-nowrap ${
                      active ? 'text-white' : 'text-[var(--nx-muted)] hover:text-[var(--nx-text)]'
                    }`}
                  >
                    {active && (
                      <motion.span
                        layoutId="shop-cat-pill"
                        transition={SPRING_SNAPPY}
                        className="absolute inset-0 rounded-lg bg-[var(--nx-accent)]"
                        aria-hidden="true"
                      />
                    )}
                    <span className="relative z-10">{cat}</span>
                    <span
                      className={`relative z-10 font-mono text-[10px] tabular-nums ${
                        active ? 'text-white/85' : 'text-[var(--nx-muted)]'
                      }`}
                    >
                      {count}
                    </span>
                  </button>
                );
              })}
            </div>

            {/* Secondary Faceted Filters + Promo Code */}
            <div className="flex flex-wrap items-center justify-between gap-3">
              <div className="flex flex-wrap items-center gap-2">
                <div className="relative">
                  <Search className="absolute left-2.5 top-2.5 h-3.5 w-3.5 text-[var(--nx-muted)]" />
                  <input
                    value={searchInput}
                    onChange={(e) => setSearchInput(e.target.value)}
                    placeholder={lang === 'mn' ? 'CS2 скин, зэвсэг, цуглуулга хайх...' : 'Search CS2 skins, weapons...'}
                    className="w-56 rounded-lg border border-[var(--nx-border)] bg-[var(--nx-surface-panel)] pl-8 pr-3 py-2 text-xs text-[var(--nx-text)] placeholder:text-[var(--nx-muted)] focus:border-[var(--nx-accent)] focus:outline-none"
                  />
                </div>

                <select
                  value={rarityFilter}
                  onChange={(e) => {
                    setRarityFilter(e.target.value);
                    setPage(1);
                  }}
                  aria-label="Rarity Filter"
                  className="rounded-lg border border-[var(--nx-border)] bg-[var(--nx-surface-panel)] px-2.5 py-2 text-xs text-[var(--nx-text)] focus:border-[var(--nx-accent)] focus:outline-none"
                >
                  <option value="All">{lang === 'mn' ? 'Бүх ховоржилт' : 'All Rarities'}</option>
                  {rarities.map((r) => (
                    <option key={r.name} value={r.name}>
                      {r.name} ({r.count})
                    </option>
                  ))}
                </select>

                <select
                  value={collectionFilter}
                  onChange={(e) => {
                    setCollectionFilter(e.target.value);
                    setPage(1);
                  }}
                  aria-label="Collection Filter"
                  className="max-w-[190px] rounded-lg border border-[var(--nx-border)] bg-[var(--nx-surface-panel)] px-2.5 py-2 text-xs text-[var(--nx-text)] focus:border-[var(--nx-accent)] focus:outline-none"
                >
                  <option value="All">{lang === 'mn' ? 'Бүх цуглуулга' : 'All Collections'}</option>
                  {collections.map((c) => (
                    <option key={c.id} value={c.name}>
                      {c.name} ({c.itemCount})
                    </option>
                  ))}
                </select>

                <select
                  value={wearFilter}
                  onChange={(e) => {
                    setWearFilter(e.target.value);
                    setPage(1);
                  }}
                  aria-label="Wear Filter"
                  className="rounded-lg border border-[var(--nx-border)] bg-[var(--nx-surface-panel)] px-2.5 py-2 text-xs text-[var(--nx-text)] focus:border-[var(--nx-accent)] focus:outline-none"
                >
                  {WEAR_OPTIONS.map((w) => (
                    <option key={w} value={w}>
                      {w === 'All' ? (lang === 'mn' ? 'Бүх элэгдэл' : 'All Wears') : w}
                    </option>
                  ))}
                </select>

                <button
                  type="button"
                  onClick={() => {
                    setStattrakOnly((v) => !v);
                    setPage(1);
                  }}
                  className={`rounded-lg border px-2.5 py-2 text-xs font-semibold transition-colors ${
                    stattrakOnly
                      ? 'border-[#F97316] bg-[#F97316]/15 text-[#F97316]'
                      : 'border-[var(--nx-border)] bg-[var(--nx-surface-panel)] text-[var(--nx-muted)] hover:text-[var(--nx-text)]'
                  }`}
                >
                  StatTrak™
                </button>

                <select
                  value={sortBy}
                  onChange={(e) => {
                    setSortBy(e.target.value as typeof sortBy);
                    setPage(1);
                  }}
                  aria-label="Sort Cosmetics"
                  className="rounded-lg border border-[var(--nx-border)] bg-[var(--nx-surface-panel)] px-2.5 py-2 text-xs text-[var(--nx-text)] focus:border-[var(--nx-accent)] focus:outline-none"
                >
                  <option value="featured">{lang === 'mn' ? 'Онцлох' : 'Featured'}</option>
                  <option value="price_desc">{lang === 'mn' ? 'NEX Оноо: Ихээс' : 'Points: High to Low'}</option>
                  <option value="price_asc">{lang === 'mn' ? 'NEX Оноо: Багаас' : 'Points: Low to High'}</option>
                  <option value="name_asc">{lang === 'mn' ? 'Нэрээр A-Z' : 'Name A–Z'}</option>
                </select>
              </div>

              <form onSubmit={handlePromoSubmit} className="flex items-center gap-1.5">
                <div className="relative">
                  <Tag className="absolute left-2.5 top-2.5 h-3.5 w-3.5 text-[var(--nx-muted)]" />
                  <input
                    value={promoCode}
                    onChange={(e) => setPromoCode(e.target.value)}
                    placeholder="NEXORA-UB-2026"
                    className="w-36 rounded-lg border border-[var(--nx-border)] bg-[var(--nx-surface-panel)] pl-8 pr-2 py-2 font-mono text-xs uppercase text-[var(--nx-text)] placeholder:text-[var(--nx-muted)] focus:border-[var(--nx-accent)] focus:outline-none"
                  />
                </div>
                <MagneticButton type="submit" variant="secondary" className="rounded-lg px-3 py-2 text-xs">
                  {lang === 'mn' ? 'Код ашиглах' : 'Apply'}
                </MagneticButton>
              </form>
            </div>
          </div>

          {/* Shop Grid */}
          {catalogLoading ? (
            <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-4 gap-4">
              {Array.from({ length: 8 }).map((_, i) => (
                <SkeletonBlock key={i} className="h-64 rounded-2xl" />
              ))}
            </div>
          ) : items.length === 0 ? (
            <InteractiveCard tilt={false} className="p-10 text-center space-y-2">
              <p className="text-sm font-medium text-[var(--nx-text)]">
                {lang === 'mn'
                  ? 'Шүүлтүүрт тохирох баталгаажсан CS2 эд зүйл олдсонгүй.'
                  : 'No verified CS2 cosmetics match the active filters.'}
              </p>
              <button
                type="button"
                onClick={() => {
                  setCategory('All');
                  setRarityFilter('All');
                  setCollectionFilter('All');
                  setWearFilter('All');
                  setStattrakOnly(false);
                  setSearchInput('');
                  setPage(1);
                }}
                className="text-xs font-semibold text-[var(--nx-accent)] hover:underline"
              >
                {lang === 'mn' ? 'Бүх шүүлтүүрийг цэвэрлэх' : 'Reset all filters'}
              </button>
            </InteractiveCard>
          ) : (
            <>
              <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-4 gap-4">
                {items.map((item, idx) => (
                  <CosmeticCard
                    key={item.id}
                    item={item}
                    lang={lang}
                    mode="shop"
                    delay={idx * 0.015}
                    wishlisted={wishlistIds.includes(item.id)}
                    onToggleWishlist={handleWishlist}
                    onPreview={handlePreviewInStudio}
                    onRedeem={handleRedeem}
                  />
                ))}
              </div>

              {/* Pagination Footer */}
              <div className="flex flex-wrap items-center justify-between gap-3 rounded-xl border border-[var(--nx-border)] bg-[var(--nx-surface-panel)] px-4 py-3 text-xs">
                <div className="font-mono text-[var(--nx-muted)] tabular-nums">
                  {lang === 'mn'
                    ? `Нийт ${total.toLocaleString()} эд зүйлээс ${(page - 1) * 36 + 1}–${Math.min(page * 36, total)}`
                    : `Showing ${(page - 1) * 36 + 1}–${Math.min(page * 36, total)} of ${total.toLocaleString()} verified cosmetics`}
                </div>
                <div className="flex items-center gap-2">
                  <button
                    type="button"
                    disabled={page <= 1}
                    onClick={() => setPage((p) => Math.max(1, p - 1))}
                    className="inline-flex items-center gap-1 rounded-lg border border-[var(--nx-border)] px-3 py-1.5 font-medium text-[var(--nx-text)] disabled:opacity-40 hover:bg-white/5"
                  >
                    <ChevronLeft className="h-3.5 w-3.5" />
                    <span>{lang === 'mn' ? 'Өмнөх' : 'Prev'}</span>
                  </button>
                  <span className="font-mono font-semibold text-[var(--nx-text)] tabular-nums">
                    {page} / {totalPages}
                  </span>
                  <button
                    type="button"
                    disabled={page >= totalPages}
                    onClick={() => setPage((p) => Math.min(totalPages, p + 1))}
                    className="inline-flex items-center gap-1 rounded-lg border border-[var(--nx-border)] px-3 py-1.5 font-medium text-[var(--nx-text)] disabled:opacity-40 hover:bg-white/5"
                  >
                    <span>{lang === 'mn' ? 'Дараах' : 'Next'}</span>
                    <ChevronRight className="h-3.5 w-3.5" />
                  </button>
                </div>
              </div>
            </>
          )}
        </>
      )}

      {/* Collections Explorer Tab */}
      {tab === 'collections' && (
        <div className="space-y-4">
          <div className="flex items-center justify-between">
            <div className="flex items-center gap-2">
              <Layers className="h-4 w-4 text-[var(--nx-accent)]" />
              <h2 className="font-display text-base font-bold text-[var(--nx-text)]">
                {lang === 'mn'
                  ? `Counter-Strike 2 Албан ёсны Цуглуулгууд (${collections.length})`
                  : `Official Counter-Strike 2 Collections (${collections.length})`}
              </h2>
            </div>
          </div>

          <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-4 gap-4">
            {collections.map((col, idx) => (
              <InteractiveCard
                key={col.id}
                delay={Math.min(idx * 0.02, 0.2)}
                onClick={() => {
                  setCollectionFilter(col.name);
                  setCategory('All');
                  setPage(1);
                  setTab('shop');
                }}
                className="p-4 flex items-center gap-3.5 text-left"
              >
                <div className="flex h-14 w-14 shrink-0 items-center justify-center overflow-hidden rounded-xl border border-white/10 bg-[#0B0D12] p-1.5">
                  {col.imageUrl ? (
                    <img
                      src={col.imageUrl}
                      alt={col.name}
                      loading="lazy"
                      referrerPolicy="no-referrer"
                      className="h-full w-full object-contain"
                    />
                  ) : (
                    <Layers className="h-5 w-5 text-[var(--nx-accent)]" />
                  )}
                </div>
                <div className="min-w-0">
                  <div className="font-display text-sm font-bold text-[var(--nx-text)] truncate">{col.name}</div>
                  <div className="mt-1 font-mono text-xs text-[var(--nx-muted)] tabular-nums">
                    {col.itemCount} {lang === 'mn' ? 'скин' : 'cosmetics'}
                  </div>
                </div>
              </InteractiveCard>
            ))}
          </div>
        </div>
      )}

      {tab === 'inventory' && (
        <InteractiveCard tilt={false} className="p-5">
          <h2 className="font-display text-base font-bold mb-4 text-[var(--nx-text)]">{t('subGiftInventory')}</h2>
          {!user ? (
            <p className="text-sm text-[var(--nx-muted)]">
              {lang === 'mn' ? 'Агуулахаа харахын тулд нэвтэрнэ үү.' : 'Sign in to view your entitlements.'}
            </p>
          ) : entitlements.length === 0 ? (
            <p className="text-sm text-[var(--nx-muted)]">
              {lang === 'mn' ? 'Одоогоор эзэмшсэн урамшуулал алга.' : 'No redeemed items yet.'}
            </p>
          ) : (
            <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-3 gap-4">
              {entitlements.map((e, idx) => {
                const rarityCol = String(e.rarity_color || e.primary_color || '#659BFF');
                const imgUrl = typeof e.image_url === 'string' && e.image_url ? e.image_url : null;
                return (
                  <motion.div
                    key={String(e.id)}
                    initial={reduceMotion ? false : { opacity: 0, y: 8 }}
                    animate={{ opacity: 1, y: 0 }}
                    transition={{ delay: idx * 0.03, duration: 0.28, ease: EASE_EXPO }}
                    className="flex items-center gap-3.5 rounded-xl border border-[var(--nx-border)] bg-[var(--nx-surface-elevated)] p-3.5"
                  >
                    <div
                      className="flex h-16 w-20 shrink-0 items-center justify-center overflow-hidden rounded-lg border border-white/10 p-1.5"
                      style={{
                        background: `radial-gradient(circle at 50% 50%, ${rarityCol}32, #090B10 85%)`,
                      }}
                    >
                      {imgUrl ? (
                        <img
                          src={imgUrl}
                          alt={String(e.name)}
                          referrerPolicy="no-referrer"
                          className="h-full w-full object-contain"
                        />
                      ) : (
                        <span className="text-[10px] font-mono text-white/45">
                          {lang === 'mn' ? 'Архив' : 'Archived'}
                        </span>
                      )}
                    </div>
                    <div className="min-w-0">
                      <div className="text-[11px] font-semibold" style={{ color: rarityCol }}>
                        {String(e.category)} · {String(e.rarity)}
                      </div>
                      <div className="text-sm font-semibold text-[var(--nx-text)] truncate">{String(e.name)}</div>
                      <div className="mt-1 text-[11px] text-[var(--nx-muted)]">
                        {e.expires_at
                          ? `${lang === 'mn' ? 'Дуусах:' : 'Expires:'} ${formatUlaanbaatarDate(String(e.expires_at), lang)}`
                          : lang === 'mn'
                          ? 'Байнгын эрх'
                          : 'Permanent'}
                      </div>
                    </div>
                  </motion.div>
                );
              })}
            </div>
          )}
        </InteractiveCard>
      )}

      {tab === 'perks' && (
        <div className="space-y-6">
          {/* Daily Check-in */}
          <InteractiveCard tilt={false} className="p-5 flex flex-col sm:flex-row sm:items-center justify-between gap-4">
            <div className="flex items-center gap-3.5">
              <div className="flex h-11 w-11 items-center justify-center rounded-xl bg-[var(--nx-accent)]/15 text-[var(--nx-accent)]">
                <CalendarCheck className="h-5 w-5" />
              </div>
              <div>
                <h2 className="font-display text-base font-bold text-[var(--nx-text)]">{t('subDailyRewards')}</h2>
                <p className="text-xs text-[var(--nx-muted)]">
                  {lang === 'mn'
                    ? 'Өдөр бүр нэвтэрч +50 NEX оноо цуглуулаарай (давхардал хамгаалалттай).'
                    : 'Claim +50 NEX Points once per UTC day with atomic duplicate protection.'}
                </p>
              </div>
            </div>
            <MagneticButton
              onClick={handleCheckIn}
              disabled={checkedInToday}
              variant={checkedInToday ? 'secondary' : 'primary'}
              className={`rounded-xl px-4 py-2.5 text-xs whitespace-nowrap ${
                checkedInToday ? 'border-[#59D98E]/40 bg-[#59D98E]/10 text-[#59D98E]' : ''
              }`}
            >
              {checkedInToday ? <Check className="h-4 w-4" /> : <Gift className="h-4 w-4" />}
              <span>{checkedInToday ? t('claimed') : `${t('claim')} (+50 NEX)`}</span>
            </MagneticButton>
          </InteractiveCard>

          {/* Challenges & Achievements */}
          <div className="grid grid-cols-1 lg:grid-cols-2 gap-5">
            <InteractiveCard tilt={false} className="p-5 space-y-3">
              <div className="flex items-center gap-2 pb-2 border-b border-[var(--nx-border)]">
                <Trophy className="h-4 w-4 text-[#F2CB7B]" />
                <h3 className="font-display text-base font-bold text-[var(--nx-text)]">{t('subChallenges')}</h3>
              </div>
              {challenges.map((ch, idx) => {
                const pct = ch.targetValue > 0 ? Math.round((ch.progressValue / ch.targetValue) * 100) : 0;
                return (
                  <motion.div
                    key={ch.id}
                    initial={reduceMotion ? false : { opacity: 0, y: 8 }}
                    animate={{ opacity: 1, y: 0 }}
                    transition={{ delay: idx * 0.04, duration: 0.28, ease: EASE_EXPO }}
                    className="rounded-lg border border-[var(--nx-border)] bg-[var(--nx-surface-elevated)] p-3.5 space-y-2"
                  >
                    <div className="flex items-center justify-between text-sm font-semibold text-[var(--nx-text)]">
                      <span>{lang === 'mn' ? ch.titleMn : ch.title}</span>
                      <span className="font-mono text-xs text-[#F2CB7B] tabular-nums">+{ch.rewardPoints} NEX</span>
                    </div>
                    <p className="text-xs text-[var(--nx-muted)]">
                      {lang === 'mn' ? ch.descriptionMn : ch.description}
                    </p>
                    <AnimatedProgressBar percent={pct} />
                    <div className="flex items-center justify-between text-[11px] font-mono text-[var(--nx-muted)] tabular-nums">
                      <span>{ch.period}</span>
                      <span>
                        {ch.progressValue} / {ch.targetValue}
                      </span>
                    </div>
                  </motion.div>
                );
              })}
            </InteractiveCard>

            <InteractiveCard tilt={false} className="p-5 space-y-3">
              <div className="flex items-center gap-2 pb-2 border-b border-[var(--nx-border)]">
                <Award className="h-4 w-4 text-[var(--nx-accent)]" />
                <h3 className="font-display text-base font-bold text-[var(--nx-text)]">{t('subAchievements')}</h3>
              </div>
              {achievements.map((ach, idx) => (
                <motion.div
                  key={ach.id}
                  initial={reduceMotion ? false : { opacity: 0, y: 8 }}
                  animate={{ opacity: 1, y: 0 }}
                  transition={{ delay: idx * 0.04, duration: 0.28, ease: EASE_EXPO }}
                  className="rounded-lg border border-[var(--nx-border)] bg-[var(--nx-surface-elevated)] p-3.5 flex items-center justify-between gap-3"
                >
                  <div>
                    <div className="text-sm font-semibold text-[var(--nx-text)]">
                      {lang === 'mn' ? ach.titleMn : ach.title}
                    </div>
                    <p className="text-xs text-[var(--nx-muted)]">
                      {lang === 'mn' ? ach.descriptionMn : ach.description}
                    </p>
                  </div>
                  <span className="font-mono text-xs font-bold text-[#F2CB7B] shrink-0 tabular-nums">
                    +{ach.rewardPoints}
                  </span>
                </motion.div>
              ))}
            </InteractiveCard>
          </div>
        </div>
      )}

      {tab === 'ledger' && (
        <InteractiveCard tilt={false} className="overflow-x-auto">
          <table className="w-full text-left text-xs">
            <thead className="border-b border-[var(--nx-border)] text-[var(--nx-muted)]">
              <tr>
                <th className="py-3 px-4">{lang === 'mn' ? 'Төрөл' : 'Type'}</th>
                <th className="py-3 px-4">{lang === 'mn' ? 'Тайлбар' : 'Description'}</th>
                <th className="py-3 px-4 text-right">{lang === 'mn' ? 'Дүн' : 'Amount'}</th>
                <th className="py-3 px-4 text-right">{lang === 'mn' ? 'Үлдэгдэл' : 'Balance'}</th>
                <th className="py-3 px-4">{lang === 'mn' ? 'Огноо' : 'Date'}</th>
              </tr>
            </thead>
            <tbody className="divide-y divide-[var(--nx-border)]">
              {ledger.length === 0 ? (
                <tr>
                  <td colSpan={5} className="py-8 text-center text-[var(--nx-muted)]">
                    {user
                      ? lang === 'mn'
                        ? 'Гүйлгээний түүх хоосон байна'
                        : 'No transactions yet'
                      : lang === 'mn'
                      ? 'Түүх харахын тулд нэвтэрнэ үү'
                      : 'Sign in to view your NEX Points ledger'}
                  </td>
                </tr>
              ) : (
                ledger.map((tx) => (
                  <tr key={tx.id} className="transition-colors hover:bg-white/[0.03]">
                    <td className="py-2.5 px-4 font-mono text-[var(--nx-text)]">{tx.type}</td>
                    <td className="py-2.5 px-4 text-[var(--nx-text)]">{tx.description}</td>
                    <td
                      className={`py-2.5 px-4 text-right font-mono font-bold tabular-nums ${
                        tx.amount >= 0 ? 'text-[#59D98E]' : 'text-[#F05252]'
                      }`}
                    >
                      {tx.amount >= 0 ? `+${tx.amount}` : tx.amount}
                    </td>
                    <td className="py-2.5 px-4 text-right font-mono tabular-nums text-[var(--nx-text)]">
                      {tx.balanceAfter}
                    </td>
                    <td className="py-2.5 px-4 text-[var(--nx-muted)]">
                      {formatUlaanbaatarDate(tx.createdAt, lang)}
                    </td>
                  </tr>
                ))
              )}
            </tbody>
          </table>
        </InteractiveCard>
      )}
    </div>
  );
}
