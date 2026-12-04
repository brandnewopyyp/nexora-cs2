import crypto from 'node:crypto';
import type { Express } from 'express';
import { z } from 'zod';
import { AuthenticatedRequest, requireAuth } from './auth.ts';
import { execute, queryAll, queryOne, withTransaction } from './db.ts';
import { getAllRanks, resolveRankForElo } from './elo.ts';
import { asyncHandler } from './http.ts';
import {
  emitNotificationToUser,
  getEffectiveUserPresence,
  publishRealtimeEvent,
  revokeUserScopeSubscriptions,
} from './realtime.ts';

export async function getHydratedParty(partyId: string, viewerId?: string | null) {
  const party = await queryOne<Record<string, unknown>>('SELECT * FROM parties WHERE id = $1', [partyId]);
  if (!party) return null;

  const ranks = await getAllRanks();
  const memberRows = await queryAll<Record<string, unknown>>(
    `SELECT pm.is_ready, pm.joined_at, u.id as user_id, u.display_name, u.avatar_url, u.avatar_frame, u.elo, c.tag as clan_tag
     FROM party_members pm
     JOIN users u ON u.id = pm.user_id
     LEFT JOIN clan_members cm ON cm.user_id = u.id
     LEFT JOIN clans c ON c.id = cm.clan_id
     WHERE pm.party_id = $1
     ORDER BY pm.joined_at ASC`,
    [partyId]
  );

  const msgRows = await queryAll<Record<string, unknown>>(
    `SELECT pm.id, pm.user_id, pm.body, pm.created_at, u.display_name
     FROM party_messages pm
     JOIN users u ON u.id = pm.user_id
     WHERE pm.party_id = $1
     ORDER BY pm.created_at DESC LIMIT 30`,
    [partyId]
  );

  const leaderId = String(party.leader_id);
  const members = await Promise.all(
    memberRows.map(async (m) => {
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
        presenceStatus: (await getEffectiveUserPresence(uid, viewerId)).status,
        joinedAt: String(m.joined_at),
      };
    })
  );

  return {
    id: partyId,
    leaderId,
    mode: String(party.mode),
    region: String(party.region),
    privacy: String(party.privacy),
    maxSize: Number(party.max_size || 5),
    status: String(party.status),
    members,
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

async function broadcastPartyUpdate(partyId: string) {
  const hydrated = await getHydratedParty(partyId);
  if (!hydrated) return;
  await publishRealtimeEvent(`party:${partyId}`, 'party_updated', { party: hydrated });
  for (const m of hydrated.members) {
    await publishRealtimeEvent(`user:${m.userId}`, 'party_updated', { party: hydrated });
  }
}

export function registerPartyRoutes(app: Express) {
  app.get(
    '/api/parties/me',
    requireAuth,
    asyncHandler(async (req: AuthenticatedRequest, res) => {
      const mem = await queryOne<{ party_id: string }>('SELECT party_id FROM party_members WHERE user_id = $1', [
        req.user!.id,
      ]);

      const now = new Date().toISOString();
      const invRows = await queryAll<Record<string, unknown>>(
        `SELECT pi.*, u.display_name as inviter_name, u.avatar_url as inviter_avatar, p.mode,
                (SELECT COUNT(*)::int FROM party_members pm WHERE pm.party_id = p.id) as member_count
         FROM party_invitations pi
         JOIN users u ON u.id = pi.inviter_id
         JOIN parties p ON p.id = pi.party_id
         WHERE pi.invitee_id = $1 AND pi.status = 'pending' AND pi.expires_at > $2
         ORDER BY pi.created_at DESC`,
        [req.user!.id, now]
      );

      res.json({
        party: mem ? await getHydratedParty(mem.party_id, req.user!.id) : null,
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
    })
  );

  app.post(
    '/api/parties',
    requireAuth,
    asyncHandler(async (req: AuthenticatedRequest, res) => {
      const existing = await queryOne<{ party_id: string }>('SELECT party_id FROM party_members WHERE user_id = $1', [
        req.user!.id,
      ]);
      if (existing) {
        return res.json({ ok: true, party: await getHydratedParty(existing.party_id, req.user!.id) });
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
      await withTransaction(async () => {
        await execute(
          `INSERT INTO parties (id, leader_id, mode, region, privacy, max_size, status, created_at, updated_at)
           VALUES ($1, $2, $3, $4, $5, 5, 'idle', $6, $7)`,
          [partyId, req.user!.id, parsed.data.mode, parsed.data.region, parsed.data.privacy, now, now]
        );
        await execute('INSERT INTO party_members (party_id, user_id, is_ready, joined_at) VALUES ($1, $2, 1, $3)', [
          partyId,
          req.user!.id,
          now,
        ]);
      });

      const party = await getHydratedParty(partyId, req.user!.id);
      await publishRealtimeEvent(`user:${req.user!.id}`, 'party_updated', { party });
      res.json({ ok: true, party });
    })
  );

  app.post(
    '/api/parties/invite',
    requireAuth,
    asyncHandler(async (req: AuthenticatedRequest, res) => {
      const schema = z.object({ inviteeId: z.string().min(1).max(64) });
      const parsed = schema.safeParse(req.body);
      if (!parsed.success) return res.status(400).json({ error: 'Invalid inviteeId' });
      const inviteeId = parsed.data.inviteeId;
      if (inviteeId === req.user!.id) return res.status(400).json({ error: 'Cannot invite yourself' });

      const blocked = await queryOne(
        'SELECT 1 as ok FROM user_blocks WHERE (blocker_id = $1 AND blocked_id = $2) OR (blocker_id = $3 AND blocked_id = $4)',
        [req.user!.id, inviteeId, inviteeId, req.user!.id]
      );
      if (blocked) return res.status(403).json({ error: 'Cannot invite blocked player' });

      const target = await queryOne<{ id: string; display_name: string }>(
        'SELECT id, display_name FROM users WHERE id = $1 AND deleted_at IS NULL',
        [inviteeId]
      );
      if (!target) return res.status(404).json({ error: 'Player not found' });

      let mem = await queryOne<{ party_id: string }>('SELECT party_id FROM party_members WHERE user_id = $1', [
        req.user!.id,
      ]);

      const now = new Date().toISOString();
      if (!mem) {
        const partyId = `pty_${crypto.randomUUID().slice(0, 10)}`;
        await withTransaction(async () => {
          await execute(
            `INSERT INTO parties (id, leader_id, mode, region, privacy, max_size, status, created_at, updated_at)
             VALUES ($1, $2, 'Competitive 5v5', 'MN-UB', 'friends', 5, 'idle', $3, $4)`,
            [partyId, req.user!.id, now, now]
          );
          await execute('INSERT INTO party_members (party_id, user_id, is_ready, joined_at) VALUES ($1, $2, 1, $3)', [
            partyId,
            req.user!.id,
            now,
          ]);
        });
        mem = { party_id: partyId };
      }

      const party = await queryOne<Record<string, unknown>>('SELECT * FROM parties WHERE id = $1', [mem.party_id]);
      const countRow = await queryOne<{ c: number }>('SELECT COUNT(*)::int as c FROM party_members WHERE party_id = $1', [
        mem.party_id,
      ]);
      const count = countRow?.c ?? 0;
      if (count >= Number(party?.max_size || 5)) {
        return res.status(400).json({ error: 'Party is full (5/5 players)' });
      }

      const invId = `pinv_${crypto.randomUUID().slice(0, 10)}`;
      const expiresAt = new Date(Date.now() + 5 * 60 * 1000).toISOString();
      await execute(
        `INSERT INTO party_invitations (id, party_id, inviter_id, invitee_id, status, expires_at, created_at)
         VALUES ($1, $2, $3, $4, 'pending', $5, $6)`,
        [invId, mem.party_id, req.user!.id, inviteeId, expiresAt, now]
      );

      await emitNotificationToUser({
        userId: inviteeId,
        title: `Party Invite · ${req.user!.displayName}`,
        body: `Join ${req.user!.displayName}'s ${String(party?.mode || 'Competitive 5v5')} squad (${count}/5)`,
        category: 'party_invite',
        actionUrl: '#/play',
        actorId: req.user!.id,
        actorName: req.user!.displayName,
        actorAvatar: req.user!.avatarUrl,
        meta: { invitationId: invId, partyId: mem.party_id },
      });
      await publishRealtimeEvent(`user:${inviteeId}`, 'party_invite', { invitationId: invId, partyId: mem.party_id });
      res.json({ ok: true, invitationId: invId, party: await getHydratedParty(mem.party_id, req.user!.id) });
    })
  );

  app.post(
    '/api/parties/invitations/:id/accept',
    requireAuth,
    asyncHandler(async (req: AuthenticatedRequest, res) => {
      const inv = await queryOne<Record<string, unknown>>(
        'SELECT * FROM party_invitations WHERE id = $1 AND invitee_id = $2',
        [req.params.id, req.user!.id]
      );
      if (!inv || String(inv.status) !== 'pending') {
        return res.status(404).json({ error: 'Invitation not found or already handled' });
      }
      if (new Date(String(inv.expires_at)).getTime() < Date.now()) {
        await execute("UPDATE party_invitations SET status = 'expired' WHERE id = $1", [req.params.id]);
        return res.status(410).json({ error: 'Invitation expired' });
      }

      const partyId = String(inv.party_id);
      const party = await queryOne<Record<string, unknown>>('SELECT * FROM parties WHERE id = $1', [partyId]);
      if (!party) return res.status(404).json({ error: 'Party no longer exists' });

      const countRow = await queryOne<{ c: number }>('SELECT COUNT(*)::int as c FROM party_members WHERE party_id = $1', [
        partyId,
      ]);
      if ((countRow?.c ?? 0) >= Number(party.max_size || 5)) {
        return res.status(409).json({ error: 'Party is already full' });
      }

      const oldMembership = await queryOne<{ party_id: string }>('SELECT party_id FROM party_members WHERE user_id = $1', [
        req.user!.id,
      ]);

      const now = new Date().toISOString();
      await withTransaction(async () => {
        if (oldMembership && oldMembership.party_id !== partyId) {
          await execute('DELETE FROM party_members WHERE user_id = $1', [req.user!.id]);
        }
        await execute(
          `INSERT INTO party_members (party_id, user_id, is_ready, joined_at)
           VALUES ($1, $2, 0, $3)
           ON CONFLICT (user_id) DO UPDATE SET
             party_id = EXCLUDED.party_id,
             is_ready = EXCLUDED.is_ready,
             joined_at = EXCLUDED.joined_at`,
          [partyId, req.user!.id, now]
        );
        await execute("UPDATE party_invitations SET status = 'accepted' WHERE id = $1", [req.params.id]);
      });

      if (oldMembership && oldMembership.party_id !== partyId) {
        revokeUserScopeSubscriptions(req.user!.id, `party:${oldMembership.party_id}`);
        await broadcastPartyUpdate(oldMembership.party_id);
      }
      await broadcastPartyUpdate(partyId);
      res.json({ ok: true, party: await getHydratedParty(partyId, req.user!.id) });
    })
  );

  app.post(
    '/api/parties/invitations/:id/decline',
    requireAuth,
    asyncHandler(async (req: AuthenticatedRequest, res) => {
      await execute("UPDATE party_invitations SET status = 'declined' WHERE id = $1 AND invitee_id = $2", [
        req.params.id,
        req.user!.id,
      ]);
      res.json({ ok: true });
    })
  );

  app.post(
    '/api/parties/leave',
    requireAuth,
    asyncHandler(async (req: AuthenticatedRequest, res) => {
      const mem = await queryOne<{ party_id: string }>('SELECT party_id FROM party_members WHERE user_id = $1', [
        req.user!.id,
      ]);
      if (!mem) return res.json({ ok: true });

      const party = await queryOne<Record<string, unknown>>('SELECT * FROM parties WHERE id = $1', [mem.party_id]);
      await execute('DELETE FROM party_members WHERE party_id = $1 AND user_id = $2', [mem.party_id, req.user!.id]);
      await execute('DELETE FROM queue_entries WHERE user_id = $1', [req.user!.id]);
      revokeUserScopeSubscriptions(req.user!.id, `party:${mem.party_id}`);

      const remaining = await queryAll<{ user_id: string }>(
        'SELECT user_id FROM party_members WHERE party_id = $1 ORDER BY joined_at ASC',
        [mem.party_id]
      );

      if (remaining.length === 0) {
        await execute('DELETE FROM parties WHERE id = $1', [mem.party_id]);
        await publishRealtimeEvent(`user:${req.user!.id}`, 'party_disbanded', { partyId: mem.party_id });
      } else {
        if (party && String(party.leader_id) === req.user!.id) {
          await execute('UPDATE parties SET leader_id = $1, updated_at = $2 WHERE id = $3', [
            remaining[0].user_id,
            new Date().toISOString(),
            mem.party_id,
          ]);
        }
        await broadcastPartyUpdate(mem.party_id);
        await publishRealtimeEvent(`user:${req.user!.id}`, 'party_disbanded', { partyId: mem.party_id });
      }

      res.json({ ok: true });
    })
  );

  app.post(
    '/api/parties/ready',
    requireAuth,
    asyncHandler(async (req: AuthenticatedRequest, res) => {
      const schema = z.object({ ready: z.boolean() });
      const parsed = schema.safeParse(req.body);
      if (!parsed.success) return res.status(400).json({ error: 'Invalid ready flag' });

      const mem = await queryOne<{ party_id: string }>('SELECT party_id FROM party_members WHERE user_id = $1', [
        req.user!.id,
      ]);
      if (!mem) return res.status(404).json({ error: 'Not in a party' });

      await execute('UPDATE party_members SET is_ready = $1 WHERE party_id = $2 AND user_id = $3', [
        parsed.data.ready ? 1 : 0,
        mem.party_id,
        req.user!.id,
      ]);
      await broadcastPartyUpdate(mem.party_id);
      res.json({ ok: true, party: await getHydratedParty(mem.party_id, req.user!.id) });
    })
  );

  app.patch(
    '/api/parties/settings',
    requireAuth,
    asyncHandler(async (req: AuthenticatedRequest, res) => {
      const schema = z.object({
        mode: z.string().min(2).max(40).optional(),
        region: z.string().min(2).max(20).optional(),
        privacy: z.enum(['invite_only', 'friends', 'open']).optional(),
      });
      const parsed = schema.safeParse(req.body);
      if (!parsed.success) return res.status(400).json({ error: 'Invalid settings' });

      const party = await queryOne<Record<string, unknown>>('SELECT * FROM parties WHERE leader_id = $1', [
        req.user!.id,
      ]);
      if (!party) return res.status(403).json({ error: 'Only the party leader can change lobby settings' });

      await execute(
        `UPDATE parties SET
           mode = COALESCE($1, mode),
           region = COALESCE($2, region),
           privacy = COALESCE($3, privacy),
           updated_at = $4
         WHERE id = $5`,
        [
          parsed.data.mode ?? null,
          parsed.data.region ?? null,
          parsed.data.privacy ?? null,
          new Date().toISOString(),
          String(party.id),
        ]
      );

      await broadcastPartyUpdate(String(party.id));
      res.json({ ok: true, party: await getHydratedParty(String(party.id), req.user!.id) });
    })
  );

  app.post(
    '/api/parties/promote',
    requireAuth,
    asyncHandler(async (req: AuthenticatedRequest, res) => {
      const schema = z.object({ targetUserId: z.string().min(1) });
      const parsed = schema.safeParse(req.body);
      if (!parsed.success) return res.status(400).json({ error: 'Invalid targetUserId' });

      const party = await queryOne<Record<string, unknown>>('SELECT * FROM parties WHERE leader_id = $1', [
        req.user!.id,
      ]);
      if (!party) return res.status(403).json({ error: 'Only party leader can transfer leadership' });

      const partyId = String(party.id);
      const targetMem = await queryOne('SELECT 1 as ok FROM party_members WHERE party_id = $1 AND user_id = $2', [
        partyId,
        parsed.data.targetUserId,
      ]);
      if (!targetMem) return res.status(404).json({ error: 'Player is not in your party' });

      await execute('UPDATE parties SET leader_id = $1, updated_at = $2 WHERE id = $3', [
        parsed.data.targetUserId,
        new Date().toISOString(),
        partyId,
      ]);
      await broadcastPartyUpdate(partyId);
      res.json({ ok: true, party: await getHydratedParty(partyId, req.user!.id) });
    })
  );

  app.post(
    '/api/parties/kick',
    requireAuth,
    asyncHandler(async (req: AuthenticatedRequest, res) => {
      const schema = z.object({ targetUserId: z.string().min(1) });
      const parsed = schema.safeParse(req.body);
      if (!parsed.success) return res.status(400).json({ error: 'Invalid targetUserId' });
      if (parsed.data.targetUserId === req.user!.id) return res.status(400).json({ error: 'Use leave instead' });

      const party = await queryOne<Record<string, unknown>>('SELECT * FROM parties WHERE leader_id = $1', [
        req.user!.id,
      ]);
      if (!party) return res.status(403).json({ error: 'Only party leader can kick members' });

      const partyId = String(party.id);
      await execute('DELETE FROM party_members WHERE party_id = $1 AND user_id = $2', [
        partyId,
        parsed.data.targetUserId,
      ]);
      revokeUserScopeSubscriptions(parsed.data.targetUserId, `party:${partyId}`);
      await publishRealtimeEvent(`user:${parsed.data.targetUserId}`, 'party_disbanded', { partyId, kicked: true });
      await broadcastPartyUpdate(partyId);
      res.json({ ok: true });
    })
  );

  app.post(
    '/api/parties/messages',
    requireAuth,
    asyncHandler(async (req: AuthenticatedRequest, res) => {
      const schema = z.object({ body: z.string().min(1).max(600) });
      const parsed = schema.safeParse(req.body);
      if (!parsed.success) return res.status(400).json({ error: 'Empty message' });

      const mem = await queryOne<{ party_id: string }>('SELECT party_id FROM party_members WHERE user_id = $1', [
        req.user!.id,
      ]);
      if (!mem) return res.status(404).json({ error: 'Not in a party' });

      const id = `pmsg_${crypto.randomUUID().slice(0, 10)}`;
      const now = new Date().toISOString();
      await execute('INSERT INTO party_messages (id, party_id, user_id, body, created_at) VALUES ($1, $2, $3, $4, $5)', [
        id,
        mem.party_id,
        req.user!.id,
        parsed.data.body.trim(),
        now,
      ]);
      await broadcastPartyUpdate(mem.party_id);
      res.json({ ok: true, id });
    })
  );
}
