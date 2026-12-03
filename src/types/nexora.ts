export type StaffRole =
  | 'Player'
  | 'Helper'
  | 'Moderator'
  | 'Senior Moderator'
  | 'Administrator'
  | 'Manager'
  | 'Owner';

export type Language = 'mn' | 'en';

export type ShaderMode =
  | 'silk'
  | 'carbon'
  | 'pearl'
  | 'aurora'
  | 'ember'
  | 'silk_pastel'
  | 'nebula'
  | 'lava'
  | 'lagoon'
  | 'eclipse'
  | 'bloodmoon'
  | 'glacier'
  | 'midnight'
  | 'cyberpunk'
  | 'emerald'
  | 'void'
  | 'galaxy'
  | 'titanium'
  | 'sakura'
  | 'solar';

export interface ThemeDefinition {
  id: string;
  name: string;
  nameMn: string;
  description: string;
  descriptionMn: string;
  shaderMode: ShaderMode;
  bgHex: string;
  surfaceHex: string;
  surface2Hex: string;
  accentHex: string;
  accent2Hex: string;
  textHex: string;
  mutedHex: string;
  colorA: [number, number, number];
  colorB: [number, number, number];
  colorC: [number, number, number];
  speedMult: number;
  ridgeSharpness: number;
  flowScale: number;
  particleDensity: number;
  isLight?: boolean;
  previewImage?: string;
}

export interface BackgroundSettings {
  animationEnabled: boolean;
  cursorReactive: boolean;
  particlesEnabled: boolean;
  performanceMode: boolean;
  fpsLimit: 30 | 60;
  speed: number;
  glowIntensity: number;
  brightness: number;
}

export interface RankDefinition {
  id: string;
  name: string;
  nameMn: string;
  minElo: number;
  color: string;
  secondaryColor: string;
  glowColor: string;
  iconKey: string;
  customIconUrl: string | null;
  tierOrder: number;
  animationTier: number;
}

export interface RankProgressInfo {
  currentRank: RankDefinition;
  nextRank: RankDefinition | null;
  eloToNext: number;
  progressPercent: number;
}

export type RolePermission =
  | 'can_admin_panel'
  | 'can_manage_ranks'
  | 'can_manage_roles'
  | 'can_manage_music'
  | 'can_manage_cosmetics'
  | 'can_manage_channels'
  | 'can_manage_tournaments'
  | 'can_adjust_elo'
  | 'can_moderate'
  | 'can_manage_servers'
  | 'can_publish_articles';

export interface CustomRoleDefinition {
  id: string;
  name: string;
  nameMn: string;
  slug: string;
  color: string;
  gradientTo: string | null;
  animatedGradient: boolean;
  iconKey: string;
  customIconUrl: string | null;
  priority: number;
  permissions: RolePermission[];
  isStaff: boolean;
  isSystem: boolean;
  createdAt: string;
}

export interface UserCustomRole {
  roleId: string;
  name: string;
  nameMn: string;
  slug: string;
  color: string;
  gradientTo: string | null;
  animatedGradient: boolean;
  iconKey: string;
  customIconUrl: string | null;
  priority: number;
  isStaff: boolean;
  expiresAt: string | null;
}

export interface EloHistoryEntry {
  id: string;
  userId: string;
  matchId: string | null;
  eloBefore: number;
  eloAfter: number;
  delta: number;
  rankBeforeId: string | null;
  rankBeforeName: string | null;
  rankAfterId: string | null;
  rankAfterName: string | null;
  reason: string;
  seasonId: string | null;
  actorId: string | null;
  createdAt: string;
}

export interface RankUpEvent {
  userId: string;
  displayName: string;
  oldRank: RankDefinition;
  newRank: RankDefinition;
  oldElo: number;
  newElo: number;
  delta: number;
  isPreview?: boolean;
}

export interface MusicTrack {
  id: string;
  title: string;
  artist: string;
  durationSec: number;
  audioUrl: string;
  artworkUrl: string | null;
  isDefault: boolean;
  isLocal?: boolean;
  sortOrder?: number;
}

export interface MusicPlaylist {
  id: string;
  name: string;
  trackIds: string[];
  isDefault?: boolean;
}

export interface MusicSettings {
  volume: number;
  muted: boolean;
  permanentlyDisabled: boolean;
  shuffle: boolean;
  repeat: 'off' | 'all' | 'one';
  activePlaylistId: string;
  defaultPlaylistId: string;
  lastTrackId: string | null;
  lastPositionSec: number;
}

