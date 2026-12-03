import { useEffect, useState } from 'react';
import type { FormEvent } from 'react';
import {
  Activity,
  AlertTriangle,
  ArrowDown,
  ArrowUp,
  Bell,
  CheckCircle2,
  Crown,
  Database,
  Eye,
  FilePlus,
  Hash,
  KeyRound,
  Layers,
  Music2,
  Plus,
  Radio,
  RefreshCw,
  RotateCcw,
  ScrollText,
  Search,
  Server,
  ShieldAlert,
  Sparkles,
  Star,
  Swords,
  Trash2,
  Trophy,
  Upload,
  Users,
} from 'lucide-react';
import { useNexora } from '../context/NexoraContext';
import { useMusic } from '../context/MusicContext';
import { formatUlaanbaatarDate } from '../i18n/translations';
import {
  AnimatedTabs,
  InteractiveCard,
  MagneticButton,
  SkeletonBlock,
} from '../components/ui/MotionPrimitives';
import { RankMedalSvg, RoleBadges, RoleIcon } from '../components/ranks/RankBadge';
import type {
  CosmeticAdminReport,
  CosmeticItem,
  CustomRoleDefinition,
  MusicTrack,
  RankDefinition,
  RolePermission,
  StaffRole,
  UserCustomRole,
} from '../types/nexora';

const ALL_ROLE_PERMISSIONS: RolePermission[] = [
  'can_admin_panel',
  'can_manage_ranks',
  'can_manage_roles',
  'can_manage_music',
  'can_manage_cosmetics',
  'can_adjust_elo',
  'can_moderate',
  'can_manage_servers',
  'can_publish_articles',
];

const ROLE_ICON_KEYS = [
  'crown',
  'code',
  'sliders',
  'shield',
  'gavel',
  'lifebuoy',
  'handshake',
  'video',
  'badge_check',
  'gem',
  'flame',
  'sparkles',
  'user',
];

const RANK_ICON_KEYS = [
  'bronze_1',
  'bronze_2',
  'bronze_3',
  'silver_1',
  'silver_2',
  'silver_3',
  'gold_1',
  'gold_2',
  'gold_3',
  'plat_1',
  'plat_2',
  'plat_3',
  'diamond_1',
  'diamond_2',
  'diamond_3',
  'master',
  'grandmaster',
  'elite',
  'immortal',
  'nexora_legend',
];

const STAFF_ROLES: StaffRole[] = [
  'Player',
  'Helper',
  'Moderator',
  'Senior Moderator',
  'Administrator',
  'Manager',
  'Owner',
];

const ROLE_RANK: Record<StaffRole, number> = {
  Player: 0,
  Helper: 1,
  Moderator: 2,
  'Senior Moderator': 3,
  Administrator: 4,
  Manager: 5,
  Owner: 6,
};

interface AdminOverviewResponse {
  users: Array<{
    id: string;
    steam_id64: string | null;
    display_name: string;
    role: StaffRole;
    elo: number;
    peak_elo?: number;
    seasonal_elo?: number;
    placement_matches_played?: number;
    nex_points: number;
    vip_tier: string | null;
    created_at: string;
    rankInfo?: RankDefinition;
    customRoles?: UserCustomRole[];
  }>;
  ranks: RankDefinition[];
  customRoles: CustomRoleDefinition[];
  eloHistory: Array<{
    id: string;
    userId: string;
    displayName: string;
    matchId: string | null;
    eloBefore: number;
    eloAfter: number;
    delta: number;
    rankBeforeName: string | null;
    rankAfterName: string | null;
    reason: string;
    createdAt: string;
  }>;
  musicTracks: MusicTrack[];
  auditLogs: Array<{
    id: string;
    actor_name: string;
    action: string;
    target: string;
    details: string;
    created_at: string;
  }>;
  reports: Array<{
    id: string;
    target_name: string;
    reason: string;
    details: string;
    status: string;
    created_at: string;
  }>;
  appeals: Array<{
    id: string;
    user_id: string;
    statement: string;
    status: string;
    created_at: string;
  }>;
  integrationEvents: Array<{
    event_id: string;
    source_server: string;
    event_type: string;
    received_at: string;
  }>;
  integrations: {
    steamApiConfigured: boolean;
    discordOAuthConfigured: boolean;
    gameServerSigningConfigured: boolean;
    hostingProviderConfigured: boolean;
  };
}

