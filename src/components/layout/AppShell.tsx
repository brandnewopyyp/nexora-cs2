import { useCallback, useEffect, useId, useRef, useState } from 'react';
import type { MouseEvent, ReactNode } from 'react';
import { AnimatePresence, motion, useReducedMotion } from 'motion/react';
import {
  ChevronDown,
  ChevronLeft,
  ChevronRight,
  Compass,
  Crown,
  Gamepad2,
  Gift,
  History,
  Home,
  Languages,
  LogOut,
  Menu,
  MessageSquare,
  Palette,
  Search,
  Server,
  Settings,
  Shield,
  ShoppingBag,
  SlidersHorizontal,
  Sparkles,
  Swords,
  Trophy,
  User,
  UserCheck,
  Users,
  X,
} from 'lucide-react';
import { useNexora, type ActiveRoute } from '../../context/NexoraContext';
import { useRealtime } from '../../context/RealtimeContext';
import { AvatarWithFrame } from '../profile/AvatarWithFrame';
import { EloProgressBar, RankBadge, RoleBadges } from '../ranks/RankBadge';
import { NotificationCenter } from '../notifications/NotificationCenter';
import { PartyBar } from '../social/PartyBar';
import { DynamicIsland } from './DynamicIsland';
import { GlassControlCenter } from './GlassControlCenter';
import { LiquidGlassDock } from './LiquidGlassDock';
import { EASE_EXPO, MagneticButton, SPRING_GENTLE, SPRING_SNAPPY } from '../ui/MotionPrimitives';
import { SteamIcon } from '../ui/SteamIcon';

interface NavSubItem {
  labelKey: string;
  route: ActiveRoute;
  filter?: string;
}

interface NavGroup {
  id: string;
  labelKey: string;
  icon: typeof Home;
  route: ActiveRoute;
  subItems?: NavSubItem[];
}

const NAV_GROUPS: NavGroup[] = [
  { id: 'home', labelKey: 'navHome', icon: Home, route: 'home' },
  {
    id: 'leaderboards',
    labelKey: 'navLeaderboards',
    icon: Trophy,
    route: 'leaderboards',
    subItems: [
      { labelKey: 'subOverallRanking', route: 'leaderboards', filter: 'overall' },
      { labelKey: 'subMatchHistory', route: 'matches' },
    ],
  },
  {
    id: 'play',
    labelKey: 'navPlay',
    icon: Gamepad2,
    route: 'play',
    subItems: [
      { labelKey: 'subAllServers', route: 'play', filter: 'All' },
      { labelKey: 'subMatchLobby', route: 'match-lobby' },
      { labelKey: 'subPrivateServers', route: 'reservations' },
    ],
  },
  {
    id: 'tournaments',
    labelKey: 'navTournaments',
    icon: Trophy,
    route: 'tournaments',
    subItems: [
      { labelKey: 'subBrackets', route: 'tournaments' },
      { labelKey: 'subMatchLobby', route: 'match-lobby' },
    ],
  },
  {
    id: 'skinchanger',
    labelKey: 'navSkinchanger',
    icon: Sparkles,
    route: 'skinchanger',
    subItems: [
      { labelKey: 'sub3DInspect', route: 'skinchanger', filter: '3d' },
      { labelKey: 'subCosmeticCollection', route: 'skinchanger', filter: 'All' },
      { labelKey: 'subSavedPresets', route: 'skinchanger', filter: 'presets' },
    ],
  },
  {
    id: 'shop',
    labelKey: 'navShop',
    icon: ShoppingBag,
    route: 'shop',
    subItems: [
      { labelKey: 'subShop', route: 'shop', filter: 'shop' },
      { labelKey: 'subGiftInventory', route: 'shop', filter: 'inventory' },
      { labelKey: 'subPointsBalance', route: 'perks', filter: 'ledger' },
    ],
  },
  {
    id: 'rewards',
    labelKey: 'navRewards',
    icon: Gift,
    route: 'perks',
    subItems: [
      { labelKey: 'subDailyRewards', route: 'perks', filter: 'checkin' },
      { labelKey: 'subChallenges', route: 'perks', filter: 'challenges' },
      { labelKey: 'subAchievements', route: 'perks', filter: 'achievements' },
    ],
  },
  {
    id: 'community',
    labelKey: 'navCommunity',
    icon: Compass,
    route: 'community',
    subItems: [
      { labelKey: 'subCommunityChat', route: 'community', filter: 'ch_general' },
      { labelKey: 'subNews', route: 'community', filter: 'feed' },
      { labelKey: 'subPlayerFinder', route: 'community', filter: 'finder' },
      { labelKey: 'subReviews', route: 'community', filter: 'reviews' },
      { labelKey: 'subDiscord', route: 'community', filter: 'discord' },
    ],
  },
  {
    id: 'clans',
    labelKey: 'navClans',
    icon: Swords,
    route: 'clans',
    subItems: [
      { labelKey: 'subClanWars', route: 'clans', filter: 'territories' },
      { labelKey: 'subClanDirectory', route: 'clans', filter: 'directory' },
      { labelKey: 'subCreateClan', route: 'clans', filter: 'create' },
    ],
  },
  {
    id: 'fairplay',
    labelKey: 'navFairPlay',
    icon: Shield,
    route: 'fairplay',
    subItems: [
      { labelKey: 'subRules', route: 'fairplay', filter: 'rules' },
      { labelKey: 'subBansMutes', route: 'fairplay', filter: 'bans' },
      { labelKey: 'subReportAppeal', route: 'fairplay', filter: 'report' },
    ],
  },
  {
    id: 'staff',
    labelKey: 'navStaff',
    icon: UserCheck,
    route: 'staff',
    subItems: [
      { labelKey: 'subStaffDirectory', route: 'staff', filter: 'directory' },
      { labelKey: 'subTickets', route: 'staff', filter: 'tickets' },
      { labelKey: 'subAdminDashboard', route: 'admin' },
    ],
  },
  {
    id: 'settings',
    labelKey: 'navSettings',
    icon: Settings,
    route: 'settings',
    subItems: [
      { labelKey: 'subProfile', route: 'profile' },
      { labelKey: 'subAccount', route: 'settings', filter: 'account' },
      { labelKey: 'subGlassAppearance', route: 'settings', filter: 'appearance' },
      { labelKey: 'subThemes', route: 'settings', filter: 'themes' },
      { labelKey: 'subBackground', route: 'settings', filter: 'background' },
    ],
  },
];

