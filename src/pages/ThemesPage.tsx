import { useState } from 'react';
import { Check, RotateCcw, Sliders, Sparkles } from 'lucide-react';
import { motion } from 'motion/react';
import { useNexora } from '../context/NexoraContext';
import { DEFAULT_BACKGROUND_SETTINGS, NEXORA_THEMES } from '../engine/themes';
import { ThemePreviewMini } from '../engine/ThemePreviewMini';
import {
  AnimatedTabs,
  InteractiveCard,
  MagneticButton,
  SPRING_SNAPPY,
} from '../components/ui/MotionPrimitives';

export function ThemesPage({ initialTab = 'themes' }: { initialTab?: 'themes' | 'background' }) {
  const { theme, setThemeId, bgSettings, updateBgSettings, lang, t } = useNexora();
  const [hoveredId, setHoveredId] = useState<string | null>(null);
  const [tab, setTab] = useState<'themes' | 'background'>(initialTab);

  return (
    <div className="space-y-6">
      <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-4">
        <div>
          <h1 className="font-display text-2xl font-bold text-[var(--nx-text)]">{t('themeStudioTitle')}</h1>
          <p className="mt-1 text-sm text-[var(--nx-muted)]">{t('themeStudioDesc')}</p>
        </div>

        <AnimatedTabs
          items={[
            { id: 'themes' as const, label: lang === 'mn' ? '20 Сэдэв' : '20 Themes' },
            { id: 'background' as const, label: lang === 'mn' ? 'WebGL Хөдөлгүүр' : 'Background Engine' },
          ]}
          active={tab}
          onChange={setTab}
          layoutGroupId="themes-studio-tabs"
          className="self-start"
        />
      </div>

      {tab === 'themes' ? (
        <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-3 xl:grid-cols-4 gap-4">
          {NEXORA_THEMES.map((item, idx) => {
            const isSelected = theme.id === item.id;
            const isHovered = hoveredId === item.id;
            return (
              <InteractiveCard
                key={item.id}
                delay={Math.min(idx * 0.02, 0.3)}
                onClick={() => setThemeId(item.id)}
                className={`p-3 text-left transition-all ${
                  isSelected ? 'ring-1 ring-[var(--nx-accent)] border-[var(--nx-accent)]' : ''
                }`}
              >
                <div
                  onMouseEnter={() => setHoveredId(item.id)}
                  onMouseLeave={() => setHoveredId(null)}
                >
                  <ThemePreviewMini theme={item} hovered={isHovered} />

                  <div className="mt-3 flex items-center justify-between gap-2">
                    <div className="min-w-0">
                      <div className="flex items-center gap-2">
                        <span className="font-display text-sm font-bold text-[var(--nx-text)] truncate">
                          {lang === 'mn' ? item.nameMn : item.name}
                        </span>
                        <span className="text-[11px] text-[var(--nx-muted)] font-mono">
                          {item.shaderMode}
                        </span>
                      </div>
                      <p className="mt-0.5 text-xs text-[var(--nx-muted)] line-clamp-1">
                        {lang === 'mn' ? item.descriptionMn : item.description}
                      </p>
                    </div>

                    {isSelected ? (
                      <motion.span
                        initial={{ scale: 0 }}
                        animate={{ scale: 1 }}
                        transition={SPRING_SNAPPY}
                        className="flex h-6 w-6 shrink-0 items-center justify-center rounded-full bg-[var(--nx-accent)] text-white shadow"
                      >
                        <Check className="h-3.5 w-3.5" />
                      </motion.span>
                    ) : (
                      <span
                        className="h-4 w-4 shrink-0 rounded-full border border-white/20"
                        style={{ backgroundColor: item.accentHex }}
                      />
                    )}
                  </div>
                </div>
              </InteractiveCard>
            );
          })}
        </div>
      ) : (
        <div className="grid grid-cols-1 lg:grid-cols-2 gap-6">
          <InteractiveCard tilt={false} className="p-6 space-y-5">
            <div className="flex items-center justify-between">
              <div className="flex items-center gap-2">
                <Sliders className="h-4 w-4 text-[var(--nx-accent)]" />
                <h2 className="font-display text-base font-bold text-[var(--nx-text)]">
                  {lang === 'mn' ? 'Шейдер ба Курсор удирдлага' : 'Shader & Cursor Physics'}
                </h2>
              </div>
              <MagneticButton
                variant="ghost"
                onClick={() => updateBgSettings(DEFAULT_BACKGROUND_SETTINGS)}
                className="rounded-lg px-2.5 py-1 text-xs"
              >
                <RotateCcw className="h-3.5 w-3.5" />
                <span>{t('reset')}</span>
              </MagneticButton>
            </div>

            {[
              {
                key: 'animationEnabled' as const,
                label: lang === 'mn' ? 'Арын дэвсгэр хөдөлгөөн' : 'Background Animation',
                desc: lang === 'mn' ? 'GLSL шингэн торгон шейдерийг асаах/унтраах' : 'Enable live GLSL liquid silk shader',
              },
              {
                key: 'cursorReactive' as const,
                label: lang === 'mn' ? 'Курсорт хариу үзүүлэх' : 'Cursor-Reactive Displacement',
                desc: lang === 'mn' ? 'Хулганын хөдөлгөөнөөр шингэн долгион үүсгэх' : 'Interactive liquid ripples & illumination following pointer',
              },
              {
                key: 'particlesEnabled' as const,
                label: lang === 'mn' ? 'Орчны жижиг хэсгүүд' : 'Ambient Particles',
                desc: lang === 'mn' ? 'Од, цог болон гэрлэн тоосонцор' : 'Floating atmospheric bokeh & dust particles',
              },
              {
                key: 'performanceMode' as const,
                label: lang === 'mn' ? 'Гүйцэтгэлийн горим' : 'Performance Mode',
                desc: lang === 'mn' ? '1.0 DPR ба бага GPU ачаалал' : 'Locks pixel ratio to 1.0 and reduces GPU load',
              },
            ].map((toggle) => {
              const checked = bgSettings[toggle.key];
              return (
                <div key={toggle.key} className="flex items-center justify-between gap-4 py-1">
                  <div>
                    <div className="text-sm font-medium text-[var(--nx-text)]">{toggle.label}</div>
                    <div className="text-xs text-[var(--nx-muted)]">{toggle.desc}</div>
                  </div>
                  <button
                    type="button"
                    role="switch"
                    aria-checked={checked}
                    onClick={() => updateBgSettings({ [toggle.key]: !checked })}
                    className={`relative flex h-6 w-11 shrink-0 items-center rounded-full p-1 transition-colors ${
                      checked ? 'bg-[var(--nx-accent)]' : 'bg-white/15'
                    }`}
                  >
                    <motion.span
                      layout
                      transition={SPRING_SNAPPY}
                      className={`h-4 w-4 rounded-full bg-white shadow ${checked ? 'ml-auto' : ''}`}
                    />
                  </button>
                </div>
              );
            })}
          </InteractiveCard>

          <InteractiveCard tilt={false} className="p-6 space-y-5">
            <div className="flex items-center gap-2">
              <Sparkles className="h-4 w-4 text-[var(--nx-accent)]" />
              <h2 className="font-display text-base font-bold text-[var(--nx-text)]">
                {lang === 'mn' ? 'Хурд, Гэрэлтэлт ба FPS' : 'Intensity & Frame Cap'}
              </h2>
            </div>

            <div className="space-y-2">
              <div className="flex justify-between text-xs text-[var(--nx-text)]">
                <span>{lang === 'mn' ? 'Хөдөлгөөний хурд' : 'Animation Speed'}</span>
                <span className="font-mono tabular-nums">{bgSettings.speed.toFixed(2)}x</span>
              </div>
              <input
                type="range"
                min="0.2"
                max="2.5"
                step="0.05"
                value={bgSettings.speed}
                onChange={(e) => updateBgSettings({ speed: Number(e.target.value) })}
                className="w-full accent-[var(--nx-accent)] cursor-pointer"
              />
            </div>

            <div className="space-y-2">
              <div className="flex justify-between text-xs text-[var(--nx-text)]">
                <span>{lang === 'mn' ? 'Гэрэлтэлтийн эрчим' : 'Glow Intensity'}</span>
                <span className="font-mono tabular-nums">{Math.round(bgSettings.glowIntensity * 100)}%</span>
              </div>
              <input
                type="range"
                min="0.2"
                max="1.8"
                step="0.05"
                value={bgSettings.glowIntensity}
                onChange={(e) => updateBgSettings({ glowIntensity: Number(e.target.value) })}
                className="w-full accent-[var(--nx-accent)] cursor-pointer"
              />
            </div>

            <div className="space-y-2">
              <div className="flex justify-between text-xs text-[var(--nx-text)]">
                <span>{lang === 'mn' ? 'Дэвсгэрийн тодрол' : 'Background Brightness'}</span>
                <span className="font-mono tabular-nums">{Math.round(bgSettings.brightness * 100)}%</span>
              </div>
              <input
                type="range"
                min="0.4"
                max="1.4"
                step="0.05"
                value={bgSettings.brightness}
                onChange={(e) => updateBgSettings({ brightness: Number(e.target.value) })}
                className="w-full accent-[var(--nx-accent)] cursor-pointer"
              />
            </div>

            <div className="pt-2">
              <div className="text-xs mb-2 text-[var(--nx-text)]">{lang === 'mn' ? 'FPS хязгаар' : 'Frame Rate Limit'}</div>
              <AnimatedTabs
                items={[
                  { id: '60', label: '60 FPS' },
                  { id: '30', label: '30 FPS' },
                ]}
                active={String(bgSettings.fpsLimit) as '60' | '30'}
                onChange={(v) => updateBgSettings({ fpsLimit: Number(v) as 30 | 60 })}
                layoutGroupId="fps-cap-tabs"
              />
            </div>
          </InteractiveCard>
        </div>
      )}
    </div>
  );
}
