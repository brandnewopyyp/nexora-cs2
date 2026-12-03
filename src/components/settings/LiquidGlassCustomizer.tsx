import { useEffect, useState } from 'react';
import { motion, useReducedMotion } from 'motion/react';
import {
  Check,
  Dock,
  Eye,
  LayoutGrid,
  MousePointer2,
  PanelLeft,
  RotateCcw,
  Save,
  Sliders,
  Sparkles,
  Wifi,
} from 'lucide-react';
import { useNexora } from '../../context/NexoraContext';
import {
  clampLiquidGlassSettings,
  DEFAULT_LIQUID_GLASS_SETTINGS,
  getLiquidGlassPresetById,
  LIQUID_GLASS_PRESETS,
} from '../../engine/liquidGlass';
import { InteractiveCard, MagneticButton, SPRING_SNAPPY } from '../ui/MotionPrimitives';
import type { LiquidGlassPresetId, LiquidGlassSettings, NavigationLayoutMode } from '../../types/nexora';

const ACCENT_SWATCHES = [
  '#FF4655',
  '#38BDF8',
  '#8B5CF6',
  '#10B981',
  '#F59E0B',
  '#EC4899',
  '#E2E8F0',
];

export function LiquidGlassCustomizer() {
  const {
    lang,
    theme,
    glassSettings,
    updateGlassSettings,
    resetGlassSettings,
    showToast,
  } = useNexora();
  const reduceMotion = useReducedMotion();

  const [draft, setDraft] = useState<LiquidGlassSettings>(() =>
    clampLiquidGlassSettings(glassSettings)
  );
  const [liveSitePreview, setLiveSitePreview] = useState(false);

  useEffect(() => {
    if (!liveSitePreview) {
      setDraft(clampLiquidGlassSettings(glassSettings));
    }
  }, [glassSettings, liveSitePreview]);

  const hasChanges = JSON.stringify(draft) !== JSON.stringify(glassSettings);

  const patchDraft = (patch: Partial<LiquidGlassSettings>) => {
    const next = clampLiquidGlassSettings({ ...draft, ...patch });
    setDraft(next);
    if (liveSitePreview) {
      updateGlassSettings(next);
    }
  };

  const selectPreset = (presetId: LiquidGlassPresetId) => {
    const preset = getLiquidGlassPresetById(presetId);
    patchDraft({
      preset: preset.id,
      ...preset.settings,
    });
  };

  const handleSave = () => {
    updateGlassSettings(draft);
    setLiveSitePreview(false);
    showToast(
      lang === 'mn'
        ? 'Шингэн шилэн харагдацын тохиргоо хадгалагдлаа'
        : 'Liquid Glass appearance saved'
    );
  };

  const handleRevert = () => {
    setDraft(clampLiquidGlassSettings(glassSettings));
    setLiveSitePreview(false);
  };

  const handleResetDefault = () => {
    setDraft(DEFAULT_LIQUID_GLASS_SETTINGS);
    resetGlassSettings();
    setLiveSitePreview(false);
    showToast(
      lang === 'mn'
        ? 'Анхны Obsidian Glass тохиргоо сэргээгдлээ'
        : 'Reset to default Obsidian Glass'
    );
  };

  const previewAccent = draft.accentColorOverride || theme.accentHex;
  const previewBorderAlpha = (0.03 + (draft.borderBrightness / 100) * 0.30).toFixed(3);
  const previewSpecularAlpha = (0.04 + (draft.reflection / 100) * 0.22).toFixed(3);
  const previewPanelBg = theme.isLight
    ? `color-mix(in srgb, #ffffff ${draft.opacity}%, rgba(255,255,255,0.22))`
    : `color-mix(in srgb, #111318 ${draft.opacity}%, rgba(8,9,13,0.16))`;

  return (
    <div className="space-y-6">
      {/* Header & Action Strip */}
      <InteractiveCard tilt={false} className="p-5 sm:p-6 space-y-5">
        <div className="flex flex-wrap items-start justify-between gap-4">
          <div>
            <div className="inline-flex items-center gap-2 text-[11px] font-semibold uppercase tracking-[0.14em] text-[var(--nx-accent)]">
              <Sparkles className="h-3.5 w-3.5" />
              <span>{lang === 'mn' ? 'Шингэн Шилэн Хөдөлгүүр V7' : 'Liquid Glass Optical Studio'}</span>
            </div>
            <h2 className="mt-1 font-display text-xl font-bold text-[var(--nx-text)]">
              {lang === 'mn' ? 'Шилэн Интерфейсийн Тохиргоо' : 'Glass Appearance & Layout'}
            </h2>
            <p className="mt-1 text-xs text-[var(--nx-muted)]">
              {lang === 'mn'
                ? 'Тунгалагшил, сарнилт, гэрлийн хугарал, ирмэгийн гэрэл болон навигацийн бүтцийг бодит хугацаанд туршиж хадгална уу.'
                : 'Tune optical transmission, backdrop blur, refraction, specular edges, and OS navigation mode with live preview.'}
            </p>
          </div>

          <div className="flex flex-wrap items-center gap-2">
            <button
              type="button"
              onClick={() => {
                const nextLive = !liveSitePreview;
                setLiveSitePreview(nextLive);
                if (nextLive) {
                  updateGlassSettings(draft);
                }
              }}
              className={`inline-flex items-center gap-1.5 rounded-xl border px-3 py-2 text-xs font-medium transition-colors ${
                liveSitePreview
                  ? 'border-[var(--nx-accent)] bg-[var(--nx-accent)]/18 text-white'
                  : 'border-[var(--nx-border)] bg-[var(--nx-surface-elevated)] text-[var(--nx-muted)] hover:text-white'
              }`}
            >
              <Eye className="h-3.5 w-3.5 text-[var(--nx-accent)]" />
              <span>{lang === 'mn' ? 'Шууд турших' : 'Live Preview'}</span>
            </button>

            {hasChanges && (
              <MagneticButton
                variant="ghost"
                onClick={handleRevert}
                className="rounded-xl px-3 py-2 text-xs"
              >
                <span>{lang === 'mn' ? 'Буцаах' : 'Revert'}</span>
              </MagneticButton>
            )}

            <MagneticButton
              variant="ghost"
              onClick={handleResetDefault}
              className="rounded-xl px-3 py-2 text-xs"
            >
              <RotateCcw className="h-3.5 w-3.5" />
              <span>{lang === 'mn' ? 'Анхны төлөв' : 'Reset'}</span>
            </MagneticButton>

            <MagneticButton
              variant="primary"
              onClick={handleSave}
              data-testid="glass-save-btn"
              className="rounded-xl px-4 py-2 text-xs"
            >
              <Save className="h-3.5 w-3.5" />
              <span>{lang === 'mn' ? 'Хадгалах' : 'Save Changes'}</span>
            </MagneticButton>
          </div>
        </div>

        {/* Real-Time Interactive Optical Preview Stage */}
        <div
          data-testid="glass-preview-stage"
          className="relative overflow-hidden border p-4 sm:p-6 transition-all"
          style={{
            borderRadius: `${Math.min(32, draft.cornerRadius + 4)}px`,
            borderColor: `rgba(255,255,255,${previewBorderAlpha})`,
            background: `radial-gradient(110% 90% at 15% 15%, color-mix(in srgb, ${previewAccent} 16%, transparent), transparent 55%), radial-gradient(90% 90% at 85% 80%, color-mix(in srgb, ${theme.accent2Hex} 12%, transparent), transparent 60%), linear-gradient(135deg, ${theme.bgHex} 0%, ${theme.surface2Hex} 50%, ${theme.bgHex} 100%)`,
          }}
        >
          {/* Animated silk ribbon accent behind preview panes */}
          <motion.div
            aria-hidden="true"
            animate={
              reduceMotion || draft.reducedMotionOverride === 'reduce'
                ? undefined
                : { x: [-12, 14, -12], y: [-6, 8, -6] }
            }
            transition={{ duration: 8 / draft.animationSpeed, repeat: Infinity, ease: 'easeInOut' }}
            className="pointer-events-none absolute -top-12 left-1/4 h-44 w-72 rounded-full blur-2xl opacity-35"
            style={{ background: `linear-gradient(135deg, ${previewAccent}, ${theme.accent2Hex})` }}
          />

          <div className="relative z-10 space-y-4">
            {/* Preview Floating Top Pill */}
            <div
              className="flex items-center justify-between gap-3 border px-4 py-2.5 transition-all"
              style={{
                borderRadius: `${draft.cornerRadius}px`,
                backgroundColor: previewPanelBg,
                backdropFilter: `blur(${draft.blur}px) saturate(160%)`,
                WebkitBackdropFilter: `blur(${draft.blur}px) saturate(160%)`,
                borderColor: `rgba(255,255,255,${previewBorderAlpha})`,
                boxShadow: `inset 0 1px 0 rgba(255,255,255,${previewSpecularAlpha}), 0 18px 42px -18px rgba(0,0,0,0.8)`,
              }}
            >
              <div className="flex items-center gap-2">
                <span className="h-2.5 w-2.5 rounded-full" style={{ backgroundColor: previewAccent }} />
                <span className="text-xs font-bold text-[var(--nx-text)]">NEXORA Glass Bar</span>
              </div>
              <div
                className="flex items-center gap-1.5 rounded-full border px-2.5 py-1 text-[10px] font-medium"
                style={{
                  borderColor: `rgba(255,255,255,${previewBorderAlpha})`,
                  backgroundColor: `color-mix(in srgb, ${previewAccent} 18%, rgba(0,0,0,0.28))`,
                }}
              >
                <Wifi className="h-3 w-3 text-[#59D98E]" />
                <span className="text-[var(--nx-text)]">Dynamic Island · {draft.preset}</span>
              </div>
              <span
                className="rounded-full px-3 py-1 text-[10px] font-semibold text-white"
                style={{ backgroundColor: previewAccent }}
              >
                Quick Play
              </span>
            </div>

            {/* Preview Cards Row */}
            <div className="grid grid-cols-1 sm:grid-cols-3 gap-3">
              {[
                {
                  title: lang === 'mn' ? 'Тунгалаг байдал' : 'Transmission',
                  value: `${draft.opacity}%`,
                  sub: `${draft.blur}px blur`,
                },
                {
                  title: lang === 'mn' ? 'Хугарал ба Ойлт' : 'Refraction / Sheen',
                  value: `${draft.refraction}% / ${draft.reflection}%`,
                  sub: `Radius ${draft.cornerRadius}px`,
                },
                {
                  title: lang === 'mn' ? 'Навигацийн Горим' : 'Navigation Shell',
                  value: draft.navigationLayout.toUpperCase(),
                  sub: `${draft.animationSpeed}x motion`,
                },
              ].map((tile) => (
                <div
                  key={tile.title}
                  className="border p-3.5 transition-all"
                  style={{
                    borderRadius: `${draft.cornerRadius}px`,
                    backgroundColor: previewPanelBg,
                    backdropFilter: `blur(${draft.blur}px) saturate(165%)`,
                    WebkitBackdropFilter: `blur(${draft.blur}px) saturate(165%)`,
                    borderColor: `rgba(255,255,255,${previewBorderAlpha})`,
                    boxShadow: `inset 0 1px 0 rgba(255,255,255,${previewSpecularAlpha}), 0 16px 36px -18px rgba(0,0,0,0.75)`,
                  }}
                >
                  <div className="text-[11px] text-[var(--nx-muted)]">{tile.title}</div>
                  <div className="mt-1 font-mono text-sm font-bold" style={{ color: previewAccent }}>
                    {tile.value}
                  </div>
                  <div className="mt-0.5 text-[10px] text-[var(--nx-muted)]">{tile.sub}</div>
                </div>
              ))}
            </div>
          </div>
        </div>
      </InteractiveCard>

      {/* 5 Liquid Glass Presets */}
      <InteractiveCard tilt={false} className="p-5 sm:p-6 space-y-4">
        <div className="flex items-center justify-between gap-2">
          <h3 className="font-display text-base font-bold text-[var(--nx-text)]">
            {lang === 'mn' ? 'Шилэн Материалын Загварууд (5)' : 'Glass Material Presets'}
          </h3>
          <span className="font-mono text-xs text-[var(--nx-accent)] capitalize">{draft.preset}</span>
        </div>

        <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-5 gap-3">
          {LIQUID_GLASS_PRESETS.map((preset) => {
            const active = draft.preset === preset.id;
            return (
              <button
                key={preset.id}
                type="button"
                data-testid={`glass-preset-${preset.id}`}
                onClick={() => selectPreset(preset.id)}
                className={`group relative overflow-hidden rounded-2xl border p-3.5 text-left transition-all ${
                  active
                    ? 'border-[var(--nx-accent)] bg-[var(--nx-accent)]/14 ring-1 ring-[var(--nx-accent)]/50'
                    : 'border-[var(--nx-border)] bg-[var(--nx-surface-elevated)] hover:border-white/25'
                }`}
              >
                <div className="flex items-center justify-between gap-2">
                  <span
                    className="h-7 w-7 rounded-xl border border-white/25 shadow-inner"
                    style={{
                      background: `linear-gradient(135deg, ${preset.previewTint}, rgba(255,255,255,0.12))`,
                      backdropFilter: `blur(${Math.min(14, preset.settings.blur)}px)`,
                    }}
                  />
                  {active && (
                    <span className="flex h-5 w-5 items-center justify-center rounded-full bg-[var(--nx-accent)] text-white">
                      <Check className="h-3 w-3" />
                    </span>
                  )}
                </div>
                <div className="mt-3 text-xs font-bold text-[var(--nx-text)]">
                  {lang === 'mn' ? preset.nameMn : preset.name}
                </div>
                <p className="mt-1 line-clamp-2 text-[11px] leading-relaxed text-[var(--nx-muted)]">
                  {lang === 'mn' ? preset.descriptionMn : preset.description}
                </p>
                <div className="mt-2 font-mono text-[10px] text-[var(--nx-muted)] tabular-nums">
                  {preset.settings.opacity}% · {preset.settings.blur}px
                </div>
              </button>
            );
          })}
        </div>
      </InteractiveCard>

      {/* Optical Sliders & Navigation Layout */}
      <div className="grid grid-cols-1 xl:grid-cols-12 gap-5">
        <InteractiveCard tilt={false} className="xl:col-span-7 p-5 sm:p-6 space-y-5">
          <div className="flex items-center gap-2">
            <Sliders className="h-4 w-4 text-[var(--nx-accent)]" />
            <h3 className="font-display text-base font-bold text-[var(--nx-text)]">
              {lang === 'mn' ? 'Оптик ба Хэлбэржүүлэлтийн Нарийвчлал' : 'Optical & Surface Controls'}
            </h3>
          </div>

          <div className="grid grid-cols-1 sm:grid-cols-2 gap-4 text-xs">
            <label className="space-y-1.5">
              <div className="flex justify-between">
                <span className="text-[var(--nx-muted)]">{lang === 'mn' ? 'Шилний тунгалагшил' : 'Glass Opacity'}</span>
                <span className="font-mono text-[var(--nx-text)] tabular-nums">{draft.opacity}%</span>
              </div>
              <input
                type="range"
                min={15}
                max={95}
                step={1}
                value={draft.opacity}
                onChange={(e) => patchDraft({ opacity: Number(e.target.value) })}
                className="w-full accent-[var(--nx-accent)] cursor-pointer"
              />
            </label>

            <label className="space-y-1.5">
              <div className="flex justify-between">
                <span className="text-[var(--nx-muted)]">{lang === 'mn' ? 'Сарнилтын хүч (Blur)' : 'Backdrop Blur Strength'}</span>
                <span className="font-mono text-[var(--nx-text)] tabular-nums">{draft.blur}px</span>
              </div>
              <input
                type="range"
                min={0}
                max={50}
                step={1}
                value={draft.blur}
                onChange={(e) => patchDraft({ blur: Number(e.target.value) })}
                className="w-full accent-[var(--nx-accent)] cursor-pointer"
              />
            </label>

            <label className="space-y-1.5">
              <div className="flex justify-between">
                <span className="text-[var(--nx-muted)]">{lang === 'mn' ? 'Гэрлийн хугарал' : 'Refraction Intensity'}</span>
                <span className="font-mono text-[var(--nx-text)] tabular-nums">{draft.refraction}%</span>
              </div>
              <input
                type="range"
                min={0}
                max={100}
                step={2}
                value={draft.refraction}
                onChange={(e) => patchDraft({ refraction: Number(e.target.value) })}
                className="w-full accent-[var(--nx-accent)] cursor-pointer"
              />
            </label>

            <label className="space-y-1.5">
              <div className="flex justify-between">
                <span className="text-[var(--nx-muted)]">{lang === 'mn' ? 'Ирмэгийн ойлт' : 'Edge Reflection Strength'}</span>
                <span className="font-mono text-[var(--nx-text)] tabular-nums">{draft.reflection}%</span>
              </div>
              <input
                type="range"
                min={0}
                max={100}
                step={2}
                value={draft.reflection}
                onChange={(e) => patchDraft({ reflection: Number(e.target.value) })}
                className="w-full accent-[var(--nx-accent)] cursor-pointer"
              />
            </label>

            <label className="space-y-1.5">
              <div className="flex justify-between">
                <span className="text-[var(--nx-muted)]">{lang === 'mn' ? 'Хүрээний тодрол' : 'Border Brightness'}</span>
                <span className="font-mono text-[var(--nx-text)] tabular-nums">{draft.borderBrightness}%</span>
              </div>
              <input
                type="range"
                min={0}
                max={100}
                step={2}
                value={draft.borderBrightness}
                onChange={(e) => patchDraft({ borderBrightness: Number(e.target.value) })}
                className="w-full accent-[var(--nx-accent)] cursor-pointer"
              />
            </label>

            <label className="space-y-1.5">
              <div className="flex justify-between">
                <span className="text-[var(--nx-muted)]">{lang === 'mn' ? 'Булангийн муруйлт' : 'Corner Radius'}</span>
                <span className="font-mono text-[var(--nx-text)] tabular-nums">{draft.cornerRadius}px</span>
              </div>
              <input
                type="range"
                min={12}
                max={32}
                step={1}
                value={draft.cornerRadius}
                onChange={(e) => patchDraft({ cornerRadius: Number(e.target.value) })}
                className="w-full accent-[var(--nx-accent)] cursor-pointer"
              />
            </label>

            <label className="space-y-1.5 sm:col-span-2">
              <div className="flex justify-between">
                <span className="text-[var(--nx-muted)]">{lang === 'mn' ? 'Хөдөлгөөний хурд' : 'Animation Speed'}</span>
                <span className="font-mono text-[var(--nx-text)] tabular-nums">{draft.animationSpeed.toFixed(1)}x</span>
              </div>
              <input
                type="range"
                min={0.5}
                max={1.6}
                step={0.1}
                value={draft.animationSpeed}
                onChange={(e) => patchDraft({ animationSpeed: Number(e.target.value) })}
                className="w-full accent-[var(--nx-accent)] cursor-pointer"
              />
            </label>
          </div>
        </InteractiveCard>

        {/* Accent Tint + Navigation Mode + Motion Toggles */}
        <InteractiveCard tilt={false} className="xl:col-span-5 p-5 sm:p-6 space-y-5">
          <div className="space-y-2.5">
            <div className="flex items-center justify-between text-xs">
              <span className="font-semibold text-[var(--nx-text)]">
                {lang === 'mn' ? 'Акцент Өнгөний Туяа' : 'Accent Color Tint'}
              </span>
              {draft.accentColorOverride && (
                <button
                  type="button"
                  onClick={() => patchDraft({ accentColorOverride: null })}
                  className="text-[11px] text-[var(--nx-accent)] hover:underline"
                >
                  {lang === 'mn' ? 'Сэдвийн өнгө ашиглах' : 'Use theme accent'}
                </button>
              )}
            </div>
            <div className="flex flex-wrap items-center gap-2">
              {ACCENT_SWATCHES.map((hex) => {
                const selected = draft.accentColorOverride?.toUpperCase() === hex.toUpperCase();
                return (
                  <button
                    key={hex}
                    type="button"
                    onClick={() => patchDraft({ accentColorOverride: hex })}
                    aria-label={`Set accent ${hex}`}
                    className={`h-7 w-7 rounded-full border transition-transform hover:scale-110 ${
                      selected ? 'ring-2 ring-white ring-offset-2 ring-offset-black' : 'border-white/25'
                    }`}
                    style={{ backgroundColor: hex }}
                  />
                );
              })}
              <input
                type="color"
                value={draft.accentColorOverride || theme.accentHex}
                onChange={(e) => patchDraft({ accentColorOverride: e.target.value })}
                aria-label="Custom accent color"
                className="h-7 w-9 cursor-pointer rounded-lg border border-white/20 bg-transparent p-0.5"
              />
            </div>
          </div>

          <div className="space-y-2">
            <div className="text-xs font-semibold text-[var(--nx-text)]">
              {lang === 'mn' ? 'Десктоп Навигацийн Бүтэц' : 'Desktop Navigation Layout'}
            </div>
            <div className="grid grid-cols-3 gap-2">
              {(
                [
                  { id: 'sidebar', label: lang === 'mn' ? 'Хажуу' : 'Sidebar', icon: PanelLeft },
                  { id: 'hybrid', label: lang === 'mn' ? 'Хосолсон' : 'Hybrid', icon: LayoutGrid },
                  { id: 'dock', label: 'Dock', icon: Dock },
                ] as Array<{ id: NavigationLayoutMode; label: string; icon: typeof Dock }>
              ).map((opt) => {
                const Icon = opt.icon;
                const active = draft.navigationLayout === opt.id;
                return (
                  <button
                    key={opt.id}
                    type="button"
                    onClick={() => patchDraft({ navigationLayout: opt.id })}
                    className={`relative flex flex-col items-center gap-1 rounded-xl border py-2.5 text-xs font-semibold transition-colors ${
                      active
                        ? 'border-[var(--nx-accent)] bg-[var(--nx-accent)]/18 text-white'
                        : 'border-[var(--nx-border)] bg-[var(--nx-surface-elevated)] text-[var(--nx-muted)] hover:text-white'
                    }`}
                  >
                    {active && (
                      <motion.span
                        layoutId="glass-nav-layout-pill"
                        transition={SPRING_SNAPPY}
                        className="absolute inset-0 rounded-xl border border-[var(--nx-accent)]/50"
                        aria-hidden="true"
                      />
                    )}
                    <Icon className="relative z-10 h-4 w-4 text-[var(--nx-accent)]" />
                    <span className="relative z-10">{opt.label}</span>
                  </button>
                );
              })}
            </div>
          </div>

          <div className="space-y-2.5 text-xs">
            <label className="flex items-center justify-between rounded-xl border border-[var(--nx-border)] bg-[var(--nx-surface-elevated)] px-3.5 py-2.5 cursor-pointer">
              <span className="flex items-center gap-2 font-medium text-[var(--nx-text)]">
                <MousePointer2 className="h-3.5 w-3.5 text-[var(--nx-accent)]" />
                {lang === 'mn' ? 'Курсорын гэрлийн тусгал' : 'Cursor-Reactive Specular Lighting'}
              </span>
              <input
                type="checkbox"
                checked={draft.cursorInteraction}
                onChange={(e) => patchDraft({ cursorInteraction: e.target.checked })}
                className="accent-[var(--nx-accent)]"
              />
            </label>

            <label className="flex items-center justify-between rounded-xl border border-[var(--nx-border)] bg-[var(--nx-surface-elevated)] px-3.5 py-2.5 cursor-pointer">
              <span className="font-medium text-[var(--nx-text)]">
                {lang === 'mn' ? 'Доод Dock гүйлгэхэд нуух' : 'Auto-Hide Bottom Dock on Scroll'}
              </span>
              <input
                type="checkbox"
                checked={draft.dockAutoHide}
                onChange={(e) => patchDraft({ dockAutoHide: e.target.checked })}
                className="accent-[var(--nx-accent)]"
              />
            </label>

            <label className="flex items-center justify-between rounded-xl border border-[var(--nx-border)] bg-[var(--nx-surface-elevated)] px-3.5 py-2.5 cursor-pointer">
              <span className="font-medium text-[var(--nx-text)]">
                {lang === 'mn' ? 'Хөдөлгөөн багасгах (Reduced Motion)' : 'Force Reduced Motion'}
              </span>
              <input
                type="checkbox"
                checked={draft.reducedMotionOverride === 'reduce'}
                onChange={(e) =>
                  patchDraft({ reducedMotionOverride: e.target.checked ? 'reduce' : 'system' })
                }
                className="accent-[var(--nx-accent)]"
              />
            </label>
          </div>
        </InteractiveCard>
      </div>
    </div>
  );
}