export function NexoraLogo({ compact = false }: { compact?: boolean }) {
  const gradId = `nxLogoGrad-${useId().replace(/:/g, '')}`;
  return (
    <div className="flex items-center gap-2.5 select-none">
      <motion.svg
        viewBox="0 0 36 36"
        className="h-8 w-8 shrink-0"
        aria-hidden="true"
        whileHover={{ rotate: 12, scale: 1.06 }}
        transition={SPRING_SNAPPY}
      >
        <defs>
          <linearGradient id={gradId} x1="0" y1="0" x2="1" y2="1">
            <stop offset="0%" stopColor="var(--nx-accent)" />
            <stop offset="100%" stopColor="var(--nx-accent-2)" />
          </linearGradient>
        </defs>
        <polygon
          points="18,2 33,10.5 33,25.5 18,34 3,25.5 3,10.5"
          fill="rgba(10,12,17,0.92)"
          stroke={`url(#${gradId})`}
          strokeWidth="2"
        />
        <path
          d="M12 24V12L24 24V12"
          fill="none"
          stroke={`url(#${gradId})`}
          strokeWidth="2.6"
          strokeLinecap="round"
          strokeLinejoin="round"
        />
      </motion.svg>
      <AnimatePresence initial={false}>
        {!compact && (
          <motion.span
            key="logo-text"
            initial={{ opacity: 0, x: -6 }}
            animate={{ opacity: 1, x: 0 }}
            exit={{ opacity: 0, x: -6 }}
            transition={{ duration: 0.18, ease: EASE_EXPO }}
            className="font-display text-sm font-bold tracking-tight whitespace-nowrap text-[var(--nx-text)]"
          >
            NEXORA <span className="text-[var(--nx-accent)]">CS2</span>
          </motion.span>
        )}
      </AnimatePresence>
    </div>
  );
}

