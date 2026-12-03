import { useEffect, useRef } from 'react';
import { AnimatePresence, motion, useReducedMotion } from 'motion/react';
import {
  Bell,
  BellOff,
  Cpu,
  Eye,
  Languages,
  LayoutGrid,
  MousePointer2,
  Music2,
  Palette,
  Pause,
  Play,
  SkipBack,
  SkipForward,
  Sliders,
  Sparkles,
  Volume2,
  VolumeX,
  X,
} from 'lucide-react';
import { useNexora } from '../../context/NexoraContext';
import { useMusic } from '../../context/MusicContext';
import { NEXORA_THEMES } from '../../engine/themes';
import { LIQUID_GLASS_PRESETS } from '../../engine/liquidGlass';
import { SPRING_SNAPPY } from '../ui/MotionPrimitives';
import type { NavigationLayoutMode } from '../../types/nexora';

interface GlassControlCenterProps {
  open: boolean;
  onClose: () => void;
}

export function GlassControlCenter({ open, onClose }: GlassControlCenterProps) {
  const {
    lang,
    setLang,
    theme,
    setThemeId,
    bgSettings,
    updateBgSettings,
    glassSettings,
    updateGlassSettings,
    applyGlassPreset,
    user,
    apiFetch,
    refreshData,
    navigate,
    showToast,
  } = useNexora();

  const {
    currentTrack,
    isPlaying,
    togglePlay,
    nextTrack,
    prevTrack,
    settings: musicSettings,
    setVolume,
    toggleMute,
    togglePermanentlyDisabled,
  } = useMusic();

  const reduceMotion = useReducedMotion();
  const panelRef = useRef<HTMLDivElement>(null);

  useEffect(() => {
    if (!open) return;
    const onKey = (e: KeyboardEvent) => {
      if (e.key === 'Escape') onClose();
    };
    window.addEventListener('keydown', onKey);
    return () => window.removeEventListener('keydown', onKey);
  }, [open, onClose]);

  const toggleQuietMode = async () => {
    if (!user) {
      showToast(lang === 'mn' ? 'Мэдэгдэл тохируулахын тулд нэвтэрнэ үү' : 'Sign in to customize notification quiet mode');
      return;
    }
    try {
      await apiFetch('/api/notifications/preferences', {
        method: 'PUT',
        body: JSON.stringify({ quietMode: !user.quietMode }),
      });
      await refreshData();
      showToast(
        !user.quietMode
          ? lang === 'mn'
            ? 'Чимээгүй горим аслаа'
            : 'Quiet mode enabled'
          : lang === 'mn'
          ? 'Чимээгүй горим унтарлаа'
          : 'Quiet mode disabled'
      );
    } catch (err) {
      showToast((err as Error).message);
    }
  };

  const quickThemes = ['obsidian', 'aurora', 'ember', 'nebula', 'lagoon', 'bloodmoon']
    .map((id) => NEXORA_THEMES.find((t) => t.id === id))
    .filter((t): t is NonNullable<typeof t> => Boolean(t));

  return (
    <AnimatePresence>
      {open && (
        <motion.div
          initial={reduceMotion ? false : { opacity: 0 }}
          animate={{ opacity: 1 }}
          exit={reduceMotion ? undefined : { opacity: 0 }}
          transition={{ duration: 0.18 }}
          onClick={onClose}
          className="fixed inset-0 z-50 flex items-start justify-end bg-black/50 p-3 sm:p-5 pt-20 sm:pt-20"
        >
          <motion.div
            ref={panelRef}
            data-testid="glass-control-center"
            initial={reduceMotion ? false : { opacity: 0, y: -14, scale: 0.94 }}
            animate={{ opacity: 1, y: 0, scale: 1 }}
            exit={reduceMotion ? undefined : { opacity: 0, y: -10, scale: 0.95 }}
            transition={SPRING_SNAPPY}
            onClick={(e) => e.stopPropagation()}
            className="w-full max-w-[400px] max-h-[calc(100vh-100px)] overflow-y-auto rounded-[28px] border border-[var(--nx-border)] nx-glass-overlay nx-glass-rim p-4 text-[var(--nx-text)] shadow-[0_32px_90px_-18px_rgba(0,0,0,0.95)] space-y-3"
          >
            {/* Header */}
            <div className="flex items-center justify-between px-1">
              <div className="flex items-center gap-2">
                <Sliders className="h-4 w-4 text-[var(--nx-accent)]" />
                <h2 className="font-display text-sm font-bold tracking-tight">
                  {lang === 'mn' ? 'Удирдлагын Төв' : 'Control Center'}
                </h2>
              </div>
              <div className="flex items-center gap-1.5">
                <button
                  type="button"
                  onClick={() => {
                    onClose();
                    navigate('settings', 'appearance');
                  }}
                  className="rounded-full bg-white/10 px-2.5 py-1 text-[11px] font-semibold text-[var(--nx-accent)] hover:bg-white/18 transition-colors"
                >
                  {lang === 'mn' ? 'Бүх тохиргоо' : 'Customize'}
                </button>
                <button
                  type="button"
                  onClick={onClose}
                  className="rounded-full p-1.5 text-[var(--nx-muted)] hover:bg-white/10 hover:text-white transition-colors"
                  aria-label="Close Control Center"
                >
                  <X className="h-4 w-4" />
                </button>
              </div>
            </div>

            {/* Row 1: Music Playback & Volume Tile */}
            <div className="rounded-[22px] border border-[var(--nx-border)] nx-glass-elevated p-3.5 space-y-3">
              <div className="flex items-center justify-between gap-2">
                <div className="flex items-center gap-2.5 min-w-0">
                  <div className="flex h-9 w-9 items-center justify-center rounded-xl bg-[var(--nx-accent)]/20 text-[var(--nx-accent)] shrink-0">
                    <Music2 className="h-4 w-4" />
                  </div>
                  <div className="min-w-0">
                    <div className="truncate text-xs font-bold text-white">
                      {musicSettings.permanentlyDisabled
                        ? lang === 'mn'
                          ? 'Арын хөгжим хаалттай'
                          : 'Music Disabled'
                        : currentTrack?.title || 'NEXORA Audio'}
                    </div>
                    <div className="truncate text-[11px] text-[var(--nx-muted)]">
                      {currentTrack?.artist || 'NEXORA Ambient'}
                    </div>
                  </div>
                </div>
                <div className="flex items-center gap-1 shrink-0">
                  <button
                    type="button"
                    onClick={prevTrack}
                    className="flex h-8 w-8 items-center justify-center rounded-full bg-white/10 hover:bg-white/18 transition-colors"
                    aria-label="Previous"
                  >
                    <SkipBack className="h-3.5 w-3.5" />
                  </button>
                  <button
                    type="button"
                    onClick={musicSettings.permanentlyDisabled ? togglePermanentlyDisabled : togglePlay}
                    className="flex h-8 w-8 items-center justify-center rounded-full bg-[var(--nx-accent)] text-white hover:brightness-110 transition-all"
                    aria-label={isPlaying ? 'Pause' : 'Play'}
                  >
                    {isPlaying && !musicSettings.permanentlyDisabled ? (
                      <Pause className="h-3.5 w-3.5" />
                    ) : (
                      <Play className="h-3.5 w-3.5 ml-0.5" />
                    )}
                  </button>
                  <button
                    type="button"
                    onClick={nextTrack}
                    className="flex h-8 w-8 items-center justify-center rounded-full bg-white/10 hover:bg-white/18 transition-colors"
                    aria-label="Next"
                  >
                    <SkipForward className="h-3.5 w-3.5" />
                  </button>
                </div>
              </div>

              {/* Volume Pill Slider */}
              <div className="flex items-center gap-2.5">
                <button
                  type="button"
                  onClick={toggleMute}
                  className="text-[var(--nx-muted)] hover:text-white transition-colors shrink-0"
                  aria-label="Toggle mute"
                >
                  {musicSettings.muted ? <VolumeX className="h-4 w-4 text-[#F05252]" /> : <Volume2 className="h-4 w-4" />}
                </button>
                <input
                  type="range"
                  min={0}
                  max={100}
                  value={Math.round(musicSettings.volume * 100)}
                  onChange={(e) => setVolume(Number(e.target.value) / 100)}
                  className="h-2 flex-1 accent-[var(--nx-accent)] cursor-pointer rounded-full bg-white/15"
                  aria-label="Volume"
                />
                <span className="w-9 text-right font-mono text-[11px] tabular-nums text-[var(--nx-muted)]">
                  {Math.round(musicSettings.volume * 100)}%
                </span>
              </div>
            </div>

            {/* Row 2: Quick Pill Toggles Grid */}
            <div className="grid grid-cols-2 gap-2">
              <button
                type="button"
                onClick={() => updateBgSettings({ performanceMode: !bgSettings.performanceMode })}
                className={`flex items-center gap-2.5 rounded-2xl border p-2.5 text-left transition-all ${
                  bgSettings.performanceMode
                    ? 'border-[var(--nx-accent)]/60 bg-[var(--nx-accent)]/18 text-white'
                    : 'border-white/10 bg-white/[0.04] text-[var(--nx-muted)] hover:text-white'
                }`}
              >
                <Cpu className="h-4 w-4 shrink-0 text-[var(--nx-accent)]" />
                <div className="min-w-0">
                  <div className="text-[11px] font-bold truncate">
                    {lang === 'mn' ? 'Гүйцэтгэлийн горим' : 'Performance'}
                  </div>
                  <div className="text-[10px] opacity-80">
                    {bgSettings.performanceMode ? (lang === 'mn' ? 'Асаалттай' : 'On') : (lang === 'mn' ? 'Унтраалттай' : 'Off')}
                  </div>
                </div>
              </button>

              <button
                type="button"
                onClick={toggleQuietMode}
                className={`flex items-center gap-2.5 rounded-2xl border p-2.5 text-left transition-all ${
                  user?.quietMode
                    ? 'border-[#F2CB7B]/60 bg-[#F2CB7B]/16 text-white'
                    : 'border-white/10 bg-white/[0.04] text-[var(--nx-muted)] hover:text-white'
                }`}
              >
                {user?.quietMode ? (
                  <BellOff className="h-4 w-4 shrink-0 text-[#F2CB7B]" />
                ) : (
                  <Bell className="h-4 w-4 shrink-0 text-[var(--nx-accent)]" />
                )}
                <div className="min-w-0">
                  <div className="text-[11px] font-bold truncate">
                    {lang === 'mn' ? 'Мэдэгдэл' : 'Notifications'}
                  </div>
                  <div className="text-[10px] opacity-80">
                    {user?.quietMode ? (lang === 'mn' ? 'Чимээгүй' : 'Quiet') : (lang === 'mn' ? 'Идэвхтэй' : 'Active')}
                  </div>
                </div>
              </button>

              <button
                type="button"
                onClick={() => {
                  const next = !bgSettings.cursorReactive;
                  updateBgSettings({ cursorReactive: next });
                  updateGlassSettings({ cursorInteraction: next });
                }}
                className={`flex items-center gap-2.5 rounded-2xl border p-2.5 text-left transition-all ${
                  bgSettings.cursorReactive && glassSettings.cursorInteraction
                    ? 'border-[var(--nx-accent)]/60 bg-[var(--nx-accent)]/18 text-white'
                    : 'border-white/10 bg-white/[0.04] text-[var(--nx-muted)] hover:text-white'
                }`}
              >
                <MousePointer2 className="h-4 w-4 shrink-0 text-[var(--nx-accent)]" />
                <div className="min-w-0">
                  <div className="text-[11px] font-bold truncate">
                    {lang === 'mn' ? 'Курсор гэрэл' : 'Cursor Optics'}
                  </div>
                  <div className="text-[10px] opacity-80">
                    {bgSettings.cursorReactive ? (lang === 'mn' ? 'Идэвхтэй' : 'On') : (lang === 'mn' ? 'Хаалттай' : 'Off')}
                  </div>
                </div>
              </button>

              <button
                type="button"
                onClick={() =>
                  updateGlassSettings({
                    reducedMotionOverride:
                      glassSettings.reducedMotionOverride === 'reduce' ? 'system' : 'reduce',
                  })
                }
                className={`flex items-center gap-2.5 rounded-2xl border p-2.5 text-left transition-all ${
                  glassSettings.reducedMotionOverride === 'reduce'
                    ? 'border-[var(--nx-accent)]/60 bg-[var(--nx-accent)]/18 text-white'
                    : 'border-white/10 bg-white/[0.04] text-[var(--nx-muted)] hover:text-white'
                }`}
              >
                <Eye className="h-4 w-4 shrink-0 text-[var(--nx-accent)]" />
                <div className="min-w-0">
                  <div className="text-[11px] font-bold truncate">
                    {lang === 'mn' ? 'Бага хөдөлгөөн' : 'Reduced Motion'}
                  </div>
                  <div className="text-[10px] opacity-80">
                    {glassSettings.reducedMotionOverride === 'reduce'
                      ? lang === 'mn'
                        ? 'Идэвхтэй'
                        : 'Reduced'
                      : lang === 'mn'
                      ? 'Систем'
                      : 'System'}
                  </div>
                </div>
              </button>
            </div>

            {/* Row 3: Optical Sliders */}
            <div className="rounded-[22px] border border-[var(--nx-border)] nx-glass-elevated p-3.5 space-y-2.5">
              <div className="flex items-center justify-between text-[11px] font-semibold">
                <span className="flex items-center gap-1.5">
                  <Sparkles className="h-3.5 w-3.5 text-[var(--nx-accent)]" />
                  {lang === 'mn' ? 'Шилэн оптик & Дэвсгэр' : 'Glass & Backdrop'}
                </span>
                <button
                  type="button"
                  onClick={() => setLang(lang === 'mn' ? 'en' : 'mn')}
                  className="inline-flex items-center gap-1 rounded-full bg-white/10 px-2 py-0.5 text-[10px] font-bold text-white hover:bg-white/20"
                >
                  <Languages className="h-3 w-3 text-[var(--nx-accent)]" />
                  <span>{lang === 'mn' ? 'MN → EN' : 'EN → MN'}</span>
                </button>
              </div>

              <div className="space-y-2 text-[11px]">
                <label className="flex items-center justify-between gap-3">
                  <span className="text-[var(--nx-muted)] w-28 truncate">
                    {lang === 'mn' ? 'Тунгалагшил' : 'Glass Opacity'}
                  </span>
                  <input
                    type="range"
                    min={15}
                    max={95}
                    value={glassSettings.opacity}
                    onChange={(e) => updateGlassSettings({ opacity: Number(e.target.value) })}
                    className="h-1.5 flex-1 accent-[var(--nx-accent)] cursor-pointer"
                  />
                  <span className="w-9 text-right font-mono tabular-nums">{glassSettings.opacity}%</span>
                </label>

                <label className="flex items-center justify-between gap-3">
                  <span className="text-[var(--nx-muted)] w-28 truncate">
                    {lang === 'mn' ? 'Бүдгэрүүлэлт' : 'Backdrop Blur'}
                  </span>
                  <input
                    type="range"
                    min={0}
                    max={50}
                    value={glassSettings.blur}
                    onChange={(e) => updateGlassSettings({ blur: Number(e.target.value) })}
                    className="h-1.5 flex-1 accent-[var(--nx-accent)] cursor-pointer"
                  />
                  <span className="w-9 text-right font-mono tabular-nums">{glassSettings.blur}px</span>
                </label>

                <label className="flex items-center justify-between gap-3">
                  <span className="text-[var(--nx-muted)] w-28 truncate">
                    {lang === 'mn' ? 'Хөдөлгөөний хүч' : 'Animation Speed'}
                  </span>
                  <input
                    type="range"
                    min={30}
                    max={180}
                    value={Math.round(bgSettings.speed * 100)}
                    onChange={(e) => updateBgSettings({ speed: Number(e.target.value) / 100 })}
                    className="h-1.5 flex-1 accent-[var(--nx-accent)] cursor-pointer"
                  />
                  <span className="w-9 text-right font-mono tabular-nums">{bgSettings.speed.toFixed(1)}x</span>
                </label>

                <label className="flex items-center justify-between gap-3">
                  <span className="text-[var(--nx-muted)] w-28 truncate">
                    {lang === 'mn' ? 'Гэрэлтүүлэг' : 'BG Brightness'}
                  </span>
                  <input
                    type="range"
                    min={40}
                    max={150}
                    value={Math.round(bgSettings.brightness * 100)}
                    onChange={(e) => updateBgSettings({ brightness: Number(e.target.value) / 100 })}
                    className="h-1.5 flex-1 accent-[var(--nx-accent)] cursor-pointer"
                  />
                  <span className="w-9 text-right font-mono tabular-nums">
                    {Math.round(bgSettings.brightness * 100)}%
                  </span>
                </label>
              </div>
            </div>

            {/* Row 4: Glass Presets & Navigation Layout */}
            <div className="rounded-[22px] border border-[var(--nx-border)] nx-glass-elevated p-3.5 space-y-2.5">
              <div className="flex items-center justify-between text-[11px] font-semibold">
                <span>{lang === 'mn' ? 'Материалын загвар' : 'Glass Material'}</span>
                <span className="text-[var(--nx-accent)]">{glassSettings.preset}</span>
              </div>
              <div className="grid grid-cols-5 gap-1.5">
                {LIQUID_GLASS_PRESETS.map((p) => {
                  const active = glassSettings.preset === p.id;
                  return (
                    <button
                      key={p.id}
                      type="button"
                      onClick={() => applyGlassPreset(p.id)}
                      title={lang === 'mn' ? p.nameMn : p.name}
                      className={`flex flex-col items-center gap-1 rounded-xl border p-1.5 text-[10px] font-medium transition-all ${
                        active
                          ? 'border-[var(--nx-accent)] bg-[var(--nx-accent)]/20 text-white'
                          : 'border-white/10 bg-white/[0.03] text-[var(--nx-muted)] hover:text-white'
                      }`}
                    >
                      <span
                        className="h-4 w-4 rounded-full border border-white/25"
                        style={{ backgroundColor: p.previewTint }}
                      />
                      <span className="truncate w-full text-center">
                        {(lang === 'mn' ? p.nameMn : p.name).split(' ')[0]}
                      </span>
                    </button>
                  );
                })}
              </div>

              <div className="flex items-center justify-between gap-2 pt-1">
                <span className="flex items-center gap-1.5 text-[11px] font-semibold text-[var(--nx-muted)]">
                  <LayoutGrid className="h-3.5 w-3.5 text-[var(--nx-accent)]" />
                  {lang === 'mn' ? 'Десктоп Док' : 'Desktop Nav'}
                </span>
                <div className="flex items-center gap-1 rounded-full bg-white/8 p-0.5">
                  {(['sidebar', 'hybrid', 'dock'] as NavigationLayoutMode[]).map((mode) => (
                    <button
                      key={mode}
                      type="button"
                      onClick={() => updateGlassSettings({ navigationLayout: mode })}
                      className={`rounded-full px-2.5 py-1 text-[10px] font-semibold capitalize transition-colors ${
                        glassSettings.navigationLayout === mode
                          ? 'bg-[var(--nx-accent)] text-white'
                          : 'text-[var(--nx-muted)] hover:text-white'
                      }`}
                    >
                      {mode}
                    </button>
                  ))}
                </div>
              </div>

              <div className="flex items-center justify-between gap-2 pt-0.5">
                <span className="text-[11px] text-[var(--nx-muted)]">
                  {lang === 'mn' ? 'Док автоматаар нуух' : 'Dock Auto-Hide on Scroll'}
                </span>
                <button
                  type="button"
                  onClick={() => updateGlassSettings({ dockAutoHide: !glassSettings.dockAutoHide })}
                  className={`rounded-full px-2.5 py-0.5 text-[10px] font-semibold border transition-colors ${
                    glassSettings.dockAutoHide
                      ? 'border-[var(--nx-accent)]/60 bg-[var(--nx-accent)]/20 text-white'
                      : 'border-white/12 bg-white/[0.04] text-[var(--nx-muted)]'
                  }`}
                >
                  {glassSettings.dockAutoHide ? (lang === 'mn' ? 'Асаалттай' : 'On') : (lang === 'mn' ? 'Унтраалттай' : 'Off')}
                </button>
              </div>
            </div>

            {/* Row 5: Quick Theme Swatches */}
            <div className="rounded-[22px] border border-[var(--nx-border)] nx-glass-elevated p-3 space-y-2">
              <div className="flex items-center justify-between text-[11px] font-semibold">
                <span className="flex items-center gap-1.5">
                  <Palette className="h-3.5 w-3.5 text-[var(--nx-accent)]" />
                  {lang === 'mn' ? 'Хурдан сэдэв' : 'Quick Theme'}
                </span>
                <button
                  type="button"
                  onClick={() => {
                    onClose();
                    navigate('settings', 'themes');
                  }}
                  className="text-[10px] text-[var(--nx-accent)] hover:underline"
                >
                  {lang === 'mn' ? 'Бүгд (20)' : 'All 20 →'}
                </button>
              </div>
              <div className="grid grid-cols-6 gap-1.5">
                {quickThemes.map((th) => {
                  const active = theme.id === th.id;
                  return (
                    <button
                      key={th.id}
                      type="button"
                      onClick={() => setThemeId(th.id)}
                      title={lang === 'mn' ? th.nameMn : th.name}
                      className={`flex h-8 items-center justify-center rounded-xl border transition-transform hover:scale-105 ${
                        active ? 'border-white scale-105' : 'border-white/15 opacity-80 hover:opacity-100'
                      }`}
                      style={{
                        background: `linear-gradient(135deg, ${th.bgHex}, ${th.accentHex})`,
                      }}
                    />
                  );
                })}
              </div>
            </div>
          </motion.div>
        </motion.div>
      )}
    </AnimatePresence>
  );
}
