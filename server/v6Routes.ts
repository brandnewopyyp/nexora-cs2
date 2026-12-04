import crypto from 'node:crypto';
import type { Express } from 'express';
import { z } from 'zod';
import {
  AuthenticatedRequest,
  clearSessionCookie,
  getUserCustomRoles,
  hasMinimumRole,
  requireAuth,
  requirePermission,
  requireRole,
  userHasPermission,
} from './auth.ts';
import { execute, queryAll, queryOne, withTransaction } from './db.ts';
import { getAllRanks, resolveRankForElo } from './elo.ts';
import { asyncHandler } from './http.ts';
import {
  emitNotificationToUser,
  getEffectiveUserPresence,
  getRealtimeHealthStats,
  publishRealtimeEvent,
  revokeUserScopeSubscriptions,
} from './realtime.ts';

async function writeV6Audit(actorId: string, actorName: string, action: string, target: string, details: string) {
  await execute(
    `INSERT INTO audit_logs (id, actor_id, actor_name, action, target, details, created_at) VALUES ($1, $2, $3, $4, $5, $6, $7)`,
    [crypto.randomUUID(), actorId, actorName, action, target, details, new Date().toISOString()]
  );
}

export async function ensureClanChannels(clanId: string, clanName: string) {
  const now = new Date().toISOString();
  await execute(
    `INSERT INTO chat_channels (id, slug, name, name_mn, description, description_mn, category, scope_id, slow_mode_sec, is_private, is_archived, sort_order, created_at)
     VALUES ($1, $2, $3, $4, $5, $6, 'clan', $7, 0, 1, 0, 1, $8)
     ON CONFLICT DO NOTHING`,
    [
      `ch_clan_${clanId}`,
      `clan-${clanId}`,
      `${clanName} HQ`,
      `${clanName} Төв чат`,
      'Clan members lobby chat',
      'Кланы гишүүдийн дотоод чат',
      clanId,
      now,
    ]
  );

  await execute(
    `INSERT INTO chat_channels (id, slug, name, name_mn, description, description_mn, category, scope_id, slow_mode_sec, is_private, is_archived, sort_order, created_at)
     VALUES ($1, $2, $3, $4, $5, $6, 'clan', $7, 0, 1, 0, 2, $8)
     ON CONFLICT DO NOTHING`,
    [
      `ch_clan_off_${clanId}`,
      `clan-off-${clanId}`,
      `${clanName} Officers`,
      `${clanName} Офицерууд`,
      'Leaders and Officers coordination',
      'Удирдагч болон офицеруудын суваг',
      clanId,
      now,
    ]
  );
}