export function AppShell({ children }: { children: ReactNode }) {
  const {
    route,
    subFilter,
    navigate,
    lang,
    setLang,
    t,
    user,
    setAuthModalOpen,
    setCommandOpen,
    networkState,
    logout,
    toast,
  } = useNexora();

  const {
    user: authUser,
    apiFetch,
    glassSettings,
    bgSettings,
  } = useNexora();
  const {
    friendsDrawerOpen,
    setFriendsDrawerOpen,
    chatDrawerOpen,
    setChatDrawerOpen,
    onEvent,
  } = useRealtime();

  const reduceMotion = useReducedMotion();
  const [sidebarCollapsed, setSidebarCollapsed] = useState(false);
  const [mobileMenuOpen, setMobileMenuOpen] = useState(false);
  const [controlCenterOpen, setControlCenterOpen] = useState(false);
  const [scrolled, setScrolled] = useState(false);
  // All submenus collapsed by default; only ONE expanded at a time
  const [openGroupId, setOpenGroupId] = useState<string | null>(null);
  const [hoveredGroupId, setHoveredGroupId] = useState<string | null>(null);
  const [hoveredTooltip, setHoveredTooltip] = useState<{ label: string; top: number } | null>(null);
  const [profileMenuOpen, setProfileMenuOpen] = useState(false);
  const [pendingFriendCount, setPendingFriendCount] = useState(0);
  const [totalDmUnread, setTotalDmUnread] = useState(0);

  const profileRef = useRef<HTMLDivElement | null>(null);
  const headerRef = useRef<HTMLElement | null>(null);

  const showDesktopSidebar =
    glassSettings.navigationLayout === 'sidebar' || glassSettings.navigationLayout === 'hybrid';
  const showDesktopDock =
    glassSettings.navigationLayout === 'dock' || glassSettings.navigationLayout === 'hybrid';

  const refreshBadges = useCallback(async () => {
    if (!authUser) {
      setPendingFriendCount(0);
      setTotalDmUnread(0);
      return;
    }
    try {
      const [frRes, dmRes] = await Promise.all([
        apiFetch<{ incomingRequests?: unknown[] }>('/api/friends'),
        apiFetch<{ conversations?: Array<{ unreadCount?: number }> }>('/api/dm/conversations'),
      ]);
      setPendingFriendCount(Array.isArray(frRes.incomingRequests) ? frRes.incomingRequests.length : 0);
      const unread = (dmRes.conversations || []).reduce((acc, c) => acc + (c.unreadCount || 0), 0);
      setTotalDmUnread(unread);
    } catch {
      // ignore transient network errors
    }
  }, [apiFetch, authUser]);

  useEffect(() => {
    refreshBadges();
    const off = onEvent((ev) => {
      if (
        ev.eventType === 'friend_request' ||
        ev.eventType === 'friend_updated' ||
        ev.eventType === 'dm_message'
      ) {
        refreshBadges();
      }
    });
    return off;
  }, [onEvent, refreshBadges]);

  useEffect(() => {
    const onOutside = (e: globalThis.MouseEvent) => {
      if (profileRef.current && !profileRef.current.contains(e.target as Node)) {
        setProfileMenuOpen(false);
      }
    };
    const onScroll = () => {
      const next = window.scrollY > 18;
      setScrolled((prev) => (prev === next ? prev : next));
    };
    window.addEventListener('mousedown', onOutside);
    window.addEventListener('scroll', onScroll, { passive: true });
    return () => {
      window.removeEventListener('mousedown', onOutside);
      window.removeEventListener('scroll', onScroll);
    };
  }, []);

  useEffect(() => {
    const el = headerRef.current;
    if (!el || typeof document === 'undefined') return;
    const syncHeaderHeight = () => {
      const rect = el.getBoundingClientRect();
      // Header height + 12px top sticky offset
      const total = Math.max(64, Math.round(rect.height + 14));
      document.documentElement.style.setProperty('--nx-header-height', `${total}px`);
    };
    syncHeaderHeight();
    if (typeof ResizeObserver !== 'undefined') {
      const ro = new ResizeObserver(syncHeaderHeight);
      ro.observe(el);
      return () => ro.disconnect();
    }
    window.addEventListener('resize', syncHeaderHeight);
    return () => window.removeEventListener('resize', syncHeaderHeight);
  }, []);

  const toggleGroup = useCallback((id: string) => {
    setOpenGroupId((prev) => (prev === id ? null : id));
  }, []);

  const handleRowSpotMove = useCallback((e: MouseEvent<HTMLDivElement>) => {
    if (!glassSettings.cursorInteraction || bgSettings.performanceMode) return;
    const rect = e.currentTarget.getBoundingClientRect();
    e.currentTarget.style.setProperty('--row-x', `${e.clientX - rect.left}px`);
    e.currentTarget.style.setProperty('--row-y', `${e.clientY - rect.top}px`);
  }, [bgSettings.performanceMode, glassSettings.cursorInteraction]);

  const handleHeaderSpotMove = useCallback((e: MouseEvent<HTMLElement>) => {
    if (!glassSettings.cursorInteraction || bgSettings.performanceMode || !headerRef.current) return;
    const rect = headerRef.current.getBoundingClientRect();
    headerRef.current.style.setProperty('--spot-x', `${(e.clientX - rect.left).toFixed(1)}px`);
    headerRef.current.style.setProperty('--spot-y', `${(e.clientY - rect.top).toFixed(1)}px`);
  }, [bgSettings.performanceMode, glassSettings.cursorInteraction]);

  const renderSidebarLinks = (isMobile = false) => {
    const isCollapsed = sidebarCollapsed && !isMobile;

    return (
      <nav className="flex-1 overflow-y-auto overflow-x-hidden px-2 py-2.5 space-y-0.5">
        {NAV_GROUPS.map((grp) => {
          const Icon = grp.icon;
          const isRouteActive =
            route === grp.route ||
            (grp.id === 'leaderboards' && route === 'matches') ||
            (grp.id === 'play' && (route === 'reservations' || route === 'match-lobby')) ||
            (grp.id === 'community' && (route === 'community' || route === 'social')) ||
            (grp.id === 'staff' && route === 'admin') ||
            (grp.id === 'settings' &&
              (route === 'settings' ||
                route === 'profile' ||
                route === 'settings-glass' ||
                route === 'settings-themes' ||
                route === 'settings-background' ||
                route === 'settings-account'));

          const isExpanded = openGroupId === grp.id;
          const isHovered = hoveredGroupId === grp.id;

          return (
            <div
              key={grp.id}
              className="relative"
              onMouseEnter={(e) => {
                setHoveredGroupId(grp.id);
                if (isCollapsed) {
                  const rect = e.currentTarget.getBoundingClientRect();
                  setHoveredTooltip({ label: t(grp.labelKey), top: rect.top + rect.height / 2 });
                }
              }}
              onMouseLeave={() => {
                setHoveredGroupId((p) => (p === grp.id ? null : p));
                if (isCollapsed) {
                  setHoveredTooltip(null);
                }
              }}
            >
              <div
                onMouseMove={handleRowSpotMove}
                className={`group/nav relative flex h-[38px] items-center rounded-full transition-colors ${
                  isRouteActive
                    ? 'text-white'
                    : 'text-[#C6CEDD] hover:text-white'
                }`}
              >
                {/* Sliding Neutral Optical Glass Capsule */}
                {isRouteActive && (
                  <motion.span
                    layoutId={isMobile ? 'nx-nav-active-mobile' : 'nx-nav-active-desktop'}
                    transition={SPRING_SNAPPY}
                    className="absolute inset-0 rounded-full border border-white/20 bg-white/[0.11] shadow-[inset_0_1px_0_rgba(255,255,255,0.28),0_8px_18px_-10px_rgba(0,0,0,0.65)]"
                    aria-hidden="true"
                  >
                    <span className="absolute left-2 top-1/2 -translate-y-1/2 h-3.5 w-[2.5px] rounded-full bg-[var(--nx-accent)]" />
                  </motion.span>
                )}

                {/* Cursor-following optical glass reflection inside nav row */}
                <span
                  className="pointer-events-none absolute inset-0 rounded-full opacity-0 transition-opacity duration-200 group-hover/nav:opacity-100"
                  style={{
                    background:
                      'radial-gradient(120px circle at var(--row-x, 50%) var(--row-y, 50%), rgba(255,255,255,0.11), transparent 74%)',
                  }}
                  aria-hidden="true"
                />

                <button
                  type="button"
                  onClick={() => {
                    navigate(grp.route);
                    if (isMobile) setMobileMenuOpen(false);
                  }}
                  className={`relative z-10 flex flex-1 items-center h-full min-w-0 focus-visible:outline-none ${
                    isCollapsed ? 'justify-center px-0' : 'gap-2.5 pl-4 pr-1'
                  }`}
                >
                  <motion.span
                    animate={
                      isHovered && !reduceMotion
                        ? { scale: 1.15, rotate: isRouteActive ? 0 : -6, y: -0.5 }
                        : isRouteActive && !reduceMotion
                        ? { scale: 1.04, rotate: 0, y: 0 }
                        : { scale: 1, rotate: 0, y: 0 }
                    }
                    transition={SPRING_SNAPPY}
                    className="flex items-center justify-center shrink-0"
                  >
                    <Icon
                      className={`h-[17px] w-[17px] transition-colors ${
                        isRouteActive
                          ? 'text-[var(--nx-accent)] drop-shadow-[0_0_8px_color-mix(in_srgb,var(--nx-accent)_55%,transparent)]'
                          : 'text-[#CBD5E1] group-hover/nav:text-white'
                      }`}
                    />
                  </motion.span>

                  <AnimatePresence initial={false}>
                    {!isCollapsed && (
                      <motion.span
                        key="label"
                        initial={reduceMotion ? false : { opacity: 0, x: -4 }}
                        animate={{ opacity: 1, x: 0 }}
                        exit={reduceMotion ? undefined : { opacity: 0, x: -4 }}
                        transition={{ duration: 0.16, ease: EASE_EXPO }}
                        className="truncate text-[13px] font-medium whitespace-nowrap"
                      >
                        {t(grp.labelKey)}
                      </motion.span>
                    )}
                  </AnimatePresence>
                </button>

                {grp.subItems && !isCollapsed && (
                  <button
                    type="button"
                    onClick={() => toggleGroup(grp.id)}
                    className="relative z-10 mr-1 flex h-7 w-7 items-center justify-center rounded-md text-[var(--nx-muted)] hover:bg-white/10 hover:text-[var(--nx-text)] transition-colors"
                    aria-label="Toggle submenu"
                    aria-expanded={isExpanded}
                  >
                    <motion.span
                      animate={{ rotate: isExpanded ? 180 : 0 }}
                      transition={SPRING_SNAPPY}
                      className="flex items-center justify-center"
                    >
                      <ChevronDown className="h-3.5 w-3.5" />
                    </motion.span>
                  </button>
                )}
              </div>

              {/* Smooth Accordion Submenu (Single-expanded, Staggered Children) */}
              <AnimatePresence initial={false}>
                {grp.subItems && isExpanded && !isCollapsed && (
                  <motion.div
                    key={`${grp.id}-sub`}
                    initial={reduceMotion ? false : { height: 0, opacity: 0 }}
                    animate={{ height: 'auto', opacity: 1 }}
                    exit={reduceMotion ? undefined : { height: 0, opacity: 0 }}
                    transition={{ duration: 0.24, ease: EASE_EXPO }}
                    className="overflow-hidden"
                  >
                    <div className="my-1 ml-4 border-l border-white/10 pl-2.5 space-y-0.5">
                      {grp.subItems.map((sub, idx) => {
                        const subActive =
                          route === sub.route &&
                          (!sub.filter || subFilter === sub.filter);
                        return (
                          <motion.button
                            key={`${grp.id}-${sub.labelKey}`}
                            type="button"
                            initial={reduceMotion ? false : { opacity: 0, x: -6 }}
                            animate={{ opacity: 1, x: 0 }}
                            transition={{ duration: 0.18, delay: idx * 0.03, ease: EASE_EXPO }}
                            onClick={() => {
                              navigate(sub.route, sub.filter ?? null);
                              if (isMobile) setMobileMenuOpen(false);
                            }}
                            className={`flex h-8 w-full items-center rounded-md px-2 text-left text-xs transition-colors truncate ${
                              subActive
                                ? 'bg-[var(--nx-accent)]/12 text-[var(--nx-accent)] font-semibold'
                                : 'text-[var(--nx-muted)] hover:bg-white/5 hover:text-[var(--nx-text)]'
                            }`}
                          >
                            {t(sub.labelKey)}
                          </motion.button>
                        );
                      })}
                    </div>
                  </motion.div>
                )}
              </AnimatePresence>
            </div>
          );
        })}
      </nav>
    );
  };

  return (
    <div className="relative z-10 flex min-h-screen text-[var(--nx-text)]">
      {/* Desktop Floating Neutral Optical Glass Sidebar (216px expanded / 66px collapsed) */}
      {showDesktopSidebar && (
        <motion.aside
          data-testid="floating-glass-sidebar"
          initial={false}
          animate={{ width: sidebarCollapsed ? 66 : 216 }}
          transition={reduceMotion ? { duration: 0 } : SPRING_SNAPPY}
          className="hidden lg:flex flex-col shrink-0 m-3 mr-0 rounded-[24px] border border-[var(--nx-border)] nx-glass-chrome nx-glass-rim sticky top-3 h-[calc(100vh-24px)] z-40 overflow-hidden shadow-[0_20px_54px_-18px_rgba(0,0,0,0.75)]"
        >
          <div
            className={`flex h-14 items-center border-b border-[var(--nx-border)] ${
              sidebarCollapsed ? 'justify-center px-2' : 'justify-between px-3.5'
            }`}
          >
            {!sidebarCollapsed && (
              <button
                type="button"
                onClick={() => navigate('home')}
                className="focus:outline-none min-w-0"
              >
                <NexoraLogo compact={false} />
              </button>
            )}
            <motion.button
              type="button"
              whileHover={{ scale: 1.06 }}
              whileTap={{ scale: 0.92 }}
              onClick={() => {
                setHoveredTooltip(null);
                setSidebarCollapsed((c) => !c);
              }}
              className="flex h-8 w-8 items-center justify-center rounded-full border border-transparent text-white/80 hover:border-[var(--nx-border)] hover:bg-white/10 hover:text-white transition-colors shrink-0"
              aria-label="Toggle sidebar"
              title={sidebarCollapsed ? (lang === 'mn' ? 'Тэлэх' : 'Expand sidebar') : (lang === 'mn' ? 'Хураах' : 'Collapse sidebar')}
            >
              {sidebarCollapsed ? <ChevronRight className="h-4 w-4" /> : <ChevronLeft className="h-4 w-4" />}
            </motion.button>
          </div>

          {renderSidebarLinks(false)}

          {/* Floating Animated Tooltip in 68px Collapsed Mode (unclipped outside scrolling nav) */}
          <AnimatePresence>
            {sidebarCollapsed && hoveredTooltip && (
              <motion.div
                key={hoveredTooltip.label}
                initial={reduceMotion ? false : { opacity: 0, x: -6, scale: 0.94 }}
                animate={{ opacity: 1, x: 0, scale: 1 }}
                exit={reduceMotion ? undefined : { opacity: 0, x: -6, scale: 0.94 }}
                transition={SPRING_SNAPPY}
                style={{ top: hoveredTooltip.top }}
                className="pointer-events-none fixed left-[88px] -translate-y-1/2 z-50"
              >
                <div className="rounded-full border border-[var(--nx-border)] nx-glass-overlay px-3 py-1.5 text-xs font-semibold text-white shadow-2xl whitespace-nowrap">
                  {hoveredTooltip.label}
                </div>
              </motion.div>
            )}
          </AnimatePresence>

          <AnimatePresence initial={false}>
            {!sidebarCollapsed && (
              <motion.div
                key="sidebar-footer"
                initial={reduceMotion ? false : { opacity: 0 }}
                animate={{ opacity: 1 }}
                exit={reduceMotion ? undefined : { opacity: 0 }}
                transition={{ duration: 0.18 }}
                className="border-t border-[var(--nx-border)] px-3.5 pt-2.5 pb-16 text-[11px] text-[var(--nx-muted)]"
              >
                <div className="flex items-center justify-between">
                  <span className="truncate">{lang === 'mn' ? 'Улаанбаатар · MN' : 'Ulaanbaatar · MN'}</span>
                  <span className="font-mono text-[10px] text-white/60">128-Tick</span>
                </div>
              </motion.div>
            )}
          </AnimatePresence>
        </motion.aside>
      )}

      {/* Mobile Drawer */}
      <AnimatePresence>
        {mobileMenuOpen && (
          <div className="fixed inset-0 z-50 lg:hidden flex">
            <motion.div
              initial={{ opacity: 0 }}
              animate={{ opacity: 1 }}
              exit={{ opacity: 0 }}
              transition={{ duration: 0.2 }}
              className="fixed inset-0 bg-black/70"
              onClick={() => setMobileMenuOpen(false)}
            />
            <motion.aside
              initial={{ x: '-100%' }}
              animate={{ x: 0 }}
              exit={{ x: '-100%' }}
              transition={SPRING_GENTLE}
              className="relative z-10 flex w-68 max-w-[82vw] flex-col nx-glass-overlay nx-glass-rim border border-white/15 m-2.5 rounded-[24px] h-[calc(100vh-20px)] overflow-hidden"
            >
              <div className="flex h-14 items-center justify-between border-b border-white/10 px-4">
                <NexoraLogo />
                <button
                  type="button"
                  onClick={() => setMobileMenuOpen(false)}
                  className="rounded-xl p-1.5 text-[var(--nx-muted)] hover:bg-white/10 hover:text-white"
                >
                  <X className="h-5 w-5" />
                </button>
              </div>
              {renderSidebarLinks(true)}
            </motion.aside>
          </div>
        )}
      </AnimatePresence>

      {/* Main Content Area — reserves bottom space for mobile dock or pinned desktop dock */}
      <div
        className={`flex flex-1 flex-col min-w-0 pb-24 ${
          showDesktopDock && !glassSettings.dockAutoHide ? 'lg:pb-28' : 'lg:pb-10'
        }`}
      >
        {/* Floating Liquid Glass Top Navigation Bar */}
        <header
          ref={headerRef}
          data-testid="floating-top-nav"
          onMouseMove={handleHeaderSpotMove}
          className={`group/header sticky top-3 z-30 mx-3 sm:mx-4 lg:mx-5 mt-3 flex h-[58px] sm:h-[60px] items-center justify-between gap-2 sm:gap-3 rounded-[24px] border border-[var(--nx-border)] nx-glass-chrome nx-glass-rim px-2.5 sm:px-4 transition-all duration-300 ${
            scrolled
              ? 'shadow-[0_22px_54px_-16px_rgba(0,0,0,0.84)]'
              : 'shadow-[0_14px_38px_-14px_rgba(0,0,0,0.62)]'
          }`}
        >
          {/* Cursor-following neutral optical glass reflection */}
          {glassSettings.cursorInteraction && (
            <span
              aria-hidden="true"
              className="pointer-events-none absolute inset-0 rounded-[24px] opacity-0 transition-opacity duration-300 group-hover/header:opacity-100"
              style={{
                background:
                  'radial-gradient(240px circle at var(--spot-x, 50%) var(--spot-y, 50%), rgba(255,255,255,0.10), color-mix(in srgb, var(--nx-accent) 4%, transparent) 46%, transparent 72%)',
              }}
            />
          )}

          {/* Left Section: Menu + Brand (when sidebar hidden) + Search */}
          <div className="relative z-10 flex items-center gap-1 sm:gap-2.5 shrink-0">
            <button
              type="button"
              onClick={() => setMobileMenuOpen(true)}
              className="lg:hidden rounded-full p-1.5 sm:p-2 text-white/85 hover:bg-white/10 hover:text-white shrink-0 transition-colors"
              aria-label="Open menu"
            >
              <Menu className="h-4.5 w-4.5" />
            </button>

            <div className="sm:hidden shrink-0">
              <button type="button" onClick={() => navigate('home')} aria-label="Home">
                <NexoraLogo compact />
              </button>
            </div>
            <div className={`hidden shrink-0 ${showDesktopSidebar ? 'sm:block lg:hidden' : 'sm:block'}`}>
              <button type="button" onClick={() => navigate('home')} aria-label="Home">
                <NexoraLogo />
              </button>
            </div>

            <button
              type="button"
              onClick={() => setCommandOpen(true)}
              aria-label={t('searchPlaceholder')}
              className="group hidden md:flex items-center gap-2 rounded-full border border-[var(--nx-border)] bg-white/[0.04] px-3 py-1.5 text-xs text-white/80 hover:border-[var(--nx-accent)]/50 hover:text-white transition-all w-44 xl:w-64"
            >
              <Search className="h-3.5 w-3.5 shrink-0 text-white/80 transition-transform duration-200 group-hover:scale-110 group-hover:text-[var(--nx-accent)]" />
              <span className="truncate flex-1 text-left text-[var(--nx-muted)] group-hover:text-white/90">{t('searchPlaceholder')}</span>
              <kbd className="rounded-full bg-white/10 px-1.5 py-0.5 font-mono text-[10px] text-white/90">
                {t('commandShortcut')}
              </kbd>
            </button>
            <button
              type="button"
              onClick={() => setCommandOpen(true)}
              aria-label={t('searchPlaceholder')}
              className="hidden sm:flex md:hidden rounded-full border border-[var(--nx-border)] bg-white/[0.04] p-2 text-white/85 hover:text-white shrink-0"
            >
              <Search className="h-3.5 w-3.5" />
            </button>
          </div>

          {/* Center Section: Single Compact Dynamic Island Live Activity Capsule */}
          <div className="relative z-20 flex-1 flex items-center justify-center min-w-0 px-1">
            <DynamicIsland />
          </div>

          {/* Right Section: Control Center + Quick Actions + Auth */}
          <div className="relative z-10 flex items-center gap-1 sm:gap-1.5 shrink-0">
            {/* Glass Control Center Trigger */}
            <MagneticButton
              variant="secondary"
              strength={3}
              data-testid="control-center-trigger"
              onClick={() => setControlCenterOpen((v) => !v)}
              className={`rounded-full p-2 ${controlCenterOpen ? 'border-[var(--nx-accent)] bg-[var(--nx-accent)]/20' : ''}`}
              aria-label={t('controlCenter')}
              title={t('controlCenter')}
            >
              <SlidersHorizontal className="h-4 w-4 text-white/90" />
            </MagneticButton>

            {/* Theme / Glass Appearance Quick Button */}
            <MagneticButton
              variant="secondary"
              strength={3}
              onClick={() => navigate('settings', 'appearance')}
              className="hidden sm:inline-flex rounded-full p-2"
              title={t('subGlassAppearance')}
            >
              <Palette className="h-4 w-4 text-white/90" />
            </MagneticButton>

            {/* Language Switcher MN / EN */}
            <MagneticButton
              variant="secondary"
              strength={3}
              onClick={() => setLang(lang === 'mn' ? 'en' : 'mn')}
              className="hidden sm:inline-flex rounded-full px-2.5 py-1.5 text-xs whitespace-nowrap text-white/90"
            >
              <Languages className="h-3.5 w-3.5 text-[var(--nx-accent)]" />
              <span>{lang === 'mn' ? 'MN' : 'EN'}</span>
            </MagneticButton>

            {/* Quick Friends Drawer */}
            <div className="relative hidden sm:block">
              <MagneticButton
                variant="secondary"
                strength={3}
                onClick={() => setFriendsDrawerOpen(!friendsDrawerOpen)}
                className="rounded-full p-2"
                aria-label={t('subFriends')}
                title={t('subFriends')}
              >
                <Users className="h-4 w-4 text-white/90" />
              </MagneticButton>
              {pendingFriendCount > 0 && (
                <span className="pointer-events-none absolute -top-1 -right-1 flex h-4 min-w-[16px] items-center justify-center rounded-full bg-[var(--nx-accent)] px-1 font-mono text-[10px] font-bold text-white tabular-nums">
                  {pendingFriendCount}
                </span>
              )}
            </div>

            {/* Quick Floating Chat Drawer */}
            <div className="relative hidden sm:block">
              <MagneticButton
                variant="secondary"
                strength={3}
                onClick={() => setChatDrawerOpen(!chatDrawerOpen)}
                className="rounded-full p-2"
                aria-label={lang === 'mn' ? 'Шуурхай чат' : 'Quick Chat'}
                title={lang === 'mn' ? 'Шуурхай чат' : 'Quick Chat'}
              >
                <MessageSquare className="h-4 w-4 text-white/90" />
              </MagneticButton>
              {totalDmUnread > 0 && (
                <span className="pointer-events-none absolute -top-1 -right-1 flex h-4 min-w-[16px] items-center justify-center rounded-full bg-[#59D98E] px-1 font-mono text-[10px] font-bold text-black tabular-nums">
                  {totalDmUnread > 9 ? '9+' : totalDmUnread}
                </span>
              )}
            </div>

            {/* Real-Time Notification Center */}
            <NotificationCenter />

            {/* Auth / User Profile Dropdown */}
            {user ? (
              <div ref={profileRef} className="relative">
                <button
                  type="button"
                  onClick={() => setProfileMenuOpen((v) => !v)}
                  className="flex items-center gap-2 rounded-full border border-[var(--nx-border)] bg-[var(--nx-surface-elevated)] px-2.5 py-1 text-xs hover:border-[var(--nx-accent)] transition-colors"
                >
                  <AvatarWithFrame
                    src={user.avatarUrl}
                    alt={user.displayName}
                    frameId={user.avatarFrame}
                    size="xs"
                    isOnline={true}
                    accentColor={user.accentColor}
                  />
                  <div className="hidden sm:flex flex-col items-start leading-tight">
                    <span className="font-semibold text-white">{user.displayName}</span>
                    <span className="font-mono text-[10px] text-[#F2CB7B] tabular-nums">
                      {user.elo} ELO · {user.nexPoints.toLocaleString()} NEX
                    </span>
                  </div>
                  <motion.span animate={{ rotate: profileMenuOpen ? 180 : 0 }} transition={SPRING_SNAPPY}>
                    <ChevronDown className="h-3.5 w-3.5 text-white/75" />
                  </motion.span>
                </button>

                <AnimatePresence>
                  {profileMenuOpen && (
                    <motion.div
                      initial={reduceMotion ? false : { opacity: 0, y: 8, scale: 0.94 }}
                      animate={{ opacity: 1, y: 0, scale: 1 }}
                      exit={reduceMotion ? undefined : { opacity: 0, y: 4, scale: 0.95 }}
                      transition={SPRING_SNAPPY}
                      className="absolute right-0 mt-2 w-72 rounded-[22px] border border-[var(--nx-border)] nx-glass-overlay nx-glass-rim p-2.5 shadow-2xl z-50 space-y-1"
                    >
                      <div className="px-2.5 py-2 border-b border-white/10 space-y-2">
                        <div className="flex items-center justify-between gap-2.5">
                          <div className="flex items-center gap-2.5 min-w-0">
                            <AvatarWithFrame
                              src={user.avatarUrl}
                              alt={user.displayName}
                              frameId={user.avatarFrame}
                              size="sm"
                              isOnline={true}
                              accentColor={user.accentColor}
                            />
                            <div className="min-w-0">
                              <div className="truncate text-xs font-semibold text-white">{user.displayName}</div>
                              <RoleBadges roles={user.customRoles} lang={lang} max={2} />
                            </div>
                          </div>
                          {user.rank && <RankBadge rank={user.rank} lang={lang} size="sm" showName={false} />}
                        </div>
                        {user.rank && (
                          <EloProgressBar
                            elo={user.elo}
                            rank={user.rank}
                            nextRank={user.nextRank}
                            lang={lang}
                          />
                        )}
                      </div>

                      <button
                        type="button"
                        onClick={() => {
                          navigate('profile', user.id);
                          setProfileMenuOpen(false);
                        }}
                        className="flex w-full items-center gap-2.5 rounded-lg px-2.5 py-2 text-xs text-white/95 hover:bg-white/10 transition-colors"
                      >
                        <User className="h-3.5 w-3.5 text-[var(--nx-accent)]" />
                        <span>{t('subProfile')}</span>
                      </button>

                      <button
                        type="button"
                        onClick={() => {
                          navigate('profile', `${user.id}:inventory`);
                          setProfileMenuOpen(false);
                        }}
                        className="flex w-full items-center gap-2.5 rounded-lg px-2.5 py-2 text-xs text-white/95 hover:bg-white/10 transition-colors"
                      >
                        <Sparkles className="h-3.5 w-3.5 text-[#F2CB7B]" />
                        <span>{lang === 'mn' ? 'Скин сан' : 'Inventory'}</span>
                      </button>

                      <button
                        type="button"
                        onClick={() => {
                          navigate('profile', `${user.id}:matches`);
                          setProfileMenuOpen(false);
                        }}
                        className="flex w-full items-center gap-2.5 rounded-lg px-2.5 py-2 text-xs text-white/95 hover:bg-white/10 transition-colors"
                      >
                        <History className="h-3.5 w-3.5 text-[#38BDF8]" />
                        <span>{t('subMatchHistory')}</span>
                      </button>

                      <button
                        type="button"
                        onClick={() => {
                          navigate('settings', 'account');
                          setProfileMenuOpen(false);
                        }}
                        className="flex w-full items-center gap-2.5 rounded-lg px-2.5 py-2 text-xs text-white/95 hover:bg-white/10 transition-colors"
                      >
                        <Settings className="h-3.5 w-3.5 text-[var(--nx-muted)]" />
                        <span>{t('navSettings')}</span>
                      </button>

                      {(['Helper', 'Moderator', 'Senior Moderator', 'Administrator', 'Manager', 'Owner'].includes(
                        user.role
                      ) ||
                        user.permissions?.includes('can_admin_panel')) && (
                        <button
                          type="button"
                          onClick={() => {
                            navigate('admin');
                            setProfileMenuOpen(false);
                          }}
                          className="flex w-full items-center gap-2.5 rounded-lg px-2.5 py-2 text-xs text-[var(--nx-accent)] hover:bg-white/10 transition-colors"
                        >
                          <Crown className="h-3.5 w-3.5" />
                          <span>{t('subAdminDashboard')}</span>
                        </button>
                      )}

                      <div className="border-t border-white/10 pt-1">
                        <button
                          type="button"
                          onClick={() => {
                            logout();
                            setProfileMenuOpen(false);
                          }}
                          className="flex w-full items-center gap-2.5 rounded-lg px-2.5 py-2 text-xs text-[#F05252] hover:bg-white/10 transition-colors"
                        >
                          <LogOut className="h-3.5 w-3.5" />
                          <span>{t('logout')}</span>
                        </button>
                      </div>
                    </motion.div>
                  )}
                </AnimatePresence>
              </div>
            ) : (
              <MagneticButton
                variant="steam"
                strength={4}
                data-testid="steam-login-btn"
                onClick={() => setAuthModalOpen(true)}
                className="rounded-full px-3 sm:px-3.5 py-1.5 text-xs whitespace-nowrap"
              >
                <SteamIcon className="h-4 w-4 text-[#66C0F4] shrink-0" />
                <span className="hidden sm:inline">{t('steamLogin')}</span>
                <span className="sm:hidden">{lang === 'mn' ? 'Нэвтрэх' : 'Login'}</span>
              </MagneticButton>
            )}
          </div>
        </header>

        {/* Active Party Lobby Bar */}
        <PartyBar />

        {/* Page Body */}
        <main className="flex-1 px-4 py-6 lg:px-8 max-w-[1440px] w-full mx-auto">{children}</main>
      </div>

      {/* iOS Liquid Glass Bottom Dock */}
      <LiquidGlassDock />

      {/* iOS Control Center Popover */}
      <GlassControlCenter open={controlCenterOpen} onClose={() => setControlCenterOpen(false)} />

      {/* Global Toast Notification Entrance */}
      <AnimatePresence>
        {toast && (
          <motion.div
            key={toast}
            initial={reduceMotion ? false : { opacity: 0, y: 16, scale: 0.94 }}
            animate={{ opacity: 1, y: 0, scale: 1 }}
            exit={reduceMotion ? undefined : { opacity: 0, y: 12, scale: 0.95 }}
            transition={SPRING_SNAPPY}
            className={`fixed bottom-24 ${
              showDesktopDock && !glassSettings.dockAutoHide ? 'lg:bottom-28' : 'lg:bottom-6'
            } right-4 lg:right-6 z-50 max-w-[calc(100vw-32px)]`}
          >
            <div className="relative rounded-full border border-[var(--nx-accent)]/45 nx-glass-overlay nx-glass-rim px-4 py-2.5 text-xs font-medium text-white shadow-[0_16px_40px_-10px_rgba(0,0,0,0.85)] flex items-center gap-2">
              <span className="h-2 w-2 rounded-full bg-[var(--nx-accent)] shrink-0" aria-hidden="true" />
              <span className="truncate">{toast}</span>
            </div>
          </motion.div>
        )}
      </AnimatePresence>
    </div>
  );
}
