import type { LiquidGlassPresetId, LiquidGlassSettings, ThemeDefinition } from '../types/nexora';

export interface LiquidGlassPresetDefinition {
  id: LiquidGlassPresetId;
  name: string;
  nameMn: string;
  description: string;
  descriptionMn: string;
  previewTint: string;
  settings: Pick<
    LiquidGlassSettings,
    'opacity' | 'blur' | 'refraction' | 'reflection' | 'borderBrightness' | 'cornerRadius'
  >;
}

export const LIQUID_GLASS_PRESETS: LiquidGlassPresetDefinition[] = [
  {
    id: 'clear',
    name: 'Clear Glass',
    nameMn: 'Тунгалаг Шил',
    description: 'Ultra-translucent optical pane revealing live WebGL silk folds beneath.',
    descriptionMn: 'Арын WebGL хөдөлгөөнийг тод нэвт харуулах өндөр тунгалаг шилэн гадаргуу.',
    previewTint: 'rgba(124, 92, 255, 0.24)',
    settings: {
      opacity: 22,
      blur: 18,
      refraction: 44,
      reflection: 62,
      borderBrightness: 34,
      cornerRadius: 24,
    },
  },
  {
    id: 'frosted',
    name: 'Frosted Glass',
    nameMn: 'Цантатсан Шил',
    description: 'Soft diffused Apple iOS frost with balanced optical refraction.',
    descriptionMn: 'Зөөлөн цанталттай, тэнцвэртэй гэрлийн ойлт бүхий iOS хэв маягийн шил.',
    previewTint: 'rgba(167, 139, 250, 0.28)',
    settings: {
      opacity: 48,
      blur: 32,
      refraction: 36,
      reflection: 54,
      borderBrightness: 32,
      cornerRadius: 24,
    },
  },
  {
    id: 'obsidian',
    name: 'Obsidian Glass',
    nameMn: 'Обсидиан Шил',
    description: 'Signature V7.1 35% optical obsidian crystal with subtle chromatic edge refraction.',
    descriptionMn: 'NEXORA-ийн үндсэн 35% тунгалагшилтай, призм ирмэгийн хугаралттай обсидиан шил.',
    previewTint: 'rgba(56, 189, 248, 0.30)',
    settings: {
      opacity: 35,
      blur: 24,
      refraction: 34,
      reflection: 52,
      borderBrightness: 30,
      cornerRadius: 24,
    },
  },
  {
    id: 'crystal',
    name: 'Crystal Glass',
    nameMn: 'Болор Шил',
    description: 'Luminous prismatic edge dispersion with liquid specular sheen.',
    descriptionMn: 'Призм ирмэгийн солонгорсон тусгал болон шингэн гэрлийн ойлттой болор шил.',
    previewTint: 'rgba(56, 189, 248, 0.42)',
    settings: {
      opacity: 28,
      blur: 22,
      refraction: 68,
      reflection: 74,
      borderBrightness: 45,
      cornerRadius: 26,
    },
  },
  {
    id: 'midnight',
    name: 'Midnight Glass',
    nameMn: 'Шөнийн Шил',
    description: 'Low-glare deep tinted midnight glass tuned for competitive clarity.',
    descriptionMn: 'Өрсөлдөөнт тоглолтод зориулсан бага гялбаатай гүн шөнийн шил.',
    previewTint: 'rgba(15, 23, 42, 0.68)',
    settings: {
      opacity: 62,
      blur: 20,
      refraction: 20,
      reflection: 34,
      borderBrightness: 24,
      cornerRadius: 20,
    },
  },
];

export const DEFAULT_LIQUID_GLASS_SETTINGS: LiquidGlassSettings = {
  preset: 'obsidian',
  opacity: 35,
  blur: 24,
  refraction: 34,
  reflection: 52,
  borderBrightness: 30,
  cornerRadius: 24,
  accentColorOverride: null,
  animationSpeed: 1.0,
  cursorInteraction: true,
  navigationLayout: 'hybrid',
  dockAutoHide: true,
  reducedMotionOverride: 'system',
};

export function clampLiquidGlassSettings(input?: Partial<LiquidGlassSettings> | null): LiquidGlassSettings {
  const base = { ...DEFAULT_LIQUID_GLASS_SETTINGS, ...(input || {}) };
  const clamp = (v: number, min: number, max: number) => Math.min(max, Math.max(min, Number.isFinite(v) ? v : min));
  const validPreset = LIQUID_GLASS_PRESETS.some((p) => p.id === base.preset) ? base.preset : 'obsidian';
  const validNav = base.navigationLayout === 'sidebar' || base.navigationLayout === 'dock' || base.navigationLayout === 'hybrid'
    ? base.navigationLayout
    : 'hybrid';

  return {
    preset: validPreset,
    opacity: Math.round(clamp(base.opacity, 15, 95)),
    blur: Math.round(clamp(base.blur, 0, 50)),
    refraction: Math.round(clamp(base.refraction, 0, 100)),
    reflection: Math.round(clamp(base.reflection, 0, 100)),
    borderBrightness: Math.round(clamp(base.borderBrightness, 0, 100)),
    cornerRadius: Math.round(clamp(base.cornerRadius, 12, 32)),
    accentColorOverride:
      typeof base.accentColorOverride === 'string' && /^#[0-9A-Fa-f]{6}$/.test(base.accentColorOverride)
        ? base.accentColorOverride
        : null,
    animationSpeed: Number(clamp(base.animationSpeed, 0.5, 1.6).toFixed(2)),
    cursorInteraction: Boolean(base.cursorInteraction),
    navigationLayout: validNav,
    dockAutoHide: Boolean(base.dockAutoHide),
    reducedMotionOverride: base.reducedMotionOverride === 'reduce' ? 'reduce' : 'system',
  };
}

