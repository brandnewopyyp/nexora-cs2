import crypto from 'node:crypto';
import type { Express } from 'express';
import { z } from 'zod';
import { AuthenticatedRequest, requireAuth } from './auth.ts';
import { db } from './db.ts';
import { getAllRanks, resolveRankForElo } from './elo.ts';
import {
  emitNotificationToUser,
  getEffectiveUserPresence,
  publishRealtimeEvent,
  revokeUserScopeSubscriptions,
} from './realtime.ts';

export function getHydratedParty(partyId: string, viewerId?: string | null) {
  const party = db.prepare('SELECT * FROM parties WHERE id = ?').get(partyId) as Record<string, unknown> | undefined;
  if (!party) return null;

  const ranks = getAllRanks();
  const memberRows = db
    .prepare(
      `SELECT pm.is_ready, pm.joined_at, u.id as user_id, u.display_name, u.avatar_url, u.avatar_frame, u.elo, c.tag as clan_tag
       FROM party_members pm
       JOIN users u ON u.id = pm.user_id
       LEFT JOIN clan_members cm ON cm.user_id = u.id
       LEFT JOIN clans c ON c.id = cm.clan_id
       WHERE pm.party_id = ?
       ORDER BY pm.joined_at ASC`
    )
    .all(partyId) as Array<Record<string, unknown>>;

  const msgRows = db
    .prepare(
      `SELECT pm.id, pm.user_id, pm.body, pm.created_at, u.display_name
       FROM party_messages pm
       JOIN users u ON u.id = pm.user_id
       WHERE pm.party_id = ?
       ORDER BY pm.created_at DESC LIMIT 30`
    )
    .all(partyId) as Array<Record<string, unknown>>;

  const leaderId = String(party.leader_id);
  return {
    id: partyId,
    leaderId,
    mode: String(party.mode),
    region: String(party.region),
    privacy: String(party.privacy),
    maxSize: Number(party.max_size || 5),
    status: String(party.status),
    members: memberRows.map((m) => {
      const uid = String(m.user_id);
      const elo = Number(m.elo || 1000);
      return {
        userId: uid,
        displayName: String(m.display_name),
        avatarUrl: String(m.avatar_url || ''),
        avatarFrame: String(m.avatar_frame || 'default'),
        elo,
        clanTag: m.clan_tag ? String(m.clan_tag) : null,
        rankInfo: resolveRankForElo(elo, ranks).currentRank,
        isLeader: uid === leaderId,
        isReady: Boolean(m.is_ready) || uid === leaderId,
        presenceStatus: getEffectiveUserPresence(uid, viewerId).status,
        joinedAt: String(m.joined_at),
      };
    }),
    messages: msgRows.reverse().map((r) => ({
      id: String(r.id),
      userId: String(r.user_id),
      displayName: String(r.display_name),
      body: String(r.body),
      createdAt: String(r.created_at),
    })),
    createdAt: String(party.created_at),
  };
}

function broadcastPartyUpdate(partyId: string) {
  const hydrated = getHydratedParty(partyId);
  if (!hydrated) return;
  publishRealtimeEvent(`party:${partyId}`, 'party_updated', { party: hydrated });
  for (const m of hydrated.members) {
    publishRealtimeEvent(`user:${m.userId}`, 'party_updated', { party: hydrated });
  }
}

