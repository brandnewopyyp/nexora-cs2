import { createContext, useCallback, useContext, useEffect, useRef, useState } from 'react';
import type { ReactNode } from 'react';
import {
  applyThemeCssVariables,
  DEFAULT_BACKGROUND_SETTINGS,
  getThemeById,
} from '../engine/themes';
import {
  applyLiquidGlassCssVariables,
  clampLiquidGlassSettings,
  DEFAULT_LIQUID_GLASS_SETTINGS,
  getLiquidGlassPresetById,
} from '../engine/liquidGlass';
import { TRANSLATIONS } from '../i18n/translations';
import { safeGetLocal, safeSetLocal } from '../utils/safeStorage';
import type {
  BackgroundSettings,
  CustomRoleDefinition,
  Language,
  LiquidGlassPresetId,
  LiquidGlassSettings,
  OverviewStats,
  RankDefinition,
  RankUpEvent,
  ServerRecord,
  ThemeDefinition,
  UserProfile,
} from '../types/nexora';

export type ActiveRoute =
  | 'home'
  | 'leaderboards'
  | 'play'
  | 'matches'
  | 'match-lobby'
  | 'tournaments'
  | 'skinchanger'
  | 'shop'
  | 'perks'
  | 'community'
  | 'social'
  | 'clans'
  | 'fairplay'
  | 'staff'
  | 'reservations'
  | 'admin'
  | 'profile'
  | 'settings'
  | 'settings-glass'
  | 'settings-themes'
  | 'settings-background'
  | 'settings-account';

interface NexoraContextValue {
  route: ActiveRoute;
  subFilter: string | null;
  navigate: (route: ActiveRoute, subFilter?: string | null) => void;
  lang: Language;
  setLang: (lang: Language) => void;
  t: (key: string) => string;
  theme: ThemeDefinition;
  setThemeId: (id: string) => void;
  bgSettings: BackgroundSettings;
  updateBgSettings: (patch: Partial<BackgroundSettings>) => void;
  glassSettings: LiquidGlassSettings;
  updateGlassSettings: (patch: Partial<LiquidGlassSettings>) => void;
  applyGlassPreset: (presetId: LiquidGlassPresetId) => void;
  resetGlassSettings: () => void;
  user: UserProfile | null;
  ranks: RankDefinition[];
  roles: CustomRoleDefinition[];
  activeRankUp: RankUpEvent | null;
  dismissRankUp: () => void;
  triggerRankUpPreview: (newRank: RankDefinition, oldRank?: RankDefinition) => void;
  adminClaimed: boolean;
  steamApiConfigured: boolean;
  discordConfigured: boolean;
  initialLoaded: boolean;
  sessionToken: string | null;
  authModalOpen: boolean;
  setAuthModalOpen: (open: boolean) => void;
  commandOpen: boolean;
  setCommandOpen: (open: boolean) => void;
  overview: OverviewStats | null;
  servers: ServerRecord[];
  networkState: 'live' | 'connecting' | 'offline';
  refreshData: () => Promise<void>;
  apiFetch: <T = unknown>(url: string, init?: RequestInit) => Promise<T>;
  uploadAsset: (file: File, kind: 'image' | 'audio') => Promise<string>;
  uploadProfileMedia: (file: File) => Promise<string>;
  setSessionToken: (token: string | null) => void;
  logout: () => Promise<void>;
  toast: string | null;
  showToast: (msg: string) => void;
}

const NexoraContext = createContext<NexoraContextValue | null>(null);