export function getLiquidGlassPresetById(id: LiquidGlassPresetId | string): LiquidGlassPresetDefinition {
  return LIQUID_GLASS_PRESETS.find((p) => p.id === id) || LIQUID_GLASS_PRESETS[2]; // Obsidian default
}

export function applyLiquidGlassCssVariables(
  rawGlass: LiquidGlassSettings,
  theme: ThemeDefinition,
  options?: { performanceMode?: boolean; reducedMotion?: boolean }
) {
  if (typeof document === 'undefined') return;
  const glass = clampLiquidGlassSettings(rawGlass);
  const root = document.documentElement;
  const lowPower = Boolean(options?.performanceMode);
  const reducedMotion = Boolean(options?.reducedMotion) || glass.reducedMotionOverride === 'reduce';

  const effectiveBlur = lowPower ? Math.min(glass.blur, 10) : glass.blur;
  // Floating nav / dock / interactive chrome use translucent optical glass (default 35%)
  const chromePct = Math.min(72, Math.max(18, glass.opacity));
  const elevatedPct = Math.min(84, Math.max(54, glass.opacity + 26));
  const overlayPct = Math.min(92, Math.max(72, glass.opacity + 42));

  const accentHex = glass.accentColorOverride || theme.accentHex;
  // Subtle hairline borders on dark neutral surfaces (default borderBrightness = 30 -> 0.085)
  const borderAlpha = theme.isLight
    ? (0.06 + (glass.borderBrightness / 100) * 0.20).toFixed(3)
    : (0.04 + (glass.borderBrightness / 100) * 0.15).toFixed(3);
  const specularAlpha = theme.isLight
    ? (0.35 + (glass.reflection / 100) * 0.45).toFixed(3)
    : (0.04 + (glass.reflection / 100) * 0.16).toFixed(3);
  const sheenAlpha = (0.012 + (glass.reflection / 100) * 0.048).toFixed(3);
  const refractionStrength = reducedMotion || lowPower ? 0 : glass.refraction;

  root.style.setProperty('--nx-accent', accentHex);
  root.style.setProperty('--lg-opacity', `${chromePct}%`);
  root.style.setProperty('--lg-blur', `${effectiveBlur}px`);
  root.style.setProperty('--lg-blur-chrome', `${effectiveBlur}px`);
  root.style.setProperty('--lg-blur-overlay', `${Math.min(50, effectiveBlur + 6)}px`);
  root.style.setProperty('--lg-refraction', `${refractionStrength}`);
  root.style.setProperty('--lg-reflection', `${(glass.reflection / 100).toFixed(2)}`);
  root.style.setProperty('--lg-sheen-alpha', sheenAlpha);
  root.style.setProperty('--lg-radius', `${glass.cornerRadius}px`);
  root.style.setProperty('--lg-anim-speed', `${glass.animationSpeed}`);

  // Content cards stay crisp, neutral #111216 without muddy translucency
  root.style.setProperty(
    '--nx-surface-panel',
    theme.isLight ? '#FFFFFF' : '#111216'
  );
  root.style.setProperty(
    '--nx-surface-elevated',
    theme.isLight
      ? `color-mix(in srgb, #f8fafc ${Math.max(66, elevatedPct)}%, transparent)`
      : `color-mix(in srgb, #17191F ${elevatedPct}%, rgba(8, 9, 13, 0.24))`
  );
  root.style.setProperty(
    '--nx-surface-chrome',
    theme.isLight
      ? `color-mix(in srgb, #ffffff ${Math.max(54, chromePct)}%, transparent)`
      : `color-mix(in srgb, #0C0E14 ${chromePct}%, transparent)`
  );
  root.style.setProperty(
    '--nx-surface-overlay',
    theme.isLight
      ? `color-mix(in srgb, #ffffff ${Math.max(80, overlayPct)}%, transparent)`
      : `color-mix(in srgb, #111216 ${overlayPct}%, rgba(8, 9, 13, 0.22))`
  );
  root.style.setProperty(
    '--nx-border',
    theme.isLight ? `rgba(15, 23, 42, ${borderAlpha})` : `rgba(255, 255, 255, ${borderAlpha})`
  );
  root.style.setProperty(
    '--nx-glass-specular',
    `rgba(255, 255, 255, ${specularAlpha})`
  );

  root.dataset.glassPreset = glass.preset;
  root.dataset.lowPower = lowPower ? 'true' : 'false';
  root.dataset.reducedMotion = reducedMotion ? 'true' : 'false';
}