export type AnimatedAvatarFrameId =
  | 'default'
  | 'obsidian'
  | 'electric-blue'
  | 'purple-lightning'
  | 'golden-emperor'
  | 'liquid-chrome'
  | 'crimson-flame'
  | 'black-diamond'
  | 'cyberpunk'
  | 'aurora'
  | 'galaxy'
  | 'emerald'
  | 'sakura'
  | 'titanium'
  | 'glitch'
  | 'nexora-legend';

export type ProfileCardStyle = 'obsidian-glass' | 'carbon-weave' | 'royal-gold' | 'stealth-minimal';

export type UsernameGradientId =
  | 'none'
  | 'obsidian-silver'
  | 'electric-cyan'
  | 'imperial-gold'
  | 'aurora-emerald'
  | 'cyber-magenta'
  | 'crimson-ember';

export interface SocialLinks {
  steam?: string;
  discord?: string;
  twitch?: string;
  youtube?: string;
  x?: string;
  faceit?: string;
}

export interface NotificationPrefs {
  matchResults: boolean;
  rankPromotions: boolean;
  clanWars: boolean;
  rewardDrops: boolean;
  friendActivity: boolean;
  systemAlerts: boolean;
  chatMentions?: boolean;
  directMessages?: boolean;
  partyInvites?: boolean;
  matchFound?: boolean;
  tournamentUpdates?: boolean;
  moderationNotices?: boolean;
}

export interface UserProfile {
  id: string;
  steamId64: string | null;
  username: string;
  displayName: string;
  avatarUrl: string;
  bannerUrl: string | null;
  accentColor: string;
  avatarFrame: AnimatedAvatarFrameId | string;
  bio: string;
  socialLinks: SocialLinks;
  usernameGradient: UsernameGradientId | string;
  usernameColor: string;
  profileCardStyle: ProfileCardStyle | string;
  featuredAchievementIds: string[];
  featuredCosmeticIds: string[];
  featuredBadges: string[];
  profileBgSpeed: number;
  profileGlowIntensity: number;
  notificationPrefs: NotificationPrefs;
  role: StaffRole;
  level: number;
  elo: number;
  peakElo: number;
  seasonalElo: number;
  placementMatchesPlayed: number;
  seasonWins: number;
  seasonLosses: number;
  division: string;
  rank?: RankDefinition;
  nextRank?: RankDefinition | null;
  peakRank?: RankDefinition;
  customRoles?: UserCustomRole[];
  permissions?: RolePermission[];
  nexPoints: number;
  vipTier: string | null;
  discordId: string | null;
  discordUsername: string | null;
  clanId: string | null;
  clanTag: string | null;
  clanName: string | null;
  privacyProfilePublic: boolean;
  dmPrivacy?: 'everyone' | 'friends' | 'nobody';
  friendRequestPrivacy?: 'everyone' | 'nobody';
  presencePrivacy?: 'everyone' | 'friends' | 'nobody';
  quietMode?: boolean;
  notifSoundEnabled?: boolean;
  lastSeenAt?: string;
  createdAt: string;
}

export interface PlayerCareerStats {
  matchesPlayed: number;
  wins: number;
  losses: number;
  winRate: number;
  kdRatio: number;
  hsPercent: number;
  adr: number;
  mvpCount: number;
  playtimeHours: number;
  currentWinStreak: number;
  kills: number;
  deaths: number;
  headshots: number;
}

export interface PlayerMatchSummary {
  id: string;
  map: string;
  mode: string;
  scoreCt: number;
  scoreT: number;
  status: string;
  serverName: string;
  team: string;
  kills: number;
  deaths: number;
  assists: number;
  adr: number;
  hsPercent: number;
  eloDelta: number;
  isWin: boolean;
  isMvp: boolean;
  startedAt: string;
  endedAt: string | null;
}

