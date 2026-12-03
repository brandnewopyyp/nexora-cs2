import { useEffect, useMemo, useRef, useState } from 'react';
import type { DragEvent } from 'react';
import {
  Award,
  Check,
  ImagePlus,
  Layers,
  Link2,
  Palette,
  RotateCcw,
  Save,
  Shield,
  Sparkles,
  Upload,
} from 'lucide-react';
import { AnimatePresence, motion } from 'motion/react';
import { useNexora } from '../../context/NexoraContext';
import { RankBadge, RoleBadges } from '../ranks/RankBadge';
import {
  AnimatedTabs,
  InteractiveCard,
  MagneticButton,
  SPRING_SNAPPY,
} from '../ui/MotionPrimitives';
import {
  AVATAR_FRAMES,
  AvatarWithFrame,
  FramePreviewLabel,
  StyledUsername,
  USERNAME_GRADIENTS,
} from './AvatarWithFrame';
import { ImageCropModal } from './ImageCropModal';
import type {
  AchievementRecord,
  ProfileCardStyle,
  SocialLinks,
  UserProfile,
} from '../../types/nexora';

type StudioTab = 'media' | 'style' | 'showcase' | 'identity';

const ACCENT_PRESETS = [
  '#659BFF',
  '#38BDF8',
  '#34D399',
  '#F2CB7B',
  '#A855F7',
  '#EC4899',
  '#F97316',
  '#EF4444',
];

const CARD_STYLES: Array<{ id: ProfileCardStyle; name: string; nameMn: string; desc: string; descMn: string }> = [
  { id: 'obsidian-glass', name: 'Obsidian Silk', nameMn: 'Обсидиан Торго', desc: 'Deep charcoal metallic sheen', descMn: 'Гүн хар металл гэрэлтэлт' },
  { id: 'carbon-weave', name: 'Carbon Weave', nameMn: 'Карбон Сүлжээ', desc: 'Tactical architectural grid', descMn: 'Тактикийн карбон бүтэц' },
  { id: 'royal-gold', name: 'Imperial Gold', nameMn: 'Эзэн Хааны Алт', desc: 'Championship gilded trim', descMn: 'Алтан хүрээтэй аварга загвар' },
  { id: 'stealth-minimal', name: 'Stealth Minimal', nameMn: 'Минимал Хар', desc: 'Zero-distraction matte slate', descMn: 'Матт цэвэрхэн гадаргуу' },
];

const COMMUNITY_BADGE_OPTIONS = [
  { id: 'founder_s1', label: 'Season 1 Pioneer', labelMn: '1-р Улирлын Анхдагч' },
  { id: 'verified_ub', label: 'Ulaanbaatar Verified', labelMn: 'УБ Баталгаажсан' },
  { id: 'aim_specialist', label: 'Sharpshooter', labelMn: 'Мэргэн Бууч' },
  { id: 'clan_tactician', label: 'Squad Tactician', labelMn: 'Багийн Тактикч' },
  { id: 'fair_play', label: 'Clean Record', labelMn: 'Цэвэр Тоглолт' },
  { id: 'night_owl', label: 'Late-Night Grinder', labelMn: 'Шөнийн Аварга' },
];

