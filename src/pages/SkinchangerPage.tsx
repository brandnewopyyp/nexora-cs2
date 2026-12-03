import { useCallback, useEffect, useMemo, useState } from 'react';
import {
  Bookmark,
  Check,
  ChevronLeft,
  ChevronRight,
  Heart,
  History,
  RotateCcw,
  Search,
  Share2,
} from 'lucide-react';
import { AnimatePresence, motion } from 'motion/react';
import { useNexora } from '../context/NexoraContext';
import { safeGetSession, safeSetSession } from '../utils/safeStorage';
import { CosmeticCard } from '../components/cosmetics/CosmeticCard';
import { ThreeInspectViewer } from '../components/cosmetics/ThreeInspectViewer';
import {
  AnimatedTabs,
  EASE_EXPO,
  InteractiveCard,
  MagneticButton,
  SPRING_SNAPPY,
  SkeletonBlock,
} from '../components/ui/MotionPrimitives';
import type {
  CosmeticCollectionSummary,
  CosmeticItem,
  CosmeticPaginatedResponse,
  LoadoutConfig,
} from '../types/nexora';

interface SavedPreset {
  id: string;
  name: string;
  config: Partial<LoadoutConfig>;
  shareCode: string;
  createdAt: string;
}

const STUDIO_CATEGORIES = [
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

const WEAR_CONDITIONS = ['All', 'Factory New', 'Minimal Wear', 'Field-Tested', 'Well-Worn', 'Battle-Scarred'];

function isCategoryName(val?: string | null): boolean {
  return Boolean(val && STUDIO_CATEGORIES.includes(val));
}

export function SkinchangerPage({ initialFilter }: { initialFilter?: string | null }) {
  const { apiFetch, user, setAuthModalOpen, lang, t, showToast } = useNexora();

  const [cosmetics, setCosmetics] = useState<CosmeticItem[]>([]);
  const [total, setTotal] = useState(0);
  const [page, setPage] = useState(1);
  const [totalPages, setTotalPages] = useState(1);
  const [categoryCounts, setCategoryCounts] = useState<Record<string, number>>({});
  const [rarities, setRarities] = useState<Array<{ name: string; color: string; count: number }>>([]);
  const [collections, setCollections] = useState<CosmeticCollectionSummary[]>([]);

  const [loadouts, setLoadouts] = useState<LoadoutConfig[]>([]);
  const [presets, setPresets] = useState<SavedPreset[]>([]);
  const [hydratedCosmetics, setHydratedCosmetics] = useState<Record<string, CosmeticItem>>({});
  const [charmsList, setCharmsList] = useState<CosmeticItem[]>([]);
  const [favoriteIds, setFavoriteIds] = useState<string[]>([]);
  const [recentIds, setRecentIds] = useState<string[]>(() => {
    try {
      const raw = safeGetSession('nexora_recent_cosmetics');
      return raw ? JSON.parse(raw) : [];
    } catch {
      return [];
    }
  });
  const [recentItems, setRecentItems] = useState<CosmeticItem[]>([]);

  const [selected, setSelected] = useState<CosmeticItem | null>(null);
  const [loading, setLoading] = useState(true);

  const [side, setSide] = useState<'CT' | 'T'>('CT');
  const [wearFloat, setWearFloat] = useState(0.035);
  const [patternSeed, setPatternSeed] = useState(387);
  const [statTrak, setStatTrak] = useState(true);
  const [statTrakKills, setStatTrakKills] = useState(1337);
  const [nameTag, setNameTag] = useState('');
  const [selectedCharmId, setSelectedCharmId] = useState<string | null>(null);

  const [category, setCategory] = useState(
    isCategoryName(initialFilter) ? (initialFilter as string) : 'All'
  );
  const [rarityFilter, setRarityFilter] = useState('All');
  const [collectionFilter, setCollectionFilter] = useState('All');
  const [wearFilter, setWearFilter] = useState('All');
  const [favoritesOnly, setFavoritesOnly] = useState(false);
  const [searchInput, setSearchInput] = useState('');
  const [debouncedSearch, setDebouncedSearch] = useState('');
  const [presetName, setPresetName] = useState('');
  const [saving, setSaving] = useState(false);

  useEffect(() => {
    const timer = window.setTimeout(() => {
      setDebouncedSearch(searchInput.trim());
      setPage(1);
    }, 220);
    return () => window.clearTimeout(timer);
  }, [searchInput]);

  const selectCosmetic = useCallback((item: CosmeticItem) => {
    setSelected(item);
    const minF = typeof item.minFloat === 'number' ? item.minFloat : 0;
    const maxF = typeof item.maxFloat === 'number' ? item.maxFloat : 1;
    setWearFloat((prev) => Number(Math.min(maxF, Math.max(minF, prev)).toFixed(4)));
    setRecentIds((prev) => {
      const next = [item.id, ...prev.filter((id) => id !== item.id)].slice(0, 8);
      safeSetSession('nexora_recent_cosmetics', JSON.stringify(next));
      return next;
    });
  }, []);

  // Load loadouts, presets, verified charms, wishlist favorites, and deep-linked item
  useEffect(() => {
    const loadInit = async () => {
      try {
        const [loadRes, charmRes] = await Promise.all([
          apiFetch<{
            loadouts: LoadoutConfig[];
            presets: SavedPreset[];
            hydratedCosmetics?: Record<string, CosmeticItem>;
          }>('/api/loadouts'),
          apiFetch<CosmeticPaginatedResponse>('/api/cosmetics?category=Charms&limit=40'),
        ]);

        setLoadouts(loadRes.loadouts || []);
        setPresets(loadRes.presets || []);
        setHydratedCosmetics(loadRes.hydratedCosmetics || {});
        setCharmsList(charmRes.cosmetics || []);

        if (user) {
          const invRes = await apiFetch<{ wishlistIds: string[] }>('/api/shop/inventory').catch(() => ({
            wishlistIds: [],
          }));
          setFavoriteIds(invRes.wishlistIds || []);
        }

        if (initialFilter && !isCategoryName(initialFilter) && !['loadout', '3d', 'presets'].includes(initialFilter)) {
          const single = await apiFetch<{ cosmetic: CosmeticItem }>(
            `/api/cosmetics/${encodeURIComponent(initialFilter)}`
          ).catch(() => null);
          if (single?.cosmetic) {
            selectCosmetic(single.cosmetic);
          }
        } else if (loadRes.loadouts?.[0]) {
          const l = loadRes.loadouts[0];
          setSide(l.side);
          setWearFloat(l.wearFloat);
          setPatternSeed(l.patternSeed);
          setStatTrak(l.statTrak);
          setStatTrakKills(l.statTrakKills);
          setNameTag(l.nameTag);
          setSelectedCharmId(l.charmId);
          const equipped = loadRes.hydratedCosmetics?.[l.cosmeticId];
          if (equipped) setSelected(equipped);
        }
      } catch {
        // ignore
      }
    };
    loadInit();
  }, [apiFetch, initialFilter, selectCosmetic, user]);

  // Hydrate recently viewed strip
  useEffect(() => {
    if (recentIds.length === 0) {
      setRecentItems([]);
      return;
    }
    apiFetch<CosmeticPaginatedResponse>(`/api/cosmetics?ids=${encodeURIComponent(recentIds.join(','))}&limit=10`)
      .then((res) => {
        const byId = new Map((res.cosmetics || []).map((c) => [c.id, c]));
        setRecentItems(recentIds.map((id) => byId.get(id)).filter((c): c is CosmeticItem => Boolean(c)));
      })
      .catch(() => {});
  }, [apiFetch, recentIds]);

  // Load paginated catalog
  useEffect(() => {
    let active = true;
    setLoading(true);
    const params = new URLSearchParams({
      page: String(page),
      limit: '36',
      category,
      rarity: rarityFilter,
      collection: collectionFilter,
      wear: wearFilter,
      sort: 'featured',
    });
    if (debouncedSearch) params.set('q', debouncedSearch);
    if (favoritesOnly) {
      if (favoriteIds.length === 0) {
        setCosmetics([]);
        setTotal(0);
        setTotalPages(1);
        setLoading(false);
        return;
      }
      params.set('ids', favoriteIds.join(','));
    }

    apiFetch<CosmeticPaginatedResponse>(`/api/cosmetics?${params.toString()}`)
      .then((res) => {
        if (!active) return;
        const list = res.cosmetics || [];
        setCosmetics(list);
        setTotal(res.total || 0);
        setTotalPages(res.totalPages || 1);
        setCategoryCounts(res.categoryCounts || {});
        setRarities(res.rarities || []);
        if (res.collections?.length) setCollections(res.collections);
        setSelected((prev) => prev || list[0] || null);
      })
      .catch(() => {})
      .finally(() => {
        if (active) setLoading(false);
      });

    return () => {
      active = false;
    };
  }, [apiFetch, page, category, rarityFilter, collectionFilter, wearFilter, debouncedSearch, favoritesOnly, favoriteIds]);

  const minFloatBound = typeof selected?.minFloat === 'number' ? selected.minFloat : 0;
  const maxFloatBound = typeof selected?.maxFloat === 'number' ? selected.maxFloat : 1;

  const wearCondition = useMemo(() => {
    if (wearFloat < 0.07) return 'Factory New';
    if (wearFloat < 0.15) return 'Minimal Wear';
    if (wearFloat < 0.38) return 'Field-Tested';
    if (wearFloat < 0.45) return 'Well-Worn';
    return 'Battle-Scarred';
  }, [wearFloat]);

  const toggleFavorite = async (id: string) => {
    if (!user) {
      setFavoriteIds((prev) => (prev.includes(id) ? prev.filter((x) => x !== id) : [...prev, id]));
      return;
    }
    try {
      const res = await apiFetch<{ wishlisted: boolean }>('/api/shop/wishlist', {
        method: 'POST',
        body: JSON.stringify({ cosmeticId: id }),
      });
      setFavoriteIds((prev) => (res.wishlisted ? [...prev, id] : prev.filter((x) => x !== id)));
    } catch (err) {
      showToast((err as Error).message);
    }
  };

  const handleSaveLoadout = async () => {
    if (!user) {
      setAuthModalOpen(true);
      return;
    }
    if (!selected) return;
    setSaving(true);
    try {
      await apiFetch('/api/loadouts', {
        method: 'POST',
        body: JSON.stringify({
          side,
          slot: selected.category,
          cosmeticId: selected.id,
          wearFloat,
          patternSeed,
          statTrak,
          statTrakKills,
          nameTag,
          charmId: selectedCharmId,
        }),
      });
      const updated = await apiFetch<{
        loadouts: LoadoutConfig[];
        presets: SavedPreset[];
        hydratedCosmetics?: Record<string, CosmeticItem>;
      }>('/api/loadouts');
      setLoadouts(updated.loadouts || []);
      setHydratedCosmetics(updated.hydratedCosmetics || {});
      showToast(lang === 'mn' ? `${side} талын тохиргоо хадгалагдлаа` : `${side} loadout saved`);
    } catch (err) {
      showToast((err as Error).message);
    } finally {
      setSaving(false);
    }
  };

  const handleSavePreset = async () => {
    if (!user) {
      setAuthModalOpen(true);
      return;
    }
    if (!selected || presetName.trim().length < 2) {
      showToast(lang === 'mn' ? 'Загварын нэр оруулна уу' : 'Enter a preset name');
      return;
    }
    try {
      const res = await apiFetch<{ id: string; shareCode: string }>('/api/presets', {
        method: 'POST',
        body: JSON.stringify({
          name: presetName.trim(),
          config: { side, cosmeticId: selected.id, wearFloat, patternSeed, statTrak, nameTag, charmId: selectedCharmId },
        }),
      });
      setPresetName('');
      const updated = await apiFetch<{
        presets: SavedPreset[];
        hydratedCosmetics?: Record<string, CosmeticItem>;
      }>('/api/loadouts');
      setPresets(updated.presets || []);
      if (updated.hydratedCosmetics) {
        setHydratedCosmetics((prev) => ({ ...prev, ...updated.hydratedCosmetics }));
      }
      showToast(`${lang === 'mn' ? 'Хадгалагдлаа' : 'Preset saved'}: ${res.shareCode}`);
    } catch (err) {
      showToast((err as Error).message);
    }
  };

  const handleShare = () => {
    if (!selected) return;
    const shareUrl = `${window.location.origin}/#/skinchanger/${encodeURIComponent(selected.id)}`;
    navigator.clipboard.writeText(shareUrl);
    showToast(lang === 'mn' ? 'Загварын холбоос хуулагдлаа' : 'Shareable preset link copied');
  };

  const sideLoadouts = useMemo(() => loadouts.filter((l) => l.side === side), [loadouts, side]);

  return (
    <div className="space-y-6">
      <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-4">
        <div>
          <h1 className="font-display text-2xl font-bold text-[var(--nx-text)]">
            {lang === 'mn' ? 'CS2 Скин Студи ба Loadout Загварчлал' : 'CS2 Cosmetic & Loadout Studio'}
          </h1>
          <p className="mt-1 text-xs sm:text-sm text-[var(--nx-muted)]">
            {lang === 'mn'
              ? 'ByMykel CSGO-API албан ёсны CS2 скин сан · Виртуал урьдчилан харах систем'
              : 'Authentic Counter-Strike 2 catalog · Virtual cosmetic preview & community loadout manager'}
          </p>
        </div>

        <div className="flex items-center gap-2.5">
          <AnimatedTabs
            items={[
              { id: 'CT' as const, label: 'CT Side' },
              { id: 'T' as const, label: 'T Side' },
            ]}
            active={side}
            onChange={setSide}
            layoutGroupId="skin-side-tabs"
          />
          <MagneticButton onClick={handleShare} variant="secondary" className="rounded-xl px-3.5 py-2 text-xs">
            <Share2 className="h-3.5 w-3.5" />
            <span>{t('sharePreset')}</span>
          </MagneticButton>
        </div>
      </div>

      {/* Main Studio + Inspector Split */}
      <div className="grid grid-cols-1 xl:grid-cols-12 gap-6 items-stretch">
        <div className="xl:col-span-8">
          {selected ? (
            <div className="relative rounded-2xl border border-[var(--nx-border)] overflow-hidden shadow-[0_24px_48px_-28px_rgba(0,0,0,0.8)]">
              <ThreeInspectViewer
                cosmetic={selected}
                wearFloat={wearFloat}
                patternSeed={patternSeed}
                statTrak={statTrak}
                statTrakKills={statTrakKills}
                nameTag={nameTag}
                hasCharm={Boolean(selectedCharmId)}
                lang={lang}
              />
            </div>
          ) : (
            <SkeletonBlock className="h-[460px] w-full rounded-2xl" />
          )}
        </div>

        {/* Right Parameter Editor */}
        <InteractiveCard tilt={false} className="xl:col-span-4 p-5 flex flex-col justify-between gap-4">
          <div className="space-y-4">
            <AnimatePresence mode="wait">
              <motion.div
                key={selected?.id || 'empty'}
                initial={{ opacity: 0, y: 6 }}
                animate={{ opacity: 1, y: 0 }}
                exit={{ opacity: 0, y: -6 }}
                transition={{ duration: 0.22, ease: EASE_EXPO }}
                className="flex items-start justify-between gap-3 border-b border-[var(--nx-border)] pb-3"
              >
                <div className="min-w-0">
                  <div
                    className="text-xs font-semibold truncate"
                    style={{ color: selected?.rarityColor || 'var(--nx-accent)' }}
                  >
                    {selected?.category} · {selected?.rarity}
                  </div>
                  <h2 className="font-display text-base font-bold text-[var(--nx-text)] leading-snug">
                    {selected?.name}
                  </h2>
                  <div className="text-[11px] text-[var(--nx-muted)] truncate">{selected?.collection}</div>
                </div>
                <span className="shrink-0 font-mono text-xs font-semibold text-[#F2CB7B]">{wearCondition}</span>
              </motion.div>
            </AnimatePresence>

            {/* Wear Float clamped to authentic CS2 min_float..max_float */}
            <div className="space-y-2">
              <div className="flex items-center justify-between text-xs text-[var(--nx-text)]">
                <label className="font-medium">
                  {t('wearFloat')}{' '}
                  <span className="font-mono text-[10px] text-[var(--nx-muted)]">
                    ({minFloatBound.toFixed(2)}–{maxFloatBound.toFixed(2)})
                  </span>
                </label>
                <input
                  type="number"
                  min={minFloatBound}
                  max={maxFloatBound}
                  step={0.001}
                  value={wearFloat}
                  onChange={(e) =>
                    setWearFloat(Math.min(maxFloatBound, Math.max(minFloatBound, Number(e.target.value) || minFloatBound)))
                  }
                  className="w-24 rounded border border-[var(--nx-border)] bg-[var(--nx-surface-elevated)] px-2 py-1 text-right font-mono text-xs tabular-nums text-[var(--nx-text)]"
                />
              </div>
              <input
                type="range"
                min={minFloatBound}
                max={maxFloatBound}
                step={0.001}
                value={wearFloat}
                onChange={(e) => setWearFloat(Number(e.target.value))}
                className="w-full accent-[var(--nx-accent)] cursor-pointer"
              />
            </div>

            {/* Pattern Seed */}
            <div className="space-y-2">
              <div className="flex items-center justify-between text-xs text-[var(--nx-text)]">
                <label className="font-medium">{t('patternSeed')}</label>
                <input
                  type="number"
                  min={0}
                  max={999}
                  value={patternSeed}
                  onChange={(e) => setPatternSeed(Math.min(999, Math.max(0, Math.round(Number(e.target.value) || 0))))}
                  className="w-24 rounded border border-[var(--nx-border)] bg-[var(--nx-surface-elevated)] px-2 py-1 text-right font-mono text-xs tabular-nums text-[var(--nx-text)]"
                />
              </div>
              <input
                type="range"
                min={0}
                max={999}
                value={patternSeed}
                onChange={(e) => setPatternSeed(Number(e.target.value))}
                className="w-full accent-[var(--nx-accent)] cursor-pointer"
              />
            </div>

            {/* StatTrak & Charm Selector */}
            <div className="grid grid-cols-2 gap-3 pt-1">
              <button
                type="button"
                role="switch"
                aria-checked={statTrak}
                onClick={() => setStatTrak((v) => !v)}
                className="flex items-center justify-between rounded-lg border border-[var(--nx-border)] bg-[var(--nx-surface-elevated)] px-3 py-2 text-xs text-[var(--nx-text)] transition-colors hover:border-[var(--nx-accent)]/50"
              >
                <span>StatTrak™</span>
                <span
                  className={`inline-flex h-4 w-7 items-center rounded-full p-0.5 transition-colors ${
                    statTrak ? 'bg-[var(--nx-accent)]' : 'bg-white/15'
                  }`}
                >
                  <motion.span
                    layout
                    transition={SPRING_SNAPPY}
                    className={`h-3 w-3 rounded-full bg-white ${statTrak ? 'ml-auto' : ''}`}
                  />
                </span>
              </button>

              <select
                value={selectedCharmId || ''}
                onChange={(e) => setSelectedCharmId(e.target.value || null)}
                aria-label={lang === 'mn' ? 'Зүүлт сонгох' : 'Select Charm'}
                className="rounded-lg border border-[var(--nx-border)] bg-[var(--nx-surface-elevated)] px-2.5 py-2 text-xs text-[var(--nx-text)] focus:border-[var(--nx-accent)] focus:outline-none"
              >
                <option value="">{lang === 'mn' ? 'Зүүлтгүй' : 'No Charm'}</option>
                {charmsList.map((ch) => (
                  <option key={ch.id} value={ch.id}>
                    {ch.name}
                  </option>
                ))}
              </select>
            </div>

            {/* Name Tag */}
            <div className="space-y-1.5">
              <label className="text-xs font-medium text-[var(--nx-text)]">{t('nameTagLabel')}</label>
              <input
                type="text"
                maxLength={20}
                value={nameTag}
                onChange={(e) => setNameTag(e.target.value)}
                placeholder="NEXORA PRO"
                className="w-full rounded-lg border border-[var(--nx-border)] bg-[var(--nx-surface-elevated)] px-3 py-2 font-mono text-xs text-[var(--nx-text)] focus:border-[var(--nx-accent)] focus:outline-none"
              />
            </div>

            {/* Save Preset */}
            <div className="flex items-center gap-2">
              <input
                type="text"
                value={presetName}
                onChange={(e) => setPresetName(e.target.value)}
                placeholder={lang === 'mn' ? 'Шинэ загварын нэр...' : 'Preset name...'}
                className="flex-1 rounded-lg border border-[var(--nx-border)] bg-[var(--nx-surface-elevated)] px-3 py-2 text-xs text-[var(--nx-text)] focus:border-[var(--nx-accent)] focus:outline-none"
              />
              <MagneticButton onClick={handleSavePreset} variant="secondary" className="rounded-lg px-3 py-2 text-xs">
                <Bookmark className="h-3.5 w-3.5" />
                <span>{t('save')}</span>
              </MagneticButton>
            </div>
          </div>

          <div className="flex items-center gap-2 pt-3 border-t border-[var(--nx-border)]">
            <MagneticButton
              onClick={handleSaveLoadout}
              disabled={saving}
              className="flex-1 rounded-xl px-4 py-2.5 text-xs"
            >
              <Check className="h-4 w-4" />
              <span>{t('applyLoadout')}</span>
            </MagneticButton>
            <MagneticButton
              variant="secondary"
              onClick={() => {
                setWearFloat(minFloatBound);
                setPatternSeed(1);
                setNameTag('');
                setSelectedCharmId(null);
              }}
              className="rounded-xl p-2.5"
              title={t('reset')}
              aria-label={t('reset')}
            >
              <RotateCcw className="h-4 w-4" />
            </MagneticButton>
          </div>
        </InteractiveCard>
      </div>

      {/* Equipped Loadout Strip for Active Side */}
      {sideLoadouts.length > 0 && (
        <InteractiveCard tilt={false} className="p-4 space-y-2.5">
          <div className="text-xs font-semibold text-[var(--nx-text)]">
            {side} {lang === 'mn' ? 'талын идэвхтэй тохиргоо' : 'Side Equipped Loadout'}
          </div>
          <div className="flex flex-wrap gap-2.5">
            {sideLoadouts.map((ld) => {
              const cos = hydratedCosmetics[ld.cosmeticId];
              if (!cos) return null;
              return (
                <button
                  key={ld.id || `${ld.side}-${ld.slot}`}
                  type="button"
                  onClick={() => {
                    selectCosmetic(cos);
                    setWearFloat(ld.wearFloat);
                    setPatternSeed(ld.patternSeed);
                    setStatTrak(ld.statTrak);
                    setNameTag(ld.nameTag);
                    setSelectedCharmId(ld.charmId);
                  }}
                  className="flex items-center gap-2.5 rounded-xl border border-white/10 bg-white/[0.03] px-3 py-2 text-left hover:border-[var(--nx-accent)]/60 transition-colors"
                >
                  {cos.imageUrl && (
                    <img
                      src={cos.imageUrl}
                      alt={cos.name}
                      referrerPolicy="no-referrer"
                      className="h-9 w-12 object-contain"
                    />
                  )}
                  <div>
                    <div className="text-[10px] font-mono text-[var(--nx-muted)]">{ld.slot}</div>
                    <div className="text-xs font-semibold text-[var(--nx-text)]">{cos.name}</div>
                  </div>
                </button>
              );
            })}
          </div>
        </InteractiveCard>
      )}

      {/* Recently Viewed Strip */}
      {recentItems.length > 0 && (
        <div className="space-y-2">
          <div className="flex items-center gap-1.5 text-xs font-semibold text-[var(--nx-muted)]">
            <History className="h-3.5 w-3.5" />
            <span>{lang === 'mn' ? 'Саяхан үзсэн' : 'Recently Inspected'}</span>
          </div>
          <div className="flex items-center gap-2 overflow-x-auto pb-1">
            {recentItems.map((ri) => (
              <button
                key={ri.id}
                type="button"
                onClick={() => selectCosmetic(ri)}
                className={`flex shrink-0 items-center gap-2 rounded-xl border px-2.5 py-1.5 text-left transition-colors ${
                  selected?.id === ri.id
                    ? 'border-[var(--nx-accent)] bg-[var(--nx-accent)]/10'
                    : 'border-white/10 bg-white/[0.03] hover:border-white/25'
                }`}
              >
                {ri.imageUrl && (
                  <img src={ri.imageUrl} alt={ri.name} referrerPolicy="no-referrer" className="h-7 w-9 object-contain" />
                )}
                <span className="max-w-[140px] truncate text-xs font-medium text-[var(--nx-text)]">{ri.name}</span>
              </button>
            ))}
          </div>
        </div>
      )}

      {/* Cosmetic Catalog Browser */}
      <div className="space-y-4">
        <div className="flex items-center gap-1 overflow-x-auto rounded-xl border border-[var(--nx-border)] bg-[var(--nx-surface-panel)] p-1.5">
          {STUDIO_CATEGORIES.map((cat) => {
            const active = category === cat;
            const count =
              cat === 'All'
                ? Object.values(categoryCounts).reduce((a, b) => a + b, 0)
                : categoryCounts[cat] || 0;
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
                    layoutId="skin-cat-pill"
                    transition={SPRING_SNAPPY}
                    className="absolute inset-0 rounded-lg bg-[var(--nx-accent)]"
                    aria-hidden="true"
                  />
                )}
                <span className="relative z-10">{cat}</span>
                <span className={`relative z-10 font-mono text-[10px] tabular-nums ${active ? 'text-white/85' : 'text-[var(--nx-muted)]'}`}>
                  {count}
                </span>
              </button>
            );
          })}
        </div>

        <div className="flex flex-wrap items-center justify-between gap-2">
          <div className="flex flex-wrap items-center gap-2">
            <select
              value={rarityFilter}
              onChange={(e) => {
                setRarityFilter(e.target.value);
                setPage(1);
              }}
              aria-label="Rarity Filter"
              className="rounded-lg border border-[var(--nx-border)] bg-[var(--nx-surface-panel)] px-3 py-2 text-xs text-[var(--nx-text)] focus:border-[var(--nx-accent)] focus:outline-none"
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
              className="max-w-[200px] rounded-lg border border-[var(--nx-border)] bg-[var(--nx-surface-panel)] px-3 py-2 text-xs text-[var(--nx-text)] focus:border-[var(--nx-accent)] focus:outline-none"
            >
              <option value="All">{lang === 'mn' ? 'Бүх цуглуулга' : 'All Collections'}</option>
              {collections.map((c) => (
                <option key={c.id} value={c.name}>
                  {c.name}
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
              className="rounded-lg border border-[var(--nx-border)] bg-[var(--nx-surface-panel)] px-3 py-2 text-xs text-[var(--nx-text)] focus:border-[var(--nx-accent)] focus:outline-none"
            >
              {WEAR_CONDITIONS.map((w) => (
                <option key={w} value={w}>
                  {w === 'All' ? (lang === 'mn' ? 'Бүх элэгдэл' : 'All Wears') : w}
                </option>
              ))}
            </select>

            <button
              type="button"
              onClick={() => {
                setFavoritesOnly((v) => !v);
                setPage(1);
              }}
              className={`inline-flex items-center gap-1.5 rounded-lg border px-3 py-2 text-xs font-semibold transition-colors ${
                favoritesOnly
                  ? 'border-[#F05252] bg-[#F05252]/15 text-[#F05252]'
                  : 'border-[var(--nx-border)] bg-[var(--nx-surface-panel)] text-[var(--nx-muted)] hover:text-[var(--nx-text)]'
              }`}
            >
              <Heart className={`h-3.5 w-3.5 ${favoritesOnly ? 'fill-[#F05252]' : ''}`} />
              <span>{lang === 'mn' ? `Дуртай (${favoriteIds.length})` : `Favorites (${favoriteIds.length})`}</span>
            </button>
          </div>

          <div className="relative">
            <Search className="absolute left-2.5 top-2.5 h-3.5 w-3.5 text-[var(--nx-muted)]" />
            <input
              value={searchInput}
              onChange={(e) => setSearchInput(e.target.value)}
              placeholder={lang === 'mn' ? 'Скин хайх...' : 'Search skins...'}
              className="w-56 rounded-lg border border-[var(--nx-border)] bg-[var(--nx-surface-panel)] pl-8 pr-3 py-2 text-xs text-[var(--nx-text)] placeholder:text-[var(--nx-muted)] focus:border-[var(--nx-accent)] focus:outline-none"
            />
          </div>
        </div>

        {loading ? (
          <div className="grid grid-cols-1 sm:grid-cols-2 md:grid-cols-3 lg:grid-cols-4 gap-4">
            {Array.from({ length: 8 }).map((_, i) => (
              <SkeletonBlock key={i} className="h-56 rounded-2xl" />
            ))}
          </div>
        ) : cosmetics.length === 0 ? (
          <InteractiveCard tilt={false} className="p-8 text-center text-sm text-[var(--nx-muted)]">
            {lang === 'mn' ? 'Тохирох скин олдсонгүй.' : 'No matching CS2 cosmetics found.'}
          </InteractiveCard>
        ) : (
          <>
            <div className="grid grid-cols-1 sm:grid-cols-2 md:grid-cols-3 lg:grid-cols-4 gap-4">
              {cosmetics.map((item, idx) => (
                <CosmeticCard
                  key={item.id}
                  item={item}
                  lang={lang}
                  mode="studio"
                  selected={selected?.id === item.id}
                  wishlisted={favoriteIds.includes(item.id)}
                  delay={idx * 0.015}
                  onSelect={selectCosmetic}
                  onToggleWishlist={toggleFavorite}
                />
              ))}
            </div>

            <div className="flex flex-wrap items-center justify-between gap-3 rounded-xl border border-[var(--nx-border)] bg-[var(--nx-surface-panel)] px-4 py-3 text-xs">
              <div className="font-mono text-[var(--nx-muted)] tabular-nums">
                {lang === 'mn'
                  ? `Нийт ${total.toLocaleString()} скинээс ${(page - 1) * 36 + 1}–${Math.min(page * 36, total)}`
                  : `Showing ${(page - 1) * 36 + 1}–${Math.min(page * 36, total)} of ${total.toLocaleString()} skins`}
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

        {presets.length > 0 && (
          <InteractiveCard tilt={false} className="p-4">
            <h3 className="font-display text-sm font-bold mb-3 text-[var(--nx-text)]">
              {lang === 'mn' ? 'Хадгалсан загварууд' : 'Saved Loadout Presets'}
            </h3>
            <div className="flex flex-wrap gap-2">
              {presets.map((p) => (
                <MagneticButton
                  key={p.id}
                  variant="secondary"
                  onClick={async () => {
                    const cid = p.config.cosmeticId;
                    if (cid) {
                      const localFound = hydratedCosmetics[cid] || cosmetics.find((c) => c.id === cid);
                      if (localFound) {
                        selectCosmetic(localFound);
                      } else {
                        const fetched = await apiFetch<{ cosmetic: CosmeticItem }>(`/api/cosmetics/${encodeURIComponent(cid)}`).catch(() => null);
                        if (fetched?.cosmetic) selectCosmetic(fetched.cosmetic);
                      }
                    }
                    if (typeof p.config.wearFloat === 'number') setWearFloat(p.config.wearFloat);
                    if (typeof p.config.patternSeed === 'number') setPatternSeed(p.config.patternSeed);
                    if (typeof p.config.nameTag === 'string') setNameTag(p.config.nameTag);
                    if (p.config.charmId !== undefined) setSelectedCharmId(p.config.charmId || null);
                  }}
                  className="rounded-lg px-3 py-1.5 text-xs"
                >
                  <span className="font-semibold">{p.name}</span>
                  <span className="ml-2 font-mono text-[var(--nx-muted)]">{p.shareCode}</span>
                </MagneticButton>
              ))}
            </div>
          </InteractiveCard>
        )}
      </div>
    </div>
  );
}