export interface PublicPlayerProfile {
  user: UserProfile;
  ladderPosition: number;
  totalRankedPlayers: number;
  isOnline: boolean;
  stats: PlayerCareerStats;
  eloHistory: EloHistoryEntry[];
  recentMatches: PlayerMatchSummary[];
  inventory: Array<{
    id: string;
    cosmeticId: string;
    name: string;
    category: string;
    rarity: string;
    rarityColor?: string;
    collection?: string;
    primaryColor: string;
    secondaryColor: string;
    imageUrl: string | null;
    isPublished?: boolean;
    source: string;
    createdAt: string;
  }>;
  achievements: AchievementRecord[];
  friends: Array<{
    userId: string;
    displayName: string;
    avatarUrl: string;
    avatarFrame: string;
    elo: number;
    rankInfo?: RankDefinition;
    isOnline: boolean;
  }>;
  clan: {
    id: string;
    name: string;
    tag: string;
    description: string;
    accentColor: string;
    elo: number;
    wins: number;
    losses: number;
    memberCount: number;
    territoryCount: number;
    members: ClanMemberRecord[];
  } | null;
}

export interface ServerLiveScore {
  scoreCt: number;
  scoreT: number;
  matchId?: string | null;
}

export interface ServerRecord {
  id: string;
  name: string;
  mode: string;
  map: string;
  currentMap?: string | null;
  host: string;
  port: number;
  region: string;
  maxPlayers: number;
  playersOnline: number;
  playerCount?: number;
  latencyMs: number | null;
  status: 'online' | 'live' | 'offline' | 'unverified' | 'error' | 'loading' | 'stale' | 'unknown';
  liveScore?: ServerLiveScore | null;
  activeLobbyId?: string | null;
  lastCheckedAt: string | null;
  queryError: string | null;
  isPrivate: boolean;
  isFavorite?: boolean;
  tickrate: number;
  vacSecured: boolean;
}

export interface OverviewStats {
  totalPlayers: number;
  playersLast7Days: number;
  playersToday: number;
  currentlyOnline: number;
  vipMembers: number;
  activeServers: number;
  totalServers: number;
  activeMatches: number;
  registeredClans: number;
  bansCount: number;
  mutesCount: number;
  steamConfigured: boolean;
  discordConfigured: boolean;
  lastTelemetryAt: string;
}

export type CosmeticCategory =
  | 'Rifles'
  | 'Pistols'
  | 'SMGs'
  | 'Heavy'
  | 'Knives'
  | 'Gloves'
  | 'Agents'
  | 'Stickers'
  | 'Charms'
  | 'Music Kits'
  | 'Graffiti'
  | 'Patches'
  | 'Collections';

export interface CosmeticCollectionRef {
  id: string;
  name: string;
  image?: string | null;
}

export interface CosmeticItem {
  id: string;
  sourceId?: string;
  name: string;
  category: CosmeticCategory | string;
  weaponName?: string | null;
  rarity: string;
  rarityColor: string;
  collection: string;
  collections?: CosmeticCollectionRef[];
  wears?: string[];
  minFloat?: number | null;
  maxFloat?: number | null;
  stattrakAvailable?: boolean;
  souvenirAvailable?: boolean;
  weaponType: 'karambit' | 'butterfly' | 'm9' | 'knife' | 'rifle' | 'pistol' | 'smg' | 'heavy' | 'gloves' | 'charm' | 'badge';
  primaryColor: string;
  secondaryColor: string;
  patternStyle: 'damascus' | 'fade' | 'doppler' | 'asiimov' | 'crimson_web' | 'gold_arabesque' | 'emerald';
  pointsPrice: number;
  durationDays: number | null;
  description: string;
  descriptionMn: string;
  featured: boolean;
  imageUrl: string | null;
  supports3D: boolean;
  sourceName?: string;
  lastSyncedAt?: string | null;
  imageStatus?: 'verified' | 'broken' | 'missing' | 'pending' | string;
  imageWidth?: number | null;
  imageHeight?: number | null;
  isPublished?: boolean;
  isEnabled?: boolean;
}

export interface CosmeticCollectionSummary {
  id: string;
  name: string;
  imageUrl: string | null;
  itemCount: number;
  lastSyncedAt: string | null;
}

export interface CosmeticSyncLog {
  id: string;
  mode: string;
  status: string;
  importedCount: number;
  updatedCount: number;
  verifiedImages: number;
  failedImages: number;
  skippedCount: number;
  errors: string[];
  startedAt: string;
  finishedAt: string | null;
}

export interface CosmeticPaginatedResponse {
  cosmetics: CosmeticItem[];
  total: number;
  page: number;
  limit: number;
  totalPages: number;
  categoryCounts: Record<string, number>;
  rarities: Array<{ name: string; color: string; count: number }>;
  collections: CosmeticCollectionSummary[];
}

