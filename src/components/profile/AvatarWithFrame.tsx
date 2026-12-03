import { useState } from 'react';
import type { AnimatedAvatarFrameId, Language, UsernameGradientId } from '../../types/nexora';

export interface AvatarFramePreset {
  id: AnimatedAvatarFrameId;
  name: string;
  nameMn: string;
  primary: string;
  secondary: string;
  accent: string;
  ringStyle: 'conic' | 'lightning' | 'flame' | 'chrome' | 'prism' | 'galaxy' | 'glitch' | 'legend' | 'minimal';
}

export const AVATAR_FRAMES: AvatarFramePreset[] = [
  { id: 'default', name: 'Tactical Steel', nameMn: 'Стандарт Ган', primary: '#64748B', secondary: '#1E293B', accent: '#94A3B8', ringStyle: 'minimal' },
  { id: 'obsidian', name: 'Obsidian Silk', nameMn: 'Обсидиан Торго', primary: '#CBD5E1', secondary: '#0B0D12', accent: '#FFFFFF', ringStyle: 'chrome' },
  { id: 'electric-blue', name: 'Electric Blue', nameMn: 'Цахилгаан Хөх', primary: '#38BDF8', secondary: '#2563EB', accent: '#93C5FD', ringStyle: 'conic' },
  { id: 'purple-lightning', name: 'Purple Lightning', nameMn: 'Нил Ягаан Аянга', primary: '#A855F7', secondary: '#6366F1', accent: '#E879F9', ringStyle: 'lightning' },
  { id: 'golden-emperor', name: 'Golden Emperor', nameMn: 'Эзэн Хааны Алт', primary: '#F2CB7B', secondary: '#B45309', accent: '#FEF08A', ringStyle: 'conic' },
  { id: 'liquid-chrome', name: 'Liquid Chrome', nameMn: 'Шингэн Хром', primary: '#F8FAFC', secondary: '#475569', accent: '#E2E8F0', ringStyle: 'chrome' },
  { id: 'crimson-flame', name: 'Crimson Flame', nameMn: 'Галт Улаан', primary: '#EF4444', secondary: '#991B1B', accent: '#FB923C', ringStyle: 'flame' },
  { id: 'black-diamond', name: 'Black Diamond', nameMn: 'Хар Алмаз', primary: '#94A3B8', secondary: '#09090B', accent: '#E2E8F0', ringStyle: 'prism' },
  { id: 'cyberpunk', name: 'Cyberpunk Arc', nameMn: 'Киберпанк', primary: '#EC4899', secondary: '#22D3EE', accent: '#A855F7', ringStyle: 'lightning' },
  { id: 'aurora', name: 'Arctic Aurora', nameMn: 'Туйлын Туяа', primary: '#34D399', secondary: '#38BDF8', accent: '#8B5CF6', ringStyle: 'conic' },
  { id: 'galaxy', name: 'Deep Galaxy', nameMn: 'Гүн Галактик', primary: '#818CF8', secondary: '#1E1B4B', accent: '#FDE047', ringStyle: 'galaxy' },
  { id: 'emerald', name: 'Emerald Jade', nameMn: 'Маргад Номин', primary: '#10B981', secondary: '#065F46', accent: '#6EE7B7', ringStyle: 'flame' },
  { id: 'sakura', name: 'Sakura Twilight', nameMn: 'Сакура Дэлбээ', primary: '#FB7185', secondary: '#9D174D', accent: '#FBCFE8', ringStyle: 'conic' },
  { id: 'titanium', name: 'Brushed Titanium', nameMn: 'Титан Металл', primary: '#CBD5E1', secondary: '#334155', accent: '#659BFF', ringStyle: 'prism' },
  { id: 'glitch', name: 'Signal Glitch', nameMn: 'Дохионы Гажиг', primary: '#22D3EE', secondary: '#F43F5E', accent: '#FFFFFF', ringStyle: 'glitch' },
  { id: 'nexora-legend', name: 'NEXORA Legend', nameMn: 'NEXORA Домог', primary: '#F2CB7B', secondary: '#8B5CF6', accent: '#FFFFFF', ringStyle: 'legend' },
];

