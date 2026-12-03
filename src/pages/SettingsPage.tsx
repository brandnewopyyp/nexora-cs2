import { useEffect, useState } from 'react';
import {
  Bell,
  Check,
  Cpu,
  Download,
  ExternalLink,
  Eye,
  KeyRound,
  Languages,
  Link2,
  LogOut,
  Music2,
  Paintbrush,
  Palette,
  RotateCcw,
  Shield,
  Sliders,
  Sparkles,
  Trash2,
  User,
  Volume2,
  VolumeX,
} from 'lucide-react';
import { motion } from 'motion/react';
import { useNexora } from '../context/NexoraContext';
import { useMusic } from '../context/MusicContext';
import { DEFAULT_BACKGROUND_SETTINGS, NEXORA_THEMES } from '../engine/themes';
import { ThemePreviewMini } from '../engine/ThemePreviewMini';
import { formatUlaanbaatarDate } from '../i18n/translations';
import { AvatarWithFrame } from '../components/profile/AvatarWithFrame';
import { ProfileCustomizationStudio } from '../components/profile/ProfileCustomizationStudio';
import { LiquidGlassCustomizer } from '../components/settings/LiquidGlassCustomizer';
import { RankBadge } from '../components/ranks/RankBadge';
import {
  AnimatedTabs,
  InteractiveCard,
  MagneticButton,
  SPRING_SNAPPY,
} from '../components/ui/MotionPrimitives';
import type { NotificationPrefs } from '../types/nexora';

export type SettingsSectionId =
  | 'account'
  | 'appearance'
  | 'themes'
  | 'profile-studio'
  | 'background'
  | 'music'
  | 'notifications'
  | 'connections'
  | 'privacy'
  | 'performance'
  | 'language';

const DEFAULT_NOTIF_PREFS: NotificationPrefs = {
  matchResults: true,
  rankPromotions: true,
  clanWars: true,
  rewardDrops: true,
  friendActivity: true,
  systemAlerts: true,
  chatMentions: true,
  directMessages: true,
  partyInvites: true,
  matchFound: true,
  tournamentUpdates: true,
  moderationNotices: true,
};