export interface CosmeticAdminReport {
  totals: {
    totalImported: number;
    published: number;
    verifiedImages: number;
    pendingImages: number;
    brokenImages: number;
    missingImages: number;
    disabledItems: number;
    duplicateNames: number;
    collectionsCount: number;
  };
  categoryCounts: Record<string, number>;
  syncInProgress: boolean;
  validationInProgress: boolean;
  syncLogs: CosmeticSyncLog[];
  problemItems: CosmeticItem[];
  duplicateGroups: Array<{ name: string; count: number }>;
}

export interface LoadoutConfig {
  id?: string;
  side: 'CT' | 'T';
  slot: string;
  cosmeticId: string;
  wearFloat: number;
  patternSeed: number;
  statTrak: boolean;
  statTrakKills: number;
  nameTag: string;
  stickerId: string | null;
  charmId: string | null;
}

export interface LeaderboardEntry {
  rank: number;
  userId: string;
  displayName: string;
  avatarUrl: string;
  clanTag: string | null;
  elo: number;
  peakElo: number;
  seasonalElo: number;
  placementMatchesPlayed: number;
  division: string;
  rankInfo?: RankDefinition;
  nextRank?: RankDefinition | null;
  customRoles?: UserCustomRole[];
  wins: number;
  losses: number;
  kdRatio: number;
  hsPercent: number;
  adr: number;
  playtimeHours: number;
}

export interface MatchRecord {
  id: string;
  map: string;
  mode: string;
  scoreCt: number;
  scoreT: number;
  status: string;
  serverName: string;
  startedAt: string;
  endedAt: string | null;
  mvpName: string | null;
}

export interface ClanRecord {
  id: string;
  name: string;
  tag: string;
  description: string;
  accentColor: string;
  elo: number;
  wins: number;
  losses: number;
  memberCount: number;
  territoryCount: number;
  ownerId: string;
  createdAt: string;
}

export interface ClanMemberRecord {
  userId: string;
  displayName: string;
  avatarUrl: string;
  clanRole: string;
  elo: number;
  rankInfo?: RankDefinition;
  customRoles?: UserCustomRole[];
  joinedAt: string;
}

export interface TerritoryNode {
  id: string;
  name: string;
  nameMn: string;
  regionCode: string;
  x: number;
  y: number;
  pointsPerDay: number;
  ownerClanId: string | null;
  ownerClanTag: string | null;
  ownerClanName: string | null;
  ownerColor: string | null;
  contestedBy: string | null;
  nextMatchAt: string | null;
}

export interface RewardTransaction {
  id: string;
  amount: number;
  balanceAfter: number;
  type: string;
  description: string;
  referenceId: string | null;
  createdAt: string;
}

export interface ChallengeRecord {
  id: string;
  title: string;
  titleMn: string;
  description: string;
  descriptionMn: string;
  rewardPoints: number;
  targetValue: number;
  progressValue: number;
  claimed: boolean;
  period: 'daily' | 'weekly' | 'seasonal';
}

export interface AchievementRecord {
  id: string;
  title: string;
  titleMn: string;
  description: string;
  descriptionMn: string;
  rewardPoints: number;
  rarity: string;
  unlocked: boolean;
  unlockedAt: string | null;
}

export interface ArticleRecord {
  id: string;
  title: string;
  titleMn: string;
  category: 'News' | 'Patch Notes' | 'Tournament' | 'Announcement';
  summary: string;
  summaryMn: string;
  content: string;
  authorName: string;
  publishedAt: string;
}

export interface EventRecord {
  id: string;
  title: string;
  titleMn: string;
  type: string;
  startsAt: string;
  prizePool: string;
  status: 'upcoming' | 'live' | 'completed';
  participantsCount: number;
}

export interface ModerationRecord {
  id: string;
  targetName: string;
  steamId64: string | null;
  type: 'ban' | 'mute';
  reason: string;
  durationLabel: string;
  issuedBy: string;
  active: boolean;
  createdAt: string;
  expiresAt: string | null;
}

export interface TicketRecord {
  id: string;
  subject: string;
  category: string;
  status: 'open' | 'in_progress' | 'resolved' | 'closed';
  priority: 'low' | 'normal' | 'high';
  createdAt: string;
  updatedAt: string;
  authorName: string;
}

