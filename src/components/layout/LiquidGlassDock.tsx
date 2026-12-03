import { useEffect, useRef, useState } from 'react';
import {
  AnimatePresence,
  motion,
  useMotionValue,
  useReducedMotion,
  useSpring,
  useTransform,
  type MotionValue,
} from 'motion/react';
import { Compass, Gamepad2, Home, ShoppingBag, Sparkles, User } from 'lucide-react';
import { useNexora, type ActiveRoute } from '../../context/NexoraContext';
import { useRealtime } from '../../context/RealtimeContext';
import { SPRING_SNAPPY } from '../ui/MotionPrimitives';

interface DockItem {
  id: string;
  route: ActiveRoute;
  labelKey: string;
  icon: typeof Home;
}

const DOCK_ITEMS: DockItem[] = [
  { id: 'home', route: 'home', labelKey: 'navHome', icon: Home },
  { id: 'play', route: 'play', labelKey: 'navPlay', icon: Gamepad2 },
  { id: 'skinchanger', route: 'skinchanger', labelKey: 'navSkinchanger', icon: Sparkles },
  { id: 'community', route: 'community', labelKey: 'navCommunity', icon: Compass },
  { id: 'shop', route: 'shop', labelKey: 'navShop', icon: ShoppingBag },
  { id: 'profile', route: 'profile', labelKey: 'subProfile', icon: User },
];

function DockIconButton({
  item,
  label,
  isActive,
  isHovered,
  showBadge,
  mouseX,
  disableMagnify,
  reduceMotion,
  onHoverStart,
  onHoverEnd,
  onClick,
}: {
  item: DockItem;
  label: string;
  isActive: boolean;
  isHovered: boolean;
  showBadge: boolean;
  mouseX: MotionValue<number>;
  disableMagnify: boolean;
  reduceMotion: boolean;
  onHoverStart: () => void;
  onHoverEnd: () => void;
  onClick: () => void;
}) {
  const Icon = item.icon;
  const itemRef = useRef<HTMLDivElement>(null);

  const distance = useTransform(mouseX, (val) => {
    if (disableMagnify || val === Infinity) return 240;
    const rect = itemRef.current?.getBoundingClientRect();
    if (!rect || rect.width === 0) return 240;
    return val - (rect.left + rect.width / 2);
  });

  // Smooth Gaussian-like macOS dock magnification curve across neighboring icons
  const rawScale = useTransform(distance, [-140, -70, 0, 70, 140], [1, 1.15, 1.38, 1.15, 1]);
  const rawY = useTransform(distance, [-140, -70, 0, 70, 140], [0, -3.5, -10, -3.5, 0]);

  const smoothScale = useSpring(rawScale, { stiffness: 380, damping: 24, mass: 0.45 });
  const smoothY = useSpring(rawY, { stiffness: 380, damping: 24, mass: 0.45 });

  return (
    <div
      ref={itemRef}
      className="relative flex flex-col items-center"
      onMouseEnter={onHoverStart}
      onMouseLeave={onHoverEnd}
    >
      {/* Floating Animated Pill Tooltip above icon */}
      <AnimatePresence>
        {isHovered && (
          <motion.div
            initial={reduceMotion ? false : { opacity: 0, y: 8, scale: 0.9 }}
            animate={{ opacity: 1, y: 0, scale: 1 }}
            exit={reduceMotion ? undefined : { opacity: 0, y: 6, scale: 0.92 }}
            transition={SPRING_SNAPPY}
            className="pointer-events-none absolute -top-12 hidden sm:block whitespace-nowrap rounded-full border border-[var(--nx-border)] nx-glass-overlay px-3 py-1 text-[11px] font-semibold text-white shadow-xl"
          >
            {label}
          </motion.div>
        )}
      </AnimatePresence>

      <motion.button
        type="button"
        onClick={onClick}
        style={
          disableMagnify
            ? undefined
            : {
                scale: smoothScale,
                y: smoothY,
              }
        }
        whileTap={reduceMotion ? undefined : { scale: 0.92 }}
        aria-label={label}
        aria-current={isActive ? 'page' : undefined}
        className={`relative z-10 flex h-11 w-11 sm:h-11 sm:w-12 flex-col items-center justify-center rounded-full transition-colors origin-bottom ${
          isActive ? 'text-white' : 'text-[#CBD5E1] hover:text-white'
        }`}
      >
        {/* Sliding Neutral Refractive Optical Glass Bubble on Selected Icon */}
        {isActive && (
          <motion.span
            layoutId="nx-dock-active"
            transition={SPRING_SNAPPY}
            className="absolute inset-0.5 rounded-full border border-white/25 bg-white/[0.13] backdrop-blur-md shadow-[inset_0_1px_0_rgba(255,255,255,0.42),0_8px_20px_-6px_rgba(0,0,0,0.7)]"
            aria-hidden="true"
          />
        )}

        <Icon
          className={`relative z-10 h-[19px] w-[19px] transition-colors ${
            isActive ? 'text-white' : ''
          }`}
        />

        {/* Active accent micro-indicator */}
        {isActive && (
          <span
            className="relative z-10 mt-0.5 h-1 w-3 rounded-full bg-[var(--nx-accent)]"
            aria-hidden="true"
          />
        )}

        {/* Real notification/invite dot */}
        {showBadge && (
          <span
            className="absolute top-1.5 right-2 z-20 h-2 w-2 rounded-full bg-[#59D98E] shadow-[0_0_8px_#59D98E]"
            aria-hidden="true"
          />
        )}
      </motion.button>
    </div>
  );
}

