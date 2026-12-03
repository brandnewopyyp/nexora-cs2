import { useEffect, useId, useRef, useState } from 'react';
import type { AnchorHTMLAttributes, ButtonHTMLAttributes, MouseEvent, ReactNode } from 'react';
import { motion, useReducedMotion } from 'motion/react';
import { useInteractiveSurface, useMagneticButton } from '../../hooks/useCursorEngine';

export const SPRING_SNAPPY = { type: 'spring' as const, stiffness: 420, damping: 32, mass: 0.8 };
export const SPRING_GENTLE = { type: 'spring' as const, stiffness: 260, damping: 28, mass: 0.9 };
export const EASE_EXPO = [0.22, 1, 0.36, 1] as const;

interface RippleItem {
  id: number;
  x: number;
  y: number;
  size: number;
}

function useRippleBurst() {
  const [ripples, setRipples] = useState<RippleItem[]>([]);
  const nextId = useRef(0);

  const spawnRipple = (e: MouseEvent<HTMLElement>) => {
    const rect = e.currentTarget.getBoundingClientRect();
    const size = Math.max(rect.width, rect.height);
    const id = ++nextId.current;
    setRipples((prev) => [
      ...prev.slice(-3),
      { id, x: e.clientX - rect.left, y: e.clientY - rect.top, size },
    ]);
    window.setTimeout(() => {
      setRipples((prev) => prev.filter((r) => r.id !== id));
    }, 620);
  };

  return { ripples, spawnRipple };
}

type MagneticButtonProps = ButtonHTMLAttributes<HTMLButtonElement> & {
  strength?: number;
  variant?: 'primary' | 'secondary' | 'ghost' | 'danger' | 'steam';
  children: ReactNode;
};

export function MagneticButton({
  strength = 4.5,
  variant = 'primary',
  className = '',
  onMouseMove,
  onMouseLeave,
  onClick,
  children,
  ...rest
}: MagneticButtonProps) {
  const { ref, onMouseMove: magMove, onMouseLeave: magLeave } = useMagneticButton<HTMLButtonElement>(strength);
  const { ripples, spawnRipple } = useRippleBurst();

  const variantCls =
    variant === 'primary'
      ? 'bg-[var(--nx-accent)] text-white shadow-[0_6px_20px_-6px_color-mix(in_srgb,var(--nx-accent)_65%,transparent)] hover:brightness-110'
      : variant === 'steam'
      ? 'border border-[#66C0F4]/45 bg-gradient-to-b from-[#1E344D] to-[#132030] text-white shadow-[inset_0_1px_0_rgba(255,255,255,0.24),0_8px_22px_-8px_rgba(27,40,56,0.95)] hover:from-[#264262] hover:to-[#18293E] hover:border-[#66C0F4]/75'
      : variant === 'secondary'
      ? 'border border-[var(--nx-border)] nx-glass-elevated text-[var(--nx-text)] hover:border-[var(--nx-accent)]/60'
      : variant === 'danger'
      ? 'border border-[#F05252]/35 bg-[#F05252]/15 text-[#F05252] hover:bg-[#F05252]/25'
      : 'text-[var(--nx-muted)] hover:bg-white/5 hover:text-[var(--nx-text)]';

  const hasDisplayClass = /\b(hidden|flex|inline-flex|block|inline-block|grid)\b/.test(className);

  return (
    <button
      ref={ref}
      type={rest.type || 'button'}
      onMouseMove={(e) => {
        magMove(e);
        onMouseMove?.(e);
      }}
      onMouseLeave={(e) => {
        magLeave();
        onMouseLeave?.(e);
      }}
      onClick={(e) => {
        spawnRipple(e);
        onClick?.(e);
      }}
      className={`nx-magnetic-btn ${hasDisplayClass ? '' : 'inline-flex'} items-center justify-center gap-2 font-semibold active:scale-[0.97] disabled:opacity-50 disabled:pointer-events-none ${variantCls} ${className}`}
      {...rest}
    >
      {ripples.map((r) => (
        <span
          key={r.id}
          className="nx-ripple-wave"
          style={{ left: r.x, top: r.y, width: r.size, height: r.size }}
          aria-hidden="true"
        />
      ))}
      <span className="relative z-10 inline-flex items-center justify-center gap-2">{children}</span>
    </button>
  );
}

