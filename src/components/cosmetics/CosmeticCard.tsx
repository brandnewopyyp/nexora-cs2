import { useRef, useState } from 'react';
import type { MouseEvent } from 'react';
import { Check, Eye, Heart, ImageOff, ShoppingBag } from 'lucide-react';
import { motion, useReducedMotion } from 'motion/react';
import { EASE_EXPO, SPRING_SNAPPY } from '../ui/MotionPrimitives';
import type { CosmeticItem, Language } from '../../types/nexora';

interface CosmeticCardProps {
  item: CosmeticItem;
  lang: Language;
  mode?: 'shop' | 'studio';
  selected?: boolean;
  wishlisted?: boolean;
  delay?: number;
  onSelect?: (item: CosmeticItem) => void;
  onPreview?: (item: CosmeticItem) => void;
  onRedeem?: (item: CosmeticItem) => void;
  onToggleWishlist?: (id: string) => void;
}

export function CosmeticCard({
  item,
  lang,
  mode = 'shop',
  selected = false,
  wishlisted = false,
  delay = 0,
  onSelect,
  onPreview,
  onRedeem,
  onToggleWishlist,
}: CosmeticCardProps) {
  const cardRef = useRef<HTMLDivElement>(null);
  const [imgError, setImgError] = useState(false);
  const reduceMotion = useReducedMotion();
  const rarityHex = item.rarityColor || item.primaryColor || '#659BFF';

  const handlePointerMove = (e: MouseEvent<HTMLDivElement>) => {
    if (reduceMotion) return;
    const el = cardRef.current;
    if (!el) return;
    const rect = el.getBoundingClientRect();
    if (!rect.width || !rect.height) return;
    const px = (e.clientX - rect.left) / rect.width;
    const py = (e.clientY - rect.top) / rect.height;
    const rx = (0.5 - py) * 6; // max +-3deg tilt
    const ry = (px - 0.5) * 6;
    el.style.setProperty('--cx', `${(px * 100).toFixed(1)}%`);
    el.style.setProperty('--cy', `${(py * 100).toFixed(1)}%`);
    el.style.setProperty('--rx', `${rx.toFixed(2)}deg`);
    el.style.setProperty('--ry', `${ry.toFixed(2)}deg`);
    el.style.setProperty('--px', `${((px - 0.5) * 10).toFixed(1)}px`);
    el.style.setProperty('--py', `${((py - 0.5) * 10).toFixed(1)}px`);
  };

  const handlePointerLeave = () => {
    const el = cardRef.current;
    if (!el) return;
    el.style.setProperty('--rx', '0deg');
    el.style.setProperty('--ry', '0deg');
    el.style.setProperty('--px', '0px');
    el.style.setProperty('--py', '0px');
  };

  const handleCardClick = () => {
    if (onSelect) onSelect(item);
    else if (onPreview) onPreview(item);
  };

  const wearRangeLabel =
    typeof item.minFloat === 'number' && typeof item.maxFloat === 'number'
      ? `${item.minFloat.toFixed(2)}–${item.maxFloat.toFixed(2)}`
      : null;

  return (
    <motion.div
      ref={cardRef}
      initial={reduceMotion ? false : { opacity: 0, y: 12 }}
      animate={{ opacity: 1, y: 0 }}
      transition={{ duration: 0.32, delay: Math.min(delay, 0.24), ease: EASE_EXPO }}
      onMouseMove={handlePointerMove}
      onMouseLeave={handlePointerLeave}
      onClick={onSelect ? handleCardClick : undefined}
      style={{
        transform: 'perspective(900px) rotateX(var(--rx, 0deg)) rotateY(var(--ry, 0deg))',
        boxShadow: selected ? `0 0 0 1px ${rarityHex}, 0 18px 38px -18px ${rarityHex}66` : undefined,
      }}
      className={`group relative flex flex-col justify-between overflow-hidden rounded-2xl border nx-glass p-4 transition-[transform,border-color,box-shadow] duration-200 ease-out ${
        selected ? 'border-white/40' : 'border-white/12 hover:border-white/28'
      } ${onSelect ? 'cursor-pointer' : ''}`}
    >
      {/* Top rarity luminescence bar */}
      <span
        className="pointer-events-none absolute inset-x-0 top-0 h-[2px] opacity-85 transition-opacity group-hover:opacity-100"
        style={{ background: `linear-gradient(90deg, transparent, ${rarityHex}, transparent)` }}
        aria-hidden="true"
      />

      {/* Subtle rarity-colored specular edge aura on hover */}
      <span
        className="pointer-events-none absolute inset-0 rounded-2xl opacity-0 transition-opacity duration-300 group-hover:opacity-100"
        style={{
          boxShadow: `inset 0 0 0 1px ${rarityHex}48, inset 0 1px 18px -8px ${rarityHex}38`,
        }}
        aria-hidden="true"
      />

      {/* Cursor-following spotlight */}
      <span
        className="pointer-events-none absolute inset-0 opacity-0 transition-opacity duration-300 group-hover:opacity-100"
        style={{
          background: `radial-gradient(240px circle at var(--cx, 50%) var(--cy, 50%), ${rarityHex}26, transparent 70%)`,
        }}
        aria-hidden="true"
      />

      {/* Media Stage */}
      <div>
        <div
          className="relative flex h-36 w-full items-center justify-center overflow-hidden rounded-xl border border-white/10"
          style={{
            background: `radial-gradient(circle at 50% 42%, ${rarityHex}34 0%, rgba(11, 13, 19, 0.94) 76%)`,
          }}
        >
          {item.imageUrl && !imgError ? (
            <img
              src={item.imageUrl}
              alt={item.name}
              loading="lazy"
              referrerPolicy="no-referrer"
              onError={() => setImgError(true)}
              style={{
                transform: 'translate3d(var(--px, 0px), var(--py, 0px), 0) scale(1)',
              }}
              className="h-full w-full object-contain p-3 drop-shadow-[0_14px_22px_rgba(0,0,0,0.85)] transition-transform duration-300 group-hover:scale-[1.07]"
            />
          ) : (
            <div className="flex flex-col items-center justify-center gap-1.5 px-3 text-center">
              <ImageOff className="h-5 w-5 text-white/35" />
              <span className="text-[11px] font-medium text-white/45">
                {lang === 'mn' ? 'Зураг түр ачаалсангүй' : 'Asset unavailable'}
              </span>
            </div>
          )}

          {/* Top-right action icons */}
          <div className="absolute right-2 top-2 z-10 flex items-center gap-1">
            {selected && (
              <motion.span
                initial={reduceMotion ? false : { scale: 0 }}
                animate={{ scale: 1 }}
                transition={SPRING_SNAPPY}
                className="flex h-6 w-6 items-center justify-center rounded-lg text-white shadow-md"
                style={{ backgroundColor: rarityHex }}
              >
                <Check className="h-3.5 w-3.5" />
              </motion.span>
            )}
            {onToggleWishlist && (
              <button
                type="button"
                onClick={(e) => {
                  e.stopPropagation();
                  onToggleWishlist(item.id);
                }}
                aria-label={lang === 'mn' ? 'Дуртай жагсаалтад нэмэх' : 'Toggle favorite'}
                className="flex h-7 w-7 items-center justify-center rounded-lg border border-white/15 bg-black/55 text-white/80 transition-colors hover:border-white/30 hover:text-white"
              >
                <Heart
                  className={`h-3.5 w-3.5 transition-transform ${
                    wishlisted ? 'fill-[#F05252] text-[#F05252] scale-110' : ''
                  }`}
                />
              </button>
            )}
          </div>
        </div>

        {/* Unboxed typographic metadata */}
        <div className="mt-3 flex items-center justify-between gap-2 text-[11px]">
          <span className="truncate font-semibold" style={{ color: rarityHex }}>
            {item.category} · {item.rarity}
          </span>
          {item.stattrakAvailable ? (
            <span className="shrink-0 font-mono text-[10px] font-semibold text-[#F97316]">StatTrak™</span>
          ) : null}
        </div>

        {/* Official English CS2 name preserved verbatim */}
        <h3 className="mt-1 font-display text-sm font-bold leading-snug text-white line-clamp-1" title={item.name}>
          {item.name}
        </h3>

        <div className="mt-1 flex items-center justify-between gap-2 text-[11px] text-[var(--nx-muted)]">
          <span className="truncate">{item.collection}</span>
          {wearRangeLabel && <span className="shrink-0 font-mono tabular-nums">{wearRangeLabel}</span>}
        </div>
      </div>

      {/* Footer Actions */}
      <div className="mt-3.5 flex items-center justify-between gap-2 border-t border-white/10 pt-3">
        {mode === 'shop' ? (
          <>
            <span className="font-mono text-xs font-bold text-[#F2CB7B] tabular-nums">
              {item.pointsPrice.toLocaleString()} NEX
            </span>
            <div className="flex items-center gap-1.5">
              {onPreview && (
                <button
                  type="button"
                  onClick={(e) => {
                    e.stopPropagation();
                    onPreview(item);
                  }}
                  title={lang === 'mn' ? 'Студид харах' : 'Inspect in Studio'}
                  aria-label={lang === 'mn' ? 'Студид харах' : 'Inspect in Studio'}
                  className="flex h-8 w-8 items-center justify-center rounded-lg border border-white/15 bg-white/[0.04] text-white/80 transition-colors hover:border-white/30 hover:text-white"
                >
                  <Eye className="h-3.5 w-3.5" />
                </button>
              )}
              {onRedeem && (
                <button
                  type="button"
                  onClick={(e) => {
                    e.stopPropagation();
                    onRedeem(item);
                  }}
                  className="inline-flex items-center gap-1.5 rounded-lg px-3 py-1.5 text-xs font-semibold text-white transition-all hover:brightness-110 active:scale-[0.98]"
                  style={{
                    backgroundColor: 'var(--nx-accent)',
                  }}
                >
                  <ShoppingBag className="h-3.5 w-3.5" />
                  <span>{lang === 'mn' ? 'Авах' : 'Redeem'}</span>
                </button>
              )}
            </div>
          </>
        ) : (
          <>
            <span className="truncate text-[11px] text-[var(--nx-muted)]">
              {item.weaponName || item.category}
            </span>
            <span className="font-mono text-[11px] font-semibold text-[var(--nx-accent)]">
              {selected ? (lang === 'mn' ? 'Сонгогдсон' : 'Selected') : lang === 'mn' ? 'Шалгах' : 'Inspect'}
            </span>
          </>
        )}
      </div>
    </motion.div>
  );
}