export const USERNAME_GRADIENTS: Array<{
  id: UsernameGradientId;
  name: string;
  nameMn: string;
  cssGradient: string;
}> = [
  { id: 'none', name: 'Solid Color', nameMn: 'Энгийн өнгө', cssGradient: '' },
  { id: 'obsidian-silver', name: 'Liquid Silver', nameMn: 'Шингэн Мөнгө', cssGradient: 'linear-gradient(110deg, #F8FAFC 0%, #94A3B8 48%, #FFFFFF 100%)' },
  { id: 'electric-cyan', name: 'Electric Cyan', nameMn: 'Цахилгаан Цэнхэр', cssGradient: 'linear-gradient(110deg, #659BFF 0%, #38BDF8 50%, #A5F3FC 100%)' },
  { id: 'imperial-gold', name: 'Imperial Gold', nameMn: 'Алтан Титэм', cssGradient: 'linear-gradient(110deg, #F2CB7B 0%, #FEF08A 48%, #D97706 100%)' },
  { id: 'aurora-emerald', name: 'Aurora Emerald', nameMn: 'Туйлын Маргад', cssGradient: 'linear-gradient(110deg, #34D399 0%, #22D3EE 52%, #A78BFA 100%)' },
  { id: 'cyber-magenta', name: 'Ultraviolet', nameMn: 'Хэт Ягаан', cssGradient: 'linear-gradient(110deg, #F472B6 0%, #A855F7 50%, #38BDF8 100%)' },
  { id: 'crimson-ember', name: 'Crimson Ember', nameMn: 'Галт Улаан', cssGradient: 'linear-gradient(110deg, #F87171 0%, #F97316 50%, #FDE047 100%)' },
];

export function resolveAvatarFrame(frameId?: string | null): AvatarFramePreset {
  return AVATAR_FRAMES.find((f) => f.id === frameId) || AVATAR_FRAMES[0];
}

export type AvatarSize = 'xs' | 'sm' | 'md' | 'lg' | 'xl' | '2xl';

const SIZE_PX: Record<AvatarSize, number> = {
  xs: 28,
  sm: 36,
  md: 48,
  lg: 72,
  xl: 108,
  '2xl': 132,
};

