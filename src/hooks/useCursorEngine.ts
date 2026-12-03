import { useCallback, useEffect, useRef } from 'react';
import type { MouseEvent } from 'react';

interface PointerState {
  targetX: number;
  targetY: number;
  currentX: number;
  currentY: number;
  vx: number;
  vy: number;
  active: boolean;
}

type Listener = (state: PointerState) => void;

class GlobalCursorEngine {
  private listeners = new Set<Listener>();
  private rafId = 0;
  private lastTs = 0;
  private attached = false;
  private reducedMotion = false;
  private disabled = false;

  public state: PointerState = {
    targetX: 0.5,
    targetY: 0.5,
    currentX: 0.5,
    currentY: 0.5,
    vx: 0,
    vy: 0,
    active: false,
  };

  constructor() {
    if (typeof window !== 'undefined') {
      const mq = window.matchMedia('(prefers-reduced-motion: reduce)');
      this.reducedMotion = mq.matches;
      mq.addEventListener('change', (e) => {
        this.reducedMotion = e.matches;
      });
    }
  }

  public setDisabled(flag: boolean) {
    this.disabled = flag;
  }

  public isEffectsDisabled(): boolean {
    return this.reducedMotion || this.disabled;
  }

  private ensureAttached() {
    if (this.attached || typeof window === 'undefined') return;
    this.attached = true;

    const onPointerMove = (e: PointerEvent) => {
      if (e.pointerType === 'touch') return;
      const w = Math.max(1, window.innerWidth);
      const h = Math.max(1, window.innerHeight);
      this.state.targetX = e.clientX / w;
      this.state.targetY = e.clientY / h;
      this.state.active = true;
      this.wakeLoop();
    };

    const onPointerLeave = () => {
      this.state.targetX = 0.5;
      this.state.targetY = 0.5;
      this.state.active = false;
      this.wakeLoop();
    };

    window.addEventListener('pointermove', onPointerMove, { passive: true });
    window.addEventListener('blur', onPointerLeave, { passive: true });
    document.addEventListener('mouseleave', onPointerLeave, { passive: true });
  }

  private wakeLoop() {
    if (this.rafId) return;
    this.lastTs = performance.now();
    const step = (now: number) => {
      const dt = Math.min(0.06, Math.max(0.001, (now - this.lastTs) / 1000));
      this.lastTs = now;

      const damp = 1 - Math.exp(-10.5 * dt);
      const prevX = this.state.currentX;
      const prevY = this.state.currentY;
      this.state.currentX += (this.state.targetX - this.state.currentX) * damp;
      this.state.currentY += (this.state.targetY - this.state.currentY) * damp;
      this.state.vx = (this.state.currentX - prevX) / dt;
      this.state.vy = (this.state.currentY - prevY) / dt;

      if (!this.isEffectsDisabled() && typeof document !== 'undefined') {
        const nx = (this.state.currentX - 0.5) * 2;
        const ny = (this.state.currentY - 0.5) * 2;
        document.documentElement.style.setProperty('--cursor-nx', nx.toFixed(4));
        document.documentElement.style.setProperty('--cursor-ny', ny.toFixed(4));
      }

      this.listeners.forEach((cb) => cb(this.state));

      const settled =
        Math.abs(this.state.targetX - this.state.currentX) < 0.0006 &&
        Math.abs(this.state.targetY - this.state.currentY) < 0.0006;

      if (settled && !this.state.active) {
        this.rafId = 0;
      } else {
        this.rafId = requestAnimationFrame(step);
      }
    };
    this.rafId = requestAnimationFrame(step);
  }

  public subscribe(cb: Listener): () => void {
    this.ensureAttached();
    this.listeners.add(cb);
    return () => {
      this.listeners.delete(cb);
    };
  }
}

export const cursorEngine = new GlobalCursorEngine();

export function useGlobalCursorConfig(disabled: boolean) {
  useEffect(() => {
    cursorEngine.setDisabled(disabled);
  }, [disabled]);
}