export function registerPartyRoutes(app: Express) {
  app.get('/api/parties/me', requireAuth, (req: AuthenticatedRequest, res) => {
    const mem = db.prepare('SELECT party_id FROM party_members WHERE user_id = ?').get(req.user!.id) as
      | { party_id: string }
      | undefined;

    const now = new Date().toISOString();
    const invRows = db
      .prepare(
        `SELECT pi.*, u.display_name as inviter_name, u.avatar_url as inviter_avatar, p.mode,
                (SELECT COUNT(*) FROM party_members pm WHERE pm.party_id = p.id) as member_count
         FROM party_invitations pi
         JOIN users u ON u.id = pi.inviter_id
         JOIN parties p ON p.id = pi.party_id
         WHERE pi.invitee_id = ? AND pi.status = 'pending' AND pi.expires_at > ?
         ORDER BY pi.created_at DESC`
      )
      .all(req.user!.id, now) as Array<Record<string, unknown>>;

    res.json({
      party: mem ? getHydratedParty(mem.party_id, req.user!.id) : null,
      invitations: invRows.map((i) => ({
        id: String(i.id),
        partyId: String(i.party_id),
        inviterId: String(i.inviter_id),
        inviterName: String(i.inviter_name),
        inviterAvatar: String(i.inviter_avatar || ''),
        mode: String(i.mode || 'Competitive 5v5'),
        memberCount: Number(i.member_count || 1),
        expiresAt: String(i.expires_at),
        createdAt: String(i.created_at),
      })),
    });
  });

  app.post('/api/parties', requireAuth, (req: AuthenticatedRequest, res) => {
    const existing = db.prepare('SELECT party_id FROM party_members WHERE user_id = ?').get(req.user!.id) as
      | { party_id: string }
      | undefined;
    if (existing) {
      return res.json({ ok: true, party: getHydratedParty(existing.party_id, req.user!.id) });
    }

    const schema = z.object({
      mode: z.string().min(2).max(40).default('Competitive 5v5'),
      region: z.string().min(2).max(20).default('MN-UB'),
      privacy: z.enum(['invite_only', 'friends', 'open']).default('friends'),
    });
    const parsed = schema.safeParse(req.body || {});
    if (!parsed.success) return res.status(400).json({ error: 'Invalid party settings' });

    const partyId = `pty_${crypto.randomUUID().slice(0, 10)}`;
    const now = new Date().toISOString();
    db.transaction(() => {
      db.prepare(
        `INSERT INTO parties (id, leader_id, mode, region, privacy, max_size, status, created_at, updated_at)
         VALUES (?, ?, ?, ?, ?, 5, 'idle', ?, ?)`
      ).run(partyId, req.user!.id, parsed.data.mode, parsed.data.region, parsed.data.privacy, now, now);
      db.prepare('INSERT INTO party_members (party_id, user_id, is_ready, joined_at) VALUES (?, ?, 1, ?)').run(
        partyId,
        req.user!.id,
        now
      );
    })();

    const party = getHydratedParty(partyId, req.user!.id);
    publishRealtimeEvent(`user:${req.user!.id}`, 'party_updated', { party });
    res.json({ ok: true, party });
  });

  app.post('/api/parties/invite', requireAuth, (req: AuthenticatedRequest, res) => {
    const schema = z.object({ inviteeId: z.string().min(1).max(64) });
    const parsed = schema.safeParse(req.body);
    if (!parsed.success) return res.status(400).json({ error: 'Invalid inviteeId' });
    const inviteeId = parsed.data.inviteeId;
    if (inviteeId === req.user!.id) return res.status(400).json({ error: 'Cannot invite yourself' });

    const blocked = db
      .prepare('SELECT 1 FROM user_blocks WHERE (blocker_id = ? AND blocked_id = ?) OR (blocker_id = ? AND blocked_id = ?)')
      .get(req.user!.id, inviteeId, inviteeId, req.user!.id);
    if (blocked) return res.status(403).json({ error: 'Cannot invite blocked player' });

    const target = db.prepare('SELECT id, display_name FROM users WHERE id = ? AND deleted_at IS NULL').get(inviteeId) as
      | { id: string; display_name: string }
      | undefined;
    if (!target) return res.status(404).json({ error: 'Player not found' });

    let mem = db.prepare('SELECT party_id FROM party_members WHERE user_id = ?').get(req.user!.id) as
      | { party_id: string }
      | undefined;

    const now = new Date().toISOString();
    if (!mem) {
      const partyId = `pty_${crypto.randomUUID().slice(0, 10)}`;
      db.transaction(() => {
        db.prepare(
          `INSERT INTO parties (id, leader_id, mode, region, privacy, max_size, status, created_at, updated_at)
           VALUES (?, ?, 'Competitive 5v5', 'MN-UB', 'friends', 5, 'idle', ?, ?)`
        ).run(partyId, req.user!.id, now, now);
        db.prepare('INSERT INTO party_members (party_id, user_id, is_ready, joined_at) VALUES (?, ?, 1, ?)').run(
          partyId,
          req.user!.id,
          now
        );
      })();
      mem = { party_id: partyId };
    }

    const party = db.prepare('SELECT * FROM parties WHERE id = ?').get(mem.party_id) as Record<string, unknown>;
    const count = (db.prepare('SELECT COUNT(*) as c FROM party_members WHERE party_id = ?').get(mem.party_id) as { c: number }).c;
    if (count >= Number(party.max_size || 5)) {
      return res.status(400).json({ error: 'Party is full (5/5 players)' });
    }

    const invId = `pinv_${crypto.randomUUID().slice(0, 10)}`;
    const expiresAt = new Date(Date.now() + 5 * 60 * 1000).toISOString();
    db.prepare(
      `INSERT INTO party_invitations (id, party_id, inviter_id, invitee_id, status, expires_at, created_at)
       VALUES (?, ?, ?, ?, 'pending', ?, ?)`
    ).run(invId, mem.party_id, req.user!.id, inviteeId, expiresAt, now);

    emitNotificationToUser({
      userId: inviteeId,
      title: `Party Invite · ${req.user!.displayName}`,
      body: `Join ${req.user!.displayName}'s ${String(party.mode)} squad (${count}/5)`,
      category: 'party_invite',
      actionUrl: '#/play',
      actorId: req.user!.id,
      actorName: req.user!.displayName,
      actorAvatar: req.user!.avatarUrl,
      meta: { invitationId: invId, partyId: mem.party_id },
    });
    publishRealtimeEvent(`user:${inviteeId}`, 'party_invite', { invitationId: invId, partyId: mem.party_id });
    res.json({ ok: true, invitationId: invId, party: getHydratedParty(mem.party_id, req.user!.id) });
  });

  app.post('/api/parties/invitations/:id/accept', requireAuth, (req: AuthenticatedRequest, res) => {
    const inv = db.prepare('SELECT * FROM party_invitations WHERE id = ? AND invitee_id = ?').get(req.params.id, req.user!.id) as
      | Record<string, unknown>
      | undefined;
    if (!inv || String(inv.status) !== 'pending') {
      return res.status(404).json({ error: 'Invitation not found or already handled' });
    }
    if (new Date(String(inv.expires_at)).getTime() < Date.now()) {
      db.prepare("UPDATE party_invitations SET status = 'expired' WHERE id = ?").run(req.params.id);
      return res.status(410).json({ error: 'Invitation expired' });
    }

    const partyId = String(inv.party_id);
    const party = db.prepare('SELECT * FROM parties WHERE id = ?').get(partyId) as Record<string, unknown> | undefined;
    if (!party) return res.status(404).json({ error: 'Party no longer exists' });

    const count = (db.prepare('SELECT COUNT(*) as c FROM party_members WHERE party_id = ?').get(partyId) as { c: number }).c;
    if (count >= Number(party.max_size || 5)) {
      return res.status(409).json({ error: 'Party is already full' });
    }

    const oldMembership = db.prepare('SELECT party_id FROM party_members WHERE user_id = ?').get(req.user!.id) as
      | { party_id: string }
      | undefined;

    const now = new Date().toISOString();
    db.transaction(() => {
      if (oldMembership && oldMembership.party_id !== partyId) {
        db.prepare('DELETE FROM party_members WHERE user_id = ?').run(req.user!.id);
      }
      db.prepare('INSERT OR REPLACE INTO party_members (party_id, user_id, is_ready, joined_at) VALUES (?, ?, 0, ?)').run(
        partyId,
        req.user!.id,
        now
      );
      db.prepare("UPDATE party_invitations SET status = 'accepted' WHERE id = ?").run(req.params.id);
    })();

    if (oldMembership && oldMembership.party_id !== partyId) {
      revokeUserScopeSubscriptions(req.user!.id, `party:${oldMembership.party_id}`);
      broadcastPartyUpdate(oldMembership.party_id);
    }
    broadcastPartyUpdate(partyId);
    res.json({ ok: true, party: getHydratedParty(partyId, req.user!.id) });
  });

  app.post('/api/parties/invitations/:id/decline', requireAuth, (req: AuthenticatedRequest, res) => {
    db.prepare("UPDATE party_invitations SET status = 'declined' WHERE id = ? AND invitee_id = ?").run(
      req.params.id,
      req.user!.id
    );
    res.json({ ok: true });
  });

  app.post('/api/parties/leave', requireAuth, (req: AuthenticatedRequest, res) => {
    const mem = db.prepare('SELECT party_id FROM party_members WHERE user_id = ?').get(req.user!.id) as
      | { party_id: string }
      | undefined;
    if (!mem) return res.json({ ok: true });

    const party = db.prepare('SELECT * FROM parties WHERE id = ?').get(mem.party_id) as Record<string, unknown> | undefined;
    db.prepare('DELETE FROM party_members WHERE party_id = ? AND user_id = ?').run(mem.party_id, req.user!.id);
    db.prepare('DELETE FROM queue_entries WHERE user_id = ?').run(req.user!.id);
    revokeUserScopeSubscriptions(req.user!.id, `party:${mem.party_id}`);

    const remaining = db
      .prepare('SELECT user_id FROM party_members WHERE party_id = ? ORDER BY joined_at ASC')
      .all(mem.party_id) as Array<{ user_id: string }>;

    if (remaining.length === 0) {
      db.prepare('DELETE FROM parties WHERE id = ?').run(mem.party_id);
      publishRealtimeEvent(`user:${req.user!.id}`, 'party_disbanded', { partyId: mem.party_id });
    } else {
      if (party && String(party.leader_id) === req.user!.id) {
        db.prepare('UPDATE parties SET leader_id = ?, updated_at = ? WHERE id = ?').run(
          remaining[0].user_id,
          new Date().toISOString(),
          mem.party_id
        );
      }
      broadcastPartyUpdate(mem.party_id);
      publishRealtimeEvent(`user:${req.user!.id}`, 'party_disbanded', { partyId: mem.party_id });
    }

    res.json({ ok: true });
  });

  app.post('/api/parties/ready', requireAuth, (req: AuthenticatedRequest, res) => {
    const schema = z.object({ ready: z.boolean() });
    const parsed = schema.safeParse(req.body);
    if (!parsed.success) return res.status(400).json({ error: 'Invalid ready flag' });

    const mem = db.prepare('SELECT party_id FROM party_members WHERE user_id = ?').get(req.user!.id) as
      | { party_id: string }
      | undefined;
    if (!mem) return res.status(404).json({ error: 'Not in a party' });

    db.prepare('UPDATE party_members SET is_ready = ? WHERE party_id = ? AND user_id = ?').run(
      parsed.data.ready ? 1 : 0,
      mem.party_id,
      req.user!.id
    );
    broadcastPartyUpdate(mem.party_id);
    res.json({ ok: true, party: getHydratedParty(mem.party_id, req.user!.id) });
  });

  app.patch('/api/parties/settings', requireAuth, (req: AuthenticatedRequest, res) => {
    const schema = z.object({
      mode: z.string().min(2).max(40).optional(),
      region: z.string().min(2).max(20).optional(),
      privacy: z.enum(['invite_only', 'friends', 'open']).optional(),
    });
    const parsed = schema.safeParse(req.body);
    if (!parsed.success) return res.status(400).json({ error: 'Invalid settings' });

    const party = db.prepare('SELECT * FROM parties WHERE leader_id = ?').get(req.user!.id) as
      | Record<string, unknown>
      | undefined;
    if (!party) return res.status(403).json({ error: 'Only the party leader can change lobby settings' });

    db.prepare(
      `UPDATE parties SET
         mode = COALESCE(?, mode),
         region = COALESCE(?, region),
         privacy = COALESCE(?, privacy),
         updated_at = ?
       WHERE id = ?`
    ).run(parsed.data.mode ?? null, parsed.data.region ?? null, parsed.data.privacy ?? null, new Date().toISOString(), String(party.id));

    broadcastPartyUpdate(String(party.id));
    res.json({ ok: true, party: getHydratedParty(String(party.id), req.user!.id) });
  });

  app.post('/api/parties/promote', requireAuth, (req: AuthenticatedRequest, res) => {
    const schema = z.object({ targetUserId: z.string().min(1) });
    const parsed = schema.safeParse(req.body);
    if (!parsed.success) return res.status(400).json({ error: 'Invalid targetUserId' });

    const party = db.prepare('SELECT * FROM parties WHERE leader_id = ?').get(req.user!.id) as
      | Record<string, unknown>
      | undefined;
    if (!party) return res.status(403).json({ error: 'Only party leader can transfer leadership' });

    const partyId = String(party.id);
    const targetMem = db
      .prepare('SELECT 1 FROM party_members WHERE party_id = ? AND user_id = ?')
      .get(partyId, parsed.data.targetUserId);
    if (!targetMem) return res.status(404).json({ error: 'Player is not in your party' });

    db.prepare('UPDATE parties SET leader_id = ?, updated_at = ? WHERE id = ?').run(
      parsed.data.targetUserId,
      new Date().toISOString(),
      partyId
    );
    broadcastPartyUpdate(partyId);
    res.json({ ok: true, party: getHydratedParty(partyId, req.user!.id) });
  });

  app.post('/api/parties/kick', requireAuth, (req: AuthenticatedRequest, res) => {
    const schema = z.object({ targetUserId: z.string().min(1) });
    const parsed = schema.safeParse(req.body);
    if (!parsed.success) return res.status(400).json({ error: 'Invalid targetUserId' });
    if (parsed.data.targetUserId === req.user!.id) return res.status(400).json({ error: 'Use leave instead' });

    const party = db.prepare('SELECT * FROM parties WHERE leader_id = ?').get(req.user!.id) as
      | Record<string, unknown>
      | undefined;
    if (!party) return res.status(403).json({ error: 'Only party leader can kick members' });

    const partyId = String(party.id);
    db.prepare('DELETE FROM party_members WHERE party_id = ? AND user_id = ?').run(partyId, parsed.data.targetUserId);
    revokeUserScopeSubscriptions(parsed.data.targetUserId, `party:${partyId}`);
    publishRealtimeEvent(`user:${parsed.data.targetUserId}`, 'party_disbanded', { partyId, kicked: true });
    broadcastPartyUpdate(partyId);
    res.json({ ok: true });
  });

  app.post('/api/parties/messages', requireAuth, (req: AuthenticatedRequest, res) => {
    const schema = z.object({ body: z.string().min(1).max(600) });
    const parsed = schema.safeParse(req.body);
    if (!parsed.success) return res.status(400).json({ error: 'Empty message' });

    const mem = db.prepare('SELECT party_id FROM party_members WHERE user_id = ?').get(req.user!.id) as
      | { party_id: string }
      | undefined;
    if (!mem) return res.status(404).json({ error: 'Not in a party' });

    const id = `pmsg_${crypto.randomUUID().slice(0, 10)}`;
    const now = new Date().toISOString();
    db.prepare('INSERT INTO party_messages (id, party_id, user_id, body, created_at) VALUES (?, ?, ?, ?, ?)').run(
      id,
      mem.party_id,
      req.user!.id,
      parsed.data.body.trim(),
      now
    );
    broadcastPartyUpdate(mem.party_id);
    res.json({ ok: true, id });
  });
}