export interface ReservationRecord {
  id: string;
  serverName: string;
  mode: string;
  map: string;
  maxPlayers: number;
  region: string;
  status: 'queued' | 'provisioning' | 'ready' | 'expired' | 'cancelled';
  connectAddress: string | null;
  startsAt: string;
  endsAt: string;
  providerName: string;
}

export interface NotificationRecord {
  id: string;
  title: string;
  body: string;
  category: string;
  read: boolean;
  actionUrl?: string | null;
  actorId?: string | null;
  actorName?: string | null;
  actorAvatar?: string | null;
  meta?: Record<string, unknown>;
  createdAt: string;
}

export type PresenceStatus = 'online' | 'away' | 'busy' | 'in_lobby' | 'in_match' | 'invisible' | 'offline';

export interface UserPresenceRecord {
  userId: string;
  status: PresenceStatus;
  activityText: string;
  lastHeartbeatAt: string | null;
}

export interface ChatChannelRecord {
  id: string;
  slug: string;
  name: string;
  nameMn: string;
  description: string;
  descriptionMn: string;
  category: 'community' | 'clan' | 'match' | 'party';
  scopeId: string | null;
  slowModeSec: number;
  isPrivate: boolean;
  isArchived: boolean;
  sortOrder: number;
  unreadCount?: number;
  canWrite?: boolean;
}

export interface ChatAttachmentRecord {
  id: string;
  filename: string;
  mimeType: string;
  sizeBytes: number;
  url: string;
}

export interface ChatReactionSummary {
  emoji: string;
  count: number;
  reacted: boolean;
}

export interface ChatMessageRecord {
  id: string;
  channelId: string;
  userId: string;
  displayName: string;
  avatarUrl: string;
  avatarFrame: string;
  clanTag: string | null;
  role: string;
  elo: number;
  rankInfo?: RankDefinition;
  customRoles?: UserCustomRole[];
  replyToId: string | null;
  replyPreview?: { displayName: string; body: string } | null;
  body: string;
  mentions: string[];
  attachments: ChatAttachmentRecord[];
  reactions: ChatReactionSummary[];
  pinned: boolean;
  editedAt: string | null;
  deletedAt: string | null;
  createdAt: string;
}

export interface ConversationRecord {
  id: string;
  type: 'dm' | 'group';
  name: string | null;
  status: 'accepted' | 'request' | 'archived';
  muted: boolean;
  unreadCount: number;
  lastMessageAt: string | null;
  lastMessagePreview: string | null;
  members: Array<{
    userId: string;
    displayName: string;
    avatarUrl: string;
    avatarFrame: string;
    elo: number;
    presenceStatus: PresenceStatus;
    clanTag: string | null;
  }>;
}

export interface DirectMessageRecord {
  id: string;
  conversationId: string;
  senderId: string;
  displayName: string;
  avatarUrl: string;
  avatarFrame: string;
  body: string;
  attachments: ChatAttachmentRecord[];
  editedAt: string | null;
  deletedAt: string | null;
  createdAt: string;
}

export interface FriendRecord {
  userId: string;
  displayName: string;
  avatarUrl: string;
  avatarFrame: string;
  elo: number;
  clanTag: string | null;
  rankInfo?: RankDefinition;
  status: 'accepted' | 'pending_incoming' | 'pending_outgoing';
  isFavorite: boolean;
  presenceStatus: PresenceStatus;
  activityText: string;
}

export interface PartyMemberRecord {
  userId: string;
  displayName: string;
  avatarUrl: string;
  avatarFrame: string;
  elo: number;
  clanTag: string | null;
  rankInfo?: RankDefinition;
  isLeader: boolean;
  isReady: boolean;
  presenceStatus: PresenceStatus;
  joinedAt: string;
}

export interface PartyRecord {
  id: string;
  leaderId: string;
  mode: string;
  region: string;
  privacy: 'invite_only' | 'friends' | 'open';
  maxSize: number;
  status: 'idle' | 'queuing' | 'in_match';
  members: PartyMemberRecord[];
  messages: Array<{
    id: string;
    userId: string;
    displayName: string;
    body: string;
    createdAt: string;
  }>;
  createdAt: string;
}

export interface PartyInvitationRecord {
  id: string;
  partyId: string;
  inviterId: string;
  inviterName: string;
  inviterAvatar: string;
  mode: string;
  memberCount: number;
  expiresAt: string;
  createdAt: string;
}

