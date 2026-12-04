import type { Express } from 'express';
import { z } from 'zod';
import { AuthenticatedRequest, requireAuth } from './auth.ts';
import { execute, queryAll, queryOne, withTransaction } from './db.ts';
import { getAllRanks, resolveRankForElo } from './elo.ts';
import { asyncHandler } from './http.ts';
import { emitNotificationToUser, getEffectiveUserPresence, publishRealtimeEvent, setUserPresence } from './realtime.ts';

export function registerSocialV6Routes(app: Express) {
  // ---------------- PRESENCE ----------------
  app.post(
    '/api/presence',
    requireAuth,
    asyncHandler(async (req: AuthenticatedRequest, res) => {
      const schema = z.object({
        status: z.enum(['auto', 'online', 'away', 'busy', 'invisible']),
        activityText: z.string().max(80).optional(),
      });
      const parsed = schema.safeParse(req.body);
      if (!parsed.success) return res.status(400).json({ error: 'Invalid presence status' });

      const effStatus = parsed.data.status === 'auto' ? 'online' : parsed.data.status;
      await setUserPresence(req.user!.id, {
        status: effStatus,
        manualStatus: parsed.data.status,
        activityText: parsed.data.activityText,
      });
      res.json({ ok: true, presence: await getEffectiveUserPresence(req.user!.id, req.user!.id) });
    })
  );

  // ---------------- FRIENDS & MUTUALS ----------------
  app.get(
    '/api/friends',
    requireAuth,
    asyncHandler(async (req: AuthenticatedRequest, res) => {
      const ranks = await getAllRanks();
      const myId = req.user!.id;

      const rows = await queryAll<Record<string, unknown>>(
        `SELECT f.user_id, f.friend_id, f.status, f.is_favorite, f.created_at,
                u.id as other_id, u.display_name, u.avatar_url, u.avatar_frame, u.elo,
                c.tag as clan_tag
         FROM friends f
         JOIN users u ON u.id = CASE WHEN f.user_id = $1 THEN f.friend_id ELSE f.user_id END
         LEFT JOIN clan_members cm ON cm.user_id = u.id
         LEFT JOIN clans c ON c.id = cm.clan_id
         WHERE (f.user_id = $2 OR f.friend_id = $3) AND u.deleted_at IS NULL`,
        [myId, myId, myId]
      );

      const acceptedMap = new Map<string, Record<string, unknown>>();
      const incoming: Array<Record<string, unknown>> = [];
      const outgoing: Array<Record<string, unknown>> = [];

      for (const r of rows) {
        const otherId = String(r.other_id);
        const status = String(r.status);
        const pres = await getEffectiveUserPresence(otherId, myId);
        const elo = Number(r.elo || 1000);
        const base = {
          userId: otherId,
          displayName: String(r.display_name),
          avatarUrl: String(r.avatar_url || ''),
          avatarFrame: String(r.avatar_frame || 'default'),
          elo,
          clanTag: r.clan_tag ? String(r.clan_tag) : null,
          rankInfo: resolveRankForElo(elo, ranks).currentRank,
          isFavorite: Boolean(r.is_favorite),
          presenceStatus: pres.status,
          activityText: pres.activityText,
        };

        if (status === 'accepted') {
          if (!acceptedMap.has(otherId) || String(r.user_id) === myId) {
            acceptedMap.set(otherId, { ...base, status: 'accepted' });
          }
        } else if (status === 'pending') {
          if (String(r.friend_id) === myId) {
            incoming.push({ ...base, status: 'pending_incoming' });
          } else {
            outgoing.push({ ...base, status: 'pending_outgoing' });
          }
        }
      }

      const blockedRows = await queryAll<Record<string, unknown>>(
        `SELECT ub.blocked_id as user_id, u.display_name, u.avatar_url, ub.created_at
         FROM user_blocks ub JOIN users u ON u.id = ub.blocked_id
         WHERE ub.blocker_id = $1`,
        [myId]
      );

      const teammateRows = await queryAll<Record<string, unknown>>(
        `SELECT mp2.user_id, u.display_name, u.avatar_url, u.avatar_frame, u.elo, COUNT(*)::int as matches_together
         FROM match_players mp1
         JOIN match_players mp2 ON mp2.match_id = mp1.match_id AND mp2.team = mp1.team AND mp2.user_id != mp1.user_id
         JOIN users u ON u.id = mp2.user_id
         WHERE mp1.user_id = $1 AND u.deleted_at IS NULL
         GROUP BY mp2.user_id, u.display_name, u.avatar_url, u.avatar_frame, u.elo
         ORDER BY matches_together DESC LIMIT 10`,
        [myId]
      );

      const recentTeammates = await Promise.all(
        teammateRows.map(async (t) => ({
          userId: String(t.user_id),
          displayName: String(t.display_name),
          avatarUrl: String(t.avatar_url || ''),
          avatarFrame: String(t.avatar_frame || 'default'),
          elo: Number(t.elo || 1000),
          matchesTogether: Number(t.matches_together || 0),
          presenceStatus: (await getEffectiveUserPresence(String(t.user_id), myId)).status,
        }))
      );

      res.json({
        friends: Array.from(acceptedMap.values()),
        incoming,
        outgoing,
        blocked: blockedRows.map((b) => ({
          userId: String(b.user_id),
          displayName: String(b.display_name),
          avatarUrl: String(b.avatar_url || ''),
          createdAt: String(b.created_at),
        })),
        recentTeammates,
      });
    })
  );

  app.post(
    '/api/friends/request',
    requireAuth,
    asyncHandler(async (req: AuthenticatedRequest, res) => {
      const schema = z.object({
        friendId: z.string().min(1).max(64).optional(),
        username: z.string().min(1).max(40).optional(),
      });
      const parsed = schema.safeParse(req.body);
      if (!parsed.success || (!parsed.data.friendId && !parsed.data.username)) {
        return res.status(400).json({ error: 'Provide friendId or username' });
      }

      const target = parsed.data.friendId
        ? await queryOne<{ id: string; display_name: string; friend_request_privacy: string }>(
            'SELECT id, display_name, friend_request_privacy FROM users WHERE id = $1 AND deleted_at IS NULL',
            [parsed.data.friendId]
          )
        : await queryOne<{ id: string; display_name: string; friend_request_privacy: string }>(
            'SELECT id, display_name, friend_request_privacy FROM users WHERE (LOWER(username) = LOWER($1) OR LOWER(display_name) = LOWER($2)) AND deleted_at IS NULL LIMIT 1',
            [parsed.data.username!, parsed.data.username!]
          );

      if (!target) return res.status(404).json({ error: 'Player not found' });
      if (target.id === req.user!.id) return res.status(400).json({ error: 'Cannot add yourself' });

      const blocked = await queryOne(
        'SELECT 1 as ok FROM user_blocks WHERE (blocker_id = $1 AND blocked_id = $2) OR (blocker_id = $3 AND blocked_id = $4)',
        [req.user!.id, target.id, target.id, req.user!.id]
      );
      if (blocked) return res.status(403).json({ error: 'Friend request unavailable due to block settings' });

      if (target.friend_request_privacy === 'nobody') {
        return res.status(403).json({ error: 'This player is not accepting friend requests' });
      }

      const now = new Date().toISOString();
      const reversePending = await queryOne(
        "SELECT 1 as ok FROM friends WHERE user_id = $1 AND friend_id = $2 AND status = 'pending'",
        [target.id, req.user!.id]
      );

      if (reversePending) {
        await withTransaction(async () => {
          await execute("UPDATE friends SET status = 'accepted', updated_at = $1 WHERE user_id = $2 AND friend_id = $3", [
            now,
            target.id,
            req.user!.id,
          ]);
          await execute(
            `INSERT INTO friends (user_id, friend_id, status, is_favorite, created_at, updated_at)
             VALUES ($1, $2, 'accepted', 0, $3, $4)
             ON CONFLICT(user_id, friend_id) DO UPDATE SET status = 'accepted', updated_at = EXCLUDED.updated_at`,
            [req.user!.id, target.id, now, now]
          );
        });
        await publishRealtimeEvent(`user:${target.id}`, 'friend_accepted', { userId: req.user!.id });
        return res.json({ ok: true, status: 'accepted' });
      }

      const alreadyAccepted = await queryOne(
        "SELECT 1 as ok FROM friends WHERE user_id = $1 AND friend_id = $2 AND status = 'accepted'",
        [req.user!.id, target.id]
      );
      if (alreadyAccepted) return res.json({ ok: true, status: 'accepted' });

      await execute(
        `INSERT INTO friends (user_id, friend_id, status, is_favorite, created_at, updated_at)
         VALUES ($1, $2, 'pending', 0, $3, $4)
         ON CONFLICT(user_id, friend_id) DO UPDATE SET status = 'pending', updated_at = EXCLUDED.updated_at`,
        [req.user!.id, target.id, now, now]
      );

      await emitNotificationToUser({
        userId: target.id,
        title: `Friend request · ${req.user!.displayName}`,
        body: `${req.user!.displayName} wants to add you as a CS2 friend`,
        category: 'friend_request',
        actionUrl: '#/community',
        actorId: req.user!.id,
        actorName: req.user!.displayName,
        actorAvatar: req.user!.avatarUrl,
      });
      await publishRealtimeEvent(`user:${target.id}`, 'friend_request', { fromUserId: req.user!.id });
      res.json({ ok: true, status: 'pending' });
    })
  );

  app.post(
    '/api/friends/:id/accept',
    requireAuth,
    asyncHandler(async (req: AuthenticatedRequest, res) => {
      const senderId = req.params.id;
      const reqRow = await queryOne(
        "SELECT 1 as ok FROM friends WHERE user_id = $1 AND friend_id = $2 AND status = 'pending'",
        [senderId, req.user!.id]
      );
      if (!reqRow) return res.status(404).json({ error: 'Pending friend request not found' });

      const now = new Date().toISOString();
      await withTransaction(async () => {
        await execute("UPDATE friends SET status = 'accepted', updated_at = $1 WHERE user_id = $2 AND friend_id = $3", [
          now,
          senderId,
          req.user!.id,
        ]);
        await execute(
          `INSERT INTO friends (user_id, friend_id, status, is_favorite, created_at, updated_at)
           VALUES ($1, $2, 'accepted', 0, $3, $4)
           ON CONFLICT(user_id, friend_id) DO UPDATE SET status = 'accepted', updated_at = EXCLUDED.updated_at`,
          [req.user!.id, senderId, now, now]
        );
      });

      await emitNotificationToUser({
        userId: senderId,
        title: `${req.user!.displayName} accepted your friend request`,
        body: 'You can now invite each other to lobbies and direct messages.',
        category: 'friend_request',
        actionUrl: `#/profile/${encodeURIComponent(req.user!.id)}`,
        actorId: req.user!.id,
        actorName: req.user!.displayName,
        actorAvatar: req.user!.avatarUrl,
      });
      await publishRealtimeEvent(`user:${senderId}`, 'friend_accepted', { userId: req.user!.id });
      res.json({ ok: true });
    })
  );

  app.post(
    '/api/friends/:id/decline',
    requireAuth,
    asyncHandler(async (req: AuthenticatedRequest, res) => {
      await execute('DELETE FROM friends WHERE (user_id = $1 AND friend_id = $2) OR (user_id = $3 AND friend_id = $4)', [
        req.params.id,
        req.user!.id,
        req.user!.id,
        req.params.id,
      ]);
      res.json({ ok: true });
    })
  );

  app.patch(
    '/api/friends/:id/favorite',
    requireAuth,
    asyncHandler(async (req: AuthenticatedRequest, res) => {
      const schema = z.object({ favorite: z.boolean() });
      const parsed = schema.safeParse(req.body);
      if (!parsed.success) return res.status(400).json({ error: 'Invalid favorite flag' });
      await execute('UPDATE friends SET is_favorite = $1, updated_at = $2 WHERE user_id = $3 AND friend_id = $4', [
        parsed.data.favorite ? 1 : 0,
        new Date().toISOString(),
        req.user!.id,
        req.params.id,
      ]);
      res.json({ ok: true, isFavorite: parsed.data.favorite });
    })
  );

  // ---------------- BLOCKS ----------------
  app.post(
    '/api/blocks',
    requireAuth,
    asyncHandler(async (req: AuthenticatedRequest, res) => {
      const schema = z.object({ userId: z.string().min(1).max(64) });
      const parsed = schema.safeParse(req.body);
      if (!parsed.success) return res.status(400).json({ error: 'Invalid userId' });
      if (parsed.data.userId === req.user!.id) return res.status(400).json({ error: 'Cannot block yourself' });

      const now = new Date().toISOString();
      await withTransaction(async () => {
        await execute(
          'INSERT INTO user_blocks (blocker_id, blocked_id, created_at) VALUES ($1, $2, $3) ON CONFLICT DO NOTHING',
          [req.user!.id, parsed.data.userId, now]
        );
        await execute('DELETE FROM friends WHERE (user_id = $1 AND friend_id = $2) OR (user_id = $3 AND friend_id = $4)', [
          req.user!.id,
          parsed.data.userId,
          parsed.data.userId,
          req.user!.id,
        ]);
        await execute(
          'DELETE FROM party_invitations WHERE (inviter_id = $1 AND invitee_id = $2) OR (inviter_id = $3 AND invitee_id = $4)',
          [req.user!.id, parsed.data.userId, parsed.data.userId, req.user!.id]
        );
      });
      res.json({ ok: true });
    })
  );

  app.delete(
    '/api/blocks/:id',
    requireAuth,
    asyncHandler(async (req: AuthenticatedRequest, res) => {
      await execute('DELETE FROM user_blocks WHERE blocker_id = $1 AND blocked_id = $2', [req.user!.id, req.params.id]);
      res.json({ ok: true });
    })
  );
}
