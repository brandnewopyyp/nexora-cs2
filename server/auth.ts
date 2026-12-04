import crypto from 'node:crypto';
import type { CookieOptions, NextFunction, Request, Response } from 'express';
import { execute, queryAll, queryOne } from './db.ts';
import { getAllRanks, resolveRankForElo } from './elo.ts';
import { asyncHandler } from './http.ts';
import type { RolePermission, StaffRole, UserCustomRole, UserProfile } from '../src/types/nexora.ts';

let cachedDbSessionSecret: string | null = null;
let sessionSecretPromise: Promise<string> | null = null;

async function getSessionSecret(): Promise<string> {
  if (process.env.SESSION_SECRET && process.env.SESSION_SECRET.length >= 16) {
    return process.env.SESSION_SECRET;
  }
  if (cachedDbSessionSecret) return cachedDbSessionSecret;
  if (!sessionSecretPromise) {
    sessionSecretPromise = (async () => {
      const generated = crypto.randomBytes(32).toString('hex');
      await execute(
        `INSERT INTO system_settings (key, value, updated_at)
         VALUES ('session_secret', $1, $2)
         ON CONFLICT (key) DO NOTHING`,
        [generated, new Date().toISOString()]
      );
      const row = await queryOne<{ value: string }>(
        `SELECT value FROM system_settings WHERE key = 'session_secret'`
      );
      const resolved = row?.value || generated;
      cachedDbSessionSecret = resolved;
      return resolved;
    })().catch((err) => {
      sessionSecretPromise = null;
      throw err;
    });
  }
  return sessionSecretPromise;
}

const ROLE_HIERARCHY: Record<StaffRole, number> = {
  Player: 0,
  Helper: 1,
  Moderator: 2,
  'Senior Moderator': 3,
  Administrator: 4,
  Manager: 5,
  Owner: 6,
};

export function hasMinimumRole(userRole: string, requiredRole: StaffRole): boolean {
  const rank = ROLE_HIERARCHY[userRole as StaffRole] ?? 0;
  return rank >= ROLE_HIERARCHY[requiredRole];
}

const DEFAULT_ROLE_PERMISSIONS: Record<StaffRole, RolePermission[]> = {
  Player: [],
  Helper: ['can_admin_panel'],
  Moderator: ['can_admin_panel', 'can_moderate', 'can_publish_articles'],
  'Senior Moderator': ['can_admin_panel', 'can_moderate', 'can_publish_articles', 'can_adjust_elo'],
  Administrator: [
    'can_admin_panel',
    'can_manage_ranks',
    'can_manage_music',
    'can_manage_cosmetics',
    'can_adjust_elo',
    'can_moderate',
    'can_manage_servers',
    'can_publish_articles',
    'can_manage_roles',
  ],
  Manager: [
    'can_admin_panel',
    'can_manage_ranks',
    'can_manage_music',
    'can_manage_cosmetics',
    'can_adjust_elo',
    'can_moderate',
    'can_manage_servers',
    'can_publish_articles',
    'can_manage_roles',
  ],
  Owner: [
    'can_admin_panel',
    'can_manage_ranks',
    'can_manage_roles',
    'can_manage_music',
    'can_manage_cosmetics',
    'can_adjust_elo',
    'can_moderate',
    'can_manage_servers',
    'can_publish_articles',
  ],
};

export async function getUserCustomRoles(userId: string): Promise<{
  roles: UserCustomRole[];
  staffPermissions: RolePermission[];
}> {
  const nowIso = new Date().toISOString();
  const rows = await queryAll<Record<string, unknown>>(
    `SELECT cr.id, cr.name, cr.name_mn, cr.slug, cr.color, cr.gradient_to, cr.animated_gradient,
            cr.icon_key, cr.custom_icon_url, cr.priority, cr.permissions_json, cr.is_staff, ur.expires_at
     FROM user_roles ur
     JOIN custom_roles cr ON cr.id = ur.role_id
     WHERE ur.user_id = $1
       AND (ur.expires_at IS NULL OR ur.expires_at > $2)
     ORDER BY cr.priority DESC, cr.name ASC`,
    [userId, nowIso]
  );

  const permSet = new Set<RolePermission>();
  const roles: UserCustomRole[] = rows.map((r) => {
    const isStaff = Boolean(r.is_staff);
    // Security invariant: decorative/community roles (is_staff = 0) NEVER grant staff permissions
    if (isStaff) {
      try {
        const parsed = JSON.parse(String(r.permissions_json || '[]')) as RolePermission[];
        for (const p of parsed) permSet.add(p);
      } catch {
        // ignore invalid json
      }
    }
    return {
      roleId: String(r.id),
      name: String(r.name),
      nameMn: String(r.name_mn),
      slug: String(r.slug),
      color: String(r.color),
      gradientTo: r.gradient_to ? String(r.gradient_to) : null,
      animatedGradient: Boolean(r.animated_gradient),
      iconKey: String(r.icon_key || 'shield'),
      customIconUrl: r.custom_icon_url ? String(r.custom_icon_url) : null,
      priority: Number(r.priority || 0),
      isStaff,
      expiresAt: r.expires_at ? String(r.expires_at) : null,
    };
  });

  return { roles, staffPermissions: Array.from(permSet) };
}

