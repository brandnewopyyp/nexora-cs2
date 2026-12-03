import type { CSSProperties, MouseEvent, ReactNode } from 'react';
import { useInteractiveSurface } from '../../hooks/useCursorEngine';
import { useNexora } from '../../context/NexoraContext';

export type LiquidGlassSurface = 'panel' | 'elevated' | 'chrome' | 'dock' | 'island' | 'modal';

interface LiquidGlassProps {
  children: ReactNode;
  surface?: LiquidGlassSurface;
  interactive?: boolean;
  tilt?: boolean;
  maxTilt?: number;
  refractionEdge?: boolean;
  className?: string;
  style?: CSSProperties;
  onClick?: () => void;
}

/**
 * Global hidden SVG optical refraction filter for subtle liquid-edge dispersion
 * when high refraction is enabled on capable hardware.
 */
export function LiquidGlassSvgDefs() {
  const { glassSettings, bgSettings } = useNexora();
  const scale =
    bgSettings.performanceMode || glassSettings.reducedMotionOverride === 'reduce'
      ? 0
      : Math.round((glassSettings.refraction / 100) * 8);

  return (
    <svg className="pointer-events-none fixed h-0 w-0 overflow-hidden" aria-hidden="true">
      <defs>
        <filter id="nx-liquid-refract" x="-8%" y="-8%" width="116%" height="116%">
          <feTurbulence
            type="fractalNoise"
            baseFrequency="0.018 0.024"
            numOctaves="2"
            seed="7"
            result="noise"
          />
          <feDisplacementMap
            in="SourceGraphic"
            in2="noise"
            scale={scale}
            xChannelSelector="R"
            yChannelSelector="G"
          />
        </filter>
      </defs>
    </svg>
  );
}

/**
 * Reusable multi-layer iOS Liquid Glass optical material container.
 * Combines theme-aware transmission, adaptive backdrop blur, metallic rim border,
 * and cursor-reactive specular caustics without muddying text legibility.
 */
export function LiquidGlass({
  children,
  surface = 'panel',
  interactive = false,
  tilt = false,
  maxTilt = 3.5,
  refractionEdge = true,
  className = '',
  style,
  onClick,
}: LiquidGlassProps) {
  const { glassSettings, bgSettings } = useNexora();
  const { ref, onMouseMove, onMouseLeave } = useInteractiveSurface<HTMLDivElement>({
    enableTilt: interactive && tilt,
    maxTilt,
    liftY: interactive ? -1.5 : 0,
  });

  const surfaceCls =
    surface === 'modal' || surface === 'island' || surface === 'dock'
      ? 'nx-glass-overlay'
      : surface === 'chrome'
      ? 'nx-glass-chrome'
      : surface === 'elevated'
      ? 'nx-glass-elevated'
      : 'nx-glass';

  const enableRim =
    refractionEdge && glassSettings.refraction > 12 && !bgSettings.performanceMode;

  const handleMove = (e: MouseEvent<HTMLDivElement>) => {
    if (!glassSettings.cursorInteraction) return;
    onMouseMove(e);
  };

  return (
    <div
      ref={ref}
      onMouseMove={handleMove}
      onMouseLeave={onMouseLeave}
      onClick={onClick}
      style={{
        borderRadius:
          surface === 'dock' || surface === 'island'
            ? undefined
            : 'var(--lg-radius, 24px)',
        ...style,
      }}
      className={`nx-liquid-glass group/lg overflow-hidden border ${surfaceCls} ${
        enableRim ? 'nx-glass-rim' : ''
      } ${interactive ? 'nx-interactive-card' : ''} ${onClick ? 'cursor-pointer' : ''} ${className}`}
    >
      {/* Dynamic cursor-reactive specular reflection + chromatic refraction layer */}
      {glassSettings.cursorInteraction && (
        <span
          aria-hidden="true"
          className="pointer-events-none absolute inset-0 opacity-0 transition-opacity duration-300 group-hover/lg:opacity-100"
          style={{
            background:
              'radial-gradient(260px circle at var(--spot-x, 50%) var(--spot-y, 50%), rgba(255,255,255,0.10), color-mix(in srgb, var(--nx-accent) 4%, transparent) 44%, transparent 68%)',
          }}
        />
      )}
      <div className="relative z-10 h-full w-full">{children}</div>
    </div>
  );
}
