import { useEffect, useMemo, useRef, useState } from 'react';
import type { MouseEvent } from 'react';
import {
  Award,
  BarChart3,
  Calendar,
  Crosshair,
  ExternalLink,
  Flame,
  Gamepad2,
  Lock,
  MessageSquare,
  MoreHorizontal,
  Palette,
  Shield,
  Sparkles,
  Swords,
  Trophy,
  UserMinus,
  UserPlus,
  Users,
} from 'lucide-react';
import { motion, useReducedMotion } from 'motion/react';
import { useNexora } from '../context/NexoraContext';
import { useRealtime } from '../context/RealtimeContext';
import { formatUlaanbaatarDate } from '../i18n/translations';
import { EloProgressBar, RankBadge, RankMedalSvg, RoleBadges } from '../components/ranks/RankBadge';
import {
  AnimatedCounter,
  AnimatedProgressBar,
  AnimatedTabs,
  EASE_EXPO,
  InteractiveCard,
  MagneticButton,
  SkeletonBlock,
} from '../components/ui/MotionPrimitives';
import { AvatarWithFrame, StyledUsername } from '../components/profile/AvatarWithFrame';
import { EloHistoryChart } from '../components/profile/EloHistoryChart';
import { ProfileShowcaseEditor } from '../components/profile/ProfileShowcaseEditor';
import { PlayerContextMenu } from '../components/social/PlayerContextMenu';
import type { ProfileShowcaseModule, PublicPlayerProfile } from '../types/nexora';

type ProfileTab = 'overview' | 'statistics' | 'matches' | 'inventory' | 'achievements' | 'friends' | 'clans';

const BADGE_LABELS: Record<string, { en: string; mn: string }> = {
  founder_s1: { en: 'Season 1 Pioneer', mn: '1-р Улирлын Анхдагч' },
  verified_ub: { en: 'Ulaanbaatar Verified', mn: 'УБ Баталгаажсан' },
  aim_specialist: { en: 'Sharpshooter', mn: 'Мэргэн Бууч' },
  clan_tactician: { en: 'Squad Tactician', mn: 'Багийн Тактикч' },
  fair_play: { en: 'Clean Record', mn: 'Цэвэр Тоглолт' },
  night_owl: { en: 'Late-Night Grinder', mn: 'Шөнийн Аварга' },
};

const RARITY_COLOR: Record<string, string> = {
  Consumer: '#94A3B8',
  'Mil-Spec': '#38BDF8',
  Restricted: '#8B5CF6',
  Classified: '#EC4899',
  Covert: '#EF4444',
  Contraband: '#F2CB7B',
  Rare: '#38BDF8',
  Epic: '#A855F7',
  Legendary: '#F2CB7B',
};