export async function getEffectivePermissions(userId: string, primaryRole: StaffRole): Promise<RolePermission[]> {
  const set = new Set<RolePermission>(DEFAULT_ROLE_PERMISSIONS[primaryRole] ?? []);
  const { staffPermissions } = await getUserCustomRoles(userId);
  for (const p of staffPermissions) set.add(p);
  return Array.from(set);
}

export function getAppBaseUrl(req: Request): string {
  if (process.env.APP_URL) {
    return process.env.APP_URL.replace(/\/+$/, '');
  }
  const proto = (req.headers['x-forwarded-proto'] as string) || req.protocol || 'http';
  const host = (req.headers['x-forwarded-host'] as string) || req.headers.host || 'localhost:3000';
  return `${proto}://${host}`;
}

async function hashToken(token: string): Promise<string> {
  const secret = await getSessionSecret();
  return crypto.createHmac('sha256', secret).update(token).digest('hex');
}

export async function createSessionForUser(userId: string): Promise<string> {
  const rawToken = crypto.randomBytes(32).toString('hex');
  const tokenHash = await hashToken(rawToken);
  const expiresAt = new Date(Date.now() + 7 * 24 * 60 * 60 * 1000).toISOString();
  await execute(
    `INSERT INTO sessions (id, user_id, token_hash, expires_at, created_at) VALUES ($1, $2, $3, $4, $5)`,
    [crypto.randomUUID(), userId, tokenHash, expiresAt, new Date().toISOString()]
  );
  return rawToken;
}

export async function revokeSessionToken(rawToken: string | null | undefined): Promise<void> {
  if (!rawToken) return;
  await execute('DELETE FROM sessions WHERE token_hash = $1', [await hashToken(rawToken)]);
}

type PartitionedCookieOptions = CookieOptions & { partitioned?: boolean };

export function setSessionCookie(res: Response, token: string) {
  const opts: PartitionedCookieOptions = {
    httpOnly: true,
    secure: true,
    sameSite: 'none',
    partitioned: true,
    maxAge: 7 * 24 * 60 * 60 * 1000,
    path: '/',
  };
  res.cookie('nexora_session', token, opts);
}

export function clearSessionCookie(res: Response) {
  const opts: PartitionedCookieOptions = {
    httpOnly: true,
    secure: true,
    sameSite: 'none',
    partitioned: true,
    path: '/',
  };
  res.clearCookie('nexora_session', opts);
}

const DEFAULT_NOTIFICATION_PREFS = {
  matchResults: true,
  rankPromotions: true,
  clanWars: true,
  rewardDrops: true,
  friendActivity: true,
  systemAlerts: true,
};

function safeJsonParse<T>(raw: unknown, fallback: T): T {
  if (typeof raw !== 'string' || !raw.trim()) return fallback;
  try {
    return JSON.parse(raw) as T;
  } catch {
    return fallback;
  }
}