export function useInteractiveSurface<T extends HTMLElement = HTMLDivElement>({
  maxTilt = 5.5,
  liftY = -2,
  enableTilt = true,
  enableParallax = false,
}: {
  maxTilt?: number;
  liftY?: number;
  enableTilt?: boolean;
  enableParallax?: boolean;
} = {}) {
  const ref = useRef<T | null>(null);
  const rafRef = useRef(0);

  const onMouseMove = useCallback(
    (e: MouseEvent<T>) => {
      const el = ref.current;
      if (!el) return;
      const clientX = e.clientX;
      const clientY = e.clientY;

      cancelAnimationFrame(rafRef.current);
      rafRef.current = requestAnimationFrame(() => {
        const rect = el.getBoundingClientRect();
        if (rect.width <= 0 || rect.height <= 0) return;

        const relX = clientX - rect.left;
        const relY = clientY - rect.top;
        el.style.setProperty('--spot-x', `${relX.toFixed(1)}px`);
        el.style.setProperty('--spot-y', `${relY.toFixed(1)}px`);

        if (cursorEngine.isEffectsDisabled()) return;

        const nx = (relX / rect.width - 0.5) * 2; // -1..1
        const ny = (relY / rect.height - 0.5) * 2; // -1..1

        if (enableTilt) {
          el.dataset.tilting = 'true';
          el.style.setProperty('--tilt-rx', `${(-ny * maxTilt).toFixed(2)}deg`);
          el.style.setProperty('--tilt-ry', `${(nx * maxTilt).toFixed(2)}deg`);
          el.style.setProperty('--lift-y', `${liftY}px`);
        }

        if (enableParallax) {
          el.style.setProperty('--px', `${(nx * -10).toFixed(2)}px`);
          el.style.setProperty('--py', `${(ny * -10).toFixed(2)}px`);
        }
      });
    },
    [enableParallax, enableTilt, liftY, maxTilt]
  );

  const onMouseLeave = useCallback(() => {
    cancelAnimationFrame(rafRef.current);
    const el = ref.current;
    if (!el) return;
    delete el.dataset.tilting;
    el.style.setProperty('--tilt-rx', '0deg');
    el.style.setProperty('--tilt-ry', '0deg');
    el.style.setProperty('--lift-y', '0px');
    if (enableParallax) {
      el.style.setProperty('--px', '0px');
      el.style.setProperty('--py', '0px');
    }
  }, [enableParallax]);

  useEffect(() => () => cancelAnimationFrame(rafRef.current), []);

  return { ref, onMouseMove, onMouseLeave };
}

export function useMagneticButton<T extends HTMLElement = HTMLButtonElement>(strength = 5) {
  const ref = useRef<T | null>(null);
  const rafRef = useRef(0);

  const onMouseMove = useCallback(
    (e: MouseEvent<T>) => {
      const el = ref.current;
      if (!el) return;
      const clientX = e.clientX;
      const clientY = e.clientY;

      cancelAnimationFrame(rafRef.current);
      rafRef.current = requestAnimationFrame(() => {
        const rect = el.getBoundingClientRect();
        if (rect.width <= 0 || rect.height <= 0) return;

        const relX = clientX - rect.left;
        const relY = clientY - rect.top;
        el.style.setProperty('--spot-x', `${relX.toFixed(1)}px`);
        el.style.setProperty('--spot-y', `${relY.toFixed(1)}px`);

        if (cursorEngine.isEffectsDisabled()) return;
        const nx = (relX / rect.width - 0.5) * 2;
        const ny = (relY / rect.height - 0.5) * 2;
        el.dataset.magnet = 'true';
        el.style.setProperty('--mag-x', `${(nx * strength).toFixed(2)}px`);
        el.style.setProperty('--mag-y', `${(ny * strength).toFixed(2)}px`);
      });
    },
    [strength]
  );

  const onMouseLeave = useCallback(() => {
    cancelAnimationFrame(rafRef.current);
    const el = ref.current;
    if (!el) return;
    delete el.dataset.magnet;
    el.style.setProperty('--mag-x', '0px');
    el.style.setProperty('--mag-y', '0px');
  }, []);

  useEffect(() => () => cancelAnimationFrame(rafRef.current), []);

  return { ref, onMouseMove, onMouseLeave };
}