export function LiquidGlassDock() {
  const { route, navigate, t, user, setAuthModalOpen, glassSettings, bgSettings } = useNexora();
  const { unreadNotificationCount, partyInvitations } = useRealtime();
  const reduceMotion = Boolean(useReducedMotion());

  const [hoveredIdx, setHoveredIdx] = useState<number | null>(null);
  const [hiddenByScroll, setHiddenByScroll] = useState(false);
  const [isDesktop, setIsDesktop] = useState(() =>
    typeof window !== 'undefined' ? window.matchMedia('(min-width: 1024px)').matches : true
  );
  const [desktopRevealed, setDesktopRevealed] = useState(false);
  const dockRef = useRef<HTMLDivElement>(null);
  const hideTimerRef = useRef<number>(0);
  const lastScrollY = useRef(0);
  const mouseX = useMotionValue<number>(Infinity);

  const visibleDesktop =
    glassSettings.navigationLayout === 'dock' || glassSettings.navigationLayout === 'hybrid';
  const disableMagnify =
    reduceMotion || bgSettings.performanceMode || !glassSettings.cursorInteraction;

  useEffect(() => {
    if (typeof window === 'undefined') return;
    const mq = window.matchMedia('(min-width: 1024px)');
    const sync = () => setIsDesktop(mq.matches);
    sync();
    mq.addEventListener('change', sync);
    return () => mq.removeEventListener('change', sync);
  }, []);

  useEffect(() => {
    if (!glassSettings.dockAutoHide || isDesktop) {
      setHiddenByScroll(false);
      return;
    }
    const onScroll = () => {
      const y = window.scrollY;
      if (y > 90 && y > lastScrollY.current + 6) {
        setHiddenByScroll(true);
      } else if (y < lastScrollY.current - 4 || y < 56) {
        setHiddenByScroll(false);
      }
      lastScrollY.current = y;
    };
    window.addEventListener('scroll', onScroll, { passive: true });
    return () => window.removeEventListener('scroll', onScroll);
  }, [glassSettings.dockAutoHide, isDesktop]);

  useEffect(() => () => clearTimeout(hideTimerRef.current), []);

  const isDesktopAutoHideActive = isDesktop && visibleDesktop && glassSettings.dockAutoHide;

  const openDesktopDock = () => {
    clearTimeout(hideTimerRef.current);
    setDesktopRevealed(true);
  };

  const scheduleCloseDesktopDock = () => {
    clearTimeout(hideTimerRef.current);
    hideTimerRef.current = window.setTimeout(() => {
      setDesktopRevealed(false);
      setHoveredIdx(null);
      mouseX.set(Infinity);
    }, 180);
  };

  useEffect(() => {
    if (!isDesktopAutoHideActive || !desktopRevealed) return;
    const onPointerMove = (e: PointerEvent) => {
      const dockEl = dockRef.current;
      const rect = dockEl?.getBoundingClientRect();
      const inBottomZone = e.clientY >= window.innerHeight - 96;
      const inDockRect =
        rect &&
        e.clientX >= rect.left - 16 &&
        e.clientX <= rect.right + 16 &&
        e.clientY >= rect.top - 24 &&
        e.clientY <= rect.bottom + 24;
      if (inBottomZone || inDockRect) {
        clearTimeout(hideTimerRef.current);
      } else {
        scheduleCloseDesktopDock();
      }
    };
    window.addEventListener('pointermove', onPointerMove, { passive: true });
    return () => window.removeEventListener('pointermove', onPointerMove);
  }, [desktopRevealed, isDesktopAutoHideActive]);

  const isTucked = isDesktopAutoHideActive ? !desktopRevealed : hiddenByScroll;

  const handleDockMove = (e: React.MouseEvent<HTMLDivElement>) => {
    if (isDesktopAutoHideActive) openDesktopDock();
    if (!disableMagnify) {
      mouseX.set(e.clientX);
    }
    if (!glassSettings.cursorInteraction || bgSettings.performanceMode) return;
    const el = dockRef.current;
    if (!el) return;
    const rect = el.getBoundingClientRect();
    el.style.setProperty('--spot-x', `${(e.clientX - rect.left).toFixed(1)}px`);
    el.style.setProperty('--spot-y', `${(e.clientY - rect.top).toFixed(1)}px`);
  };

  const handleDockLeave = () => {
    mouseX.set(Infinity);
    setHoveredIdx(null);
    if (isDesktopAutoHideActive) {
      scheduleCloseDesktopDock();
    }
  };

  const handleItemClick = (item: DockItem) => {
    if (item.route === 'profile' && !user) {
      setAuthModalOpen(true);
      return;
    }
    navigate(item.route, item.route === 'profile' && user ? user.id : null);
  };

  return (
    <>
      {/* Discreet bottom-edge reveal hotzone & iOS home indicator when desktop dock is auto-hidden */}
      {isDesktopAutoHideActive && !desktopRevealed && (
        <div
          onMouseEnter={openDesktopDock}
          onFocus={openDesktopDock}
          aria-hidden="true"
          className="fixed bottom-0 left-1/2 -translate-x-1/2 z-40 hidden lg:flex h-8 w-52 items-end justify-center pb-2 cursor-pointer"
        >
          <span className="h-1 w-14 rounded-full bg-white/25 shadow-[0_0_10px_rgba(0,0,0,0.65)] transition-all duration-200 hover:w-20 hover:bg-white/50" />
        </div>
      )}

      <div
        className={`fixed inset-x-0 bottom-[max(12px,env(safe-area-inset-bottom))] z-40 pointer-events-none justify-center px-3 ${
          visibleDesktop ? 'flex' : 'flex lg:hidden'
        }`}
      >
        <motion.nav
          ref={dockRef}
          data-testid="liquid-glass-dock"
          data-tucked={isTucked ? 'true' : 'false'}
          onMouseEnter={isDesktopAutoHideActive ? openDesktopDock : undefined}
          onMouseMove={handleDockMove}
          onMouseLeave={handleDockLeave}
          onFocus={isDesktopAutoHideActive ? openDesktopDock : undefined}
          onBlur={isDesktopAutoHideActive ? scheduleCloseDesktopDock : undefined}
          initial={false}
          animate={
            isTucked
              ? { y: 96, opacity: 0 }
              : { y: 0, opacity: 1 }
          }
          transition={reduceMotion ? { duration: 0 } : SPRING_SNAPPY}
          aria-label="Liquid Glass Dock"
          aria-hidden={isTucked || undefined}
          className={`${
            isTucked ? 'pointer-events-none' : 'pointer-events-auto'
          } relative flex items-center gap-1.5 sm:gap-2 rounded-full border border-[var(--nx-border)] nx-glass-chrome nx-glass-rim px-3 py-1.5 shadow-[0_22px_54px_-14px_rgba(0,0,0,0.88)]`}
        >
          {/* Cursor-reactive neutral optical glass highlight */}
          {glassSettings.cursorInteraction && (
            <span
              aria-hidden="true"
              className="pointer-events-none absolute inset-0 rounded-full opacity-90"
              style={{
                background:
                  'radial-gradient(190px circle at var(--spot-x, 50%) var(--spot-y, 50%), rgba(255,255,255,0.13), color-mix(in srgb, var(--nx-accent) 6%, transparent) 46%, transparent 72%)',
              }}
            />
          )}

          {DOCK_ITEMS.map((item, idx) => {
            const isActive =
              route === item.route ||
              (item.route === 'play' && (route === 'reservations' || route === 'match-lobby')) ||
              (item.route === 'community' && route === 'social');
            const showBadge =
              (item.id === 'community' && partyInvitations.length > 0) ||
              (item.id === 'profile' && unreadNotificationCount > 0);

            return (
              <DockIconButton
                key={item.id}
                item={item}
                label={t(item.labelKey)}
                isActive={isActive}
                isHovered={hoveredIdx === idx}
                showBadge={showBadge}
                mouseX={mouseX}
                disableMagnify={disableMagnify}
                reduceMotion={reduceMotion}
                onHoverStart={() => setHoveredIdx(idx)}
                onHoverEnd={() => setHoveredIdx((prev) => (prev === idx ? null : prev))}
                onClick={() => handleItemClick(item)}
              />
            );
          })}
        </motion.nav>
      </div>
    </>
  );
}