type MagneticLinkProps = AnchorHTMLAttributes<HTMLAnchorElement> & {
  strength?: number;
  children: ReactNode;
};

export function MagneticLink({
  strength = 4.5,
  className = '',
  onMouseMove,
  onMouseLeave,
  onClick,
  children,
  ...rest
}: MagneticLinkProps) {
  const { ref, onMouseMove: magMove, onMouseLeave: magLeave } = useMagneticButton<HTMLAnchorElement>(strength);
  const { ripples, spawnRipple } = useRippleBurst();

  return (
    <a
      ref={ref}
      onMouseMove={(e) => {
        magMove(e);
        onMouseMove?.(e);
      }}
      onMouseLeave={(e) => {
        magLeave();
        onMouseLeave?.(e);
      }}
      onClick={(e) => {
        spawnRipple(e);
        onClick?.(e);
      }}
      className={`nx-magnetic-btn inline-flex items-center justify-center gap-2 font-semibold active:scale-[0.97] ${className}`}
      {...rest}
    >
      {ripples.map((r) => (
        <span
          key={r.id}
          className="nx-ripple-wave"
          style={{ left: r.x, top: r.y, width: r.size, height: r.size }}
          aria-hidden="true"
        />
      ))}
      <span className="relative z-10 inline-flex items-center justify-center gap-2">{children}</span>
    </a>
  );
}

interface InteractiveCardProps {
  children: ReactNode;
  className?: string;
  style?: React.CSSProperties;
  tilt?: boolean;
  maxTilt?: number;
  parallax?: boolean;
  delay?: number;
  onClick?: () => void;
}