export async function mapUserRow(row: Record<string, unknown>): Promise<UserProfile> {
  const userId = String(row.id);
  const clan = await queryOne<{ id: string; tag: string; name: string }>(
    `SELECT c.id, c.tag, c.name FROM clan_members cm
     JOIN clans c ON c.id = cm.clan_id
     WHERE cm.user_id = $1`,
    [userId]
  );

  const elo = Number(row.elo || 1000);
  const peakElo = Math.max(elo, Number(row.peak_elo ?? elo));
  const ranks = await getAllRanks();
  const rankInfo = resolveRankForElo(elo, ranks);
  const peakRankInfo = resolveRankForElo(peakElo, ranks);
  const primaryRole = (row.role as StaffRole) || 'Player';
  const { roles: customRoles, staffPermissions } = await getUserCustomRoles(userId);
  const permSet = new Set<RolePermission>([
    ...(DEFAULT_ROLE_PERMISSIONS[primaryRole] ?? []),
    ...staffPermissions,
  ]);

  const socialLinks = safeJsonParse<Record<string, string>>(row.social_links_json, {});
  const notificationPrefs = {
    ...DEFAULT_NOTIFICATION_PREFS,
    ...safeJsonParse<Record<string, boolean>>(row.notification_prefs_json, {}),
  };

  return {
    id: userId,
    steamId64: row.steam_id64 ? String(row.steam_id64) : null,
    username: String(row.username),
    displayName: String(row.display_name),
    avatarUrl: String(row.avatar_url || ''),
    bannerUrl: row.banner_url ? String(row.banner_url) : null,
    accentColor: String(row.accent_color || '#659BFF'),
    avatarFrame: String(row.avatar_frame || 'default'),
    bio: String(row.bio || ''),
    socialLinks,
    usernameGradient: String(row.username_gradient || 'none'),
    usernameColor: String(row.username_color || '#F5F7FA'),
    profileCardStyle: String(row.profile_card_style || 'obsidian-glass'),
    featuredAchievementIds: safeJsonParse<string[]>(row.featured_achievement_ids_json, []),
    featuredCosmeticIds: safeJsonParse<string[]>(row.featured_cosmetic_ids_json, []),
    featuredBadges: safeJsonParse<string[]>(row.featured_badges_json, []),
    profileBgSpeed: Number(row.profile_bg_speed ?? 1.0),
    profileGlowIntensity: Number(row.profile_glow_intensity ?? 1.0),
    notificationPrefs,
    role: primaryRole,
    level: Number(row.level || 1),
    elo,
    peakElo,
    seasonalElo: Number(row.seasonal_elo ?? elo),
    placementMatchesPlayed: Number(row.placement_matches_played ?? 0),
    seasonWins: Number(row.season_wins ?? 0),
    seasonLosses: Number(row.season_losses ?? 0),
    division: rankInfo.currentRank.name,
    rank: rankInfo.currentRank,
    nextRank: rankInfo.nextRank,
    peakRank: peakRankInfo.currentRank,
    customRoles,
    permissions: Array.from(permSet),
    nexPoints: Number(row.nex_points || 0),
    vipTier: row.vip_tier ? String(row.vip_tier) : null,
    discordId: row.discord_id ? String(row.discord_id) : null,
    discordUsername: row.discord_username ? String(row.discord_username) : null,
    clanId: clan?.id ?? null,
    clanTag: clan?.tag ?? null,
    clanName: clan?.name ?? null,
    privacyProfilePublic: Boolean(row.privacy_profile_public),
    dmPrivacy: (row.dm_privacy as UserProfile['dmPrivacy']) || 'everyone',
    friendRequestPrivacy: (row.friend_request_privacy as UserProfile['friendRequestPrivacy']) || 'everyone',
    presencePrivacy: (row.presence_privacy as UserProfile['presencePrivacy']) || 'everyone',
    quietMode: Boolean(row.quiet_mode),
    notifSoundEnabled: row.notif_sound_enabled === undefined ? true : Boolean(row.notif_sound_enabled),
    lastSeenAt: row.last_seen_at ? String(row.last_seen_at) : undefined,
    createdAt: String(row.created_at),
  };
}

export interface AuthenticatedRequest extends Request {
  user?: UserProfile;
  authToken?: string;
}

export async function authenticateToken(rawToken: string | null | undefined): Promise<UserProfile | null> {
  if (!rawToken) return null;
  const tokenHash = await hashToken(rawToken);
  const session = await queryOne<Record<string, unknown>>(
    `SELECT s.user_id, s.expires_at, u.* FROM sessions s
     JOIN users u ON u.id = s.user_id
     WHERE s.token_hash = $1 AND u.deleted_at IS NULL`,
    [tokenHash]
  );

  if (!session) return null;

  if (new Date(String(session.expires_at)).getTime() < Date.now()) {
    await execute('DELETE FROM sessions WHERE token_hash = $1', [tokenHash]);
    return null;
  }

  return mapUserRow(session);
}

export const attachUser = asyncHandler(
  async (req: AuthenticatedRequest, _res: Response, next: NextFunction) => {
    const authHeader = req.headers.authorization;
    const bearerToken = authHeader?.startsWith('Bearer ') ? authHeader.slice(7).trim() : null;
    const cookieToken = req.cookies?.nexora_session as string | undefined;
    const rawToken = bearerToken || cookieToken;

    const user = await authenticateToken(rawToken);
    if (user && rawToken) {
      req.user = user;
      req.authToken = rawToken;
    }
    next();
  }
);

export function verifyCsrfForCookieMutation(req: AuthenticatedRequest, res: Response, next: NextFunction) {
  if (['GET', 'HEAD', 'OPTIONS'].includes(req.method)) return next();
  if (req.headers.authorization?.startsWith('Bearer ')) return next();
  if (req.path.startsWith('/api/integrations/')) return next();

  const origin = req.headers.origin;
  const host = (req.headers['x-forwarded-host'] as string) || req.headers.host;
  const requestedWith = req.headers['x-requested-with'];

  if (origin && host) {
    try {
      const originHost = new URL(origin).host;
      if (originHost === host) return next();
    } catch {
      return res.status(403).json({ error: 'Invalid request origin' });
    }
  }
  if (requestedWith === 'NEXORA-SPA') return next();

  if (req.cookies?.nexora_session) {
    return res.status(403).json({ error: 'CSRF verification failed' });
  }
  next();
}