export function ProfileCustomizationStudio({
  onSaved,
}: {
  onSaved?: () => void;
}) {
  const { user, apiFetch, uploadProfileMedia, refreshData, lang, showToast } = useNexora();

  const [tab, setTab] = useState<StudioTab>('media');
  const [saving, setSaving] = useState(false);
  const [savedPulse, setSavedPulse] = useState(false);
  const [achievements, setAchievements] = useState<AchievementRecord[]>([]);
  const [inventory, setInventory] = useState<Array<{ cosmeticId: string; name: string; category: string; primaryColor: string }>>([]);

  // Editable draft state
  const [displayName, setDisplayName] = useState('');
  const [avatarUrl, setAvatarUrl] = useState('');
  const [bannerUrl, setBannerUrl] = useState<string | null>(null);
  const [avatarFrame, setAvatarFrame] = useState('default');
  const [accentColor, setAccentColor] = useState('#659BFF');
  const [usernameColor, setUsernameColor] = useState('#F5F7FA');
  const [usernameGradient, setUsernameGradient] = useState('none');
  const [profileCardStyle, setProfileCardStyle] = useState<ProfileCardStyle>('obsidian-glass');
  const [profileBgSpeed, setProfileBgSpeed] = useState(1.0);
  const [profileGlowIntensity, setProfileGlowIntensity] = useState(1.0);
  const [bio, setBio] = useState('');
  const [socialLinks, setSocialLinks] = useState<SocialLinks>({});
  const [featuredBadges, setFeaturedBadges] = useState<string[]>([]);
  const [featuredAchievements, setFeaturedAchievements] = useState<string[]>([]);
  const [featuredCosmetics, setFeaturedCosmetics] = useState<string[]>([]);
  const [privacyPublic, setPrivacyPublic] = useState(true);

  // Cropper modal state
  const [cropTask, setCropTask] = useState<{ file: File; target: 'avatar' | 'banner' } | null>(null);
  const [uploadingTarget, setUploadingTarget] = useState<'avatar' | 'banner' | null>(null);

  const avatarInputRef = useRef<HTMLInputElement | null>(null);
  const bannerInputRef = useRef<HTMLInputElement | null>(null);

  const syncFromUser = (u: UserProfile) => {
    setDisplayName(u.displayName || '');
    setAvatarUrl(u.avatarUrl || '');
    setBannerUrl(u.bannerUrl || null);
    setAvatarFrame(u.avatarFrame || 'default');
    setAccentColor(u.accentColor || '#659BFF');
    setUsernameColor(u.usernameColor || '#F5F7FA');
    setUsernameGradient(u.usernameGradient || 'none');
    setProfileCardStyle((u.profileCardStyle as ProfileCardStyle) || 'obsidian-glass');
    setProfileBgSpeed(u.profileBgSpeed ?? 1.0);
    setProfileGlowIntensity(u.profileGlowIntensity ?? 1.0);
    setBio(u.bio || '');
    setSocialLinks(u.socialLinks || {});
    setFeaturedBadges(u.featuredBadges || []);
    setFeaturedAchievements(u.featuredAchievementIds || []);
    setFeaturedCosmetics(u.featuredCosmeticIds || []);
    setPrivacyPublic(u.privacyProfilePublic);
  };

  useEffect(() => {
    if (!user) return;
    syncFromUser(user);
    apiFetch<{ achievements: AchievementRecord[]; inventory: Array<{ cosmeticId: string; name: string; category: string; primaryColor: string }> }>(
      `/api/players/${user.id}/profile`
    )
      .then((res) => {
        setAchievements(res.achievements || []);
        setInventory(res.inventory || []);
      })
      .catch(() => {});
  }, [apiFetch, user]);

  const hasUnsavedChanges = useMemo(() => {
    if (!user) return false;
    return (
      displayName.trim() !== user.displayName ||
      avatarUrl !== (user.avatarUrl || '') ||
      (bannerUrl || null) !== (user.bannerUrl || null) ||
      avatarFrame !== (user.avatarFrame || 'default') ||
      accentColor !== (user.accentColor || '#659BFF') ||
      usernameColor !== (user.usernameColor || '#F5F7FA') ||
      usernameGradient !== (user.usernameGradient || 'none') ||
      profileCardStyle !== (user.profileCardStyle || 'obsidian-glass') ||
      Math.abs(profileBgSpeed - (user.profileBgSpeed ?? 1)) > 0.01 ||
      Math.abs(profileGlowIntensity - (user.profileGlowIntensity ?? 1)) > 0.01 ||
      bio !== (user.bio || '') ||
      privacyPublic !== user.privacyProfilePublic ||
      JSON.stringify(socialLinks) !== JSON.stringify(user.socialLinks || {}) ||
      JSON.stringify(featuredBadges) !== JSON.stringify(user.featuredBadges || []) ||
      JSON.stringify(featuredAchievements) !== JSON.stringify(user.featuredAchievementIds || []) ||
      JSON.stringify(featuredCosmetics) !== JSON.stringify(user.featuredCosmeticIds || [])
    );
  }, [
    accentColor,
    avatarFrame,
    avatarUrl,
    bannerUrl,
    bio,
    displayName,
    featuredAchievements,
    featuredBadges,
    featuredCosmetics,
    privacyPublic,
    profileBgSpeed,
    profileCardStyle,
    profileGlowIntensity,
    socialLinks,
    user,
    usernameColor,
    usernameGradient,
  ]);

  if (!user) return null;

  const handleFilePicked = (file: File | undefined, target: 'avatar' | 'banner') => {
    if (!file) return;
    if (!['image/png', 'image/jpeg', 'image/webp', 'image/gif'].includes(file.type)) {
      showToast(lang === 'mn' ? 'PNG, JPG, WebP эсвэл GIF зураг сонгоно уу' : 'Please select a PNG, JPG, WebP, or GIF image');
      return;
    }
    setCropTask({ file, target });
  };

  const handleDrop = (e: DragEvent<HTMLDivElement>, target: 'avatar' | 'banner') => {
    e.preventDefault();
    handleFilePicked(e.dataTransfer.files?.[0], target);
  };

  const handleCropConfirmed = async (croppedFile: File) => {
    if (!cropTask) return;
    const target = cropTask.target;
    setCropTask(null);
    setUploadingTarget(target);
    try {
      const uploadedUrl = await uploadProfileMedia(croppedFile);
      if (target === 'avatar') setAvatarUrl(uploadedUrl);
      else setBannerUrl(uploadedUrl);
      showToast(
        target === 'avatar'
          ? lang === 'mn' ? 'Аватар зураг бэлэн боллоо — Хадгалах товч дарна уу' : 'Avatar uploaded — click Save to apply'
          : lang === 'mn' ? 'Баннер зураг бэлэн боллоо — Хадгалах товч дарна уу' : 'Banner uploaded — click Save to apply'
      );
    } catch (err) {
      showToast((err as Error).message);
    } finally {
      setUploadingTarget(null);
    }
  };

  const handleSave = async () => {
    setSaving(true);
    try {
      await apiFetch('/api/profile', {
        method: 'PATCH',
        body: JSON.stringify({
          displayName: displayName.trim() || user.displayName,
          avatarUrl: avatarUrl.trim(),
          bannerUrl: bannerUrl?.trim() ? bannerUrl.trim() : null,
          avatarFrame,
          accentColor,
          usernameColor,
          usernameGradient,
          profileCardStyle,
          profileBgSpeed,
          profileGlowIntensity,
          bio,
          socialLinks,
          featuredBadges,
          featuredAchievementIds: featuredAchievements,
          featuredCosmeticIds: featuredCosmetics,
          privacyProfilePublic: privacyPublic,
        }),
      });
      await refreshData();
      setSavedPulse(true);
      window.setTimeout(() => setSavedPulse(false), 1800);
      showToast(lang === 'mn' ? 'Профайл амжилттай шинэчлэгдлээ' : 'Profile customization saved');
      onSaved?.();
    } catch (err) {
      showToast((err as Error).message);
    } finally {
      setSaving(false);
    }
  };

  const toggleItem = (list: string[], id: string, limit: number, setter: (v: string[]) => void) => {
    if (list.includes(id)) {
      setter(list.filter((x) => x !== id));
    } else if (list.length < limit) {
      setter([...list, id]);
    } else {
      showToast(lang === 'mn' ? `Хамгийн ихдээ ${limit} сонгох боломжтой` : `Up to ${limit} items can be featured`);
    }
  };

  const cardSurfaceClass =
    profileCardStyle === 'carbon-weave'
      ? 'bg-[#0B0E14] border-white/12'
      : profileCardStyle === 'royal-gold'
      ? 'bg-[#120F09] border-[#F2CB7B]/35'
      : profileCardStyle === 'stealth-minimal'
      ? 'bg-[#08090C] border-white/8'
      : 'bg-[#0D1017] border-white/15';

  return (
    <div className="space-y-5">
      {/* Unsaved Changes Sticky Action Bar */}
      <AnimatePresence>
        {hasUnsavedChanges && (
          <motion.div
            initial={{ opacity: 0, y: -8 }}
            animate={{ opacity: 1, y: 0 }}
            exit={{ opacity: 0, y: -8 }}
            transition={SPRING_SNAPPY}
            className="flex flex-wrap items-center justify-between gap-3 rounded-xl border border-[var(--nx-accent)]/45 bg-[#0B0E16] px-4 py-3"
          >
            <div className="flex items-center gap-2 text-xs text-white">
              <Sparkles className="h-4 w-4 text-[var(--nx-accent)]" />
              <span>
                {lang === 'mn'
                  ? 'Хадгалаагүй өөрчлөлтүүд байна. Доорх урьдчилсан харагдац шууд шинэчлэгдэж байна.'
                  : 'You have unsaved customization changes reflected in the live preview.'}
              </span>
            </div>
            <div className="flex items-center gap-2">
              <MagneticButton
                variant="ghost"
                onClick={() => syncFromUser(user)}
                className="rounded-lg px-3 py-1.5 text-xs"
              >
                <RotateCcw className="h-3.5 w-3.5" />
                <span>{lang === 'mn' ? 'Буцаах' : 'Discard'}</span>
              </MagneticButton>
              <MagneticButton onClick={handleSave} disabled={saving} className="rounded-lg px-4 py-1.5 text-xs">
                <Save className="h-3.5 w-3.5" />
                <span>{saving ? '...' : lang === 'mn' ? 'Хадгалах' : 'Save Changes'}</span>
              </MagneticButton>
            </div>
          </motion.div>
        )}
      </AnimatePresence>

      <div className="grid grid-cols-1 xl:grid-cols-12 gap-6 items-start">
        {/* LEFT COLUMN: Instant Live Profile Preview */}
        <div className="xl:col-span-5 xl:sticky xl:top-20 space-y-3">
          <div className="flex items-center justify-between text-xs text-[var(--nx-muted)]">
            <span className="font-semibold uppercase tracking-wider text-[11px]">
              {lang === 'mn' ? 'Шууд харагдац' : 'Live Profile Preview'}
            </span>
            <span className="font-mono text-[11px]" style={{ color: accentColor }}>
              {CARD_STYLES.find((c) => c.id === profileCardStyle)?.[lang === 'mn' ? 'nameMn' : 'name']}
            </span>
          </div>

          <div
            className={`relative overflow-hidden rounded-2xl border shadow-2xl transition-colors ${cardSurfaceClass}`}
            style={{
              boxShadow: `0 24px 48px -22px ${accentColor}${Math.round(profileGlowIntensity * 55)
                .toString(16)
                .padStart(2, '0')}`,
            }}
          >
            {/* Banner Preview */}
            <div className="relative h-36 w-full overflow-hidden bg-[#06080E]">
              {bannerUrl ? (
                <img
                  src={bannerUrl}
                  alt="Banner preview"
                  referrerPolicy="no-referrer"
                  className="h-full w-full object-cover"
                />
              ) : (
                <div
                  className="h-full w-full"
                  style={{
                    background: `radial-gradient(ellipse 85% 70% at 25% 25%, ${accentColor}44, transparent 70%), linear-gradient(135deg, #06080E 0%, #101522 100%)`,
                  }}
                />
              )}
              <div className="absolute inset-0 bg-gradient-to-t from-[#0D1017] via-black/35 to-transparent" />
            </div>

            {/* Identity Block */}
            <div className="relative z-10 -mt-11 px-5 pb-5 space-y-4">
              <div className="flex items-end justify-between gap-3">
                <AvatarWithFrame
                  src={avatarUrl}
                  alt={displayName || user.displayName}
                  frameId={avatarFrame}
                  size="xl"
                  isOnline={true}
                  accentColor={accentColor}
                />
                {user.rank && (
                  <div className="mb-1 flex items-center gap-2 rounded-xl border border-white/10 bg-black/55 px-3 py-1.5">
                    <RankBadge rank={user.rank} lang={lang} size="sm" />
                  </div>
                )}
              </div>

              <div>
                <div className="flex flex-wrap items-center gap-2">
                  {user.clanTag && (
                    <span className="font-mono text-sm font-bold" style={{ color: accentColor }}>
                      [{user.clanTag}]
                    </span>
                  )}
                  <StyledUsername
                    name={displayName || user.displayName}
                    gradientId={usernameGradient}
                    color={usernameColor}
                    className="text-xl font-bold"
                  />
                </div>
                <div className="mt-1.5 flex flex-wrap items-center gap-2">
                  <RoleBadges roles={user.customRoles} lang={lang} max={3} />
                  {user.vipTier && (
                    <span className="text-[11px] font-semibold text-[#F2CB7B]">· {user.vipTier}</span>
                  )}
                </div>
                {bio && <p className="mt-2.5 text-xs leading-relaxed text-[var(--nx-muted)]">{bio}</p>}
              </div>

              {/* Featured Badges & Showcase Preview */}
              {(featuredBadges.length > 0 || featuredAchievements.length > 0 || featuredCosmetics.length > 0) && (
                <div className="border-t border-white/10 pt-3 space-y-2 text-[11px]">
                  {featuredBadges.length > 0 && (
                    <div className="flex flex-wrap gap-2 text-[var(--nx-muted)]">
                      {featuredBadges.map((b) => {
                        const meta = COMMUNITY_BADGE_OPTIONS.find((x) => x.id === b);
                        return (
                          <span key={b} className="inline-flex items-center gap-1 text-white/90">
                            <Award className="h-3 w-3" style={{ color: accentColor }} />
                            <span>{meta ? (lang === 'mn' ? meta.labelMn : meta.label) : b}</span>
                          </span>
                        );
                      })}
                    </div>
                  )}
                  {featuredAchievements.length > 0 && (
                    <div className="text-[var(--nx-muted)]">
                      {featuredAchievements.length} {lang === 'mn' ? 'онцолсон амжилт' : 'featured achievement(s)'}
                    </div>
                  )}
                  {featuredCosmetics.length > 0 && (
                    <div className="text-[var(--nx-muted)]">
                      {featuredCosmetics.length} {lang === 'mn' ? 'онцолсон скин' : 'featured skin(s)'}
                    </div>
                  )}
                </div>
              )}

              <div className="flex items-center justify-between border-t border-white/10 pt-3 text-xs">
                <span className="font-mono text-[#F2CB7B] tabular-nums">{user.elo.toLocaleString()} ELO</span>
                <span className="text-[var(--nx-muted)]">
                  {privacyPublic
                    ? lang === 'mn' ? 'Нийтийн профайл' : 'Public Profile'
                    : lang === 'mn' ? 'Нууц профайл' : 'Private Profile'}
                </span>
              </div>
            </div>
          </div>

          <div className="flex items-center gap-2">
            <MagneticButton
              variant="secondary"
              onClick={() => syncFromUser(user)}
              className="flex-1 rounded-xl py-2.5 text-xs"
            >
              <RotateCcw className="h-3.5 w-3.5" />
              <span>{lang === 'mn' ? 'Сэргээх' : 'Reset'}</span>
            </MagneticButton>
            <MagneticButton
              onClick={handleSave}
              disabled={saving}
              className="flex-1 rounded-xl py-2.5 text-xs"
            >
              {savedPulse ? <Check className="h-3.5 w-3.5" /> : <Save className="h-3.5 w-3.5" />}
              <span>
                {saving
                  ? '...'
                  : savedPulse
                  ? lang === 'mn' ? 'Хадгалагдлаа' : 'Saved'
                  : lang === 'mn' ? 'Профайл хадгалах' : 'Save Profile'}
              </span>
            </MagneticButton>
          </div>
        </div>

        {/* RIGHT COLUMN: Studio Controls */}
        <InteractiveCard tilt={false} className="xl:col-span-7 p-5 space-y-5">
          <AnimatedTabs
            layoutGroupId="profile-studio-subtabs"
            active={tab}
            onChange={setTab}
            items={[
              { id: 'media' as const, label: lang === 'mn' ? 'Зураг & Хүрээ' : 'Avatar & Banner', icon: ImagePlus },
              { id: 'style' as const, label: lang === 'mn' ? 'Өнгө & Загвар' : 'Style & FX', icon: Palette },
              { id: 'showcase' as const, label: lang === 'mn' ? 'Онцлох' : 'Showcase', icon: Award },
              { id: 'identity' as const, label: lang === 'mn' ? 'Танилцуулга' : 'Bio & Links', icon: Link2 },
            ]}
          />

          {tab === 'media' && (
            <div className="space-y-6">
              {/* Drag & Drop Avatar & Banner Upload */}
              <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
                <div
                  onDragOver={(e) => e.preventDefault()}
                  onDrop={(e) => handleDrop(e, 'avatar')}
                  className="rounded-xl border border-dashed border-[var(--nx-border)] bg-[var(--nx-surface-elevated)] p-4 text-center space-y-2.5 hover:border-[var(--nx-accent)]/60 transition-colors"
                >
                  <input
                    ref={avatarInputRef}
                    type="file"
                    accept="image/png,image/jpeg,image/webp,image/gif"
                    className="hidden"
                    onChange={(e) => handleFilePicked(e.target.files?.[0], 'avatar')}
                  />
                  <div className="mx-auto flex justify-center">
                    <AvatarWithFrame src={avatarUrl} alt="Avatar" frameId={avatarFrame} size="md" />
                  </div>
                  <div className="text-xs font-semibold text-[var(--nx-text)]">
                    {lang === 'mn' ? 'Профайл зураг (1:1 / GIF)' : 'Profile Avatar (1:1 / GIF)'}
                  </div>
                  <p className="text-[11px] text-[var(--nx-muted)]">
                    {lang === 'mn' ? 'Чирж оруулах эсвэл компьютерээс сонгох' : 'Drag & drop or upload PNG, JPG, WebP, GIF'}
                  </p>
                  <MagneticButton
                    variant="secondary"
                    disabled={uploadingTarget === 'avatar'}
                    onClick={() => avatarInputRef.current?.click()}
                    className="w-full rounded-lg py-1.5 text-xs"
                  >
                    <Upload className="h-3.5 w-3.5" />
                    <span>{uploadingTarget === 'avatar' ? '...' : lang === 'mn' ? 'Зураг сонгох' : 'Upload Avatar'}</span>
                  </MagneticButton>
                </div>

                <div
                  onDragOver={(e) => e.preventDefault()}
                  onDrop={(e) => handleDrop(e, 'banner')}
                  className="rounded-xl border border-dashed border-[var(--nx-border)] bg-[var(--nx-surface-elevated)] p-4 text-center space-y-2.5 hover:border-[var(--nx-accent)]/60 transition-colors"
                >
                  <input
                    ref={bannerInputRef}
                    type="file"
                    accept="image/png,image/jpeg,image/webp,image/gif"
                    className="hidden"
                    onChange={(e) => handleFilePicked(e.target.files?.[0], 'banner')}
                  />
                  <div className="h-12 w-full overflow-hidden rounded-lg bg-black/50">
                    {bannerUrl ? (
                      <img src={bannerUrl} alt="Banner" className="h-full w-full object-cover" />
                    ) : (
                      <div className="flex h-full items-center justify-center text-[11px] text-[var(--nx-muted)]">
                        16:5 Banner
                      </div>
                    )}
                  </div>
                  <div className="text-xs font-semibold text-[var(--nx-text)]">
                    {lang === 'mn' ? 'Профайл баннер (16:5 / GIF)' : 'Profile Banner (16:5 / GIF)'}
                  </div>
                  <p className="text-[11px] text-[var(--nx-muted)]">
                    {lang === 'mn' ? 'Хөдөлгөөнт GIF эсвэл өргөн зураг дэмжинэ' : 'Supports cropped CS2 backdrops or animated GIFs'}
                  </p>
                  <div className="flex gap-2">
                    <MagneticButton
                      variant="secondary"
                      disabled={uploadingTarget === 'banner'}
                      onClick={() => bannerInputRef.current?.click()}
                      className="flex-1 rounded-lg py-1.5 text-xs"
                    >
                      <Upload className="h-3.5 w-3.5" />
                      <span>{uploadingTarget === 'banner' ? '...' : lang === 'mn' ? 'Баннер солих' : 'Upload Banner'}</span>
                    </MagneticButton>
                    {bannerUrl && (
                      <MagneticButton
                        variant="ghost"
                        onClick={() => setBannerUrl(null)}
                        className="rounded-lg px-2.5 py-1.5 text-xs"
                      >
                        {lang === 'mn' ? 'Арилгах' : 'Clear'}
                      </MagneticButton>
                    )}
                  </div>
                </div>
              </div>

              {/* 15+ Animated Avatar Frame Selector */}
              <div className="space-y-3">
                <div className="flex items-center justify-between">
                  <label className="text-xs font-semibold text-[var(--nx-text)]">
                    {lang === 'mn' ? 'Хөдөлгөөнт Аватар Хүрээ (16 төрөл)' : 'Animated Avatar Frames (16 Presets)'}
                  </label>
                  <span className="text-[11px] text-[var(--nx-muted)]">
                    {FramePreviewLabel(AVATAR_FRAMES.find((f) => f.id === avatarFrame) || AVATAR_FRAMES[0], lang)}
                  </span>
                </div>
                <div className="grid grid-cols-2 sm:grid-cols-4 gap-2.5">
                  {AVATAR_FRAMES.map((fr) => {
                    const selected = avatarFrame === fr.id;
                    return (
                      <button
                        key={fr.id}
                        type="button"
                        onClick={() => setAvatarFrame(fr.id)}
                        className={`flex flex-col items-center gap-2 rounded-xl border p-2.5 text-center transition-colors ${
                          selected
                            ? 'border-[var(--nx-accent)] bg-[var(--nx-accent)]/12 text-white'
                            : 'border-[var(--nx-border)] bg-[var(--nx-surface-elevated)] text-[var(--nx-muted)] hover:border-white/25 hover:text-white'
                        }`}
                      >
                        <AvatarWithFrame src={avatarUrl} alt={fr.name} frameId={fr.id} size="sm" />
                        <span className="truncate w-full text-[11px] font-medium">
                          {lang === 'mn' ? fr.nameMn : fr.name}
                        </span>
                      </button>
                    );
                  })}
                </div>
              </div>
            </div>
          )}

          {tab === 'style' && (
            <div className="space-y-5">
              {/* Card Style */}
              <div className="space-y-2.5">
                <label className="flex items-center gap-1.5 text-xs font-semibold text-[var(--nx-text)]">
                  <Layers className="h-3.5 w-3.5 text-[var(--nx-accent)]" />
                  <span>{lang === 'mn' ? 'Картны загвар' : 'Profile Card Surface Style'}</span>
                </label>
                <div className="grid grid-cols-1 sm:grid-cols-2 gap-2.5">
                  {CARD_STYLES.map((cs) => (
                    <button
                      key={cs.id}
                      type="button"
                      onClick={() => setProfileCardStyle(cs.id)}
                      className={`rounded-xl border p-3 text-left transition-colors ${
                        profileCardStyle === cs.id
                          ? 'border-[var(--nx-accent)] bg-[var(--nx-accent)]/12'
                          : 'border-[var(--nx-border)] bg-[var(--nx-surface-elevated)] hover:border-white/25'
                      }`}
                    >
                      <div className="text-xs font-semibold text-[var(--nx-text)]">
                        {lang === 'mn' ? cs.nameMn : cs.name}
                      </div>
                      <div className="mt-0.5 text-[11px] text-[var(--nx-muted)]">
                        {lang === 'mn' ? cs.descMn : cs.desc}
                      </div>
                    </button>
                  ))}
                </div>
              </div>

              {/* Username Gradient & Solid Color */}
              <div className="space-y-2.5">
                <label className="text-xs font-semibold text-[var(--nx-text)]">
                  {lang === 'mn' ? 'Хэрэглэгчийн нэрийн градиент' : 'Animated Username Gradient'}
                </label>
                <div className="grid grid-cols-2 sm:grid-cols-4 gap-2">
                  {USERNAME_GRADIENTS.map((ug) => (
                    <button
                      key={ug.id}
                      type="button"
                      onClick={() => setUsernameGradient(ug.id)}
                      className={`rounded-lg border px-2.5 py-2 text-xs font-medium transition-colors ${
                        usernameGradient === ug.id
                          ? 'border-[var(--nx-accent)] bg-[var(--nx-accent)]/12 text-white'
                          : 'border-[var(--nx-border)] bg-[var(--nx-surface-elevated)] text-[var(--nx-muted)]'
                      }`}
                    >
                      <StyledUsername
                        name={lang === 'mn' ? ug.nameMn : ug.name}
                        gradientId={ug.id}
                        color={usernameColor}
                        className="text-xs font-bold"
                      />
                    </button>
                  ))}
                </div>
              </div>

              {/* Accent Color & Username Solid Color */}
              <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
                <div className="space-y-2">
                  <label className="text-xs font-semibold text-[var(--nx-text)]">
                    {lang === 'mn' ? 'Профайлын акцент өнгө' : 'Profile Accent Color'}
                  </label>
                  <div className="flex flex-wrap items-center gap-2">
                    {ACCENT_PRESETS.map((c) => (
                      <button
                        key={c}
                        type="button"
                        onClick={() => setAccentColor(c)}
                        className={`h-7 w-7 rounded-lg border-2 ${
                          accentColor.toUpperCase() === c ? 'border-white' : 'border-transparent'
                        }`}
                        style={{ backgroundColor: c }}
                      />
                    ))}
                    <input
                      type="text"
                      value={accentColor}
                      onChange={(e) => setAccentColor(e.target.value)}
                      className="w-24 rounded-lg border border-[var(--nx-border)] bg-[var(--nx-surface-elevated)] px-2 py-1 font-mono text-xs"
                    />
                  </div>
                </div>

                <div className="space-y-2">
                  <label className="text-xs font-semibold text-[var(--nx-text)]">
                    {lang === 'mn' ? 'Үндсэн нэрийн өнгө' : 'Solid Username Color'}
                  </label>
                  <div className="flex items-center gap-2">
                    <input
                      type="color"
                      value={usernameColor}
                      onChange={(e) => setUsernameColor(e.target.value)}
                      className="h-8 w-10 cursor-pointer rounded border border-[var(--nx-border)] bg-transparent"
                    />
                    <input
                      type="text"
                      value={usernameColor}
                      onChange={(e) => setUsernameColor(e.target.value)}
                      className="w-28 rounded-lg border border-[var(--nx-border)] bg-[var(--nx-surface-elevated)] px-2.5 py-1.5 font-mono text-xs"
                    />
                  </div>
                </div>
              </div>

              {/* Animation Speed & Glow Sliders */}
              <div className="grid grid-cols-1 sm:grid-cols-2 gap-4 border-t border-[var(--nx-border)] pt-4">
                <div className="space-y-1.5">
                  <div className="flex justify-between text-xs">
                    <span className="text-[var(--nx-muted)]">{lang === 'mn' ? 'Арын эффект хурд' : 'Banner Animation Speed'}</span>
                    <span className="font-mono tabular-nums">{profileBgSpeed.toFixed(1)}x</span>
                  </div>
                  <input
                    type="range"
                    min={0.3}
                    max={2.0}
                    step={0.1}
                    value={profileBgSpeed}
                    onChange={(e) => setProfileBgSpeed(Number(e.target.value))}
                    className="w-full accent-[var(--nx-accent)] cursor-pointer"
                  />
                </div>
                <div className="space-y-1.5">
                  <div className="flex justify-between text-xs">
                    <span className="text-[var(--nx-muted)]">{lang === 'mn' ? 'Гэрэлтэлтийн эрчим' : 'Aura Glow Intensity'}</span>
                    <span className="font-mono tabular-nums">{Math.round(profileGlowIntensity * 100)}%</span>
                  </div>
                  <input
                    type="range"
                    min={0.2}
                    max={2.0}
                    step={0.1}
                    value={profileGlowIntensity}
                    onChange={(e) => setProfileGlowIntensity(Number(e.target.value))}
                    className="w-full accent-[var(--nx-accent)] cursor-pointer"
                  />
                </div>
              </div>
            </div>
          )}

          {tab === 'showcase' && (
            <div className="space-y-5">
              <div className="space-y-2">
                <div className="flex justify-between text-xs">
                  <span className="font-semibold text-[var(--nx-text)]">
                    {lang === 'mn' ? 'Нийгэмлэгийн тэмдэг (3 хүртэл)' : 'Community Badges (Max 3)'}
                  </span>
                  <span className="font-mono text-[var(--nx-muted)]">{featuredBadges.length}/3</span>
                </div>
                <div className="grid grid-cols-2 sm:grid-cols-3 gap-2">
                  {COMMUNITY_BADGE_OPTIONS.map((b) => {
                    const active = featuredBadges.includes(b.id);
                    return (
                      <button
                        key={b.id}
                        type="button"
                        onClick={() => toggleItem(featuredBadges, b.id, 3, setFeaturedBadges)}
                        className={`rounded-lg border px-3 py-2 text-left text-xs transition-colors ${
                          active
                            ? 'border-[var(--nx-accent)] bg-[var(--nx-accent)]/15 text-white'
                            : 'border-[var(--nx-border)] bg-[var(--nx-surface-elevated)] text-[var(--nx-muted)]'
                        }`}
                      >
                        {lang === 'mn' ? b.labelMn : b.label}
                      </button>
                    );
                  })}
                </div>
              </div>

              <div className="space-y-2">
                <div className="flex justify-between text-xs">
                  <span className="font-semibold text-[var(--nx-text)]">
                    {lang === 'mn' ? 'Онцолсон Амжилтууд (3 хүртэл)' : 'Featured Achievements (Max 3)'}
                  </span>
                  <span className="font-mono text-[var(--nx-muted)]">{featuredAchievements.length}/3</span>
                </div>
                <div className="grid grid-cols-1 sm:grid-cols-2 gap-2">
                  {achievements.filter((a) => a.unlocked).map((a) => {
                    const active = featuredAchievements.includes(a.id);
                    return (
                      <button
                        key={a.id}
                        type="button"
                        onClick={() => toggleItem(featuredAchievements, a.id, 3, setFeaturedAchievements)}
                        className={`rounded-lg border px-3 py-2 text-left text-xs transition-colors ${
                          active
                            ? 'border-[#F2CB7B] bg-[#F2CB7B]/12 text-white'
                            : 'border-[var(--nx-border)] bg-[var(--nx-surface-elevated)] text-[var(--nx-muted)]'
                        }`}
                      >
                        <div className="font-semibold text-[var(--nx-text)]">
                          {lang === 'mn' ? a.titleMn : a.title}
                        </div>
                        <div className="text-[11px] opacity-75">{a.rarity}</div>
                      </button>
                    );
                  })}
                  {achievements.filter((a) => a.unlocked).length === 0 && (
                    <p className="text-xs text-[var(--nx-muted)]">
                      {lang === 'mn' ? 'Түгжээ нь тайлагдсан амжилт алга.' : 'Unlock achievements in Rewards to feature them.'}
                    </p>
                  )}
                </div>
              </div>

              <div className="space-y-2">
                <div className="flex justify-between text-xs">
                  <span className="font-semibold text-[var(--nx-text)]">
                    {lang === 'mn' ? 'Онцолсон Скин / Эд зүйлс (4 хүртэл)' : 'Featured Inventory Skins (Max 4)'}
                  </span>
                  <span className="font-mono text-[var(--nx-muted)]">{featuredCosmetics.length}/4</span>
                </div>
                <div className="grid grid-cols-1 sm:grid-cols-2 gap-2">
                  {inventory.map((item) => {
                    const active = featuredCosmetics.includes(item.cosmeticId);
                    return (
                      <button
                        key={item.cosmeticId}
                        type="button"
                        onClick={() => toggleItem(featuredCosmetics, item.cosmeticId, 4, setFeaturedCosmetics)}
                        className={`flex items-center justify-between rounded-lg border px-3 py-2 text-left text-xs transition-colors ${
                          active
                            ? 'border-[var(--nx-accent)] bg-[var(--nx-accent)]/15 text-white'
                            : 'border-[var(--nx-border)] bg-[var(--nx-surface-elevated)] text-[var(--nx-muted)]'
                        }`}
                      >
                        <span className="truncate font-medium text-[var(--nx-text)]">{item.name}</span>
                        <span
                          className="h-2.5 w-2.5 shrink-0 rounded-full"
                          style={{ backgroundColor: item.primaryColor }}
                        />
                      </button>
                    );
                  })}
                  {inventory.length === 0 && (
                    <p className="text-xs text-[var(--nx-muted)]">
                      {lang === 'mn' ? 'Дэлгүүрээс скин авч энд онцолно уу.' : 'Redeem items from the Shop to feature them.'}
                    </p>
                  )}
                </div>
              </div>
            </div>
          )}

          {tab === 'identity' && (
            <div className="space-y-4">
              <div className="space-y-1.5">
                <label className="text-xs font-medium text-[var(--nx-muted)]">
                  {lang === 'mn' ? 'Харагдах нэр' : 'Display Name'}
                </label>
                <input
                  value={displayName}
                  onChange={(e) => setDisplayName(e.target.value)}
                  minLength={2}
                  maxLength={32}
                  className="w-full rounded-lg border border-[var(--nx-border)] bg-[var(--nx-surface-elevated)] px-3 py-2 text-sm text-[var(--nx-text)] focus:border-[var(--nx-accent)] focus:outline-none"
                />
              </div>

              <div className="space-y-1.5">
                <div className="flex justify-between text-xs">
                  <label className="font-medium text-[var(--nx-muted)]">
                    {lang === 'mn' ? 'Профайлын танилцуулга (Bio)' : 'Profile Bio'}
                  </label>
                  <span className="font-mono text-[11px] text-[var(--nx-muted)]">{bio.length}/280</span>
                </div>
                <textarea
                  rows={3}
                  maxLength={280}
                  value={bio}
                  onChange={(e) => setBio(e.target.value)}
                  placeholder={lang === 'mn' ? 'Тоглолтын үүрэг, багийн туршлага...' : 'Your CS2 role, crosshair ethos, or team notes...'}
                  className="w-full rounded-lg border border-[var(--nx-border)] bg-[var(--nx-surface-elevated)] p-3 text-sm text-[var(--nx-text)] focus:border-[var(--nx-accent)] focus:outline-none"
                />
              </div>

              <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
                {(
                  [
                    { key: 'steam', label: 'Steam URL', placeholder: 'https://steamcommunity.com/id/...' },
                    { key: 'faceit', label: 'FACEIT URL', placeholder: 'https://www.faceit.com/en/players/...' },
                    { key: 'twitch', label: 'Twitch URL', placeholder: 'https://twitch.tv/...' },
                    { key: 'youtube', label: 'YouTube URL', placeholder: 'https://youtube.com/@...' },
                  ] as const
                ).map((field) => (
                  <div key={field.key} className="space-y-1">
                    <label className="text-[11px] font-medium text-[var(--nx-muted)]">{field.label}</label>
                    <input
                      value={socialLinks[field.key] || ''}
                      onChange={(e) => setSocialLinks((prev) => ({ ...prev, [field.key]: e.target.value }))}
                      placeholder={field.placeholder}
                      className="w-full rounded-lg border border-[var(--nx-border)] bg-[var(--nx-surface-elevated)] px-3 py-1.5 text-xs text-[var(--nx-text)] focus:border-[var(--nx-accent)] focus:outline-none"
                    />
                  </div>
                ))}
              </div>

              <div className="flex items-center justify-between border-t border-[var(--nx-border)] pt-4">
                <div className="flex items-center gap-2">
                  <Shield className="h-4 w-4 text-[var(--nx-accent)]" />
                  <div>
                    <div className="text-xs font-semibold text-[var(--nx-text)]">
                      {lang === 'mn' ? 'Нийтийн профайл харагдац' : 'Public Profile Visibility'}
                    </div>
                    <div className="text-[11px] text-[var(--nx-muted)]">
                      {lang === 'mn' ? 'Бусад тоглогчид таны профайлыг харах эсэх' : 'Allow community members to view your profile'}
                    </div>
                  </div>
                </div>
                <button
                  type="button"
                  role="switch"
                  aria-checked={privacyPublic}
                  onClick={() => setPrivacyPublic((v) => !v)}
                  className={`relative flex h-6 w-11 items-center rounded-full p-1 transition-colors ${
                    privacyPublic ? 'bg-[var(--nx-accent)]' : 'bg-white/15'
                  }`}
                >
                  <span className={`h-4 w-4 rounded-full bg-white shadow transition-transform ${privacyPublic ? 'translate-x-5' : ''}`} />
                </button>
              </div>
            </div>
          )}
        </InteractiveCard>
      </div>

      {/* Image Crop Modal */}
      <ImageCropModal
        file={cropTask?.file || null}
        aspect={cropTask?.target === 'banner' ? '16:5' : '1:1'}
        title={
          cropTask?.target === 'banner'
            ? lang === 'mn' ? 'Профайл баннер тайрах' : 'Crop Profile Banner (16:5)'
            : lang === 'mn' ? 'Профайл зураг тайрах' : 'Crop Profile Avatar (1:1)'
        }
        lang={lang}
        onCancel={() => setCropTask(null)}
        onConfirm={handleCropConfirmed}
      />
    </div>
  );
}