export function AdminDashboardPage() {
  const {
    apiFetch,
    user,
    setAuthModalOpen,
    servers,
    refreshData,
    lang,
    showToast,
    uploadAsset,
    triggerRankUpPreview,
  } = useNexora();
  const { restoreDefaultSoundtrack } = useMusic();

  const [tab, setTab] = useState<
    'overview' | 'v6' | 'users' | 'ranks' | 'roles' | 'cosmetics' | 'music' | 'servers' | 'moderation' | 'news' | 'audit'
  >('overview');
  const [data, setData] = useState<AdminOverviewResponse | null>(null);
  const [loading, setLoading] = useState(false);

  // V6 Ecosystem governance state
  const [v6Data, setV6Data] = useState<{
    realtimeHealth: { activeWebSockets: number; authenticatedUsersConnected: number; activeScopeRooms: number; latestEventSeq: number; uptimeSec: number };
    channels: Array<{ id: string; slug: string; name: string; category: string; slow_mode_sec: number; is_private: number; is_archived: number }>;
    messageReports: Array<{ id: string; message_id: string; reason: string; status: string; reporter_name: string; target_name: string | null; created_at: string }>;
    chatMutes: Array<{ user_id: string; display_name: string; reason: string; expires_at: string | null }>;
    queues: Array<{ id: string; mode: string; name: string; team_size: number; is_enabled: number; min_elo: number; queued_count: number }>;
    activeLobbies: Array<{ id: string; mode: string; status: string; selected_map: string | null; player_count: number; created_at: string }>;
    parties: Array<{ id: string; leader_name: string; status: string; member_count: number }>;
    discordRules: Array<{ id: string; rule_type: string; nexora_key: string; discord_role_name: string; discord_channel_label: string }>;
  } | null>(null);
  const [chSlug, setChSlug] = useState('');
  const [chName, setChName] = useState('');
  const [chNameMn, setChNameMn] = useState('');
  const [chSlowMode, setChSlowMode] = useState(0);
  const [muteUserId, setMuteUserId] = useState('');
  const [muteReason, setMuteReason] = useState('');
  const [muteMinutes, setMuteMinutes] = useState(60);
  const [tTitle, setTTitle] = useState('');
  const [tTitleMn, setTTitleMn] = useState('');
  const [tTeamSize, setTTeamSize] = useState(5);
  const [tMaxTeams, setTMaxTeams] = useState(8);
  const [tPrizePool, setTPrizePool] = useState(5000);
  const [bcTitle, setBcTitle] = useState('');
  const [bcBody, setBcBody] = useState('');
  const [dsRuleType, setDsRuleType] = useState<'rank_role' | 'vip_role' | 'clan_sync' | 'match_feed'>('rank_role');
  const [dsKey, setDsKey] = useState('');
  const [dsRoleName, setDsRoleName] = useState('');

  // Cosmetics catalog governance state
  const [cosmeticsReport, setCosmeticsReport] = useState<
    (CosmeticAdminReport & { manageItems?: CosmeticItem[] }) | null
  >(null);
  const [cosmeticsLoading, setCosmeticsLoading] = useState(false);
  const [cosmeticsQuery, setCosmeticsQuery] = useState('');
  const [cosmeticsSyncBusy, setCosmeticsSyncBusy] = useState(false);
  const [cosmeticsValidateBusy, setCosmeticsValidateBusy] = useState(false);

  // Rank management state
  const [editingRankId, setEditingRankId] = useState<string | null>(null);
  const [rkName, setRkName] = useState('');
  const [rkNameMn, setRkNameMn] = useState('');
  const [rkMinElo, setRkMinElo] = useState(1200);
  const [rkColor, setRkColor] = useState('#659BFF');
  const [rkSecondary, setRkSecondary] = useState('#1E293B');
  const [rkGlow, setRkGlow] = useState('#93C5FD');
  const [rkIconKey, setRkIconKey] = useState('diamond_1');
  const [rkCustomIcon, setRkCustomIcon] = useState<string | null>(null);
  const [rkAnimTier, setRkAnimTier] = useState(3);

  // ELO Adjustment & Seasonal Reset state
  const [eloUserId, setEloUserId] = useState('');
  const [eloNewValue, setEloNewValue] = useState(1500);
  const [eloReason, setEloReason] = useState('');
  const [resetReason, setResetReason] = useState('Season calibration soft reset');

  // Custom Roles state
  const [rlName, setRlName] = useState('');
  const [rlNameMn, setRlNameMn] = useState('');
  const [rlColor, setRlColor] = useState('#659BFF');
  const [rlGradientTo, setRlGradientTo] = useState('#8B5CF6');
  const [rlUseGradient, setRlUseGradient] = useState(true);
  const [rlAnimated, setRlAnimated] = useState(true);
  const [rlIconKey, setRlIconKey] = useState('sparkles');
  const [rlCustomIcon, setRlCustomIcon] = useState<string | null>(null);
  const [rlPriority, setRlPriority] = useState(45);
  const [rlIsStaff, setRlIsStaff] = useState(false);
  const [rlPerms, setRlPerms] = useState<RolePermission[]>([]);
  const [assignUserId, setAssignUserId] = useState('');
  const [assignRoleId, setAssignRoleId] = useState('');
  const [assignExpires, setAssignExpires] = useState('');

  // Admin Music state
  const [musTitle, setMusTitle] = useState('');
  const [musArtist, setMusArtist] = useState('NEXORA Sound Lab');
  const [musDuration, setMusDuration] = useState(64);
  const [musAudioUrl, setMusAudioUrl] = useState('');
  const [musArtworkUrl, setMusArtworkUrl] = useState<string | null>(null);
  const [uploadingAsset, setUploadingAsset] = useState(false);

  const [srvName, setSrvName] = useState('');
  const [srvMode, setSrvMode] = useState('Competitive 5v5');
  const [srvMap, setSrvMap] = useState('de_mirage');
  const [srvHost, setSrvHost] = useState('');
  const [srvPort, setSrvPort] = useState(27015);
  const [srvMaxPlayers, setSrvMaxPlayers] = useState(10);

  const [modTarget, setModTarget] = useState('');
  const [modSteamId, setModSteamId] = useState('');
  const [modType, setModType] = useState<'ban' | 'mute'>('ban');
  const [modReason, setModReason] = useState('');
  const [modDuration, setModDuration] = useState('7 Days');

  const [artTitle, setArtTitle] = useState('');
  const [artTitleMn, setArtTitleMn] = useState('');
  const [artCategory, setArtCategory] = useState<'News' | 'Patch Notes' | 'Tournament' | 'Announcement'>('News');
  const [artSummary, setArtSummary] = useState('');
  const [artSummaryMn, setArtSummaryMn] = useState('');
  const [artContent, setArtContent] = useState('');

  const userRank = user ? ROLE_RANK[user.role] ?? 0 : 0;
  const hasPerm = (perm: RolePermission) =>
    Boolean(user && (user.role === 'Owner' || user.permissions?.includes(perm)));

  const loadOverview = async () => {
    if (!user || userRank < 1) return;
    setLoading(true);
    try {
      const res = await apiFetch<AdminOverviewResponse>('/api/admin/overview');
      setData(res);
      if (!eloUserId && res.users.length > 0) {
        setEloUserId(res.users[0].id);
        setEloNewValue(res.users[0].elo);
      }
      if (!assignUserId && res.users.length > 0) {
        setAssignUserId(res.users[0].id);
      }
      if (!assignRoleId && res.customRoles.length > 0) {
        setAssignRoleId(res.customRoles[0].id);
      }
    } catch (err) {
      showToast((err as Error).message);
    } finally {
      setLoading(false);
    }
  };

  useEffect(() => {
    loadOverview();
  }, [user]);

  const loadCosmeticsReport = async (queryText = cosmeticsQuery) => {
    if (!hasPerm('can_manage_cosmetics')) return;
    setCosmeticsLoading(true);
    try {
      const res = await apiFetch<CosmeticAdminReport & { manageItems: CosmeticItem[] }>(
        `/api/admin/cosmetics/report?q=${encodeURIComponent(queryText.trim())}`
      );
      setCosmeticsReport(res);
    } catch (err) {
      showToast((err as Error).message);
    } finally {
      setCosmeticsLoading(false);
    }
  };

  const loadV6Overview = async () => {
    if (!user || userRank < 1) return;
    try {
      const res = await apiFetch<NonNullable<typeof v6Data>>('/api/admin/v6/overview');
      setV6Data(res);
    } catch (err) {
      showToast((err as Error).message);
    }
  };

  useEffect(() => {
    if (tab === 'cosmetics' && hasPerm('can_manage_cosmetics')) {
      loadCosmeticsReport(cosmeticsQuery);
    }
    if (tab === 'v6') {
      loadV6Overview();
    }
  }, [tab, user]);

  const handleSyncCosmetics = async (mode: 'full' | 'incremental') => {
    setCosmeticsSyncBusy(true);
    try {
      const res = await apiFetch<{
        status: string;
        importedCount: number;
        updatedCount: number;
        verifiedImages: number;
      }>('/api/admin/cosmetics/sync', {
        method: 'POST',
        body: JSON.stringify({ mode }),
      });
      await Promise.all([loadCosmeticsReport(cosmeticsQuery), refreshData()]);
      showToast(
        lang === 'mn'
          ? `ByMykel синхрон дууслаа (+${res.importedCount} шинэ, ${res.verifiedImages} баталгаажсан)`
          : `ByMykel sync complete (+${res.importedCount} new, ${res.updatedCount} updated, ${res.verifiedImages} verified)`
      );
    } catch (err) {
      showToast((err as Error).message);
    } finally {
      setCosmeticsSyncBusy(false);
    }
  };

  const handleValidateCosmeticImages = async () => {
    setCosmeticsValidateBusy(true);
    try {
      const res = await apiFetch<{ checked: number; verified: number; failed: number }>(
        '/api/admin/cosmetics/validate-images',
        {
          method: 'POST',
          body: JSON.stringify({ onlyPending: false, limit: 500 }),
        }
      );
      await Promise.all([loadCosmeticsReport(cosmeticsQuery), refreshData()]);
      showToast(
        lang === 'mn'
          ? `Зураг шалгагдлаа: ${res.verified} хэвийн, ${res.failed} алдаатай`
          : `Image check complete: ${res.verified} verified, ${res.failed} failed`
      );
    } catch (err) {
      showToast((err as Error).message);
    } finally {
      setCosmeticsValidateBusy(false);
    }
  };

  const handleToggleCosmetic = async (id: string, patch: { isEnabled?: boolean; featured?: boolean }) => {
    try {
      await apiFetch(`/api/admin/cosmetics/${encodeURIComponent(id)}/toggle`, {
        method: 'PATCH',
        body: JSON.stringify(patch),
      });
      await Promise.all([loadCosmeticsReport(cosmeticsQuery), refreshData()]);
      showToast(lang === 'mn' ? 'Эд зүйлийн төлөв шинэчлэгдлээ' : 'Cosmetic status updated');
    } catch (err) {
      showToast((err as Error).message);
    }
  };

  const handleRoleUpdate = async (targetUserId: string, role: StaffRole) => {
    try {
      await apiFetch(`/api/admin/users/${targetUserId}/role`, {
        method: 'POST',
        body: JSON.stringify({ role }),
      });
      await loadOverview();
      showToast(lang === 'mn' ? 'Эрх шинэчлэгдлээ' : 'User role updated');
    } catch (err) {
      showToast((err as Error).message);
    }
  };

  const resetRankForm = () => {
    setEditingRankId(null);
    setRkName('');
    setRkNameMn('');
    setRkMinElo(1200);
    setRkColor('#659BFF');
    setRkSecondary('#1E293B');
    setRkGlow('#93C5FD');
    setRkIconKey('diamond_1');
    setRkCustomIcon(null);
    setRkAnimTier(3);
  };

  const startEditRank = (r: RankDefinition) => {
    setEditingRankId(r.id);
    setRkName(r.name);
    setRkNameMn(r.nameMn);
    setRkMinElo(r.minElo);
    setRkColor(r.color);
    setRkSecondary(r.secondaryColor);
    setRkGlow(r.glowColor);
    setRkIconKey(r.iconKey);
    setRkCustomIcon(r.customIconUrl);
    setRkAnimTier(r.animationTier);
  };

  const handleSaveRank = async (e: FormEvent) => {
    e.preventDefault();
    try {
      const payload = {
        name: rkName,
        nameMn: rkNameMn,
        minElo: Number(rkMinElo),
        color: rkColor,
        secondaryColor: rkSecondary,
        glowColor: rkGlow,
        iconKey: rkIconKey,
        customIconUrl: rkCustomIcon,
        animationTier: Number(rkAnimTier),
      };
      if (editingRankId) {
        await apiFetch(`/api/admin/ranks/${editingRankId}`, {
          method: 'PATCH',
          body: JSON.stringify(payload),
        });
        showToast(lang === 'mn' ? 'Цол шинэчлэгдлээ' : 'Rank tier updated');
      } else {
        await apiFetch('/api/admin/ranks', {
          method: 'POST',
          body: JSON.stringify(payload),
        });
        showToast(lang === 'mn' ? 'Шинэ цол нэмэгдлээ' : 'Rank tier created');
      }
      resetRankForm();
      await Promise.all([refreshData(), loadOverview()]);
    } catch (err) {
      showToast((err as Error).message);
    }
  };

  const handleDeleteRank = async (rankId: string) => {
    try {
      await apiFetch(`/api/admin/ranks/${rankId}`, { method: 'DELETE' });
      if (editingRankId === rankId) resetRankForm();
      await Promise.all([refreshData(), loadOverview()]);
      showToast(lang === 'mn' ? 'Цол устгагдлаа' : 'Rank tier deleted');
    } catch (err) {
      showToast((err as Error).message);
    }
  };

  const handleMoveRank = async (index: number, dir: -1 | 1) => {
    if (!data?.ranks) return;
    const targetIdx = index + dir;
    if (targetIdx < 0 || targetIdx >= data.ranks.length) return;
    const ordered = [...data.ranks];
    const [item] = ordered.splice(index, 1);
    ordered.splice(targetIdx, 0, item);
    try {
      await apiFetch('/api/admin/ranks/reorder', {
        method: 'POST',
        body: JSON.stringify({ orderedIds: ordered.map((r) => r.id) }),
      });
      await Promise.all([refreshData(), loadOverview()]);
    } catch (err) {
      showToast((err as Error).message);
    }
  };

  const handleAdjustElo = async (e: FormEvent) => {
    e.preventDefault();
    try {
      const res = await apiFetch<{ ok: boolean; eloAfter?: number }>('/api/admin/elo/adjust', {
        method: 'POST',
        body: JSON.stringify({ userId: eloUserId, newElo: Number(eloNewValue), reason: eloReason }),
      });
      setEloReason('');
      await Promise.all([refreshData(), loadOverview()]);
      showToast(
        lang === 'mn'
          ? `ELO амжилттай шинэчлэгдлээ (${res.eloAfter})`
          : `ELO updated to ${res.eloAfter}`
      );
    } catch (err) {
      showToast((err as Error).message);
    }
  };

  const handleSeasonalReset = async (e: FormEvent) => {
    e.preventDefault();
    try {
      const res = await apiFetch<{ ok: boolean; resetCount: number }>('/api/admin/elo/seasonal-reset', {
        method: 'POST',
        body: JSON.stringify({ reason: resetReason }),
      });
      await Promise.all([refreshData(), loadOverview()]);
      showToast(
        lang === 'mn'
          ? `Улирлын зөөлөн шинэчлэл хийгдлээ (${res.resetCount} тоглогч)`
          : `Seasonal soft reset completed (${res.resetCount} players)`
      );
    } catch (err) {
      showToast((err as Error).message);
    }
  };

  const handleCreateCustomRole = async (e: FormEvent) => {
    e.preventDefault();
    try {
      await apiFetch('/api/admin/roles', {
        method: 'POST',
        body: JSON.stringify({
          name: rlName,
          nameMn: rlNameMn,
          color: rlColor,
          gradientTo: rlUseGradient ? rlGradientTo : null,
          animatedGradient: rlAnimated,
          iconKey: rlIconKey,
          customIconUrl: rlCustomIcon,
          priority: Number(rlPriority),
          permissions: rlIsStaff ? rlPerms : [],
          isStaff: rlIsStaff,
        }),
      });
      setRlName('');
      setRlNameMn('');
      setRlCustomIcon(null);
      setRlPerms([]);
      await Promise.all([refreshData(), loadOverview()]);
      showToast(lang === 'mn' ? 'Шинэ роль үүслээ' : 'Custom role created');
    } catch (err) {
      showToast((err as Error).message);
    }
  };

  const handleDeleteCustomRole = async (roleId: string) => {
    try {
      await apiFetch(`/api/admin/roles/${roleId}`, { method: 'DELETE' });
      await Promise.all([refreshData(), loadOverview()]);
      showToast(lang === 'mn' ? 'Роль устгагдлаа' : 'Custom role deleted');
    } catch (err) {
      showToast((err as Error).message);
    }
  };

  const handleAssignUserRole = async (action: 'assign' | 'revoke') => {
    if (!assignUserId || !assignRoleId) return;
    try {
      await apiFetch(`/api/admin/users/${assignUserId}/custom-roles`, {
        method: 'POST',
        body: JSON.stringify({
          roleId: assignRoleId,
          action,
          expiresAt: action === 'assign' && assignExpires ? new Date(assignExpires).toISOString() : null,
        }),
      });
      await Promise.all([refreshData(), loadOverview()]);
      showToast(
        action === 'assign'
          ? lang === 'mn'
            ? 'Роль оноогдлоо'
            : 'Role assigned to player'
          : lang === 'mn'
          ? 'Роль цуцлагдлаа'
          : 'Role revoked from player'
      );
    } catch (err) {
      showToast((err as Error).message);
    }
  };

  const handleUploadAssetFile = async (file: File, kind: 'image' | 'audio', onDone: (url: string) => void) => {
    setUploadingAsset(true);
    try {
      const url = await uploadAsset(file, kind);
      onDone(url);
      showToast(lang === 'mn' ? 'Файл амжилттай хуулагдлаа' : 'Asset uploaded');
    } catch (err) {
      showToast((err as Error).message);
    } finally {
      setUploadingAsset(false);
    }
  };

  const handleAddMusicTrack = async (e: FormEvent) => {
    e.preventDefault();
    if (!musAudioUrl) {
      showToast(lang === 'mn' ? 'Эхлээд аудио файл хуулна уу' : 'Upload an audio file first');
      return;
    }
    try {
      await apiFetch('/api/admin/music', {
        method: 'POST',
        body: JSON.stringify({
          title: musTitle,
          artist: musArtist,
          durationSec: Number(musDuration) || 64,
          audioUrl: musAudioUrl,
          artworkUrl: musArtworkUrl,
        }),
      });
      setMusTitle('');
      setMusAudioUrl('');
      setMusArtworkUrl(null);
      await loadOverview();
      await restoreDefaultSoundtrack();
      showToast(lang === 'mn' ? 'Анхдагч дуу нэмэгдлээ' : 'Default track published');
    } catch (err) {
      showToast((err as Error).message);
    }
  };

  const handleMoveMusicTrack = async (index: number, dir: -1 | 1) => {
    if (!data?.musicTracks) return;
    const targetIdx = index + dir;
    if (targetIdx < 0 || targetIdx >= data.musicTracks.length) return;
    const ordered = [...data.musicTracks];
    const [item] = ordered.splice(index, 1);
    ordered.splice(targetIdx, 0, item);
    try {
      await apiFetch('/api/admin/music/reorder', {
        method: 'PATCH',
        body: JSON.stringify({ orderedIds: ordered.map((t) => t.id) }),
      });
      await loadOverview();
    } catch (err) {
      showToast((err as Error).message);
    }
  };

  const handleDeleteMusicTrack = async (id: string) => {
    try {
      await apiFetch(`/api/admin/music/${id}`, { method: 'DELETE' });
      await loadOverview();
      showToast(lang === 'mn' ? 'Дуу устгагдлаа' : 'Track removed');
    } catch (err) {
      showToast((err as Error).message);
    }
  };

  const handleRestoreMusicDefaults = async () => {
    try {
      await apiFetch('/api/admin/music/restore-defaults', { method: 'POST' });
      await loadOverview();
      await restoreDefaultSoundtrack();
    } catch (err) {
      showToast((err as Error).message);
    }
  };

  const handleAddServer = async (e: FormEvent) => {
    e.preventDefault();
    try {
      await apiFetch('/api/admin/servers', {
        method: 'POST',
        body: JSON.stringify({
          name: srvName,
          mode: srvMode,
          map: srvMap,
          host: srvHost,
          port: srvPort,
          region: 'MN-UB',
          maxPlayers: srvMaxPlayers,
        }),
      });
      setSrvName('');
      setSrvHost('');
      await Promise.all([refreshData(), loadOverview()]);
      showToast(lang === 'mn' ? 'Шинэ сервер бүртгэгдлээ' : 'Server registered');
    } catch (err) {
      showToast((err as Error).message);
    }
  };

  const handleIssueModeration = async (e: FormEvent) => {
    e.preventDefault();
    try {
      await apiFetch('/api/admin/moderation', {
        method: 'POST',
        body: JSON.stringify({
          targetName: modTarget,
          steamId64: modSteamId.trim() || undefined,
          type: modType,
          reason: modReason,
          durationLabel: modDuration,
        }),
      });
      setModTarget('');
      setModSteamId('');
      setModReason('');
      await loadOverview();
      showToast(lang === 'mn' ? 'Шийтгэл бүртгэгдлээ' : 'Moderation action recorded');
    } catch (err) {
      showToast((err as Error).message);
    }
  };

  const handleCreateArticle = async (e: FormEvent) => {
    e.preventDefault();
    try {
      await apiFetch('/api/admin/articles', {
        method: 'POST',
        body: JSON.stringify({
          title: artTitle,
          titleMn: artTitleMn,
          category: artCategory,
          summary: artSummary,
          summaryMn: artSummaryMn,
          content: artContent,
        }),
      });
      setArtTitle('');
      setArtTitleMn('');
      setArtSummary('');
      setArtSummaryMn('');
      setArtContent('');
      await loadOverview();
      showToast(lang === 'mn' ? 'Мэдээ нийтлэгдлээ' : 'Article published');
    } catch (err) {
      showToast((err as Error).message);
    }
  };

  const handleProbeServers = async () => {
    try {
      await apiFetch('/api/servers/refresh', { method: 'POST' });
      await refreshData();
      showToast(lang === 'mn' ? 'A2S шалгалт дууслаа' : 'A2S server probe completed');
    } catch (err) {
      showToast((err as Error).message);
    }
  };

  if (!user || userRank < 1) {
    return (
      <InteractiveCard tilt={false} className="mx-auto max-w-xl p-8 text-center space-y-4">
        <div className="mx-auto flex h-12 w-12 items-center justify-center rounded-xl bg-[var(--nx-accent)]/15 text-[var(--nx-accent)]">
          <Crown className="h-6 w-6" />
        </div>
        <h1 className="font-display text-xl font-bold text-[var(--nx-text)]">
          {lang === 'mn' ? 'Админ удирдлагын самбар (RBAC)' : 'Protected Staff Admin Console'}
        </h1>
        <p className="text-sm text-[var(--nx-muted)]">
          {!user
            ? lang === 'mn'
              ? 'Админ эрхтэй бүртгэлээр нэвтэрч эсвэл анхдагч эзэмшигчийн нууц үгийг тохируулна уу.'
              : 'Sign in with a staff account (Helper or higher), or claim first-run Owner access.'
            : lang === 'mn'
            ? `Таны одоогийн эрх (${user.role}) энэ хэсэгт хандахад хүрэлцэхгүй байна.`
            : `Your current role (${user.role}) requires Helper clearance or higher.`}
        </p>
        {!user && (
          <MagneticButton onClick={() => setAuthModalOpen(true)} className="rounded-xl px-5 py-2.5 text-xs">
            <KeyRound className="h-4 w-4" />
            <span>{lang === 'mn' ? 'Удирдлага / Нэвтрэх' : 'Staff Sign In / Setup'}</span>
          </MagneticButton>
        )}
      </InteractiveCard>
    );
  }

  return (
    <div className="space-y-6">
      <div className="flex flex-col lg:flex-row lg:items-center justify-between gap-4">
        <div>
          <div className="flex items-center gap-2">
            <Crown className="h-5 w-5 text-[#F2CB7B]" />
            <h1 className="font-display text-2xl font-bold text-[var(--nx-text)]">
              {lang === 'mn' ? 'NEXORA Админ Удирдлага' : 'NEXORA Admin Control Panel'}
            </h1>
          </div>
          <p className="mt-1 text-xs sm:text-sm text-[var(--nx-muted)]">
            {lang === 'mn'
              ? `Идэвхтэй эрх: ${user.displayName} (${user.role})`
              : `Authenticated as ${user.displayName} (${user.role})`}
          </p>
        </div>

        <AnimatedTabs
          items={[
            { id: 'overview' as const, label: lang === 'mn' ? 'Интеграци' : 'Integrations', icon: Activity },
            { id: 'v6' as const, label: lang === 'mn' ? 'Экосистем V6' : 'Ecosystem V6', icon: Radio },
            { id: 'users' as const, label: lang === 'mn' ? 'Хэрэглэгч' : 'Users', icon: Users },
            { id: 'ranks' as const, label: lang === 'mn' ? 'Цол ба ELO' : 'Ranks & ELO', icon: Trophy },
            { id: 'roles' as const, label: lang === 'mn' ? 'Тусгай роль' : 'Custom Roles', icon: Sparkles },
            { id: 'cosmetics' as const, label: lang === 'mn' ? 'Скин сан' : 'Cosmetics', icon: Layers },
            { id: 'music' as const, label: lang === 'mn' ? 'Хөгжим' : 'Music Library', icon: Music2 },
            { id: 'servers' as const, label: lang === 'mn' ? 'Серверүүд' : 'Servers', icon: Server },
            { id: 'moderation' as const, label: lang === 'mn' ? 'Хориг / Гомдол' : 'Moderation', icon: ShieldAlert },
            { id: 'news' as const, label: lang === 'mn' ? 'Мэдээ' : 'Publish', icon: FilePlus },
            { id: 'audit' as const, label: lang === 'mn' ? 'Бүртгэл' : 'Audit Logs', icon: ScrollText },
          ]}
          active={tab}
          onChange={setTab}
          layoutGroupId="admin-console-tabs"
          className="self-start max-w-full overflow-x-auto"
        />
      </div>

      {loading && !data ? (
        <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-4 gap-4">
          {[0, 1, 2, 3].map((i) => (
            <SkeletonBlock key={i} className="h-24 rounded-xl" />
          ))}
        </div>
      ) : null}

      {data && tab === 'overview' && (
        <div className="space-y-6">
          <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-4 gap-4">
            {[
              {
                name: 'Steam Web API',
                ok: data.integrations.steamApiConfigured,
                note: data.integrations.steamApiConfigured ? 'STEAM_API_KEY active' : 'OpenID SteamID64 only',
              },
              {
                name: 'Discord OAuth2',
                ok: data.integrations.discordOAuthConfigured,
                note: data.integrations.discordOAuthConfigured ? 'OAuth2 configured' : 'DISCORD_CLIENT_ID unset',
              },
              {
                name: 'CS2 Webhook HMAC',
                ok: data.integrations.gameServerSigningConfigured,
                note: data.integrations.gameServerSigningConfigured
                  ? 'GAMESERVER_SIGNING_SECRET active'
                  : 'GAMESERVER_SIGNING_SECRET unset',
              },
              {
                name: 'Hosting Adapter',
                ok: data.integrations.hostingProviderConfigured,
                note: data.integrations.hostingProviderConfigured
                  ? 'HOSTING_PROVIDER_API_URL active'
                  : 'Queue-only adapter',
              },
            ].map((intg, idx) => (
              <InteractiveCard key={intg.name} delay={idx * 0.04} className="p-4 space-y-1.5">
                <div className="flex items-center justify-between">
                  <span className="text-xs font-semibold text-[var(--nx-text)]">{intg.name}</span>
                  <span
                    className={`rounded px-2 py-0.5 text-[10px] font-mono ${
                      intg.ok ? 'bg-[#59D98E]/15 text-[#59D98E]' : 'bg-[#F2CB7B]/15 text-[#F2CB7B]'
                    }`}
                  >
                    {intg.ok ? 'Configured' : 'Unconfigured'}
                  </span>
                </div>
                <div className="text-[11px] font-mono text-[var(--nx-muted)]">{intg.note}</div>
              </InteractiveCard>
            ))}
          </div>

          <InteractiveCard tilt={false} className="p-5 space-y-3">
            <div className="flex items-center justify-between">
              <h2 className="font-display text-base font-bold text-[var(--nx-text)]">
                {lang === 'mn' ? 'Гарын үсэгтэй CS2 серверийн үйл явдлууд' : 'Recent Signed Game-Server Events'}
              </h2>
              <MagneticButton variant="secondary" onClick={handleProbeServers} className="rounded-lg px-3 py-1.5 text-xs">
                <RefreshCw className="h-3.5 w-3.5" />
                <span>{lang === 'mn' ? 'A2S Шалгах' : 'Run A2S Probe'}</span>
              </MagneticButton>
            </div>
            {data.integrationEvents.length === 0 ? (
              <p className="text-xs text-[var(--nx-muted)]">
                {lang === 'mn'
                  ? 'Одоогоор /api/integrations/gameserver/events рүү ирсэн гарын үсэгтэй үйл явдал алга.'
                  : 'No signed CS2 webhook events received at /api/integrations/gameserver/events yet.'}
              </p>
            ) : (
              <div className="overflow-x-auto">
                <table className="w-full text-left text-xs">
                  <thead className="border-b border-[var(--nx-border)] text-[var(--nx-muted)]">
                    <tr>
                      <th className="py-2 pr-3">Event ID</th>
                      <th className="py-2 px-3">Server</th>
                      <th className="py-2 px-3">Type</th>
                      <th className="py-2 pl-3">Received</th>
                    </tr>
                  </thead>
                  <tbody className="divide-y divide-[var(--nx-border)]">
                    {data.integrationEvents.map((ev) => (
                      <tr key={ev.event_id}>
                        <td className="py-2 pr-3 font-mono text-[var(--nx-text)]">{ev.event_id}</td>
                        <td className="py-2 px-3 font-mono text-[var(--nx-text)]">{ev.source_server}</td>
                        <td className="py-2 px-3 text-[var(--nx-text)]">{ev.event_type}</td>
                        <td className="py-2 pl-3 text-[var(--nx-muted)] tabular-nums">
                          {formatUlaanbaatarDate(ev.received_at, lang)}
                        </td>
                      </tr>
                    ))}
                  </tbody>
                </table>
              </div>
            )}
          </InteractiveCard>
        </div>
      )}

      {data && tab === 'users' && (
        <InteractiveCard tilt={false} className="overflow-x-auto">
          <table className="w-full text-left text-xs">
            <thead className="border-b border-[var(--nx-border)] text-[var(--nx-muted)]">
              <tr>
                <th className="py-3 px-4">{lang === 'mn' ? 'Тоглогч' : 'User'}</th>
                <th className="py-3 px-3">{lang === 'mn' ? 'Цол / Роль' : 'Rank & Custom Roles'}</th>
                <th className="py-3 px-3 text-right">ELO</th>
                <th className="py-3 px-3 text-right">NEX</th>
                <th className="py-3 px-4">{lang === 'mn' ? 'Үндсэн эрх' : 'Staff Role'}</th>
              </tr>
            </thead>
            <tbody className="divide-y divide-[var(--nx-border)]">
              {data.users.map((u) => (
                <tr key={u.id} className="transition-colors hover:bg-white/[0.03]">
                  <td className="py-2.5 px-4">
                    <div className="font-semibold text-[var(--nx-text)]">{u.display_name}</div>
                    <div className="font-mono text-[10px] text-[var(--nx-muted)]">{u.steam_id64 || u.id}</div>
                  </td>
                  <td className="py-2.5 px-3">
                    <div className="flex flex-wrap items-center gap-2">
                      {u.rankInfo && <RankMedalSvg rank={u.rankInfo} size="xs" />}
                      <RoleBadges roles={u.customRoles} lang={lang} max={3} />
                    </div>
                  </td>
                  <td className="py-2.5 px-3 text-right font-mono tabular-nums text-[var(--nx-text)]">{u.elo}</td>
                  <td className="py-2.5 px-3 text-right font-mono text-[#F2CB7B] tabular-nums">{u.nex_points}</td>
                  <td className="py-2.5 px-4">
                    <select
                      disabled={userRank < ROLE_RANK.Administrator}
                      value={u.role}
                      onChange={(e) => handleRoleUpdate(u.id, e.target.value as StaffRole)}
                      className="rounded border border-[var(--nx-border)] bg-[var(--nx-surface-elevated)] px-2 py-1 text-xs text-[var(--nx-text)] disabled:opacity-60"
                    >
                      {STAFF_ROLES.map((r) => (
                        <option key={r} value={r}>
                          {r}
                        </option>
                      ))}
                    </select>
                  </td>
                </tr>
              ))}
            </tbody>
          </table>
        </InteractiveCard>
      )}

      {data && tab === 'ranks' && (
        <div className="space-y-6">
          <div className="grid grid-cols-1 lg:grid-cols-12 gap-6">
            <div className="lg:col-span-5 space-y-4">
              <InteractiveCard tilt={false} className="p-5">
                <form onSubmit={handleSaveRank} className="space-y-3">
                  <div className="flex items-center justify-between">
                    <h2 className="font-display text-base font-bold text-[var(--nx-text)]">
                      {editingRankId
                        ? lang === 'mn'
                          ? 'Цол засах'
                          : 'Edit Rank Tier'
                        : lang === 'mn'
                        ? 'Шинэ цол үүсгэх'
                        : 'Create Rank Tier'}
                    </h2>
                    {editingRankId && (
                      <button
                        type="button"
                        onClick={resetRankForm}
                        className="text-xs text-[var(--nx-muted)] hover:text-[var(--nx-text)]"
                      >
                        {lang === 'mn' ? 'Болих' : 'Cancel'}
                      </button>
                    )}
                  </div>

                  <div className="flex items-center gap-3 rounded-xl border border-[var(--nx-border)] bg-white/[0.02] p-3">
                    <RankMedalSvg
                      rank={{
                        id: editingRankId || 'preview',
                        name: rkName || 'Preview Rank',
                        nameMn: rkNameMn || 'Шалгах цол',
                        minElo: rkMinElo,
                        color: rkColor,
                        secondaryColor: rkSecondary,
                        glowColor: rkGlow,
                        iconKey: rkIconKey,
                        customIconUrl: rkCustomIcon,
                        tierOrder: 1,
                        animationTier: rkAnimTier,
                      }}
                      size="lg"
                    />
                    <div className="min-w-0 flex-1">
                      <div className="text-sm font-bold" style={{ color: rkColor }}>
                        {lang === 'mn' ? rkNameMn || 'Цолын нэр' : rkName || 'Rank Name'}
                      </div>
                      <div className="font-mono text-xs text-[var(--nx-muted)] tabular-nums">
                        {rkMinElo}+ ELO · Anim Tier {rkAnimTier}
                      </div>
                    </div>
                  </div>

                  <div className="grid grid-cols-2 gap-2">
                    <input
                      required
                      value={rkName}
                      onChange={(e) => setRkName(e.target.value)}
                      placeholder="English Name"
                      className="rounded-lg border border-[var(--nx-border)] bg-[var(--nx-surface-elevated)] px-3 py-2 text-xs text-[var(--nx-text)]"
                    />
                    <input
                      required
                      value={rkNameMn}
                      onChange={(e) => setRkNameMn(e.target.value)}
                      placeholder="Монгол нэр"
                      className="rounded-lg border border-[var(--nx-border)] bg-[var(--nx-surface-elevated)] px-3 py-2 text-xs text-[var(--nx-text)]"
                    />
                  </div>

                  <div className="grid grid-cols-3 gap-2">
                    <div>
                      <label className="text-[10px] text-[var(--nx-muted)]">Min ELO</label>
                      <input
                        type="number"
                        min={0}
                        max={50000}
                        value={rkMinElo}
                        onChange={(e) => setRkMinElo(Number(e.target.value))}
                        className="mt-1 w-full rounded-lg border border-[var(--nx-border)] bg-[var(--nx-surface-elevated)] px-2.5 py-1.5 font-mono text-xs text-[var(--nx-text)]"
                      />
                    </div>
                    <div>
                      <label className="text-[10px] text-[var(--nx-muted)]">Icon Key</label>
                      <select
                        value={rkIconKey}
                        onChange={(e) => setRkIconKey(e.target.value)}
                        className="mt-1 w-full rounded-lg border border-[var(--nx-border)] bg-[var(--nx-surface-elevated)] px-2 py-1.5 text-xs text-[var(--nx-text)]"
                      >
                        {RANK_ICON_KEYS.map((k) => (
                          <option key={k} value={k}>
                            {k}
                          </option>
                        ))}
                      </select>
                    </div>
                    <div>
                      <label className="text-[10px] text-[var(--nx-muted)]">Anim Tier</label>
                      <input
                        type="number"
                        min={1}
                        max={6}
                        value={rkAnimTier}
                        onChange={(e) => setRkAnimTier(Number(e.target.value))}
                        className="mt-1 w-full rounded-lg border border-[var(--nx-border)] bg-[var(--nx-surface-elevated)] px-2.5 py-1.5 font-mono text-xs text-[var(--nx-text)]"
                      />
                    </div>
                  </div>

                  <div className="grid grid-cols-3 gap-2">
                    <label className="flex items-center gap-2 rounded-lg border border-[var(--nx-border)] bg-[var(--nx-surface-elevated)] px-2.5 py-1.5 text-[10px] text-[var(--nx-muted)]">
                      <input type="color" value={rkColor} onChange={(e) => setRkColor(e.target.value)} className="h-5 w-6 bg-transparent" />
                      <span>Primary</span>
                    </label>
                    <label className="flex items-center gap-2 rounded-lg border border-[var(--nx-border)] bg-[var(--nx-surface-elevated)] px-2.5 py-1.5 text-[10px] text-[var(--nx-muted)]">
                      <input type="color" value={rkSecondary} onChange={(e) => setRkSecondary(e.target.value)} className="h-5 w-6 bg-transparent" />
                      <span>Secondary</span>
                    </label>
                    <label className="flex items-center gap-2 rounded-lg border border-[var(--nx-border)] bg-[var(--nx-surface-elevated)] px-2.5 py-1.5 text-[10px] text-[var(--nx-muted)]">
                      <input type="color" value={rkGlow} onChange={(e) => setRkGlow(e.target.value)} className="h-5 w-6 bg-transparent" />
                      <span>Glow</span>
                    </label>
                  </div>

                  <div className="flex items-center justify-between gap-2">
                    <label className="inline-flex cursor-pointer items-center gap-1.5 rounded-lg border border-[var(--nx-border)] bg-white/[0.03] px-3 py-1.5 text-xs text-[var(--nx-text)] hover:border-[var(--nx-accent)]">
                      <Upload className="h-3.5 w-3.5 text-[var(--nx-accent)]" />
                      <span>{uploadingAsset ? '...' : lang === 'mn' ? 'Тэмдэг зураг' : 'Upload Badge'}</span>
                      <input
                        type="file"
                        accept="image/png,image/webp,image/jpeg"
                        className="hidden"
                        disabled={!hasPerm('can_manage_ranks') || uploadingAsset}
                        onChange={(e) => {
                          const f = e.target.files?.[0];
                          if (f) handleUploadAssetFile(f, 'image', (url) => setRkCustomIcon(url));
                        }}
                      />
                    </label>
                    {rkCustomIcon && (
                      <button
                        type="button"
                        onClick={() => setRkCustomIcon(null)}
                        className="text-xs text-rose-400 hover:underline"
                      >
                        {lang === 'mn' ? 'Зураг арилгах' : 'Clear custom icon'}
                      </button>
                    )}
                  </div>

                  <MagneticButton type="submit" disabled={!hasPerm('can_manage_ranks')} className="w-full rounded-xl py-2.5 text-xs">
                    <Plus className="h-3.5 w-3.5" />
                    <span>
                      {editingRankId
                        ? lang === 'mn'
                          ? 'Өөрчлөлт хадгалах'
                          : 'Save Rank Tier'
                        : lang === 'mn'
                        ? 'Цол нэмэх'
                        : 'Create Rank Tier'}
                    </span>
                  </MagneticButton>
                </form>
              </InteractiveCard>

              <InteractiveCard tilt={false} className="p-5 space-y-4">
                <form onSubmit={handleAdjustElo} className="space-y-3">
                  <h3 className="font-display text-sm font-bold text-[var(--nx-text)]">
                    {lang === 'mn' ? 'Тоглогчийн ELO тохируулах (Бүртгэлтэй)' : 'Audited Player ELO Adjustment'}
                  </h3>
                  <select
                    value={eloUserId}
                    onChange={(e) => {
                      setEloUserId(e.target.value);
                      const found = data.users.find((u) => u.id === e.target.value);
                      if (found) setEloNewValue(found.elo);
                    }}
                    className="w-full rounded-lg border border-[var(--nx-border)] bg-[var(--nx-surface-elevated)] px-3 py-2 text-xs text-[var(--nx-text)]"
                  >
                    {data.users.map((u) => (
                      <option key={u.id} value={u.id}>
                        {u.display_name} ({u.elo} ELO)
                      </option>
                    ))}
                  </select>
                  <div className="grid grid-cols-3 gap-2">
                    <input
                      type="number"
                      min={0}
                      max={20000}
                      required
                      value={eloNewValue}
                      onChange={(e) => setEloNewValue(Number(e.target.value))}
                      className="rounded-lg border border-[var(--nx-border)] bg-[var(--nx-surface-elevated)] px-3 py-2 font-mono text-xs text-[var(--nx-text)]"
                    />
                    <input
                      required
                      minLength={3}
                      value={eloReason}
                      onChange={(e) => setEloReason(e.target.value)}
                      placeholder={lang === 'mn' ? 'Шалтгаан' : 'Audit reason'}
                      className="col-span-2 rounded-lg border border-[var(--nx-border)] bg-[var(--nx-surface-elevated)] px-3 py-2 text-xs text-[var(--nx-text)]"
                    />
                  </div>
                  <MagneticButton type="submit" disabled={!hasPerm('can_adjust_elo')} className="w-full rounded-xl py-2 text-xs">
                    {lang === 'mn' ? 'ELO Шинэчлэх' : 'Apply ELO Adjustment'}
                  </MagneticButton>
                </form>

                <form onSubmit={handleSeasonalReset} className="border-t border-[var(--nx-border)] pt-3 space-y-2.5">
                  <div className="text-xs font-semibold text-[var(--nx-text)]">
                    {lang === 'mn' ? 'Улирлын зөөлөн шинэчлэл (Soft Reset)' : 'Seasonal ELO Soft Reset'}
                  </div>
                  <input
                    required
                    minLength={3}
                    value={resetReason}
                    onChange={(e) => setResetReason(e.target.value)}
                    className="w-full rounded-lg border border-[var(--nx-border)] bg-[var(--nx-surface-elevated)] px-3 py-1.5 text-xs text-[var(--nx-text)]"
                  />
                  <MagneticButton
                    type="submit"
                    variant="secondary"
                    disabled={!hasPerm('can_adjust_elo')}
                    className="w-full rounded-xl py-2 text-xs"
                  >
                    <RotateCcw className="h-3.5 w-3.5" />
                    <span>{lang === 'mn' ? 'Улирлын ELO шинэчлэх' : 'Execute Seasonal Reset'}</span>
                  </MagneticButton>
                </form>
              </InteractiveCard>
            </div>

            <div className="lg:col-span-7 space-y-4">
              <InteractiveCard tilt={false} className="p-4 space-y-2">
                <div className="flex items-center justify-between pb-2 border-b border-[var(--nx-border)]">
                  <h3 className="font-display text-sm font-bold text-[var(--nx-text)]">
                    {lang === 'mn' ? `Өрсөлдөөнт цолнууд (${data.ranks.length})` : `Competitive Rank Tiers (${data.ranks.length})`}
                  </h3>
                  <span className="text-[11px] font-mono text-[var(--nx-muted)]">Tier Order & Min ELO</span>
                </div>
                <div className="space-y-1.5 max-h-[540px] overflow-y-auto pr-1">
                  {data.ranks.map((rk, idx) => (
                    <div
                      key={rk.id}
                      className="flex items-center justify-between gap-3 rounded-xl border border-[var(--nx-border)] bg-white/[0.02] px-3 py-2 text-xs"
                    >
                      <div className="flex items-center gap-3 min-w-0">
                        <span className="w-5 text-center font-mono text-[11px] text-[var(--nx-muted)] tabular-nums">
                          {idx + 1}
                        </span>
                        <RankMedalSvg rank={rk} size="sm" />
                        <div className="min-w-0">
                          <div className="truncate font-semibold" style={{ color: rk.color }}>
                            {lang === 'mn' ? rk.nameMn : rk.name}
                          </div>
                          <div className="font-mono text-[10px] text-[var(--nx-muted)] tabular-nums">
                            {rk.minElo.toLocaleString()} ELO · T{rk.animationTier}
                          </div>
                        </div>
                      </div>
                      <div className="flex items-center gap-1 shrink-0">
                        <button
                          type="button"
                          onClick={() => triggerRankUpPreview(rk, idx > 0 ? data.ranks[idx - 1] : undefined)}
                          title={lang === 'mn' ? 'Цол ахилт шалгах' : 'Preview Rank-Up'}
                          className="rounded-lg border border-[var(--nx-border)] p-1.5 text-[var(--nx-muted)] hover:border-[var(--nx-accent)] hover:text-[var(--nx-accent)]"
                        >
                          <Eye className="h-3.5 w-3.5" />
                        </button>
                        <button
                          type="button"
                          disabled={!hasPerm('can_manage_ranks') || idx === 0}
                          onClick={() => handleMoveRank(idx, -1)}
                          className="rounded-lg border border-[var(--nx-border)] p-1.5 text-[var(--nx-muted)] hover:text-[var(--nx-text)] disabled:opacity-30"
                        >
                          <ArrowUp className="h-3.5 w-3.5" />
                        </button>
                        <button
                          type="button"
                          disabled={!hasPerm('can_manage_ranks') || idx === data.ranks.length - 1}
                          onClick={() => handleMoveRank(idx, 1)}
                          className="rounded-lg border border-[var(--nx-border)] p-1.5 text-[var(--nx-muted)] hover:text-[var(--nx-text)] disabled:opacity-30"
                        >
                          <ArrowDown className="h-3.5 w-3.5" />
                        </button>
                        <button
                          type="button"
                          disabled={!hasPerm('can_manage_ranks')}
                          onClick={() => startEditRank(rk)}
                          className="rounded-lg border border-[var(--nx-border)] px-2 py-1 text-[11px] text-[var(--nx-text)] hover:border-[var(--nx-accent)] disabled:opacity-40"
                        >
                          {lang === 'mn' ? 'Засах' : 'Edit'}
                        </button>
                        <button
                          type="button"
                          disabled={!hasPerm('can_manage_ranks') || data.ranks.length <= 1}
                          onClick={() => handleDeleteRank(rk.id)}
                          className="rounded-lg border border-[var(--nx-border)] p-1.5 text-rose-400 hover:bg-rose-500/10 disabled:opacity-30"
                        >
                          <Trash2 className="h-3.5 w-3.5" />
                        </button>
                      </div>
                    </div>
                  ))}
                </div>
              </InteractiveCard>

              <InteractiveCard tilt={false} className="p-4 space-y-2 overflow-x-auto">
                <h3 className="font-display text-sm font-bold text-[var(--nx-text)]">
                  {lang === 'mn' ? 'Сүүлийн ELO өөрчлөлтийн бүртгэл' : 'Recent ELO History'}
                </h3>
                <table className="w-full text-left text-xs">
                  <thead className="border-b border-[var(--nx-border)] text-[var(--nx-muted)]">
                    <tr>
                      <th className="py-2 pr-3">{lang === 'mn' ? 'Тоглогч' : 'Player'}</th>
                      <th className="py-2 px-2 text-right">ELO</th>
                      <th className="py-2 px-2">{lang === 'mn' ? 'Шалтгаан' : 'Reason'}</th>
                      <th className="py-2 pl-2 text-right">{lang === 'mn' ? 'Огноо' : 'When'}</th>
                    </tr>
                  </thead>
                  <tbody className="divide-y divide-[var(--nx-border)]">
                    {data.eloHistory.slice(0, 12).map((h) => (
                      <tr key={h.id}>
                        <td className="py-2 pr-3 font-semibold text-[var(--nx-text)]">{h.displayName}</td>
                        <td className="py-2 px-2 text-right font-mono tabular-nums">
                          <span className="text-[var(--nx-muted)]">{h.eloBefore} → </span>
                          <span className="text-[var(--nx-text)]">{h.eloAfter}</span>
                          <span className={`ml-1.5 ${h.delta >= 0 ? 'text-[#59D98E]' : 'text-rose-400'}`}>
                            ({h.delta >= 0 ? `+${h.delta}` : h.delta})
                          </span>
                        </td>
                        <td className="py-2 px-2 text-[var(--nx-muted)] truncate max-w-[200px]">{h.reason}</td>
                        <td className="py-2 pl-2 text-right text-[10px] text-[var(--nx-muted)] tabular-nums">
                          {formatUlaanbaatarDate(h.createdAt, lang)}
                        </td>
                      </tr>
                    ))}
                  </tbody>
                </table>
              </InteractiveCard>
            </div>
          </div>
        </div>
      )}

      {data && tab === 'roles' && (
        <div className="grid grid-cols-1 lg:grid-cols-12 gap-6">
          <div className="lg:col-span-5 space-y-4">
            <InteractiveCard tilt={false} className="p-5">
              <form onSubmit={handleCreateCustomRole} className="space-y-3">
                <h2 className="font-display text-base font-bold text-[var(--nx-text)]">
                  {lang === 'mn' ? 'Тусгай роль үүсгэх' : 'Create Custom Role'}
                </h2>
                <div className="grid grid-cols-2 gap-2">
                  <input
                    required
                    minLength={2}
                    value={rlName}
                    onChange={(e) => setRlName(e.target.value)}
                    placeholder="English Role Name"
                    className="rounded-lg border border-[var(--nx-border)] bg-[var(--nx-surface-elevated)] px-3 py-2 text-xs text-[var(--nx-text)]"
                  />
                  <input
                    required
                    minLength={2}
                    value={rlNameMn}
                    onChange={(e) => setRlNameMn(e.target.value)}
                    placeholder="Монгол нэр"
                    className="rounded-lg border border-[var(--nx-border)] bg-[var(--nx-surface-elevated)] px-3 py-2 text-xs text-[var(--nx-text)]"
                  />
                </div>

                <div className="grid grid-cols-3 gap-2">
                  <label className="flex items-center gap-2 rounded-lg border border-[var(--nx-border)] bg-[var(--nx-surface-elevated)] px-2.5 py-1.5 text-[10px] text-[var(--nx-muted)]">
                    <input type="color" value={rlColor} onChange={(e) => setRlColor(e.target.value)} className="h-5 w-6 bg-transparent" />
                    <span>Color</span>
                  </label>
                  <label className="flex items-center gap-2 rounded-lg border border-[var(--nx-border)] bg-[var(--nx-surface-elevated)] px-2.5 py-1.5 text-[10px] text-[var(--nx-muted)]">
                    <input type="color" value={rlGradientTo} onChange={(e) => setRlGradientTo(e.target.value)} className="h-5 w-6 bg-transparent" />
                    <span>Gradient</span>
                  </label>
                  <input
                    type="number"
                    min={1}
                    max={1000}
                    value={rlPriority}
                    onChange={(e) => setRlPriority(Number(e.target.value))}
                    placeholder="Priority"
                    className="rounded-lg border border-[var(--nx-border)] bg-[var(--nx-surface-elevated)] px-2.5 py-1.5 font-mono text-xs text-[var(--nx-text)]"
                  />
                </div>

                <div className="grid grid-cols-2 gap-2">
                  <select
                    value={rlIconKey}
                    onChange={(e) => setRlIconKey(e.target.value)}
                    className="rounded-lg border border-[var(--nx-border)] bg-[var(--nx-surface-elevated)] px-2.5 py-2 text-xs text-[var(--nx-text)]"
                  >
                    {ROLE_ICON_KEYS.map((k) => (
                      <option key={k} value={k}>
                        {k}
                      </option>
                    ))}
                  </select>
                  <label className="inline-flex cursor-pointer items-center justify-center gap-1.5 rounded-lg border border-[var(--nx-border)] bg-white/[0.03] px-3 py-2 text-xs text-[var(--nx-text)]">
                    <Upload className="h-3.5 w-3.5 text-[var(--nx-accent)]" />
                    <span>{lang === 'mn' ? 'Тэмдэг зураг' : 'Icon Image'}</span>
                    <input
                      type="file"
                      accept="image/png,image/webp,image/jpeg"
                      className="hidden"
                      disabled={!hasPerm('can_manage_roles') || uploadingAsset}
                      onChange={(e) => {
                        const f = e.target.files?.[0];
                        if (f) handleUploadAssetFile(f, 'image', (url) => setRlCustomIcon(url));
                      }}
                    />
                  </label>
                </div>

                <div className="flex flex-wrap gap-4 text-xs text-[var(--nx-text)]">
                  <label className="flex items-center gap-1.5">
                    <input type="checkbox" checked={rlUseGradient} onChange={(e) => setRlUseGradient(e.target.checked)} />
                    <span>{lang === 'mn' ? 'Ууссан өнгө' : 'Gradient'}</span>
                  </label>
                  <label className="flex items-center gap-1.5">
                    <input type="checkbox" checked={rlAnimated} onChange={(e) => setRlAnimated(e.target.checked)} />
                    <span>{lang === 'mn' ? 'Хөдөлгөөнт' : 'Animated'}</span>
                  </label>
                  <label className="flex items-center gap-1.5">
                    <input
                      type="checkbox"
                      checked={rlIsStaff}
                      onChange={(e) => {
                        const next = e.target.checked;
                        setRlIsStaff(next);
                        if (!next) setRlPerms([]);
                      }}
                    />
                    <span className="text-[#F2CB7B]">{lang === 'mn' ? 'Ажилтны эрх олгох' : 'Staff Role (RBAC)'}</span>
                  </label>
                </div>

                {rlIsStaff && (
                  <div className="grid grid-cols-2 gap-1.5 rounded-xl border border-[var(--nx-border)] bg-white/[0.02] p-2.5 text-[11px]">
                    {ALL_ROLE_PERMISSIONS.map((perm) => (
                      <label key={perm} className="flex items-center gap-1.5 text-[var(--nx-muted)]">
                        <input
                          type="checkbox"
                          checked={rlPerms.includes(perm)}
                          onChange={(e) => {
                            if (e.target.checked) setRlPerms((prev) => [...prev, perm]);
                            else setRlPerms((prev) => prev.filter((p) => p !== perm));
                          }}
                        />
                        <span className="font-mono truncate">{perm.replace('can_', '')}</span>
                      </label>
                    ))}
                  </div>
                )}

                <MagneticButton type="submit" disabled={!hasPerm('can_manage_roles')} className="w-full rounded-xl py-2.5 text-xs">
                  <Plus className="h-3.5 w-3.5" />
                  <span>{lang === 'mn' ? 'Роль үүсгэх' : 'Create Custom Role'}</span>
                </MagneticButton>
              </form>
            </InteractiveCard>

            <InteractiveCard tilt={false} className="p-5 space-y-3">
              <h3 className="font-display text-sm font-bold text-[var(--nx-text)]">
                {lang === 'mn' ? 'Тоглогчид роль оноох / цуцлах' : 'Assign or Revoke User Role'}
              </h3>
              <select
                value={assignUserId}
                onChange={(e) => setAssignUserId(e.target.value)}
                className="w-full rounded-lg border border-[var(--nx-border)] bg-[var(--nx-surface-elevated)] px-3 py-2 text-xs text-[var(--nx-text)]"
              >
                {data.users.map((u) => (
                  <option key={u.id} value={u.id}>
                    {u.display_name} ({u.role})
                  </option>
                ))}
              </select>
              <select
                value={assignRoleId}
                onChange={(e) => setAssignRoleId(e.target.value)}
                className="w-full rounded-lg border border-[var(--nx-border)] bg-[var(--nx-surface-elevated)] px-3 py-2 text-xs text-[var(--nx-text)]"
              >
                {data.customRoles.map((r) => (
                  <option key={r.id} value={r.id}>
                    {lang === 'mn' ? r.nameMn : r.name} (P{r.priority})
                  </option>
                ))}
              </select>
              <div>
                <label className="text-[10px] text-[var(--nx-muted)]">
                  {lang === 'mn' ? 'Дуусах хугацаа (заавал биш)' : 'Optional Expiry Date'}
                </label>
                <input
                  type="datetime-local"
                  value={assignExpires}
                  onChange={(e) => setAssignExpires(e.target.value)}
                  className="mt-1 w-full rounded-lg border border-[var(--nx-border)] bg-[var(--nx-surface-elevated)] px-3 py-1.5 text-xs text-[var(--nx-text)]"
                />
              </div>
              <div className="grid grid-cols-2 gap-2">
                <MagneticButton
                  type="button"
                  disabled={!hasPerm('can_manage_roles')}
                  onClick={() => handleAssignUserRole('assign')}
                  className="rounded-xl py-2 text-xs"
                >
                  {lang === 'mn' ? 'Оноох' : 'Assign'}
                </MagneticButton>
                <MagneticButton
                  type="button"
                  variant="secondary"
                  disabled={!hasPerm('can_manage_roles')}
                  onClick={() => handleAssignUserRole('revoke')}
                  className="rounded-xl py-2 text-xs"
                >
                  {lang === 'mn' ? 'Цуцлах' : 'Revoke'}
                </MagneticButton>
              </div>
            </InteractiveCard>
          </div>

          <div className="lg:col-span-7 space-y-2.5">
            {data.customRoles.map((role) => (
              <InteractiveCard key={role.id} tilt={false} className="p-3.5 flex items-center justify-between gap-3">
                <div className="min-w-0 space-y-1">
                  <div className="flex items-center gap-2">
                    <span className="font-mono text-[10px] text-[var(--nx-muted)] tabular-nums">P{role.priority}</span>
                    {role.customIconUrl ? (
                      <img src={role.customIconUrl} alt={role.name} className="h-4 w-4 rounded object-contain" />
                    ) : (
                      <span style={{ color: role.color }}>
                        <RoleIcon iconKey={role.iconKey} className="h-4 w-4" />
                      </span>
                    )}
                    <span
                      className={`text-sm font-bold ${role.gradientTo ? 'bg-clip-text text-transparent' : ''}`}
                      style={
                        role.gradientTo
                          ? { backgroundImage: `linear-gradient(90deg, ${role.color}, ${role.gradientTo})` }
                          : { color: role.color }
                      }
                    >
                      {lang === 'mn' ? role.nameMn : role.name}
                    </span>
                    <span
                      className={`rounded px-1.5 py-0.5 text-[10px] font-mono ${
                        role.isStaff ? 'bg-[#F2CB7B]/15 text-[#F2CB7B]' : 'bg-white/[0.06] text-[var(--nx-muted)]'
                      }`}
                    >
                      {role.isStaff ? 'STAFF RBAC' : 'COSMETIC'}
                    </span>
                  </div>
                  <div className="text-[11px] font-mono text-[var(--nx-muted)] truncate">
                    {role.isStaff
                      ? role.permissions.length > 0
                        ? role.permissions.join(', ')
                        : 'No permissions'
                      : lang === 'mn'
                      ? 'Ажилтны эрхгүй зөвхөн гоёл чимэглэлийн тэмдэг'
                      : 'Cosmetic display badge only (zero staff permissions)'}
                  </div>
                </div>
                {!role.isSystem && (
                  <button
                    type="button"
                    disabled={!hasPerm('can_manage_roles')}
                    onClick={() => handleDeleteCustomRole(role.id)}
                    className="rounded-lg border border-[var(--nx-border)] p-2 text-rose-400 hover:bg-rose-500/10 disabled:opacity-40"
                  >
                    <Trash2 className="h-4 w-4" />
                  </button>
                )}
              </InteractiveCard>
            ))}
          </div>
        </div>
      )}

      {tab === 'cosmetics' && (
        <div className="space-y-6">
          {!hasPerm('can_manage_cosmetics') ? (
            <InteractiveCard tilt={false} className="p-6 text-sm text-[var(--nx-muted)]">
              {lang === 'mn'
                ? 'Скин сангийн удирдлагад Administrator+ эсвэл can_manage_cosmetics эрх шаардлагатай.'
                : 'Cosmetics database governance requires Administrator+ or can_manage_cosmetics permission.'}
            </InteractiveCard>
          ) : cosmeticsLoading && !cosmeticsReport ? (
            <div className="grid grid-cols-2 sm:grid-cols-4 gap-4">
              {[0, 1, 2, 3].map((i) => (
                <SkeletonBlock key={i} className="h-24 rounded-xl" />
              ))}
            </div>
          ) : cosmeticsReport ? (
            <>
              <div className="flex flex-wrap items-center justify-between gap-3">
                <div className="space-y-0.5">
                  <h2 className="font-display text-lg font-bold text-[var(--nx-text)]">
                    {lang === 'mn' ? 'ByMykel CSGO-API Скин Сан' : 'Authentic CS2 Cosmetics Database'}
                  </h2>
                  <p className="text-xs text-[var(--nx-muted)]">
                    {lang === 'mn'
                      ? 'ByMykel/CSGO-API эх сурвалжаас импортлож, Steam CDN зургийг шалган нийтэлнэ.'
                      : 'Synchronized directly from ByMykel/CSGO-API with Steam CDN header verification.'}
                  </p>
                </div>
                <div className="flex flex-wrap items-center gap-2">
                  <MagneticButton
                    type="button"
                    disabled={cosmeticsSyncBusy || cosmeticsReport.syncInProgress}
                    onClick={() => handleSyncCosmetics('full')}
                    className="rounded-xl px-4 py-2 text-xs"
                  >
                    <Database className="h-3.5 w-3.5" />
                    <span>
                      {cosmeticsSyncBusy || cosmeticsReport.syncInProgress
                        ? lang === 'mn'
                          ? 'Синхрон хийж байна...'
                          : 'Syncing...'
                        : lang === 'mn'
                        ? 'Бүтэн синхрон'
                        : 'Sync Cosmetic Database'}
                    </span>
                  </MagneticButton>
                  <MagneticButton
                    type="button"
                    variant="secondary"
                    disabled={cosmeticsSyncBusy || cosmeticsReport.syncInProgress}
                    onClick={() => handleSyncCosmetics('incremental')}
                    className="rounded-xl px-3.5 py-2 text-xs"
                  >
                    <RefreshCw className="h-3.5 w-3.5" />
                    <span>{lang === 'mn' ? 'Шинэчлэх' : 'Incremental Refresh'}</span>
                  </MagneticButton>
                  <MagneticButton
                    type="button"
                    variant="secondary"
                    disabled={cosmeticsValidateBusy || cosmeticsReport.validationInProgress}
                    onClick={handleValidateCosmeticImages}
                    className="rounded-xl px-3.5 py-2 text-xs"
                  >
                    <CheckCircle2 className="h-3.5 w-3.5 text-[#59D98E]" />
                    <span>
                      {cosmeticsValidateBusy || cosmeticsReport.validationInProgress
                        ? lang === 'mn'
                          ? 'Шалгаж байна...'
                          : 'Validating...'
                        : lang === 'mn'
                        ? 'Зураг шалгах'
                        : 'Refresh & Validate Images'}
                    </span>
                  </MagneticButton>
                </div>
              </div>

              <div className="grid grid-cols-2 sm:grid-cols-4 gap-3">
                {[
                  { label: lang === 'mn' ? 'Нийт импорт' : 'Total Imported', val: cosmeticsReport.totals.totalImported, color: 'text-[var(--nx-text)]' },
                  { label: lang === 'mn' ? 'Нийтлэгдсэн' : 'Published', val: cosmeticsReport.totals.published, color: 'text-[#59D98E]' },
                  { label: lang === 'mn' ? 'Баталгаажсан зураг' : 'Verified Images', val: cosmeticsReport.totals.verifiedImages, color: 'text-[var(--nx-accent)]' },
                  { label: lang === 'mn' ? 'Хүлээгдэж буй' : 'Pending Verification', val: cosmeticsReport.totals.pendingImages, color: 'text-[#F2CB7B]' },
                  { label: lang === 'mn' ? 'Эвдэрсэн зураг' : 'Broken Images', val: cosmeticsReport.totals.brokenImages, color: 'text-rose-400' },
                  { label: lang === 'mn' ? 'Зураггүй' : 'Missing Images', val: cosmeticsReport.totals.missingImages, color: 'text-rose-400' },
                  { label: lang === 'mn' ? 'Идэвхгүй' : 'Disabled Items', val: cosmeticsReport.totals.disabledItems, color: 'text-[var(--nx-muted)]' },
                  { label: lang === 'mn' ? 'Цуглуулга' : 'Collections', val: cosmeticsReport.totals.collectionsCount, color: 'text-[var(--nx-text)]' },
                ].map((stat) => (
                  <InteractiveCard key={stat.label} tilt={false} className="p-3.5">
                    <div className="text-[11px] text-[var(--nx-muted)]">{stat.label}</div>
                    <div className={`mt-1 font-mono text-xl font-bold tabular-nums ${stat.color}`}>
                      {stat.val.toLocaleString()}
                    </div>
                  </InteractiveCard>
                ))}
              </div>

              <InteractiveCard tilt={false} className="p-4 space-y-3">
                <h3 className="font-display text-sm font-bold text-[var(--nx-text)]">
                  {lang === 'mn' ? 'Ангилал тус бүрийн баталгаажсан тоо' : 'Verified Items by Category (13 Categories)'}
                </h3>
                <div className="grid grid-cols-2 sm:grid-cols-4 lg:grid-cols-7 gap-2">
                  {Object.entries(cosmeticsReport.categoryCounts).map(([cat, count]) => (
                    <div
                      key={cat}
                      className="rounded-lg border border-[var(--nx-border)] bg-white/[0.02] px-3 py-2 text-xs"
                    >
                      <div className="truncate font-medium text-[var(--nx-muted)]">{cat}</div>
                      <div className="font-mono text-sm font-bold text-[var(--nx-text)] tabular-nums">
                        {count.toLocaleString()}
                      </div>
                    </div>
                  ))}
                </div>
              </InteractiveCard>

              <InteractiveCard tilt={false} className="p-4 space-y-3">
                <form
                  onSubmit={(e) => {
                    e.preventDefault();
                    loadCosmeticsReport(cosmeticsQuery);
                  }}
                  className="flex flex-col sm:flex-row sm:items-center justify-between gap-3"
                >
                  <h3 className="font-display text-sm font-bold text-[var(--nx-text)]">
                    {lang === 'mn' ? 'Эд зүйлийн хяналт (Идэвхтэй / Онцлох)' : 'Catalog Item Governance'}
                  </h3>
                  <div className="flex items-center gap-2">
                    <div className="relative">
                      <Search className="pointer-events-none absolute left-2.5 top-2.5 h-3.5 w-3.5 text-[var(--nx-muted)]" />
                      <input
                        value={cosmeticsQuery}
                        onChange={(e) => setCosmeticsQuery(e.target.value)}
                        placeholder={lang === 'mn' ? 'Скин эсвэл цуглуулга хайх...' : 'Search item or collection...'}
                        className="w-60 rounded-lg border border-[var(--nx-border)] bg-[var(--nx-surface-elevated)] pl-8 pr-3 py-1.5 text-xs text-[var(--nx-text)] focus:border-[var(--nx-accent)] focus:outline-none"
                      />
                    </div>
                    <MagneticButton type="submit" variant="secondary" className="rounded-lg px-3 py-1.5 text-xs">
                      {lang === 'mn' ? 'Шүүх' : 'Filter'}
                    </MagneticButton>
                  </div>
                </form>

                <div className="overflow-x-auto">
                  <table className="w-full text-left text-xs">
                    <thead className="border-b border-[var(--nx-border)] text-[var(--nx-muted)]">
                      <tr>
                        <th className="py-2 pr-3">{lang === 'mn' ? 'Скин' : 'Cosmetic'}</th>
                        <th className="py-2 px-3">{lang === 'mn' ? 'Ангилал' : 'Category'}</th>
                        <th className="py-2 px-3">{lang === 'mn' ? 'Ховор байдал' : 'Rarity'}</th>
                        <th className="py-2 px-3">{lang === 'mn' ? 'Зургийн төлөв' : 'Image'}</th>
                        <th className="py-2 pl-3 text-right">{lang === 'mn' ? 'Үйлдэл' : 'Controls'}</th>
                      </tr>
                    </thead>
                    <tbody className="divide-y divide-[var(--nx-border)]">
                      {(cosmeticsReport.manageItems || []).map((item) => (
                        <tr key={item.id} className="hover:bg-white/[0.02]">
                          <td className="py-2 pr-3">
                            <div className="flex items-center gap-2.5">
                              <div className="flex h-10 w-14 shrink-0 items-center justify-center rounded-lg border border-[var(--nx-border)] bg-black/40 p-1">
                                {item.imageUrl ? (
                                  <img
                                    src={item.imageUrl}
                                    alt={item.name}
                                    referrerPolicy="no-referrer"
                                    className="h-full w-full object-contain"
                                  />
                                ) : (
                                  <span className="font-mono text-[9px] text-[var(--nx-muted)]">N/A</span>
                                )}
                              </div>
                              <div className="min-w-0">
                                <div className="truncate max-w-[240px] font-semibold text-[var(--nx-text)]">
                                  {item.name}
                                </div>
                                <div className="truncate max-w-[240px] text-[10px] text-[var(--nx-muted)]">
                                  {item.collection}
                                </div>
                              </div>
                            </div>
                          </td>
                          <td className="py-2 px-3 text-[var(--nx-text)]">{item.category}</td>
                          <td className="py-2 px-3 font-medium" style={{ color: item.rarityColor }}>
                            {item.rarity}
                          </td>
                          <td className="py-2 px-3 font-mono text-[11px] tabular-nums">
                            <span
                              className={
                                item.imageStatus === 'verified'
                                  ? 'text-[#59D98E]'
                                  : item.imageStatus === 'pending'
                                  ? 'text-[#F2CB7B]'
                                  : 'text-rose-400'
                              }
                            >
                              {item.imageStatus}
                            </span>
                            {item.imageWidth && item.imageHeight ? (
                              <span className="ml-1.5 text-[var(--nx-muted)]">
                                ({item.imageWidth}×{item.imageHeight})
                              </span>
                            ) : null}
                          </td>
                          <td className="py-2 pl-3 text-right">
                            <div className="inline-flex items-center gap-1.5">
                              <button
                                type="button"
                                onClick={() => handleToggleCosmetic(item.id, { featured: !item.featured })}
                                title={item.featured ? 'Unfeature' : 'Feature'}
                                className={`rounded-lg border px-2 py-1 text-[11px] transition-colors ${
                                  item.featured
                                    ? 'border-[#F2CB7B]/50 bg-[#F2CB7B]/15 text-[#F2CB7B]'
                                    : 'border-[var(--nx-border)] text-[var(--nx-muted)] hover:text-[var(--nx-text)]'
                                }`}
                              >
                                <Star className="inline h-3 w-3 mr-1" />
                                {item.featured ? 'Featured' : 'Feature'}
                              </button>
                              <button
                                type="button"
                                onClick={() => handleToggleCosmetic(item.id, { isEnabled: !item.isEnabled })}
                                className={`rounded-lg border px-2.5 py-1 text-[11px] font-medium transition-colors ${
                                  item.isEnabled !== false
                                    ? 'border-[#59D98E]/40 bg-[#59D98E]/10 text-[#59D98E]'
                                    : 'border-rose-400/40 bg-rose-500/10 text-rose-400'
                                }`}
                              >
                                {item.isEnabled !== false
                                  ? lang === 'mn'
                                    ? 'Идэвхтэй'
                                    : 'Enabled'
                                  : lang === 'mn'
                                  ? 'Хаалттай'
                                  : 'Disabled'}
                              </button>
                            </div>
                          </td>
                        </tr>
                      ))}
                    </tbody>
                  </table>
                </div>
              </InteractiveCard>

              <div className="grid grid-cols-1 lg:grid-cols-2 gap-6">
                <InteractiveCard tilt={false} className="p-4 space-y-2.5">
                  <div className="flex items-center justify-between">
                    <h3 className="font-display text-sm font-bold text-[var(--nx-text)] flex items-center gap-2">
                      <AlertTriangle className="h-4 w-4 text-[#F2CB7B]" />
                      <span>{lang === 'mn' ? 'Асуудалтай ба Давхардсан бүртгэл' : 'Asset & Duplicate Diagnostics'}</span>
                    </h3>
                    <span className="font-mono text-xs text-[var(--nx-muted)] tabular-nums">
                      {cosmeticsReport.totals.duplicateNames} duplicate names
                    </span>
                  </div>
                  {cosmeticsReport.problemItems.length === 0 ? (
                    <p className="text-xs text-[#59D98E]">
                      {lang === 'mn' ? 'Эвдэрсэн эсвэл зураггүй скин илрээгүй.' : 'No broken or disabled problem items detected.'}
                    </p>
                  ) : (
                    <div className="max-h-60 overflow-y-auto divide-y divide-[var(--nx-border)] text-xs">
                      {cosmeticsReport.problemItems.slice(0, 20).map((p) => (
                        <div key={p.id} className="flex items-center justify-between py-2 gap-2">
                          <div className="min-w-0">
                            <div className="truncate font-medium text-[var(--nx-text)]">{p.name}</div>
                            <div className="text-[10px] text-[var(--nx-muted)]">{p.category} · {p.id}</div>
                          </div>
                          <span className="font-mono text-[11px] text-rose-400 shrink-0">{p.imageStatus}</span>
                        </div>
                      ))}
                    </div>
                  )}
                </InteractiveCard>

                <InteractiveCard tilt={false} className="p-4 space-y-2.5 overflow-x-auto">
                  <h3 className="font-display text-sm font-bold text-[var(--nx-text)]">
                    {lang === 'mn' ? 'Синхрончлолын бүртгэл' : 'Synchronization Logs'}
                  </h3>
                  {cosmeticsReport.syncLogs.length === 0 ? (
                    <p className="text-xs text-[var(--nx-muted)]">
                      {lang === 'mn' ? 'Синхрончлолын бүртгэл алга.' : 'No sync logs recorded yet.'}
                    </p>
                  ) : (
                    <table className="w-full text-left text-xs">
                      <thead className="border-b border-[var(--nx-border)] text-[var(--nx-muted)]">
                        <tr>
                          <th className="py-1.5 pr-2">Mode</th>
                          <th className="py-1.5 px-2">Status</th>
                          <th className="py-1.5 px-2 text-right">Imported / Updated</th>
                          <th className="py-1.5 pl-2 text-right">Verified</th>
                        </tr>
                      </thead>
                      <tbody className="divide-y divide-[var(--nx-border)]">
                        {cosmeticsReport.syncLogs.slice(0, 8).map((log) => (
                          <tr key={log.id}>
                            <td className="py-1.5 pr-2 font-mono text-[var(--nx-text)]">{log.mode}</td>
                            <td className="py-1.5 px-2 font-mono text-[#59D98E]">{log.status}</td>
                            <td className="py-1.5 px-2 text-right font-mono tabular-nums text-[var(--nx-text)]">
                              +{log.importedCount} / {log.updatedCount}
                            </td>
                            <td className="py-1.5 pl-2 text-right font-mono tabular-nums text-[var(--nx-accent)]">
                              {log.verifiedImages}
                            </td>
                          </tr>
                        ))}
                      </tbody>
                    </table>
                  )}
                </InteractiveCard>
              </div>
            </>
          ) : null}
        </div>
      )}

      {data && tab === 'music' && (
        <div className="grid grid-cols-1 lg:grid-cols-12 gap-6">
          <InteractiveCard tilt={false} className="lg:col-span-5 p-5 h-fit">
            <form onSubmit={handleAddMusicTrack} className="space-y-3">
              <h2 className="font-display text-base font-bold text-[var(--nx-text)]">
                {lang === 'mn' ? 'Анхдагч дуу нэмэх' : 'Publish Default Soundtrack Track'}
              </h2>
              <input
                required
                value={musTitle}
                onChange={(e) => setMusTitle(e.target.value)}
                placeholder={lang === 'mn' ? 'Дууны нэр' : 'Track Title'}
                className="w-full rounded-lg border border-[var(--nx-border)] bg-[var(--nx-surface-elevated)] px-3 py-2 text-xs text-[var(--nx-text)]"
              />
              <div className="grid grid-cols-3 gap-2">
                <input
                  required
                  value={musArtist}
                  onChange={(e) => setMusArtist(e.target.value)}
                  placeholder={lang === 'mn' ? 'Уран бүтээлч' : 'Artist'}
                  className="col-span-2 rounded-lg border border-[var(--nx-border)] bg-[var(--nx-surface-elevated)] px-3 py-2 text-xs text-[var(--nx-text)]"
                />
                <input
                  type="number"
                  min={1}
                  max={3600}
                  value={musDuration}
                  onChange={(e) => setMusDuration(Number(e.target.value))}
                  placeholder="Sec"
                  className="rounded-lg border border-[var(--nx-border)] bg-[var(--nx-surface-elevated)] px-2.5 py-2 font-mono text-xs text-[var(--nx-text)]"
                />
              </div>

              <div className="grid grid-cols-2 gap-2">
                <label className="inline-flex cursor-pointer items-center justify-center gap-1.5 rounded-lg border border-[var(--nx-border)] bg-white/[0.03] px-3 py-2 text-xs text-[var(--nx-text)] hover:border-[var(--nx-accent)]">
                  <Upload className="h-3.5 w-3.5 text-[var(--nx-accent)]" />
                  <span>{musAudioUrl ? (lang === 'mn' ? 'Аудио бэлэн' : 'Audio Ready') : lang === 'mn' ? 'Аудио хуулах' : 'Upload Audio'}</span>
                  <input
                    type="file"
                    accept=".mp3,.wav,.ogg,.m4a,.flac,audio/*"
                    className="hidden"
                    disabled={!hasPerm('can_manage_music') || uploadingAsset}
                    onChange={(e) => {
                      const f = e.target.files?.[0];
                      if (f) handleUploadAssetFile(f, 'audio', (url) => setMusAudioUrl(url));
                    }}
                  />
                </label>

                <label className="inline-flex cursor-pointer items-center justify-center gap-1.5 rounded-lg border border-[var(--nx-border)] bg-white/[0.03] px-3 py-2 text-xs text-[var(--nx-text)] hover:border-[var(--nx-accent)]">
                  <Upload className="h-3.5 w-3.5 text-[#F2CB7B]" />
                  <span>{musArtworkUrl ? (lang === 'mn' ? 'Хавтас бэлэн' : 'Cover Ready') : lang === 'mn' ? 'Хавтас зураг' : 'Cover Art'}</span>
                  <input
                    type="file"
                    accept="image/png,image/webp,image/jpeg"
                    className="hidden"
                    disabled={!hasPerm('can_manage_music') || uploadingAsset}
                    onChange={(e) => {
                      const f = e.target.files?.[0];
                      if (f) handleUploadAssetFile(f, 'image', (url) => setMusArtworkUrl(url));
                    }}
                  />
                </label>
              </div>

              {musAudioUrl && (
                <div className="truncate rounded-lg border border-[var(--nx-border)] bg-black/30 px-2.5 py-1.5 font-mono text-[10px] text-[#59D98E]">
                  {musAudioUrl}
                </div>
              )}

              <MagneticButton type="submit" disabled={!hasPerm('can_manage_music')} className="w-full rounded-xl py-2.5 text-xs">
                <Plus className="h-3.5 w-3.5" />
                <span>{lang === 'mn' ? 'Хөгжим нийтлэх' : 'Publish Track'}</span>
              </MagneticButton>
            </form>
          </InteractiveCard>

          <div className="lg:col-span-7 space-y-3">
            <div className="flex items-center justify-between">
              <h3 className="font-display text-sm font-bold text-[var(--nx-text)]">
                {lang === 'mn' ? `Платформын анхдагч дуунууд (${data.musicTracks.length})` : `Server Default Soundtrack (${data.musicTracks.length})`}
              </h3>
              <MagneticButton
                type="button"
                variant="secondary"
                disabled={!hasPerm('can_manage_music')}
                onClick={handleRestoreMusicDefaults}
                className="rounded-lg px-3 py-1.5 text-xs"
              >
                <RotateCcw className="h-3.5 w-3.5" />
                <span>{lang === 'mn' ? 'Анхдагч сэргээх' : 'Restore Defaults'}</span>
              </MagneticButton>
            </div>

            {data.musicTracks.map((trk, idx) => (
              <InteractiveCard key={trk.id} tilt={false} className="p-3 flex items-center justify-between gap-3 text-xs">
                <div className="flex items-center gap-3 min-w-0">
                  {trk.artworkUrl ? (
                    <img src={trk.artworkUrl} alt={trk.title} className="h-10 w-10 rounded-lg object-cover shrink-0" />
                  ) : (
                    <div className="flex h-10 w-10 items-center justify-center rounded-lg bg-white/[0.06] text-[var(--nx-accent)] shrink-0">
                      <Music2 className="h-4 w-4" />
                    </div>
                  )}
                  <div className="min-w-0">
                    <div className="truncate font-semibold text-sm text-[var(--nx-text)]">{trk.title}</div>
                    <div className="truncate font-mono text-[11px] text-[var(--nx-muted)]">
                      {trk.artist} · {Math.round(trk.durationSec)}s
                    </div>
                  </div>
                </div>
                <div className="flex items-center gap-1 shrink-0">
                  <button
                    type="button"
                    disabled={!hasPerm('can_manage_music') || idx === 0}
                    onClick={() => handleMoveMusicTrack(idx, -1)}
                    className="rounded-lg border border-[var(--nx-border)] p-1.5 text-[var(--nx-muted)] hover:text-[var(--nx-text)] disabled:opacity-30"
                  >
                    <ArrowUp className="h-3.5 w-3.5" />
                  </button>
                  <button
                    type="button"
                    disabled={!hasPerm('can_manage_music') || idx === data.musicTracks.length - 1}
                    onClick={() => handleMoveMusicTrack(idx, 1)}
                    className="rounded-lg border border-[var(--nx-border)] p-1.5 text-[var(--nx-muted)] hover:text-[var(--nx-text)] disabled:opacity-30"
                  >
                    <ArrowDown className="h-3.5 w-3.5" />
                  </button>
                  <button
                    type="button"
                    disabled={!hasPerm('can_manage_music')}
                    onClick={() => handleDeleteMusicTrack(trk.id)}
                    className="rounded-lg border border-[var(--nx-border)] p-1.5 text-rose-400 hover:bg-rose-500/10 disabled:opacity-30"
                  >
                    <Trash2 className="h-3.5 w-3.5" />
                  </button>
                </div>
              </InteractiveCard>
            ))}
          </div>
        </div>
      )}

      {tab === 'servers' && (
        <div className="grid grid-cols-1 lg:grid-cols-12 gap-6">
          <InteractiveCard tilt={false} className="lg:col-span-5 p-5 h-fit">
            <form onSubmit={handleAddServer} className="space-y-3">
              <h2 className="font-display text-base font-bold text-[var(--nx-text)]">
                {lang === 'mn' ? 'Шинэ CS2 сервер нэмэх' : 'Register CS2 Server'}
              </h2>
              <input
                required
                minLength={3}
                value={srvName}
                onChange={(e) => setSrvName(e.target.value)}
                placeholder={lang === 'mn' ? 'Серверийн нэр' : 'Server Display Name'}
                className="w-full rounded-lg border border-[var(--nx-border)] bg-[var(--nx-surface-elevated)] px-3 py-2 text-sm text-[var(--nx-text)] focus:border-[var(--nx-accent)] focus:outline-none"
              />
              <div className="grid grid-cols-2 gap-2">
                <select
                  value={srvMode}
                  onChange={(e) => setSrvMode(e.target.value)}
                  className="rounded-lg border border-[var(--nx-border)] bg-[var(--nx-surface-elevated)] px-3 py-2 text-sm text-[var(--nx-text)]"
                >
                  <option value="Competitive 5v5">Competitive 5v5</option>
                  <option value="Retake">Retake</option>
                  <option value="Deathmatch">Deathmatch</option>
                  <option value="Casual">Casual</option>
                  <option value="Surf">Surf</option>
                  <option value="KZ">KZ</option>
                  <option value="Duel 1v1">Duel 1v1</option>
                </select>
                <input
                  required
                  value={srvMap}
                  onChange={(e) => setSrvMap(e.target.value)}
                  placeholder="de_mirage"
                  className="rounded-lg border border-[var(--nx-border)] bg-[var(--nx-surface-elevated)] px-3 py-2 font-mono text-sm text-[var(--nx-text)]"
                />
              </div>
              <div className="grid grid-cols-3 gap-2">
                <input
                  required
                  value={srvHost}
                  onChange={(e) => setSrvHost(e.target.value)}
                  placeholder="IP Host"
                  className="col-span-2 rounded-lg border border-[var(--nx-border)] bg-[var(--nx-surface-elevated)] px-3 py-2 font-mono text-sm text-[var(--nx-text)]"
                />
                <input
                  required
                  type="number"
                  value={srvPort}
                  onChange={(e) => setSrvPort(Number(e.target.value))}
                  className="rounded-lg border border-[var(--nx-border)] bg-[var(--nx-surface-elevated)] px-3 py-2 font-mono text-sm text-[var(--nx-text)]"
                />
              </div>
              <input
                type="number"
                min={2}
                max={64}
                value={srvMaxPlayers}
                onChange={(e) => setSrvMaxPlayers(Number(e.target.value))}
                className="w-full rounded-lg border border-[var(--nx-border)] bg-[var(--nx-surface-elevated)] px-3 py-2 font-mono text-sm text-[var(--nx-text)]"
              />
              <MagneticButton
                type="submit"
                disabled={userRank < ROLE_RANK.Administrator}
                className="w-full rounded-xl py-2.5 text-xs"
              >
                {lang === 'mn' ? 'Сервер нэмэх' : 'Add Server (Administrator+)'}
              </MagneticButton>
            </form>
          </InteractiveCard>

          <div className="lg:col-span-7 space-y-2.5">
            {servers.map((s, idx) => (
              <InteractiveCard
                key={s.id}
                delay={Math.min(idx * 0.03, 0.2)}
                tilt={false}
                className="p-3.5 flex items-center justify-between text-xs"
              >
                <div>
                  <div className="font-semibold text-sm text-[var(--nx-text)]">{s.name}</div>
                  <div className="font-mono text-[var(--nx-muted)]">
                    {s.host}:{s.port} · {s.mode} · {s.map}
                  </div>
                </div>
                <span className="font-mono text-[#F2CB7B] tabular-nums">
                  {s.playersOnline}/{s.maxPlayers} · {s.status}
                </span>
              </InteractiveCard>
            ))}
          </div>
        </div>
      )}

      {data && tab === 'moderation' && (
        <div className="grid grid-cols-1 lg:grid-cols-12 gap-6">
          <InteractiveCard tilt={false} className="lg:col-span-5 p-5 h-fit">
            <form onSubmit={handleIssueModeration} className="space-y-3">
              <h2 className="font-display text-base font-bold text-[var(--nx-text)]">
                {lang === 'mn' ? 'Хориг / Дуу хаалт олгох' : 'Issue Ban or Mute'}
              </h2>
              <input
                required
                minLength={2}
                value={modTarget}
                onChange={(e) => setModTarget(e.target.value)}
                placeholder={lang === 'mn' ? 'Тоглогчийн нэр' : 'Target Name'}
                className="w-full rounded-lg border border-[var(--nx-border)] bg-[var(--nx-surface-elevated)] px-3 py-2 text-sm text-[var(--nx-text)]"
              />
              <input
                value={modSteamId}
                onChange={(e) => setModSteamId(e.target.value)}
                placeholder="SteamID64 (optional)"
                className="w-full rounded-lg border border-[var(--nx-border)] bg-[var(--nx-surface-elevated)] px-3 py-2 font-mono text-sm text-[var(--nx-text)]"
              />
              <div className="grid grid-cols-2 gap-2">
                <select
                  value={modType}
                  onChange={(e) => setModType(e.target.value as 'ban' | 'mute')}
                  className="rounded-lg border border-[var(--nx-border)] bg-[var(--nx-surface-elevated)] px-3 py-2 text-sm text-[var(--nx-text)]"
                >
                  <option value="ban">Ban</option>
                  <option value="mute">Mute</option>
                </select>
                <input
                  required
                  value={modDuration}
                  onChange={(e) => setModDuration(e.target.value)}
                  placeholder="7 Days"
                  className="rounded-lg border border-[var(--nx-border)] bg-[var(--nx-surface-elevated)] px-3 py-2 text-sm text-[var(--nx-text)]"
                />
              </div>
              <input
                required
                minLength={3}
                value={modReason}
                onChange={(e) => setModReason(e.target.value)}
                placeholder={lang === 'mn' ? 'Шалтгаан' : 'Reason'}
                className="w-full rounded-lg border border-[var(--nx-border)] bg-[var(--nx-surface-elevated)] px-3 py-2 text-sm text-[var(--nx-text)]"
              />
              <MagneticButton
                type="submit"
                variant="danger"
                disabled={userRank < ROLE_RANK.Moderator}
                className="w-full rounded-xl py-2.5 text-xs"
              >
                {lang === 'mn' ? 'Шийтгэл бүртгэх' : 'Record Moderation Action (Moderator+)'}
              </MagneticButton>
            </form>
          </InteractiveCard>

          <div className="lg:col-span-7 space-y-4">
            <InteractiveCard tilt={false} className="p-4 space-y-2">
              <h3 className="font-display text-sm font-bold text-[var(--nx-text)]">
                {lang === 'mn' ? `Ирсэн мэдэгдлүүд (${data.reports.length})` : `Player Reports (${data.reports.length})`}
              </h3>
              {data.reports.length === 0 ? (
                <p className="text-xs text-[var(--nx-muted)]">{lang === 'mn' ? 'Мэдэгдэл алга.' : 'No reports.'}</p>
              ) : (
                data.reports.map((rep) => (
                  <div key={rep.id} className="border-t border-[var(--nx-border)] pt-2 text-xs space-y-0.5">
                    <div className="flex justify-between font-semibold text-[var(--nx-text)]">
                      <span>{rep.target_name}</span>
                      <span className="text-[#F2CB7B]">{rep.reason}</span>
                    </div>
                    <p className="text-[var(--nx-muted)]">{rep.details}</p>
                  </div>
                ))
              )}
            </InteractiveCard>

            <InteractiveCard tilt={false} className="p-4 space-y-2">
              <h3 className="font-display text-sm font-bold text-[var(--nx-text)]">
                {lang === 'mn' ? `Давж заалдах хүсэлтүүд (${data.appeals.length})` : `Appeals (${data.appeals.length})`}
              </h3>
              {data.appeals.length === 0 ? (
                <p className="text-xs text-[var(--nx-muted)]">{lang === 'mn' ? 'Хүсэлт алга.' : 'No appeals.'}</p>
              ) : (
                data.appeals.map((ap) => (
                  <div key={ap.id} className="border-t border-[var(--nx-border)] pt-2 text-xs space-y-0.5">
                    <div className="flex justify-between font-mono text-[var(--nx-muted)]">
                      <span>{ap.user_id}</span>
                      <span>{ap.status}</span>
                    </div>
                    <p className="text-[var(--nx-text)]">{ap.statement}</p>
                  </div>
                ))
              )}
            </InteractiveCard>
          </div>
        </div>
      )}

      {tab === 'news' && (
        <InteractiveCard tilt={false} className="max-w-2xl p-6">
          <form onSubmit={handleCreateArticle} className="space-y-4">
            <h2 className="font-display text-base font-bold text-[var(--nx-text)]">
              {lang === 'mn' ? 'Мэдээ, шинэчлэлт нийтлэх' : 'Publish Community Article'}
            </h2>
            <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
              <input
                required
                minLength={3}
                value={artTitleMn}
                onChange={(e) => setArtTitleMn(e.target.value)}
                placeholder="Монгол гарчиг"
                className="rounded-lg border border-[var(--nx-border)] bg-[var(--nx-surface-elevated)] px-3 py-2 text-sm text-[var(--nx-text)]"
              />
              <input
                required
                minLength={3}
                value={artTitle}
                onChange={(e) => setArtTitle(e.target.value)}
                placeholder="English Title"
                className="rounded-lg border border-[var(--nx-border)] bg-[var(--nx-surface-elevated)] px-3 py-2 text-sm text-[var(--nx-text)]"
              />
            </div>
            <select
              value={artCategory}
              onChange={(e) => setArtCategory(e.target.value as typeof artCategory)}
              className="w-full rounded-lg border border-[var(--nx-border)] bg-[var(--nx-surface-elevated)] px-3 py-2 text-sm text-[var(--nx-text)]"
            >
              <option value="News">News</option>
              <option value="Patch Notes">Patch Notes</option>
              <option value="Tournament">Tournament</option>
              <option value="Announcement">Announcement</option>
            </select>
            <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
              <input
                required
                minLength={5}
                value={artSummaryMn}
                onChange={(e) => setArtSummaryMn(e.target.value)}
                placeholder="Монгол товч тайлбар"
                className="rounded-lg border border-[var(--nx-border)] bg-[var(--nx-surface-elevated)] px-3 py-2 text-sm text-[var(--nx-text)]"
              />
              <input
                required
                minLength={5}
                value={artSummary}
                onChange={(e) => setArtSummary(e.target.value)}
                placeholder="English Summary"
                className="rounded-lg border border-[var(--nx-border)] bg-[var(--nx-surface-elevated)] px-3 py-2 text-sm text-[var(--nx-text)]"
              />
            </div>
            <textarea
              required
              minLength={5}
              rows={4}
              value={artContent}
              onChange={(e) => setArtContent(e.target.value)}
              placeholder={lang === 'mn' ? 'Нийтлэлийн дэлгэрэнгүй агуулга...' : 'Full article body...'}
              className="w-full rounded-lg border border-[var(--nx-border)] bg-[var(--nx-surface-elevated)] p-3 text-sm text-[var(--nx-text)]"
            />
            <MagneticButton
              type="submit"
              disabled={userRank < ROLE_RANK.Moderator}
              className="rounded-xl px-5 py-2.5 text-xs"
            >
              {lang === 'mn' ? 'Нийтлэх' : 'Publish Article'}
            </MagneticButton>
          </form>
        </InteractiveCard>
      )}

      {tab === 'v6' && (
        <div className="space-y-6">
          <div className="flex items-center justify-between">
            <h2 className="font-display text-lg font-bold text-[var(--nx-text)]">
              {lang === 'mn' ? 'V6 Бодит Цагийн Экосистем Удирдлага' : 'V6 Real-Time Ecosystem Operations'}
            </h2>
            <MagneticButton variant="secondary" onClick={loadV6Overview} className="rounded-lg px-3 py-1.5 text-xs">
              <RefreshCw className="h-3.5 w-3.5" />
              <span>{lang === 'mn' ? 'Шинэчлэх' : 'Refresh'}</span>
            </MagneticButton>
          </div>

          {v6Data ? (
            <>
              <div className="grid grid-cols-2 sm:grid-cols-5 gap-3">
                {[
                  { label: 'WebSocket Clients', val: v6Data.realtimeHealth.activeWebSockets },
                  { label: 'Connected Users', val: v6Data.realtimeHealth.authenticatedUsersConnected },
                  { label: 'Scope Rooms', val: v6Data.realtimeHealth.activeScopeRooms },
                  { label: 'Event Seq', val: v6Data.realtimeHealth.latestEventSeq },
                  { label: 'Active Parties', val: v6Data.parties.length },
                ].map((m) => (
                  <InteractiveCard key={m.label} tilt={false} className="p-3.5">
                    <div className="text-[11px] text-[var(--nx-muted)]">{m.label}</div>
                    <div className="mt-1 font-mono text-xl font-bold text-[var(--nx-accent)] tabular-nums">{m.val}</div>
                  </InteractiveCard>
                ))}
              </div>

              <div className="grid grid-cols-1 lg:grid-cols-2 gap-6">
                {/* Channel Manager */}
                <InteractiveCard tilt={false} className="p-5 space-y-4">
                  <div className="flex items-center gap-2">
                    <Hash className="h-4 w-4 text-[var(--nx-accent)]" />
                    <h3 className="font-display text-sm font-bold text-[var(--nx-text)]">
                      {lang === 'mn' ? 'Олон Нийтийн Суваг Удирдлага' : 'Chat Channels & Slow Mode'}
                    </h3>
                  </div>

                  <form
                    onSubmit={async (e) => {
                      e.preventDefault();
                      try {
                        await apiFetch('/api/admin/channels', {
                          method: 'POST',
                          body: JSON.stringify({ slug: chSlug, name: chName, nameMn: chNameMn || chName, slowModeSec: Number(chSlowMode) }),
                        });
                        setChSlug('');
                        setChName('');
                        setChNameMn('');
                        setChSlowMode(0);
                        await loadV6Overview();
                        showToast(lang === 'mn' ? 'Шинэ суваг нэмэгдлээ' : 'Channel created');
                      } catch (err) {
                        showToast((err as Error).message);
                      }
                    }}
                    className="grid grid-cols-2 sm:grid-cols-4 gap-2"
                  >
                    <input
                      required
                      value={chSlug}
                      onChange={(e) => setChSlug(e.target.value.toLowerCase().replace(/[^a-z0-9-]/g, ''))}
                      placeholder="slug (scrims)"
                      className="rounded-lg border border-[var(--nx-border)] bg-[var(--nx-surface-elevated)] px-2.5 py-1.5 text-xs text-white"
                    />
                    <input
                      required
                      value={chName}
                      onChange={(e) => setChName(e.target.value)}
                      placeholder="Channel EN"
                      className="rounded-lg border border-[var(--nx-border)] bg-[var(--nx-surface-elevated)] px-2.5 py-1.5 text-xs text-white"
                    />
                    <input
                      value={chNameMn}
                      onChange={(e) => setChNameMn(e.target.value)}
                      placeholder="Суваг MN"
                      className="rounded-lg border border-[var(--nx-border)] bg-[var(--nx-surface-elevated)] px-2.5 py-1.5 text-xs text-white"
                    />
                    <MagneticButton type="submit" disabled={userRank < ROLE_RANK.Administrator} className="rounded-lg px-3 py-1.5 text-xs">
                      <Plus className="h-3.5 w-3.5" />
                      <span>{lang === 'mn' ? 'Нэмэх' : 'Add'}</span>
                    </MagneticButton>
                  </form>

                  <div className="max-h-60 overflow-y-auto divide-y divide-[var(--nx-border)] text-xs">
                    {v6Data.channels.map((ch) => (
                      <div key={ch.id} className="flex items-center justify-between gap-2 py-2">
                        <div className="min-w-0">
                          <div className="font-semibold text-[var(--nx-text)]">#{ch.slug} · {ch.name}</div>
                          <div className="text-[10px] text-[var(--nx-muted)]">{ch.category} · slow {ch.slow_mode_sec}s</div>
                        </div>
                        <div className="flex items-center gap-1.5 shrink-0">
                          <button
                            type="button"
                            onClick={async () => {
                              await apiFetch(`/api/admin/channels/${ch.id}`, {
                                method: 'PATCH',
                                body: JSON.stringify({ slowModeSec: ch.slow_mode_sec > 0 ? 0 : 10 }),
                              });
                              await loadV6Overview();
                            }}
                            className="rounded border border-[var(--nx-border)] px-2 py-1 text-[10px] text-[var(--nx-text)] hover:border-[var(--nx-accent)]"
                          >
                            {ch.slow_mode_sec > 0 ? 'Clear Slow' : '10s Slow'}
                          </button>
                          <button
                            type="button"
                            onClick={async () => {
                              await apiFetch(`/api/admin/channels/${ch.id}`, {
                                method: 'PATCH',
                                body: JSON.stringify({ isArchived: !ch.is_archived }),
                              });
                              await loadV6Overview();
                            }}
                            className={`rounded border px-2 py-1 text-[10px] ${
                              ch.is_archived ? 'border-rose-400/40 text-rose-400' : 'border-[var(--nx-border)] text-[var(--nx-muted)]'
                            }`}
                          >
                            {ch.is_archived ? 'Archived' : 'Archive'}
                          </button>
                        </div>
                      </div>
                    ))}
                  </div>
                </InteractiveCard>

                {/* Chat Reports & Mutes */}
                <InteractiveCard tilt={false} className="p-5 space-y-4">
                  <div className="flex items-center gap-2">
                    <ShieldAlert className="h-4 w-4 text-rose-400" />
                    <h3 className="font-display text-sm font-bold text-[var(--nx-text)]">
                      {lang === 'mn' ? 'Чатын Гомдол ба Дуу Хаалт' : 'Chat Moderation & Mutes'}
                    </h3>
                  </div>

                  <form
                    onSubmit={async (e) => {
                      e.preventDefault();
                      try {
                        await apiFetch('/api/admin/chat/mute', {
                          method: 'POST',
                          body: JSON.stringify({ userId: muteUserId, reason: muteReason, durationMinutes: Number(muteMinutes) }),
                        });
                        setMuteUserId('');
                        setMuteReason('');
                        await loadV6Overview();
                        showToast(lang === 'mn' ? 'Чат хаагдлаа' : 'Chat mute applied');
                      } catch (err) {
                        showToast((err as Error).message);
                      }
                    }}
                    className="grid grid-cols-2 sm:grid-cols-4 gap-2"
                  >
                    <input
                      required
                      value={muteUserId}
                      onChange={(e) => setMuteUserId(e.target.value)}
                      placeholder="User ID"
                      className="rounded-lg border border-[var(--nx-border)] bg-[var(--nx-surface-elevated)] px-2.5 py-1.5 font-mono text-xs text-white"
                    />
                    <input
                      required
                      value={muteReason}
                      onChange={(e) => setMuteReason(e.target.value)}
                      placeholder="Reason"
                      className="rounded-lg border border-[var(--nx-border)] bg-[var(--nx-surface-elevated)] px-2.5 py-1.5 text-xs text-white"
                    />
                    <input
                      type="number"
                      min={1}
                      max={43200}
                      value={muteMinutes}
                      onChange={(e) => setMuteMinutes(Number(e.target.value))}
                      placeholder="Min"
                      className="rounded-lg border border-[var(--nx-border)] bg-[var(--nx-surface-elevated)] px-2.5 py-1.5 font-mono text-xs text-white"
                    />
                    <MagneticButton type="submit" variant="danger" disabled={userRank < ROLE_RANK.Moderator} className="rounded-lg px-3 py-1.5 text-xs">
                      Mute
                    </MagneticButton>
                  </form>

                  <div className="space-y-2 max-h-36 overflow-y-auto text-xs">
                    {v6Data.chatMutes.map((cm) => (
                      <div key={cm.user_id} className="flex items-center justify-between rounded-lg border border-[var(--nx-border)] px-3 py-1.5">
                        <span className="text-[var(--nx-text)]">{cm.display_name} · {cm.reason}</span>
                        <button
                          type="button"
                          onClick={async () => {
                            await apiFetch(`/api/admin/chat/mute/${cm.user_id}`, { method: 'DELETE' });
                            await loadV6Overview();
                          }}
                          className="text-[#59D98E] hover:underline"
                        >
                          Unmute
                        </button>
                      </div>
                    ))}
                  </div>

                  <div className="space-y-1.5 max-h-40 overflow-y-auto text-xs border-t border-[var(--nx-border)] pt-2">
                    {v6Data.messageReports.length === 0 ? (
                      <p className="text-[var(--nx-muted)]">{lang === 'mn' ? 'Чатын гомдол алга.' : 'No message reports.'}</p>
                    ) : (
                      v6Data.messageReports.map((rep) => (
                        <div key={rep.id} className="flex items-center justify-between gap-2 py-1">
                          <span className="truncate text-[var(--nx-text)]">
                            {rep.target_name || rep.message_id} — {rep.reason} ({rep.status})
                          </span>
                          {rep.status === 'open' && (
                            <div className="flex gap-1 shrink-0">
                              <button
                                type="button"
                                onClick={async () => {
                                  await apiFetch(`/api/admin/chat/reports/${rep.id}`, { method: 'PATCH', body: JSON.stringify({ status: 'resolved' }) });
                                  await loadV6Overview();
                                }}
                                className="rounded border border-[#59D98E]/40 px-2 py-0.5 text-[10px] text-[#59D98E]"
                              >
                                Resolve
                              </button>
                              <button
                                type="button"
                                onClick={async () => {
                                  await apiFetch(`/api/admin/chat/reports/${rep.id}`, { method: 'PATCH', body: JSON.stringify({ status: 'dismissed' }) });
                                  await loadV6Overview();
                                }}
                                className="rounded border border-[var(--nx-border)] px-2 py-0.5 text-[10px] text-[var(--nx-muted)]"
                              >
                                Dismiss
                              </button>
                            </div>
                          )}
                        </div>
                      ))
                    )}
                  </div>
                </InteractiveCard>

                {/* Matchmaking Queues & Active Lobbies */}
                <InteractiveCard tilt={false} className="p-5 space-y-3">
                  <div className="flex items-center gap-2">
                    <Swords className="h-4 w-4 text-[var(--nx-accent)]" />
                    <h3 className="font-display text-sm font-bold text-[var(--nx-text)]">
                      {lang === 'mn' ? 'Matchmaking Дараалал ба Лобби' : 'Matchmaking Queues & Active Lobbies'}
                    </h3>
                  </div>
                  <div className="space-y-2 text-xs">
                    {v6Data.queues.map((q) => (
                      <div key={q.id} className="flex items-center justify-between rounded-lg border border-[var(--nx-border)] px-3 py-2">
                        <div>
                          <div className="font-semibold text-[var(--nx-text)]">{q.name} ({q.team_size}v{q.team_size})</div>
                          <div className="font-mono text-[10px] text-[var(--nx-muted)]">{q.queued_count} queued · Min ELO {q.min_elo}</div>
                        </div>
                        <button
                          type="button"
                          disabled={userRank < ROLE_RANK.Administrator}
                          onClick={async () => {
                            await apiFetch(`/api/admin/matchmaking/queues/${q.id}`, {
                              method: 'PATCH',
                              body: JSON.stringify({ isEnabled: !q.is_enabled }),
                            });
                            await loadV6Overview();
                          }}
                          className={`rounded-lg border px-2.5 py-1 text-[11px] font-medium ${
                            q.is_enabled ? 'border-[#59D98E]/40 text-[#59D98E]' : 'border-rose-400/40 text-rose-400'
                          }`}
                        >
                          {q.is_enabled ? 'Enabled' : 'Disabled'}
                        </button>
                      </div>
                    ))}
                  </div>
                  {v6Data.activeLobbies.length > 0 && (
                    <div className="border-t border-[var(--nx-border)] pt-2 text-xs space-y-1">
                      <div className="text-[11px] font-semibold text-[var(--nx-muted)]">Recent Lobbies</div>
                      {v6Data.activeLobbies.slice(0, 5).map((lb) => (
                        <div key={lb.id} className="flex justify-between font-mono text-[11px] text-[var(--nx-text)]">
                          <span>{lb.mode} · {lb.selected_map || 'Veto'}</span>
                          <span className="text-[var(--nx-accent)]">{lb.status} ({lb.player_count})</span>
                        </div>
                      ))}
                    </div>
                  )}
                </InteractiveCard>

                {/* Tournament Creator & Broadcast */}
                <InteractiveCard tilt={false} className="p-5 space-y-4">
                  <div className="flex items-center gap-2">
                    <Trophy className="h-4 w-4 text-[#F2CB7B]" />
                    <h3 className="font-display text-sm font-bold text-[var(--nx-text)]">
                      {lang === 'mn' ? 'Тэмцээн Үүсгэх' : 'Create Tournament Bracket'}
                    </h3>
                  </div>
                  <form
                    onSubmit={async (e) => {
                      e.preventDefault();
                      try {
                        await apiFetch('/api/tournaments', {
                          method: 'POST',
                          body: JSON.stringify({
                            title: tTitle,
                            titleMn: tTitleMn || tTitle,
                            teamSize: Number(tTeamSize),
                            maxTeams: Number(tMaxTeams),
                            rewardPointsPool: Number(tPrizePool),
                            startsAt: new Date(Date.now() + 86400000).toISOString(),
                          }),
                        });
                        setTTitle('');
                        setTTitleMn('');
                        showToast(lang === 'mn' ? 'Шинэ тэмцээн үүслээ' : 'Tournament created');
                      } catch (err) {
                        showToast((err as Error).message);
                      }
                    }}
                    className="space-y-2.5"
                  >
                    <div className="grid grid-cols-2 gap-2">
                      <input
                        required
                        value={tTitle}
                        onChange={(e) => setTTitle(e.target.value)}
                        placeholder="Tournament Title (EN)"
                        className="rounded-lg border border-[var(--nx-border)] bg-[var(--nx-surface-elevated)] px-2.5 py-1.5 text-xs text-white"
                      />
                      <input
                        value={tTitleMn}
                        onChange={(e) => setTTitleMn(e.target.value)}
                        placeholder="Тэмцээний нэр (MN)"
                        className="rounded-lg border border-[var(--nx-border)] bg-[var(--nx-surface-elevated)] px-2.5 py-1.5 text-xs text-white"
                      />
                    </div>
                    <div className="grid grid-cols-3 gap-2">
                      <select
                        value={tTeamSize}
                        onChange={(e) => setTTeamSize(Number(e.target.value))}
                        className="rounded-lg border border-[var(--nx-border)] bg-[var(--nx-surface-elevated)] px-2.5 py-1.5 text-xs text-white"
                      >
                        <option value={5}>5v5</option>
                        <option value={2}>2v2 Wingman</option>
                        <option value={1}>1v1 Duel</option>
                      </select>
                      <select
                        value={tMaxTeams}
                        onChange={(e) => setTMaxTeams(Number(e.target.value))}
                        className="rounded-lg border border-[var(--nx-border)] bg-[var(--nx-surface-elevated)] px-2.5 py-1.5 text-xs text-white"
                      >
                        <option value={4}>4 Teams</option>
                        <option value={8}>8 Teams</option>
                        <option value={16}>16 Teams</option>
                      </select>
                      <input
                        type="number"
                        min={0}
                        value={tPrizePool}
                        onChange={(e) => setTPrizePool(Number(e.target.value))}
                        placeholder="NEX Pool"
                        className="rounded-lg border border-[var(--nx-border)] bg-[var(--nx-surface-elevated)] px-2.5 py-1.5 font-mono text-xs text-white"
                      />
                    </div>
                    <MagneticButton type="submit" disabled={!hasPerm('can_manage_tournaments') && userRank < ROLE_RANK.Administrator} className="w-full rounded-xl py-2 text-xs">
                      <Trophy className="h-3.5 w-3.5" />
                      <span>{lang === 'mn' ? 'Тэмцээн үүсгэх' : 'Publish Tournament'}</span>
                    </MagneticButton>
                  </form>

                  <form
                    onSubmit={async (e) => {
                      e.preventDefault();
                      try {
                        const res = await apiFetch<{ recipients: number }>('/api/admin/notifications/broadcast', {
                          method: 'POST',
                          body: JSON.stringify({ title: bcTitle, body: bcBody, category: 'system_alert' }),
                        });
                        setBcTitle('');
                        setBcBody('');
                        showToast(`Broadcast sent to ${res.recipients} players`);
                      } catch (err) {
                        showToast((err as Error).message);
                      }
                    }}
                    className="border-t border-[var(--nx-border)] pt-3 space-y-2"
                  >
                    <div className="flex items-center gap-2 text-xs font-semibold text-[var(--nx-text)]">
                      <Bell className="h-3.5 w-3.5 text-[var(--nx-accent)]" />
                      <span>{lang === 'mn' ? 'Системийн Нийтийн Мэдэгдэл' : 'Global Notification Broadcast'}</span>
                    </div>
                    <input
                      required
                      value={bcTitle}
                      onChange={(e) => setBcTitle(e.target.value)}
                      placeholder="Broadcast title"
                      className="w-full rounded-lg border border-[var(--nx-border)] bg-[var(--nx-surface-elevated)] px-2.5 py-1.5 text-xs text-white"
                    />
                    <input
                      required
                      value={bcBody}
                      onChange={(e) => setBcBody(e.target.value)}
                      placeholder="Message to all active players"
                      className="w-full rounded-lg border border-[var(--nx-border)] bg-[var(--nx-surface-elevated)] px-2.5 py-1.5 text-xs text-white"
                    />
                    <MagneticButton type="submit" variant="secondary" disabled={userRank < ROLE_RANK.Administrator} className="rounded-lg px-3 py-1.5 text-xs">
                      {lang === 'mn' ? 'Бүх хэрэглэгч рүү илгээх' : 'Send Broadcast'}
                    </MagneticButton>
                  </form>
                </InteractiveCard>
              </div>

              {/* Discord Role Sync Rules */}
              <InteractiveCard tilt={false} className="p-5 space-y-3">
                <h3 className="font-display text-sm font-bold text-[var(--nx-text)]">
                  {lang === 'mn' ? 'Discord Роль Синк Дүрмүүд' : 'Discord Role Sync Rules'}
                </h3>
                <form
                  onSubmit={async (e) => {
                    e.preventDefault();
                    try {
                      await apiFetch('/api/admin/discord/rules', {
                        method: 'POST',
                        body: JSON.stringify({ ruleType: dsRuleType, nexoraKey: dsKey, discordRoleName: dsRoleName }),
                      });
                      setDsKey('');
                      setDsRoleName('');
                      await loadV6Overview();
                      showToast(lang === 'mn' ? 'Дүрэм нэмэгдлээ' : 'Discord sync rule saved');
                    } catch (err) {
                      showToast((err as Error).message);
                    }
                  }}
                  className="grid grid-cols-1 sm:grid-cols-4 gap-2"
                >
                  <select
                    value={dsRuleType}
                    onChange={(e) => setDsRuleType(e.target.value as typeof dsRuleType)}
                    className="rounded-lg border border-[var(--nx-border)] bg-[var(--nx-surface-elevated)] px-2.5 py-1.5 text-xs text-white"
                  >
                    <option value="rank_role">rank_role</option>
                    <option value="vip_role">vip_role</option>
                    <option value="clan_sync">clan_sync</option>
                    <option value="match_feed">match_feed</option>
                  </select>
                  <input
                    required
                    value={dsKey}
                    onChange={(e) => setDsKey(e.target.value)}
                    placeholder="NEXORA key (e.g. Master)"
                    className="rounded-lg border border-[var(--nx-border)] bg-[var(--nx-surface-elevated)] px-2.5 py-1.5 text-xs text-white"
                  />
                  <input
                    required
                    value={dsRoleName}
                    onChange={(e) => setDsRoleName(e.target.value)}
                    placeholder="@DiscordRole"
                    className="rounded-lg border border-[var(--nx-border)] bg-[var(--nx-surface-elevated)] px-2.5 py-1.5 text-xs text-white"
                  />
                  <MagneticButton type="submit" disabled={userRank < ROLE_RANK.Administrator} className="rounded-lg px-3 py-1.5 text-xs">
                    Add Rule
                  </MagneticButton>
                </form>
                <div className="divide-y divide-[var(--nx-border)] text-xs">
                  {v6Data.discordRules.map((dr) => (
                    <div key={dr.id} className="flex items-center justify-between py-2">
                      <span className="text-[var(--nx-text)]">
                        <span className="font-mono text-[var(--nx-accent)]">{dr.rule_type}</span> · {dr.nexora_key} → {dr.discord_role_name}
                      </span>
                      <button
                        type="button"
                        onClick={async () => {
                          await apiFetch(`/api/admin/discord/rules/${dr.id}`, { method: 'DELETE' });
                          await loadV6Overview();
                        }}
                        className="text-rose-400 hover:underline"
                      >
                        Remove
                      </button>
                    </div>
                  ))}
                </div>
              </InteractiveCard>
            </>
          ) : null}
        </div>
      )}

      {data && tab === 'audit' && (
        <InteractiveCard tilt={false} className="overflow-x-auto">
          <table className="w-full text-left text-xs">
            <thead className="border-b border-[var(--nx-border)] text-[var(--nx-muted)]">
              <tr>
                <th className="py-3 px-4">{lang === 'mn' ? 'Үйлдэл' : 'Action'}</th>
                <th className="py-3 px-3">{lang === 'mn' ? 'Админ' : 'Actor'}</th>
                <th className="py-3 px-3">{lang === 'mn' ? 'Бай' : 'Target'}</th>
                <th className="py-3 px-3">{lang === 'mn' ? 'Дэлгэрэнгүй' : 'Details'}</th>
                <th className="py-3 px-4">{lang === 'mn' ? 'Цаг (УБ)' : 'Timestamp'}</th>
              </tr>
            </thead>
            <tbody className="divide-y divide-[var(--nx-border)]">
              {data.auditLogs.map((log) => (
                <tr key={log.id} className="transition-colors hover:bg-white/[0.03]">
                  <td className="py-2.5 px-4 font-mono text-[var(--nx-accent)]">{log.action}</td>
                  <td className="py-2.5 px-3 font-semibold text-[var(--nx-text)]">{log.actor_name}</td>
                  <td className="py-2.5 px-3 font-mono text-[var(--nx-text)]">{log.target}</td>
                  <td className="py-2.5 px-3 text-[var(--nx-muted)]">{log.details}</td>
                  <td className="py-2.5 px-4 text-[var(--nx-muted)] tabular-nums">
                    {formatUlaanbaatarDate(log.created_at, lang)}
                  </td>
                </tr>
              ))}
            </tbody>
          </table>
        </InteractiveCard>
      )}
    </div>
  );
}