export function registerV6ExtensionRoutes(app: Express) {
  // ---------------- CLAN HQ, ANNOUNCEMENTS, APPLICATIONS & KICK REVOCATION ----------------
  app.get(
    '/api/clans/:id/hq',
    asyncHandler(async (req: AuthenticatedRequest, res) => {
      const clanId = req.params.id;
      const clan = await queryOne<Record<string, unknown>>(
        `SELECT c.*,
                (SELECT COUNT(*)::int FROM clan_members cm WHERE cm.clan_id = c.id) as member_count,
                (SELECT COUNT(*)::int FROM clan_territories ct WHERE ct.owner_clan_id = c.id) as territory_count
         FROM clans c WHERE c.id = $1`,
        [clanId]
      );
      if (!clan) return res.status(404).json({ error: 'Clan not found' });

      const ranks = await getAllRanks();
      const memberRows = await queryAll<Record<string, unknown>>(
        `SELECT cm.role as clan_role, cm.joined_at, u.id as user_id, u.display_name, u.avatar_url, u.avatar_frame, u.elo
         FROM clan_members cm
         JOIN users u ON u.id = cm.user_id
         WHERE cm.clan_id = $1 AND u.deleted_at IS NULL
         ORDER BY CASE cm.role WHEN 'Leader' THEN 1 WHEN 'Officer' THEN 2 ELSE 3 END, u.elo DESC`,
        [clanId]
      );

      const myMember = req.user ? memberRows.find((m) => String(m.user_id) === req.user!.id) : undefined;
      const isOfficer = Boolean(myMember && (myMember.clan_role === 'Leader' || myMember.clan_role === 'Officer'));

      if (myMember) {
        await ensureClanChannels(clanId, String(clan.name));
      }

      const announcements = await queryAll<Record<string, unknown>>(
        `SELECT ca.*, u.display_name as author_name
         FROM clan_announcements ca
         JOIN users u ON u.id = ca.author_id
         WHERE ca.clan_id = $1
         ORDER BY ca.pinned DESC, ca.created_at DESC LIMIT 20`,
        [clanId]
      );

      const applications = isOfficer
        ? await queryAll<Record<string, unknown>>(
            `SELECT ci.*, u.display_name, u.avatar_url, u.elo
             FROM clan_invitations ci
             JOIN users u ON u.id = ci.user_id
             WHERE ci.clan_id = $1 AND ci.status = 'pending'
             ORDER BY ci.created_at DESC`,
            [clanId]
          )
        : [];

      const wars = await queryAll<Record<string, unknown>>(
        `SELECT cm.*, ca.tag as tag_a, cb.tag as tag_b, ct.name as territory_name
         FROM clan_matches cm
         JOIN clans ca ON ca.id = cm.clan_a_id
         JOIN clans cb ON cb.id = cm.clan_b_id
         LEFT JOIN clan_territories ct ON ct.id = cm.territory_id
         WHERE cm.clan_a_id = $1 OR cm.clan_b_id = $2
         ORDER BY cm.scheduled_at DESC LIMIT 12`,
        [clanId, clanId]
      );

      const members = await Promise.all(
        memberRows.map(async (r) => {
          const uid = String(r.user_id);
          const elo = Number(r.elo || 1000);
          return {
            userId: uid,
            displayName: String(r.display_name),
            avatarUrl: String(r.avatar_url || ''),
            avatarFrame: String(r.avatar_frame || 'default'),
            clanRole: String(r.clan_role),
            elo,
            rankInfo: resolveRankForElo(elo, ranks).currentRank,
            customRoles: (await getUserCustomRoles(uid)).roles,
            presenceStatus: (await getEffectiveUserPresence(uid, req.user?.id ?? null)).status,
            joinedAt: String(r.joined_at),
          };
        })
      );

      res.json({
        clan: {
          id: String(clan.id),
          name: String(clan.name),
          tag: String(clan.tag),
          description: String(clan.description || ''),
          accentColor: String(clan.accent_color || '#659BFF'),
          bannerUrl: clan.banner_url ? String(clan.banner_url) : null,
          logoUrl: clan.logo_url ? String(clan.logo_url) : null,
          recruiting: Boolean(clan.recruiting ?? 1),
          minEloReq: Number(clan.min_elo_req || 0),
          discordInvite: clan.discord_invite ? String(clan.discord_invite) : null,
          elo: Number(clan.elo || 1000),
          wins: Number(clan.wins || 0),
          losses: Number(clan.losses || 0),
          memberCount: Number(clan.member_count || 0),
          territoryCount: Number(clan.territory_count || 0),
          ownerId: String(clan.owner_id),
          createdAt: String(clan.created_at),
        },
        myRole: myMember ? String(myMember.clan_role) : null,
        members,
        announcements: announcements.map((a) => ({
          id: String(a.id),
          title: String(a.title),
          body: String(a.body),
          authorName: String(a.author_name),
          pinned: Boolean(a.pinned),
          createdAt: String(a.created_at),
        })),
        applications: applications.map((ap) => ({
          id: String(ap.id),
          userId: String(ap.user_id),
          displayName: String(ap.display_name),
          avatarUrl: String(ap.avatar_url || ''),
          elo: Number(ap.elo || 1000),
          createdAt: String(ap.created_at),
        })),
        wars,
        channels: myMember
          ? {
              memberChannelId: `ch_clan_${clanId}`,
              officerChannelId: isOfficer ? `ch_clan_off_${clanId}` : null,
            }
          : null,
      });
    })
  );

  app.patch(
    '/api/clans/:id',
    requireAuth,
    asyncHandler(async (req: AuthenticatedRequest, res) => {
      const clanId = req.params.id;
      const mem = await queryOne<{ role: string }>('SELECT role FROM clan_members WHERE clan_id = $1 AND user_id = $2', [
        clanId,
        req.user!.id,
      ]);
      if (!mem || !['Leader', 'Officer'].includes(mem.role)) {
        return res.status(403).json({ error: 'Clan Leader or Officer role required' });
      }

      const schema = z.object({
        description: z.string().max(320).optional(),
        accentColor: z.string().regex(/^#[0-9A-Fa-f]{6}$/).optional(),
        bannerUrl: z.string().max(260).nullable().optional(),
        logoUrl: z.string().max(260).nullable().optional(),
        recruiting: z.boolean().optional(),
        minEloReq: z.number().int().min(0).max(5000).optional(),
        discordInvite: z.string().max(120).nullable().optional(),
      });
      const parsed = schema.safeParse(req.body);
      if (!parsed.success) return res.status(400).json({ error: 'Invalid clan HQ update' });

      const d = parsed.data;
      await execute(
        `UPDATE clans SET
           description = COALESCE($1, description),
           accent_color = COALESCE($2, accent_color),
           banner_url = CASE WHEN $3 = 1 THEN $4 ELSE banner_url END,
           logo_url = CASE WHEN $5 = 1 THEN $6 ELSE logo_url END,
           recruiting = COALESCE($7, recruiting),
           min_elo_req = COALESCE($8, min_elo_req),
           discord_invite = CASE WHEN $9 = 1 THEN $10 ELSE discord_invite END,
           updated_at = $11
         WHERE id = $12`,
        [
          d.description ?? null,
          d.accentColor ?? null,
          d.bannerUrl !== undefined ? 1 : 0,
          d.bannerUrl ?? null,
          d.logoUrl !== undefined ? 1 : 0,
          d.logoUrl ?? null,
          d.recruiting === undefined ? null : d.recruiting ? 1 : 0,
          d.minEloReq ?? null,
          d.discordInvite !== undefined ? 1 : 0,
          d.discordInvite ?? null,
          new Date().toISOString(),
          clanId,
        ]
      );

      await publishRealtimeEvent(`clan:${clanId}`, 'clan_updated', { clanId });
      res.json({ ok: true });
    })
  );

  app.post(
    '/api/clans/:id/announcements',
    requireAuth,
    asyncHandler(async (req: AuthenticatedRequest, res) => {
      const clanId = req.params.id;
      const mem = await queryOne<{ role: string }>('SELECT role FROM clan_members WHERE clan_id = $1 AND user_id = $2', [
        clanId,
        req.user!.id,
      ]);
      if (!mem || !['Leader', 'Officer'].includes(mem.role)) {
        return res.status(403).json({ error: 'Only Clan Leaders or Officers can post announcements' });
      }

      const schema = z.object({
        title: z.string().min(2).max(90),
        body: z.string().min(4).max(1200),
        pinned: z.boolean().default(false),
      });
      const parsed = schema.safeParse(req.body);
      if (!parsed.success) return res.status(400).json({ error: 'Invalid announcement' });

      const id = `cann_${crypto.randomUUID().slice(0, 10)}`;
      const now = new Date().toISOString();
      await execute(
        `INSERT INTO clan_announcements (id, clan_id, author_id, title, body, pinned, created_at)
         VALUES ($1, $2, $3, $4, $5, $6, $7)`,
        [id, clanId, req.user!.id, parsed.data.title, parsed.data.body, parsed.data.pinned ? 1 : 0, now]
      );

      const members = await queryAll<{ user_id: string }>('SELECT user_id FROM clan_members WHERE clan_id = $1', [
        clanId,
      ]);
      for (const m of members) {
        if (m.user_id !== req.user!.id) {
          await emitNotificationToUser({
            userId: m.user_id,
            title: `Clan Announcement · ${parsed.data.title}`,
            body: parsed.data.body.slice(0, 120),
            category: 'clan_event',
            actionUrl: '#/clans',
            actorId: req.user!.id,
            actorName: req.user!.displayName,
          });
        }
      }
      await publishRealtimeEvent(`clan:${clanId}`, 'clan_announcement', { clanId, id });
      res.json({ ok: true, id });
    })
  );

  app.post(
    '/api/clans/:id/applications/:appId/decide',
    requireAuth,
    asyncHandler(async (req: AuthenticatedRequest, res) => {
      const clanId = req.params.id;
      const mem = await queryOne<{ role: string }>('SELECT role FROM clan_members WHERE clan_id = $1 AND user_id = $2', [
        clanId,
        req.user!.id,
      ]);
      if (!mem || !['Leader', 'Officer'].includes(mem.role)) {
        return res.status(403).json({ error: 'Only Clan Leaders or Officers can review applications' });
      }

      const schema = z.object({ decision: z.enum(['accept', 'reject']) });
      const parsed = schema.safeParse(req.body);
      if (!parsed.success) return res.status(400).json({ error: 'Invalid decision' });

      const appRow = await queryOne<{ id: string; user_id: string }>(
        "SELECT id, user_id FROM clan_invitations WHERE id = $1 AND clan_id = $2 AND status = 'pending'",
        [req.params.appId, clanId]
      );
      if (!appRow) return res.status(404).json({ error: 'Application not found' });

      const now = new Date().toISOString();
      if (parsed.data.decision === 'accept') {
        const alreadyInClan = await queryOne('SELECT 1 as ok FROM clan_members WHERE user_id = $1', [appRow.user_id]);
        if (alreadyInClan) {
          await execute("UPDATE clan_invitations SET status = 'cancelled' WHERE id = $1", [appRow.id]);
          return res.status(409).json({ error: 'Player already joined another clan' });
        }
        await withTransaction(async () => {
          await execute("INSERT INTO clan_members (clan_id, user_id, role, joined_at) VALUES ($1, $2, 'Member', $3)", [
            clanId,
            appRow.user_id,
            now,
          ]);
          await execute("UPDATE clan_invitations SET status = 'accepted' WHERE id = $1", [appRow.id]);
        });
        await emitNotificationToUser({
          userId: appRow.user_id,
          title: 'Clan Application Accepted',
          body: 'Welcome to your new CS2 clan headquarters and clan chat.',
          category: 'clan_event',
          actionUrl: '#/clans',
        });
      } else {
        await execute("UPDATE clan_invitations SET status = 'rejected' WHERE id = $1", [appRow.id]);
      }

      await publishRealtimeEvent(`clan:${clanId}`, 'clan_updated', { clanId });
      res.json({ ok: true });
    })
  );

  app.post(
    '/api/clans/:id/members/:userId/role',
    requireAuth,
    asyncHandler(async (req: AuthenticatedRequest, res) => {
      const clanId = req.params.id;
      const myMem = await queryOne<{ role: string }>('SELECT role FROM clan_members WHERE clan_id = $1 AND user_id = $2', [
        clanId,
        req.user!.id,
      ]);
      if (!myMem || myMem.role !== 'Leader') {
        return res.status(403).json({ error: 'Only the Clan Leader can change member roles' });
      }

      const schema = z.object({ role: z.enum(['Officer', 'Member', 'Leader']) });
      const parsed = schema.safeParse(req.body);
      if (!parsed.success) return res.status(400).json({ error: 'Invalid clan role' });

      const targetId = req.params.userId;
      if (parsed.data.role === 'Leader') {
        await withTransaction(async () => {
          await execute("UPDATE clan_members SET role = 'Officer' WHERE clan_id = $1 AND user_id = $2", [
            clanId,
            req.user!.id,
          ]);
          await execute("UPDATE clan_members SET role = 'Leader' WHERE clan_id = $1 AND user_id = $2", [
            clanId,
            targetId,
          ]);
          await execute('UPDATE clans SET owner_id = $1, updated_at = $2 WHERE id = $3', [
            targetId,
            new Date().toISOString(),
            clanId,
          ]);
        });
      } else {
        await execute('UPDATE clan_members SET role = $1 WHERE clan_id = $2 AND user_id = $3', [
          parsed.data.role,
          clanId,
          targetId,
        ]);
        if (parsed.data.role === 'Member') {
          revokeUserScopeSubscriptions(targetId, `channel:ch_clan_off_${clanId}`);
        }
      }

      await publishRealtimeEvent(`clan:${clanId}`, 'clan_updated', { clanId });
      res.json({ ok: true });
    })
  );

  app.post(
    '/api/clans/:id/leave',
    requireAuth,
    asyncHandler(async (req: AuthenticatedRequest, res) => {
      const clanId = req.params.id;
      const myMem = await queryOne<{ role: string }>('SELECT role FROM clan_members WHERE clan_id = $1 AND user_id = $2', [
        clanId,
        req.user!.id,
      ]);
      if (!myMem) return res.status(404).json({ error: 'Not a member of this clan' });
      if (myMem.role === 'Leader') {
        const othersRow = await queryOne<{ c: number }>(
          'SELECT COUNT(*)::int as c FROM clan_members WHERE clan_id = $1 AND user_id != $2',
          [clanId, req.user!.id]
        );
        if ((othersRow?.c ?? 0) > 0) {
          return res.status(400).json({ error: 'Transfer Clan Leader role before leaving' });
        }
      }

      await execute('DELETE FROM clan_members WHERE clan_id = $1 AND user_id = $2', [clanId, req.user!.id]);
      revokeUserScopeSubscriptions(req.user!.id, `clan:${clanId}`);
      revokeUserScopeSubscriptions(req.user!.id, `channel:ch_clan_${clanId}`);
      revokeUserScopeSubscriptions(req.user!.id, `channel:ch_clan_off_${clanId}`);
      await publishRealtimeEvent(`clan:${clanId}`, 'clan_updated', { clanId });
      res.json({ ok: true });
    })
  );

  app.delete(
    '/api/clans/:id/members/:userId',
    requireAuth,
    asyncHandler(async (req: AuthenticatedRequest, res) => {
      const clanId = req.params.id;
      const myMem = await queryOne<{ role: string }>('SELECT role FROM clan_members WHERE clan_id = $1 AND user_id = $2', [
        clanId,
        req.user!.id,
      ]);
      if (!myMem || !['Leader', 'Officer'].includes(myMem.role)) {
        return res.status(403).json({ error: 'Only Leader or Officer can remove members' });
      }
      const targetId = req.params.userId;
      if (targetId === req.user!.id) return res.status(400).json({ error: 'Cannot kick yourself' });

      const targetMem = await queryOne<{ role: string }>(
        'SELECT role FROM clan_members WHERE clan_id = $1 AND user_id = $2',
        [clanId, targetId]
      );
      if (!targetMem) return res.status(404).json({ error: 'Member not found' });
      if (targetMem.role === 'Leader') return res.status(403).json({ error: 'Cannot kick the Clan Leader' });

      await execute('DELETE FROM clan_members WHERE clan_id = $1 AND user_id = $2', [clanId, targetId]);
      revokeUserScopeSubscriptions(targetId, `clan:${clanId}`);
      revokeUserScopeSubscriptions(targetId, `channel:ch_clan_${clanId}`);
      revokeUserScopeSubscriptions(targetId, `channel:ch_clan_off_${clanId}`);
      await publishRealtimeEvent(`clan:${clanId}`, 'clan_updated', { clanId });
      await emitNotificationToUser({
        userId: targetId,
        title: 'Removed from Clan',
        body: 'Your clan membership and clan channel access have ended.',
        category: 'clan_event',
        actionUrl: '#/clans',
      });
      res.json({ ok: true });
    })
  );

  // ---------------- ADVANCED NOTIFICATIONS ----------------
  app.patch(
    '/api/notifications/:id/read',
    requireAuth,
    asyncHandler(async (req: AuthenticatedRequest, res) => {
      await execute('UPDATE notifications SET read = 1 WHERE id = $1 AND user_id = $2', [req.params.id, req.user!.id]);
      res.json({ ok: true });
    })
  );

  app.post(
    '/api/notifications/read-all',
    requireAuth,
    asyncHandler(async (req: AuthenticatedRequest, res) => {
      await execute('UPDATE notifications SET read = 1 WHERE user_id = $1', [req.user!.id]);
      res.json({ ok: true });
    })
  );

  app.delete(
    '/api/notifications/:id',
    requireAuth,
    asyncHandler(async (req: AuthenticatedRequest, res) => {
      await execute('DELETE FROM notifications WHERE id = $1 AND user_id = $2', [req.params.id, req.user!.id]);
      res.json({ ok: true });
    })
  );

  app.get(
    '/api/notifications/preferences',
    requireAuth,
    asyncHandler(async (req: AuthenticatedRequest, res) => {
      const row = await queryOne<Record<string, unknown>>('SELECT * FROM notification_preferences WHERE user_id = $1', [
        req.user!.id,
      ]);
      res.json({
        prefs: row ? JSON.parse(String(row.prefs_json || '{}')) : req.user!.notificationPrefs,
        quietMode: row ? Boolean(row.quiet_mode) : Boolean(req.user!.quietMode),
        soundEnabled: row ? Boolean(row.sound_enabled) : req.user!.notifSoundEnabled !== false,
      });
    })
  );

  app.put(
    '/api/notifications/preferences',
    requireAuth,
    asyncHandler(async (req: AuthenticatedRequest, res) => {
      const schema = z.object({
        prefs: z.record(z.string(), z.boolean()).optional(),
        quietMode: z.boolean().optional(),
        soundEnabled: z.boolean().optional(),
      });
      const parsed = schema.safeParse(req.body);
      if (!parsed.success) return res.status(400).json({ error: 'Invalid notification preferences' });

      const now = new Date().toISOString();
      const existing = await queryOne<Record<string, unknown>>(
        'SELECT * FROM notification_preferences WHERE user_id = $1',
        [req.user!.id]
      );
      const nextPrefs = JSON.stringify({
        ...(existing
          ? (JSON.parse(String(existing.prefs_json || '{}')) as Record<string, boolean>)
          : req.user!.notificationPrefs),
        ...(parsed.data.prefs || {}),
      });
      const quiet =
        parsed.data.quietMode === undefined ? (existing ? Number(existing.quiet_mode) : 0) : parsed.data.quietMode ? 1 : 0;
      const sound =
        parsed.data.soundEnabled === undefined
          ? existing
            ? Number(existing.sound_enabled)
            : 1
          : parsed.data.soundEnabled
          ? 1
          : 0;

      await withTransaction(async () => {
        await execute(
          `INSERT INTO notification_preferences (user_id, prefs_json, quiet_mode, sound_enabled, updated_at)
           VALUES ($1, $2, $3, $4, $5)
           ON CONFLICT(user_id) DO UPDATE SET prefs_json = EXCLUDED.prefs_json, quiet_mode = EXCLUDED.quiet_mode, sound_enabled = EXCLUDED.sound_enabled, updated_at = EXCLUDED.updated_at`,
          [req.user!.id, nextPrefs, quiet, sound, now]
        );
        await execute(
          'UPDATE users SET notification_prefs_json = $1, quiet_mode = $2, notif_sound_enabled = $3 WHERE id = $4',
          [nextPrefs, quiet, sound, req.user!.id]
        );
      });
      res.json({ ok: true });
    })
  );

  // ---------------- DISCORD INTEGRATION ----------------
  app.get(
    '/api/discord/status',
    asyncHandler(async (req: AuthenticatedRequest, res) => {
      const configured = Boolean(process.env.DISCORD_CLIENT_ID && process.env.DISCORD_CLIENT_SECRET);
      const rules = await queryAll<Record<string, unknown>>(
        'SELECT * FROM discord_sync_rules ORDER BY rule_type ASC, nexora_key ASC'
      );
      const conn = req.user
        ? await queryOne<Record<string, unknown>>('SELECT * FROM discord_connections WHERE user_id = $1', [req.user.id])
        : undefined;

      res.json({
        configured,
        connection: conn
          ? {
              discordId: conn.discord_id ? String(conn.discord_id) : req.user?.discordId ?? null,
              discordUsername: conn.discord_username ? String(conn.discord_username) : req.user?.discordUsername ?? null,
              guildMember: Boolean(conn.guild_member),
              syncRank: Boolean(conn.sync_rank),
              syncClan: Boolean(conn.sync_clan),
              richPresenceEnabled: Boolean(conn.rich_presence_enabled),
              connectedAt: String(conn.connected_at),
              lastSyncedAt: conn.last_synced_at ? String(conn.last_synced_at) : null,
            }
          : req.user?.discordId
          ? {
              discordId: req.user.discordId,
              discordUsername: req.user.discordUsername,
              guildMember: false,
              syncRank: true,
              syncClan: true,
              richPresenceEnabled: false,
              connectedAt: req.user.createdAt,
              lastSyncedAt: null,
            }
          : null,
        rules: rules.map((r) => ({
          id: String(r.id),
          ruleType: String(r.rule_type),
          nexoraKey: String(r.nexora_key),
          discordRoleName: String(r.discord_role_name),
          discordChannelLabel: String(r.discord_channel_label || ''),
          enabled: Boolean(r.enabled),
        })),
      });
    })
  );

  app.put(
    '/api/discord/preferences',
    requireAuth,
    asyncHandler(async (req: AuthenticatedRequest, res) => {
      const schema = z.object({
        syncRank: z.boolean().optional(),
        syncClan: z.boolean().optional(),
        richPresenceEnabled: z.boolean().optional(),
      });
      const parsed = schema.safeParse(req.body);
      if (!parsed.success) return res.status(400).json({ error: 'Invalid Discord preferences' });

      const now = new Date().toISOString();
      const existing = await queryOne<Record<string, unknown>>('SELECT * FROM discord_connections WHERE user_id = $1', [
        req.user!.id,
      ]);

      await execute(
        `INSERT INTO discord_connections (user_id, discord_id, discord_username, sync_rank, sync_clan, rich_presence_enabled, connected_at, last_synced_at)
         VALUES ($1, $2, $3, $4, $5, $6, $7, $8)
         ON CONFLICT(user_id) DO UPDATE SET
           sync_rank = COALESCE($9, discord_connections.sync_rank),
           sync_clan = COALESCE($10, discord_connections.sync_clan),
           rich_presence_enabled = COALESCE($11, discord_connections.rich_presence_enabled),
           last_synced_at = EXCLUDED.last_synced_at`,
        [
          req.user!.id,
          req.user!.discordId ?? null,
          req.user!.discordUsername ?? null,
          parsed.data.syncRank === undefined ? (existing ? Number(existing.sync_rank) : 1) : parsed.data.syncRank ? 1 : 0,
          parsed.data.syncClan === undefined ? (existing ? Number(existing.sync_clan) : 1) : parsed.data.syncClan ? 1 : 0,
          parsed.data.richPresenceEnabled === undefined
            ? existing
              ? Number(existing.rich_presence_enabled)
              : 0
            : parsed.data.richPresenceEnabled
            ? 1
            : 0,
          now,
          now,
          parsed.data.syncRank === undefined ? null : parsed.data.syncRank ? 1 : 0,
          parsed.data.syncClan === undefined ? null : parsed.data.syncClan ? 1 : 0,
          parsed.data.richPresenceEnabled === undefined ? null : parsed.data.richPresenceEnabled ? 1 : 0,
        ]
      );
      res.json({ ok: true });
    })
  );

  app.delete(
    '/api/discord/unlink',
    requireAuth,
    asyncHandler(async (req: AuthenticatedRequest, res) => {
      await withTransaction(async () => {
        await execute('DELETE FROM discord_connections WHERE user_id = $1', [req.user!.id]);
        await execute('UPDATE users SET discord_id = NULL, discord_username = NULL WHERE id = $1', [req.user!.id]);
      });
      res.json({ ok: true });
    })
  );

  app.post(
    '/api/admin/discord/rules',
    requireRole('Administrator'),
    asyncHandler(async (req: AuthenticatedRequest, res) => {
      const schema = z.object({
        ruleType: z.enum(['rank_role', 'vip_role', 'clan_sync', 'match_feed']),
        nexoraKey: z.string().min(1).max(60),
        discordRoleName: z.string().min(1).max(80),
        discordChannelLabel: z.string().max(80).default(''),
        enabled: z.boolean().default(true),
      });
      const parsed = schema.safeParse(req.body);
      if (!parsed.success) return res.status(400).json({ error: 'Invalid Discord sync rule' });

      const id = `dsr_${crypto.randomUUID().slice(0, 8)}`;
      await execute(
        `INSERT INTO discord_sync_rules (id, rule_type, nexora_key, discord_role_name, discord_channel_label, enabled, updated_at)
         VALUES ($1, $2, $3, $4, $5, $6, $7)`,
        [
          id,
          parsed.data.ruleType,
          parsed.data.nexoraKey,
          parsed.data.discordRoleName,
          parsed.data.discordChannelLabel,
          parsed.data.enabled ? 1 : 0,
          new Date().toISOString(),
        ]
      );
      await writeV6Audit(req.user!.id, req.user!.displayName, 'DISCORD_RULE_ADD', id, parsed.data.discordRoleName);
      res.json({ ok: true, id });
    })
  );

  app.delete(
    '/api/admin/discord/rules/:id',
    requireRole('Administrator'),
    asyncHandler(async (req: AuthenticatedRequest, res) => {
      await execute('DELETE FROM discord_sync_rules WHERE id = $1', [req.params.id]);
      res.json({ ok: true });
    })
  );

  // ---------------- PROFILE SHOWCASE MODULES (13 TYPES) ----------------
  app.get(
    '/api/players/:id/showcase',
    asyncHandler(async (req, res) => {
      const rows = await queryAll<Record<string, unknown>>(
        'SELECT * FROM profile_showcase_modules WHERE user_id = $1 ORDER BY sort_order ASC',
        [req.params.id]
      );

      res.json({
        modules: rows.map((r) => ({
          id: String(r.id),
          moduleType: String(r.module_type),
          title: String(r.title || ''),
          config: JSON.parse(String(r.config_json || '{}')),
          sortOrder: Number(r.sort_order || 0),
          isVisible: Boolean(r.is_visible),
        })),
      });
    })
  );

  app.put(
    '/api/profile/showcase',
    requireAuth,
    asyncHandler(async (req: AuthenticatedRequest, res) => {
      const schema = z.object({
        modules: z
          .array(
            z.object({
              id: z.string().max(64).optional(),
              moduleType: z.enum([
                'favorite_skins',
                'equipped_loadout',
                'rank_showcase',
                'stats_summary',
                'recent_matches',
                'achievements',
                'clan_banner',
                'bio_social',
                'custom_spotlight',
                'featured_cosmetics',
                'music_playlist',
                'screenshot_highlight',
                'badges_medals',
              ]),
              title: z.string().max(64).default(''),
              config: z.record(z.string(), z.unknown()).default({}),
              isVisible: z.boolean().default(true),
            })
          )
          .max(13),
      });
      const parsed = schema.safeParse(req.body);
      if (!parsed.success) return res.status(400).json({ error: 'Invalid showcase modules' });

      const now = new Date().toISOString();
      await withTransaction(async () => {
        await execute('DELETE FROM profile_showcase_modules WHERE user_id = $1', [req.user!.id]);
        for (let idx = 0; idx < parsed.data.modules.length; idx++) {
          const m = parsed.data.modules[idx];
          const modId = m.id && m.id.length > 2 ? m.id : `psm_${crypto.randomUUID().slice(0, 10)}`;
          await execute(
            `INSERT INTO profile_showcase_modules (id, user_id, module_type, title, config_json, sort_order, is_visible, updated_at)
             VALUES ($1, $2, $3, $4, $5, $6, $7, $8)`,
            [modId, req.user!.id, m.moduleType, m.title, JSON.stringify(m.config || {}), idx, m.isVisible ? 1 : 0, now]
          );
        }
      });

      const saved = await queryAll<Record<string, unknown>>(
        'SELECT * FROM profile_showcase_modules WHERE user_id = $1 ORDER BY sort_order ASC',
        [req.user!.id]
      );

      res.json({
        ok: true,
        modules: saved.map((r) => ({
          id: String(r.id),
          moduleType: String(r.module_type),
          title: String(r.title || ''),
          config: JSON.parse(String(r.config_json || '{}')),
          sortOrder: Number(r.sort_order || 0),
          isVisible: Boolean(r.is_visible),
        })),
      });
    })
  );

  // ---------------- GDPR ACCOUNT DATA EXPORT & SAFE DELETION ----------------
  app.get(
    '/api/account/export',
    requireAuth,
    asyncHandler(async (req: AuthenticatedRequest, res) => {
      const uid = req.user!.id;
      const profile = await queryOne<Record<string, unknown>>('SELECT * FROM users WHERE id = $1', [uid]);
      const stats = await queryOne('SELECT * FROM player_statistics WHERE user_id = $1', [uid]);
      const transactions = await queryAll('SELECT * FROM reward_transactions WHERE user_id = $1 ORDER BY created_at DESC', [
        uid,
      ]);
      const entitlements = await queryAll('SELECT * FROM user_entitlements WHERE user_id = $1', [uid]);
      const loadouts = await queryAll('SELECT * FROM loadouts WHERE user_id = $1', [uid]);
      const eloHistory = await queryAll('SELECT * FROM elo_history WHERE user_id = $1 ORDER BY created_at DESC', [uid]);
      const friends = await queryAll('SELECT * FROM friends WHERE user_id = $1', [uid]);
      const showcase = await queryAll(
        'SELECT * FROM profile_showcase_modules WHERE user_id = $1 ORDER BY sort_order ASC',
        [uid]
      );
      const messages = await queryAll('SELECT id, channel_id, body, created_at FROM chat_messages WHERE user_id = $1', [
        uid,
      ]);

      const payload = {
        exportedAt: new Date().toISOString(),
        platform: 'NEXORA CS2',
        profile: profile
          ? {
              id: profile.id,
              username: profile.username,
              displayName: profile.display_name,
              steamId64: profile.steam_id64,
              elo: profile.elo,
              nexPoints: profile.nex_points,
              bio: profile.bio,
              createdAt: profile.created_at,
            }
          : null,
        stats,
        eloHistory,
        transactions,
        entitlements,
        loadouts,
        friends,
        showcase,
        chatMessagesCount: messages.length,
        chatMessages: messages,
      };

      res.setHeader('Content-Disposition', `attachment; filename="nexora-export-${uid}.json"`);
      res.json(payload);
    })
  );

  app.post(
    '/api/account/delete',
    requireAuth,
    asyncHandler(async (req: AuthenticatedRequest, res) => {
      const schema = z.object({ confirm: z.literal('DELETE') });
      const parsed = schema.safeParse(req.body);
      if (!parsed.success) return res.status(400).json({ error: 'Type DELETE to confirm account removal' });
      if (req.user!.role === 'Owner') {
        return res.status(400).json({ error: 'Primary owner account cannot be deleted while active' });
      }

      const uid = req.user!.id;
      const now = new Date().toISOString();
      const anonName = `DeletedPlayer_${uid.slice(-4)}`;

      await withTransaction(async () => {
        await execute(
          `UPDATE users SET
             display_name = $1,
             username = $2,
             steam_id64 = NULL,
             avatar_url = '',
             banner_url = NULL,
             bio = '',
             social_links_json = '{}',
             discord_id = NULL,
             discord_username = NULL,
             privacy_profile_public = 0,
             deleted_at = $3
           WHERE id = $4`,
          [anonName, `deleted_${uid}`, now, uid]
        );
        await execute('DELETE FROM friends WHERE user_id = $1 OR friend_id = $2', [uid, uid]);
        await execute('DELETE FROM party_members WHERE user_id = $1', [uid]);
        await execute('DELETE FROM queue_entries WHERE user_id = $1', [uid]);
        await execute('DELETE FROM discord_connections WHERE user_id = $1', [uid]);
        await execute('DELETE FROM sessions WHERE user_id = $1', [uid]);
      });

      clearSessionCookie(res);
      res.json({ ok: true, anonymizedAs: anonName });
    })
  );

  // ---------------- ADMIN V6 ECOSYSTEM PANEL ----------------
  app.get(
    '/api/admin/v6/overview',
    requireRole('Helper'),
    asyncHandler(async (_req, res) => {
      const [
        realtimeHealth,
        channels,
        messageReports,
        chatMutes,
        queues,
        activeLobbies,
        parties,
        discordRules,
      ] = await Promise.all([
        getRealtimeHealthStats(),
        queryAll('SELECT * FROM chat_channels ORDER BY category ASC, sort_order ASC'),
        queryAll(
          `SELECT mr.*, u.display_name as reporter_name, tu.display_name as target_name
           FROM message_reports mr
           JOIN users u ON u.id = mr.reporter_id
           LEFT JOIN users tu ON tu.id = mr.target_user_id
           ORDER BY mr.created_at DESC LIMIT 40`
        ),
        queryAll(
          `SELECT cm.*, u.display_name
           FROM chat_mutes cm JOIN users u ON u.id = cm.user_id
           ORDER BY cm.created_at DESC`
        ),
        queryAll(
          `SELECT mq.*, (SELECT COUNT(*)::int FROM queue_entries qe WHERE qe.queue_id = mq.id AND qe.status = 'queued') as queued_count
           FROM matchmaking_queues mq ORDER BY mq.team_size DESC`
        ),
        queryAll(
          `SELECT ml.*, (SELECT COUNT(*)::int FROM match_lobby_players mlp WHERE mlp.lobby_id = ml.id) as player_count
           FROM match_lobbies ml ORDER BY ml.created_at DESC LIMIT 20`
        ),
        queryAll(
          `SELECT p.*, u.display_name as leader_name,
                  (SELECT COUNT(*)::int FROM party_members pm WHERE pm.party_id = p.id) as member_count
           FROM parties p JOIN users u ON u.id = p.leader_id
           ORDER BY p.updated_at DESC LIMIT 20`
        ),
        queryAll('SELECT * FROM discord_sync_rules ORDER BY rule_type ASC'),
      ]);

      res.json({
        realtimeHealth,
        channels,
        messageReports,
        chatMutes,
        queues,
        activeLobbies,
        parties,
        discordRules,
      });
    })
  );

  app.post(
    '/api/admin/channels',
    requireAuth,
    asyncHandler(async (req: AuthenticatedRequest, res) => {
      if (!hasMinimumRole(req.user!.role, 'Administrator') && !userHasPermission(req.user, 'can_manage_channels')) {
        return res.status(403).json({ error: 'Channel management permission required' });
      }
      const schema = z.object({
        slug: z.string().min(2).max(32).regex(/^[a-z0-9-]+$/),
        name: z.string().min(2).max(40),
        nameMn: z.string().min(2).max(40),
        description: z.string().max(160).default(''),
        descriptionMn: z.string().max(160).default(''),
        slowModeSec: z.number().int().min(0).max(300).default(0),
        isPrivate: z.boolean().default(false),
      });
      const parsed = schema.safeParse(req.body);
      if (!parsed.success) return res.status(400).json({ error: 'Invalid channel configuration' });

      const id = `ch_${parsed.data.slug}`;
      const existing = await queryOne('SELECT id FROM chat_channels WHERE id = $1 OR slug = $2', [
        id,
        parsed.data.slug,
      ]);
      if (existing) {
        return res.status(409).json({ error: 'Channel slug already exists' });
      }

      try {
        await execute(
          `INSERT INTO chat_channels (id, slug, name, name_mn, description, description_mn, category, slow_mode_sec, is_private, is_archived, sort_order, created_by, created_at)
           VALUES ($1, $2, $3, $4, $5, $6, 'community', $7, $8, 0, 50, $9, $10)`,
          [
            id,
            parsed.data.slug,
            parsed.data.name,
            parsed.data.nameMn,
            parsed.data.description,
            parsed.data.descriptionMn,
            parsed.data.slowModeSec,
            parsed.data.isPrivate ? 1 : 0,
            req.user!.id,
            new Date().toISOString(),
          ]
        );
        await writeV6Audit(req.user!.id, req.user!.displayName, 'CHANNEL_CREATE', id, parsed.data.name);
        res.json({ ok: true, id });
      } catch {
        res.status(409).json({ error: 'Channel slug already exists' });
      }
    })
  );

  app.patch(
    '/api/admin/channels/:id',
    requireAuth,
    asyncHandler(async (req: AuthenticatedRequest, res) => {
      if (!hasMinimumRole(req.user!.role, 'Moderator') && !userHasPermission(req.user, 'can_manage_channels')) {
        return res.status(403).json({ error: 'Permission denied' });
      }
      const schema = z.object({
        slowModeSec: z.number().int().min(0).max(300).optional(),
        isArchived: z.boolean().optional(),
        isPrivate: z.boolean().optional(),
      });
      const parsed = schema.safeParse(req.body);
      if (!parsed.success) return res.status(400).json({ error: 'Invalid channel update' });

      await execute(
        `UPDATE chat_channels SET
           slow_mode_sec = COALESCE($1, slow_mode_sec),
           is_archived = COALESCE($2, is_archived),
           is_private = COALESCE($3, is_private)
         WHERE id = $4`,
        [
          parsed.data.slowModeSec ?? null,
          parsed.data.isArchived === undefined ? null : parsed.data.isArchived ? 1 : 0,
          parsed.data.isPrivate === undefined ? null : parsed.data.isPrivate ? 1 : 0,
          req.params.id,
        ]
      );
      res.json({ ok: true });
    })
  );

  app.post(
    '/api/admin/chat/mute',
    requireRole('Moderator'),
    asyncHandler(async (req: AuthenticatedRequest, res) => {
      const schema = z.object({
        userId: z.string().min(1),
        reason: z.string().min(2).max(160),
        durationMinutes: z.number().int().min(1).max(43200).nullable().optional(),
      });
      const parsed = schema.safeParse(req.body);
      if (!parsed.success) return res.status(400).json({ error: 'Invalid mute payload' });

      const now = new Date().toISOString();
      const expiresAt = parsed.data.durationMinutes
        ? new Date(Date.now() + parsed.data.durationMinutes * 60 * 1000).toISOString()
        : null;

      await execute(
        `INSERT INTO chat_mutes (user_id, muted_by, reason, expires_at, created_at)
         VALUES ($1, $2, $3, $4, $5)
         ON CONFLICT(user_id) DO UPDATE SET muted_by = EXCLUDED.muted_by, reason = EXCLUDED.reason, expires_at = EXCLUDED.expires_at, created_at = EXCLUDED.created_at`,
        [parsed.data.userId, req.user!.id, parsed.data.reason, expiresAt, now]
      );

      await emitNotificationToUser({
        userId: parsed.data.userId,
        title: 'Chat Moderation Notice',
        body: `You have been muted in chat: ${parsed.data.reason}`,
        category: 'moderation_notice',
      });
      await writeV6Audit(req.user!.id, req.user!.displayName, 'CHAT_MUTE', parsed.data.userId, parsed.data.reason);
      res.json({ ok: true });
    })
  );

  app.delete(
    '/api/admin/chat/mute/:userId',
    requireRole('Moderator'),
    asyncHandler(async (req: AuthenticatedRequest, res) => {
      await execute('DELETE FROM chat_mutes WHERE user_id = $1', [req.params.userId]);
      await writeV6Audit(req.user!.id, req.user!.displayName, 'CHAT_UNMUTE', req.params.userId, 'Mute lifted');
      res.json({ ok: true });
    })
  );

  app.patch(
    '/api/admin/chat/reports/:id',
    requireRole('Moderator'),
    asyncHandler(async (req: AuthenticatedRequest, res) => {
      const schema = z.object({ status: z.enum(['open', 'resolved', 'dismissed']) });
      const parsed = schema.safeParse(req.body);
      if (!parsed.success) return res.status(400).json({ error: 'Invalid status' });

      await execute('UPDATE message_reports SET status = $1, reviewed_by = $2 WHERE id = $3', [
        parsed.data.status,
        req.user!.id,
        req.params.id,
      ]);
      res.json({ ok: true });
    })
  );

  app.patch(
    '/api/admin/matchmaking/queues/:id',
    requireRole('Administrator'),
    asyncHandler(async (req: AuthenticatedRequest, res) => {
      const schema = z.object({
        isEnabled: z.boolean().optional(),
        minElo: z.number().int().min(0).max(4000).optional(),
      });
      const parsed = schema.safeParse(req.body);
      if (!parsed.success) return res.status(400).json({ error: 'Invalid queue update' });

      await execute(
        `UPDATE matchmaking_queues SET
           is_enabled = COALESCE($1, is_enabled),
           min_elo = COALESCE($2, min_elo)
         WHERE id = $3`,
        [
          parsed.data.isEnabled === undefined ? null : parsed.data.isEnabled ? 1 : 0,
          parsed.data.minElo ?? null,
          req.params.id,
        ]
      );
      res.json({ ok: true });
    })
  );

  app.post(
    '/api/admin/notifications/broadcast',
    requireRole('Administrator'),
    asyncHandler(async (req: AuthenticatedRequest, res) => {
      const schema = z.object({
        title: z.string().min(2).max(90),
        body: z.string().min(4).max(320),
        category: z.string().default('system_alert'),
        actionUrl: z.string().max(120).optional(),
      });
      const parsed = schema.safeParse(req.body);
      if (!parsed.success) return res.status(400).json({ error: 'Invalid broadcast payload' });

      const users = await queryAll<{ id: string }>('SELECT id FROM users WHERE deleted_at IS NULL');
      for (const u of users) {
        await emitNotificationToUser({
          userId: u.id,
          title: parsed.data.title,
          body: parsed.data.body,
          category: parsed.data.category,
          actionUrl: parsed.data.actionUrl ?? null,
          actorId: req.user!.id,
          actorName: req.user!.displayName,
        });
      }
      await writeV6Audit(req.user!.id, req.user!.displayName, 'NOTIFICATION_BROADCAST', 'all_users', parsed.data.title);
      res.json({ ok: true, recipients: users.length });
    })
  );

  void requirePermission;
}