export interface MatchmakingQueueRecord {
  id: string;
  slug: string;
  name: string;
  nameMn: string;
  mode: string;
  teamSize: number;
  maxPlayers: number;
  region: string;
  minElo: number;
  isEnabled: boolean;
  queuedCount: number;
}

export interface MatchLobbyRecord {
  id: string;
  queueId: string | null;
  matchId: string | null;
  mode: string;
  region: string;
  status: 'accepting' | 'veto' | 'provisioning' | 'live' | 'completed' | 'cancelled';
  mapPool: string[];
  bannedMaps: string[];
  selectedMap: string | null;
  serverId: string | null;
  connectAddress: string | null;
  serverConfigured: boolean;
  acceptDeadlineAt: string | null;
  vetoDeadlineAt: string | null;
  spectatorDelaySec: number;
  players: Array<{
    userId: string;
    displayName: string;
    avatarUrl: string;
    avatarFrame: string;
    team: 'CT' | 'T';
    eloAtStart: number;
    rankInfo?: RankDefinition;
    accepted: boolean;
    kills?: number;
    deaths?: number;
    assists?: number;
    adr?: number;
    hsPercent?: number;
    eloDelta?: number;
  }>;
  scoreCt: number;
  scoreT: number;
  liveEvents: Array<{
    id: string;
    roundNumber: number;
    eventType: string;
    payload: Record<string, unknown>;
    createdAt: string;
  }>;
  createdAt: string;
}

export interface TournamentMatchNode {
  id: string;
  tournamentId: string;
  stage: string;
  bracketGroup: string;
  roundNum: number;
  matchOrder: number;
  teamAId: string | null;
  teamATag: string | null;
  teamAName: string | null;
  teamBId: string | null;
  teamBTag: string | null;
  teamBName: string | null;
  scoreA: number;
  scoreB: number;
  winnerTeamId: string | null;
  nextMatchId: string | null;
  loserNextMatchId: string | null;
  map: string;
  lobbyId: string | null;
  status: 'pending' | 'ready' | 'live' | 'completed';
  scheduledAt: string | null;
}

export interface TournamentRecord {
  id: string;
  title: string;
  titleMn: string;
  description: string;
  descriptionMn: string;
  format: 'single_elim' | 'double_elim' | 'round_robin' | 'groups_playoffs';
  teamSize: number;
  maxTeams: number;
  mapPool: string[];
  rewardPointsPool: number;
  rewardCosmeticId: string | null;
  status: 'registration' | 'checkin' | 'live' | 'completed' | 'cancelled';
  bannerUrl: string | null;
  startsAt: string;
  checkinOpensAt: string | null;
  teams: Array<{
    id: string;
    name: string;
    tag: string;
    captainId: string;
    clanId: string | null;
    seed: number;
    checkedIn: boolean;
    rosterCount: number;
  }>;
  matches: TournamentMatchNode[];
  standings: Array<{
    teamId: string;
    teamName: string;
    teamTag: string;
    played: number;
    wins: number;
    losses: number;
    points: number;
    roundDiff: number;
  }>;
}

export type ShowcaseModuleType =
  | 'favorite_skins'
  | 'equipped_loadout'
  | 'rank_showcase'
  | 'stats_summary'
  | 'recent_matches'
  | 'achievements'
  | 'clan_banner'
  | 'bio_social'
  | 'custom_spotlight'
  | 'featured_cosmetics'
  | 'music_playlist'
  | 'screenshot_highlight'
  | 'badges_medals';

export interface ProfileShowcaseModule {
  id: string;
  moduleType: ShowcaseModuleType | string;
  title: string;
  config: Record<string, unknown>;
  sortOrder: number;
  isVisible: boolean;
}

export type LiquidGlassPresetId = 'clear' | 'frosted' | 'obsidian' | 'crystal' | 'midnight';

export type NavigationLayoutMode = 'sidebar' | 'dock' | 'hybrid';

export interface LiquidGlassSettings {
  preset: LiquidGlassPresetId;
  opacity: number; // 15..95 (%)
  blur: number; // 0..50 (px)
  refraction: number; // 0..100 (%)
  reflection: number; // 0..100 (%)
  borderBrightness: number; // 0..100 (%)
  cornerRadius: number; // 12..32 (px)
  accentColorOverride: string | null;
  animationSpeed: number; // 0.5..1.6
  cursorInteraction: boolean;
  navigationLayout: NavigationLayoutMode;
  dockAutoHide: boolean;
  reducedMotionOverride: 'system' | 'reduce';
}
