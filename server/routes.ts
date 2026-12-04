import crypto from 'node:crypto';
import fs from 'node:fs';
import express, { type Express } from 'express';
import { z } from 'zod';
import {
  AuthenticatedRequest,
  buildSteamOpenIdUrl,
  clearSessionCookie,
  createSessionForUser,
  fetchSteamSummary,
  getAppBaseUrl,
  getUserCustomRoles,
  hashPassword,
  hasMinimumRole,
  mapUserRow,
  requireAuth,
  requirePermission,
  requireRole,
  revokeSessionToken,
  setSessionCookie,
  userHasPermission,
  verifyPassword,
  verifySteamOpenIdAssertion,
} from './auth.ts';
import {
  applyAtomicPointsTransaction,
  execute,
  queryAll,
  queryOne,
  seedDefaultMusicTracks,
  withTransaction,
} from './db.ts';
import {
  adjustUserEloAudited,
  getAllRanks,
  getRankDistribution,
  performSeasonalReset,
  resolveRankForElo,
} from './elo.ts';
import { getGameServerSigningSecret, handleGameServerEvent } from './gameserverIntegration.ts';
import { asyncHandler } from './http.ts';
import { refreshAllServers } from './sourceQuery.ts';
import { broadcastTelemetry, sseClients } from './sse.ts';
import { resolveUploadPath, saveValidatedUpload } from './uploads.ts';
import {
  getCosmeticAdminReport,
  getCosmeticCatalogCacheVersion,
  invalidateCosmeticCatalogCache,
  mapCosmeticRow,
  syncByMykelCatalog,
  validateCosmeticImages,
} from './cosmeticSync.ts';
import { canUserAccessScope, registerChatRoutes } from './chat.ts';
import { registerMatchmakingRoutes } from './matchmaking.ts';
import { registerPartyRoutes } from './party.ts';
import { registerSocialV6Routes } from './social.ts';
import { registerTournamentRoutes } from './tournaments.ts';
import { ensureClanChannels, registerV6ExtensionRoutes } from './v6Routes.ts';
import type { RolePermission } from '../src/types/nexora.ts';

export { broadcastTelemetry };

async function writeAuditLog(
  actorId: string | null,
  actorName: string,
  action: string,
  target: string,
  details: string
) {
  await execute(
    `INSERT INTO audit_logs (id, actor_id, actor_name, action, target, details, created_at) VALUES ($1, $2, $3, $4, $5, $6, $7)`,
    [crypto.randomUUID(), actorId, actorName, action, target, details, new Date().toISOString()]
  );
}

export async function getOverviewStats() {
  const now = Date.now();
  const sevenDaysAgo = new Date(now - 7 * 24 * 60 * 60 * 1000).toISOString();
  const todayStart = new Date(new Date().setUTCHours(0, 0, 0, 0)).toISOString();

  const [
    totalPlayersRow,
    playersLast7Row,
    playersTodayRow,
    vipRow,
    srvAggRow,
    activeMatchesRow,
    clansRow,
    bansRow,
    mutesRow,
  ] = await Promise.all([
    queryOne<{ c: number }>('SELECT COUNT(*)::int as c FROM users'),
    queryOne<{ c: number }>('SELECT COUNT(*)::int as c FROM users WHERE last_seen_at >= $1', [sevenDaysAgo]),
    queryOne<{ c: number }>('SELECT COUNT(*)::int as c FROM users WHERE last_seen_at >= $1', [todayStart]),
    queryOne<{ c: number }>('SELECT COUNT(*)::int as c FROM users WHERE vip_tier IS NOT NULL'),
    queryOne<{ total: number; active: number; online_players: number }>(
      `SELECT COUNT(*)::int as total,
              COALESCE(SUM(CASE WHEN status = 'online' THEN 1 ELSE 0 END), 0)::int as active,
              COALESCE(SUM(CASE WHEN status = 'online' THEN players_online ELSE 0 END), 0)::int as online_players
       FROM servers`
    ),
    queryOne<{ c: number }>("SELECT COUNT(*)::int as c FROM matches WHERE status = 'live'"),
    queryOne<{ c: number }>('SELECT COUNT(*)::int as c FROM clans'),
    queryOne<{ c: number }>("SELECT COUNT(*)::int as c FROM moderation_actions WHERE type = 'ban' AND active = 1"),
    queryOne<{ c: number }>("SELECT COUNT(*)::int as c FROM moderation_actions WHERE type = 'mute' AND active = 1"),
  ]);

  const srvAgg = srvAggRow || { total: 0, active: 0, online_players: 0 };

  return {
    totalPlayers: totalPlayersRow?.c ?? 0,
    playersLast7Days: playersLast7Row?.c ?? 0,
    playersToday: playersTodayRow?.c ?? 0,
    currentlyOnline: srvAgg.online_players || 0,
    vipMembers: vipRow?.c ?? 0,
    activeServers: srvAgg.active || 0,
    totalServers: srvAgg.total || 0,
    activeMatches: activeMatchesRow?.c ?? 0,
    registeredClans: clansRow?.c ?? 0,
    bansCount: bansRow?.c ?? 0,
    mutesCount: mutesRow?.c ?? 0,
    steamConfigured: Boolean(process.env.STEAM_API_KEY),
    discordConfigured: Boolean(process.env.DISCORD_CLIENT_ID && process.env.DISCORD_CLIENT_SECRET),
    lastTelemetryAt: new Date().toISOString(),
  };
}