export function requireAuth(req: AuthenticatedRequest, res: Response, next: NextFunction) {
  if (!req.user) {
    return res.status(401).json({ error: 'Authentication required' });
  }
  next();
}

export function requireRole(minRole: StaffRole) {
  return (req: AuthenticatedRequest, res: Response, next: NextFunction) => {
    if (!req.user) {
      return res.status(401).json({ error: 'Authentication required' });
    }
    if (!hasMinimumRole(req.user.role, minRole)) {
      return res.status(403).json({ error: `Requires ${minRole} role or higher` });
    }
    next();
  };
}

export function userHasPermission(user: UserProfile | undefined, perm: RolePermission): boolean {
  if (!user) return false;
  if (user.role === 'Owner') return true;
  return Boolean(user.permissions?.includes(perm));
}

export function requirePermission(perm: RolePermission) {
  return (req: AuthenticatedRequest, res: Response, next: NextFunction) => {
    if (!req.user) {
      return res.status(401).json({ error: 'Authentication required' });
    }
    if (!userHasPermission(req.user, perm)) {
      return res.status(403).json({ error: `Missing required permission: ${perm}` });
    }
    next();
  };
}

export function hashPassword(password: string): string {
  const salt = crypto.randomBytes(16).toString('hex');
  const derived = crypto.scryptSync(password, salt, 64).toString('hex');
  return `${salt}:${derived}`;
}

export function verifyPassword(password: string, storedHash: string): boolean {
  const [salt, keyHex] = storedHash.split(':');
  if (!salt || !keyHex) return false;
  const derived = crypto.scryptSync(password, salt, 64);
  const storedBuf = Buffer.from(keyHex, 'hex');
  if (derived.length !== storedBuf.length) return false;
  return crypto.timingSafeEqual(derived, storedBuf);
}

export function buildSteamOpenIdUrl(req: Request): string {
  const baseUrl = getAppBaseUrl(req);
  const returnTo = `${baseUrl}/api/auth/steam/callback`;
  const params = new URLSearchParams({
    'openid.ns': 'http://specs.openid.net/auth/2.0',
    'openid.mode': 'checkid_setup',
    'openid.return_to': returnTo,
    'openid.realm': baseUrl,
    'openid.identity': 'http://specs.openid.net/auth/2.0/identifier_select',
    'openid.claimed_id': 'http://specs.openid.net/auth/2.0/identifier_select',
  });
  return `https://steamcommunity.com/openid/login?${params.toString()}`;
}

export async function verifySteamOpenIdAssertion(query: Record<string, unknown>): Promise<string | null> {
  const params = new URLSearchParams();
  for (const [k, v] of Object.entries(query)) {
    if (typeof v === 'string' && k.startsWith('openid.')) {
      params.set(k, v);
    }
  }
  params.set('openid.mode', 'check_authentication');

  const response = await fetch('https://steamcommunity.com/openid/login', {
    method: 'POST',
    headers: { 'Content-Type': 'application/x-www-form-urlencoded' },
    body: params.toString(),
  });
  if (!response.ok) return null;
  const text = await response.text();
  if (!text.includes('is_valid:true')) return null;

  const claimedId = typeof query['openid.claimed_id'] === 'string' ? query['openid.claimed_id'] : '';
  const match = claimedId.match(/^https?:\/\/steamcommunity\.com\/openid\/id\/(\d{17})$/);
  return match ? match[1] : null;
}

export async function fetchSteamSummary(steamId64: string): Promise<{ personaname: string; avatarfull: string } | null> {
  const apiKey = process.env.STEAM_API_KEY;
  if (!apiKey) return null;
  try {
    const url = `https://api.steampowered.com/ISteamUser/GetPlayerSummaries/v0002/?key=${encodeURIComponent(
      apiKey
    )}&steamids=${encodeURIComponent(steamId64)}`;
    const res = await fetch(url);
    if (!res.ok) return null;
    const data = (await res.json()) as {
      response?: { players?: Array<{ personaname?: string; avatarfull?: string }> };
    };
    const p = data.response?.players?.[0];
    if (!p) return null;
    return {
      personaname: p.personaname || `Player_${steamId64.slice(-4)}`,
      avatarfull: p.avatarfull || '',
    };
  } catch {
    return null;
  }
}
