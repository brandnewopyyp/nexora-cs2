import { useEffect, useState } from 'react';
import type { FormEvent } from 'react';
import {
  Check,
  Copy,
  KeyRound,
  LogOut,
  Palette,
  Server,
  Shield,
  Sliders,
  Sparkles,
  User,
} from 'lucide-react';
import { motion } from 'motion/react';
import { useNexora } from '../context/NexoraContext';
import { formatUlaanbaatarDate } from '../i18n/translations';
import { EloProgressBar, RankBadge, RoleBadges } from '../components/ranks/RankBadge';
import {
  AnimatedCounter,
  InteractiveCard,
  MagneticButton,
  SPRING_SNAPPY,
} from '../components/ui/MotionPrimitives';
import type { EloHistoryEntry, ReservationRecord } from '../types/nexora';

interface ReservationWithPin extends ReservationRecord {
  accessPin?: string;
}

const ACCENT_PRESETS = ['#659BFF', '#38BDF8', '#34D399', '#F2CB7B', '#EC4899', '#F97316'];

const AVATAR_FRAMES = [
  { id: 'default', labelMn: 'Үндсэн', labelEn: 'Default' },
  { id: 'obsidian-silk', labelMn: 'Обсидиан Торго', labelEn: 'Obsidian Silk' },
  { id: 'steppe-gold', labelMn: 'Талын Алт', labelEn: 'Steppe Gold' },
  { id: 'cobalt-pulse', labelMn: 'Кобальт Импульс', labelEn: 'Cobalt Pulse' },
];