export function NexoraProvider({ children }: { children: ReactNode }) {
  const [route, setRoute] = useState<ActiveRoute>(() => {
    const raw = window.location.hash.replace('#/', '');
    const [head] = raw.split('/');
    return (head as ActiveRoute) || 'home';
  });
  const [subFilter, setSubFilter] = useState<string | null>(() => {
    const raw = window.location.hash.replace('#/', '');
    const parts = raw.split('/');
    return parts.length > 1 ? decodeURIComponent(parts.slice(1).join('/')) : null;
  });

  const [lang, setLangState] = useState<Language>(() => {
    const saved = safeGetLocal('nexora_lang');
    return saved === 'en' ? 'en' : 'mn';
  });

  const [themeId, setThemeIdState] = useState<string>(() => {
    return safeGetLocal('nexora_theme') || 'obsidian';
  });

  const [bgSettings, setBgSettings] = useState<BackgroundSettings>(() => {
    try {
      const saved = safeGetLocal('nexora_bg_settings');
      return saved ? { ...DEFAULT_BACKGROUND_SETTINGS, ...JSON.parse(saved) } : DEFAULT_BACKGROUND_SETTINGS;
    } catch {
      return DEFAULT_BACKGROUND_SETTINGS;
    }
  });

  const [glassSettings, setGlassSettings] = useState<LiquidGlassSettings>(() => {
    try {
      const saved = safeGetLocal('nexora_glass_settings_v8');
      return saved ? clampLiquidGlassSettings(JSON.parse(saved)) : DEFAULT_LIQUID_GLASS_SETTINGS;
    } catch {
      return DEFAULT_LIQUID_GLASS_SETTINGS;
    }
  });

  // In-memory Bearer token (never persisted to localStorage)
  const tokenRef = useRef<string | null>(null);
  const [sessionToken, setSessionTokenState] = useState<string | null>(null);
  const [initialLoaded, setInitialLoaded] = useState(false);

  const [user, setUser] = useState<UserProfile | null>(null);
  const userRef = useRef<UserProfile | null>(null);
  userRef.current = user;

  const [ranks, setRanks] = useState<RankDefinition[]>([]);
  const [roles, setRoles] = useState<CustomRoleDefinition[]>([]);
  const [rankUpQueue, setRankUpQueue] = useState<RankUpEvent[]>([]);
  const [adminClaimed, setAdminClaimed] = useState(true);
  const [steamApiConfigured, setSteamApiConfigured] = useState(false);
  const [discordConfigured, setDiscordConfigured] = useState(false);
  const [authModalOpen, setAuthModalOpen] = useState(false);
  const [commandOpen, setCommandOpen] = useState(false);
  const [overview, setOverview] = useState<OverviewStats | null>(null);
  const [servers, setServers] = useState<ServerRecord[]>([]);
  const [networkState, setNetworkState] = useState<'live' | 'connecting' | 'offline'>('connecting');
  const [toast, setToast] = useState<string | null>(null);

  const theme = getThemeById(themeId);

  useEffect(() => {
    applyThemeCssVariables(theme);
    const sysReduced =
      typeof window !== 'undefined' &&
      typeof window.matchMedia === 'function' &&
      window.matchMedia('(prefers-reduced-motion: reduce)').matches;
    applyLiquidGlassCssVariables(glassSettings, theme, {
      performanceMode: bgSettings.performanceMode,
      reducedMotion: sysReduced,
    });
  }, [theme, glassSettings, bgSettings.performanceMode]);

  const showToast = useCallback((msg: string) => {
    setToast(msg);
    setTimeout(() => {
      setToast((prev) => (prev === msg ? null : prev));
    }, 3200);
  }, []);

  const apiFetch = useCallback(async <T = unknown>(url: string, init?: RequestInit): Promise<T> => {
    const headers = new Headers(init?.headers || {});
    headers.set('X-Requested-With', 'NEXORA-SPA');
    if (init?.body && !headers.has('Content-Type')) {
      headers.set('Content-Type', 'application/json');
    }
    if (tokenRef.current) {
      headers.set('Authorization', `Bearer ${tokenRef.current}`);
    }
    const res = await fetch(url, { ...init, headers, credentials: 'include' });
    const contentType = res.headers.get('content-type') || '';
    if (!contentType.includes('application/json')) {
      throw new Error(`Unexpected response (${res.status}) for ${url}`);
    }
    const data = await res.json().catch(() => {
      throw new Error(`Invalid JSON response (${res.status}) for ${url}`);
    });
    if (!res.ok) {
      throw new Error((data as { error?: string }).error || `Request failed (${res.status})`);
    }
    return data as T;
  }, []);

  const uploadAsset = useCallback(async (file: File, kind: 'image' | 'audio'): Promise<string> => {
    const headers = new Headers();
    headers.set('X-Requested-With', 'NEXORA-SPA');
    headers.set('Content-Type', file.type || 'application/octet-stream');
    if (tokenRef.current) {
      headers.set('Authorization', `Bearer ${tokenRef.current}`);
    }
    const res = await fetch(`/api/admin/upload?kind=${kind}`, {
      method: 'POST',
      headers,
      credentials: 'include',
      body: file,
    });
    const data = await res.json().catch(() => ({}));
    if (!res.ok) {
      throw new Error((data as { error?: string }).error || `Upload failed (${res.status})`);
    }
    return (data as { url: string }).url;
  }, []);

  const uploadProfileMedia = useCallback(async (file: File): Promise<string> => {
    const headers = new Headers();
    headers.set('X-Requested-With', 'NEXORA-SPA');
    headers.set('Content-Type', file.type || 'application/octet-stream');
    if (tokenRef.current) {
      headers.set('Authorization', `Bearer ${tokenRef.current}`);
    }
    const res = await fetch('/api/profile/upload', {
      method: 'POST',
      headers,
      credentials: 'include',
      body: file,
    });
    const data = await res.json().catch(() => ({}));
    if (!res.ok) {
      throw new Error((data as { error?: string }).error || `Upload failed (${res.status})`);
    }
    return (data as { url: string }).url;
  }, []);

  const refreshData = useCallback(async () => {
    try {
      const [meRes, ovRes, srvRes, rankRes, roleRes] = await Promise.all([
        apiFetch<{
          user: UserProfile | null;
          adminClaimed: boolean;
          steamApiConfigured: boolean;
          discordConfigured: boolean;
        }>('/api/auth/me'),
        apiFetch<OverviewStats>('/api/stats/overview'),
        apiFetch<{ servers: ServerRecord[] }>('/api/servers'),
        apiFetch<{ ranks: RankDefinition[] }>('/api/ranks').catch(() => ({ ranks: [] })),
        apiFetch<{ roles: CustomRoleDefinition[] }>('/api/roles').catch(() => ({ roles: [] })),
      ]);
      setUser(meRes?.user || null);
      setAdminClaimed(Boolean(meRes?.adminClaimed));
      setSteamApiConfigured(Boolean(meRes?.steamApiConfigured));
      setDiscordConfigured(Boolean(meRes?.discordConfigured));
      setOverview(ovRes || null);
      setServers(Array.isArray(srvRes?.servers) ? srvRes.servers : []);
      setRanks(Array.isArray(rankRes?.ranks) ? rankRes.ranks : []);
      setRoles(Array.isArray(roleRes?.roles) ? roleRes.roles : []);

      if (meRes?.user) {
        const prefs = await apiFetch<{
          themeId: string;
          language: Language;
          bgSettings: (Partial<BackgroundSettings> & { glass?: Partial<LiquidGlassSettings> }) | null;
        }>('/api/preferences');
        if (prefs.themeId) {
          setThemeIdState(prefs.themeId);
          safeSetLocal('nexora_theme', prefs.themeId);
        }
        if (prefs.language) {
          setLangState(prefs.language);
          safeSetLocal('nexora_lang', prefs.language);
        }
        if (prefs.bgSettings && Object.keys(prefs.bgSettings).length > 0) {
          const { glass, ...bgOnly } = prefs.bgSettings;
          if (Object.keys(bgOnly).length > 0) {
            setBgSettings((prev) => ({ ...prev, ...bgOnly }));
          }
          if (glass) {
            const clamped = clampLiquidGlassSettings(glass);
            setGlassSettings(clamped);
            safeSetLocal('nexora_glass_settings_v8', JSON.stringify(clamped));
          }
        }
      }
    } catch {
      // handled gracefully
    } finally {
      setInitialLoaded(true);
    }
  }, [apiFetch]);

  useEffect(() => {
    refreshData();
  }, [refreshData]);

  // Real-time SSE telemetry subscription (overview + rank_up)
  useEffect(() => {
    if (typeof EventSource === 'undefined') {
      setNetworkState('offline');
      return;
    }
    setNetworkState('connecting');
    let es: EventSource | null = null;
    try {
      es = new EventSource('/api/stream/telemetry');
      es.onopen = () => setNetworkState('live');
      es.addEventListener('overview', (evt) => {
        try {
          const parsed = JSON.parse((evt as MessageEvent).data) as OverviewStats;
          setOverview(parsed);
          setNetworkState('live');
        } catch {
          // ignore parse error
        }
      });
      es.addEventListener('rank_up', (evt) => {
        try {
          const parsed = JSON.parse((evt as MessageEvent).data) as RankUpEvent;
          if (userRef.current && parsed.userId === userRef.current.id) {
            setRankUpQueue((q) => [...q, parsed]);
            refreshData();
          }
        } catch {
          // ignore parse error
        }
      });
      es.onerror = () => setNetworkState('offline');
    } catch {
      setNetworkState('offline');
    }
    return () => es?.close();
  }, [refreshData]);

  const dismissRankUp = useCallback(() => {
    setRankUpQueue((q) => q.slice(1));
  }, []);

  const triggerRankUpPreview = useCallback(
    (newRank: RankDefinition, oldRank?: RankDefinition) => {
      const idx = ranks.findIndex((r) => r.id === newRank.id);
      const prevRank = oldRank || (idx > 0 ? ranks[idx - 1] : newRank);
      const oldElo = Math.max(0, newRank.minElo - 35);
      const newElo = Math.max(newRank.minElo + 12, oldElo + 35);
      setRankUpQueue((q) => [
        ...q,
        {
          userId: userRef.current?.id || 'preview',
          displayName: userRef.current?.displayName || 'NEXORA Contender',
          oldRank: prevRank,
          newRank,
          oldElo,
          newElo,
          delta: newElo - oldElo,
          isPreview: true,
        },
      ]);
    },
    [ranks]
  );

  // Listen for Steam / Discord OAuth popup postMessage
  useEffect(() => {
    const onMessage = (event: MessageEvent) => {
      if (event.data?.type === 'STEAM_AUTH_SUCCESS') {
        if (typeof event.data.token === 'string') {
          tokenRef.current = event.data.token;
          setSessionTokenState(event.data.token);
        }
        setAuthModalOpen(false);
        refreshData();
        showToast(lang === 'mn' ? 'Steam бүртгэл амжилттай баталгаажлаа' : 'Steam account verified');
      }
      if (event.data?.type === 'OAUTH_AUTH_SUCCESS') {
        refreshData();
        showToast(lang === 'mn' ? 'Discord амжилттай холбогдлоо' : 'Discord connected');
      }
    };
    window.addEventListener('message', onMessage);
    return () => window.removeEventListener('message', onMessage);
  }, [lang, refreshData, showToast]);

  // Global Cmd/Ctrl+K command palette shortcut
  useEffect(() => {
    const onKeyDown = (e: KeyboardEvent) => {
      if ((e.metaKey || e.ctrlKey) && e.key.toLowerCase() === 'k') {
        e.preventDefault();
        setCommandOpen((v) => !v);
      }
    };
    window.addEventListener('keydown', onKeyDown);
    return () => window.removeEventListener('keydown', onKeyDown);
  }, []);

  useEffect(() => {
    const syncFromHash = () => {
      const raw = window.location.hash.replace('#/', '');
      const parts = raw.split('/');
      const head = (parts[0] as ActiveRoute) || 'home';
      const sub = parts.length > 1 ? decodeURIComponent(parts.slice(1).join('/')) : null;
      setRoute(head);
      setSubFilter(sub);
    };
    window.addEventListener('hashchange', syncFromHash);
    return () => window.removeEventListener('hashchange', syncFromHash);
  }, []);

  const navigate = useCallback((nextRoute: ActiveRoute, nextSubFilter: string | null = null) => {
    setRoute(nextRoute);
    setSubFilter(nextSubFilter);
    window.location.hash = nextSubFilter ? `#/${nextRoute}/${encodeURIComponent(nextSubFilter)}` : `#/${nextRoute}`;
    window.scrollTo({ top: 0, behavior: 'smooth' });
  }, []);

  const setLang = useCallback(
    (nextLang: Language) => {
      setLangState(nextLang);
      safeSetLocal('nexora_lang', nextLang);
      if (user) {
        apiFetch('/api/preferences', {
          method: 'PUT',
          body: JSON.stringify({ language: nextLang }),
        }).catch(() => {});
      }
    },
    [apiFetch, user]
  );

  const setThemeId = useCallback(
    (id: string) => {
      setThemeIdState(id);
      safeSetLocal('nexora_theme', id);
      if (user) {
        apiFetch('/api/preferences', {
          method: 'PUT',
          body: JSON.stringify({ themeId: id }),
        }).catch(() => {});
      }
    },
    [apiFetch, user]
  );

  const bgSettingsRef = useRef(bgSettings);
  bgSettingsRef.current = bgSettings;
  const glassSettingsRef = useRef(glassSettings);
  glassSettingsRef.current = glassSettings;

  const updateBgSettings = useCallback(
    (patch: Partial<BackgroundSettings>) => {
      setBgSettings((prev) => {
        const next = { ...prev, ...patch };
        safeSetLocal('nexora_bg_settings', JSON.stringify(next));
        if (user) {
          apiFetch('/api/preferences', {
            method: 'PUT',
            body: JSON.stringify({ bgSettings: { ...next, glass: glassSettingsRef.current } }),
          }).catch(() => {});
        }
        return next;
      });
    },
    [apiFetch, user]
  );

  const updateGlassSettings = useCallback(
    (patch: Partial<LiquidGlassSettings>) => {
      setGlassSettings((prev) => {
        const next = clampLiquidGlassSettings({ ...prev, ...patch });
        safeSetLocal('nexora_glass_settings_v8', JSON.stringify(next));
        if (user) {
          apiFetch('/api/preferences', {
            method: 'PUT',
            body: JSON.stringify({ bgSettings: { ...bgSettingsRef.current, glass: next } }),
          }).catch(() => {});
        }
        return next;
      });
    },
    [apiFetch, user]
  );

  const applyGlassPreset = useCallback(
    (presetId: LiquidGlassPresetId) => {
      const preset = getLiquidGlassPresetById(presetId);
      updateGlassSettings({ preset: preset.id, ...preset.settings });
    },
    [updateGlassSettings]
  );

  const resetGlassSettings = useCallback(() => {
    updateGlassSettings(DEFAULT_LIQUID_GLASS_SETTINGS);
  }, [updateGlassSettings]);

  const setSessionToken = useCallback((token: string | null) => {
    tokenRef.current = token;
    setSessionTokenState(token);
  }, []);

  const logout = useCallback(async () => {
    await apiFetch('/api/auth/logout', { method: 'POST' }).catch(() => {});
    tokenRef.current = null;
    setSessionTokenState(null);
    setUser(null);
    showToast(lang === 'mn' ? 'Системээс гарлаа' : 'Signed out');
  }, [apiFetch, lang, showToast]);

  const t = useCallback((key: string) => TRANSLATIONS[lang][key] || key, [lang]);

  return (
    <NexoraContext.Provider
      value={{
        route,
        subFilter,
        navigate,
        lang,
        setLang,
        t,
        theme,
        setThemeId,
        bgSettings,
        updateBgSettings,
        glassSettings,
        updateGlassSettings,
        applyGlassPreset,
        resetGlassSettings,
        user,
        ranks,
        roles,
        activeRankUp: rankUpQueue[0] || null,
        dismissRankUp,
        triggerRankUpPreview,
        adminClaimed,
        steamApiConfigured,
        discordConfigured,
        initialLoaded,
        sessionToken,
        authModalOpen,
        setAuthModalOpen,
        commandOpen,
        setCommandOpen,
        overview,
        servers,
        networkState,
        refreshData,
        apiFetch,
        uploadAsset,
        uploadProfileMedia,
        setSessionToken,
        logout,
        toast,
        showToast,
      }}
    >
      {children}
    </NexoraContext.Provider>
  );
}

export function useNexora() {
  const ctx = useContext(NexoraContext);
  if (!ctx) throw new Error('useNexora must be used inside NexoraProvider');
  return ctx;
}