export function registerRoutes(app: Express) {
  // Health & Telemetry SSE
  app.get(
    '/api/health',
    asyncHandler(async (_req, res) => {
      try {
        await queryOne('SELECT 1 as ok');
        res.json({
          status: 'ok',
          database: 'neon-postgresql',
          timestamp: new Date().toISOString(),
        });
      } catch {
        res.status(503).json({
          status: 'error',
          database: 'neon-postgresql',
          timestamp: new Date().toISOString(),
        });
      }
    })
  );

  app.get('/api/stream/telemetry', (req, res) => {
    res.setHeader('Content-Type', 'text/event-stream');
    res.setHeader('Cache-Control', 'no-cache');
    res.setHeader('Connection', 'keep-alive');
    res.flushHeaders?.();

    sseClients.add(res);
    void getOverviewStats()
      .then((overview) => {
        if (!res.writableEnded) {
          res.write(`event: overview\ndata: ${JSON.stringify(overview)}\n\n`);
        }
      })
      .catch(() => {});

    const keepalive = setInterval(() => {
      if (!res.writableEnded) {
        res.write(`: keepalive ${Date.now()}\n\n`);
      }
    }, 20000);

    req.on('close', () => {
      clearInterval(keepalive);
      sseClients.delete(res);
    });
  });

  app.get(
    '/api/stats/overview',
    asyncHandler(async (_req, res) => {
      res.json(await getOverviewStats());
    })
  );

  // ---------------- AUTHENTICATION ----------------
  app.get(
    '/api/auth/me',
    asyncHandler(async (req: AuthenticatedRequest, res) => {
      const adminClaimed = Boolean(
        await queryOne("SELECT value FROM system_settings WHERE key = 'admin_passcode_hash'")
      );
      const envPasscodeConfigured = Boolean(process.env.ADMIN_PASSCODE && process.env.ADMIN_PASSCODE.length >= 6);
      res.json({
        user: req.user || null,
        adminClaimed: adminClaimed || envPasscodeConfigured,
        envPasscodeConfigured,
        steamApiConfigured: Boolean(process.env.STEAM_API_KEY),
        discordConfigured: Boolean(process.env.DISCORD_CLIENT_ID && process.env.DISCORD_CLIENT_SECRET),
      });
    })
  );

  // Steam OpenID 2.0 URL
  app.get('/api/auth/steam/url', (req, res) => {
    const url = buildSteamOpenIdUrl(req);
    res.json({ url });
  });

  // Steam OpenID 2.0 Callback
  app.get(['/api/auth/steam/callback', '/api/auth/steam/callback/'], async (req, res) => {
    try {
      const steamId64 = await verifySteamOpenIdAssertion(req.query as Record<string, unknown>);
      if (!steamId64) {
        return res.status(401).send('<p>Steam OpenID verification failed.</p>');
      }

      const summary = await fetchSteamSummary(steamId64);
      const now = new Date().toISOString();
      let existing = await queryOne<Record<string, unknown>>('SELECT * FROM users WHERE steam_id64 = $1', [
        steamId64,
      ]);

      if (!existing) {
        const userId = `usr_${crypto.randomUUID().slice(0, 10)}`;
        const displayName = summary?.personaname || `Player_${steamId64.slice(-4)}`;
        await withTransaction(async () => {
          await execute(
            `INSERT INTO users (id, steam_id64, username, display_name, avatar_url, role, level, elo, division, nex_points, last_seen_at, created_at)
             VALUES ($1, $2, $3, $4, $5, 'Player', 1, 1000, 'Silver Elite', 250, $6, $7)`,
            [
              userId,
              steamId64,
              displayName.toLowerCase().replace(/\s+/g, '_'),
              displayName,
              summary?.avatarfull || '',
              now,
              now,
            ]
          );
          await execute(`INSERT INTO player_statistics (user_id) VALUES ($1) ON CONFLICT (user_id) DO NOTHING`, [
            userId,
          ]);
          await applyAtomicPointsTransaction({
            userId,
            amount: 250,
            type: 'welcome_bonus',
            description: 'Steam verification welcome bonus',
            referenceId: `welcome_${steamId64}`,
          });
        });
        existing = await queryOne<Record<string, unknown>>('SELECT * FROM users WHERE id = $1', [userId]);
      } else {
        await execute(
          `UPDATE users SET last_seen_at = $1, display_name = COALESCE($2, display_name), avatar_url = COALESCE(NULLIF($3, ''), avatar_url) WHERE id = $4`,
          [now, summary?.personaname ?? null, summary?.avatarfull ?? '', existing.id]
        );
      }

      const token = await createSessionForUser(String(existing!.id));
      setSessionCookie(res, token);

      res.send(`<!doctype html>
        <html>
          <body style="background:#08090D;color:#F5F5F7;font-family:sans-serif;display:flex;align-items:center;justify-content:center;height:100vh;">
            <script>
              if (window.opener) {
                window.opener.postMessage({ type: 'STEAM_AUTH_SUCCESS', token: ${JSON.stringify(token)} }, '*');
                window.close();
              } else {
                window.location.href = '/';
              }
            </script>
            <p>Steam authentication verified. Returning to NEXORA CS2...</p>
          </body>
        </html>`);
    } catch {
      res.status(500).send('<p>Steam authentication error.</p>');
    }
  });

  // Discord OAuth2 URL & Callback (honest unconfigured check)
  app.get('/api/auth/discord/url', (req, res) => {
    const clientId = process.env.DISCORD_CLIENT_ID;
    const clientSecret = process.env.DISCORD_CLIENT_SECRET;
    if (!clientId || !clientSecret) {
      return res.status(503).json({
        configured: false,
        error: 'DISCORD_CLIENT_ID / DISCORD_CLIENT_SECRET are not configured on the server.',
      });
    }
    const redirectUri = `${getAppBaseUrl(req)}/api/auth/discord/callback`;
    const params = new URLSearchParams({
      client_id: clientId,
      redirect_uri: redirectUri,
      response_type: 'code',
      scope: 'identify guilds.members.read',
    });
    res.json({ configured: true, url: `https://discord.com/api/oauth2/authorize?${params.toString()}` });
  });

  app.get(['/api/auth/discord/callback', '/api/auth/discord/callback/'], async (req: AuthenticatedRequest, res) => {
    const code = typeof req.query.code === 'string' ? req.query.code : null;
    const clientId = process.env.DISCORD_CLIENT_ID;
    const clientSecret = process.env.DISCORD_CLIENT_SECRET;
    if (!code || !clientId || !clientSecret) {
      return res.status(400).send('<p>Discord OAuth is not configured or missing authorization code.</p>');
    }
    try {
      const redirectUri = `${getAppBaseUrl(req)}/api/auth/discord/callback`;
      const tokenRes = await fetch('https://discord.com/api/oauth2/token', {
        method: 'POST',
        headers: { 'Content-Type': 'application/x-www-form-urlencoded' },
        body: new URLSearchParams({
          client_id: clientId,
          client_secret: clientSecret,
          grant_type: 'authorization_code',
          code,
          redirect_uri: redirectUri,
        }),
      });
      if (!tokenRes.ok) {
        return res.status(400).send('<p>Discord token exchange failed.</p>');
      }
      const tokenData = (await tokenRes.json()) as { access_token: string };
      const userRes = await fetch('https://discord.com/api/users/@me', {
        headers: { Authorization: `Bearer ${tokenData.access_token}` },
      });
      const discordUser = (await userRes.json()) as { id: string; username: string };
      if (req.user) {
        await execute('UPDATE users SET discord_id = $1, discord_username = $2 WHERE id = $3', [
          discordUser.id,
          discordUser.username,
          req.user.id,
        ]);
      }
      res.send(`<script>
        if (window.opener) {
          window.opener.postMessage({ type: 'OAUTH_AUTH_SUCCESS' }, '*');
          window.close();
        } else {
          window.location.href = '/';
        }
      </script>`);
    } catch {
      res.status(500).send('<p>Discord OAuth callback error.</p>');
    }
  });

  // First-Run Admin Claim / Login (securecoder-persona compliant)
  app.post(
    '/api/auth/admin-claim',
    asyncHandler(async (req, res) => {
      const schema = z.object({
        password: z.string().min(8).max(128),
        displayName: z.string().min(2).max(32).optional(),
      });
      const parsed = schema.safeParse(req.body);
      if (!parsed.success) {
        return res.status(400).json({ error: 'Password must be at least 8 characters.' });
      }

      if (process.env.ADMIN_PASSCODE && process.env.ADMIN_PASSCODE.length >= 6) {
        return res.status(403).json({ error: 'ADMIN_PASSCODE environment variable overrides first-run claim.' });
      }

      const now = new Date().toISOString();
      const hash = hashPassword(parsed.data.password);

      const claimed = await withTransaction(async () => {
        const inserted = await execute(
          `INSERT INTO system_settings (key, value, updated_at) VALUES ('admin_passcode_hash', $1, $2)
           ON CONFLICT (key) DO NOTHING`,
          [hash, now]
        );
        if (inserted.rowCount === 0) return false;

        if (parsed.data.displayName) {
          await execute(`UPDATE users SET display_name = $1 WHERE id = 'usr_bat'`, [parsed.data.displayName]);
        }
        return true;
      });

      if (!claimed) {
        return res.status(409).json({ error: 'Admin access has already been claimed. Please sign in.' });
      }

      const token = await createSessionForUser('usr_bat');
      setSessionCookie(res, token);
      const owner = (await queryOne<Record<string, unknown>>("SELECT * FROM users WHERE id = 'usr_bat'"))!;
      await writeAuditLog('usr_bat', String(owner.display_name), 'ADMIN_CLAIM', 'system', 'First-run owner password claimed');
      return res.json({ token, user: await mapUserRow(owner) });
    })
  );

  app.post(
    '/api/auth/admin-login',
    asyncHandler(async (req, res) => {
      const schema = z.object({ password: z.string().min(1).max(128) });
      const parsed = schema.safeParse(req.body);
      if (!parsed.success) return res.status(400).json({ error: 'Invalid input' });

      const envPasscode = process.env.ADMIN_PASSCODE;
      let valid = false;

      if (envPasscode && envPasscode.length >= 6) {
        const a = Buffer.from(parsed.data.password);
        const b = Buffer.from(envPasscode);
        valid = a.length === b.length && crypto.timingSafeEqual(a, b);
      } else {
        const stored = await queryOne<{ value: string }>(
          "SELECT value FROM system_settings WHERE key = 'admin_passcode_hash'"
        );
        if (!stored) {
          return res.status(400).json({ error: 'Admin password not yet claimed. Use the setup form first.' });
        }
        valid = verifyPassword(parsed.data.password, stored.value);
      }

      if (!valid) {
        return res.status(401).json({ error: 'Invalid admin passcode' });
      }

      await execute('UPDATE users SET last_seen_at = $1 WHERE id = $2', [new Date().toISOString(), 'usr_bat']);
      const owner = (await queryOne<Record<string, unknown>>("SELECT * FROM users WHERE id = 'usr_bat'"))!;
      const token = await createSessionForUser('usr_bat');
      setSessionCookie(res, token);
      return res.json({ token, user: await mapUserRow(owner) });
    })
  );

  app.post(
    '/api/auth/logout',
    asyncHandler(async (req: AuthenticatedRequest, res) => {
      if (req.authToken) {
        await revokeSessionToken(req.authToken);
      }
      clearSessionCookie(res);
      res.json({ ok: true });
    })
  );

  // ---------------- PREFERENCES & PROFILE ----------------
  app.get(
    '/api/preferences',
    asyncHandler(async (req: AuthenticatedRequest, res) => {
      if (!req.user) {
        return res.json({ themeId: 'obsidian', language: 'mn', bgSettings: null });
      }
      const row = await queryOne<{ theme_id: string; language: string; bg_settings_json: string }>(
        'SELECT * FROM user_preferences WHERE user_id = $1',
        [req.user.id]
      );
      if (!row) {
        return res.json({ themeId: 'obsidian', language: 'mn', bgSettings: null });
      }
      res.json({
        themeId: row.theme_id,
        language: row.language,
        bgSettings: JSON.parse(row.bg_settings_json || '{}'),
      });
    })
  );

  app.put(
    '/api/preferences',
    requireAuth,
    asyncHandler(async (req: AuthenticatedRequest, res) => {
      const schema = z.object({
        themeId: z.string().min(1).max(32).optional(),
        language: z.enum(['mn', 'en']).optional(),
        bgSettings: z.record(z.string(), z.unknown()).optional(),
      });
      const parsed = schema.safeParse(req.body);
      if (!parsed.success) return res.status(400).json({ error: 'Invalid preferences' });

      const existing = await queryOne<{ theme_id: string; language: string; bg_settings_json: string }>(
        'SELECT * FROM user_preferences WHERE user_id = $1',
        [req.user!.id]
      );

      const themeId = parsed.data.themeId ?? existing?.theme_id ?? 'obsidian';
      const language = parsed.data.language ?? existing?.language ?? 'mn';
      const bgSettingsJson = parsed.data.bgSettings
        ? JSON.stringify(parsed.data.bgSettings)
        : existing?.bg_settings_json ?? '{}';

      await execute(
        `INSERT INTO user_preferences (user_id, theme_id, language, bg_settings_json)
         VALUES ($1, $2, $3, $4)
         ON CONFLICT(user_id) DO UPDATE SET theme_id = EXCLUDED.theme_id, language = EXCLUDED.language, bg_settings_json = EXCLUDED.bg_settings_json`,
        [req.user!.id, themeId, language, bgSettingsJson]
      );

      res.json({ ok: true, themeId, language });
    })
  );

  function isSafeProfileUrl(val: string | null | undefined): boolean {
    if (!val) return true;
    if (val.startsWith('/api/uploads/') || val.startsWith('/assets/')) return !val.includes('..');
    try {
      const parsed = new URL(val);
      return parsed.protocol === 'https:' || parsed.protocol === 'http:';
    } catch {
      return false;
    }
  }

  app.post(
    '/api/profile/upload',
    requireAuth,
    express.raw({ type: ['image/*', 'application/octet-stream'], limit: '6mb' }),
    (req: AuthenticatedRequest, res) => {
      const bodyBuf = Buffer.isBuffer(req.body) ? req.body : Buffer.alloc(0);
      const saved = saveValidatedUpload(bodyBuf, 'image', { allowGif: true, maxBytes: 5 * 1024 * 1024 });
      if (!saved.ok) {
        return res.status(400).json({ error: saved.error });
      }
      res.json({ ok: true, url: saved.url, filename: saved.filename, mime: saved.mime });
    }
  );

  app.patch(
    '/api/profile',
    requireAuth,
    asyncHandler(async (req: AuthenticatedRequest, res) => {
      const schema = z.object({
        displayName: z.string().min(2).max(32).optional(),
        accentColor: z.string().regex(/^#[0-9A-Fa-f]{6}$/).optional(),
        avatarFrame: z.string().min(2).max(32).optional(),
        avatarUrl: z.string().max(280).nullable().optional(),
        bannerUrl: z.string().max(280).nullable().optional(),
        bio: z.string().max(280).optional(),
        socialLinks: z
          .object({
            steam: z.string().max(120).optional(),
            discord: z.string().max(60).optional(),
            twitch: z.string().max(120).optional(),
            youtube: z.string().max(120).optional(),
            x: z.string().max(120).optional(),
            faceit: z.string().max(120).optional(),
          })
          .optional(),
        usernameGradient: z.string().min(2).max(32).optional(),
        usernameColor: z.string().regex(/^#[0-9A-Fa-f]{6}$/).optional(),
        profileCardStyle: z.enum(['obsidian-glass', 'carbon-weave', 'royal-gold', 'stealth-minimal']).optional(),
        featuredAchievementIds: z.array(z.string().max(48)).max(4).optional(),
        featuredCosmeticIds: z.array(z.string().max(48)).max(4).optional(),
        featuredBadges: z.array(z.string().max(48)).max(5).optional(),
        profileBgSpeed: z.number().min(0.3).max(2.5).optional(),
        profileGlowIntensity: z.number().min(0.2).max(2.0).optional(),
        privacyProfilePublic: z.boolean().optional(),
        dmPrivacy: z.enum(['everyone', 'friends', 'nobody']).optional(),
        friendRequestPrivacy: z.enum(['everyone', 'nobody']).optional(),
        presencePrivacy: z.enum(['everyone', 'friends', 'nobody']).optional(),
        quietMode: z.boolean().optional(),
        notifSoundEnabled: z.boolean().optional(),
        notificationPrefs: z.record(z.string(), z.boolean()).optional(),
      });
      const parsed = schema.safeParse(req.body);
      if (!parsed.success) return res.status(400).json({ error: 'Invalid profile update' });

      const d = parsed.data;
      if (d.avatarUrl !== undefined && !isSafeProfileUrl(d.avatarUrl)) {
        return res.status(400).json({ error: 'Invalid avatar URL' });
      }
      if (d.bannerUrl !== undefined && !isSafeProfileUrl(d.bannerUrl)) {
        return res.status(400).json({ error: 'Invalid banner URL' });
      }

      const current = (await queryOne<Record<string, unknown>>('SELECT * FROM users WHERE id = $1', [
        req.user!.id,
      ]))!;
      const nextNotificationPrefs = d.notificationPrefs
        ? JSON.stringify({
            ...(JSON.parse(String(current.notification_prefs_json || '{}')) as Record<string, boolean>),
            ...d.notificationPrefs,
          })
        : null;

      await execute(
        `UPDATE users SET
          display_name = COALESCE($1, display_name),
          accent_color = COALESCE($2, accent_color),
          avatar_frame = COALESCE($3, avatar_frame),
          avatar_url = CASE WHEN $4 = 1 THEN $5 ELSE avatar_url END,
          banner_url = CASE WHEN $6 = 1 THEN $7 ELSE banner_url END,
          bio = COALESCE($8, bio),
          social_links_json = COALESCE($9, social_links_json),
          username_gradient = COALESCE($10, username_gradient),
          username_color = COALESCE($11, username_color),
          profile_card_style = COALESCE($12, profile_card_style),
          featured_achievement_ids_json = COALESCE($13, featured_achievement_ids_json),
          featured_cosmetic_ids_json = COALESCE($14, featured_cosmetic_ids_json),
          featured_badges_json = COALESCE($15, featured_badges_json),
          profile_bg_speed = COALESCE($16, profile_bg_speed),
          profile_glow_intensity = COALESCE($17, profile_glow_intensity),
          privacy_profile_public = COALESCE($18, privacy_profile_public),
          dm_privacy = COALESCE($19, dm_privacy),
          friend_request_privacy = COALESCE($20, friend_request_privacy),
          presence_privacy = COALESCE($21, presence_privacy),
          quiet_mode = COALESCE($22, quiet_mode),
          notif_sound_enabled = COALESCE($23, notif_sound_enabled),
          notification_prefs_json = COALESCE($24, notification_prefs_json)
         WHERE id = $25`,
        [
          d.displayName ?? null,
          d.accentColor ?? null,
          d.avatarFrame ?? null,
          d.avatarUrl !== undefined ? 1 : 0,
          d.avatarUrl ?? '',
          d.bannerUrl !== undefined ? 1 : 0,
          d.bannerUrl ?? null,
          d.bio ?? null,
          d.socialLinks ? JSON.stringify(d.socialLinks) : null,
          d.usernameGradient ?? null,
          d.usernameColor ?? null,
          d.profileCardStyle ?? null,
          d.featuredAchievementIds ? JSON.stringify(d.featuredAchievementIds) : null,
          d.featuredCosmeticIds ? JSON.stringify(d.featuredCosmeticIds) : null,
          d.featuredBadges ? JSON.stringify(d.featuredBadges) : null,
          d.profileBgSpeed ?? null,
          d.profileGlowIntensity ?? null,
          d.privacyProfilePublic === undefined ? null : d.privacyProfilePublic ? 1 : 0,
          d.dmPrivacy ?? null,
          d.friendRequestPrivacy ?? null,
          d.presencePrivacy ?? null,
          d.quietMode === undefined ? null : d.quietMode ? 1 : 0,
          d.notifSoundEnabled === undefined ? null : d.notifSoundEnabled ? 1 : 0,
          nextNotificationPrefs,
          req.user!.id,
        ]
      );

      const updated = (await queryOne<Record<string, unknown>>('SELECT * FROM users WHERE id = $1', [
        req.user!.id,
      ]))!;
      res.json({ user: await mapUserRow(updated) });
    })
  );

  // ---------------- SERVERS ----------------
  app.get(
    '/api/servers',
    asyncHandler(async (req: AuthenticatedRequest, res) => {
      const favSet = new Set<string>();
      if (req.user) {
        const favs = await queryAll<{ server_id: string }>(
          'SELECT server_id FROM favorite_servers WHERE user_id = $1',
          [req.user.id]
        );
        favs.forEach((f) => favSet.add(f.server_id));
      }

      const rows = await queryAll<Record<string, unknown>>(
        'SELECT * FROM servers ORDER BY players_online DESC, name ASC'
      );

      const liveMatchRows = await queryAll<{
        match_id: string;
        server_id: string;
        score_ct: number;
        score_t: number;
        lobby_id: string | null;
      }>(
        `SELECT m.id as match_id, m.server_id, m.score_ct, m.score_t, ml.id as lobby_id
         FROM matches m
         LEFT JOIN match_lobbies ml ON ml.match_id = m.id
         WHERE m.server_id IS NOT NULL AND m.status = 'live'
         ORDER BY m.started_at DESC`
      );

      const liveByServer = new Map<
        string,
        { scoreCt: number; scoreT: number; matchId: string; lobbyId: string | null }
      >();
      for (const lm of liveMatchRows) {
        if (!liveByServer.has(lm.server_id)) {
          liveByServer.set(lm.server_id, {
            scoreCt: Number(lm.score_ct || 0),
            scoreT: Number(lm.score_t || 0),
            matchId: String(lm.match_id),
            lobbyId: lm.lobby_id ? String(lm.lobby_id) : null,
          });
        }
      }

      const servers = rows.map((r) => {
        const id = String(r.id);
        const mapName = String(r.map);
        const players = Number(r.players_online);
        const liveInfo = liveByServer.get(id);
        const rawStatus = String(r.status);
        const effectiveStatus = liveInfo && rawStatus === 'online' ? 'live' : rawStatus;

        return {
          id,
          name: String(r.name),
          mode: String(r.mode),
          map: mapName,
          currentMap: mapName,
          host: String(r.host),
          port: Number(r.port),
          region: String(r.region),
          maxPlayers: Number(r.max_players),
          playersOnline: players,
          playerCount: players,
          latencyMs: r.latency_ms === null ? null : Number(r.latency_ms),
          status: effectiveStatus,
          liveScore: liveInfo ? { scoreCt: liveInfo.scoreCt, scoreT: liveInfo.scoreT, matchId: liveInfo.matchId } : null,
          activeLobbyId: liveInfo?.lobbyId ?? null,
          lastCheckedAt: r.last_checked_at ? String(r.last_checked_at) : null,
          queryError: r.query_error ? String(r.query_error) : null,
          isPrivate: Boolean(r.is_private),
          isFavorite: favSet.has(id),
          tickrate: Number(r.tickrate),
          vacSecured: Boolean(r.vac_secured),
        };
      });

      res.json({ servers });
    })
  );

  app.post(
    '/api/servers/refresh',
    asyncHandler(async (_req, res) => {
      const onlineCount = await refreshAllServers();
      const overview = await getOverviewStats();
      broadcastTelemetry('overview', overview);
      res.json({ ok: true, onlineCount, overview });
    })
  );

  app.post(
    '/api/servers/:id/favorite',
    requireAuth,
    asyncHandler(async (req: AuthenticatedRequest, res) => {
      const serverId = req.params.id;
      const exists = await queryOne('SELECT id FROM servers WHERE id = $1', [serverId]);
      if (!exists) return res.status(404).json({ error: 'Server not found' });

      const fav = await queryOne('SELECT 1 FROM favorite_servers WHERE user_id = $1 AND server_id = $2', [
        req.user!.id,
        serverId,
      ]);
      if (fav) {
        await execute('DELETE FROM favorite_servers WHERE user_id = $1 AND server_id = $2', [req.user!.id, serverId]);
        return res.json({ isFavorite: false });
      } else {
        await execute(
          'INSERT INTO favorite_servers (user_id, server_id, created_at) VALUES ($1, $2, $3) ON CONFLICT (user_id, server_id) DO NOTHING',
          [req.user!.id, serverId, new Date().toISOString()]
        );
        return res.json({ isFavorite: true });
      }
    })
  );

  // ---------------- LEADERBOARDS, RANKS & MATCHES ----------------
  app.get(
    '/api/ranks',
    asyncHandler(async (_req, res) => {
      const [ranks, distribution] = await Promise.all([getAllRanks(), getRankDistribution()]);
      res.json({ ranks, distribution });
    })
  );

  app.get(
    '/api/players/:id/elo-history',
    asyncHandler(async (req, res) => {
      const userId = req.params.id;
      const ranks = await getAllRanks();
      const rankById = new Map(ranks.map((r) => [r.id, r]));
      const rows = await queryAll<Record<string, unknown>>(
        'SELECT * FROM elo_history WHERE user_id = $1 ORDER BY created_at DESC LIMIT 80',
        [userId]
      );

      res.json({
        history: rows.map((h) => ({
          id: String(h.id),
          userId: String(h.user_id),
          matchId: h.match_id ? String(h.match_id) : null,
          eloBefore: Number(h.elo_before),
          eloAfter: Number(h.elo_after),
          delta: Number(h.delta),
          rankBeforeId: h.rank_before_id ? String(h.rank_before_id) : null,
          rankBeforeName: h.rank_before_id ? rankById.get(String(h.rank_before_id))?.name ?? null : null,
          rankAfterId: h.rank_after_id ? String(h.rank_after_id) : null,
          rankAfterName: h.rank_after_id ? rankById.get(String(h.rank_after_id))?.name ?? null : null,
          reason: String(h.reason),
          seasonId: h.season_id ? String(h.season_id) : null,
          actorId: h.actor_id ? String(h.actor_id) : null,
          createdAt: String(h.created_at),
        })),
      });
    })
  );

  app.get(
    '/api/players/:id/profile',
    asyncHandler(async (req: AuthenticatedRequest, res) => {
      const targetKey = req.params.id;
      const userRow = await queryOne<Record<string, unknown>>(
        'SELECT * FROM users WHERE id = $1 OR username = $2 LIMIT 1',
        [targetKey, targetKey]
      );
      if (!userRow) {
        return res.status(404).json({ error: 'Player not found' });
      }

      const targetId = String(userRow.id);
      const isSelf = req.user?.id === targetId;
      const isStaff = req.user ? hasMinimumRole(req.user.role, 'Helper') : false;

      if (!Boolean(userRow.privacy_profile_public) && !isSelf && !isStaff) {
        return res.status(403).json({
          error: 'This player profile is set to private.',
          isPrivate: true,
          basic: {
            id: targetId,
            displayName: String(userRow.display_name),
            avatarUrl: String(userRow.avatar_url || ''),
            avatarFrame: String(userRow.avatar_frame || 'default'),
          },
        });
      }

      const mappedUser = await mapUserRow(userRow);
      // Do not expose personal notificationPrefs to other players if privacy-sensitive
      if (!isSelf && !isStaff) {
        mappedUser.notificationPrefs = {
          matchResults: true,
          rankPromotions: true,
          clanWars: true,
          rewardDrops: true,
          friendActivity: true,
          systemAlerts: true,
        };
      }

      const [
        ladderRow,
        totalRankedRow,
        ps,
        mvpRow,
        matchRows,
        ranks,
        eloHistoryRows,
        inventoryRows,
        allAchievements,
        unlockedRows,
        friendRows,
      ] = await Promise.all([
        queryOne<{ c: number }>('SELECT COUNT(*)::int as c FROM users WHERE elo > $1', [mappedUser.elo]),
        queryOne<{ c: number }>('SELECT COUNT(*)::int as c FROM users'),
        queryOne<Record<string, unknown>>('SELECT * FROM player_statistics WHERE user_id = $1', [targetId]),
        queryOne<{ c: number }>('SELECT COUNT(*)::int as c FROM matches WHERE mvp_user_id = $1', [targetId]),
        queryAll<Record<string, unknown>>(
          `SELECT mp.team, mp.kills, mp.deaths, mp.assists, mp.adr, mp.hs_percent, mp.elo_delta,
                  m.id, m.map, m.mode, m.score_ct, m.score_t, m.status, m.mvp_user_id, m.started_at, m.ended_at,
                  COALESCE(s.name, 'NEXORA Server') as server_name
           FROM match_players mp
           JOIN matches m ON m.id = mp.match_id
           LEFT JOIN servers s ON s.id = m.server_id
           WHERE mp.user_id = $1
           ORDER BY m.started_at DESC
           LIMIT 25`,
          [targetId]
        ),
        getAllRanks(),
        queryAll<Record<string, unknown>>(
          'SELECT * FROM elo_history WHERE user_id = $1 ORDER BY created_at DESC LIMIT 80',
          [targetId]
        ),
        queryAll<Record<string, unknown>>(
          `SELECT ue.id, ue.cosmetic_id, ue.source, ue.created_at,
                  c.name, c.category, c.rarity, c.rarity_color, c.collection, c.primary_color, c.secondary_color, c.image_url, c.is_published
           FROM user_entitlements ue
           JOIN cosmetics c ON c.id = ue.cosmetic_id
           WHERE ue.user_id = $1
           ORDER BY ue.created_at DESC`,
          [targetId]
        ),
        queryAll<Record<string, unknown>>('SELECT * FROM achievements'),
        queryAll<{ achievement_id: string; unlocked_at: string }>(
          'SELECT achievement_id, unlocked_at FROM user_achievements WHERE user_id = $1',
          [targetId]
        ),
        queryAll<Record<string, unknown>>(
          `SELECT u.id, u.display_name, u.avatar_url, u.avatar_frame, u.elo, u.last_seen_at
           FROM friends f
           JOIN users u ON u.id = f.friend_id
           WHERE f.user_id = $1 AND f.status = 'accepted'
           ORDER BY u.elo DESC`,
          [targetId]
        ),
      ]);

      const ladderPosition = (ladderRow?.c ?? 0) + 1;
      const totalRankedPlayers = totalRankedRow?.c ?? 0;

      const wins = Number(ps?.wins ?? mappedUser.seasonWins ?? 0);
      const losses = Number(ps?.losses ?? mappedUser.seasonLosses ?? 0);
      const matchesPlayed = wins + losses;
      const kills = Number(ps?.kills ?? 0);
      const deaths = Number(ps?.deaths ?? 0);
      const headshots = Number(ps?.headshots ?? 0);
      const damageDealt = Number(ps?.damage_dealt ?? 0);
      const roundsPlayed = Math.max(1, Number(ps?.rounds_played ?? 1));
      const playtimeHours = Number(Number(ps?.playtime_hours ?? 0).toFixed(1));
      const winRate = matchesPlayed > 0 ? Math.round((wins / matchesPlayed) * 100) : 0;
      const kdRatio = deaths > 0 ? Number((kills / deaths).toFixed(2)) : kills;
      const hsPercent = kills > 0 ? Math.round((headshots / kills) * 100) : 0;
      const adr = Number((damageDealt / roundsPlayed).toFixed(1));
      const mvpCount = mvpRow?.c ?? 0;

      const recentMatches = matchRows.map((m) => {
        const scoreCt = Number(m.score_ct || 0);
        const scoreT = Number(m.score_t || 0);
        const team = String(m.team || 'CT');
        const isWin = team === 'CT' ? scoreCt > scoreT : scoreT > scoreCt;
        return {
          id: String(m.id),
          map: String(m.map),
          mode: String(m.mode),
          scoreCt,
          scoreT,
          status: String(m.status),
          serverName: String(m.server_name),
          team,
          kills: Number(m.kills || 0),
          deaths: Number(m.deaths || 0),
          assists: Number(m.assists || 0),
          adr: Number(m.adr || 0),
          hsPercent: Number(m.hs_percent || 0),
          eloDelta: Number(m.elo_delta || 0),
          isWin,
          isMvp: m.mvp_user_id === targetId,
          startedAt: String(m.started_at),
          endedAt: m.ended_at ? String(m.ended_at) : null,
        };
      });

      let currentWinStreak = 0;
      for (const rm of recentMatches) {
        if (rm.isWin) currentWinStreak += 1;
        else break;
      }

      const rankById = new Map(ranks.map((r) => [r.id, r]));
      const eloHistory = eloHistoryRows.map((h) => ({
        id: String(h.id),
        userId: String(h.user_id),
        matchId: h.match_id ? String(h.match_id) : null,
        eloBefore: Number(h.elo_before),
        eloAfter: Number(h.elo_after),
        delta: Number(h.delta),
        rankBeforeId: h.rank_before_id ? String(h.rank_before_id) : null,
        rankBeforeName: h.rank_before_id ? rankById.get(String(h.rank_before_id))?.name ?? null : null,
        rankAfterId: h.rank_after_id ? String(h.rank_after_id) : null,
        rankAfterName: h.rank_after_id ? rankById.get(String(h.rank_after_id))?.name ?? null : null,
        reason: String(h.reason),
        seasonId: h.season_id ? String(h.season_id) : null,
        actorId: h.actor_id ? String(h.actor_id) : null,
        createdAt: String(h.created_at),
      }));

      const unlockedMap = new Map(unlockedRows.map((r) => [r.achievement_id, r.unlocked_at]));
      const nowMs = Date.now();
      const activeThresholdMs = 20 * 60 * 1000;
      const lastSeenMs = userRow.last_seen_at ? new Date(String(userRow.last_seen_at)).getTime() : 0;

      let clan: Record<string, unknown> | null = null;
      if (mappedUser.clanId) {
        const cRow = await queryOne<Record<string, unknown>>(
          `SELECT c.*,
                  (SELECT COUNT(*)::int FROM clan_members cm WHERE cm.clan_id = c.id) as member_count,
                  (SELECT COUNT(*)::int FROM clan_territories ct WHERE ct.owner_clan_id = c.id) as territory_count
           FROM clans c WHERE c.id = $1`,
          [mappedUser.clanId]
        );
        if (cRow) {
          const mRows = await queryAll<Record<string, unknown>>(
            `SELECT cm.role as clan_role, cm.joined_at, u.id as user_id, u.display_name, u.avatar_url, u.elo
             FROM clan_members cm JOIN users u ON u.id = cm.user_id
             WHERE cm.clan_id = $1 ORDER BY u.elo DESC`,
            [mappedUser.clanId]
          );
          const hydratedMembers = await Promise.all(
            mRows.map(async (m) => {
              const uid = String(m.user_id);
              const melo = Number(m.elo || 1000);
              const { roles } = await getUserCustomRoles(uid);
              return {
                userId: uid,
                displayName: String(m.display_name),
                avatarUrl: String(m.avatar_url || ''),
                clanRole: String(m.clan_role),
                elo: melo,
                rankInfo: resolveRankForElo(melo, ranks).currentRank,
                customRoles: roles,
                joinedAt: String(m.joined_at),
              };
            })
          );
          clan = {
            id: String(cRow.id),
            name: String(cRow.name),
            tag: String(cRow.tag),
            description: String(cRow.description),
            accentColor: String(cRow.accent_color),
            elo: Number(cRow.elo),
            wins: Number(cRow.wins),
            losses: Number(cRow.losses),
            memberCount: Number(cRow.member_count),
            territoryCount: Number(cRow.territory_count),
            members: hydratedMembers,
          };
        }
      }

      res.json({
        user: mappedUser,
        ladderPosition,
        totalRankedPlayers,
        isOnline: nowMs - lastSeenMs < activeThresholdMs,
        stats: {
          matchesPlayed,
          wins,
          losses,
          winRate,
          kdRatio,
          hsPercent,
          adr,
          mvpCount,
          playtimeHours,
          currentWinStreak,
          kills,
          deaths,
          headshots,
        },
        eloHistory,
        recentMatches,
        inventory: inventoryRows.map((i) => ({
          id: String(i.id),
          cosmeticId: String(i.cosmetic_id),
          name: String(i.name),
          category: String(i.category),
          rarity: String(i.rarity),
          rarityColor: String(i.rarity_color || i.primary_color || '#659BFF'),
          collection: i.collection ? String(i.collection) : undefined,
          primaryColor: String(i.primary_color),
          secondaryColor: String(i.secondary_color),
          imageUrl: i.image_url ? String(i.image_url) : null,
          isPublished: Boolean(i.is_published),
          source: String(i.source),
          createdAt: String(i.created_at),
        })),
        achievements: allAchievements.map((a) => ({
          id: String(a.id),
          title: String(a.title),
          titleMn: String(a.title_mn),
          description: String(a.description),
          descriptionMn: String(a.description_mn),
          rewardPoints: Number(a.reward_points),
          rarity: String(a.rarity),
          unlocked: unlockedMap.has(String(a.id)),
          unlockedAt: unlockedMap.get(String(a.id)) ?? null,
        })),
        friends: friendRows.map((f) => {
          const fSeen = f.last_seen_at ? new Date(String(f.last_seen_at)).getTime() : 0;
          const fElo = Number(f.elo || 1000);
          return {
            userId: String(f.id),
            displayName: String(f.display_name),
            avatarUrl: String(f.avatar_url || ''),
            avatarFrame: String(f.avatar_frame || 'default'),
            elo: fElo,
            rankInfo: resolveRankForElo(fElo, ranks).currentRank,
            isOnline: nowMs - fSeen < activeThresholdMs,
          };
        }),
        clan,
      });
    })
  );

  app.post(
    '/api/friends',
    requireAuth,
    asyncHandler(async (req: AuthenticatedRequest, res) => {
      const schema = z.object({ friendId: z.string().min(1).max(64) });
      const parsed = schema.safeParse(req.body);
      if (!parsed.success) return res.status(400).json({ error: 'Invalid friendId' });
      const friendId = parsed.data.friendId;
      if (friendId === req.user!.id) return res.status(400).json({ error: 'Cannot add yourself as a friend' });
      const target = await queryOne('SELECT id FROM users WHERE id = $1', [friendId]);
      if (!target) return res.status(404).json({ error: 'User not found' });

      const now = new Date().toISOString();
      await execute(
        `INSERT INTO friends (user_id, friend_id, status, created_at)
         VALUES ($1, $2, 'accepted', $3)
         ON CONFLICT (user_id, friend_id) DO NOTHING`,
        [req.user!.id, friendId, now]
      );
      res.json({ ok: true });
    })
  );

  app.delete(
    '/api/friends/:id',
    requireAuth,
    asyncHandler(async (req: AuthenticatedRequest, res) => {
      await execute('DELETE FROM friends WHERE user_id = $1 AND friend_id = $2', [req.user!.id, req.params.id]);
      res.json({ ok: true });
    })
  );

  app.get(
    '/api/leaderboards',
    asyncHandler(async (req, res) => {
      const period = String(req.query.period || 'overall');
      const rankFilter = typeof req.query.rankId === 'string' && req.query.rankId ? req.query.rankId : null;
      const orderClause =
        period === 'weekly'
          ? 'ps.weekly_elo_delta DESC, u.elo DESC'
          : period === 'monthly'
          ? 'ps.monthly_elo_delta DESC, u.elo DESC'
          : period === 'seasonal'
          ? 'u.seasonal_elo DESC, u.season_wins DESC'
          : period === 'hof'
          ? 'ps.playtime_hours DESC, u.elo DESC'
          : 'u.elo DESC';

      const [rows, ranks] = await Promise.all([
        queryAll<Record<string, unknown>>(
          `SELECT u.id as user_id, u.display_name, u.avatar_url, u.elo, u.peak_elo, u.seasonal_elo,
                  u.placement_matches_played, u.division,
                  ps.wins, ps.losses, ps.kills, ps.deaths, ps.headshots, ps.damage_dealt, ps.rounds_played, ps.playtime_hours,
                  c.tag as clan_tag
           FROM users u
           JOIN player_statistics ps ON ps.user_id = u.id
           LEFT JOIN clan_members cm ON cm.user_id = u.id
           LEFT JOIN clans c ON c.id = cm.clan_id
           ORDER BY ${orderClause}
           LIMIT 50`
        ),
        getAllRanks(),
      ]);

      const mapped = await Promise.all(
        rows.map(async (r, idx) => {
          const kills = Number(r.kills || 0);
          const deaths = Math.max(1, Number(r.deaths || 1));
          const headshots = Number(r.headshots || 0);
          const rounds = Math.max(1, Number(r.rounds_played || 1));
          const userId = String(r.user_id);
          const elo = period === 'seasonal' ? Number(r.seasonal_elo ?? r.elo) : Number(r.elo);
          const rankInfo = resolveRankForElo(elo, ranks);
          const { roles: customRoles } = await getUserCustomRoles(userId);
          return {
            rank: idx + 1,
            userId,
            displayName: String(r.display_name),
            avatarUrl: String(r.avatar_url || ''),
            clanTag: r.clan_tag ? String(r.clan_tag) : null,
            elo: Number(r.elo),
            peakElo: Number(r.peak_elo ?? r.elo),
            seasonalElo: Number(r.seasonal_elo ?? r.elo),
            placementMatchesPlayed: Number(r.placement_matches_played ?? 0),
            division: rankInfo.currentRank.name,
            rankInfo: rankInfo.currentRank,
            nextRank: rankInfo.nextRank,
            customRoles,
            wins: Number(r.wins),
            losses: Number(r.losses),
            kdRatio: Number((kills / deaths).toFixed(2)),
            hsPercent: kills > 0 ? Math.round((headshots / kills) * 100) : 0,
            adr: Number((Number(r.damage_dealt || 0) / rounds).toFixed(1)),
            playtimeHours: Number(Number(r.playtime_hours || 0).toFixed(1)),
          };
        })
      );

      const entries = rankFilter ? mapped.filter((e) => e.rankInfo?.id === rankFilter) : mapped;
      res.json({ entries, period });
    })
  );

  app.get(
    '/api/matches',
    asyncHandler(async (_req, res) => {
      const rows = await queryAll<Record<string, unknown>>(
        `SELECT m.*, s.name as server_name, u.display_name as mvp_name
         FROM matches m
         LEFT JOIN servers s ON s.id = m.server_id
         LEFT JOIN users u ON u.id = m.mvp_user_id
         ORDER BY m.started_at DESC
         LIMIT 25`
      );

      res.json({
        matches: rows.map((r) => ({
          id: String(r.id),
          map: String(r.map),
          mode: String(r.mode),
          scoreCt: Number(r.score_ct),
          scoreT: Number(r.score_t),
          status: String(r.status),
          serverName: String(r.server_name || 'NEXORA Server'),
          startedAt: String(r.started_at),
          endedAt: r.ended_at ? String(r.ended_at) : null,
          mvpName: r.mvp_name ? String(r.mvp_name) : null,
        })),
      });
    })
  );

  // ---------------- COSMETICS, LOADOUTS, SHOP ----------------
  const cosmeticQueryCache = new Map<string, { expiresAt: number; payload: unknown }>();
  let cachedFacetsVersion = -1;
  let cachedFacets: {
    categoryCounts: Record<string, number>;
    rarities: Array<{ name: string; color: string; count: number }>;
    collections: Array<{ id: string; name: string; imageUrl: string | null; itemCount: number; lastSyncedAt: string | null }>;
  } | null = null;
  const PUBLISHED_COSMETIC_WHERE = `source_name = 'ByMykel CSGO-API' AND is_published = 1 AND is_enabled = 1 AND image_status = 'verified' AND image_url IS NOT NULL`;

  async function getCosmeticFacets() {
    const ver = getCosmeticCatalogCacheVersion();
    if (cachedFacets && cachedFacetsVersion === ver) {
      return cachedFacets;
    }

    const [catRows, rarRows, colRows] = await Promise.all([
      queryAll<{ category: string; c: number }>(
        `SELECT category, COUNT(*)::int as c FROM cosmetics WHERE ${PUBLISHED_COSMETIC_WHERE} GROUP BY category`
      ),
      queryAll<{ name: string; color: string; count: number }>(
        `SELECT rarity as name, MAX(rarity_color) as color, COUNT(*)::int as count
         FROM cosmetics
         WHERE ${PUBLISHED_COSMETIC_WHERE}
         GROUP BY rarity
         ORDER BY count DESC`
      ),
      queryAll<Record<string, unknown>>(
        `SELECT cc.id, cc.name, cc.image_url, cc.last_synced_at, agg.verified_count
         FROM (
           SELECT collection, COUNT(*)::int as verified_count
           FROM cosmetics
           WHERE ${PUBLISHED_COSMETIC_WHERE}
           GROUP BY collection
         ) agg
         JOIN cosmetic_collections cc ON cc.name = agg.collection
         ORDER BY agg.verified_count DESC, cc.name ASC
         LIMIT 80`
      ),
    ]);

    const categoryCounts: Record<string, number> = {};
    for (const r of catRows) categoryCounts[r.category] = r.c;

    cachedFacets = {
      categoryCounts,
      rarities: rarRows,
      collections: colRows.map((c) => ({
        id: String(c.id),
        name: String(c.name),
        imageUrl: c.image_url ? String(c.image_url) : null,
        itemCount: Number(c.verified_count || 0),
        lastSyncedAt: c.last_synced_at ? String(c.last_synced_at) : null,
      })),
    };
    cachedFacetsVersion = ver;
    return cachedFacets;
  }

  app.get(
    '/api/cosmetics/featured',
    asyncHandler(async (_req, res) => {
      const rows = await queryAll<Record<string, unknown>>(
        `SELECT * FROM cosmetics
         WHERE ${PUBLISHED_COSMETIC_WHERE} AND featured = 1
         ORDER BY points_price DESC, name ASC
         LIMIT 40`
      );

      const seenNames = new Set<string>();
      const uniqueFeatured: Array<Record<string, unknown>> = [];
      for (const r of rows) {
        const n = String(r.name || '');
        if (seenNames.has(n)) continue;
        seenNames.add(n);
        uniqueFeatured.push(r);
        if (uniqueFeatured.length >= 6) break;
      }

      if (uniqueFeatured.length < 5) {
        const extraRows = await queryAll<Record<string, unknown>>(
          `SELECT * FROM cosmetics
           WHERE ${PUBLISHED_COSMETIC_WHERE}
           ORDER BY featured DESC, points_price DESC, name ASC
           LIMIT 30`
        );
        for (const r of extraRows) {
          const n = String(r.name || '');
          if (seenNames.has(n)) continue;
          seenNames.add(n);
          uniqueFeatured.push(r);
          if (uniqueFeatured.length >= 5) break;
        }
      }

      res.json({ cosmetics: uniqueFeatured.map(mapCosmeticRow) });
    })
  );

  app.get(
    '/api/cosmetics/collections',
    asyncHandler(async (_req, res) => {
      const rows = await queryAll<Record<string, unknown>>(
        `SELECT cc.id, cc.name, cc.image_url, cc.last_synced_at, COALESCE(agg.verified_count, cc.item_count)::int as total_count
         FROM cosmetic_collections cc
         LEFT JOIN (
           SELECT collection, COUNT(*)::int as verified_count
           FROM cosmetics
           WHERE ${PUBLISHED_COSMETIC_WHERE}
           GROUP BY collection
         ) agg ON agg.collection = cc.name
         ORDER BY cc.name ASC`
      );

      res.json({
        collections: rows.map((r) => ({
          id: String(r.id),
          name: String(r.name),
          imageUrl: r.image_url ? String(r.image_url) : null,
          itemCount: Number(r.total_count || 0),
          lastSyncedAt: r.last_synced_at ? String(r.last_synced_at) : null,
        })),
      });
    })
  );

  app.get(
    '/api/cosmetics',
    asyncHandler(async (req, res) => {
      const page = Math.max(1, Math.min(Number(req.query.page || 1) || 1, 1000));
      const limit = Math.max(1, Math.min(Number(req.query.limit || 48) || 48, 100));
      const category = typeof req.query.category === 'string' ? req.query.category.trim() : 'All';
      const rarity = typeof req.query.rarity === 'string' ? req.query.rarity.trim() : 'All';
      const collection = typeof req.query.collection === 'string' ? req.query.collection.trim() : 'All';
      const wear = typeof req.query.wear === 'string' ? req.query.wear.trim() : 'All';
      const stattrak = req.query.stattrak === 'true';
      const souvenir = req.query.souvenir === 'true';
      const featuredOnly = req.query.featured === 'true';
      const q = typeof req.query.q === 'string' ? req.query.q.trim().slice(0, 80) : '';
      const sort = typeof req.query.sort === 'string' ? req.query.sort.trim() : 'featured';
      const idsParam = typeof req.query.ids === 'string' ? req.query.ids.trim() : '';

      const cacheKey = `${getCosmeticCatalogCacheVersion()}|${page}|${limit}|${category}|${rarity}|${collection}|${wear}|${stattrak}|${souvenir}|${featuredOnly}|${q}|${sort}|${idsParam}`;
      const cached = cosmeticQueryCache.get(cacheKey);
      if (cached && cached.expiresAt > Date.now()) {
        res.setHeader('Cache-Control', 'public, max-age=15');
        return res.json(cached.payload);
      }

      const conditions: string[] = [PUBLISHED_COSMETIC_WHERE];
      const params: unknown[] = [];

      if (idsParam) {
        const idList = idsParam
          .split(',')
          .map((s) => s.trim())
          .filter(Boolean)
          .slice(0, 80);
        if (idList.length === 0) {
          return res.json({
            cosmetics: [],
            total: 0,
            page: 1,
            limit,
            totalPages: 1,
            categoryCounts: {},
            rarities: [],
            collections: [],
          });
        }
        params.push(idList);
        conditions.push(`id = ANY($${params.length}::text[])`);
      }

      if (category && category !== 'All') {
        params.push(category);
        conditions.push(`category = $${params.length}`);
      }
      if (rarity && rarity !== 'All') {
        params.push(rarity);
        conditions.push(`rarity = $${params.length}`);
      }
      if (collection && collection !== 'All') {
        params.push(collection);
        const colIdx = params.length;
        params.push(`%${collection}%`);
        const colLikeIdx = params.length;
        conditions.push(`(collection = $${colIdx} OR collections_json ILIKE $${colLikeIdx})`);
      }
      if (wear && wear !== 'All') {
        params.push(`%${wear}%`);
        conditions.push(`wears_json ILIKE $${params.length}`);
      }
      if (stattrak) {
        conditions.push('stattrak_available = 1');
      }
      if (souvenir) {
        conditions.push('souvenir_available = 1');
      }
      if (featuredOnly) {
        conditions.push('featured = 1');
      }
      if (q) {
        params.push(`%${q}%`);
        const qIdx = params.length;
        conditions.push(`(name ILIKE $${qIdx} OR collection ILIKE $${qIdx} OR COALESCE(weapon_name, '') ILIKE $${qIdx})`);
      }

      const whereSql = `WHERE ${conditions.join(' AND ')}`;
      const orderMap: Record<string, string> = {
        featured: 'featured DESC, points_price DESC, name ASC',
        price_desc: 'points_price DESC, name ASC',
        price_asc: 'points_price ASC, name ASC',
        name_asc: 'name ASC',
        rarity: 'points_price DESC, featured DESC, name ASC',
      };
      const orderSql = orderMap[sort] || orderMap.featured;

      const totalRow = await queryOne<{ c: number }>(`SELECT COUNT(*)::int as c FROM cosmetics ${whereSql}`, params);
      const total = totalRow?.c ?? 0;
      const totalPages = Math.max(1, Math.ceil(total / limit));
      const safePage = Math.min(page, totalPages);
      const offset = (safePage - 1) * limit;

      const limitIdx = params.length + 1;
      const offsetIdx = params.length + 2;
      const [rows, facets] = await Promise.all([
        queryAll<Record<string, unknown>>(
          `SELECT * FROM cosmetics ${whereSql} ORDER BY ${orderSql} LIMIT $${limitIdx} OFFSET $${offsetIdx}`,
          [...params, limit, offset]
        ),
        getCosmeticFacets(),
      ]);

      const payload = {
        cosmetics: rows.map(mapCosmeticRow),
        total,
        page: safePage,
        limit,
        totalPages,
        categoryCounts: facets.categoryCounts,
        rarities: facets.rarities,
        collections: facets.collections,
      };

      if (cosmeticQueryCache.size > 120) cosmeticQueryCache.clear();
      cosmeticQueryCache.set(cacheKey, { expiresAt: Date.now() + 20000, payload });
      res.setHeader('Cache-Control', 'public, max-age=15');
      res.json(payload);
    })
  );

  app.get(
    '/api/cosmetics/:id',
    asyncHandler(async (req, res) => {
      const row = await queryOne<Record<string, unknown>>(
        `SELECT * FROM cosmetics WHERE id = $1 AND ${PUBLISHED_COSMETIC_WHERE}`,
        [req.params.id]
      );
      if (!row) return res.status(404).json({ error: 'Cosmetic item not found' });
      res.json({ cosmetic: mapCosmeticRow(row) });
    })
  );

  app.get(
    '/api/search',
    asyncHandler(async (req: AuthenticatedRequest, res) => {
      const q = typeof req.query.q === 'string' ? req.query.q.trim().slice(0, 60) : '';
      if (!q) {
        return res.json({
          cosmetics: [],
          players: [],
          friends: [],
          clans: [],
          servers: [],
          tournaments: [],
          matches: [],
          channels: [],
        });
      }
      const like = `%${q}%`;

      const [cosmeticRows, players, friends, clans, servers, tournaments, matches, channels] = await Promise.all([
        queryAll<Record<string, unknown>>(
          `SELECT * FROM cosmetics
           WHERE ${PUBLISHED_COSMETIC_WHERE}
             AND (name ILIKE $1 OR collection ILIKE $1 OR COALESCE(weapon_name, '') ILIKE $1)
           ORDER BY featured DESC, points_price DESC
           LIMIT 6`,
          [like]
        ),
        queryAll<Record<string, unknown>>(
          `SELECT id, display_name, avatar_url, elo, division FROM users
           WHERE deleted_at IS NULL AND (display_name ILIKE $1 OR username ILIKE $1)
           ORDER BY elo DESC LIMIT 6`,
          [like]
        ),
        req.user
          ? queryAll<Record<string, unknown>>(
              `SELECT u.id, u.display_name, u.avatar_url, u.elo
               FROM friends f JOIN users u ON u.id = f.friend_id
               WHERE f.user_id = $1 AND f.status = 'accepted' AND u.display_name ILIKE $2
               LIMIT 5`,
              [req.user.id, like]
            )
          : Promise.resolve([]),
        queryAll<Record<string, unknown>>(
          `SELECT id, name, tag, elo, accent_color FROM clans
           WHERE name ILIKE $1 OR tag ILIKE $1 ORDER BY elo DESC LIMIT 5`,
          [like]
        ),
        queryAll<Record<string, unknown>>(
          `SELECT id, name, mode, map, status, players_online, max_players FROM servers
           WHERE name ILIKE $1 OR mode ILIKE $1 OR map ILIKE $1 LIMIT 5`,
          [like]
        ),
        queryAll<Record<string, unknown>>(
          `SELECT id, title, title_mn, format, status FROM tournaments
           WHERE title ILIKE $1 OR title_mn ILIKE $1 ORDER BY starts_at DESC LIMIT 5`,
          [like]
        ),
        queryAll<Record<string, unknown>>(
          `SELECT id, map, mode, score_ct, score_t, status FROM matches
           WHERE map ILIKE $1 OR mode ILIKE $1 OR id ILIKE $1
           ORDER BY started_at DESC LIMIT 5`,
          [like]
        ),
        queryAll<Record<string, unknown>>(
          `SELECT id, slug, name, name_mn, category FROM chat_channels
           WHERE category = 'community' AND is_private = 0 AND is_archived = 0
             AND (name ILIKE $1 OR name_mn ILIKE $1 OR slug ILIKE $1)
           ORDER BY sort_order ASC LIMIT 5`,
          [like]
        ),
      ]);

      res.json({
        cosmetics: cosmeticRows.map(mapCosmeticRow),
        players,
        friends,
        clans,
        servers,
        tournaments,
        matches,
        channels,
      });
    })
  );

  app.get(
    '/api/loadouts',
    asyncHandler(async (req: AuthenticatedRequest, res) => {
      const userId = req.user?.id;
      const [loadouts, presets] = userId
        ? await Promise.all([
            queryAll<Record<string, unknown>>('SELECT * FROM loadouts WHERE user_id = $1', [userId]),
            queryAll<Record<string, unknown>>('SELECT * FROM saved_presets WHERE user_id = $1 ORDER BY created_at DESC', [
              userId,
            ]),
          ])
        : [[], []];

      const cosmeticIds = new Set<string>();
      for (const l of loadouts) {
        if (l.cosmetic_id) cosmeticIds.add(String(l.cosmetic_id));
        if (l.charm_id) cosmeticIds.add(String(l.charm_id));
      }
      for (const p of presets) {
        try {
          const cfg = JSON.parse(String(p.config_json || '{}')) as { cosmeticId?: string };
          if (cfg.cosmeticId) cosmeticIds.add(cfg.cosmeticId);
        } catch {
          // ignore
        }
      }

      const hydratedCosmetics: Record<string, ReturnType<typeof mapCosmeticRow>> = {};
      if (cosmeticIds.size > 0) {
        const idsArr = Array.from(cosmeticIds);
        const rows = await queryAll<Record<string, unknown>>(
          `SELECT * FROM cosmetics WHERE id = ANY($1::text[]) AND ${PUBLISHED_COSMETIC_WHERE}`,
          [idsArr]
        );
        for (const r of rows) {
          const mapped = mapCosmeticRow(r);
          hydratedCosmetics[mapped.id] = mapped;
        }
      }

      res.json({
        loadouts: loadouts
          .filter((l) => Boolean(hydratedCosmetics[String(l.cosmetic_id)]))
          .map((l) => ({
            id: String(l.id),
            side: String(l.side),
            slot: String(l.slot),
            cosmeticId: String(l.cosmetic_id),
            wearFloat: Number(l.wear_float),
            patternSeed: Number(l.pattern_seed),
            statTrak: Boolean(l.stat_trak),
            statTrakKills: Number(l.stat_trak_kills),
            nameTag: String(l.name_tag),
            stickerId: l.sticker_id ? String(l.sticker_id) : null,
            charmId: l.charm_id ? String(l.charm_id) : null,
          })),
        presets: presets.map((p) => ({
          id: String(p.id),
          name: String(p.name),
          config: JSON.parse(String(p.config_json)),
          shareCode: String(p.share_code),
          createdAt: String(p.created_at),
        })),
        hydratedCosmetics,
      });
    })
  );

  app.post(
    '/api/loadouts',
    requireAuth,
    asyncHandler(async (req: AuthenticatedRequest, res) => {
      const schema = z.object({
        side: z.enum(['CT', 'T']),
        slot: z.string().min(1).max(32),
        cosmeticId: z.string().min(1),
        wearFloat: z.number().min(0).max(1),
        patternSeed: z.number().int().min(0).max(999),
        statTrak: z.boolean(),
        statTrakKills: z.number().int().min(0).max(999999).default(0),
        nameTag: z.string().max(24).default(''),
        stickerId: z.string().nullable().optional(),
        charmId: z.string().nullable().optional(),
      });
      const parsed = schema.safeParse(req.body);
      if (!parsed.success) return res.status(400).json({ error: 'Invalid loadout configuration' });

      const d = parsed.data;
      const cosExists = await queryOne(`SELECT id FROM cosmetics WHERE id = $1 AND ${PUBLISHED_COSMETIC_WHERE}`, [
        d.cosmeticId,
      ]);
      if (!cosExists) return res.status(404).json({ error: 'Published CS2 cosmetic not found' });

      const now = new Date().toISOString();
      await execute(
        `INSERT INTO loadouts (id, user_id, side, slot, cosmetic_id, wear_float, pattern_seed, stat_trak, stat_trak_kills, name_tag, sticker_id, charm_id, updated_at)
         VALUES ($1, $2, $3, $4, $5, $6, $7, $8, $9, $10, $11, $12, $13)
         ON CONFLICT(user_id, side, slot) DO UPDATE SET
           cosmetic_id = EXCLUDED.cosmetic_id,
           wear_float = EXCLUDED.wear_float,
           pattern_seed = EXCLUDED.pattern_seed,
           stat_trak = EXCLUDED.stat_trak,
           stat_trak_kills = EXCLUDED.stat_trak_kills,
           name_tag = EXCLUDED.name_tag,
           sticker_id = EXCLUDED.sticker_id,
           charm_id = EXCLUDED.charm_id,
           updated_at = EXCLUDED.updated_at`,
        [
          crypto.randomUUID(),
          req.user!.id,
          d.side,
          d.slot,
          d.cosmeticId,
          d.wearFloat,
          d.patternSeed,
          d.statTrak ? 1 : 0,
          d.statTrakKills,
          d.nameTag,
          d.stickerId ?? null,
          d.charmId ?? null,
          now,
        ]
      );

      res.json({ ok: true });
    })
  );

  app.post(
    '/api/presets',
    requireAuth,
    asyncHandler(async (req: AuthenticatedRequest, res) => {
      const schema = z.object({
        name: z.string().min(2).max(40),
        config: z.record(z.string(), z.unknown()),
      });
      const parsed = schema.safeParse(req.body);
      if (!parsed.success) return res.status(400).json({ error: 'Invalid preset payload' });

      const id = crypto.randomUUID();
      const shareCode = `NX-${crypto.randomBytes(4).toString('hex').toUpperCase()}`;
      await execute(
        `INSERT INTO saved_presets (id, user_id, name, config_json, share_code, created_at) VALUES ($1, $2, $3, $4, $5, $6)`,
        [id, req.user!.id, parsed.data.name, JSON.stringify(parsed.data.config), shareCode, new Date().toISOString()]
      );

      res.json({ ok: true, id, shareCode });
    })
  );

  app.get(
    '/api/shop/inventory',
    requireAuth,
    asyncHandler(async (req: AuthenticatedRequest, res) => {
      const [entitlements, wishlist] = await Promise.all([
        queryAll(
          `SELECT ue.*, c.name, c.category, c.rarity, c.rarity_color, c.primary_color, c.collection, c.image_url, c.is_published
           FROM user_entitlements ue
           JOIN cosmetics c ON c.id = ue.cosmetic_id
           WHERE ue.user_id = $1
           ORDER BY ue.created_at DESC`,
          [req.user!.id]
        ),
        queryAll<{ cosmetic_id: string }>('SELECT cosmetic_id FROM wishlist_items WHERE user_id = $1', [req.user!.id]),
      ]);

      res.json({ entitlements, wishlistIds: wishlist.map((w) => w.cosmetic_id) });
    })
  );

  app.post(
    '/api/shop/wishlist',
    requireAuth,
    asyncHandler(async (req: AuthenticatedRequest, res) => {
      const schema = z.object({ cosmeticId: z.string().min(1) });
      const parsed = schema.safeParse(req.body);
      if (!parsed.success) return res.status(400).json({ error: 'Invalid cosmeticId' });

      const exists = await queryOne('SELECT 1 FROM wishlist_items WHERE user_id = $1 AND cosmetic_id = $2', [
        req.user!.id,
        parsed.data.cosmeticId,
      ]);
      if (exists) {
        await execute('DELETE FROM wishlist_items WHERE user_id = $1 AND cosmetic_id = $2', [
          req.user!.id,
          parsed.data.cosmeticId,
        ]);
        return res.json({ wishlisted: false });
      }
      await execute(
        `INSERT INTO wishlist_items (user_id, cosmetic_id, created_at) VALUES ($1, $2, $3)
         ON CONFLICT (user_id, cosmetic_id) DO NOTHING`,
        [req.user!.id, parsed.data.cosmeticId, new Date().toISOString()]
      );
      return res.json({ wishlisted: true });
    })
  );

  app.post(
    '/api/shop/redeem',
    requireAuth,
    asyncHandler(async (req: AuthenticatedRequest, res) => {
      const schema = z.object({
        cosmeticId: z.string().min(1),
        recipientUserId: z.string().optional(),
      });
      const parsed = schema.safeParse(req.body);
      if (!parsed.success) return res.status(400).json({ error: 'Invalid redemption payload' });

      const cosmetic = await queryOne<{
        id: string;
        name: string;
        points_price: number;
        duration_days: number | null;
        category: string;
      }>(`SELECT * FROM cosmetics WHERE id = $1 AND ${PUBLISHED_COSMETIC_WHERE}`, [parsed.data.cosmeticId]);
      if (!cosmetic) return res.status(404).json({ error: 'Published CS2 cosmetic item not found' });

      const targetUserId = parsed.data.recipientUserId || req.user!.id;
      const targetExists = await queryOne('SELECT id FROM users WHERE id = $1', [targetUserId]);
      if (!targetExists) return res.status(404).json({ error: 'Recipient user not found' });

      const txResult = await withTransaction(async () => {
        const resTx = await applyAtomicPointsTransaction({
          userId: req.user!.id,
          amount: -cosmetic.points_price,
          type: parsed.data.recipientUserId ? 'shop_gift' : 'shop_redemption',
          description: `Redeemed ${cosmetic.name}`,
        });
        if (!resTx.ok) return resTx;

        const expiresAt = cosmetic.duration_days
          ? new Date(Date.now() + cosmetic.duration_days * 24 * 60 * 60 * 1000).toISOString()
          : null;

        await execute(
          `INSERT INTO user_entitlements (id, user_id, cosmetic_id, source, gifted_by, expires_at, created_at)
           VALUES ($1, $2, $3, $4, $5, $6, $7)`,
          [
            crypto.randomUUID(),
            targetUserId,
            cosmetic.id,
            parsed.data.recipientUserId ? 'gift' : 'shop',
            parsed.data.recipientUserId ? req.user!.id : null,
            expiresAt,
            new Date().toISOString(),
          ]
        );
        return resTx;
      });

      if (!txResult.ok) {
        return res.status(400).json({ error: txResult.error, newBalance: txResult.newBalance });
      }

      res.json({ ok: true, newBalance: txResult.newBalance });
    })
  );

  app.post(
    '/api/shop/code',
    requireAuth,
    asyncHandler(async (req: AuthenticatedRequest, res) => {
      const schema = z.object({ code: z.string().min(3).max(40) });
      const parsed = schema.safeParse(req.body);
      if (!parsed.success) return res.status(400).json({ error: 'Invalid code format' });

      const code = parsed.data.code.trim().toUpperCase();

      const outcome = await withTransaction(async () => {
        const row = await queryOne<{
          code: string;
          points_amount: number;
          max_uses: number;
          uses_count: number;
          expires_at: string | null;
        }>('SELECT * FROM gift_codes WHERE code = $1 FOR UPDATE', [code]);

        if (!row) return { status: 404 as const, body: { error: 'Redemption code not found' } };
        if (row.uses_count >= row.max_uses) return { status: 400 as const, body: { error: 'Code usage limit reached' } };
        if (row.expires_at && new Date(row.expires_at).getTime() < Date.now()) {
          return { status: 400 as const, body: { error: 'Code expired' } };
        }

        const txRes = await applyAtomicPointsTransaction({
          userId: req.user!.id,
          amount: row.points_amount,
          type: 'promo_code',
          description: `Redeemed promo code ${row.code}`,
          referenceId: `code_${row.code}_${req.user!.id}`,
        });
        if (!txRes.ok) {
          return { status: 409 as const, body: { error: txRes.error } };
        }
        await execute('UPDATE gift_codes SET uses_count = uses_count + 1 WHERE code = $1', [row.code]);
        return { status: 200 as const, body: { ok: true, pointsAwarded: row.points_amount, newBalance: txRes.newBalance } };
      });

      res.status(outcome.status).json(outcome.body);
    })
  );

  // ---------------- REWARDS, CHECK-IN, CHALLENGES, ACHIEVEMENTS ----------------
  app.get(
    '/api/rewards/overview',
    asyncHandler(async (req: AuthenticatedRequest, res) => {
      const [challenges, achievements, ledger] = await Promise.all([
        queryAll<Record<string, unknown>>('SELECT * FROM challenges'),
        queryAll<Record<string, unknown>>('SELECT * FROM achievements'),
        req.user
          ? queryAll<Record<string, unknown>>(
              'SELECT * FROM reward_transactions WHERE user_id = $1 ORDER BY created_at DESC LIMIT 30',
              [req.user.id]
            )
          : Promise.resolve([]),
      ]);

      const claimedChallenges = new Set<string>();
      const progressMap = new Map<string, number>();
      const unlockedAchievements = new Map<string, string>();
      const todayKey = `checkin_${req.user?.id}_${new Date().toISOString().slice(0, 10)}`;
      let checkedInToday = false;

      if (req.user) {
        const [uc, ua, checkinRow] = await Promise.all([
          queryAll<{ challenge_id: string; progress_value: number; claimed: number }>(
            'SELECT challenge_id, progress_value, claimed FROM user_challenges WHERE user_id = $1',
            [req.user.id]
          ),
          queryAll<{ achievement_id: string; unlocked_at: string }>(
            'SELECT achievement_id, unlocked_at FROM user_achievements WHERE user_id = $1',
            [req.user.id]
          ),
          queryOne('SELECT 1 FROM reward_transactions WHERE reference_id = $1', [todayKey]),
        ]);
        uc.forEach((r) => {
          if (r.claimed) claimedChallenges.add(r.challenge_id);
          progressMap.set(r.challenge_id, r.progress_value);
        });
        ua.forEach((r) => unlockedAchievements.set(r.achievement_id, r.unlocked_at));
        checkedInToday = Boolean(checkinRow);
      }

      res.json({
        checkedInToday,
        ledger: ledger.map((l) => ({
          id: String(l.id),
          amount: Number(l.amount),
          balanceAfter: Number(l.balance_after),
          type: String(l.type),
          description: String(l.description),
          referenceId: l.reference_id ? String(l.reference_id) : null,
          createdAt: String(l.created_at),
        })),
        challenges: challenges.map((c) => ({
          id: String(c.id),
          title: String(c.title),
          titleMn: String(c.title_mn),
          description: String(c.description),
          descriptionMn: String(c.description_mn),
          rewardPoints: Number(c.reward_points),
          targetValue: Number(c.target_value),
          progressValue: progressMap.get(String(c.id)) ?? 0,
          claimed: claimedChallenges.has(String(c.id)),
          period: String(c.period),
        })),
        achievements: achievements.map((a) => ({
          id: String(a.id),
          title: String(a.title),
          titleMn: String(a.title_mn),
          description: String(a.description),
          descriptionMn: String(a.description_mn),
          rewardPoints: Number(a.reward_points),
          rarity: String(a.rarity),
          unlocked: unlockedAchievements.has(String(a.id)),
          unlockedAt: unlockedAchievements.get(String(a.id)) ?? null,
        })),
      });
    })
  );

  app.post(
    '/api/rewards/checkin',
    requireAuth,
    asyncHandler(async (req: AuthenticatedRequest, res) => {
      const todayKey = `checkin_${req.user!.id}_${new Date().toISOString().slice(0, 10)}`;
      const result = await applyAtomicPointsTransaction({
        userId: req.user!.id,
        amount: 50,
        type: 'daily_checkin',
        description: 'Daily community check-in reward',
        referenceId: todayKey,
      });
      if (!result.ok) {
        return res.status(409).json({ error: 'Already checked in today', newBalance: result.newBalance });
      }
      res.json({ ok: true, awarded: 50, newBalance: result.newBalance });
    })
  );

  // ---------------- CLANS & TERRITORIES ----------------
  app.get(
    '/api/clans',
    asyncHandler(async (_req, res) => {
      const [clans, territories, wars] = await Promise.all([
        queryAll<Record<string, unknown>>(
          `SELECT c.*,
                  (SELECT COUNT(*)::int FROM clan_members cm WHERE cm.clan_id = c.id) as member_count,
                  (SELECT COUNT(*)::int FROM clan_territories ct WHERE ct.owner_clan_id = c.id) as territory_count
           FROM clans c
           ORDER BY c.elo DESC`
        ),
        queryAll<Record<string, unknown>>(
          `SELECT ct.*, c.tag as owner_tag, c.name as owner_name, c.accent_color as owner_color
           FROM clan_territories ct
           LEFT JOIN clans c ON c.id = ct.owner_clan_id`
        ),
        queryAll(
          `SELECT cm.*, ca.tag as tag_a, ca.name as name_a, cb.tag as tag_b, cb.name as name_b, ct.name as territory_name
           FROM clan_matches cm
           JOIN clans ca ON ca.id = cm.clan_a_id
           JOIN clans cb ON cb.id = cm.clan_b_id
           LEFT JOIN clan_territories ct ON ct.id = cm.territory_id
           ORDER BY cm.scheduled_at DESC`
        ),
      ]);

      res.json({
        clans: clans.map((c) => ({
          id: String(c.id),
          name: String(c.name),
          tag: String(c.tag),
          description: String(c.description),
          accentColor: String(c.accent_color),
          elo: Number(c.elo),
          wins: Number(c.wins),
          losses: Number(c.losses),
          memberCount: Number(c.member_count),
          territoryCount: Number(c.territory_count),
          ownerId: String(c.owner_id),
          createdAt: String(c.created_at),
        })),
        territories: territories.map((t) => ({
          id: String(t.id),
          name: String(t.name),
          nameMn: String(t.name_mn),
          regionCode: String(t.region_code),
          x: Number(t.x),
          y: Number(t.y),
          pointsPerDay: Number(t.points_per_day),
          ownerClanId: t.owner_clan_id ? String(t.owner_clan_id) : null,
          ownerClanTag: t.owner_tag ? String(t.owner_tag) : null,
          ownerClanName: t.owner_name ? String(t.owner_name) : null,
          ownerColor: t.owner_color ? String(t.owner_color) : null,
          contestedBy: t.contested_by ? String(t.contested_by) : null,
          nextMatchAt: t.next_match_at ? String(t.next_match_at) : null,
        })),
        wars,
      });
    })
  );

  app.post(
    '/api/clans',
    requireAuth,
    asyncHandler(async (req: AuthenticatedRequest, res) => {
      const schema = z.object({
        name: z.string().min(3).max(28),
        tag: z.string().min(2).max(5).regex(/^[A-Za-z0-9]+$/),
        description: z.string().max(240).default(''),
        accentColor: z.string().regex(/^#[0-9A-Fa-f]{6}$/).default('#659BFF'),
      });
      const parsed = schema.safeParse(req.body);
      if (!parsed.success) return res.status(400).json({ error: 'Invalid clan details' });

      const alreadyMember = await queryOne('SELECT 1 FROM clan_members WHERE user_id = $1', [req.user!.id]);
      if (alreadyMember) return res.status(409).json({ error: 'You are already in a clan' });

      const tagUpper = parsed.data.tag.toUpperCase();
      const conflict = await queryOne(
        'SELECT id FROM clans WHERE LOWER(name) = LOWER($1) OR UPPER(tag) = $2',
        [parsed.data.name, tagUpper]
      );
      if (conflict) return res.status(409).json({ error: 'Clan name or tag already taken' });

      const clanId = `clan_${crypto.randomUUID().slice(0, 8)}`;
      const now = new Date().toISOString();
      try {
        await withTransaction(async () => {
          await execute(
            `INSERT INTO clans (id, name, tag, description, accent_color, owner_id, created_at) VALUES ($1, $2, $3, $4, $5, $6, $7)`,
            [clanId, parsed.data.name, tagUpper, parsed.data.description, parsed.data.accentColor, req.user!.id, now]
          );
          await execute(`INSERT INTO clan_members (clan_id, user_id, role, joined_at) VALUES ($1, $2, 'Leader', $3)`, [
            clanId,
            req.user!.id,
            now,
          ]);
          await ensureClanChannels(clanId, parsed.data.name);
        });
        res.json({ ok: true, clanId });
      } catch {
        res.status(409).json({ error: 'Clan name or tag already taken' });
      }
    })
  );

  app.post(
    '/api/clans/:id/apply',
    requireAuth,
    asyncHandler(async (req: AuthenticatedRequest, res) => {
      const clanId = req.params.id;
      const clan = await queryOne('SELECT id FROM clans WHERE id = $1', [clanId]);
      if (!clan) return res.status(404).json({ error: 'Clan not found' });

      const already = await queryOne('SELECT 1 FROM clan_members WHERE user_id = $1', [req.user!.id]);
      if (already) return res.status(409).json({ error: 'You already belong to a clan' });

      await execute(
        `INSERT INTO clan_invitations (id, clan_id, user_id, type, status, created_at) VALUES ($1, $2, $3, 'application', 'pending', $4)`,
        [crypto.randomUUID(), clanId, req.user!.id, new Date().toISOString()]
      );

      res.json({ ok: true });
    })
  );

  app.get(
    '/api/clans/:id/members',
    asyncHandler(async (req, res) => {
      const clanId = req.params.id;
      const [ranks, rows] = await Promise.all([
        getAllRanks(),
        queryAll<Record<string, unknown>>(
          `SELECT cm.role as clan_role, cm.joined_at, u.id as user_id, u.display_name, u.avatar_url, u.elo
           FROM clan_members cm
           JOIN users u ON u.id = cm.user_id
           WHERE cm.clan_id = $1
           ORDER BY u.elo DESC`,
          [clanId]
        ),
      ]);

      const members = await Promise.all(
        rows.map(async (r) => {
          const userId = String(r.user_id);
          const elo = Number(r.elo || 1000);
          const { roles } = await getUserCustomRoles(userId);
          return {
            userId,
            displayName: String(r.display_name),
            avatarUrl: String(r.avatar_url || ''),
            clanRole: String(r.clan_role),
            elo,
            rankInfo: resolveRankForElo(elo, ranks).currentRank,
            customRoles: roles,
            joinedAt: String(r.joined_at),
          };
        })
      );

      res.json({ members });
    })
  );

  // ---------------- SOCIAL, NEWS, EVENTS ----------------
  app.get(
    '/api/social/players',
    asyncHandler(async (req, res) => {
      const q = String(req.query.q || '').trim();
      const [ranks, rows] = await Promise.all([
        getAllRanks(),
        q
          ? queryAll<Record<string, unknown>>(
              `SELECT id, steam_id64, display_name, avatar_url, elo, division, role, level
               FROM users WHERE display_name ILIKE $1 OR steam_id64 ILIKE $1 ORDER BY elo DESC LIMIT 25`,
              [`%${q}%`]
            )
          : queryAll<Record<string, unknown>>(
              `SELECT id, steam_id64, display_name, avatar_url, elo, division, role, level FROM users ORDER BY elo DESC LIMIT 25`
            ),
      ]);

      const players = await Promise.all(
        rows.map(async (r) => {
          const id = String(r.id);
          const elo = Number(r.elo || 1000);
          const { roles } = await getUserCustomRoles(id);
          return {
            ...r,
            rankInfo: resolveRankForElo(elo, ranks).currentRank,
            customRoles: roles,
          };
        })
      );

      res.json({ players });
    })
  );

  app.get(
    '/api/social/feed',
    asyncHandler(async (_req, res) => {
      const [articles, events, reviews] = await Promise.all([
        queryAll<Record<string, unknown>>('SELECT * FROM articles ORDER BY published_at DESC'),
        queryAll<Record<string, unknown>>('SELECT * FROM events ORDER BY starts_at ASC'),
        queryAll(
          `SELECT r.*, u.display_name, u.elo FROM community_reviews r JOIN users u ON u.id = r.user_id ORDER BY r.created_at DESC LIMIT 20`
        ),
      ]);

      res.json({
        articles: articles.map((a) => ({
          id: String(a.id),
          title: String(a.title),
          titleMn: String(a.title_mn),
          category: String(a.category),
          summary: String(a.summary),
          summaryMn: String(a.summary_mn),
          content: String(a.content),
          authorName: String(a.author_name),
          publishedAt: String(a.published_at),
        })),
        events: events.map((e) => ({
          id: String(e.id),
          title: String(e.title),
          titleMn: String(e.title_mn),
          type: String(e.type),
          startsAt: String(e.starts_at),
          prizePool: String(e.prize_pool),
          status: String(e.status),
          participantsCount: Number(e.participants_count),
        })),
        reviews,
      });
    })
  );

  app.post(
    '/api/social/reviews',
    requireAuth,
    asyncHandler(async (req: AuthenticatedRequest, res) => {
      const schema = z.object({ rating: z.number().int().min(1).max(5), body: z.string().min(4).max(400) });
      const parsed = schema.safeParse(req.body);
      if (!parsed.success) return res.status(400).json({ error: 'Invalid review' });

      await execute(
        `INSERT INTO community_reviews (id, user_id, rating, body, created_at) VALUES ($1, $2, $3, $4, $5)`,
        [crypto.randomUUID(), req.user!.id, parsed.data.rating, parsed.data.body, new Date().toISOString()]
      );
      res.json({ ok: true });
    })
  );

  // ---------------- FAIR PLAY & SUPPORT TICKETS ----------------
  app.get(
    '/api/fairplay',
    asyncHandler(async (_req, res) => {
      const actions = await queryAll<Record<string, unknown>>(
        'SELECT * FROM moderation_actions ORDER BY created_at DESC LIMIT 50'
      );
      res.json({
        actions: actions.map((m) => ({
          id: String(m.id),
          targetName: String(m.target_name),
          steamId64: m.steam_id64 ? String(m.steam_id64) : null,
          type: String(m.type),
          reason: String(m.reason),
          durationLabel: String(m.duration_label),
          issuedBy: String(m.issued_by),
          active: Boolean(m.active),
          createdAt: String(m.created_at),
          expiresAt: m.expires_at ? String(m.expires_at) : null,
        })),
      });
    })
  );

  app.post(
    '/api/fairplay/reports',
    requireAuth,
    asyncHandler(async (req: AuthenticatedRequest, res) => {
      const schema = z.object({
        targetName: z.string().min(2).max(40),
        targetSteamId: z.string().max(32).optional(),
        reason: z.string().min(3).max(80),
        details: z.string().min(5).max(800),
      });
      const parsed = schema.safeParse(req.body);
      if (!parsed.success) return res.status(400).json({ error: 'Invalid report fields' });

      const id = crypto.randomUUID();
      await execute(
        `INSERT INTO reports (id, reporter_id, target_name, target_steam_id, reason, details, status, created_at)
         VALUES ($1, $2, $3, $4, $5, $6, 'open', $7)`,
        [
          id,
          req.user!.id,
          parsed.data.targetName,
          parsed.data.targetSteamId ?? null,
          parsed.data.reason,
          parsed.data.details,
          new Date().toISOString(),
        ]
      );

      res.json({ ok: true, id });
    })
  );

  app.post(
    '/api/fairplay/appeals',
    requireAuth,
    asyncHandler(async (req: AuthenticatedRequest, res) => {
      const schema = z.object({
        moderationId: z.string().optional(),
        statement: z.string().min(10).max(1000),
      });
      const parsed = schema.safeParse(req.body);
      if (!parsed.success) return res.status(400).json({ error: 'Appeal statement too short' });

      const id = crypto.randomUUID();
      await execute(
        `INSERT INTO appeals (id, user_id, moderation_id, statement, status, created_at) VALUES ($1, $2, $3, $4, 'pending', $5)`,
        [id, req.user!.id, parsed.data.moderationId ?? null, parsed.data.statement, new Date().toISOString()]
      );
      res.json({ ok: true, id });
    })
  );

  app.get(
    '/api/tickets',
    requireAuth,
    asyncHandler(async (req: AuthenticatedRequest, res) => {
      const isStaff = ['Helper', 'Moderator', 'Senior Moderator', 'Administrator', 'Manager', 'Owner'].includes(
        req.user!.role
      );
      const rows = isStaff
        ? await queryAll(
            `SELECT t.*, u.display_name as author_name FROM tickets t JOIN users u ON u.id = t.user_id ORDER BY t.updated_at DESC`
          )
        : await queryAll(
            `SELECT t.*, u.display_name as author_name FROM tickets t JOIN users u ON u.id = t.user_id WHERE t.user_id = $1 ORDER BY t.updated_at DESC`,
            [req.user!.id]
          );

      res.json({ tickets: rows });
    })
  );

  app.post(
    '/api/tickets',
    requireAuth,
    asyncHandler(async (req: AuthenticatedRequest, res) => {
      const schema = z.object({
        subject: z.string().min(4).max(120),
        category: z.string().min(2).max(40),
        priority: z.enum(['low', 'normal', 'high']).default('normal'),
        message: z.string().min(5).max(1500),
      });
      const parsed = schema.safeParse(req.body);
      if (!parsed.success) return res.status(400).json({ error: 'Invalid ticket payload' });

      const id = crypto.randomUUID();
      const now = new Date().toISOString();
      await withTransaction(async () => {
        await execute(
          `INSERT INTO tickets (id, user_id, subject, category, status, priority, created_at, updated_at)
           VALUES ($1, $2, $3, $4, 'open', $5, $6, $7)`,
          [id, req.user!.id, parsed.data.subject, parsed.data.category, parsed.data.priority, now, now]
        );
        await execute(
          `INSERT INTO ticket_messages (id, ticket_id, author_id, body, created_at) VALUES ($1, $2, $3, $4, $5)`,
          [crypto.randomUUID(), id, req.user!.id, parsed.data.message, now]
        );
      });
      res.json({ ok: true, id });
    })
  );

  // ---------------- PRIVATE SERVER RESERVATIONS ----------------
  app.get(
    '/api/reservations',
    requireAuth,
    asyncHandler(async (req: AuthenticatedRequest, res) => {
      const rows = await queryAll<Record<string, unknown>>(
        'SELECT * FROM reservations WHERE user_id = $1 ORDER BY created_at DESC LIMIT 20',
        [req.user!.id]
      );
      res.json({
        providerConfigured: Boolean(process.env.HOSTING_PROVIDER_API_URL),
        reservations: rows.map((r) => ({
          id: String(r.id),
          serverName: String(r.server_name),
          mode: String(r.mode),
          map: String(r.map),
          maxPlayers: Number(r.max_players),
          region: String(r.region),
          status: String(r.status),
          connectAddress: r.connect_address ? String(r.connect_address) : null,
          startsAt: String(r.starts_at),
          endsAt: String(r.ends_at),
          providerName: String(r.provider_name),
        })),
      });
    })
  );

  app.post(
    '/api/reservations',
    requireAuth,
    asyncHandler(async (req: AuthenticatedRequest, res) => {
      const schema = z.object({
        serverName: z.string().min(3).max(48),
        mode: z.string().min(2).max(32),
        map: z.string().min(3).max(32),
        maxPlayers: z.number().int().min(2).max(20),
        region: z.string().default('MN-UB'),
        durationHours: z.number().int().min(1).max(6).default(2),
      });
      const parsed = schema.safeParse(req.body);
      if (!parsed.success) return res.status(400).json({ error: 'Invalid reservation request' });

      const id = crypto.randomUUID();
      const now = Date.now();
      const startsAt = new Date(now).toISOString();
      const endsAt = new Date(now + parsed.data.durationHours * 3600 * 1000).toISOString();
      const pin = crypto.randomInt(1000, 9999).toString();
      const providerConfigured = Boolean(process.env.HOSTING_PROVIDER_API_URL);

      await execute(
        `INSERT INTO reservations (id, user_id, server_name, mode, map, max_players, region, access_pin, status, connect_address, provider_name, starts_at, ends_at, created_at)
         VALUES ($1, $2, $3, $4, $5, $6, $7, $8, $9, $10, $11, $12, $13, $14)`,
        [
          id,
          req.user!.id,
          parsed.data.serverName,
          parsed.data.mode,
          parsed.data.map,
          parsed.data.maxPlayers,
          parsed.data.region,
          pin,
          'queued',
          null,
          providerConfigured ? 'Configured Provider' : 'Unconfigured Provider Adapter',
          startsAt,
          endsAt,
          startsAt,
        ]
      );

      res.json({ ok: true, id, accessPin: pin, providerConfigured });
    })
  );

  // ---------------- STAFF DIRECTORY, CUSTOM ROLES, MUSIC & NOTIFICATIONS ----------------
  app.get(
    '/api/roles',
    asyncHandler(async (_req, res) => {
      const rows = await queryAll<Record<string, unknown>>(
        'SELECT * FROM custom_roles ORDER BY priority DESC, name ASC'
      );
      res.json({
        roles: rows.map((r) => ({
          id: String(r.id),
          name: String(r.name),
          nameMn: String(r.name_mn),
          slug: String(r.slug),
          color: String(r.color),
          gradientTo: r.gradient_to ? String(r.gradient_to) : null,
          animatedGradient: Boolean(r.animated_gradient),
          iconKey: String(r.icon_key),
          customIconUrl: r.custom_icon_url ? String(r.custom_icon_url) : null,
          priority: Number(r.priority),
          permissions: JSON.parse(String(r.permissions_json || '[]')),
          isStaff: Boolean(r.is_staff),
          isSystem: Boolean(r.is_system),
          createdAt: String(r.created_at),
        })),
      });
    })
  );

  app.get(
    '/api/music/defaults',
    asyncHandler(async (_req, res) => {
      const rows = await queryAll<Record<string, unknown>>(
        'SELECT * FROM music_tracks ORDER BY sort_order ASC, created_at ASC'
      );
      res.json({
        tracks: rows.map((t) => ({
          id: String(t.id),
          title: String(t.title),
          artist: String(t.artist),
          durationSec: Number(t.duration_sec),
          audioUrl: String(t.audio_url),
          artworkUrl: t.artwork_url ? String(t.artwork_url) : null,
          sortOrder: Number(t.sort_order),
          isDefault: Boolean(t.is_default),
        })),
      });
    })
  );

  app.get(
    '/api/music/sync',
    requireAuth,
    asyncHandler(async (req: AuthenticatedRequest, res) => {
      const row = await queryOne<{ playlists_json: string; settings_json: string; updated_at: string }>(
        'SELECT playlists_json, settings_json, updated_at FROM user_music_sync WHERE user_id = $1',
        [req.user!.id]
      );
      if (!row) {
        return res.json({ playlists: null, settings: null });
      }
      res.json({
        playlists: JSON.parse(row.playlists_json || '[]'),
        settings: JSON.parse(row.settings_json || '{}'),
        updatedAt: row.updated_at,
      });
    })
  );

  app.put(
    '/api/music/sync',
    requireAuth,
    asyncHandler(async (req: AuthenticatedRequest, res) => {
      const schema = z.object({
        playlists: z.array(z.record(z.string(), z.unknown())).max(30),
        settings: z.record(z.string(), z.unknown()),
      });
      const parsed = schema.safeParse(req.body);
      if (!parsed.success) return res.status(400).json({ error: 'Invalid music sync payload' });

      const serialized = JSON.stringify(parsed.data);
      if (serialized.length > 64 * 1024) {
        return res.status(413).json({ error: 'Sync metadata too large; store audio blobs in IndexedDB.' });
      }

      const now = new Date().toISOString();
      await execute(
        `INSERT INTO user_music_sync (user_id, playlists_json, settings_json, updated_at)
         VALUES ($1, $2, $3, $4)
         ON CONFLICT(user_id) DO UPDATE SET playlists_json = EXCLUDED.playlists_json, settings_json = EXCLUDED.settings_json, updated_at = EXCLUDED.updated_at`,
        [req.user!.id, JSON.stringify(parsed.data.playlists), JSON.stringify(parsed.data.settings), now]
      );

      res.json({ ok: true, updatedAt: now });
    })
  );

  app.get(
    '/api/uploads/:filename',
    asyncHandler(async (req: AuthenticatedRequest, res) => {
      const protectedAtt = await queryOne<{ scope_type: string; scope_id: string }>(
        'SELECT scope_type, scope_id FROM message_attachments WHERE filename = $1 LIMIT 1',
        [req.params.filename]
      );
      if (
        protectedAtt &&
        !(await canUserAccessScope(req.user?.id ?? null, protectedAtt.scope_type, protectedAtt.scope_id, req.user?.role))
      ) {
        return res.status(403).json({ error: 'Not authorized to access this attachment' });
      }

      const resolved = resolveUploadPath(req.params.filename);
      if (!resolved || !fs.existsSync(resolved)) {
        return res.status(404).json({ error: 'Asset not found' });
      }
      res.setHeader('X-Content-Type-Options', 'nosniff');
      res.setHeader('Cache-Control', protectedAtt ? 'private, max-age=3600' : 'public, max-age=86400');
      res.sendFile(resolved);
    })
  );

  app.get(
    '/api/staff/directory',
    asyncHandler(async (_req, res) => {
      const [ranks, staff] = await Promise.all([
        getAllRanks(),
        queryAll<Record<string, unknown>>(
          `SELECT DISTINCT u.id, u.display_name, u.role, u.level, u.elo, u.division, u.last_seen_at
           FROM users u
           LEFT JOIN user_roles ur ON ur.user_id = u.id
           LEFT JOIN custom_roles cr ON cr.id = ur.role_id
           WHERE u.role != 'Player' OR cr.is_staff = 1
           ORDER BY u.elo DESC`
        ),
      ]);

      const hydratedStaff = await Promise.all(
        staff.map(async (s) => {
          const id = String(s.id);
          const elo = Number(s.elo || 1000);
          const { roles } = await getUserCustomRoles(id);
          return {
            ...s,
            rankInfo: resolveRankForElo(elo, ranks).currentRank,
            customRoles: roles,
          };
        })
      );

      res.json({ staff: hydratedStaff });
    })
  );

  app.get(
    '/api/notifications',
    requireAuth,
    asyncHandler(async (req: AuthenticatedRequest, res) => {
      const limit = Math.min(80, Math.max(10, Number(req.query.limit || 40)));
      const rows = await queryAll<Record<string, unknown>>(
        'SELECT * FROM notifications WHERE user_id = $1 ORDER BY created_at DESC LIMIT $2',
        [req.user!.id, limit]
      );
      res.json({
        notifications: rows.map((r) => ({
          id: String(r.id),
          title: String(r.title),
          body: String(r.body),
          category: String(r.category),
          read: Boolean(r.read),
          actionUrl: r.action_url ? String(r.action_url) : null,
          actorId: r.actor_id ? String(r.actor_id) : null,
          actorName: r.actor_name ? String(r.actor_name) : null,
          actorAvatar: r.actor_avatar ? String(r.actor_avatar) : null,
          meta: r.meta_json ? JSON.parse(String(r.meta_json || '{}')) : {},
          createdAt: String(r.created_at),
        })),
      });
    })
  );

  // ---------------- ADMIN DASHBOARD (RBAC PROTECTED) ----------------
  app.get(
    '/api/admin/overview',
    requireRole('Helper'),
    asyncHandler(async (_req, res) => {
      const [
        ranks,
        users,
        customRoles,
        eloHistoryRows,
        musicTracks,
        auditLogs,
        reports,
        appeals,
        integrationEvents,
      ] = await Promise.all([
        getAllRanks(),
        queryAll<Record<string, unknown>>(
          'SELECT id, steam_id64, display_name, role, elo, peak_elo, seasonal_elo, placement_matches_played, nex_points, vip_tier, created_at FROM users ORDER BY created_at DESC'
        ),
        queryAll<Record<string, unknown>>('SELECT * FROM custom_roles ORDER BY priority DESC, name ASC'),
        queryAll<Record<string, unknown>>(
          `SELECT eh.*, u.display_name
           FROM elo_history eh
           JOIN users u ON u.id = eh.user_id
           ORDER BY eh.created_at DESC
           LIMIT 40`
        ),
        queryAll<Record<string, unknown>>('SELECT * FROM music_tracks ORDER BY sort_order ASC, created_at ASC'),
        queryAll('SELECT * FROM audit_logs ORDER BY created_at DESC LIMIT 50'),
        queryAll('SELECT * FROM reports ORDER BY created_at DESC LIMIT 30'),
        queryAll('SELECT * FROM appeals ORDER BY created_at DESC LIMIT 30'),
        queryAll('SELECT * FROM integration_events ORDER BY received_at DESC LIMIT 20'),
      ]);

      const usersEnriched = await Promise.all(
        users.map(async (u) => {
          const { roles } = await getUserCustomRoles(String(u.id));
          return {
            ...u,
            rankInfo: resolveRankForElo(Number(u.elo || 1000), ranks).currentRank,
            customRoles: roles,
          };
        })
      );

      const rankById = new Map(ranks.map((r) => [r.id, r]));

      res.json({
        users: usersEnriched,
        ranks,
        customRoles: customRoles.map((r) => ({
          id: String(r.id),
          name: String(r.name),
          nameMn: String(r.name_mn),
          slug: String(r.slug),
          color: String(r.color),
          gradientTo: r.gradient_to ? String(r.gradient_to) : null,
          animatedGradient: Boolean(r.animated_gradient),
          iconKey: String(r.icon_key),
          customIconUrl: r.custom_icon_url ? String(r.custom_icon_url) : null,
          priority: Number(r.priority),
          permissions: JSON.parse(String(r.permissions_json || '[]')),
          isStaff: Boolean(r.is_staff),
          isSystem: Boolean(r.is_system),
          createdAt: String(r.created_at),
        })),
        eloHistory: eloHistoryRows.map((h) => ({
          id: String(h.id),
          userId: String(h.user_id),
          displayName: String(h.display_name),
          matchId: h.match_id ? String(h.match_id) : null,
          eloBefore: Number(h.elo_before),
          eloAfter: Number(h.elo_after),
          delta: Number(h.delta),
          rankBeforeName: h.rank_before_id ? rankById.get(String(h.rank_before_id))?.name ?? null : null,
          rankAfterName: h.rank_after_id ? rankById.get(String(h.rank_after_id))?.name ?? null : null,
          reason: String(h.reason),
          createdAt: String(h.created_at),
        })),
        musicTracks: musicTracks.map((t) => ({
          id: String(t.id),
          title: String(t.title),
          artist: String(t.artist),
          durationSec: Number(t.duration_sec),
          audioUrl: String(t.audio_url),
          artworkUrl: t.artwork_url ? String(t.artwork_url) : null,
          sortOrder: Number(t.sort_order),
          isDefault: Boolean(t.is_default),
        })),
        auditLogs,
        reports,
        appeals,
        integrationEvents,
        integrations: {
          steamApiConfigured: Boolean(process.env.STEAM_API_KEY),
          discordOAuthConfigured: Boolean(process.env.DISCORD_CLIENT_ID && process.env.DISCORD_CLIENT_SECRET),
          gameServerSigningConfigured: getGameServerSigningSecret().configured,
          hostingProviderConfigured: Boolean(process.env.HOSTING_PROVIDER_API_URL),
        },
      });
    })
  );

  app.post(
    '/api/admin/upload',
    requireAuth,
    express.raw({ type: ['image/*', 'audio/*', 'application/octet-stream'], limit: '16mb' }),
    asyncHandler(async (req: AuthenticatedRequest, res) => {
      if (
        !userHasPermission(req.user, 'can_manage_ranks') &&
        !userHasPermission(req.user, 'can_manage_roles') &&
        !userHasPermission(req.user, 'can_manage_music')
      ) {
        return res.status(403).json({ error: 'Missing asset management permission' });
      }
      const kind = req.query.kind === 'audio' ? 'audio' : 'image';
      const bodyBuf = Buffer.isBuffer(req.body) ? req.body : Buffer.alloc(0);
      const saved = saveValidatedUpload(bodyBuf, kind);
      if (!saved.ok) {
        return res.status(400).json({ error: saved.error });
      }
      await writeAuditLog(req.user!.id, req.user!.displayName, 'ASSET_UPLOAD', saved.filename, `Uploaded ${kind} (${saved.mime})`);
      res.json({ ok: true, url: saved.url, filename: saved.filename, mime: saved.mime });
    })
  );

  // Admin Rank Management
  app.post(
    '/api/admin/ranks',
    requirePermission('can_manage_ranks'),
    asyncHandler(async (req: AuthenticatedRequest, res) => {
      const schema = z.object({
        name: z.string().min(2).max(40),
        nameMn: z.string().min(2).max(40),
        minElo: z.number().int().min(0).max(50000),
        color: z.string().regex(/^#[0-9A-Fa-f]{6}$/),
        secondaryColor: z.string().regex(/^#[0-9A-Fa-f]{6}$/),
        glowColor: z.string().regex(/^#[0-9A-Fa-f]{6}$/),
        iconKey: z.string().min(2).max(40).default('diamond_1'),
        customIconUrl: z.string().max(240).nullable().optional(),
        animationTier: z.number().int().min(1).max(6).default(2),
      });
      const parsed = schema.safeParse(req.body);
      if (!parsed.success) return res.status(400).json({ error: 'Invalid rank definition' });

      const maxRow = await queryOne<{ m: number }>('SELECT COALESCE(MAX(tier_order), 0)::int as m FROM ranks');
      const maxOrder = maxRow?.m ?? 0;
      const id = `rank_${crypto.randomUUID().slice(0, 8)}`;
      await execute(
        `INSERT INTO ranks (id, name, name_mn, min_elo, color, secondary_color, glow_color, icon_key, custom_icon_url, tier_order, animation_tier)
         VALUES ($1, $2, $3, $4, $5, $6, $7, $8, $9, $10, $11)`,
        [
          id,
          parsed.data.name,
          parsed.data.nameMn,
          parsed.data.minElo,
          parsed.data.color,
          parsed.data.secondaryColor,
          parsed.data.glowColor,
          parsed.data.iconKey,
          parsed.data.customIconUrl ?? null,
          maxOrder + 1,
          parsed.data.animationTier,
        ]
      );
      await writeAuditLog(req.user!.id, req.user!.displayName, 'RANK_CREATE', id, `${parsed.data.name} (${parsed.data.minElo} ELO)`);
      res.json({ ok: true, id });
    })
  );

  app.patch(
    '/api/admin/ranks/:id',
    requirePermission('can_manage_ranks'),
    asyncHandler(async (req: AuthenticatedRequest, res) => {
      const schema = z.object({
        name: z.string().min(2).max(40).optional(),
        nameMn: z.string().min(2).max(40).optional(),
        minElo: z.number().int().min(0).max(50000).optional(),
        color: z.string().regex(/^#[0-9A-Fa-f]{6}$/).optional(),
        secondaryColor: z.string().regex(/^#[0-9A-Fa-f]{6}$/).optional(),
        glowColor: z.string().regex(/^#[0-9A-Fa-f]{6}$/).optional(),
        iconKey: z.string().min(2).max(40).optional(),
        customIconUrl: z.string().max(240).nullable().optional(),
        animationTier: z.number().int().min(1).max(6).optional(),
        tierOrder: z.number().int().min(1).max(1000).optional(),
      });
      const parsed = schema.safeParse(req.body);
      if (!parsed.success) return res.status(400).json({ error: 'Invalid rank update' });

      const existing = await queryOne<Record<string, unknown>>('SELECT * FROM ranks WHERE id = $1', [req.params.id]);
      if (!existing) return res.status(404).json({ error: 'Rank not found' });

      const d = parsed.data;
      await execute(
        `UPDATE ranks SET
          name = COALESCE($1, name),
          name_mn = COALESCE($2, name_mn),
          min_elo = COALESCE($3, min_elo),
          color = COALESCE($4, color),
          secondary_color = COALESCE($5, secondary_color),
          glow_color = COALESCE($6, glow_color),
          icon_key = COALESCE($7, icon_key),
          custom_icon_url = $8,
          animation_tier = COALESCE($9, animation_tier),
          tier_order = COALESCE($10, tier_order)
         WHERE id = $11`,
        [
          d.name ?? null,
          d.nameMn ?? null,
          d.minElo ?? null,
          d.color ?? null,
          d.secondaryColor ?? null,
          d.glowColor ?? null,
          d.iconKey ?? null,
          d.customIconUrl === undefined ? (existing.custom_icon_url as string | null) : d.customIconUrl,
          d.animationTier ?? null,
          d.tierOrder ?? null,
          req.params.id,
        ]
      );

      await writeAuditLog(req.user!.id, req.user!.displayName, 'RANK_UPDATE', req.params.id, d.name || String(existing.name));
      res.json({ ok: true });
    })
  );

  app.post(
    '/api/admin/ranks/reorder',
    requirePermission('can_manage_ranks'),
    asyncHandler(async (req: AuthenticatedRequest, res) => {
      const schema = z.object({ orderedIds: z.array(z.string().min(1)).min(1) });
      const parsed = schema.safeParse(req.body);
      if (!parsed.success) return res.status(400).json({ error: 'Invalid rank order payload' });

      await withTransaction(async () => {
        for (let idx = 0; idx < parsed.data.orderedIds.length; idx++) {
          await execute('UPDATE ranks SET tier_order = $1 WHERE id = $2', [idx + 1, parsed.data.orderedIds[idx]]);
        }
      });
      await writeAuditLog(req.user!.id, req.user!.displayName, 'RANK_REORDER', 'ranks', `${parsed.data.orderedIds.length} tiers`);
      res.json({ ok: true });
    })
  );

  app.delete(
    '/api/admin/ranks/:id',
    requirePermission('can_manage_ranks'),
    asyncHandler(async (req: AuthenticatedRequest, res) => {
      const countRow = await queryOne<{ c: number }>('SELECT COUNT(*)::int as c FROM ranks');
      if ((countRow?.c ?? 0) <= 1) {
        return res.status(400).json({ error: 'Cannot delete the final rank tier' });
      }
      const existing = await queryOne<{ name: string }>('SELECT name FROM ranks WHERE id = $1', [req.params.id]);
      if (!existing) return res.status(404).json({ error: 'Rank not found' });

      await execute('DELETE FROM ranks WHERE id = $1', [req.params.id]);
      await writeAuditLog(req.user!.id, req.user!.displayName, 'RANK_DELETE', req.params.id, existing.name);
      res.json({ ok: true });
    })
  );

  // Admin ELO Adjustment & Seasonal Reset
  app.post(
    '/api/admin/elo/adjust',
    requirePermission('can_adjust_elo'),
    asyncHandler(async (req: AuthenticatedRequest, res) => {
      const schema = z.object({
        userId: z.string().min(1),
        newElo: z.number().int().min(0).max(20000),
        reason: z.string().min(3).max(200),
      });
      const parsed = schema.safeParse(req.body);
      if (!parsed.success) return res.status(400).json({ error: 'Invalid ELO adjustment payload' });

      const result = await adjustUserEloAudited({
        userId: parsed.data.userId,
        newElo: parsed.data.newElo,
        reason: parsed.data.reason,
        actorId: req.user!.id,
        actorName: req.user!.displayName,
      });
      if (!result.ok) return res.status(404).json({ error: result.error });

      if (result.rankUp) {
        broadcastTelemetry('rank_up', result.rankUp);
      }
      res.json(result);
    })
  );

  app.post(
    '/api/admin/elo/seasonal-reset',
    requirePermission('can_adjust_elo'),
    asyncHandler(async (req: AuthenticatedRequest, res) => {
      const schema = z.object({ reason: z.string().min(3).max(200).default('New competitive season launch') });
      const parsed = schema.safeParse(req.body);
      if (!parsed.success) return res.status(400).json({ error: 'Invalid reason' });

      const resReset = await performSeasonalReset({
        actorId: req.user!.id,
        actorName: req.user!.displayName,
        reason: parsed.data.reason,
      });
      res.json({ ok: true, ...resReset });
    })
  );

  // Admin Custom Roles CRUD & Assignment
  const validPermissions: RolePermission[] = [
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

  app.post(
    '/api/admin/roles',
    requirePermission('can_manage_roles'),
    asyncHandler(async (req: AuthenticatedRequest, res) => {
      const schema = z.object({
        name: z.string().min(2).max(40),
        nameMn: z.string().min(2).max(40),
        color: z.string().regex(/^#[0-9A-Fa-f]{6}$/),
        gradientTo: z.string().regex(/^#[0-9A-Fa-f]{6}$/).nullable().optional(),
        animatedGradient: z.boolean().default(false),
        iconKey: z.string().min(2).max(40).default('sparkles'),
        customIconUrl: z.string().max(240).nullable().optional(),
        priority: z.number().int().min(1).max(1000).default(20),
        permissions: z.array(z.enum(validPermissions as [RolePermission, ...RolePermission[]])).default([]),
        isStaff: z.boolean().default(false),
      });
      const parsed = schema.safeParse(req.body);
      if (!parsed.success) return res.status(400).json({ error: 'Invalid role definition' });

      const d = parsed.data;
      // Enforce security boundary: non-staff decorative roles store zero admin permissions
      const safePerms = d.isStaff ? d.permissions : [];
      const slug =
        d.name
          .toLowerCase()
          .replace(/[^a-z0-9]+/g, '-')
          .replace(/^-|-$/g, '') || `role-${Date.now()}`;
      const id = `role_${crypto.randomUUID().slice(0, 8)}`;

      const conflict = await queryOne(
        'SELECT id FROM custom_roles WHERE slug = $1 OR LOWER(name) = LOWER($2)',
        [slug, d.name]
      );
      if (conflict) {
        return res.status(409).json({ error: 'A role with that name or slug already exists' });
      }

      try {
        await execute(
          `INSERT INTO custom_roles (id, name, name_mn, slug, color, gradient_to, animated_gradient, icon_key, custom_icon_url, priority, permissions_json, is_staff, is_system, created_at)
           VALUES ($1, $2, $3, $4, $5, $6, $7, $8, $9, $10, $11, $12, 0, $13)`,
          [
            id,
            d.name,
            d.nameMn,
            slug,
            d.color,
            d.gradientTo ?? null,
            d.animatedGradient ? 1 : 0,
            d.iconKey,
            d.customIconUrl ?? null,
            d.priority,
            JSON.stringify(safePerms),
            d.isStaff ? 1 : 0,
            new Date().toISOString(),
          ]
        );
        await writeAuditLog(req.user!.id, req.user!.displayName, 'CUSTOM_ROLE_CREATE', id, d.name);
        res.json({ ok: true, id });
      } catch {
        res.status(409).json({ error: 'A role with that name or slug already exists' });
      }
    })
  );

  app.patch(
    '/api/admin/roles/:id',
    requirePermission('can_manage_roles'),
    asyncHandler(async (req: AuthenticatedRequest, res) => {
      const schema = z.object({
        name: z.string().min(2).max(40).optional(),
        nameMn: z.string().min(2).max(40).optional(),
        color: z.string().regex(/^#[0-9A-Fa-f]{6}$/).optional(),
        gradientTo: z.string().regex(/^#[0-9A-Fa-f]{6}$/).nullable().optional(),
        animatedGradient: z.boolean().optional(),
        iconKey: z.string().min(2).max(40).optional(),
        customIconUrl: z.string().max(240).nullable().optional(),
        priority: z.number().int().min(1).max(1000).optional(),
        permissions: z.array(z.enum(validPermissions as [RolePermission, ...RolePermission[]])).optional(),
        isStaff: z.boolean().optional(),
      });
      const parsed = schema.safeParse(req.body);
      if (!parsed.success) return res.status(400).json({ error: 'Invalid role update' });

      const existing = await queryOne<Record<string, unknown>>('SELECT * FROM custom_roles WHERE id = $1', [
        req.params.id,
      ]);
      if (!existing) return res.status(404).json({ error: 'Custom role not found' });

      const d = parsed.data;
      const nextIsStaff = d.isStaff === undefined ? Boolean(existing.is_staff) : d.isStaff;
      const nextPermsJson =
        d.permissions !== undefined
          ? JSON.stringify(nextIsStaff ? d.permissions : [])
          : nextIsStaff
          ? String(existing.permissions_json)
          : '[]';

      await execute(
        `UPDATE custom_roles SET
          name = COALESCE($1, name),
          name_mn = COALESCE($2, name_mn),
          color = COALESCE($3, color),
          gradient_to = $4,
          animated_gradient = COALESCE($5, animated_gradient),
          icon_key = COALESCE($6, icon_key),
          custom_icon_url = $7,
          priority = COALESCE($8, priority),
          permissions_json = $9,
          is_staff = $10
         WHERE id = $11`,
        [
          d.name ?? null,
          d.nameMn ?? null,
          d.color ?? null,
          d.gradientTo === undefined ? (existing.gradient_to as string | null) : d.gradientTo,
          d.animatedGradient === undefined ? null : d.animatedGradient ? 1 : 0,
          d.iconKey ?? null,
          d.customIconUrl === undefined ? (existing.custom_icon_url as string | null) : d.customIconUrl,
          d.priority ?? null,
          nextPermsJson,
          nextIsStaff ? 1 : 0,
          req.params.id,
        ]
      );

      await writeAuditLog(req.user!.id, req.user!.displayName, 'CUSTOM_ROLE_UPDATE', req.params.id, d.name || String(existing.name));
      res.json({ ok: true });
    })
  );

  app.delete(
    '/api/admin/roles/:id',
    requirePermission('can_manage_roles'),
    asyncHandler(async (req: AuthenticatedRequest, res) => {
      const existing = await queryOne<{ name: string; is_system: number }>(
        'SELECT name, is_system FROM custom_roles WHERE id = $1',
        [req.params.id]
      );
      if (!existing) return res.status(404).json({ error: 'Role not found' });
      if (existing.is_system) {
        return res.status(400).json({ error: 'Built-in system roles cannot be deleted' });
      }
      await execute('DELETE FROM custom_roles WHERE id = $1', [req.params.id]);
      await writeAuditLog(req.user!.id, req.user!.displayName, 'CUSTOM_ROLE_DELETE', req.params.id, existing.name);
      res.json({ ok: true });
    })
  );

  app.post(
    '/api/admin/users/:id/custom-roles',
    requirePermission('can_manage_roles'),
    asyncHandler(async (req: AuthenticatedRequest, res) => {
      const schema = z.object({
        roleId: z.string().min(1),
        action: z.enum(['assign', 'revoke']),
        expiresAt: z.string().nullable().optional(),
      });
      const parsed = schema.safeParse(req.body);
      if (!parsed.success) return res.status(400).json({ error: 'Invalid user role assignment' });

      const roleExists = await queryOne<{ id: string; name: string }>('SELECT id, name FROM custom_roles WHERE id = $1', [
        parsed.data.roleId,
      ]);
      if (!roleExists) return res.status(404).json({ error: 'Role not found' });

      if (parsed.data.action === 'revoke') {
        await execute('DELETE FROM user_roles WHERE user_id = $1 AND role_id = $2', [
          req.params.id,
          parsed.data.roleId,
        ]);
        await writeAuditLog(req.user!.id, req.user!.displayName, 'USER_ROLE_REVOKE', req.params.id, roleExists.name);
      } else {
        await execute(
          `INSERT INTO user_roles (user_id, role_id, expires_at, assigned_by, assigned_at)
           VALUES ($1, $2, $3, $4, $5)
           ON CONFLICT(user_id, role_id) DO UPDATE SET expires_at = EXCLUDED.expires_at, assigned_by = EXCLUDED.assigned_by, assigned_at = EXCLUDED.assigned_at`,
          [req.params.id, parsed.data.roleId, parsed.data.expiresAt ?? null, req.user!.id, new Date().toISOString()]
        );
        await writeAuditLog(req.user!.id, req.user!.displayName, 'USER_ROLE_ASSIGN', req.params.id, roleExists.name);
      }
      res.json({ ok: true });
    })
  );

  // Admin Music Library Management
  app.post(
    '/api/admin/music',
    requirePermission('can_manage_music'),
    asyncHandler(async (req: AuthenticatedRequest, res) => {
      const schema = z.object({
        title: z.string().min(1).max(80),
        artist: z.string().min(1).max(60),
        durationSec: z.number().min(1).max(3600).default(64),
        audioUrl: z.string().min(3).max(240),
        artworkUrl: z.string().max(240).nullable().optional(),
      });
      const parsed = schema.safeParse(req.body);
      if (!parsed.success) return res.status(400).json({ error: 'Invalid music track payload' });

      const maxRow = await queryOne<{ m: number }>('SELECT COALESCE(MAX(sort_order), 0)::int as m FROM music_tracks');
      const maxOrder = maxRow?.m ?? 0;
      const id = `trk_${crypto.randomUUID().slice(0, 8)}`;
      await execute(
        `INSERT INTO music_tracks (id, title, artist, duration_sec, audio_url, artwork_url, sort_order, is_default, created_at)
         VALUES ($1, $2, $3, $4, $5, $6, $7, 1, $8)`,
        [
          id,
          parsed.data.title,
          parsed.data.artist,
          parsed.data.durationSec,
          parsed.data.audioUrl,
          parsed.data.artworkUrl ?? null,
          maxOrder + 1,
          new Date().toISOString(),
        ]
      );
      await writeAuditLog(req.user!.id, req.user!.displayName, 'MUSIC_ADD', id, `${parsed.data.title} - ${parsed.data.artist}`);
      res.json({ ok: true, id });
    })
  );

  app.patch(
    '/api/admin/music/reorder',
    requirePermission('can_manage_music'),
    asyncHandler(async (req: AuthenticatedRequest, res) => {
      const schema = z.object({ orderedIds: z.array(z.string().min(1)).min(1) });
      const parsed = schema.safeParse(req.body);
      if (!parsed.success) return res.status(400).json({ error: 'Invalid track order' });

      await withTransaction(async () => {
        for (let idx = 0; idx < parsed.data.orderedIds.length; idx++) {
          await execute('UPDATE music_tracks SET sort_order = $1 WHERE id = $2', [idx + 1, parsed.data.orderedIds[idx]]);
        }
      });
      res.json({ ok: true });
    })
  );

  app.delete(
    '/api/admin/music/:id',
    requirePermission('can_manage_music'),
    asyncHandler(async (req: AuthenticatedRequest, res) => {
      await execute('DELETE FROM music_tracks WHERE id = $1', [req.params.id]);
      await writeAuditLog(req.user!.id, req.user!.displayName, 'MUSIC_DELETE', req.params.id, 'Removed default soundtrack track');
      res.json({ ok: true });
    })
  );

  app.post(
    '/api/admin/music/restore-defaults',
    requirePermission('can_manage_music'),
    asyncHandler(async (req: AuthenticatedRequest, res) => {
      await seedDefaultMusicTracks();
      await writeAuditLog(req.user!.id, req.user!.displayName, 'MUSIC_RESTORE', 'music_tracks', 'Restored default ambient tracks');
      res.json({ ok: true });
    })
  );

  app.post(
    '/api/admin/users/:id/role',
    requireRole('Administrator'),
    asyncHandler(async (req: AuthenticatedRequest, res) => {
      const schema = z.object({
        role: z.enum(['Player', 'Helper', 'Moderator', 'Senior Moderator', 'Administrator', 'Manager', 'Owner']),
      });
      const parsed = schema.safeParse(req.body);
      if (!parsed.success) return res.status(400).json({ error: 'Invalid role' });

      await execute('UPDATE users SET role = $1 WHERE id = $2', [parsed.data.role, req.params.id]);
      await writeAuditLog(req.user!.id, req.user!.displayName, 'ROLE_CHANGE', req.params.id, `Set role to ${parsed.data.role}`);
      res.json({ ok: true });
    })
  );

  app.post(
    '/api/admin/moderation',
    requireRole('Moderator'),
    asyncHandler(async (req: AuthenticatedRequest, res) => {
      const schema = z.object({
        targetName: z.string().min(2).max(40),
        steamId64: z.string().optional(),
        type: z.enum(['ban', 'mute']),
        reason: z.string().min(3).max(200),
        durationLabel: z.string().min(2).max(40),
      });
      const parsed = schema.safeParse(req.body);
      if (!parsed.success) return res.status(400).json({ error: 'Invalid moderation payload' });

      const id = crypto.randomUUID();
      await execute(
        `INSERT INTO moderation_actions (id, target_name, steam_id64, type, reason, duration_label, issued_by, active, created_at)
         VALUES ($1, $2, $3, $4, $5, $6, $7, 1, $8)`,
        [
          id,
          parsed.data.targetName,
          parsed.data.steamId64 ?? null,
          parsed.data.type,
          parsed.data.reason,
          parsed.data.durationLabel,
          req.user!.displayName,
          new Date().toISOString(),
        ]
      );
      await writeAuditLog(
        req.user!.id,
        req.user!.displayName,
        `ISSUE_${parsed.data.type.toUpperCase()}`,
        parsed.data.targetName,
        parsed.data.reason
      );
      res.json({ ok: true, id });
    })
  );

  app.post(
    '/api/admin/servers',
    requireRole('Administrator'),
    asyncHandler(async (req: AuthenticatedRequest, res) => {
      const schema = z.object({
        name: z.string().min(3).max(80),
        mode: z.string().min(2).max(32),
        map: z.string().min(2).max(32),
        host: z.string().min(3).max(64),
        port: z.number().int().min(1).max(65535),
        region: z.string().default('MN-UB'),
        maxPlayers: z.number().int().min(2).max(64).default(10),
      });
      const parsed = schema.safeParse(req.body);
      if (!parsed.success) return res.status(400).json({ error: 'Invalid server configuration' });

      const id = `srv_${crypto.randomUUID().slice(0, 8)}`;
      await execute(
        `INSERT INTO servers (id, name, mode, map, host, port, region, max_players, players_online, status, created_at)
         VALUES ($1, $2, $3, $4, $5, $6, $7, $8, 0, 'unverified', $9)`,
        [
          id,
          parsed.data.name,
          parsed.data.mode,
          parsed.data.map,
          parsed.data.host,
          parsed.data.port,
          parsed.data.region,
          parsed.data.maxPlayers,
          new Date().toISOString(),
        ]
      );
      await writeAuditLog(req.user!.id, req.user!.displayName, 'SERVER_ADD', id, `${parsed.data.host}:${parsed.data.port}`);
      res.json({ ok: true, id });
    })
  );

  app.post(
    '/api/admin/articles',
    requireRole('Moderator'),
    asyncHandler(async (req: AuthenticatedRequest, res) => {
      const schema = z.object({
        title: z.string().min(3).max(120),
        titleMn: z.string().min(3).max(120),
        category: z.enum(['News', 'Patch Notes', 'Tournament', 'Announcement']),
        summary: z.string().min(5).max(300),
        summaryMn: z.string().min(5).max(300),
        content: z.string().min(5).max(4000),
      });
      const parsed = schema.safeParse(req.body);
      if (!parsed.success) return res.status(400).json({ error: 'Invalid article payload' });

      const id = `art_${crypto.randomUUID().slice(0, 8)}`;
      await execute(
        `INSERT INTO articles (id, title, title_mn, category, summary, summary_mn, content, author_name, published_at)
         VALUES ($1, $2, $3, $4, $5, $6, $7, $8, $9)`,
        [
          id,
          parsed.data.title,
          parsed.data.titleMn,
          parsed.data.category,
          parsed.data.summary,
          parsed.data.summaryMn,
          parsed.data.content,
          req.user!.displayName,
          new Date().toISOString(),
        ]
      );
      await writeAuditLog(req.user!.id, req.user!.displayName, 'ARTICLE_CREATE', id, parsed.data.title);
      res.json({ ok: true, id });
    })
  );

  // ---------------- ADMIN COSMETICS SYNC & ASSET GOVERNANCE ----------------
  app.get(
    '/api/admin/cosmetics/report',
    requirePermission('can_manage_cosmetics'),
    asyncHandler(async (req, res) => {
      const q = typeof req.query.q === 'string' ? req.query.q.trim() : '';
      const [report, manageRows] = await Promise.all([
        getCosmeticAdminReport(),
        q
          ? queryAll<Record<string, unknown>>(
              `SELECT * FROM cosmetics
               WHERE source_name = 'ByMykel CSGO-API'
                 AND (name ILIKE $1 OR category ILIKE $1 OR collection ILIKE $1)
               ORDER BY featured DESC, points_price DESC
               LIMIT 40`,
              [`%${q}%`]
            )
          : queryAll<Record<string, unknown>>(
              `SELECT * FROM cosmetics
               WHERE source_name = 'ByMykel CSGO-API'
               ORDER BY featured DESC, is_enabled ASC, points_price DESC
               LIMIT 30`
            ),
      ]);

      res.json({ ...report, manageItems: manageRows.map(mapCosmeticRow) });
    })
  );

  app.post(
    '/api/admin/cosmetics/sync',
    requirePermission('can_manage_cosmetics'),
    asyncHandler(async (req: AuthenticatedRequest, res) => {
      const schema = z.object({ mode: z.enum(['full', 'incremental']).default('full') });
      const parsed = schema.safeParse(req.body || {});
      if (!parsed.success) return res.status(400).json({ error: 'Invalid sync request' });

      const result = await syncByMykelCatalog({ mode: parsed.data.mode, validateFeaturedLimit: 260 });
      await writeAuditLog(
        req.user!.id,
        req.user!.displayName,
        'COSMETICS_SYNC',
        'ByMykel CSGO-API',
        `mode=${parsed.data.mode} imported=${result.importedCount} updated=${result.updatedCount} verified=${result.verifiedImages}`
      );
      res.json(result);
    })
  );

  app.post(
    '/api/admin/cosmetics/validate-images',
    requirePermission('can_manage_cosmetics'),
    asyncHandler(async (req: AuthenticatedRequest, res) => {
      const schema = z.object({
        onlyPending: z.boolean().default(true),
        limit: z.number().int().min(10).max(5000).default(500),
      });
      const parsed = schema.safeParse(req.body || {});
      if (!parsed.success) return res.status(400).json({ error: 'Invalid validation request' });

      const result = await validateCosmeticImages({
        onlyPending: parsed.data.onlyPending,
        limit: parsed.data.limit,
        featuredFirst: true,
        concurrency: 32,
      });
      await writeAuditLog(
        req.user!.id,
        req.user!.displayName,
        'COSMETICS_VALIDATE_IMAGES',
        'cosmetics',
        `checked=${result.checked} verified=${result.verified} failed=${result.failed}`
      );
      res.json({ ok: true, ...result });
    })
  );

  app.patch(
    '/api/admin/cosmetics/:id/toggle',
    requirePermission('can_manage_cosmetics'),
    asyncHandler(async (req: AuthenticatedRequest, res) => {
      const schema = z.object({
        isEnabled: z.boolean().optional(),
        featured: z.boolean().optional(),
      });
      const parsed = schema.safeParse(req.body);
      if (!parsed.success) return res.status(400).json({ error: 'Invalid cosmetic toggle payload' });

      const existing = await queryOne<{
        id: string;
        name: string;
        is_enabled: number;
        featured: number;
        image_status: string;
      }>('SELECT id, name, is_enabled, featured, image_status FROM cosmetics WHERE id = $1', [req.params.id]);
      if (!existing) return res.status(404).json({ error: 'Cosmetic item not found' });

      const nextEnabled = parsed.data.isEnabled === undefined ? existing.is_enabled : parsed.data.isEnabled ? 1 : 0;
      const nextFeatured = parsed.data.featured === undefined ? existing.featured : parsed.data.featured ? 1 : 0;
      const nextPublished = nextEnabled === 1 && existing.image_status === 'verified' ? 1 : 0;

      await execute(`UPDATE cosmetics SET is_enabled = $1, featured = $2, is_published = $3 WHERE id = $4`, [
        nextEnabled,
        nextFeatured,
        nextPublished,
        req.params.id,
      ]);
      invalidateCosmeticCatalogCache();
      await writeAuditLog(
        req.user!.id,
        req.user!.displayName,
        'COSMETIC_TOGGLE',
        req.params.id,
        `${existing.name} enabled=${Boolean(nextEnabled)} featured=${Boolean(nextFeatured)}`
      );
      res.json({
        ok: true,
        isEnabled: Boolean(nextEnabled),
        featured: Boolean(nextFeatured),
        isPublished: Boolean(nextPublished),
      });
    })
  );

  // ---------------- GAME SERVER INTEGRATION WEBHOOK ----------------
  app.post('/api/integrations/gameserver/events', asyncHandler(handleGameServerEvent));

  // ---------------- V6 REAL-TIME ECOSYSTEM MODULES ----------------
  registerChatRoutes(app);
  registerSocialV6Routes(app);
  registerPartyRoutes(app);
  registerMatchmakingRoutes(app);
  registerTournamentRoutes(app);
  registerV6ExtensionRoutes(app);
}