export function ReservationsAndAccountPage({ mode = 'reservations' }: { mode?: 'reservations' | 'account' }) {
  const {
    apiFetch,
    user,
    setAuthModalOpen,
    refreshData,
    navigate,
    lang,
    setLang,
    logout,
    showToast,
  } = useNexora();

  const [providerConfigured, setProviderConfigured] = useState(false);
  const [reservations, setReservations] = useState<ReservationWithPin[]>([]);
  const [lastCreatedPin, setLastCreatedPin] = useState<string | null>(null);
  const [copiedPin, setCopiedPin] = useState(false);

  const [serverName, setServerName] = useState('UB Scrim Arena #1');
  const [resMode, setResMode] = useState('Competitive 5v5');
  const [resMap, setResMap] = useState('de_mirage');
  const [maxPlayers, setMaxPlayers] = useState(10);
  const [durationHours, setDurationHours] = useState(2);
  const [submittingRes, setSubmittingRes] = useState(false);

  const [displayName, setDisplayName] = useState(user?.displayName || '');
  const [accentColor, setAccentColor] = useState(user?.accentColor || '#659BFF');
  const [avatarFrame, setAvatarFrame] = useState(user?.avatarFrame || 'default');
  const [privacyPublic, setPrivacyPublic] = useState(user?.privacyProfilePublic ?? true);
  const [savingProfile, setSavingProfile] = useState(false);
  const [eloHistory, setEloHistory] = useState<EloHistoryEntry[]>([]);

  useEffect(() => {
    if (user) {
      setDisplayName(user.displayName);
      setAccentColor(user.accentColor || '#659BFF');
      setAvatarFrame(user.avatarFrame || 'default');
      setPrivacyPublic(user.privacyProfilePublic);
      if (mode === 'account') {
        apiFetch<{ history: EloHistoryEntry[] }>(`/api/players/${user.id}/elo-history`)
          .then((res) => setEloHistory(res.history || []))
          .catch(() => {});
      }
    }
  }, [apiFetch, mode, user]);

  const loadReservations = async () => {
    if (!user) return;
    try {
      const res = await apiFetch<{ providerConfigured: boolean; reservations: ReservationWithPin[] }>(
        '/api/reservations'
      );
      setProviderConfigured(res.providerConfigured);
      setReservations(res.reservations);
    } catch {
      // handled cleanly
    }
  };

  useEffect(() => {
    if (mode === 'reservations' && user) {
      loadReservations();
    }
  }, [mode, user]);

  const handleCreateReservation = async (e: FormEvent) => {
    e.preventDefault();
    if (!user) return setAuthModalOpen(true);
    setSubmittingRes(true);
    try {
      const res = await apiFetch<{ ok: boolean; id: string; accessPin: string; providerConfigured: boolean }>(
        '/api/reservations',
        {
          method: 'POST',
          body: JSON.stringify({
            serverName,
            mode: resMode,
            map: resMap,
            maxPlayers,
            region: 'MN-UB',
            durationHours,
          }),
        }
      );
      setLastCreatedPin(res.accessPin);
      setProviderConfigured(res.providerConfigured);
      await loadReservations();
      showToast(lang === 'mn' ? 'Захиалгын хүсэлт бүртгэгдлээ' : 'Server reservation queued');
    } catch (err) {
      showToast((err as Error).message);
    } finally {
      setSubmittingRes(false);
    }
  };

  const handleSaveProfile = async (e: FormEvent) => {
    e.preventDefault();
    if (!user) return setAuthModalOpen(true);
    setSavingProfile(true);
    try {
      await apiFetch('/api/profile', {
        method: 'PATCH',
        body: JSON.stringify({
          displayName: displayName.trim(),
          accentColor,
          avatarFrame,
          privacyProfilePublic: privacyPublic,
        }),
      });
      await refreshData();
      showToast(lang === 'mn' ? 'Профайл хадгалагдлаа' : 'Profile settings updated');
    } catch (err) {
      showToast((err as Error).message);
    } finally {
      setSavingProfile(false);
    }
  };

  if (!user) {
    return (
      <InteractiveCard tilt={false} className="mx-auto max-w-xl p-8 text-center space-y-4">
        <div className="mx-auto flex h-12 w-12 items-center justify-center rounded-xl bg-[var(--nx-accent)]/15 text-[var(--nx-accent)]">
          {mode === 'reservations' ? <Server className="h-6 w-6" /> : <User className="h-6 w-6" />}
        </div>
        <h1 className="font-display text-xl font-bold text-[var(--nx-text)]">
          {mode === 'reservations'
            ? lang === 'mn'
              ? 'Хувийн сервер захиалах'
              : 'Private Server Reservations'
            : lang === 'mn'
            ? 'Хэрэглэгчийн профайл ба Нууцлал'
            : 'Account & Privacy Settings'}
        </h1>
        <p className="text-sm text-[var(--nx-muted)]">
          {lang === 'mn'
            ? 'Үргэлжлүүлэхийн тулд Steam эсвэл админ эрхээрээ нэвтэрнэ үү.'
            : 'Sign in with Steam or staff credentials to access this section.'}
        </p>
        <MagneticButton onClick={() => setAuthModalOpen(true)} className="rounded-xl px-5 py-2.5 text-xs">
          <KeyRound className="h-4 w-4" />
          <span>{lang === 'mn' ? 'Нэвтрэх' : 'Sign In'}</span>
        </MagneticButton>
      </InteractiveCard>
    );
  }

  if (mode === 'reservations') {
    return (
      <div className="space-y-6">
        <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-4">
          <div>
            <h1 className="font-display text-2xl font-bold text-[var(--nx-text)]">
              {lang === 'mn' ? 'Хувийн CS2 Сервер Захиалга' : 'Private Server Reservations'}
            </h1>
            <p className="mt-1 text-xs sm:text-sm text-[var(--nx-muted)]">
              {lang === 'mn'
                ? '128-тик хувийн тоглолт, клан scrim болон бэлтгэлийн өрөө захиалах'
                : 'Schedule dedicated 128-tick scrims, 1v1 lobbies, and clan practice servers'}
            </p>
          </div>
          <span
            className={`inline-flex items-center gap-2 rounded-lg border px-3 py-1.5 text-xs font-medium self-start ${
              providerConfigured
                ? 'border-[#59D98E]/40 bg-[#59D98E]/10 text-[#59D98E]'
                : 'border-[#F2CB7B]/40 bg-[#F2CB7B]/10 text-[#F2CB7B]'
            }`}
          >
            <Server className="h-3.5 w-3.5" />
            <span>
              {providerConfigured
                ? lang === 'mn'
                  ? 'Хостинг адаптер идэвхтэй'
                  : 'Provider Adapter Connected'
                : lang === 'mn'
                ? 'Хостинг адаптер тохируулаагүй (Хүлээгдэж буй горим)'
                : 'Unconfigured Provider Adapter (Queue Mode)'}
            </span>
          </span>
        </div>

        {!providerConfigured && (
          <div className="rounded-xl border border-[#F2CB7B]/30 bg-[#F2CB7B]/5 p-4 text-xs text-[var(--nx-muted)] leading-relaxed">
            {lang === 'mn'
              ? 'HOSTING_PROVIDER_API_URL орчны хувьсагч тохируулагдаагүй тул захиалгууд өгөгдлийн санд "queued" төлөвт хадгалагдах бөгөөд бодит IP хаяг хуваарилахгүй.'
              : 'HOSTING_PROVIDER_API_URL is not configured on this server. Reservations are persisted cleanly in the database in queued state without fabricating live server IPs.'}
          </div>
        )}

        <div className="grid grid-cols-1 lg:grid-cols-12 gap-6">
          <InteractiveCard tilt={false} className="lg:col-span-5 p-5 h-fit">
            <form onSubmit={handleCreateReservation} className="space-y-4">
              <h2 className="font-display text-base font-bold text-[var(--nx-text)]">
                {lang === 'mn' ? 'Шинэ сервер захиалах' : 'Create Reservation'}
              </h2>

              <div className="space-y-1.5">
                <label className="text-xs text-[var(--nx-muted)]">
                  {lang === 'mn' ? 'Серверийн нэр' : 'Server Name'}
                </label>
                <input
                  required
                  minLength={3}
                  maxLength={48}
                  value={serverName}
                  onChange={(e) => setServerName(e.target.value)}
                  className="w-full rounded-lg border border-[var(--nx-border)] bg-[var(--nx-surface-elevated)] px-3 py-2 text-sm text-[var(--nx-text)] focus:border-[var(--nx-accent)] focus:outline-none"
                />
              </div>

              <div className="grid grid-cols-2 gap-3">
                <div className="space-y-1.5">
                  <label className="text-xs text-[var(--nx-muted)]">{lang === 'mn' ? 'Горим' : 'Mode'}</label>
                  <select
                    value={resMode}
                    onChange={(e) => setResMode(e.target.value)}
                    className="w-full rounded-lg border border-[var(--nx-border)] bg-[var(--nx-surface-elevated)] px-3 py-2 text-sm text-[var(--nx-text)] focus:border-[var(--nx-accent)] focus:outline-none"
                  >
                    <option value="Competitive 5v5">Competitive 5v5</option>
                    <option value="Retake">Retake</option>
                    <option value="Wingman 2v2">Wingman 2v2</option>
                    <option value="Practice">Clan Practice</option>
                  </select>
                </div>
                <div className="space-y-1.5">
                  <label className="text-xs text-[var(--nx-muted)]">{lang === 'mn' ? 'Газрын зураг' : 'Map'}</label>
                  <select
                    value={resMap}
                    onChange={(e) => setResMap(e.target.value)}
                    className="w-full rounded-lg border border-[var(--nx-border)] bg-[var(--nx-surface-elevated)] px-3 py-2 text-sm font-mono text-[var(--nx-text)] focus:border-[var(--nx-accent)] focus:outline-none"
                  >
                    <option value="de_mirage">de_mirage</option>
                    <option value="de_inferno">de_inferno</option>
                    <option value="de_ancient">de_ancient</option>
                    <option value="de_anubis">de_anubis</option>
                    <option value="de_nuke">de_nuke</option>
                    <option value="de_overpass">de_overpass</option>
                  </select>
                </div>
              </div>

              <div className="grid grid-cols-2 gap-3">
                <div className="space-y-1.5">
                  <label className="text-xs text-[var(--nx-muted)]">
                    {lang === 'mn' ? 'Дээд тоглогч' : 'Max Players'}
                  </label>
                  <input
                    type="number"
                    min={2}
                    max={20}
                    value={maxPlayers}
                    onChange={(e) => setMaxPlayers(Number(e.target.value))}
                    className="w-full rounded-lg border border-[var(--nx-border)] bg-[var(--nx-surface-elevated)] px-3 py-2 text-sm font-mono tabular-nums text-[var(--nx-text)] focus:border-[var(--nx-accent)] focus:outline-none"
                  />
                </div>
                <div className="space-y-1.5">
                  <label className="text-xs text-[var(--nx-muted)]">
                    {lang === 'mn' ? 'Хугацаа (цаг)' : 'Duration (hrs)'}
                  </label>
                  <select
                    value={durationHours}
                    onChange={(e) => setDurationHours(Number(e.target.value))}
                    className="w-full rounded-lg border border-[var(--nx-border)] bg-[var(--nx-surface-elevated)] px-3 py-2 text-sm font-mono text-[var(--nx-text)] focus:border-[var(--nx-accent)] focus:outline-none"
                  >
                    {[1, 2, 3, 4, 6].map((h) => (
                      <option key={h} value={h}>
                        {h}h
                      </option>
                    ))}
                  </select>
                </div>
              </div>

              {lastCreatedPin && (
                <div className="flex items-center justify-between rounded-lg border border-[#59D98E]/40 bg-[#59D98E]/10 px-3 py-2 text-xs">
                  <div>
                    <span className="text-[var(--nx-muted)]">
                      {lang === 'mn' ? 'Өрөөний PIN код: ' : 'Generated Access PIN: '}
                    </span>
                    <span className="font-mono font-bold text-[#59D98E]">{lastCreatedPin}</span>
                  </div>
                  <button
                    type="button"
                    onClick={() => {
                      navigator.clipboard?.writeText(lastCreatedPin).catch(() => {});
                      setCopiedPin(true);
                      setTimeout(() => setCopiedPin(false), 1500);
                    }}
                    className="inline-flex items-center gap-1 text-[#59D98E]"
                  >
                    {copiedPin ? <Check className="h-3.5 w-3.5" /> : <Copy className="h-3.5 w-3.5" />}
                  </button>
                </div>
              )}

              <MagneticButton type="submit" disabled={submittingRes} className="w-full rounded-xl py-2.5 text-xs">
                {submittingRes ? '...' : lang === 'mn' ? 'Захиалга үүсгэх' : 'Queue Server Reservation'}
              </MagneticButton>
            </form>
          </InteractiveCard>

          <div className="lg:col-span-7 space-y-3">
            {reservations.length === 0 ? (
              <InteractiveCard tilt={false} className="p-8 text-center text-sm text-[var(--nx-muted)]">
                {lang === 'mn' ? 'Одоогоор захиалсан сервер алга.' : 'No reservations queued yet.'}
              </InteractiveCard>
            ) : (
              reservations.map((r, idx) => (
                <InteractiveCard
                  key={r.id}
                  delay={Math.min(idx * 0.04, 0.25)}
                  tilt={false}
                  className="p-4 flex flex-col sm:flex-row sm:items-center justify-between gap-3"
                >
                  <div className="space-y-1">
                    <div className="flex items-center gap-2">
                      <span className="font-display text-sm font-bold text-[var(--nx-text)]">{r.serverName}</span>
                      <span className="rounded bg-white/10 px-2 py-0.5 font-mono text-[10px] text-[var(--nx-accent)]">
                        {r.status}
                      </span>
                    </div>
                    <div className="text-xs text-[var(--nx-muted)]">
                      {r.mode} · <span className="font-mono">{r.map}</span> · {r.maxPlayers}{' '}
                      {lang === 'mn' ? 'тоглогч' : 'slots'} · {r.region}
                    </div>
                    <div className="text-[11px] text-[var(--nx-muted)] tabular-nums">
                      {formatUlaanbaatarDate(r.startsAt, lang)} — {formatUlaanbaatarDate(r.endsAt, lang)}
                    </div>
                  </div>
                  <div className="text-right space-y-1">
                    <div className="text-[11px] text-[var(--nx-muted)]">{r.providerName}</div>
                    <div className="font-mono text-xs text-[var(--nx-text)]">
                      {r.connectAddress || (lang === 'mn' ? 'IP хүлээгдэж байна' : 'Awaiting IP allocation')}
                    </div>
                  </div>
                </InteractiveCard>
              ))
            )}
          </div>
        </div>
      </div>
    );
  }

  return (
    <div className="space-y-6">
      <div>
        <h1 className="font-display text-2xl font-bold text-[var(--nx-text)]">
          {lang === 'mn' ? 'Профайл ба Бүртгэлийн тохиргоо' : 'Account & Profile Customization'}
        </h1>
        <p className="mt-1 text-xs sm:text-sm text-[var(--nx-muted)]">
          {lang === 'mn'
            ? 'Харагдах нэр, өнгөний акцент, хүрээ болон нууцлалын тохиргоо'
            : 'Manage your public display name, avatar frame, privacy, and linked platforms'}
        </p>
      </div>

      <div className="grid grid-cols-1 lg:grid-cols-12 gap-6">
        <InteractiveCard tilt={false} className="lg:col-span-5 p-6 space-y-5 h-fit">
          <div className="flex items-center gap-4">
            <motion.div
              layout
              transition={SPRING_SNAPPY}
              className="flex h-16 w-16 shrink-0 items-center justify-center rounded-xl text-2xl font-bold text-[var(--nx-text)]"
              style={{
                backgroundColor: `${accentColor}26`,
                border: `2px solid ${
                  avatarFrame === 'steppe-gold'
                    ? '#F2CB7B'
                    : avatarFrame === 'obsidian-silk'
                    ? '#E2E8F0'
                    : accentColor
                }`,
              }}
            >
              {displayName.slice(0, 1).toUpperCase() || user.displayName.slice(0, 1).toUpperCase()}
            </motion.div>
            <div className="min-w-0 flex-1 space-y-1">
              <div className="truncate font-display text-lg font-bold text-[var(--nx-text)]">
                {displayName || user.displayName}
              </div>
              <div className="flex flex-wrap items-center gap-2">
                <RankBadge rank={user.rank} lang={lang} size="sm" />
                <RoleBadges roles={user.customRoles} lang={lang} max={3} />
              </div>
              <div className="font-mono text-xs text-[#F2CB7B] tabular-nums">
                <AnimatedCounter value={user.elo} suffix=" ELO" /> · <AnimatedCounter value={user.nexPoints} suffix=" NEX" />
              </div>
            </div>
          </div>

          {user.rank && (
            <div className="border-t border-[var(--nx-border)] pt-4 space-y-3">
              <EloProgressBar elo={user.elo} rank={user.rank} nextRank={user.nextRank} lang={lang} />
              <div className="grid grid-cols-2 gap-2.5 text-xs">
                <div className="rounded-xl border border-[var(--nx-border)] bg-[var(--nx-surface-elevated)] p-2.5">
                  <div className="text-[11px] text-[var(--nx-muted)]">{lang === 'mn' ? 'Дээд цол' : 'Peak Rank'}</div>
                  <div className="mt-1">
                    <RankBadge rank={user.peakRank || user.rank} lang={lang} size="xs" />
                  </div>
                  <div className="mt-0.5 font-mono text-[11px] text-[#F2CB7B] tabular-nums">{user.peakElo} ELO</div>
                </div>
                <div className="rounded-xl border border-[var(--nx-border)] bg-[var(--nx-surface-elevated)] p-2.5">
                  <div className="text-[11px] text-[var(--nx-muted)]">{lang === 'mn' ? 'Улирлын амжилт' : 'Season Record'}</div>
                  <div className="mt-1 font-mono text-sm font-bold text-[var(--nx-text)] tabular-nums">
                    {user.seasonWins}W / {user.seasonLosses}L
                  </div>
                  <div className="text-[11px] text-[var(--nx-muted)] tabular-nums">
                    {user.placementMatchesPlayed < 5
                      ? `${user.placementMatchesPlayed}/5 Placements`
                      : `${Math.round((user.seasonWins / Math.max(1, user.seasonWins + user.seasonLosses)) * 100)}% WR · ${user.seasonalElo} S-ELO`}
                  </div>
                </div>
              </div>
            </div>
          )}

          <div className="space-y-2 border-t border-[var(--nx-border)] pt-4 text-xs">
            <div className="flex justify-between">
              <span className="text-[var(--nx-muted)]">SteamID64</span>
              <span className="font-mono text-[var(--nx-text)]">
                {user.steamId64 || (lang === 'mn' ? 'Холбоогүй' : 'Not linked')}
              </span>
            </div>
            <div className="flex justify-between">
              <span className="text-[var(--nx-muted)]">Discord</span>
              <span className="text-[var(--nx-text)]">
                {user.discordUsername || (lang === 'mn' ? 'Холбоогүй' : 'Not linked')}
              </span>
            </div>
            <div className="flex justify-between">
              <span className="text-[var(--nx-muted)]">VIP</span>
              <span className="text-[#F2CB7B]">{user.vipTier || '—'}</span>
            </div>
          </div>

          <div className="grid grid-cols-2 gap-2 pt-2">
            <MagneticButton
              variant="secondary"
              onClick={() => navigate('settings-themes')}
              className="rounded-lg py-2 text-xs"
            >
              <Palette className="h-3.5 w-3.5" />
              <span>{lang === 'mn' ? '20 Сэдэв' : 'Themes'}</span>
            </MagneticButton>
            <MagneticButton
              variant="secondary"
              onClick={() => navigate('settings-background')}
              className="rounded-lg py-2 text-xs"
            >
              <Sliders className="h-3.5 w-3.5" />
              <span>WebGL FX</span>
            </MagneticButton>
          </div>
        </InteractiveCard>

        <InteractiveCard tilt={false} className="lg:col-span-7 p-6">
          <form onSubmit={handleSaveProfile} className="space-y-5">
            <div className="space-y-1.5">
              <label className="text-xs font-medium text-[var(--nx-muted)]">
                {lang === 'mn' ? 'Харагдах нэр' : 'Display Name'}
              </label>
              <input
                required
                minLength={2}
                maxLength={32}
                value={displayName}
                onChange={(e) => setDisplayName(e.target.value)}
                className="w-full rounded-lg border border-[var(--nx-border)] bg-[var(--nx-surface-elevated)] px-3 py-2 text-sm text-[var(--nx-text)] focus:border-[var(--nx-accent)] focus:outline-none"
              />
            </div>

            <div className="space-y-2">
              <label className="text-xs font-medium text-[var(--nx-muted)]">
                {lang === 'mn' ? 'Профайлын акцент өнгө' : 'Profile Accent Color'}
              </label>
              <div className="flex flex-wrap items-center gap-2">
                {ACCENT_PRESETS.map((c) => (
                  <motion.button
                    key={c}
                    type="button"
                    whileHover={{ scale: 1.12 }}
                    whileTap={{ scale: 0.94 }}
                    onClick={() => setAccentColor(c)}
                    className={`h-8 w-8 rounded-lg border-2 transition-colors ${
                      accentColor.toUpperCase() === c ? 'border-white' : 'border-transparent'
                    }`}
                    style={{ backgroundColor: c }}
                  />
                ))}
                <input
                  type="text"
                  value={accentColor}
                  onChange={(e) => setAccentColor(e.target.value)}
                  pattern="^#[0-9A-Fa-f]{6}$"
                  className="w-28 rounded-lg border border-[var(--nx-border)] bg-[var(--nx-surface-elevated)] px-2.5 py-1.5 font-mono text-xs text-[var(--nx-text)]"
                />
              </div>
            </div>

            <div className="space-y-2">
              <label className="text-xs font-medium text-[var(--nx-muted)]">
                {lang === 'mn' ? 'Аватар хүрээ' : 'Avatar Frame'}
              </label>
              <div className="grid grid-cols-2 sm:grid-cols-4 gap-2">
                {AVATAR_FRAMES.map((fr) => {
                  const selected = avatarFrame === fr.id;
                  return (
                    <button
                      key={fr.id}
                      type="button"
                      onClick={() => setAvatarFrame(fr.id)}
                      className={`relative rounded-lg border px-3 py-2 text-xs font-medium transition-colors ${
                        selected
                          ? 'border-[var(--nx-accent)] text-[var(--nx-text)]'
                          : 'border-[var(--nx-border)] bg-[var(--nx-surface-elevated)] text-[var(--nx-muted)] hover:text-[var(--nx-text)]'
                      }`}
                    >
                      {selected && (
                        <motion.span
                          layoutId="avatar-frame-pill"
                          transition={SPRING_SNAPPY}
                          className="absolute inset-0 rounded-lg bg-[var(--nx-accent)]/15"
                          aria-hidden="true"
                        />
                      )}
                      <span className="relative z-10">{lang === 'mn' ? fr.labelMn : fr.labelEn}</span>
                    </button>
                  );
                })}
              </div>
            </div>

            <div className="flex items-center justify-between border-t border-[var(--nx-border)] pt-4">
              <div className="flex items-center gap-2">
                <Shield className="h-4 w-4 text-[var(--nx-accent)]" />
                <div>
                  <div className="text-sm font-medium text-[var(--nx-text)]">
                    {lang === 'mn' ? 'Нийтийн профайл харагдац' : 'Public Profile Visibility'}
                  </div>
                  <div className="text-xs text-[var(--nx-muted)]">
                    {lang === 'mn' ? 'Чансаа ба тоглогч хайлтад харагдах эсэх' : 'Appear in community finder and stats'}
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
                <motion.span
                  layout
                  transition={SPRING_SNAPPY}
                  className={`h-4 w-4 rounded-full bg-white shadow ${privacyPublic ? 'ml-auto' : ''}`}
                />
              </button>
            </div>

            <div className="flex flex-wrap items-center justify-between gap-2 pt-2 border-t border-[var(--nx-border)]">
              <div className="flex items-center gap-2">
                <MagneticButton
                  variant="secondary"
                  onClick={() => setLang(lang === 'mn' ? 'en' : 'mn')}
                  className="rounded-lg px-3 py-2 text-xs"
                >
                  <Sparkles className="h-3.5 w-3.5 text-[var(--nx-accent)]" />
                  <span>{lang === 'mn' ? 'Language: MN' : 'Language: EN'}</span>
                </MagneticButton>
                <MagneticButton variant="danger" onClick={logout} className="rounded-lg px-3 py-2 text-xs">
                  <LogOut className="h-3.5 w-3.5" />
                  <span>{lang === 'mn' ? 'Гарах' : 'Sign Out'}</span>
                </MagneticButton>
              </div>

              <MagneticButton type="submit" disabled={savingProfile} className="rounded-xl px-5 py-2.5 text-xs">
                {savingProfile ? '...' : lang === 'mn' ? 'Хадгалах' : 'Save Changes'}
              </MagneticButton>
            </div>
          </form>
        </InteractiveCard>
      </div>

      {/* ELO Rating History Card */}
      <InteractiveCard tilt={false} className="p-5 space-y-3">
        <div className="flex items-center justify-between">
          <h2 className="font-display text-base font-bold text-[var(--nx-text)]">
            {lang === 'mn' ? 'ELO Чансааны Түүх' : 'Competitive Rating History'}
          </h2>
          <span className="text-xs text-[var(--nx-muted)] tabular-nums">
            {eloHistory.length} {lang === 'mn' ? 'бүртгэл' : 'events'}
          </span>
        </div>
        {eloHistory.length === 0 ? (
          <p className="text-xs text-[var(--nx-muted)]">
            {lang === 'mn'
              ? 'Өрсөлдөөнт 5v5 тоглолтууд дууссаны дараа таны ELO өөрчлөлтийн түүх энд харагдана.'
              : 'Your verified match ELO changes and rank promotions will appear here once matches finish.'}
          </p>
        ) : (
          <div className="grid grid-cols-1 md:grid-cols-2 gap-2.5">
            {eloHistory.slice(0, 10).map((entry) => (
              <div
                key={entry.id}
                className="flex items-center justify-between rounded-xl border border-[var(--nx-border)] bg-[var(--nx-surface-elevated)] px-3.5 py-2.5 text-xs"
              >
                <div className="min-w-0">
                  <div className="truncate font-semibold text-[var(--nx-text)]">{entry.reason}</div>
                  <div className="text-[11px] text-[var(--nx-muted)] tabular-nums">
                    {entry.eloBefore} → {entry.eloAfter} · {formatUlaanbaatarDate(entry.createdAt, lang)}
                  </div>
                </div>
                <span
                  className={`font-mono font-bold tabular-nums ${
                    entry.delta >= 0 ? 'text-[#59D98E]' : 'text-[#F05252]'
                  }`}
                >
                  {entry.delta >= 0 ? `+${entry.delta}` : entry.delta}
                </span>
              </div>
            ))}
          </div>
        )}
      </InteractiveCard>
    </div>
  );
}