export function SettingsPage({ initialSection }: { initialSection?: string | null }) {
  const {
    user,
    lang,
    setLang,
    theme,
    setThemeId,
    bgSettings,
    updateBgSettings,
    apiFetch,
    refreshData,
    navigate,
    setAuthModalOpen,
    logout,
    steamApiConfigured,
    discordConfigured,
    showToast,
  } = useNexora();

  const {
    settings: musicSettings,
    currentTrack,
    isPlaying,
    togglePlay,
    setVolume,
    toggleMute,
    togglePermanentlyDisabled,
    toggleShuffle,
    cycleRepeat,
    restoreDefaultSoundtrack,
    setIsPanelOpen,
  } = useMusic();

  const resolveSection = (raw?: string | null): SettingsSectionId => {
    const valid: SettingsSectionId[] = [
      'account',
      'appearance',
      'themes',
      'profile-studio',
      'background',
      'music',
      'notifications',
      'connections',
      'privacy',
      'performance',
      'language',
    ];
    return valid.includes(raw as SettingsSectionId) ? (raw as SettingsSectionId) : 'account';
  };

  const [section, setSection] = useState<SettingsSectionId>(resolveSection(initialSection));
  const [hoveredThemeId, setHoveredThemeId] = useState<string | null>(null);
  const [notifPrefs, setNotifPrefs] = useState<NotificationPrefs>(user?.notificationPrefs || DEFAULT_NOTIF_PREFS);
  const [quietMode, setQuietMode] = useState<boolean>(Boolean(user?.quietMode));
  const [notifSoundEnabled, setNotifSoundEnabled] = useState<boolean>(user?.notifSoundEnabled !== false);
  const [privacyPublic, setPrivacyPublic] = useState<boolean>(user?.privacyProfilePublic ?? true);
  const [dmPrivacy, setDmPrivacy] = useState<'everyone' | 'friends' | 'nobody'>(user?.dmPrivacy || 'everyone');
  const [friendRequestPrivacy, setFriendRequestPrivacy] = useState<'everyone' | 'nobody'>(
    user?.friendRequestPrivacy || 'everyone'
  );
  const [presencePrivacy, setPresencePrivacy] = useState<'everyone' | 'friends' | 'nobody'>(
    user?.presencePrivacy || 'everyone'
  );
  const [discordPrefs, setDiscordPrefs] = useState<{
    syncRank: boolean;
    syncClan: boolean;
    richPresenceEnabled: boolean;
  }>({ syncRank: true, syncClan: true, richPresenceEnabled: false });
  const [exportBusy, setExportBusy] = useState(false);
  const [deleteConfirmText, setDeleteConfirmText] = useState('');
  const [deleteBusy, setDeleteBusy] = useState(false);
  const [savingPrefs, setSavingPrefs] = useState(false);

  useEffect(() => {
    if (initialSection) {
      setSection(resolveSection(initialSection));
    }
  }, [initialSection]);

  useEffect(() => {
    if (user) {
      setNotifPrefs({ ...DEFAULT_NOTIF_PREFS, ...(user.notificationPrefs || {}) });
      setQuietMode(Boolean(user.quietMode));
      setNotifSoundEnabled(user.notifSoundEnabled !== false);
      setPrivacyPublic(user.privacyProfilePublic);
      setDmPrivacy(user.dmPrivacy || 'everyone');
      setFriendRequestPrivacy(user.friendRequestPrivacy || 'everyone');
      setPresencePrivacy(user.presencePrivacy || 'everyone');
    }
  }, [user]);

  useEffect(() => {
    if (!user || section !== 'connections') return;
    apiFetch<{
      connection: { syncRank: boolean; syncClan: boolean; richPresenceEnabled: boolean } | null;
    }>('/api/discord/status')
      .then((res) => {
        if (res.connection) {
          setDiscordPrefs({
            syncRank: res.connection.syncRank,
            syncClan: res.connection.syncClan,
            richPresenceEnabled: res.connection.richPresenceEnabled,
          });
        }
      })
      .catch(() => {});
  }, [apiFetch, section, user]);

  const sections: Array<{ id: SettingsSectionId; labelEn: string; labelMn: string; icon: typeof User }> = [
    { id: 'account', labelEn: 'My Account', labelMn: 'Миний бүртгэл', icon: User },
    { id: 'appearance', labelEn: 'Appearance', labelMn: 'Харагдах байдал', icon: Eye },
    { id: 'themes', labelEn: 'Themes (20)', labelMn: 'Загвар (20)', icon: Palette },
    { id: 'profile-studio', labelEn: 'Profile Studio', labelMn: 'Профайл Студи', icon: Paintbrush },
    { id: 'background', labelEn: 'Background FX', labelMn: 'WebGL Дэвсгэр', icon: Sparkles },
    { id: 'music', labelEn: 'Music & Sound', labelMn: 'Хөгжим & Дуу', icon: Music2 },
    { id: 'notifications', labelEn: 'Notifications', labelMn: 'Мэдэгдэл', icon: Bell },
    { id: 'connections', labelEn: 'Connected Accounts', labelMn: 'Холбосон хаяг', icon: Link2 },
    { id: 'privacy', labelEn: 'Privacy & Data', labelMn: 'Нууцлал & Өгөгдөл', icon: Shield },
    { id: 'performance', labelEn: 'Performance', labelMn: 'Гүйцэтгэл', icon: Cpu },
    { id: 'language', labelEn: 'Language', labelMn: 'Хэл ба Бүс', icon: Languages },
  ];

  const handleSaveNotifs = async (
    nextPrefs: NotificationPrefs,
    nextQuiet = quietMode,
    nextSound = notifSoundEnabled
  ) => {
    setNotifPrefs(nextPrefs);
    setQuietMode(nextQuiet);
    setNotifSoundEnabled(nextSound);
    if (!user) return;
    setSavingPrefs(true);
    try {
      await apiFetch('/api/notifications/preferences', {
        method: 'PUT',
        body: JSON.stringify({
          prefs: nextPrefs,
          quietMode: nextQuiet,
          soundEnabled: nextSound,
        }),
      });
      await refreshData();
      showToast(lang === 'mn' ? 'Мэдэгдлийн тохиргоо хадгалагдлаа' : 'Notification preferences saved');
    } catch (err) {
      showToast((err as Error).message);
    } finally {
      setSavingPrefs(false);
    }
  };

  const handleSavePrivacyPatch = async (patch: {
    privacyProfilePublic?: boolean;
    dmPrivacy?: 'everyone' | 'friends' | 'nobody';
    friendRequestPrivacy?: 'everyone' | 'nobody';
    presencePrivacy?: 'everyone' | 'friends' | 'nobody';
  }) => {
    if (patch.privacyProfilePublic !== undefined) setPrivacyPublic(patch.privacyProfilePublic);
    if (patch.dmPrivacy !== undefined) setDmPrivacy(patch.dmPrivacy);
    if (patch.friendRequestPrivacy !== undefined) setFriendRequestPrivacy(patch.friendRequestPrivacy);
    if (patch.presencePrivacy !== undefined) setPresencePrivacy(patch.presencePrivacy);
    if (!user) return setAuthModalOpen(true);
    try {
      await apiFetch('/api/profile', {
        method: 'PATCH',
        body: JSON.stringify(patch),
      });
      await refreshData();
      showToast(lang === 'mn' ? 'Нууцлалын тохиргоо хадгалагдлаа' : 'Privacy settings updated');
    } catch (err) {
      showToast((err as Error).message);
    }
  };

  const handleDiscordConnect = async () => {
    try {
      const res = await apiFetch<{ configured: boolean; url?: string }>('/api/auth/discord/url');
      if (res.url) window.location.assign(res.url);
    } catch (err) {
      showToast((err as Error).message);
    }
  };

  const handleDiscordPrefToggle = async (key: 'syncRank' | 'syncClan' | 'richPresenceEnabled') => {
    if (!user) return setAuthModalOpen(true);
    const next = { ...discordPrefs, [key]: !discordPrefs[key] };
    setDiscordPrefs(next);
    try {
      await apiFetch('/api/discord/preferences', {
        method: 'PUT',
        body: JSON.stringify(next),
      });
      showToast(lang === 'mn' ? 'Discord тохиргоо хадгалагдлаа' : 'Discord preferences updated');
    } catch (err) {
      showToast((err as Error).message);
    }
  };

  const handleDiscordUnlink = async () => {
    if (!user) return;
    try {
      await apiFetch('/api/discord/unlink', { method: 'DELETE' });
      await refreshData();
      showToast(lang === 'mn' ? 'Discord холболт салгагдлаа' : 'Discord account disconnected');
    } catch (err) {
      showToast((err as Error).message);
    }
  };

  const handleExportAccountData = async () => {
    if (!user) return setAuthModalOpen(true);
    setExportBusy(true);
    try {
      const payload = await apiFetch<Record<string, unknown>>('/api/account/export');
      const blob = new Blob([JSON.stringify(payload, null, 2)], { type: 'application/json' });
      const url = URL.createObjectURL(blob);
      const a = document.createElement('a');
      a.href = url;
      a.download = `nexora-export-${user.id}.json`;
      document.body.appendChild(a);
      a.click();
      a.remove();
      URL.revokeObjectURL(url);
      showToast(lang === 'mn' ? 'Хувийн өгөгдөл татагдлаа' : 'Account data export downloaded');
    } catch (err) {
      showToast((err as Error).message);
    } finally {
      setExportBusy(false);
    }
  };

  const handleDeleteAccount = async () => {
    if (!user || deleteConfirmText !== 'DELETE') return;
    setDeleteBusy(true);
    try {
      await apiFetch('/api/account/delete', {
        method: 'POST',
        body: JSON.stringify({ confirm: 'DELETE' }),
      });
      await logout();
      showToast(lang === 'mn' ? 'Бүртгэл нэр нь нууцлагдан устгагдлаа' : 'Account anonymized and closed');
    } catch (err) {
      showToast((err as Error).message);
    } finally {
      setDeleteBusy(false);
    }
  };

  return (
    <div className="space-y-6">
      <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-4">
        <div>
          <h1 className="font-display text-2xl font-bold text-[var(--nx-text)]">
            {lang === 'mn' ? 'Платформын Тохиргоо' : 'Platform & Account Settings'}
          </h1>
          <p className="mt-1 text-xs sm:text-sm text-[var(--nx-muted)]">
            {lang === 'mn'
              ? 'Загвар, профайл студи, WebGL дэвсгэр, аудио болон нууцлалын бүрэн удирдлага'
              : 'Configure appearance, profile customization, WebGL shaders, audio, privacy, and performance'}
          </p>
        </div>

        {user && (
          <MagneticButton
            variant="secondary"
            onClick={() => navigate('profile', user.id)}
            className="rounded-xl px-4 py-2 text-xs self-start"
          >
            <AvatarWithFrame src={user.avatarUrl} alt={user.displayName} frameId={user.avatarFrame} size="xs" />
            <span>{lang === 'mn' ? 'Миний нийтийн профайл үзэх' : 'View Public Profile'}</span>
          </MagneticButton>
        )}
      </div>

      <div className="grid grid-cols-1 lg:grid-cols-12 gap-6 items-start">
        {/* Secondary Navigation Sidebar / Mobile Horizontal Scroller */}
        <aside className="lg:col-span-3 lg:sticky lg:top-[calc(var(--nx-header-height,76px)+14px)]">
          <div className="flex lg:flex-col gap-1 overflow-x-auto rounded-2xl border border-[var(--nx-border)] nx-glass p-2">
            {sections.map((s) => {
              const Icon = s.icon;
              const active = section === s.id;
              return (
                <button
                  key={s.id}
                  type="button"
                  onClick={() => setSection(s.id)}
                  className={`relative flex items-center gap-2.5 rounded-xl px-3 py-2.5 text-xs font-medium whitespace-nowrap transition-colors shrink-0 ${
                    active ? 'text-white' : 'text-[var(--nx-muted)] hover:bg-white/5 hover:text-[var(--nx-text)]'
                  }`}
                >
                  {active && (
                    <motion.span
                      layoutId="settings-subnav-pill"
                      transition={SPRING_SNAPPY}
                      className="absolute inset-0 rounded-xl bg-[var(--nx-accent)]/18 border border-[var(--nx-accent)]/45"
                      aria-hidden="true"
                    />
                  )}
                  <Icon className={`relative z-10 h-4 w-4 ${active ? 'text-[var(--nx-accent)]' : ''}`} />
                  <span className="relative z-10">{lang === 'mn' ? s.labelMn : s.labelEn}</span>
                </button>
              );
            })}
          </div>
        </aside>

        {/* Main Settings Content Pane */}
        <div className="lg:col-span-9 space-y-6 min-w-0">
          {/* 1. MY ACCOUNT */}
          {section === 'account' && (
            <InteractiveCard tilt={false} className="p-6 space-y-5">
              <h2 className="font-display text-lg font-bold text-[var(--nx-text)]">
                {lang === 'mn' ? 'Миний Бүртгэл' : 'My Account'}
              </h2>
              {!user ? (
                <div className="space-y-4">
                  <p className="text-sm text-[var(--nx-muted)]">
                    {lang === 'mn'
                      ? 'Бүртгэлийн тохиргоо харахын тулд Steam эсвэл админ хаягаар нэвтэрнэ үү.'
                      : 'Sign in with Steam or staff credentials to manage your account.'}
                  </p>
                  <MagneticButton onClick={() => setAuthModalOpen(true)} className="rounded-xl px-5 py-2.5 text-xs">
                    <KeyRound className="h-4 w-4" />
                    <span>{lang === 'mn' ? 'Нэвтрэх' : 'Sign In'}</span>
                  </MagneticButton>
                </div>
              ) : (
                <div className="space-y-5">
                  <div className="flex flex-wrap items-center justify-between gap-4 border-b border-[var(--nx-border)] pb-5">
                    <div className="flex items-center gap-4">
                      <AvatarWithFrame
                        src={user.avatarUrl}
                        alt={user.displayName}
                        frameId={user.avatarFrame}
                        size="lg"
                        isOnline={true}
                      />
                      <div>
                        <div className="font-display text-lg font-bold text-[var(--nx-text)]">{user.displayName}</div>
                        <div className="mt-1 flex flex-wrap items-center gap-2">
                          <RankBadge rank={user.rank} lang={lang} size="sm" />
                          <span className="font-mono text-xs text-[#F2CB7B] tabular-nums">{user.nexPoints.toLocaleString()} NEX</span>
                        </div>
                      </div>
                    </div>
                    <MagneticButton variant="secondary" onClick={() => setSection('profile-studio')} className="rounded-xl px-4 py-2 text-xs">
                      <Paintbrush className="h-3.5 w-3.5" />
                      <span>{lang === 'mn' ? 'Профайл Студи нээх' : 'Open Profile Studio'}</span>
                    </MagneticButton>
                  </div>

                  <div className="grid grid-cols-1 sm:grid-cols-2 gap-4 text-xs">
                    <div className="space-y-1">
                      <div className="text-[var(--nx-muted)]">Username</div>
                      <div className="font-mono text-sm text-[var(--nx-text)]">{user.username}</div>
                    </div>
                    <div className="space-y-1">
                      <div className="text-[var(--nx-muted)]">Staff Clearance</div>
                      <div className="font-semibold text-sm text-[var(--nx-accent)]">{user.role}</div>
                    </div>
                    <div className="space-y-1">
                      <div className="text-[var(--nx-muted)]">SteamID64</div>
                      <div className="font-mono text-sm text-[var(--nx-text)]">{user.steamId64 || 'Not linked'}</div>
                    </div>
                    <div className="space-y-1">
                      <div className="text-[var(--nx-muted)]">{lang === 'mn' ? 'Бүртгүүлсэн огноо' : 'Account Created'}</div>
                      <div className="text-sm text-[var(--nx-text)] tabular-nums">{formatUlaanbaatarDate(user.createdAt, lang)}</div>
                    </div>
                  </div>

                  <div className="flex justify-end border-t border-[var(--nx-border)] pt-4">
                    <MagneticButton variant="danger" onClick={logout} className="rounded-xl px-4 py-2 text-xs">
                      <LogOut className="h-3.5 w-3.5" />
                      <span>{lang === 'mn' ? 'Системээс гарах' : 'Sign Out'}</span>
                    </MagneticButton>
                  </div>
                </div>
              )}
            </InteractiveCard>
          )}

          {/* 2. LIQUID GLASS APPEARANCE STUDIO */}
          {section === 'appearance' && (
            <div className="space-y-6">
              <LiquidGlassCustomizer />

              {/* Quick Theme Swatch Selector */}
              <InteractiveCard tilt={false} className="p-5 sm:p-6 space-y-3">
                <div className="flex items-center justify-between text-xs">
                  <span className="font-semibold text-[var(--nx-text)]">
                    {lang === 'mn' ? 'Түргэн сэдэв сонгох' : 'Quick Theme Switcher'}
                  </span>
                  <button
                    type="button"
                    onClick={() => setSection('themes')}
                    className="text-[var(--nx-accent)] hover:underline"
                  >
                    {lang === 'mn' ? 'Бүх 20 сэдэв харах' : 'Browse all 20 themes'}
                  </button>
                </div>
                <div className="grid grid-cols-2 sm:grid-cols-5 gap-2">
                  {NEXORA_THEMES.slice(0, 10).map((item) => (
                    <button
                      key={item.id}
                      type="button"
                      onClick={() => setThemeId(item.id)}
                      className={`flex items-center gap-2 rounded-xl border px-3 py-2 text-xs transition-colors ${
                        theme.id === item.id
                          ? 'border-[var(--nx-accent)] bg-[var(--nx-accent)]/15 text-white'
                          : 'border-[var(--nx-border)] bg-[var(--nx-surface-elevated)] text-[var(--nx-muted)] hover:text-white'
                      }`}
                    >
                      <span className="h-3 w-3 shrink-0 rounded-full" style={{ backgroundColor: item.accentHex }} />
                      <span className="truncate">{lang === 'mn' ? item.nameMn : item.name}</span>
                    </button>
                  ))}
                </div>
              </InteractiveCard>
            </div>
          )}

          {/* 3. THEMES (ALL 20) */}
          {section === 'themes' && (
            <div className="grid grid-cols-1 sm:grid-cols-2 xl:grid-cols-3 gap-4">
              {NEXORA_THEMES.map((item, idx) => {
                const isSelected = theme.id === item.id;
                return (
                  <InteractiveCard
                    key={item.id}
                    delay={Math.min(idx * 0.015, 0.25)}
                    onClick={() => setThemeId(item.id)}
                    className={`p-3 text-left ${isSelected ? 'ring-1 ring-[var(--nx-accent)] border-[var(--nx-accent)]' : ''}`}
                  >
                    <div
                      onMouseEnter={() => setHoveredThemeId(item.id)}
                      onMouseLeave={() => setHoveredThemeId(null)}
                    >
                      <ThemePreviewMini theme={item} hovered={hoveredThemeId === item.id} />
                      <div className="mt-3 flex items-center justify-between gap-2">
                        <div className="min-w-0">
                          <div className="truncate font-display text-sm font-bold text-[var(--nx-text)]">
                            {lang === 'mn' ? item.nameMn : item.name}
                          </div>
                          <p className="truncate text-xs text-[var(--nx-muted)]">
                            {lang === 'mn' ? item.descriptionMn : item.description}
                          </p>
                        </div>
                        {isSelected ? (
                          <span className="flex h-6 w-6 shrink-0 items-center justify-center rounded-full bg-[var(--nx-accent)] text-white">
                            <Check className="h-3.5 w-3.5" />
                          </span>
                        ) : (
                          <span className="h-4 w-4 shrink-0 rounded-full border border-white/20" style={{ backgroundColor: item.accentHex }} />
                        )}
                      </div>
                    </div>
                  </InteractiveCard>
                );
              })}
            </div>
          )}

          {/* 4. PROFILE CUSTOMIZATION STUDIO */}
          {section === 'profile-studio' && (
            user ? (
              <ProfileCustomizationStudio />
            ) : (
              <InteractiveCard tilt={false} className="p-8 text-center space-y-4">
                <Paintbrush className="mx-auto h-8 w-8 text-[var(--nx-accent)]" />
                <h2 className="font-display text-lg font-bold text-[var(--nx-text)]">
                  {lang === 'mn' ? 'Профайл Загварчлалын Студи' : 'Profile Customization Studio'}
                </h2>
                <p className="text-sm text-[var(--nx-muted)]">
                  {lang === 'mn' ? 'Зураг, баннер, хүрээ болон градиент тохируулахын тулд нэвтэрнэ үү.' : 'Sign in to customize your avatar, animated frame, banner, and profile showcase.'}
                </p>
                <MagneticButton onClick={() => setAuthModalOpen(true)} className="rounded-xl px-5 py-2.5 text-xs">
                  {lang === 'mn' ? 'Нэвтрэх' : 'Sign In'}
                </MagneticButton>
              </InteractiveCard>
            )
          )}

          {/* 5. BACKGROUND EFFECTS */}
          {section === 'background' && (
            <InteractiveCard tilt={false} className="p-6 space-y-5">
              <div className="flex items-center justify-between">
                <div className="flex items-center gap-2">
                  <Sliders className="h-4 w-4 text-[var(--nx-accent)]" />
                  <h2 className="font-display text-lg font-bold text-[var(--nx-text)]">
                    {lang === 'mn' ? 'WebGL Арын Дэвсгэрийн Эффект' : 'WebGL Background Effects'}
                  </h2>
                </div>
                <MagneticButton
                  variant="ghost"
                  onClick={() => updateBgSettings(DEFAULT_BACKGROUND_SETTINGS)}
                  className="rounded-lg px-3 py-1.5 text-xs"
                >
                  <RotateCcw className="h-3.5 w-3.5" />
                  <span>{lang === 'mn' ? 'Сэргээх' : 'Reset'}</span>
                </MagneticButton>
              </div>

              {(
                [
                  {
                    key: 'animationEnabled',
                    label: lang === 'mn' ? 'Арын дэвсгэр хөдөлгөөн' : 'Live Silk Shader Animation',
                    desc: lang === 'mn' ? 'GLSL шингэн торгон хөдөлгөөнийг асаах/унтраах' : 'Animate the full-viewport obsidian silk surface',
                  },
                  {
                    key: 'cursorReactive',
                    label: lang === 'mn' ? 'Курсорт хариу үзүүлэх' : 'Cursor-Reactive Highlights',
                    desc: lang === 'mn' ? 'Хулганын дагуу гэрэлтэлт үүсгэх' : 'Subtle metallic ripple following pointer movement',
                  },
                  {
                    key: 'particlesEnabled',
                    label: lang === 'mn' ? 'Орчны жижиг хэсгүүд' : 'Atmospheric Particles',
                    desc: lang === 'mn' ? 'Гэрлийн жижиг тоосонцор' : 'Soft drifting atmospheric particles',
                  },
                ] as const
              ).map((tItem) => {
                const checked = bgSettings[tItem.key];
                return (
                  <div key={tItem.key} className="flex items-center justify-between gap-4">
                    <div>
                      <div className="text-sm font-medium text-[var(--nx-text)]">{tItem.label}</div>
                      <div className="text-xs text-[var(--nx-muted)]">{tItem.desc}</div>
                    </div>
                    <button
                      type="button"
                      role="switch"
                      aria-checked={checked}
                      onClick={() => updateBgSettings({ [tItem.key]: !checked })}
                      className={`relative flex h-6 w-11 shrink-0 items-center rounded-full p-1 transition-colors ${
                        checked ? 'bg-[var(--nx-accent)]' : 'bg-white/15'
                      }`}
                    >
                      <span className={`h-4 w-4 rounded-full bg-white shadow transition-transform ${checked ? 'translate-x-5' : ''}`} />
                    </button>
                  </div>
                );
              })}

              <div className="grid grid-cols-1 sm:grid-cols-3 gap-4 border-t border-[var(--nx-border)] pt-4">
                <div className="space-y-1.5">
                  <div className="flex justify-between text-xs">
                    <span>{lang === 'mn' ? 'Хурд' : 'Speed'}</span>
                    <span className="font-mono tabular-nums">{bgSettings.speed.toFixed(2)}x</span>
                  </div>
                  <input
                    type="range"
                    min={0.2}
                    max={2.5}
                    step={0.05}
                    value={bgSettings.speed}
                    onChange={(e) => updateBgSettings({ speed: Number(e.target.value) })}
                    className="w-full accent-[var(--nx-accent)]"
                  />
                </div>
                <div className="space-y-1.5">
                  <div className="flex justify-between text-xs">
                    <span>{lang === 'mn' ? 'Гэрэлтэлт' : 'Glow'}</span>
                    <span className="font-mono tabular-nums">{Math.round(bgSettings.glowIntensity * 100)}%</span>
                  </div>
                  <input
                    type="range"
                    min={0.2}
                    max={1.8}
                    step={0.05}
                    value={bgSettings.glowIntensity}
                    onChange={(e) => updateBgSettings({ glowIntensity: Number(e.target.value) })}
                    className="w-full accent-[var(--nx-accent)]"
                  />
                </div>
                <div className="space-y-1.5">
                  <div className="flex justify-between text-xs">
                    <span>{lang === 'mn' ? 'Тодрол' : 'Brightness'}</span>
                    <span className="font-mono tabular-nums">{Math.round(bgSettings.brightness * 100)}%</span>
                  </div>
                  <input
                    type="range"
                    min={0.4}
                    max={1.4}
                    step={0.05}
                    value={bgSettings.brightness}
                    onChange={(e) => updateBgSettings({ brightness: Number(e.target.value) })}
                    className="w-full accent-[var(--nx-accent)]"
                  />
                </div>
              </div>
            </InteractiveCard>
          )}

          {/* 6. MUSIC & SOUND (Synced with FloatingMusicPlayer) */}
          {section === 'music' && (
            <InteractiveCard tilt={false} className="p-6 space-y-5">
              <div className="flex flex-wrap items-center justify-between gap-3">
                <div>
                  <h2 className="font-display text-lg font-bold text-[var(--nx-text)]">
                    {lang === 'mn' ? 'Арын Хөгжим ба Аудио Тохиргоо' : 'Background Music & Audio'}
                  </h2>
                  <p className="text-xs text-[var(--nx-muted)]">
                    {currentTrack
                      ? `${currentTrack.title} — ${currentTrack.artist}`
                      : lang === 'mn' ? 'Дуу сонгоогүй' : 'No track loaded'}
                  </p>
                </div>
                <MagneticButton variant="secondary" onClick={() => setIsPanelOpen(true)} className="rounded-lg px-3.5 py-2 text-xs">
                  <Music2 className="h-3.5 w-3.5 text-[var(--nx-accent)]" />
                  <span>{lang === 'mn' ? 'Тоглуулагч нээх' : 'Open Music Drawer'}</span>
                </MagneticButton>
              </div>

              <div className="space-y-2 border-t border-[var(--nx-border)] pt-4">
                <div className="flex items-center justify-between text-xs">
                  <span className="inline-flex items-center gap-2 font-medium text-[var(--nx-text)]">
                    {musicSettings.muted ? <VolumeX className="h-4 w-4 text-[#F05252]" /> : <Volume2 className="h-4 w-4 text-[var(--nx-accent)]" />}
                    <span>{lang === 'mn' ? 'Дууны түвшин (Анхдагч 10%)' : 'Master Ambient Volume (Default 10%)'}</span>
                  </span>
                  <span className="font-mono font-bold tabular-nums">{Math.round(musicSettings.volume * 100)}%</span>
                </div>
                <input
                  type="range"
                  min={0}
                  max={1}
                  step={0.01}
                  value={musicSettings.muted ? 0 : musicSettings.volume}
                  onChange={(e) => setVolume(Number(e.target.value))}
                  className="w-full accent-[var(--nx-accent)] cursor-pointer"
                />
              </div>

              <div className="flex flex-wrap items-center gap-2.5">
                <MagneticButton onClick={togglePlay} className="rounded-lg px-4 py-2 text-xs">
                  {isPlaying ? (lang === 'mn' ? 'Түр зогсоох' : 'Pause') : lang === 'mn' ? 'Тоглуулах' : 'Play'}
                </MagneticButton>
                <MagneticButton variant="secondary" onClick={toggleMute} className="rounded-lg px-3.5 py-2 text-xs">
                  {musicSettings.muted ? (lang === 'mn' ? 'Дуу нээх' : 'Unmute') : lang === 'mn' ? 'Дуу хаах' : 'Mute'}
                </MagneticButton>
                <MagneticButton variant="secondary" onClick={toggleShuffle} className="rounded-lg px-3.5 py-2 text-xs">
                  Shuffle: {musicSettings.shuffle ? 'ON' : 'OFF'}
                </MagneticButton>
                <MagneticButton variant="secondary" onClick={cycleRepeat} className="rounded-lg px-3.5 py-2 text-xs">
                  Repeat: {musicSettings.repeat.toUpperCase()}
                </MagneticButton>
                <MagneticButton variant="ghost" onClick={restoreDefaultSoundtrack} className="rounded-lg px-3.5 py-2 text-xs">
                  <RotateCcw className="h-3.5 w-3.5" />
                  <span>{lang === 'mn' ? 'Анхдагч ая сэргээх' : 'Restore Default Soundtrack'}</span>
                </MagneticButton>
              </div>

              <div className="flex items-center justify-between border-t border-[var(--nx-border)] pt-4">
                <div>
                  <div className="text-sm font-medium text-[var(--nx-text)]">
                    {lang === 'mn' ? 'Хөгжмийг бүрмөсөн унтраах' : 'Permanently Disable Background Music'}
                  </div>
                  <div className="text-xs text-[var(--nx-muted)]">
                    {lang === 'mn' ? 'Автомат тоглуулалт дахин асахгүй' : 'Prevents ambient audio from playing across page loads'}
                  </div>
                </div>
                <button
                  type="button"
                  role="switch"
                  aria-checked={musicSettings.permanentlyDisabled}
                  onClick={togglePermanentlyDisabled}
                  className={`relative flex h-6 w-11 shrink-0 items-center rounded-full p-1 transition-colors ${
                    musicSettings.permanentlyDisabled ? 'bg-[#F05252]' : 'bg-white/15'
                  }`}
                >
                  <span className={`h-4 w-4 rounded-full bg-white shadow transition-transform ${musicSettings.permanentlyDisabled ? 'translate-x-5' : ''}`} />
                </button>
              </div>
            </InteractiveCard>
          )}

          {/* 7. NOTIFICATIONS (Persisted V6 Categories + Quiet/Sound) */}
          {section === 'notifications' && (
            <InteractiveCard tilt={false} className="p-6 space-y-5">
              <div className="flex items-center justify-between">
                <h2 className="font-display text-lg font-bold text-[var(--nx-text)]">
                  {lang === 'mn' ? 'Мэдэгдлийн Тохиргоо' : 'Notification Preferences'}
                </h2>
                {savingPrefs && <span className="text-xs text-[var(--nx-accent)]">Saving...</span>}
              </div>

              <div className="grid grid-cols-1 sm:grid-cols-2 gap-3 rounded-xl border border-[var(--nx-border)] bg-white/[0.02] p-3.5">
                <div className="flex items-center justify-between gap-3">
                  <div>
                    <div className="text-xs font-semibold text-[var(--nx-text)]">
                      {lang === 'mn' ? 'Чимээгүй горим (Do Not Disturb)' : 'Quiet Mode (DND)'}
                    </div>
                    <div className="text-[11px] text-[var(--nx-muted)]">
                      {lang === 'mn' ? 'Дэлгэцийн шуурхай мэдэгдлийг түр нуух' : 'Suppress live floating toast popups'}
                    </div>
                  </div>
                  <button
                    type="button"
                    role="switch"
                    aria-checked={quietMode}
                    disabled={!user}
                    onClick={() => handleSaveNotifs(notifPrefs, !quietMode, notifSoundEnabled)}
                    className={`relative flex h-6 w-11 shrink-0 items-center rounded-full p-1 transition-colors disabled:opacity-50 ${
                      quietMode ? 'bg-[#F2CB7B]' : 'bg-white/15'
                    }`}
                  >
                    <span className={`h-4 w-4 rounded-full bg-white shadow transition-transform ${quietMode ? 'translate-x-5' : ''}`} />
                  </button>
                </div>

                <div className="flex items-center justify-between gap-3">
                  <div>
                    <div className="text-xs font-semibold text-[var(--nx-text)]">
                      {lang === 'mn' ? 'Мэдэгдлийн дууны дохио' : 'Notification Chime Sound'}
                    </div>
                    <div className="text-[11px] text-[var(--nx-muted)]">
                      {lang === 'mn' ? 'Шинэ урилга ба тоглолт олдоход дуугарах' : 'Subtle WebAudio alert on live events'}
                    </div>
                  </div>
                  <button
                    type="button"
                    role="switch"
                    aria-checked={notifSoundEnabled}
                    disabled={!user}
                    onClick={() => handleSaveNotifs(notifPrefs, quietMode, !notifSoundEnabled)}
                    className={`relative flex h-6 w-11 shrink-0 items-center rounded-full p-1 transition-colors disabled:opacity-50 ${
                      notifSoundEnabled ? 'bg-[var(--nx-accent)]' : 'bg-white/15'
                    }`}
                  >
                    <span className={`h-4 w-4 rounded-full bg-white shadow transition-transform ${notifSoundEnabled ? 'translate-x-5' : ''}`} />
                  </button>
                </div>
              </div>

              {(
                [
                  { key: 'matchFound', labelEn: 'Matchmaking Queue & Ready Check', labelMn: 'Тоглолт олдох ба Бэлэн шалгалт' },
                  { key: 'partyInvites', labelEn: 'Party & Squad Invitations', labelMn: 'Бүлгийн урилга' },
                  { key: 'directMessages', labelEn: 'Direct Messages & DM Requests', labelMn: 'Хувийн зурвас ба Хүсэлт' },
                  { key: 'chatMentions', labelEn: 'Channel @Mentions & Replies', labelMn: 'Чатад дурдах (@mention)' },
                  { key: 'tournamentUpdates', labelEn: 'Tournament Bracket & Match Calls', labelMn: 'Тэмцээний хүснэгт ба Тоглолт' },
                  { key: 'matchResults', labelEn: 'Match Results & ELO Updates', labelMn: 'Тоглолтын үр дүн ба ELO өөрчлөлт' },
                  { key: 'rankPromotions', labelEn: 'Rank Promotions & Tier Ups', labelMn: 'Цол ахих мэдэгдэл' },
                  { key: 'clanWars', labelEn: 'Clan Announcements & Territory Alerts', labelMn: 'Клан зар ба Газрын дайн' },
                  { key: 'rewardDrops', labelEn: 'Daily Rewards & Challenges', labelMn: 'Өдрийн шагнал ба даалгавар' },
                  { key: 'friendActivity', labelEn: 'Friend Requests & Online Alerts', labelMn: 'Найзын хүсэлт' },
                  { key: 'moderationNotices', labelEn: 'Moderation & Fair-Play Notices', labelMn: 'Хяналт ба Анхааруулга' },
                  { key: 'systemAlerts', labelEn: 'Platform & Server Maintenance', labelMn: 'Сервер ба системийн мэдээ' },
                ] as const
              ).map((item) => {
                const checked = Boolean(notifPrefs[item.key]);
                return (
                  <div key={item.key} className="flex items-center justify-between border-t border-[var(--nx-border)] pt-3 text-sm">
                    <span className="text-[var(--nx-text)]">{lang === 'mn' ? item.labelMn : item.labelEn}</span>
                    <button
                      type="button"
                      role="switch"
                      aria-checked={checked}
                      disabled={!user}
                      onClick={() => handleSaveNotifs({ ...notifPrefs, [item.key]: !checked })}
                      className={`relative flex h-6 w-11 shrink-0 items-center rounded-full p-1 transition-colors disabled:opacity-50 ${
                        checked ? 'bg-[var(--nx-accent)]' : 'bg-white/15'
                      }`}
                    >
                      <span className={`h-4 w-4 rounded-full bg-white shadow transition-transform ${checked ? 'translate-x-5' : ''}`} />
                    </button>
                  </div>
                );
              })}
            </InteractiveCard>
          )}

          {/* 8. CONNECTED ACCOUNTS */}
          {section === 'connections' && (
            <InteractiveCard tilt={false} className="p-6 space-y-4">
              <h2 className="font-display text-lg font-bold text-[var(--nx-text)]">
                {lang === 'mn' ? 'Холбогдсон Платформууд' : 'Connected Platforms'}
              </h2>
              <div className="grid grid-cols-1 md:grid-cols-2 gap-4">
                <div className="rounded-xl border border-[var(--nx-border)] bg-[var(--nx-surface-elevated)] p-4 space-y-2.5">
                  <div className="flex items-center justify-between">
                    <span className="font-display text-sm font-bold text-[var(--nx-text)]">Steam OpenID 2.0</span>
                    <span className={`text-xs font-semibold ${user?.steamId64 ? 'text-[#59D98E]' : 'text-[var(--nx-muted)]'}`}>
                      {user?.steamId64 ? 'Verified' : steamApiConfigured ? 'Ready' : 'OpenID'}
                    </span>
                  </div>
                  <p className="font-mono text-xs text-[var(--nx-muted)]">
                    {user?.steamId64 ? `SteamID64: ${user.steamId64}` : 'Not linked'}
                  </p>
                  {!user?.steamId64 && (
                    <MagneticButton onClick={() => setAuthModalOpen(true)} className="rounded-lg px-3.5 py-2 text-xs">
                      {lang === 'mn' ? 'Steam холбох' : 'Link Steam Account'}
                    </MagneticButton>
                  )}
                </div>

                <div className="rounded-xl border border-[var(--nx-border)] bg-[var(--nx-surface-elevated)] p-4 space-y-3">
                  <div className="flex items-center justify-between">
                    <span className="font-display text-sm font-bold text-[var(--nx-text)]">Discord OAuth2</span>
                    <span className={`text-xs font-semibold ${user?.discordUsername ? 'text-[#59D98E]' : discordConfigured ? 'text-[#5865F2]' : 'text-[#F2CB7B]'}`}>
                      {user?.discordUsername ? `@${user.discordUsername}` : discordConfigured ? 'Available' : 'Unconfigured'}
                    </span>
                  </div>
                  <p className="text-xs text-[var(--nx-muted)]">
                    {lang === 'mn' ? 'Цол ба кланы үүргийг Discord-той синк хийнэ' : 'Sync competitive rank tiers and clan roles automatically'}
                  </p>
                  {user?.discordUsername ? (
                    <div className="space-y-2 border-t border-[var(--nx-border)] pt-2.5 text-xs">
                      {(
                        [
                          { key: 'syncRank', en: 'Sync ELO Rank Role', mn: 'Цолын роль синк' },
                          { key: 'syncClan', en: 'Sync Clan Tag Role', mn: 'Кланы роль синк' },
                          { key: 'richPresenceEnabled', en: 'Match Status Rich Presence', mn: 'Тоглолтын статус харуулах' },
                        ] as const
                      ).map((opt) => (
                        <label key={opt.key} className="flex items-center justify-between cursor-pointer">
                          <span className="text-[var(--nx-text)]">{lang === 'mn' ? opt.mn : opt.en}</span>
                          <input
                            type="checkbox"
                            checked={discordPrefs[opt.key]}
                            onChange={() => handleDiscordPrefToggle(opt.key)}
                            className="accent-[var(--nx-accent)]"
                          />
                        </label>
                      ))}
                      <MagneticButton variant="danger" onClick={handleDiscordUnlink} className="mt-2 rounded-lg px-3 py-1.5 text-xs">
                        {lang === 'mn' ? 'Discord салгах' : 'Disconnect Discord'}
                      </MagneticButton>
                    </div>
                  ) : (
                    <MagneticButton variant="secondary" onClick={handleDiscordConnect} className="rounded-lg px-3.5 py-2 text-xs">
                      <ExternalLink className="h-3.5 w-3.5" />
                      <span>{lang === 'mn' ? 'Discord холбох' : 'Connect Discord'}</span>
                    </MagneticButton>
                  )}
                </div>
              </div>
            </InteractiveCard>
          )}

          {/* 9. PRIVACY & GDPR DATA GOVERNANCE */}
          {section === 'privacy' && (
            <div className="space-y-5">
              <InteractiveCard tilt={false} className="p-6 space-y-5">
                <h2 className="font-display text-lg font-bold text-[var(--nx-text)]">
                  {lang === 'mn' ? 'Нууцлал ба Нийгмийн Харагдац' : 'Privacy & Social Controls'}
                </h2>

                <div className="flex items-center justify-between gap-4 border-t border-[var(--nx-border)] pt-4">
                  <div>
                    <div className="text-sm font-semibold text-[var(--nx-text)]">
                      {lang === 'mn' ? 'Нийтийн тоглогчийн профайл' : 'Public Player Profile'}
                    </div>
                    <div className="text-xs text-[var(--nx-muted)]">
                      {lang === 'mn'
                        ? 'Унтраавал таны профайл болон тоглолтын түүх бусад тоглогчдод нууцлагдана.'
                        : 'When disabled, only you and moderation staff can inspect your detailed profile page.'}
                    </div>
                  </div>
                  <button
                    type="button"
                    role="switch"
                    aria-checked={privacyPublic}
                    onClick={() => handleSavePrivacyPatch({ privacyProfilePublic: !privacyPublic })}
                    className={`relative flex h-6 w-11 shrink-0 items-center rounded-full p-1 transition-colors ${
                      privacyPublic ? 'bg-[var(--nx-accent)]' : 'bg-white/15'
                    }`}
                  >
                    <span className={`h-4 w-4 rounded-full bg-white shadow transition-transform ${privacyPublic ? 'translate-x-5' : ''}`} />
                  </button>
                </div>

                <div className="grid grid-cols-1 sm:grid-cols-3 gap-3 border-t border-[var(--nx-border)] pt-4 text-xs">
                  <label className="space-y-1.5">
                    <span className="font-semibold text-[var(--nx-text)]">
                      {lang === 'mn' ? 'Хувийн зурвас (DM) зөвшөөрөл' : 'Direct Messages'}
                    </span>
                    <select
                      disabled={!user}
                      value={dmPrivacy}
                      onChange={(e) => handleSavePrivacyPatch({ dmPrivacy: e.target.value as typeof dmPrivacy })}
                      className="w-full rounded-lg border border-[var(--nx-border)] bg-[var(--nx-surface-elevated)] px-3 py-2 text-xs text-[var(--nx-text)]"
                    >
                      <option value="everyone">{lang === 'mn' ? 'Бүх тоглогч' : 'Everyone'}</option>
                      <option value="friends">{lang === 'mn' ? 'Зөвхөн найзууд' : 'Friends only'}</option>
                      <option value="nobody">{lang === 'mn' ? 'Хаалттай' : 'Nobody'}</option>
                    </select>
                  </label>

                  <label className="space-y-1.5">
                    <span className="font-semibold text-[var(--nx-text)]">
                      {lang === 'mn' ? 'Найзын хүсэлт' : 'Friend Requests'}
                    </span>
                    <select
                      disabled={!user}
                      value={friendRequestPrivacy}
                      onChange={(e) =>
                        handleSavePrivacyPatch({ friendRequestPrivacy: e.target.value as typeof friendRequestPrivacy })
                      }
                      className="w-full rounded-lg border border-[var(--nx-border)] bg-[var(--nx-surface-elevated)] px-3 py-2 text-xs text-[var(--nx-text)]"
                    >
                      <option value="everyone">{lang === 'mn' ? 'Бүх тоглогч' : 'Everyone'}</option>
                      <option value="nobody">{lang === 'mn' ? 'Хаалттай' : 'Nobody'}</option>
                    </select>
                  </label>

                  <label className="space-y-1.5">
                    <span className="font-semibold text-[var(--nx-text)]">
                      {lang === 'mn' ? 'Онлайн статус харагдац' : 'Presence Visibility'}
                    </span>
                    <select
                      disabled={!user}
                      value={presencePrivacy}
                      onChange={(e) =>
                        handleSavePrivacyPatch({ presencePrivacy: e.target.value as typeof presencePrivacy })
                      }
                      className="w-full rounded-lg border border-[var(--nx-border)] bg-[var(--nx-surface-elevated)] px-3 py-2 text-xs text-[var(--nx-text)]"
                    >
                      <option value="everyone">{lang === 'mn' ? 'Бүх тоглогч' : 'Everyone'}</option>
                      <option value="friends">{lang === 'mn' ? 'Зөвхөн найзууд' : 'Friends only'}</option>
                      <option value="nobody">{lang === 'mn' ? 'Нууцлагдмал' : 'Invisible'}</option>
                    </select>
                  </label>
                </div>
              </InteractiveCard>

              <InteractiveCard tilt={false} className="p-6 space-y-4">
                <div className="flex flex-wrap items-center justify-between gap-3">
                  <div>
                    <h3 className="font-display text-base font-bold text-[var(--nx-text)]">
                      {lang === 'mn' ? 'Хувийн Өгөгдөл Татах (GDPR Export)' : 'Export Account Data (JSON)'}
                    </h3>
                    <p className="text-xs text-[var(--nx-muted)]">
                      {lang === 'mn'
                        ? 'Профайл, ELO түүх, гүйлгээ, скин сан болон чатын бүртгэлээ JSON файлаар татаж авна.'
                        : 'Download a portable JSON archive of your profile, ELO history, transactions, loadouts, and messages.'}
                    </p>
                  </div>
                  <MagneticButton
                    variant="secondary"
                    disabled={!user || exportBusy}
                    onClick={handleExportAccountData}
                    className="rounded-xl px-4 py-2 text-xs"
                  >
                    <Download className="h-3.5 w-3.5" />
                    <span>{exportBusy ? '...' : lang === 'mn' ? 'Өгөгдөл татах' : 'Export JSON'}</span>
                  </MagneticButton>
                </div>

                {user && (
                  <div className="border-t border-rose-500/25 pt-4 space-y-3">
                    <div>
                      <h3 className="font-display text-sm font-bold text-rose-400">
                        {lang === 'mn' ? 'Бүртгэл устгах / Нэр нууцлах' : 'Delete / Anonymize Account'}
                      </h3>
                      <p className="text-xs text-[var(--nx-muted)]">
                        {user.role === 'Owner'
                          ? lang === 'mn'
                            ? 'Үндсэн эзэмшигчийн (Owner) эрхтэй бүртгэлийг шууд устгах боломжгүй.'
                            : 'Primary Owner account cannot be deleted while active.'
                          : lang === 'mn'
                          ? 'Таны бүртгэлийн мэдээлэл, холбоос, найзын жагсаалт болон сесс бүрмөсөн арилна. Баталгаажуулахын тулд DELETE гэж бичнэ үү.'
                          : 'Anonymizes your profile, clears Steam/Discord links, ends sessions, and removes friend connections. Type DELETE to confirm.'}
                      </p>
                    </div>
                    {user.role !== 'Owner' && (
                      <div className="flex flex-wrap items-center gap-2">
                        <input
                          value={deleteConfirmText}
                          onChange={(e) => setDeleteConfirmText(e.target.value)}
                          placeholder="DELETE"
                          className="w-40 rounded-lg border border-rose-500/35 bg-[var(--nx-surface-elevated)] px-3 py-2 font-mono text-xs text-white focus:border-rose-400 focus:outline-none"
                        />
                        <MagneticButton
                          variant="danger"
                          disabled={deleteBusy || deleteConfirmText !== 'DELETE'}
                          onClick={handleDeleteAccount}
                          className="rounded-xl px-4 py-2 text-xs"
                        >
                          <Trash2 className="h-3.5 w-3.5" />
                          <span>{lang === 'mn' ? 'Бүртгэл бүрмөсөн устгах' : 'Confirm Account Deletion'}</span>
                        </MagneticButton>
                      </div>
                    )}
                  </div>
                )}
              </InteractiveCard>
            </div>
          )}

          {/* 10. PERFORMANCE */}
          {section === 'performance' && (
            <InteractiveCard tilt={false} className="p-6 space-y-5">
              <h2 className="font-display text-lg font-bold text-[var(--nx-text)]">
                {lang === 'mn' ? 'Гүйцэтгэл ба Хөдөлгөөн' : 'Rendering & Performance'}
              </h2>
              <div className="flex items-center justify-between gap-4">
                <div>
                  <div className="text-sm font-medium text-[var(--nx-text)]">
                    {lang === 'mn' ? 'Гүйцэтгэлийн горим (1.0 DPR)' : 'Performance Mode (Lock 1.0 DPR)'}
                  </div>
                  <div className="text-xs text-[var(--nx-muted)]">
                    {lang === 'mn' ? 'Зөөврийн компьютер дээр GPU ачааллыг багасгана' : 'Reduces WebGL canvas pixel density and disables pointer parallax'}
                  </div>
                </div>
                <button
                  type="button"
                  role="switch"
                  aria-checked={bgSettings.performanceMode}
                  onClick={() => updateBgSettings({ performanceMode: !bgSettings.performanceMode })}
                  className={`relative flex h-6 w-11 shrink-0 items-center rounded-full p-1 transition-colors ${
                    bgSettings.performanceMode ? 'bg-[var(--nx-accent)]' : 'bg-white/15'
                  }`}
                >
                  <span className={`h-4 w-4 rounded-full bg-white shadow transition-transform ${bgSettings.performanceMode ? 'translate-x-5' : ''}`} />
                </button>
              </div>

              <div className="border-t border-[var(--nx-border)] pt-4 space-y-2">
                <div className="text-xs font-medium text-[var(--nx-text)]">
                  {lang === 'mn' ? 'WebGL Frame Rate Хязгаар' : 'WebGL Frame Rate Cap'}
                </div>
                <AnimatedTabs
                  layoutGroupId="settings-fps-tabs"
                  active={String(bgSettings.fpsLimit) as '60' | '30'}
                  onChange={(v) => updateBgSettings({ fpsLimit: Number(v) as 30 | 60 })}
                  items={[
                    { id: '60', label: '60 FPS' },
                    { id: '30', label: '30 FPS' },
                  ]}
                />
              </div>
            </InteractiveCard>
          )}

          {/* 11. LANGUAGE & REGION */}
          {section === 'language' && (
            <InteractiveCard tilt={false} className="p-6 space-y-4">
              <h2 className="font-display text-lg font-bold text-[var(--nx-text)]">
                {lang === 'mn' ? 'Хэл ба Бүс нутаг' : 'Language & Timezone'}
              </h2>
              <p className="text-xs text-[var(--nx-muted)]">
                {lang === 'mn'
                  ? 'Огноо ба цагийн мэдээлэл Улаанбаатар (Asia/Ulaanbaatar, UTC+8) цагаар харагдана.'
                  : 'Timestamps synchronize automatically to Asia/Ulaanbaatar (UTC+8).'}
              </p>
              <AnimatedTabs
                layoutGroupId="settings-lang-tabs"
                active={lang}
                onChange={(v) => setLang(v)}
                items={[
                  { id: 'mn' as const, label: 'Монгол хэл (MN)' },
                  { id: 'en' as const, label: 'English (EN)' },
                ]}
              />
            </InteractiveCard>
          )}
        </div>
      </div>
    </div>
  );
}