export function InteractiveCard({
  children,
  className = '',
  style,
  tilt = true,
  maxTilt = 4.5,
  parallax = false,
  delay = 0,
  onClick,
}: InteractiveCardProps) {
  const { ref, onMouseMove, onMouseLeave } = useInteractiveSurface<HTMLDivElement>({
    enableTilt: tilt,
    maxTilt,
    enableParallax: parallax,
  });
  const reduceMotion = useReducedMotion();
  const hasRadiusClass = /\brounded(-|\[|$)/.test(className);

  return (
    <motion.div
      ref={ref}
      initial={reduceMotion ? false : { opacity: 0, y: 12 }}
      animate={{ opacity: 1, y: 0 }}
      transition={{ duration: 0.36, delay, ease: EASE_EXPO }}
      onMouseMove={onMouseMove}
      onMouseLeave={onMouseLeave}
      onClick={onClick}
      style={style}
      className={`nx-interactive-card ${hasRadiusClass ? '' : 'rounded-[var(--lg-radius,24px)]'} ${onClick ? 'cursor-pointer' : ''} ${className}`}
    >
      {children}
    </motion.div>
  );
}

export interface TabOption<T extends string> {
  id: T;
  label: string;
  icon?: React.ComponentType<{ className?: string }>;
}

export function AnimatedTabs<T extends string>({
  items,
  active,
  onChange,
  layoutGroupId,
  className = '',
}: {
  items: readonly TabOption<T>[];
  active: T;
  onChange: (id: T) => void;
  layoutGroupId?: string;
  className?: string;
}) {
  const autoId = useId();
  const groupId = layoutGroupId || `nx-tabs-${autoId}`;

  return (
    <div
      role="tablist"
      className={`inline-flex flex-wrap items-center gap-1 rounded-xl border border-[var(--nx-border)] nx-glass p-1 ${className}`}
    >
      {items.map((item) => {
        const isActive = active === item.id;
        const Icon = item.icon;
        return (
          <button
            key={item.id}
            role="tab"
            aria-selected={isActive}
            type="button"
            onClick={() => onChange(item.id)}
            className={`relative rounded-lg px-3 py-1.5 text-xs font-semibold transition-colors whitespace-nowrap focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[var(--nx-accent)] ${
              isActive ? 'text-white' : 'text-[var(--nx-muted)] hover:text-[var(--nx-text)]'
            }`}
          >
            {isActive && (
              <motion.span
                layoutId={groupId}
                transition={SPRING_SNAPPY}
                className="absolute inset-0 rounded-lg bg-[var(--nx-accent)] shadow-[0_4px_14px_-4px_var(--nx-accent)]"
                aria-hidden="true"
              />
            )}
            <span className="relative z-10 inline-flex items-center gap-1.5">
              {Icon && <Icon className="h-3.5 w-3.5" />}
              <span>{item.label}</span>
            </span>
          </button>
        );
      })}
    </div>
  );
}

export function AnimatedCounter({
  value,
  durationMs = 680,
  suffix = '',
  className = '',
}: {
  value: number | null | undefined;
  durationMs?: number;
  suffix?: string;
  className?: string;
}) {
  const reduceMotion = useReducedMotion();
  const [display, setDisplay] = useState<number>(typeof value === 'number' ? value : 0);
  const currentRef = useRef<number>(typeof value === 'number' ? value : 0);

  useEffect(() => {
    if (typeof value !== 'number') return;
    if (reduceMotion) {
      currentRef.current = value;
      setDisplay(value);
      return;
    }

    const from = currentRef.current;
    const to = value;
    if (from === to) return;

    const start = performance.now();
    let raf = 0;

    const step = (now: number) => {
      const p = Math.min(1, (now - start) / durationMs);
      const eased = 1 - Math.pow(1 - p, 3);
      const val = Math.round(from + (to - from) * eased);
      currentRef.current = val;
      setDisplay(val);
      if (p < 1) {
        raf = requestAnimationFrame(step);
      }
    };
    raf = requestAnimationFrame(step);
    return () => cancelAnimationFrame(raf);
  }, [durationMs, reduceMotion, value]);

  if (value === null || value === undefined) {
    return <span className={`tabular-nums ${className}`}>—</span>;
  }

  return (
    <span className={`tabular-nums ${className}`}>
      {display.toLocaleString()}
      {suffix}
    </span>
  );
}

export function AnimatedProgressBar({
  percent,
  color = 'var(--nx-accent)',
  heightClass = 'h-1.5',
  className = '',
}: {
  percent: number;
  color?: string;
  heightClass?: string;
  className?: string;
}) {
  const clamped = Math.max(0, Math.min(100, percent));
  const reduceMotion = useReducedMotion();

  return (
    <div className={`w-full rounded-full bg-white/10 overflow-hidden ${heightClass} ${className}`}>
      <motion.div
        initial={reduceMotion ? false : { width: 0 }}
        animate={{ width: `${clamped}%` }}
        transition={{ duration: 0.7, ease: EASE_EXPO }}
        className="h-full rounded-full relative"
        style={{ backgroundColor: color }}
      >
        <span
          className="absolute right-0 top-0 bottom-0 w-3 bg-white/40 blur-[2px] rounded-full"
          aria-hidden="true"
        />
      </motion.div>
    </div>
  );
}

export function SkeletonBlock({ className = '' }: { className?: string }) {
  return <div className={`nx-shimmer rounded-lg border border-[var(--nx-border)] ${className}`} aria-hidden="true" />;
}

export function ScrollReveal({
  children,
  className = '',
  delay = 0,
}: {
  children: ReactNode;
  className?: string;
  delay?: number;
}) {
  const reduceMotion = useReducedMotion();
  return (
    <motion.div
      initial={reduceMotion ? false : { opacity: 0, y: 18 }}
      whileInView={{ opacity: 1, y: 0 }}
      viewport={{ once: true, amount: 0.12 }}
      transition={{ duration: 0.45, delay, ease: EASE_EXPO }}
      className={className}
    >
      {children}
    </motion.div>
  );
}

export function PageTransition({
  routeKey,
  children,
}: {
  routeKey: string;
  children: ReactNode;
}) {
  const reduceMotion = useReducedMotion();
  return (
    <motion.div
      key={routeKey}
      initial={reduceMotion ? false : { opacity: 0, y: 10 }}
      animate={{ opacity: 1, y: 0 }}
      exit={reduceMotion ? undefined : { opacity: 0, y: -8 }}
      transition={{ duration: 0.24, ease: EASE_EXPO }}
    >
      {children}
    </motion.div>
  );
}
