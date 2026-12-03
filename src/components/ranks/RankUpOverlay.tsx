import { useCallback, useEffect, useState } from 'react';
import { AnimatePresence, motion, useReducedMotion } from 'motion/react';
import { ArrowRight, Check, Download, Share2, Sparkles, X } from 'lucide-react';
import { useNexora } from '../../context/NexoraContext';
import { useMusic } from '../../context/MusicContext';
import { RankMedalSvg } from './RankBadge';
import { AnimatedCounter, EASE_EXPO, MagneticButton, SPRING_SNAPPY } from '../ui/MotionPrimitives';
import type { RankUpEvent } from '../../types/nexora';

function playPromotionChime(tier: number) {
  try {
    const AC =
      window.AudioContext ||
      (window as unknown as { webkitAudioContext?: typeof AudioContext }).webkitAudioContext;
    if (!AC) return;
    const ctx = new AC();
    const notes =
      tier >= 6
        ? [261.63, 329.63, 392.0, 523.25, 659.25]
        : tier >= 4
        ? [293.66, 369.99, 440.0, 587.33]
        : [329.63, 415.3, 493.88];

    notes.forEach((freq, idx) => {
      const osc = ctx.createOscillator();
      const gain = ctx.createGain();
      osc.type = 'sine';
      osc.frequency.setValueAtTime(freq, ctx.currentTime + idx * 0.08);
      gain.gain.setValueAtTime(0.0001, ctx.currentTime + idx * 0.08);
      gain.gain.exponentialRampToValueAtTime(0.06, ctx.currentTime + idx * 0.08 + 0.04);
      gain.gain.exponentialRampToValueAtTime(0.0001, ctx.currentTime + idx * 0.08 + 0.75);
      osc.connect(gain);
      gain.connect(ctx.destination);
      osc.start(ctx.currentTime + idx * 0.08);
      osc.stop(ctx.currentTime + idx * 0.08 + 0.8);
    });

    setTimeout(() => ctx.close().catch(() => {}), 1800);
  } catch {
    // ignore WebAudio blocked
  }
}