export function AvatarWithFrame({
  src,
  alt,
  frameId = 'default',
  size = 'md',
  isOnline,
  accentColor,
  className = '',
}: {
  src?: string | null;
  alt: string;
  frameId?: string | null;
  size?: AvatarSize;
  isOnline?: boolean;
  accentColor?: string;
  className?: string;
}) {
  const [imgFailed, setImgFailed] = useState(false);
  const preset = resolveAvatarFrame(frameId);
  const px = SIZE_PX[size];
  const pad = size === 'xs' ? 2 : size === 'sm' ? 2.5 : size === 'md' ? 3 : size === 'lg' ? 4 : 5;
  const primary = frameId === 'default' && accentColor ? accentColor : preset.primary;

  const isAnimatedRing = preset.id !== 'default';
  const showImage = Boolean(src && src.trim().length > 0 && !imgFailed);

  return (
    <div
      className={`relative inline-flex shrink-0 items-center justify-center select-none ${className}`}
      style={{ width: px, height: px }}
    >
      {/* Ambient Outer Glow for High-Tier Frames */}
      {isAnimatedRing && size !== 'xs' && (
        <span
          aria-hidden="true"
          className="nx-frame-pulse pointer-events-none absolute -inset-1 rounded-full blur-md"
          style={{
            background: `radial-gradient(circle, ${primary}66 0%, ${preset.secondary}22 65%, transparent 80%)`,
          }}
        />
      )}

      {/* Animated Rotating Frame Chassis */}
      <span
        aria-hidden="true"
        className={`pointer-events-none absolute inset-0 rounded-full ${
          preset.ringStyle === 'lightning'
            ? 'nx-frame-spin-fast'
            : preset.ringStyle === 'glitch'
            ? 'nx-frame-glitch'
            : isAnimatedRing
            ? 'nx-frame-spin'
            : ''
        }`}
        style={{
          padding: pad,
          background:
            preset.ringStyle === 'chrome'
              ? `conic-gradient(from 0deg, ${preset.secondary}, ${primary}, ${preset.accent}, ${preset.secondary}, ${primary})`
              : preset.ringStyle === 'legend'
              ? `conic-gradient(from 0deg, #F2CB7B, #8B5CF6, #FFFFFF, #F2CB7B, #38BDF8, #F2CB7B)`
              : preset.ringStyle === 'glitch'
              ? `conic-gradient(from 45deg, #22D3EE 0deg 90deg, #F43F5E 90deg 180deg, #090B12 180deg 270deg, #FFFFFF 270deg 360deg)`
              : `conic-gradient(from 0deg, ${primary}, ${preset.secondary}, ${preset.accent}, ${primary})`,
          WebkitMask: 'linear-gradient(#fff 0 0) content-box, linear-gradient(#fff 0 0)',
          WebkitMaskComposite: 'xor',
          maskComposite: 'exclude',
        }}
      />

      {/* Counter-rotating Star / Crest Orbit for Galaxy & Legend */}
      {(preset.ringStyle === 'galaxy' || preset.ringStyle === 'legend' || preset.ringStyle === 'prism') &&
        size !== 'xs' && (
          <svg
            aria-hidden="true"
            viewBox="0 0 100 100"
            className="nx-frame-spin-rev pointer-events-none absolute -inset-[3px] h-[calc(100%+6px)] w-[calc(100%+6px)]"
          >
            <polygon points="50,1 52.8,7 50,10 47.2,7" fill={preset.accent} />
            <polygon points="99,50 93,52.8 90,50 93,47.2" fill={primary} />
            <polygon points="50,99 47.2,93 50,90 52.8,93" fill={preset.accent} />
            <polygon points="1,50 7,47.2 10,50 7,52.8" fill={primary} />
          </svg>
        )}

      {/* Inner Avatar Container */}
      <div
        className="relative h-full w-full overflow-hidden rounded-full bg-[#090B12]"
        style={{
          margin: pad,
          width: px - pad * 2,
          height: px - pad * 2,
        }}
      >
        {showImage ? (
          <img
            src={src!}
            alt={alt}
            referrerPolicy="no-referrer"
            onError={() => setImgFailed(true)}
            className="h-full w-full object-cover object-top"
          />
        ) : (
          <div className="flex h-full w-full items-center justify-center bg-[#0D1017]">
            <svg viewBox="0 0 48 48" className="h-[64%] w-[64%]" aria-hidden="true">
              <defs>
                <linearGradient id={`op-${preset.id}`} x1="0" y1="0" x2="1" y2="1">
                  <stop offset="0%" stopColor={primary} />
                  <stop offset="100%" stopColor={preset.accent} />
                </linearGradient>
              </defs>
              <circle cx="24" cy="17" r="7.5" fill={`url(#op-${preset.id})`} opacity="0.88" />
              <path
                d="M11 40 C11 31.5, 16.5 27, 24 27 C31.5 27, 37 31.5, 37 40"
                fill={`url(#op-${preset.id})`}
                opacity="0.72"
              />
            </svg>
          </div>
        )}
      </div>

      {/* Real Online Presence Indicator (no pulsing dot noise on headers; reflects verified last_seen_at) */}
      {typeof isOnline === 'boolean' && (
        <span
          title={isOnline ? 'Online' : 'Offline'}
          className={`absolute bottom-0 right-0 z-20 rounded-full border-2 border-[#090B12] ${
            size === 'xs' || size === 'sm' ? 'h-2.5 w-2.5' : 'h-3.5 w-3.5'
          } ${isOnline ? 'bg-[#59D98E]' : 'bg-[#64748B]'}`}
        />
      )}
    </div>
  );
}

export function StyledUsername({
  name,
  gradientId = 'none',
  color,
  className = '',
}: {
  name: string;
  gradientId?: string | null;
  color?: string | null;
  className?: string;
}) {
  const preset = USERNAME_GRADIENTS.find((g) => g.id === gradientId);
  if (preset && preset.cssGradient) {
    return (
      <span
        className={`nx-username-gradient font-display ${className}`}
        style={{ backgroundImage: preset.cssGradient }}
      >
        {name}
      </span>
    );
  }
  return (
    <span className={`font-display ${className}`} style={color ? { color } : undefined}>
      {name}
    </span>
  );
}

export function FramePreviewLabel(preset: AvatarFramePreset, lang: Language): string {
  return lang === 'mn' ? preset.nameMn : preset.name;
}
