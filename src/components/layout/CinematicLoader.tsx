import { useEffect, useState } from 'react';
import { AnimatePresence, motion, useReducedMotion } from 'motion/react';
import { useNexora } from '../../context/NexoraContext';

export function CinematicLoader() {
  const { initialLoaded, lang } = useNexora();
  const reduceMotion = useReducedMotion();
  const [timedOut, setTimedOut] = useState(false);

  useEffect(() => {
    if (initialLoaded) return;
    const id = window.setTimeout(() => setTimedOut(true), 3500);
    return () => window.clearTimeout(id);
  }, [initialLoaded]);

  const show = !initialLoaded && !timedOut;

  return (
    <AnimatePresence>
      {show && (
        <motion.div
          key="nexora-cinematic-loader"
          data-testid="cinematic-loader"
          initial={{ opacity: 1 }}
          exit={{ opacity: 0 }}
          transition={{ duration: reduceMotion ? 0.1 : 0.42, ease: [0.22, 1, 0.36, 1] }}
          className="fixed inset-0 z-[95] flex flex-col items-center justify-center bg-[#05070B] select-none"
          role="status"
          aria-live="polite"
          aria-label="Loading NEXORA CS2"
        >
          <div
            className="pointer-events-none absolute inset-0"
            style={{
              background:
                'radial-gradient(circle at 50% 45%, color-mix(in srgb, var(--nx-accent, #659BFF) 14%, transparent), transparent 55%)',
            }}
            aria-hidden="true"
          />

          <div className="relative flex flex-col items-center gap-5">
            <motion.svg
              viewBox="0 0 96 96"
              className="h-20 w-20"
              initial={reduceMotion ? false : { scale: 0.9, opacity: 0.4 }}
              animate={
                reduceMotion
                  ? { opacity: 1 }
                  : { scale: [0.96, 1.03, 0.96], opacity: [0.85, 1, 0.85] }
              }
              transition={{ duration: 1.9, repeat: Infinity, ease: 'easeInOut' }}
              aria-hidden="true"
            >
              <defs>
                <linearGradient id="nxLoaderGrad" x1="0" y1="0" x2="1" y2="1">
                  <stop offset="0%" stopColor="var(--nx-accent, #659BFF)" />
                  <stop offset="100%" stopColor="var(--nx-accent-2, #A855F7)" />
                </linearGradient>
              </defs>
              <polygon
                points="48,6 86,27 86,69 48,90 10,69 10,27"
                fill="rgba(10,12,17,0.95)"
                stroke="rgba(255,255,255,0.12)"
                strokeWidth="1.5"
              />
              <motion.polygon
                points="48,6 86,27 86,69 48,90 10,69 10,27"
                fill="none"
                stroke="url(#nxLoaderGrad)"
                strokeWidth="2.5"
                strokeDasharray="240"
                initial={{ strokeDashoffset: 240 }}
                animate={{ strokeDashoffset: reduceMotion ? 0 : [240, 0, -240] }}
                transition={{ duration: 2.4, repeat: Infinity, ease: 'easeInOut' }}
              />
              <path
                d="M32 64V32L64 64V32"
                fill="none"
                stroke="url(#nxLoaderGrad)"
                strokeWidth="4.5"
                strokeLinecap="round"
                strokeLinejoin="round"
              />
            </motion.svg>

            <div className="flex flex-col items-center gap-1.5 text-center">
              <div className="font-display text-lg font-bold tracking-[0.22em] text-white">
                NEXORA <span className="text-[var(--nx-accent)]">CS2</span>
              </div>
              <div className="text-[11px] font-medium tracking-widest uppercase text-[#8A94A6]">
                {lang === 'mn' ? 'Системтэй холбогдож байна' : 'Synchronizing live telemetry'}
              </div>
            </div>
          </div>
        </motion.div>
      )}
    </AnimatePresence>
  );
}
