import type { Express } from 'express';
import { z } from 'zod';
import { AuthenticatedRequest, requireAuth } from './auth.ts';
import { db } from './db.ts';
import { getAllRanks, resolveRankForElo } from './elo.ts';
import { emitNotificationToUser, getEffectiveUserPresence, publishRealtimeEvent, setUserPresence } from './realtime.ts';

export function registerSocialV6Routes(app: Express) {
  // ---------------- PRESENCE ----------------
  app.post('/api/presence', requireAuth, (req: AuthenticatedRequest, res) => {
    const schema = z.object({
      status: z.enum(['auto', 'online', 'away', 'busy', 'invisible']),
      activityText: z.string().max(80).optional(),
    });
    const parsed = schema.safeParse(req.body);
    if (!parsed.success) return res.status(400).json({ error: 'Invalid presence status' });

    const effStatus = parsed.data.status === 'auto' ? 'online' : parsed.data.status;
    setUserPresence(req.user!.id, {
      status: effStatus,
      manualStatus: parsed.data.status,
      activityText: parsed.data.activityText,
    });
    res.json({ ok: true, presence: getEffectiveUserPresence(req.user!.id, req.user!.id) });
  });

  // ---------------- FRIENDS & MUTUALS ----------------
  app.get('/api/friends', requireAuth, (req: AuthenticatedRequest, res) => {
    const ranks = getAllRanks();
    const myId = req.user!.id;

    const rows = db
      .prepare(
        `SELECT f.user_id, f.friend_id, f.status, f.is_favorite, f.created_at,
                u.id as other_id, u.display_name, u.avatar_url, u.avatar_frame, u.elo,
                c.tag as clan_tag
         FROM friends f
         JOIN users u ON u.id = CASE WHEN f.user_id = ? THEN f.friend_id ELSE f.user_id END
         LEFT JOIN clan_members cm ON cm.user_id = u.id
         LEFT JOIN clans c ON c.id = cm.clan_id
         WHERE (f.user_id = ? OR f.friend_id = ?) AND u.deleted_at IS NULL`
      )
      .all(myId, myId, myId) as Array<Record<string, unknown>>;

    const acceptedMap = new Map<string, Record<string, unknown>>();
    const incoming: Array<Record<string, unknown>> = [];
    const outgoing: Array<Record<string, unknown>> = [];

    for (const r of rows) {
      const otherId = String(r.other_id);
      const status = String(r.status);
      const pres = getEffectiveUserPresence(otherId, myId);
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
        // Prefer the row owned by myId so is_favorite reflects my preference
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

    const blockedRows = db
      .prepare(
        `SELECT ub.blocked_id as user_id, u.display_name, u.avatar_url, ub.created_at
         FROM user_blocks ub JOIN users u ON u.id = ub.blocked_id
         WHERE ub.blocker_id = ?`
      )
      .all(myId) as Array<Record<string, unknown>>;

    const teammateRows = db
      .prepare(
        `SELECT mp2.user_id, u.display_name, u.avatar_url, u.avatar_frame, u.elo, COUNT(*) as matches_together
         FROM match_players mp1
         JOIN match_players mp2 ON mp2.match_id = mp1.match_id AND mp2.team = mp1.team AND mp2.user_id != mp1.user_id
         JOIN users u ON u.id = mp2.user_id
         WHERE mp1.user_id = ? AND u.deleted_at IS NULL
         GROUP BY mp2.user_id
         ORDER BY matches_together DESC LIMIT 10`
      )
      .all(myId) as Array<Record<string, unknown>>;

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
      recentTeammates: teammateRows.map((t) => ({
        userId: String(t.user_id),
        displayName: String(t.display_name),
        avatarUrl: String(t.avatar_url || ''),
        avatarFrame: String(t.avatar_frame || 'default'),
        elo: Number(t.elo || 1000),
        matchesTogether: Number(t.matches_together || 0),
        presenceStatus: getEffectiveUserPresence(String(t.user_id), myId).status,
      })),
    });
  });

  app.post('/api/friends/request', requireAuth, (req: AuthenticatedRequest, res) => {
    const schema = z.object({
      friendId: z.string().min(1).max(64).optional(),
      username: z.string().min(1).max(40).optional(),
    });
    const parsed = schema.safeParse(req.body);
    if (!parsed.success || (!parsed.data.friendId && !parsed.data.username)) {
      return res.status(400).json({ error: 'Provide friendId or username' });
    }

    const target = parsed.data.friendId
      ? (db
          .prepare('SELECT id, display_name, friend_request_privacy FROM users WHERE id = ? AND deleted_at IS NULL')
          .get(parsed.data.friendId) as { id: string; display_name: string; friend_request_privacy: string } | undefined)
      : (db
          .prepare(
            'SELECT id, display_name, friend_request_privacy FROM users WHERE (LOWER(username) = LOWER(?) OR LOWER(display_name) = LOWER(?)) AND deleted_at IS NULL LIMIT 1'
          )
          .get(parsed.data.username!, parsed.data.username!) as
          | { id: string; display_name: string; friend_request_privacy: string }
          | undefined);

    if (!target) return res.status(404).json({ error: 'Player not found' });
    if (target.id === req.user!.id) return res.status(400).json({ error: 'Cannot add yourself' });

    const blocked = db
      .prepare('SELECT 1 FROM user_blocks WHERE (blocker_id = ? AND blocked_id = ?) OR (blocker_id = ? AND blocked_id = ?)')
      .get(req.user!.id, target.id, target.id, req.user!.id);
    if (blocked) return res.status(403).json({ error: 'Friend request unavailable due to block settings' });

    if (target.friend_request_privacy === 'nobody') {
      return res.status(403).json({ error: 'This player is not accepting friend requests' });
    }

    const now = new Date().toISOString();
    // If target already sent an incoming pending request, accept mutually!
    const reversePending = db
      .prepare("SELECT 1 FROM friends WHERE user_id = ? AND friend_id = ? AND status = 'pending'")
      .get(target.id, req.user!.id);

    if (reversePending) {
      db.transaction(() => {
        db.prepare("UPDATE friends SET status = 'accepted', updated_at = ? WHERE user_id = ? AND friend_id = ?").run(
          now,
          target.id,
          req.user!.id
        );
        db.prepare(
          `INSERT INTO friends (user_id, friend_id, status, is_favorite, created_at, updated_at)
           VALUES (?, ?, 'accepted', 0, ?, ?)
           ON CONFLICT(user_id, friend_id) DO UPDATE SET status = 'accepted', updated_at = excluded.updated_at`
        ).run(req.user!.id, target.id, now, now);
      })();
      publishRealtimeEvent(`user:${target.id}`, 'friend_accepted', { userId: req.user!.id });
      return res.json({ ok: true, status: 'accepted' });
    }

    const alreadyAccepted = db
      .prepare("SELECT 1 FROM friends WHERE user_id = ? AND friend_id = ? AND status = 'accepted'")
      .get(req.user!.id, target.id);
    if (alreadyAccepted) return res.json({ ok: true, status: 'accepted' });

    db.prepare(
      `INSERT INTO friends (user_id, friend_id, status, is_favorite, created_at, updated_at)
       VALUES (?, ?, 'pending', 0, ?, ?)
       ON CONFLICT(user_id, friend_id) DO UPDATE SET status = 'pending', updated_at = excluded.updated_at`
    ).run(req.user!.id, target.id, now, now);

    emitNotificationToUser({
      userId: target.id,
      title: `Friend request · ${req.user!.displayName}`,
      body: `${req.user!.displayName} wants to add you as a CS2 friend`,
      category: 'friend_request',
      actionUrl: '#/community',
      actorId: req.user!.id,
      actorName: req.user!.displayName,
      actorAvatar: req.user!.avatarUrl,
    });
    publishRealtimeEvent(`user:${target.id}`, 'friend_request', { fromUserId: req.user!.id });
    res.json({ ok: true, status: 'pending' });
  });

  app.post('/api/friends/:id/accept', requireAuth, (req: AuthenticatedRequest, res) => {
    const senderId = req.params.id;
    const reqRow = db
      .prepare("SELECT 1 FROM friends WHERE user_id = ? AND friend_id = ? AND status = 'pending'")
      .get(senderId, req.user!.id);
    if (!reqRow) return res.status(404).json({ error: 'Pending friend request not found' });

    const now = new Date().toISOString();
    db.transaction(() => {
      db.prepare("UPDATE friends SET status = 'accepted', updated_at = ? WHERE user_id = ? AND friend_id = ?").run(
        now,
        senderId,
        req.user!.id
      );
      db.prepare(
        `INSERT INTO friends (user_id, friend_id, status, is_favorite, created_at, updated_at)
         VALUES (?, ?, 'accepted', 0, ?, ?)
         ON CONFLICT(user_id, friend_id) DO UPDATE SET status = 'accepted', updated_at = excluded.updated_at`
      ).run(req.user!.id, senderId, now, now);
    })();

    emitNotificationToUser({
      userId: senderId,
      title: `${req.user!.displayName} accepted your friend request`,
      body: 'You can now invite each other to lobbies and direct messages.',
      category: 'friend_request',
      actionUrl: `#/profile/${encodeURIComponent(req.user!.id)}`,
      actorId: req.user!.id,
      actorName: req.user!.displayName,
      actorAvatar: req.user!.avatarUrl,
    });
    publishRealtimeEvent(`user:${senderId}`, 'friend_accepted', { userId: req.user!.id });
    res.json({ ok: true });
  });

  app.post('/api/friends/:id/decline', requireAuth, (req: AuthenticatedRequest, res) => {
    db.prepare('DELETE FROM friends WHERE (user_id = ? AND friend_id = ?) OR (user_id = ? AND friend_id = ?)').run(
      req.params.id,
      req.user!.id,
      req.user!.id,
      req.params.id
    );
    res.json({ ok: true });
  });

  app.patch('/api/friends/:id/favorite', requireAuth, (req: AuthenticatedRequest, res) => {
    const schema = z.object({ favorite: z.boolean() });
    const parsed = schema.safeParse(req.body);
    if (!parsed.success) return res.status(400).json({ error: 'Invalid favorite flag' });
    db.prepare('UPDATE friends SET is_favorite = ?, updated_at = ? WHERE user_id = ? AND friend_id = ?').run(
      parsed.data.favorite ? 1 : 0,
      new Date().toISOString(),
      req.user!.id,
      req.params.id
    );
    res.json({ ok: true, isFavorite: parsed.data.favorite });
  });

  // ---------------- BLOCKS ----------------
  app.post('/api/blocks', requireAuth, (req: AuthenticatedRequest, res) => {
    const schema = z.object({ userId: z.string().min(1).max(64) });
    const parsed = schema.safeParse(req.body);
    if (!parsed.success) return res.status(400).json({ error: 'Invalid userId' });
    if (parsed.data.userId === req.user!.id) return res.status(400).json({ error: 'Cannot block yourself' });

    const now = new Date().toISOString();
    db.transaction(() => {
      db.prepare('INSERT OR IGNORE INTO user_blocks (blocker_id, blocked_id, created_at) VALUES (?, ?, ?)').run(
        req.user!.id,
        parsed.data.userId,
        now
      );
      db.prepare('DELETE FROM friends WHERE (user_id = ? AND friend_id = ?) OR (user_id = ? AND friend_id = ?)').run(
        req.user!.id,
        parsed.data.userId,
        parsed.data.userId,
        req.user!.id
      );
      db.prepare("DELETE FROM party_invitations WHERE (inviter_id = ? AND invitee_id = ?) OR (inviter_id = ? AND invitee_id = ?)").run(
        req.user!.id,
        parsed.data.userId,
        parsed.data.userId,
        req.user!.id
      );
    })();
    res.json({ ok: true });
  });

  app.delete('/api/blocks/:id', requireAuth, (req: AuthenticatedRequest, res) => {
    db.prepare('DELETE FROM user_blocks WHERE blocker_id = ? AND blocked_id = ?').run(req.user!.id, req.params.id);
    res.json({ ok: true });
  });
}