export function RankUpOverlay({
  event,
  onClose,
}: {
  event: RankUpEvent | null;
  onClose: () => void;
}) {
  const { lang, showToast } = useNexora();
  const { settings } = useMusic();
  const reduceMotion = useReducedMotion();

  const [phase, setPhase] = useState<'old' | 'reveal'>('old');
  const [copied, setCopied] = useState(false);

  useEffect(() => {
    if (!event) return;
    setPhase('old');
    const timer = window.setTimeout(() => {
      setPhase('reveal');
      if (!settings.muted && !settings.permanentlyDisabled && !reduceMotion) {
        playPromotionChime(event.newRank.animationTier || 1);
      }
    }, reduceMotion ? 40 : 480);
    return () => window.clearTimeout(timer);
  }, [event, reduceMotion, settings.muted, settings.permanentlyDisabled]);

  const handleDownloadCard = useCallback(() => {
    if (!event) return;
    const canvas = document.createElement('canvas');
    canvas.width = 1200;
    canvas.height = 630;
    const ctx = canvas.getContext('2d');
    if (!ctx) return;

    const isLegend = event.newRank.iconKey === 'nexora_legend';
    const grad = ctx.createLinearGradient(0, 0, 1200, 630);
    grad.addColorStop(0, '#05060A');
    grad.addColorStop(0.55, isLegend ? '#160B29' : '#0B101C');
    grad.addColorStop(1, '#05060A');
    ctx.fillStyle = grad;
    ctx.fillRect(0, 0, 1200, 630);

    // Subtle radial glow
    const rad = ctx.createRadialGradient(600, 290, 20, 600, 290, 420);
    rad.addColorStop(0, `${event.newRank.color}44`);
    rad.addColorStop(1, 'transparent');
    ctx.fillStyle = rad;
    ctx.fillRect(0, 0, 1200, 630);

    // Border frame
    ctx.strokeStyle = isLegend ? '#F2CB7B' : event.newRank.color;
    ctx.lineWidth = 3;
    ctx.strokeRect(32, 32, 1136, 566);

    ctx.fillStyle = '#94A3B8';
    ctx.font = '600 22px sans-serif';
    ctx.textAlign = 'center';
    ctx.fillText('NEXORA CS2 COMPETITIVE PROMOTION', 600, 108);

    ctx.fillStyle = '#FFFFFF';
    ctx.font = 'bold 46px sans-serif';
    ctx.fillText(event.displayName, 600, 185);

    ctx.fillStyle = isLegend ? '#F2CB7B' : event.newRank.color;
    ctx.font = 'bold 74px sans-serif';
    ctx.fillText(event.newRank.name.toUpperCase(), 600, 315);

    ctx.fillStyle = '#E2E8F0';
    ctx.font = '600 32px monospace';
    ctx.fillText(`${event.oldElo.toLocaleString()} ELO  →  ${event.newElo.toLocaleString()} ELO (+${event.delta})`, 600, 410);

    ctx.fillStyle = '#64748B';
    ctx.font = '500 20px sans-serif';
    ctx.fillText(`Promoted from ${event.oldRank.name} · Ulaanbaatar 128-Tick Ladder`, 600, 520);

    const a = document.createElement('a');
    a.href = canvas.toDataURL('image/png');
    a.download = `nexora-rank-${event.newRank.name.toLowerCase().replace(/\s+/g, '-')}.png`;
    a.click();
    showToast(lang === 'mn' ? 'Амжилтын карт татагдлаа' : 'Promotion achievement card downloaded');
  }, [event, lang, showToast]);

  const handleCopyShareText = useCallback(() => {
    if (!event) return;
    const text = `Promoted to ${event.newRank.name} (${event.newElo} ELO) on NEXORA CS2!`;
    navigator.clipboard?.writeText(text).catch(() => {});
    setCopied(true);
    setTimeout(() => setCopied(false), 1800);
  }, [event]);

  const tier = event?.newRank.animationTier ?? 1;
  const isLegend = event?.newRank.iconKey === 'nexora_legend';
  const particleCount = reduceMotion ? 0 : Math.min(28, 8 + tier * 3);

  return (
    <AnimatePresence>
      {event && (
        <motion.div
          initial={reduceMotion ? false : { opacity: 0 }}
          animate={{ opacity: 1 }}
          exit={reduceMotion ? undefined : { opacity: 0 }}
          transition={{ duration: 0.28 }}
          className="fixed inset-0 z-[70] flex items-center justify-center bg-black/84 p-4"
          onClick={onClose}
        >
          <motion.div
            initial={reduceMotion ? false : { opacity: 0, scale: 0.9, y: 18 }}
            animate={{ opacity: 1, scale: 1, y: 0 }}
            exit={reduceMotion ? undefined : { opacity: 0, scale: 0.94, y: 12 }}
            transition={SPRING_SNAPPY}
            onClick={(e) => e.stopPropagation()}
            className="relative w-full max-w-lg overflow-hidden rounded-2xl border nx-glass-overlay p-7 text-center shadow-[0_32px_90px_-15px_rgba(0,0,0,0.95)]"
            style={{
              borderColor: isLegend ? '#F2CB7B' : `${event.newRank.color}88`,
            }}
          >
            {/* Atmospheric Radial Sheen */}
            <div
              className="pointer-events-none absolute inset-0 opacity-40"
              style={{
                background: isLegend
                  ? 'radial-gradient(circle at 50% 35%, rgba(139,92,246,0.45), rgba(242,203,123,0.16) 45%, transparent 72%)'
                  : `radial-gradient(circle at 50% 35%, ${event.newRank.glowColor}40, transparent 70%)`,
              }}
              aria-hidden="true"
            />

            <button
              type="button"
              onClick={onClose}
              className="absolute top-4 right-4 z-20 rounded-lg p-1.5 text-[var(--nx-muted)] hover:bg-white/10 hover:text-white"
              aria-label="Close promotion overlay"
            >
              <X className="h-4 w-4" />
            </button>

            <div className="relative z-10 space-y-5">
              <div className="inline-flex items-center gap-1.5 text-xs font-semibold tracking-wider uppercase" style={{ color: isLegend ? '#F2CB7B' : event.newRank.color }}>
                <Sparkles className="h-3.5 w-3.5" />
                <span>
                  {event.isPreview
                    ? lang === 'mn'
                      ? 'Цол ахилтын урьдчилан харах'
                      : 'Rank Promotion Preview'
                    : lang === 'mn'
                    ? 'Шинэ цол авлаа'
                    : 'Competitive Rank Promotion'}
                </span>
              </div>

              {/* Expanding Concentric Energy Rings + 3D Badge Reveal */}
              <div className="relative mx-auto flex h-36 w-36 items-center justify-center">
                {!reduceMotion && phase === 'reveal' && (
                  <>
                    <motion.span
                      initial={{ scale: 0.55, opacity: 0.85 }}
                      animate={{ scale: 1.75, opacity: 0 }}
                      transition={{ duration: 1.35, repeat: Infinity, ease: EASE_EXPO }}
                      className="absolute inset-0 rounded-full border"
                      style={{ borderColor: isLegend ? '#F2CB7B' : event.newRank.color }}
                    />
                    {tier >= 3 && (
                      <motion.span
                        initial={{ scale: 0.65, opacity: 0.7 }}
                        animate={{ scale: 2.05, opacity: 0 }}
                        transition={{ duration: 1.65, delay: 0.3, repeat: Infinity, ease: EASE_EXPO }}
                        className="absolute inset-0 rounded-full border"
                        style={{ borderColor: isLegend ? '#8B5CF6' : event.newRank.glowColor }}
                      />
                    )}
                    {/* Crisp Particle Burst */}
                    {Array.from({ length: particleCount }).map((_, idx) => {
                      const angle = (idx / particleCount) * Math.PI * 2;
                      const dist = 62 + (idx % 3) * 22;
                      return (
                        <motion.span
                          key={idx}
                          initial={{ x: 0, y: 0, scale: 0, opacity: 1 }}
                          animate={{
                            x: Math.cos(angle) * dist,
                            y: Math.sin(angle) * dist,
                            scale: [0, 1.2, 0],
                            opacity: [1, 0.9, 0],
                          }}
                          transition={{ duration: 1.15, delay: (idx % 5) * 0.04, ease: EASE_EXPO }}
                          className="absolute h-1.5 w-1.5 rounded-full"
                          style={{
                            backgroundColor:
                              isLegend && idx % 2 === 0 ? '#F2CB7B' : isLegend ? '#8B5CF6' : event.newRank.color,
                          }}
                        />
                      );
                    })}
                  </>
                )}

                <AnimatePresence mode="wait">
                  {phase === 'old' ? (
                    <motion.div
                      key="old-rank"
                      exit={reduceMotion ? undefined : { scale: 0.6, opacity: 0, rotateY: 90 }}
                      transition={{ duration: 0.25 }}
                    >
                      <RankMedalSvg rank={event.oldRank} size="xl" />
                    </motion.div>
                  ) : (
                    <motion.div
                      key="new-rank"
                      initial={reduceMotion ? false : { scale: 0.4, opacity: 0, rotateY: -180 }}
                      animate={{ scale: 1, opacity: 1, rotateY: 0 }}
                      transition={{ duration: 0.65, ease: EASE_EXPO }}
                      className="relative"
                    >
                      <RankMedalSvg rank={event.newRank} size="xl" />
                    </motion.div>
                  )}
                </AnimatePresence>
              </div>

              {/* Rank Morph Subtitle */}
              <div className="space-y-1.5">
                <div className="flex items-center justify-center gap-2 text-xs text-[var(--nx-muted)]">
                  <span>{lang === 'mn' ? event.oldRank.nameMn : event.oldRank.name}</span>
                  <ArrowRight className="h-3.5 w-3.5" />
                  <span style={{ color: isLegend ? '#F2CB7B' : event.newRank.color }} className="font-semibold">
                    {lang === 'mn' ? event.newRank.nameMn : event.newRank.name}
                  </span>
                </div>

                <h2
                  className="font-display text-3xl font-bold tracking-tight"
                  style={{ color: isLegend ? '#F2CB7B' : '#FFFFFF' }}
                >
                  {lang === 'mn' ? event.newRank.nameMn : event.newRank.name}
                </h2>
                <p className="text-xs text-[var(--nx-muted)]">{event.displayName}</p>
              </div>

              {/* Animated ELO Counter */}
              <div className="mx-auto flex max-w-xs items-center justify-center gap-4 rounded-xl border border-white/10 bg-[#0E1119] px-5 py-3">
                <div className="text-center">
                  <div className="text-[11px] text-[var(--nx-muted)]">Rating</div>
                  <div className="font-mono text-2xl font-bold tabular-nums text-white">
                    <AnimatedCounter value={event.newElo} /> ELO
                  </div>
                </div>
                <div className="h-8 w-px bg-white/10" />
                <div className="text-center">
                  <div className="text-[11px] text-[var(--nx-muted)]">Gain</div>
                  <div className="font-mono text-lg font-bold tabular-nums text-[#59D98E]">
                    +{event.delta}
                  </div>
                </div>
              </div>

              {/* Shareable Card Actions */}
              <div className="flex flex-wrap items-center justify-center gap-2.5 pt-1">
                <MagneticButton
                  variant="secondary"
                  onClick={handleDownloadCard}
                  className="rounded-xl px-3.5 py-2 text-xs"
                >
                  <Download className="h-3.5 w-3.5" />
                  <span>{lang === 'mn' ? 'Карт татах (PNG)' : 'Download Card'}</span>
                </MagneticButton>
                <MagneticButton
                  variant="secondary"
                  onClick={handleCopyShareText}
                  className="rounded-xl px-3.5 py-2 text-xs"
                >
                  {copied ? <Check className="h-3.5 w-3.5 text-[#59D98E]" /> : <Share2 className="h-3.5 w-3.5" />}
                  <span>{copied ? (lang === 'mn' ? 'Хуулагдлаа' : 'Copied') : lang === 'mn' ? 'Хуваалцах' : 'Share'}</span>
                </MagneticButton>
                <MagneticButton onClick={onClose} className="rounded-xl px-5 py-2 text-xs">
                  {lang === 'mn' ? 'Үргэлжлүүлэх' : 'Continue'}
                </MagneticButton>
              </div>
            </div>
          </motion.div>
        </motion.div>
      )}
    </AnimatePresence>
  );
}