export function ProfilePage({ targetKey }: { targetKey?: string | null }) {
  const { user, apiFetch, navigate, lang, showToast, setAuthModalOpen } = useNexora();
  const { refreshPartyState, setChatDrawerOpen } = useRealtime();
  const reduceMotion = useReducedMotion();

  const { resolvedUserId, initialTab } = useMemo(() => {
    const raw = targetKey || '';
    const [idPart, tabPart] = raw.split(':');
    const validTabs: ProfileTab[] = ['overview', 'statistics', 'matches', 'inventory', 'achievements', 'friends', 'clans'];
    const parsedTab = validTabs.includes(tabPart as ProfileTab) ? (tabPart as ProfileTab) : 'overview';
    const uid = idPart && idPart !== 'me' ? idPart : user?.id || 'usr_bat';
    return { resolvedUserId: uid, initialTab: parsedTab };
  }, [targetKey, user?.id]);

  const [tab, setTab] = useState<ProfileTab>(initialTab);
  const [profile, setProfile] = useState<PublicPlayerProfile | null>(null);
  const [showcaseModules, setShowcaseModules] = useState<ProfileShowcaseModule[]>([]);
  const [editingShowcase, setEditingShowcase] = useState(false);
  const [privateInfo, setPrivateInfo] = useState<{ displayName: string; avatarUrl: string; avatarFrame: string } | null>(null);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);
  const [isFriend, setIsFriend] = useState(false);

  const bannerRef = useRef<HTMLDivElement | null>(null);

  useEffect(() => {
    setTab(initialTab);
  }, [initialTab]);

  useEffect(() => {
    let cancelled = false;
    setLoading(true);
    setError(null);
    setPrivateInfo(null);

    Promise.all([
      apiFetch<PublicPlayerProfile>(`/api/players/${encodeURIComponent(resolvedUserId)}/profile`),
      apiFetch<{ modules: ProfileShowcaseModule[] }>(`/api/players/${encodeURIComponent(resolvedUserId)}/showcase`).catch(() => ({ modules: [] })),
    ])
      .then(([res, sc]) => {
        if (cancelled) return;
        setProfile(res);
        setShowcaseModules(sc.modules || []);
      })
      .catch(async (err) => {
        if (cancelled) return;
        const msg = (err as Error).message || 'Failed to load profile';
        if (msg.toLowerCase().includes('private')) {
          setPrivateInfo({
            displayName: lang === 'mn' ? 'Нууцлагдсан тоглогч' : 'Private Player',
            avatarUrl: '',
            avatarFrame: 'obsidian',
          });
        } else {
          setError(msg);
        }
        setProfile(null);
      })
      .finally(() => {
        if (!cancelled) setLoading(false);
      });

    return () => {
      cancelled = true;
    };
  }, [apiFetch, lang, resolvedUserId]);

  useEffect(() => {
    if (!user || !profile || user.id === profile.user.id) {
      setIsFriend(false);
      return;
    }
    apiFetch<PublicPlayerProfile>(`/api/players/${user.id}/profile`)
      .then((myProfile) => {
        setIsFriend(myProfile.friends.some((f) => f.userId === profile.user.id));
      })
      .catch(() => {});
  }, [apiFetch, profile, user]);

  const handleBannerMouseMove = (e: MouseEvent<HTMLDivElement>) => {
    if (reduceMotion || !bannerRef.current) return;
    const rect = e.currentTarget.getBoundingClientRect();
    const nx = ((e.clientX - rect.left) / Math.max(1, rect.width) - 0.5) * 14;
    const ny = ((e.clientY - rect.top) / Math.max(1, rect.height) - 0.5) * 10;
    bannerRef.current.style.setProperty('--bx', `${(-nx).toFixed(1)}px`);
    bannerRef.current.style.setProperty('--by', `${(-ny).toFixed(1)}px`);
  };

  const handleBannerMouseLeave = () => {
    if (!bannerRef.current) return;
    bannerRef.current.style.setProperty('--bx', '0px');
    bannerRef.current.style.setProperty('--by', '0px');
  };

  const handleToggleFriend = async () => {
    if (!user) return setAuthModalOpen(true);
    if (!profile) return;
    try {
      if (isFriend) {
        await apiFetch(`/api/friends/${profile.user.id}`, { method: 'DELETE' });
        setIsFriend(false);
        showToast(lang === 'mn' ? 'Найзын жагсаалтаас хаслаа' : 'Removed from friends');
      } else {
        const res = await apiFetch<{ ok: boolean; status: string }>('/api/friends/request', {
          method: 'POST',
          body: JSON.stringify({ friendId: profile.user.id }),
        });
        if (res.status === 'accepted') {
          setIsFriend(true);
          showToast(lang === 'mn' ? 'Найзаар нэмэгдлээ' : 'Added to friends');
        } else {
          showToast(lang === 'mn' ? 'Найзын хүсэлт илгээгдлээ' : 'Friend request sent');
        }
      }
    } catch (err) {
      showToast((err as Error).message);
    }
  };

  const handleSendDirectMessage = async () => {
    if (!user) return setAuthModalOpen(true);
    if (!profile) return;
    try {
      const res = await apiFetch<{ conversation: { id: string } }>('/api/dm/conversations', {
        method: 'POST',
        body: JSON.stringify({ targetUserId: profile.user.id }),
      });
      setChatDrawerOpen(true);
      navigate('community', `dm:${res.conversation.id}`);
    } catch (err) {
      showToast((err as Error).message);
    }
  };

  const handleInviteToParty = async () => {
    if (!user) return setAuthModalOpen(true);
    if (!profile) return;
    try {
      await apiFetch('/api/parties/invite', {
        method: 'POST',
        body: JSON.stringify({ inviteeId: profile.user.id }),
      });
      await refreshPartyState();
      showToast(lang === 'mn' ? 'Багийн урилга илгээгдлээ' : 'Party invitation sent');
    } catch (err) {
      showToast((err as Error).message);
    }
  };

  if (loading) {
    return (
      <div className="space-y-6">
        <SkeletonBlock className="h-64 rounded-2xl" />
        <div className="grid grid-cols-1 lg:grid-cols-12 gap-6">
          <SkeletonBlock className="lg:col-span-5 h-64 rounded-2xl" />
          <SkeletonBlock className="lg:col-span-7 h-64 rounded-2xl" />
        </div>
      </div>
    );
  }

  if (privateInfo) {
    return (
      <InteractiveCard tilt={false} className="mx-auto max-w-xl p-8 text-center space-y-4">
        <div className="mx-auto flex h-14 w-14 items-center justify-center rounded-2xl border border-white/15 bg-[#0D1017] text-[var(--nx-muted)]">
          <Lock className="h-6 w-6" />
        </div>
        <h1 className="font-display text-xl font-bold text-[var(--nx-text)]">
          {lang === 'mn' ? 'Энэ тоглогчийн профайл нууцлалтай байна' : 'This Player Profile Is Private'}
        </h1>
        <p className="text-sm text-[var(--nx-muted)]">
          {lang === 'mn'
            ? 'Тоглогч хувийн нууцлалын тохиргоогоор нийтийн харагдцыг хаасан байна.'
            : 'The player has restricted public visibility in their privacy settings.'}
        </p>
        <MagneticButton variant="secondary" onClick={() => navigate('leaderboards')} className="rounded-xl px-5 py-2.5 text-xs">
          {lang === 'mn' ? 'Чансаа руу буцах' : 'Back to Leaderboards'}
        </MagneticButton>
      </InteractiveCard>
    );
  }

  if (error || !profile) {
    return (
      <InteractiveCard tilt={false} className="mx-auto max-w-xl p-8 text-center space-y-4">
        <h1 className="font-display text-xl font-bold text-[var(--nx-text)]">
          {lang === 'mn' ? 'Тоглогч олдсонгүй' : 'Player Not Found'}
        </h1>
        <p className="text-sm text-[var(--nx-muted)]">{error || 'Unable to locate this player profile.'}</p>
        <MagneticButton variant="secondary" onClick={() => navigate('leaderboards')} className="rounded-xl px-5 py-2.5 text-xs">
          {lang === 'mn' ? 'Чансаа руу буцах' : 'Browse Leaderboards'}
        </MagneticButton>
      </InteractiveCard>
    );
  }

  const pUser = profile.user;
  const isSelf = user?.id === pUser.id;
  const accent = pUser.accentColor || '#659BFF';

  const cardSurfaceClass =
    pUser.profileCardStyle === 'carbon-weave'
      ? 'nx-glass nx-glass-rim border-white/14'
      : pUser.profileCardStyle === 'royal-gold'
      ? 'nx-glass nx-glass-rim bg-[#120F09]/80 border-[#F2CB7B]/35'
      : pUser.profileCardStyle === 'stealth-minimal'
      ? 'nx-glass border-white/10'
      : 'nx-glass nx-glass-rim border-white/14';

  const socialEntries = Object.entries(pUser.socialLinks || {}).filter(([, val]) => Boolean(val));

  return (
    <div className="space-y-6">
      {/* Guest Sign-In Banner if browsing demo showcase profile without session */}
      {!user && (
        <div className="flex flex-wrap items-center justify-between gap-3 rounded-xl border border-[var(--nx-border)] bg-[var(--nx-surface-panel)] px-4 py-2.5 text-xs">
          <span className="text-[var(--nx-muted)]">
            {lang === 'mn'
              ? `Нийтийн тоглогчийн профайл (${pUser.displayName}) — өөрийн профайлыг засахын тулд нэвтэрнэ үү.`
              : `Viewing public esports profile (${pUser.displayName}). Sign in with Steam to customize your own.`}
          </span>
          <MagneticButton onClick={() => setAuthModalOpen(true)} className="rounded-lg px-3 py-1.5 text-xs">
            {lang === 'mn' ? 'Нэвтрэх' : 'Sign In'}
          </MagneticButton>
        </div>
      )}

      {/* CINEMATIC HERO BANNER & IDENTITY HEADER */}
      <section
        onMouseMove={handleBannerMouseMove}
        onMouseLeave={handleBannerMouseLeave}
        className={`relative overflow-hidden rounded-2xl border shadow-2xl ${cardSurfaceClass}`}
        style={{
          boxShadow: `0 28px 60px -28px ${accent}55`,
        }}
      >
        {/* Full-Width Parallax Banner */}
        <div className="relative h-48 sm:h-60 w-full overflow-hidden bg-[#06080E]">
          <div
            ref={bannerRef}
            className="absolute -inset-4 transition-transform duration-150 ease-out"
            style={{
              transform: 'translate3d(var(--bx, 0px), var(--by, 0px), 0) scale(1.04)',
            }}
          >
            {pUser.bannerUrl ? (
              <img
                src={pUser.bannerUrl}
                alt={`${pUser.displayName} banner`}
                referrerPolicy="no-referrer"
                className="h-full w-full object-cover"
              />
            ) : (
              <div
                className="h-full w-full"
                style={{
                  background: `
                    radial-gradient(ellipse 80% 70% at 22% 28%, ${accent}48, transparent 66%),
                    radial-gradient(ellipse 65% 65% at 85% 70%, #8B5CF633, transparent 70%),
                    linear-gradient(135deg, #06080E 0%, #0E1320 50%, #07090F 100%)
                  `,
                }}
              />
            )}
          </div>
          {/* Contrast scrim for crisp readability */}
          <div className="absolute inset-0 bg-gradient-to-t from-[#0B0D13] via-[#0B0D13]/55 to-black/25" />

          {/* Top-Right Action Bar on Banner */}
          <div className="relative z-10 flex items-center justify-between px-4 sm:px-6 pt-4">
            <div className="flex items-center gap-2 text-xs text-white/80">
              <span className="font-mono font-bold text-[#F2CB7B] tabular-nums">
                #{profile.ladderPosition} / {profile.totalRankedPlayers}
              </span>
              <span aria-hidden="true">·</span>
              <span>{profile.isOnline ? (lang === 'mn' ? 'Онлайн' : 'Online') : lang === 'mn' ? 'Оффлайн' : 'Offline'}</span>
            </div>

            <div className="flex flex-wrap items-center gap-2">
              {isSelf ? (
                <>
                  <MagneticButton
                    variant="secondary"
                    onClick={() => {
                      setTab('overview');
                      setEditingShowcase((v) => !v);
                    }}
                    className="rounded-lg bg-[#090B12]/90 px-3 py-1.5 text-xs text-white"
                  >
                    <Sparkles className="h-3.5 w-3.5 text-[#F2CB7B]" />
                    <span>{lang === 'mn' ? 'Витрин засах' : 'Edit Showcase'}</span>
                  </MagneticButton>
                  <MagneticButton
                    variant="secondary"
                    onClick={() => navigate('settings', 'profile-studio')}
                    className="rounded-lg bg-[#090B12]/90 px-3.5 py-1.5 text-xs text-white"
                  >
                    <Palette className="h-3.5 w-3.5" style={{ color: accent }} />
                    <span>{lang === 'mn' ? 'Профайл засах' : 'Customize Profile'}</span>
                  </MagneticButton>
                </>
              ) : (
                <>
                  <MagneticButton
                    variant="secondary"
                    onClick={handleSendDirectMessage}
                    className="rounded-lg bg-[#090B12]/90 px-3 py-1.5 text-xs text-white"
                  >
                    <MessageSquare className="h-3.5 w-3.5 text-[var(--nx-accent)]" />
                    <span>{lang === 'mn' ? 'Мессеж' : 'Message'}</span>
                  </MagneticButton>
                  <MagneticButton
                    variant="secondary"
                    onClick={handleInviteToParty}
                    className="rounded-lg bg-[#090B12]/90 px-3 py-1.5 text-xs text-white"
                  >
                    <Users className="h-3.5 w-3.5 text-[#59D98E]" />
                    <span>{lang === 'mn' ? 'Урих' : 'Invite'}</span>
                  </MagneticButton>
                  <MagneticButton
                    variant={isFriend ? 'secondary' : 'primary'}
                    onClick={handleToggleFriend}
                    className="rounded-lg px-3.5 py-1.5 text-xs"
                  >
                    {isFriend ? <UserMinus className="h-3.5 w-3.5" /> : <UserPlus className="h-3.5 w-3.5" />}
                    <span>
                      {isFriend
                        ? lang === 'mn' ? 'Найзаас хасах' : 'Remove Friend'
                        : lang === 'mn' ? 'Найз нэмэх' : 'Add Friend'}
                    </span>
                  </MagneticButton>
                  <PlayerContextMenu targetUserId={pUser.id} targetName={pUser.displayName} targetClanId={pUser.clanId}>
                    <span
                      className="inline-flex items-center justify-center rounded-lg border border-white/15 bg-[#090B12]/90 p-1.5 text-white hover:bg-white/10"
                      aria-label="More player actions"
                    >
                      <MoreHorizontal className="h-4 w-4" />
                    </span>
                  </PlayerContextMenu>
                </>
              )}
            </div>
          </div>
        </div>

        {/* Profile Identity Row */}
        <div className="relative z-10 -mt-14 px-5 sm:px-7 pb-6">
          <div className="flex flex-col md:flex-row md:items-end justify-between gap-5">
            <div className="flex flex-col sm:flex-row sm:items-end gap-4 min-w-0">
              <AvatarWithFrame
                src={pUser.avatarUrl}
                alt={pUser.displayName}
                frameId={pUser.avatarFrame}
                size="2xl"
                isOnline={profile.isOnline}
                accentColor={accent}
              />

              <div className="min-w-0 space-y-1.5 pb-1">
                <div className="flex flex-wrap items-center gap-2.5">
                  {pUser.clanTag && (
                    <button
                      type="button"
                      onClick={() => navigate('clans', 'directory')}
                      className="font-mono text-base font-bold hover:underline"
                      style={{ color: accent }}
                    >
                      [{pUser.clanTag}]
                    </button>
                  )}
                  <h1 className="text-2xl sm:text-3xl font-bold leading-tight">
                    <StyledUsername
                      name={pUser.displayName}
                      gradientId={pUser.usernameGradient}
                      color={pUser.usernameColor}
                    />
                  </h1>
                  {pUser.vipTier && (
                    <span className="text-xs font-semibold text-[#F2CB7B]">· {pUser.vipTier}</span>
                  )}
                </div>

                <div className="flex flex-wrap items-center gap-2.5">
                  <RoleBadges roles={pUser.customRoles} lang={lang} max={4} />
                  {pUser.featuredBadges?.map((bid) => {
                    const meta = BADGE_LABELS[bid];
                    return (
                      <span key={bid} className="inline-flex items-center gap-1 text-xs text-[var(--nx-muted)]">
                        <Award className="h-3.5 w-3.5" style={{ color: accent }} />
                        <span>{meta ? (lang === 'mn' ? meta.mn : meta.en) : bid}</span>
                      </span>
                    );
                  })}
                </div>

                <div className="flex flex-wrap items-center gap-x-3 gap-y-1 text-xs text-[var(--nx-muted)]">
                  <span className="inline-flex items-center gap-1">
                    <Calendar className="h-3.5 w-3.5" />
                    <span>
                      {lang === 'mn' ? 'Бүртгүүлсэн:' : 'Joined'} {formatUlaanbaatarDate(pUser.createdAt, lang)}
                    </span>
                  </span>
                  {pUser.steamId64 && (
                    <>
                      <span aria-hidden="true">·</span>
                      <a
                        href={`https://steamcommunity.com/profiles/${pUser.steamId64}`}
                        target="_blank"
                        rel="noreferrer"
                        className="inline-flex items-center gap-1 font-mono text-[var(--nx-text)] hover:text-[var(--nx-accent)] transition-colors"
                      >
                        <span>SteamID: {pUser.steamId64}</span>
                        <ExternalLink className="h-3 w-3" />
                      </a>
                    </>
                  )}
                </div>
              </div>
            </div>

            {/* Right Floating Rank Emblem Summary */}
            {pUser.rank && (
              <motion.div
                initial={reduceMotion ? false : { opacity: 0, scale: 0.94 }}
                animate={{ opacity: 1, scale: 1 }}
                transition={{ duration: 0.36, ease: EASE_EXPO }}
                className="flex items-center gap-3.5 rounded-2xl border border-white/14 nx-glass-elevated px-4 py-3 shrink-0"
              >
                <RankMedalSvg rank={pUser.rank} size="lg" />
                <div>
                  <div className="text-[11px] text-[var(--nx-muted)]">
                    {lang === 'mn' ? 'Идэвхтэй зэрэглэл' : 'Competitive Rank'}
                  </div>
                  <div className="font-display text-base font-bold" style={{ color: pUser.rank.color }}>
                    {lang === 'mn' ? pUser.rank.nameMn : pUser.rank.name}
                  </div>
                  <div className="font-mono text-xs text-[#F2CB7B] tabular-nums">
                    {pUser.elo.toLocaleString()} ELO
                  </div>
                </div>
              </motion.div>
            )}
          </div>

          {/* Bio & Social Links */}
          {(pUser.bio || socialEntries.length > 0) && (
            <div className="mt-4 flex flex-col sm:flex-row sm:items-center justify-between gap-3 border-t border-white/10 pt-4 text-xs">
              <p className="max-w-2xl text-[var(--nx-muted)] leading-relaxed">
                {pUser.bio || (lang === 'mn' ? 'Тоглогчийн танилцуулга оруулаагүй байна.' : 'No bio provided.')}
              </p>
              {socialEntries.length > 0 && (
                <div className="flex flex-wrap items-center gap-3 shrink-0">
                  {socialEntries.map(([platform, url]) => (
                    <a
                      key={platform}
                      href={url}
                      target="_blank"
                      rel="noreferrer"
                      className="inline-flex items-center gap-1 capitalize font-medium text-[var(--nx-text)] hover:text-[var(--nx-accent)] transition-colors"
                    >
                      <span>{platform}</span>
                      <ExternalLink className="h-3 w-3" />
                    </a>
                  ))}
                </div>
              )}
            </div>
          )}
        </div>
      </section>

      {/* PROFILE NAVIGATION TABS */}
      <AnimatedTabs
        layoutGroupId="player-profile-tabs"
        active={tab}
        onChange={setTab}
        items={[
          { id: 'overview' as const, label: lang === 'mn' ? 'Тойм' : 'Overview', icon: Trophy },
          { id: 'statistics' as const, label: lang === 'mn' ? 'Статистик' : 'Statistics', icon: BarChart3 },
          { id: 'matches' as const, label: lang === 'mn' ? 'Тоглолтууд' : 'Matches', icon: Crosshair },
          { id: 'inventory' as const, label: lang === 'mn' ? 'Скин сан' : 'Inventory', icon: Sparkles },
          { id: 'achievements' as const, label: lang === 'mn' ? 'Амжилт' : 'Achievements', icon: Award },
          { id: 'friends' as const, label: `${lang === 'mn' ? 'Найзууд' : 'Friends'} (${profile.friends.length})`, icon: Users },
          { id: 'clans' as const, label: lang === 'mn' ? 'Клан' : 'Clans', icon: Swords },
        ]}
      />

      {/* TAB 1: OVERVIEW */}
      {tab === 'overview' && (
        <div className="space-y-6">
          {isSelf && editingShowcase && (
            <ProfileShowcaseEditor
              modules={showcaseModules}
              onSaved={(next) => {
                setShowcaseModules(next);
                setEditingShowcase(false);
              }}
            />
          )}

          {/* Custom User-Ordered Showcase Modules */}
          {showcaseModules.some((m) => m.isVisible) && (
            <div className="grid grid-cols-1 md:grid-cols-2 lg:grid-cols-3 gap-4">
              {showcaseModules
                .filter((m) => m.isVisible)
                .map((mod) => (
                  <InteractiveCard key={mod.id} tilt={false} className="p-4 space-y-2.5">
                    <div className="flex items-center justify-between text-xs">
                      <span className="font-display font-bold text-[var(--nx-text)]">
                        {mod.title || (lang === 'mn' ? 'Профайл хэсэг' : 'Profile Showcase')}
                      </span>
                    </div>

                    {(mod.moduleType === 'favorite_skins' || mod.moduleType === 'featured_cosmetics') && (
                      <div className="flex items-center gap-2 overflow-x-auto">
                        {profile.inventory.slice(0, 3).map((item) => (
                          <div
                            key={item.id}
                            className="flex h-14 w-20 shrink-0 flex-col items-center justify-center rounded-lg border border-white/10 bg-[#07090E] p-1"
                          >
                            {item.imageUrl ? (
                              <img
                                src={item.imageUrl}
                                alt={item.name}
                                referrerPolicy="no-referrer"
                                className="h-9 w-full object-contain"
                              />
                            ) : null}
                            <span className="truncate w-full text-center text-[9px] text-[var(--nx-muted)]">{item.name}</span>
                          </div>
                        ))}
                        {profile.inventory.length === 0 && (
                          <span className="text-xs text-[var(--nx-muted)]">No unlocked items yet</span>
                        )}
                      </div>
                    )}

                    {mod.moduleType === 'rank_showcase' && pUser.rank && (
                      <div className="flex items-center gap-3">
                        <RankMedalSvg rank={pUser.rank} size="md" />
                        <div className="text-xs">
                          <div className="font-bold" style={{ color: pUser.rank.color }}>
                            {lang === 'mn' ? pUser.rank.nameMn : pUser.rank.name}
                          </div>
                          <div className="font-mono text-[#F2CB7B] tabular-nums">
                            {pUser.elo} ELO · Peak {pUser.peakElo}
                          </div>
                        </div>
                      </div>
                    )}

                    {mod.moduleType === 'stats_summary' && (
                      <div className="grid grid-cols-3 gap-2 font-mono text-xs tabular-nums">
                        <div>
                          <div className="text-[10px] text-[var(--nx-muted)]">K/D</div>
                          <div className="font-bold text-[var(--nx-text)]">{profile.stats.kdRatio}</div>
                        </div>
                        <div>
                          <div className="text-[10px] text-[var(--nx-muted)]">HS%</div>
                          <div className="font-bold text-[#F2CB7B]">{profile.stats.hsPercent}%</div>
                        </div>
                        <div>
                          <div className="text-[10px] text-[var(--nx-muted)]">WIN%</div>
                          <div className="font-bold text-[#59D98E]">{profile.stats.winRate}%</div>
                        </div>
                      </div>
                    )}

                    {mod.moduleType === 'clan_banner' && (
                      <div className="text-xs text-[var(--nx-muted)]">
                        {profile.clan ? (
                          <span className="font-semibold text-[var(--nx-text)]">
                            [{profile.clan.tag}] {profile.clan.name} · {profile.clan.elo} ELO
                          </span>
                        ) : (
                          <span>Free Agent</span>
                        )}
                      </div>
                    )}

                    {mod.moduleType === 'custom_spotlight' && (
                      <p className="text-xs text-[var(--nx-muted)]">
                        {String(mod.config?.headline || pUser.bio || 'NEXORA Competitive Contender')}
                      </p>
                    )}

                    {mod.moduleType !== 'favorite_skins' &&
                      mod.moduleType !== 'featured_cosmetics' &&
                      mod.moduleType !== 'rank_showcase' &&
                      mod.moduleType !== 'stats_summary' &&
                      mod.moduleType !== 'clan_banner' &&
                      mod.moduleType !== 'custom_spotlight' && (
                        <p className="text-xs text-[var(--nx-muted)]">
                          {mod.moduleType === 'recent_matches'
                            ? `${profile.recentMatches.length} verified matches recorded`
                            : mod.moduleType === 'achievements'
                            ? `${profile.achievements.filter((a) => a.unlocked).length} unlocked achievements`
                            : `${profile.stats.matchesPlayed} matches · ${profile.stats.playtimeHours}h played`}
                        </p>
                      )}
                  </InteractiveCard>
                ))}
            </div>
          )}

          <div className="grid grid-cols-1 lg:grid-cols-12 gap-6">
            {/* Rank Progression Card */}
            <InteractiveCard tilt={false} className="lg:col-span-5 p-6 space-y-5">
              <div className="flex items-center gap-4">
                {pUser.rank && <RankMedalSvg rank={pUser.rank} size="xl" />}
                <div className="min-w-0 space-y-1">
                  <div className="text-xs text-[var(--nx-muted)]">
                    {lang === 'mn' ? 'Одоогийн цол' : 'Current Tier'}
                  </div>
                  <div className="font-display text-xl font-bold" style={{ color: pUser.rank?.color || accent }}>
                    {pUser.rank ? (lang === 'mn' ? pUser.rank.nameMn : pUser.rank.name) : pUser.division}
                  </div>
                  <div className="font-mono text-sm font-bold text-[#F2CB7B] tabular-nums">
                    <AnimatedCounter value={pUser.elo} suffix=" ELO" />
                  </div>
                </div>
              </div>

              {pUser.rank && (
                <EloProgressBar elo={pUser.elo} rank={pUser.rank} nextRank={pUser.nextRank} lang={lang} />
              )}

              <div className="grid grid-cols-3 gap-3 border-t border-[var(--nx-border)] pt-4 text-xs">
                <div>
                  <div className="text-[var(--nx-muted)]">{lang === 'mn' ? 'Дээд ELO' : 'Peak ELO'}</div>
                  <div className="mt-1 font-mono text-sm font-bold text-[#F2CB7B] tabular-nums">
                    {pUser.peakElo.toLocaleString()}
                  </div>
                </div>
                <div>
                  <div className="text-[var(--nx-muted)]">{lang === 'mn' ? 'Улирал' : 'Seasonal'}</div>
                  <div className="mt-1 font-mono text-sm font-bold text-[var(--nx-text)] tabular-nums">
                    {pUser.seasonalElo.toLocaleString()}
                  </div>
                </div>
                <div>
                  <div className="text-[var(--nx-muted)]">{lang === 'mn' ? 'Ялалтын %' : 'Win Rate'}</div>
                  <div className="mt-1 font-mono text-sm font-bold text-[#59D98E] tabular-nums">
                    {profile.stats.winRate}%
                  </div>
                </div>
              </div>
            </InteractiveCard>

            {/* Interactive ELO Progression Chart */}
            <InteractiveCard tilt={false} className="lg:col-span-7 p-6">
              <EloHistoryChart
                history={profile.eloHistory}
                currentElo={pUser.elo}
                accentColor={accent}
                lang={lang}
              />
            </InteractiveCard>
          </div>

          {/* Career Highlights Strip */}
          <div className="grid grid-cols-2 sm:grid-cols-4 gap-4">
            {[
              { label: lang === 'mn' ? 'Нийт тоглолт' : 'Matches', val: profile.stats.matchesPlayed, suffix: '' },
              { label: 'K/D Ratio', val: profile.stats.kdRatio, raw: true },
              { label: 'Headshot %', val: profile.stats.hsPercent, suffix: '%' },
              { label: lang === 'mn' ? 'Тоглосон цаг' : 'Playtime', val: profile.stats.playtimeHours, raw: true, suffix: 'h' },
            ].map((kpi) => (
              <InteractiveCard key={kpi.label} tilt={false} className="p-4">
                <div className="text-xs text-[var(--nx-muted)]">{kpi.label}</div>
                <div className="mt-1 font-mono text-2xl font-bold text-[var(--nx-text)] tabular-nums">
                  {kpi.raw ? `${kpi.val}${kpi.suffix || ''}` : <AnimatedCounter value={Number(kpi.val)} suffix={kpi.suffix} />}
                </div>
              </InteractiveCard>
            ))}
          </div>

          {/* Recent Matches Preview & Featured Cosmetics */}
          <div className="grid grid-cols-1 lg:grid-cols-12 gap-6">
            <InteractiveCard tilt={false} className="lg:col-span-7 p-5 space-y-3">
              <div className="flex items-center justify-between">
                <h3 className="font-display text-base font-bold text-[var(--nx-text)]">
                  {lang === 'mn' ? 'Сүүлийн тоглолтууд' : 'Recent Matches'}
                </h3>
                <button
                  type="button"
                  onClick={() => setTab('matches')}
                  className="text-xs font-medium text-[var(--nx-accent)] hover:underline"
                >
                  {lang === 'mn' ? 'Бүгдийг харах' : 'View all'}
                </button>
              </div>
              {profile.recentMatches.length === 0 ? (
                <p className="text-xs text-[var(--nx-muted)] py-4">
                  {lang === 'mn' ? 'Бүртгэгдсэн тоглолт хараахан алга.' : 'No verified matches recorded yet.'}
                </p>
              ) : (
                <div className="space-y-2">
                  {profile.recentMatches.slice(0, 4).map((m) => (
                    <div
                      key={m.id}
                      className="flex items-center justify-between rounded-xl border border-[var(--nx-border)] bg-[var(--nx-surface-elevated)] px-3.5 py-2.5 text-xs"
                    >
                      <div className="flex items-center gap-3 min-w-0">
                        <span
                          className={`font-mono font-bold ${
                            m.isWin ? 'text-[#59D98E]' : 'text-[#F05252]'
                          }`}
                        >
                          {m.isWin ? 'WIN' : 'LOSS'}
                        </span>
                        <div className="min-w-0">
                          <div className="truncate font-semibold text-[var(--nx-text)]">
                            {m.map} · {m.scoreCt}:{m.scoreT}
                          </div>
                          <div className="text-[11px] text-[var(--nx-muted)] tabular-nums">
                            {m.kills}/{m.deaths}/{m.assists} · {m.adr} ADR
                          </div>
                        </div>
                      </div>
                      <span
                        className={`font-mono font-bold tabular-nums ${
                          m.eloDelta >= 0 ? 'text-[#59D98E]' : 'text-[#F05252]'
                        }`}
                      >
                        {m.eloDelta >= 0 ? `+${m.eloDelta}` : m.eloDelta}
                      </span>
                    </div>
                  ))}
                </div>
              )}
            </InteractiveCard>

            <InteractiveCard tilt={false} className="lg:col-span-5 p-5 space-y-3">
              <div className="flex items-center justify-between">
                <h3 className="font-display text-base font-bold text-[var(--nx-text)]">
                  {lang === 'mn' ? 'Эзэмшиж буй Скин' : 'Featured Inventory'}
                </h3>
                <button
                  type="button"
                  onClick={() => setTab('inventory')}
                  className="text-xs font-medium text-[var(--nx-accent)] hover:underline"
                >
                  {profile.inventory.length} {lang === 'mn' ? 'эд зүйл' : 'items'}
                </button>
              </div>
              {profile.inventory.length === 0 ? (
                <p className="text-xs text-[var(--nx-muted)] py-4">
                  {lang === 'mn' ? 'Одоогоор нээгдсэн скин байхгүй байна.' : 'No cosmetics unlocked yet.'}
                </p>
              ) : (
                <div className="space-y-2">
                  {profile.inventory.slice(0, 4).map((item) => {
                    const rarityColor = item.rarityColor || RARITY_COLOR[item.rarity] || '#94A3B8';
                    return (
                      <button
                        key={item.id}
                        type="button"
                        onClick={() => {
                          if (item.isPublished !== false) navigate('skinchanger', item.cosmeticId);
                        }}
                        className="flex w-full items-center justify-between rounded-xl border border-[var(--nx-border)] bg-[var(--nx-surface-elevated)] px-3 py-2 text-left text-xs transition-colors hover:border-white/25"
                      >
                        <div className="flex items-center gap-3 min-w-0">
                          <div
                            className="flex h-10 w-14 shrink-0 items-center justify-center rounded-lg border border-white/10 bg-[#07090D] p-1"
                            style={{ boxShadow: `inset 0 0 14px ${rarityColor}22` }}
                          >
                            {item.imageUrl && item.isPublished !== false ? (
                              <img
                                src={item.imageUrl}
                                alt={item.name}
                                referrerPolicy="no-referrer"
                                className="h-full w-full object-contain"
                              />
                            ) : (
                              <span className="font-mono text-[9px] text-[var(--nx-muted)]">LEGACY</span>
                            )}
                          </div>
                          <div className="min-w-0">
                            <div className="truncate font-semibold text-[var(--nx-text)]">{item.name}</div>
                            <div className="truncate text-[11px] text-[var(--nx-muted)]">
                              {item.category}
                              {item.collection ? ` · ${item.collection}` : ''}
                            </div>
                          </div>
                        </div>
                        <span className="font-mono text-[11px] font-semibold shrink-0 ml-2" style={{ color: rarityColor }}>
                          {item.isPublished === false ? 'Archived' : item.rarity}
                        </span>
                      </button>
                    );
                  })}
                </div>
              )}
            </InteractiveCard>
          </div>
        </div>
      )}

      {/* TAB 2: VERIFIED PLAYER STATISTICS DASHBOARD */}
      {tab === 'statistics' && (
        <div className="space-y-6">
          <div className="grid grid-cols-2 md:grid-cols-3 lg:grid-cols-5 gap-4">
            {[
              { label: lang === 'mn' ? 'Нийт тоглолт' : 'Matches Played', val: profile.stats.matchesPlayed, fmt: 'int' },
              { label: lang === 'mn' ? 'Ялалт / Ялагдал' : 'Wins / Losses', text: `${profile.stats.wins} / ${profile.stats.losses}` },
              { label: lang === 'mn' ? 'Ялалтын хувь' : 'Win Rate', val: profile.stats.winRate, suffix: '%' },
              { label: 'K/D Ratio', text: String(profile.stats.kdRatio) },
              { label: 'Headshot %', val: profile.stats.hsPercent, suffix: '%' },
              { label: 'ADR', text: String(profile.stats.adr) },
              { label: lang === 'mn' ? 'MVP тоо' : 'MVP Count', val: profile.stats.mvpCount, fmt: 'int' },
              { label: lang === 'mn' ? 'Нийт устгал' : 'Total Kills', val: profile.stats.kills, fmt: 'int' },
              { label: lang === 'mn' ? 'Тоглосон цаг' : 'Playtime', text: `${profile.stats.playtimeHours}h` },
              { label: lang === 'mn' ? 'Ялалтын цуврал' : 'Win Streak', val: profile.stats.currentWinStreak, fmt: 'int' },
            ].map((s, idx) => (
              <InteractiveCard key={s.label} delay={idx * 0.02} tilt={false} className="p-4 space-y-1">
                <div className="text-xs text-[var(--nx-muted)]">{s.label}</div>
                <div className="font-mono text-2xl font-bold text-[var(--nx-text)] tabular-nums">
                  {s.text ? s.text : <AnimatedCounter value={s.val} suffix={s.suffix || ''} />}
                </div>
              </InteractiveCard>
            ))}
          </div>

          <div className="grid grid-cols-1 lg:grid-cols-2 gap-6">
            <InteractiveCard tilt={false} className="p-6 space-y-4">
              <h3 className="font-display text-base font-bold text-[var(--nx-text)]">
                {lang === 'mn' ? 'Оновчлол ба Тулааны харьцаа' : 'Combat Precision Breakdown'}
              </h3>
              <div className="space-y-4">
                <div>
                  <div className="mb-1 flex justify-between text-xs">
                    <span className="text-[var(--nx-muted)]">{lang === 'mn' ? 'Ялалтын хувь' : 'Match Win Rate'}</span>
                    <span className="font-mono font-bold text-[#59D98E] tabular-nums">{profile.stats.winRate}%</span>
                  </div>
                  <AnimatedProgressBar percent={profile.stats.winRate} color="#59D98E" heightClass="h-2" />
                </div>
                <div>
                  <div className="mb-1 flex justify-between text-xs">
                    <span className="text-[var(--nx-muted)]">{lang === 'mn' ? 'Толгойн буудалт (HS%)' : 'Headshot Accuracy'}</span>
                    <span className="font-mono font-bold text-[#F2CB7B] tabular-nums">{profile.stats.hsPercent}%</span>
                  </div>
                  <AnimatedProgressBar percent={profile.stats.hsPercent} color="#F2CB7B" heightClass="h-2" />
                </div>
                <div>
                  <div className="mb-1 flex justify-between text-xs">
                    <span className="text-[var(--nx-muted)]">{lang === 'mn' ? 'Үеийн дундаж гэмтэл (ADR / 120)' : 'Average Damage / Round'}</span>
                    <span className="font-mono font-bold text-[var(--nx-accent)] tabular-nums">{profile.stats.adr}</span>
                  </div>
                  <AnimatedProgressBar percent={Math.min(100, (profile.stats.adr / 120) * 100)} color={accent} heightClass="h-2" />
                </div>
              </div>
            </InteractiveCard>

            <InteractiveCard tilt={false} className="p-6">
              <EloHistoryChart
                history={profile.eloHistory}
                currentElo={pUser.elo}
                accentColor={accent}
                lang={lang}
              />
            </InteractiveCard>
          </div>
        </div>
      )}

      {/* TAB 3: MATCH HISTORY */}
      {tab === 'matches' && (
        <div className="space-y-3">
          {profile.recentMatches.length === 0 ? (
            <InteractiveCard tilt={false} className="p-8 text-center text-sm text-[var(--nx-muted)]">
              {lang === 'mn' ? 'Бүртгэгдсэн тоглолтын түүх алга.' : 'No verified matches recorded for this player yet.'}
            </InteractiveCard>
          ) : (
            profile.recentMatches.map((m, idx) => (
              <InteractiveCard key={m.id} delay={idx * 0.03} tilt={false} className="p-4">
                <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-3">
                  <div className="flex items-center gap-3.5">
                    <span
                      className={`flex h-10 w-12 shrink-0 items-center justify-center rounded-xl font-mono text-xs font-bold ${
                        m.isWin ? 'bg-[#59D98E]/15 text-[#59D98E]' : 'bg-[#F05252]/15 text-[#F05252]'
                      }`}
                    >
                      {m.isWin ? 'WIN' : 'LOSS'}
                    </span>
                    <div>
                      <div className="flex items-center gap-2">
                        <span className="font-mono text-sm font-bold text-[var(--nx-text)]">{m.map}</span>
                        <span className="text-xs text-[var(--nx-muted)]">· {m.mode}</span>
                        {m.isMvp && (
                          <span className="inline-flex items-center gap-1 text-xs font-semibold text-[#F2CB7B]">
                            <Flame className="h-3.5 w-3.5" /> MVP
                          </span>
                        )}
                      </div>
                      <div className="text-xs text-[var(--nx-muted)]">
                        {m.serverName} · {formatUlaanbaatarDate(m.startedAt, lang)}
                      </div>
                    </div>
                  </div>

                  <div className="flex flex-wrap items-center gap-5 font-mono text-xs tabular-nums">
                    <div>
                      <div className="text-[10px] text-[var(--nx-muted)]">Score</div>
                      <div className="text-sm font-bold text-[var(--nx-text)]">
                        {m.scoreCt} : {m.scoreT}
                      </div>
                    </div>
                    <div>
                      <div className="text-[10px] text-[var(--nx-muted)]">K/D/A</div>
                      <div className="text-sm font-bold text-[var(--nx-text)]">
                        {m.kills}/{m.deaths}/{m.assists}
                      </div>
                    </div>
                    <div>
                      <div className="text-[10px] text-[var(--nx-muted)]">ADR · HS%</div>
                      <div className="text-sm font-bold text-[var(--nx-text)]">
                        {m.adr} · {m.hsPercent}%
                      </div>
                    </div>
                    <div
                      className={`text-sm font-bold ${
                        m.eloDelta >= 0 ? 'text-[#59D98E]' : 'text-[#F05252]'
                      }`}
                    >
                      {m.eloDelta >= 0 ? `+${m.eloDelta}` : m.eloDelta} ELO
                    </div>
                  </div>
                </div>
              </InteractiveCard>
            ))
          )}
        </div>
      )}

      {/* TAB 4: INVENTORY */}
      {tab === 'inventory' && (
        <div className="space-y-4">
          <div className="flex items-center justify-between">
            <h2 className="font-display text-base font-bold text-[var(--nx-text)]">
              {lang === 'mn' ? `Эзэмшиж буй Скин (${profile.inventory.length})` : `Cosmetic Inventory (${profile.inventory.length})`}
            </h2>
            <MagneticButton variant="secondary" onClick={() => navigate('skinchanger')} className="rounded-lg px-3 py-1.5 text-xs">
              <Gamepad2 className="h-3.5 w-3.5" />
              <span>{lang === 'mn' ? '3D Скин Студи нээх' : 'Open 3D Skinchanger'}</span>
            </MagneticButton>
          </div>
          {profile.inventory.length === 0 ? (
            <InteractiveCard tilt={false} className="p-8 text-center text-sm text-[var(--nx-muted)]">
              {lang === 'mn' ? 'Скин сан хоосон байна.' : 'No cosmetic entitlements unlocked yet.'}
            </InteractiveCard>
          ) : (
            <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-3 gap-4">
              {profile.inventory.map((item, idx) => {
                const rarityColor = item.rarityColor || RARITY_COLOR[item.rarity] || '#94A3B8';
                return (
                  <InteractiveCard
                    key={item.id}
                    delay={idx * 0.03}
                    onClick={() => {
                      if (item.isPublished !== false) navigate('skinchanger', item.cosmeticId);
                    }}
                    className="overflow-hidden border border-[var(--nx-border)]"
                  >
                    <div
                      className="relative flex h-32 items-center justify-center border-b border-white/10 bg-[#080A0F] p-3"
                      style={{
                        background: `radial-gradient(circle at 50% 45%, ${rarityColor}26, rgba(8,10,15,0.96) 72%)`,
                      }}
                    >
                      {item.imageUrl && item.isPublished !== false ? (
                        <img
                          src={item.imageUrl}
                          alt={item.name}
                          referrerPolicy="no-referrer"
                          loading="lazy"
                          className="max-h-full max-w-full object-contain drop-shadow-[0_10px_18px_rgba(0,0,0,0.65)]"
                        />
                      ) : (
                        <span className="font-mono text-xs text-[var(--nx-muted)]">
                          {lang === 'mn' ? 'Архивлагдсан эд зүйл' : 'Archived / Legacy Item'}
                        </span>
                      )}
                      <div
                        className="absolute inset-x-0 bottom-0 h-[2px]"
                        style={{ backgroundColor: rarityColor }}
                      />
                    </div>
                    <div className="p-4 flex items-start justify-between gap-2">
                      <div className="min-w-0">
                        <div className="truncate font-display text-sm font-bold text-[var(--nx-text)]">
                          {item.name}
                        </div>
                        <div className="mt-0.5 truncate text-xs text-[var(--nx-muted)]">
                          {item.category}
                          {item.collection ? ` · ${item.collection}` : ''} · {item.source}
                        </div>
                      </div>
                      <span className="font-mono text-xs font-semibold shrink-0" style={{ color: rarityColor }}>
                        {item.isPublished === false ? 'Archived' : item.rarity}
                      </span>
                    </div>
                  </InteractiveCard>
                );
              })}
            </div>
          )}
        </div>
      )}

      {/* TAB 5: ACHIEVEMENTS */}
      {tab === 'achievements' && (
        <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-3 gap-4">
          {profile.achievements.map((ach, idx) => (
            <InteractiveCard
              key={ach.id}
              delay={idx * 0.03}
              tilt={false}
              className={`p-4 space-y-2 ${ach.unlocked ? '' : 'opacity-55'}`}
            >
              <div className="flex items-center justify-between text-xs">
                <span
                  className="font-semibold"
                  style={{ color: RARITY_COLOR[ach.rarity] || accent }}
                >
                  {ach.rarity}
                </span>
                <span className="font-mono text-[#F2CB7B] tabular-nums">+{ach.rewardPoints} NEX</span>
              </div>
              <div className="font-display text-sm font-bold text-[var(--nx-text)]">
                {lang === 'mn' ? ach.titleMn : ach.title}
              </div>
              <p className="text-xs text-[var(--nx-muted)]">
                {lang === 'mn' ? ach.descriptionMn : ach.description}
              </p>
              <div className="pt-1 text-[11px] text-[var(--nx-muted)]">
                {ach.unlocked && ach.unlockedAt
                  ? `${lang === 'mn' ? 'Авсан:' : 'Unlocked'} ${formatUlaanbaatarDate(ach.unlockedAt, lang)}`
                  : lang === 'mn'
                  ? 'Түгжээтэй'
                  : 'Locked'}
              </div>
            </InteractiveCard>
          ))}
        </div>
      )}

      {/* TAB 6: FRIENDS */}
      {tab === 'friends' && (
        <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-3 gap-4">
          {profile.friends.length === 0 ? (
            <InteractiveCard tilt={false} className="sm:col-span-2 lg:col-span-3 p-8 text-center text-sm text-[var(--nx-muted)]">
              {lang === 'mn' ? 'Одоогоор нэмэгдсэн найз алга.' : 'No friends linked yet.'}
            </InteractiveCard>
          ) : (
            profile.friends.map((fr, idx) => (
              <InteractiveCard
                key={fr.userId}
                delay={idx * 0.03}
                onClick={() => navigate('profile', fr.userId)}
                className="p-4 flex items-center justify-between gap-3"
              >
                <div className="flex items-center gap-3 min-w-0">
                  <AvatarWithFrame
                    src={fr.avatarUrl}
                    alt={fr.displayName}
                    frameId={fr.avatarFrame}
                    size="md"
                    isOnline={fr.isOnline}
                  />
                  <div className="min-w-0">
                    <div className="truncate font-semibold text-sm text-[var(--nx-text)]">{fr.displayName}</div>
                    <div className="mt-0.5">
                      <RankBadge rank={fr.rankInfo} lang={lang} size="xs" />
                    </div>
                  </div>
                </div>
                <span className="font-mono text-xs font-bold text-[var(--nx-accent)] tabular-nums">
                  {fr.elo} ELO
                </span>
              </InteractiveCard>
            ))
          )}
        </div>
      )}

      {/* TAB 7: CLAN MEMBERSHIP */}
      {tab === 'clans' && (
        <div>
          {!profile.clan ? (
            <InteractiveCard tilt={false} className="p-8 text-center space-y-3">
              <Shield className="mx-auto h-8 w-8 text-[var(--nx-muted)]" />
              <div className="text-sm text-[var(--nx-muted)]">
                {lang === 'mn' ? 'Одоогоор аль нэг кланд харьяалагдаагүй байна.' : 'Not currently affiliated with a clan.'}
              </div>
              <MagneticButton variant="secondary" onClick={() => navigate('clans')} className="rounded-lg px-4 py-2 text-xs">
                {lang === 'mn' ? 'Кланууд үзэх' : 'Browse Clans'}
              </MagneticButton>
            </InteractiveCard>
          ) : (
            <InteractiveCard tilt={false} className="p-6 space-y-5">
              <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-4 border-b border-[var(--nx-border)] pb-4">
                <div>
                  <div className="flex items-center gap-2">
                    <span
                      className="h-3.5 w-3.5 rounded-sm"
                      style={{ backgroundColor: profile.clan.accentColor }}
                    />
                    <span className="font-mono text-sm font-bold text-[var(--nx-accent)]">[{profile.clan.tag}]</span>
                    <h2 className="font-display text-xl font-bold text-[var(--nx-text)]">{profile.clan.name}</h2>
                  </div>
                  <p className="mt-1 text-xs text-[var(--nx-muted)]">{profile.clan.description}</p>
                </div>
                <div className="flex items-center gap-5 font-mono text-xs tabular-nums">
                  <div>
                    <div className="text-[var(--nx-muted)]">Clan ELO</div>
                    <div className="text-base font-bold text-[#F2CB7B]">{profile.clan.elo}</div>
                  </div>
                  <div>
                    <div className="text-[var(--nx-muted)]">Record</div>
                    <div className="text-base font-bold text-[var(--nx-text)]">
                      {profile.clan.wins}W / {profile.clan.losses}L
                    </div>
                  </div>
                  <div>
                    <div className="text-[var(--nx-muted)]">Sectors</div>
                    <div className="text-base font-bold text-[var(--nx-text)]">{profile.clan.territoryCount}</div>
                  </div>
                </div>
              </div>

              <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-3 gap-3">
                {profile.clan.members.map((m) => (
                  <button
                    key={m.userId}
                    type="button"
                    onClick={() => navigate('profile', m.userId)}
                    className="flex items-center justify-between rounded-xl border border-[var(--nx-border)] bg-[var(--nx-surface-elevated)] p-3 text-left text-xs hover:border-[var(--nx-accent)]/60 transition-colors"
                  >
                    <div className="flex items-center gap-2.5 min-w-0">
                      <AvatarWithFrame src={m.avatarUrl} alt={m.displayName} size="sm" />
                      <div className="min-w-0">
                        <div className="truncate font-semibold text-[var(--nx-text)]">{m.displayName}</div>
                        <div className="text-[11px] text-[var(--nx-muted)]">{m.clanRole}</div>
                      </div>
                    </div>
                    <span className="font-mono font-bold text-[var(--nx-accent)] tabular-nums">{m.elo}</span>
                  </button>
                ))}
              </div>
            </InteractiveCard>
          )}
        </div>
      )}
    </div>
  );
}
