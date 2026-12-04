import crypto from 'node:crypto';
import fs from 'node:fs';
import express, { type Express } from 'express';
import { z } from 'zod';
import {
  AuthenticatedRequest,
  getUserCustomRoles,
  hasMinimumRole,
  requireAuth,
  userHasPermission,
} from './auth.ts';
import { execute, queryAll, queryOne, withTransaction } from './db.ts';
import { getAllRanks, resolveRankForElo } from './elo.ts';
import { asyncHandler } from './http.ts';
import { emitNotificationToUser, getEffectiveUserPresence, publishRealtimeEvent } from './realtime.ts';
import { resolveUploadPath, saveValidatedUpload } from './uploads.ts';

async function isUserBlockedBetween(userA: string, userB: string): Promise<boolean> {
  const row = await queryOne(
    'SELECT 1 as ok FROM user_blocks WHERE (blocker_id = $1 AND blocked_id = $2) OR (blocker_id = $3 AND blocked_id = $4)',
    [userA, userB, userB, userA]
  );
  return Boolean(row);
}

export async function canUserAccessScope(
  userId: string | null,
  scopeType: string,
  scopeId: string,
  userRole?: string
): Promise<boolean> {
  if (scopeType === 'channel') {
    const ch = await queryOne<{ id: string; category: string; scope_id: string | null; is_private: number }>(
      'SELECT id, category, scope_id, is_private FROM chat_channels WHERE id = $1',
      [scopeId]
    );
    if (!ch) return false;
    if (ch.category === 'community' && ch.is_private === 0) return true;
    if (!userId) return false;
    if (userRole && hasMinimumRole(userRole, 'Moderator')) return true;
    if (ch.category === 'clan' && ch.scope_id) {
      const mem = await queryOne<{ role: string }>(
        'SELECT role FROM clan_members WHERE clan_id = $1 AND user_id = $2',
        [ch.scope_id, userId]
      );
      if (!mem) return false;
      if (ch.id.startsWith('ch_clan_off_') && mem.role === 'Member') return false;
      return true;
    }
    return false;
  }

  if (!userId) return false;

  if (scopeType === 'dm') {
    return Boolean(
      await queryOne('SELECT 1 as ok FROM conversation_members WHERE conversation_id = $1 AND user_id = $2', [
        scopeId,
        userId,
      ])
    );
  }
  if (scopeType === 'clan') {
    return Boolean(
      await queryOne('SELECT 1 as ok FROM clan_members WHERE clan_id = $1 AND user_id = $2', [scopeId, userId])
    );
  }
  if (scopeType === 'party') {
    return Boolean(
      await queryOne('SELECT 1 as ok FROM party_members WHERE party_id = $1 AND user_id = $2', [scopeId, userId])
    );
  }
  return false;
}

async function evaluateChannelPerms(
  channel: { id: string; category: string; scope_id: string | null; is_private: number; is_archived: number },
  user: AuthenticatedRequest['user']
) {
  const isMod = Boolean(user && (hasMinimumRole(user.role, 'Moderator') || userHasPermission(user, 'can_moderate')));
  const isAdmin = Boolean(
    user && (hasMinimumRole(user.role, 'Administrator') || userHasPermission(user, 'can_manage_channels'))
  );

  if (channel.category === 'clan' && channel.scope_id) {
    if (!user) return { canRead: false, canWrite: false, canAttach: false, canPin: false, canModerate: false };
    const mem = await queryOne<{ role: string }>(
      'SELECT role FROM clan_members WHERE clan_id = $1 AND user_id = $2',
      [channel.scope_id, user.id]
    );
    if (!mem && !isAdmin) {
      return { canRead: false, canWrite: false, canAttach: false, canPin: false, canModerate: false };
    }
    const isOfficer = Boolean(mem && (mem.role === 'Leader' || mem.role === 'Officer'));
    if (channel.id.startsWith('ch_clan_off_') && !isOfficer && !isAdmin) {
      return { canRead: false, canWrite: false, canAttach: false, canPin: false, canModerate: false };
    }
    return {
      canRead: true,
      canWrite: !channel.is_archived,
      canAttach: !channel.is_archived,
      canPin: isOfficer || isMod,
      canModerate: isOfficer || isMod,
    };
  }

  const canRead = channel.is_private === 0 || Boolean(user && (isMod || isAdmin));
  if (!user) {
    return { canRead, canWrite: false, canAttach: false, canPin: false, canModerate: false };
  }

  const permRows = await queryAll<Record<string, unknown>>(
    'SELECT * FROM channel_permissions WHERE channel_id = $1',
    [channel.id]
  );

  let canWrite = !channel.is_archived;
  let canAttach = !channel.is_archived;
  let canPin = isMod;
  const canModerate = isMod;

  const userSlugs = new Set<string>(['player', ...(user.customRoles?.map((r) => r.slug) || [])]);
  const staffRow = permRows.find((p) => String(p.role_slug) === 'staff');
  const playerRow = permRows.find((p) => String(p.role_slug) === 'player');

  if (playerRow) {
    canWrite = Boolean(playerRow.can_write);
    canAttach = Boolean(playerRow.can_attach);
    canPin = Boolean(playerRow.can_pin);
  }
  for (const row of permRows) {
    if (userSlugs.has(String(row.role_slug))) {
      canWrite = canWrite || Boolean(row.can_write);
      canAttach = canAttach || Boolean(row.can_attach);
      canPin = canPin || Boolean(row.can_pin);
    }
  }
  if (isMod || isAdmin) {
    if (staffRow) {
      canWrite = Boolean(staffRow.can_write);
      canAttach = Boolean(staffRow.can_attach);
      canPin = Boolean(staffRow.can_pin);
    } else {
      canWrite = true;
      canAttach = true;
      canPin = true;
    }
  }
  if (channel.is_archived && !isAdmin) {
    canWrite = false;
    canAttach = false;
  }

  return { canRead, canWrite, canAttach, canPin, canModerate };
}

async function hydrateChatMessages(rows: Array<Record<string, unknown>>, viewerId: string | null) {
  if (rows.length === 0) return [];
  const ranks = await getAllRanks();
  const msgIds = rows.map((r) => String(r.id));

  const reactionRows = await queryAll<{ message_id: string; user_id: string; emoji: string }>(
    `SELECT message_id, user_id, emoji FROM message_reactions WHERE message_id = ANY($1::text[])`,
    [msgIds]
  );

  const reactionMap = new Map<string, Map<string, { count: number; reacted: boolean }>>();
  for (const rr of reactionRows) {
    let byEmoji = reactionMap.get(rr.message_id);
    if (!byEmoji) {
      byEmoji = new Map();
      reactionMap.set(rr.message_id, byEmoji);
    }
    const existing = byEmoji.get(rr.emoji) || { count: 0, reacted: false };
    existing.count += 1;
    if (viewerId && rr.user_id === viewerId) existing.reacted = true;
    byEmoji.set(rr.emoji, existing);
  }

  const attRows = await queryAll<Record<string, unknown>>(
    `SELECT * FROM message_attachments WHERE message_id = ANY($1::text[])`,
    [msgIds]
  );
  const attMap = new Map<string, Array<Record<string, unknown>>>();
  for (const a of attRows) {
    const mid = String(a.message_id || '');
    const list = attMap.get(mid) || [];
    list.push({
      id: String(a.id),
      filename: String(a.filename),
      mimeType: String(a.mime_type),
      sizeBytes: Number(a.size_bytes || 0),
      url: String(a.url),
    });
    attMap.set(mid, list);
  }

  const pinRows = await queryAll<{ message_id: string }>(
    `SELECT message_id FROM pinned_messages WHERE message_id = ANY($1::text[])`,
    [msgIds]
  );
  const pinSet = new Set(pinRows.map((p) => p.message_id));

  const replyIds = Array.from(new Set(rows.map((r) => r.reply_to_id).filter(Boolean).map(String)));
  const replyMap = new Map<string, { displayName: string; body: string }>();
  if (replyIds.length > 0) {
    const rRows = await queryAll<Record<string, unknown>>(
      `SELECT m.id, m.body, m.deleted_at, u.display_name
       FROM chat_messages m JOIN users u ON u.id = m.user_id WHERE m.id = ANY($1::text[])`,
      [replyIds]
    );
    for (const r of rRows) {
      replyMap.set(String(r.id), {
        displayName: String(r.display_name),
        body: r.deleted_at ? '[deleted]' : String(r.body).slice(0, 120),
      });
    }
  }

  const uniqueUserIds = Array.from(new Set(rows.map((r) => String(r.user_id))));
  const customRolesByUser = new Map<string, Awaited<ReturnType<typeof getUserCustomRoles>>['roles']>();
  await Promise.all(
    uniqueUserIds.map(async (uid) => {
      const { roles } = await getUserCustomRoles(uid);
      customRolesByUser.set(uid, roles);
    })
  );

  return rows.map((m) => {
    const id = String(m.id);
    const uid = String(m.user_id);
    const elo = Number(m.elo || 1000);
    const rMap = reactionMap.get(id);
    const reactions = rMap
      ? Array.from(rMap.entries()).map(([emoji, info]) => ({ emoji, count: info.count, reacted: info.reacted }))
      : [];
    return {
      id,
      channelId: String(m.channel_id),
      userId: uid,
      displayName: String(m.display_name),
      avatarUrl: String(m.avatar_url || ''),
      avatarFrame: String(m.avatar_frame || 'default'),
      clanTag: m.clan_tag ? String(m.clan_tag) : null,
      role: String(m.role || 'Player'),
      elo,
      rankInfo: resolveRankForElo(elo, ranks).currentRank,
      customRoles: customRolesByUser.get(uid) || [],
      replyToId: m.reply_to_id ? String(m.reply_to_id) : null,
      replyPreview: m.reply_to_id ? replyMap.get(String(m.reply_to_id)) || null : null,
      body: m.deleted_at ? '' : String(m.body),
      mentions: JSON.parse(String(m.mentions_json || '[]')),
      attachments: m.deleted_at ? [] : attMap.get(id) || [],
      reactions,
      pinned: pinSet.has(id),
      editedAt: m.edited_at ? String(m.edited_at) : null,
      deletedAt: m.deleted_at ? String(m.deleted_at) : null,
      createdAt: String(m.created_at),
    };
  });
}

export function registerChatRoutes(app: Express) {
  // ---------------- AUTHORIZED ATTACHMENTS ----------------
  app.post(
    '/api/attachments/upload',
    requireAuth,
    express.raw({ type: ['image/*', 'application/octet-stream'], limit: '6mb' }),
    asyncHandler(async (req: AuthenticatedRequest, res) => {
      const scopeType = String(req.query.scopeType || 'channel');
      const scopeId = String(req.query.scopeId || '');
      if (!['channel', 'dm', 'clan', 'party'].includes(scopeType) || !scopeId) {
        return res.status(400).json({ error: 'Invalid attachment scope' });
      }
      if (!(await canUserAccessScope(req.user!.id, scopeType, scopeId, req.user!.role))) {
        return res.status(403).json({ error: 'Access denied to upload into this scope' });
      }

      const bodyBuf = Buffer.isBuffer(req.body) ? req.body : Buffer.alloc(0);
      const saved = saveValidatedUpload(bodyBuf, 'image', { allowGif: true, maxBytes: 5 * 1024 * 1024 });
      if (!saved.ok) {
        return res.status(400).json({ error: saved.error });
      }

      const attId = `att_${crypto.randomUUID().slice(0, 12)}`;
      const url = `/api/attachments/${attId}`;
      const now = new Date().toISOString();
      await execute(
        `INSERT INTO message_attachments (id, uploader_id, scope_type, scope_id, message_id, filename, mime_type, size_bytes, url, created_at)
         VALUES ($1, $2, $3, $4, NULL, $5, $6, $7, $8, $9)`,
        [attId, req.user!.id, scopeType, scopeId, saved.filename, saved.mime, bodyBuf.length, url, now]
      );

      res.json({
        attachment: {
          id: attId,
          filename: saved.filename,
          mimeType: saved.mime,
          sizeBytes: bodyBuf.length,
          url,
        },
      });
    })
  );

  app.get(
    '/api/attachments/:id',
    asyncHandler(async (req: AuthenticatedRequest, res) => {
      const att = await queryOne<Record<string, unknown>>('SELECT * FROM message_attachments WHERE id = $1', [
        req.params.id,
      ]);
      if (!att) return res.status(404).json({ error: 'Attachment not found' });

      const scopeType = String(att.scope_type);
      const scopeId = String(att.scope_id);
      if (!(await canUserAccessScope(req.user?.id ?? null, scopeType, scopeId, req.user?.role))) {
        return res.status(403).json({ error: 'Not authorized to view this attachment' });
      }

      const resolved = resolveUploadPath(String(att.filename));
      if (!resolved || !fs.existsSync(resolved)) {
        return res.status(404).json({ error: 'File missing' });
      }

      res.setHeader('X-Content-Type-Options', 'nosniff');
      res.setHeader('Cache-Control', scopeType === 'channel' ? 'public, max-age=3600' : 'private, max-age=3600');
      res.type(String(att.mime_type || 'application/octet-stream'));
      res.sendFile(resolved);
    })
  );

  // ---------------- CHANNELS & MESSAGES ----------------
  app.get(
    '/api/chat/channels',
    asyncHandler(async (req: AuthenticatedRequest, res) => {
      const allChannels = await queryAll<Record<string, unknown>>(
        'SELECT * FROM chat_channels WHERE is_archived = 0 ORDER BY category ASC, sort_order ASC, name ASC'
      );

      const readMap = new Map<string, string>();
      if (req.user) {
        const reads = await queryAll<{ channel_id: string; last_read_at: string }>(
          'SELECT channel_id, last_read_at FROM message_read_states WHERE user_id = $1',
          [req.user.id]
        );
        reads.forEach((r) => readMap.set(r.channel_id, r.last_read_at));
      }

      const visible = [];
      for (const row of allChannels) {
        const ch = {
          id: String(row.id),
          category: String(row.category),
          scope_id: row.scope_id ? String(row.scope_id) : null,
          is_private: Number(row.is_private || 0),
          is_archived: Number(row.is_archived || 0),
        };
        const perms = await evaluateChannelPerms(ch, req.user);
        if (!perms.canRead) continue;

        let unreadCount = 0;
        if (req.user) {
          const lastRead = readMap.get(ch.id);
          const countRow = lastRead
            ? await queryOne<{ c: number }>(
                'SELECT COUNT(*)::int as c FROM chat_messages WHERE channel_id = $1 AND deleted_at IS NULL AND created_at > $2 AND user_id != $3',
                [ch.id, lastRead, req.user.id]
              )
            : await queryOne<{ c: number }>(
                'SELECT COUNT(*)::int as c FROM chat_messages WHERE channel_id = $1 AND deleted_at IS NULL AND user_id != $2',
                [ch.id, req.user.id]
              );
          unreadCount = countRow?.c ?? 0;
        }

        visible.push({
          id: ch.id,
          slug: String(row.slug),
          name: String(row.name),
          nameMn: String(row.name_mn),
          description: String(row.description || ''),
          descriptionMn: String(row.description_mn || ''),
          category: String(row.category),
          scopeId: row.scope_id ? String(row.scope_id) : null,
          slowModeSec: Number(row.slow_mode_sec || 0),
          isPrivate: Boolean(row.is_private),
          isArchived: Boolean(row.is_archived),
          sortOrder: Number(row.sort_order || 0),
          unreadCount,
          canWrite: perms.canWrite,
          canAttach: perms.canAttach,
          canPin: perms.canPin,
          canModerate: perms.canModerate,
        });
      }

      res.json({ channels: visible });
    })
  );

  app.get(
    '/api/chat/channels/:id/messages',
    asyncHandler(async (req: AuthenticatedRequest, res) => {
      const channelId = req.params.id;
      const ch = await queryOne<Record<string, unknown>>('SELECT * FROM chat_channels WHERE id = $1', [channelId]);
      if (!ch) return res.status(404).json({ error: 'Channel not found' });

      const perms = await evaluateChannelPerms(
        {
          id: String(ch.id),
          category: String(ch.category),
          scope_id: ch.scope_id ? String(ch.scope_id) : null,
          is_private: Number(ch.is_private || 0),
          is_archived: Number(ch.is_archived || 0),
        },
        req.user
      );
      if (!perms.canRead) return res.status(403).json({ error: 'Access denied to channel' });

      const q = String(req.query.q || '').trim();
      const limit = Math.min(100, Math.max(10, Number(req.query.limit || 50)));
      const before = typeof req.query.before === 'string' && req.query.before ? req.query.before : null;

      const params: unknown[] = [channelId];
      let whereExtra = '';
      if (before) {
        params.push(before);
        whereExtra += ` AND m.created_at < $${params.length}`;
      }
      if (q) {
        params.push(`%${q}%`);
        whereExtra += ` AND m.body ILIKE $${params.length}`;
      }
      if (req.user) {
        params.push(req.user.id);
        whereExtra += ` AND m.user_id NOT IN (SELECT blocked_id FROM user_blocks WHERE blocker_id = $${params.length})`;
      }

      params.push(limit);
      const limitParam = `$${params.length}`;
      const rawRows = await queryAll<Record<string, unknown>>(
        `SELECT m.*, u.display_name, u.avatar_url, u.avatar_frame, u.role, u.elo, c.tag as clan_tag
         FROM chat_messages m
         JOIN users u ON u.id = m.user_id
         LEFT JOIN clan_members cm ON cm.user_id = u.id
         LEFT JOIN clans c ON c.id = cm.clan_id
         WHERE m.channel_id = $1 ${whereExtra}
         ORDER BY m.created_at DESC
         LIMIT ${limitParam}`,
        params
      );

      const messages = await hydrateChatMessages(rawRows.reverse(), req.user?.id ?? null);

      const pinnedRows = await queryAll<Record<string, unknown>>(
        `SELECT m.*, u.display_name, u.avatar_url, u.avatar_frame, u.role, u.elo, c.tag as clan_tag
         FROM pinned_messages pm
         JOIN chat_messages m ON m.id = pm.message_id
         JOIN users u ON u.id = m.user_id
         LEFT JOIN clan_members cm ON cm.user_id = u.id
         LEFT JOIN clans c ON c.id = cm.clan_id
         WHERE pm.channel_id = $1 AND m.deleted_at IS NULL
         ORDER BY pm.pinned_at DESC LIMIT 10`,
        [channelId]
      );

      res.json({
        messages,
        pinnedMessages: await hydrateChatMessages(pinnedRows, req.user?.id ?? null),
        permissions: perms,
      });
    })
  );

  app.post(
    '/api/chat/channels/:id/messages',
    requireAuth,
    asyncHandler(async (req: AuthenticatedRequest, res) => {
      const channelId = req.params.id;
      const ch = await queryOne<Record<string, unknown>>('SELECT * FROM chat_channels WHERE id = $1', [channelId]);
      if (!ch) return res.status(404).json({ error: 'Channel not found' });

      const perms = await evaluateChannelPerms(
        {
          id: String(ch.id),
          category: String(ch.category),
          scope_id: ch.scope_id ? String(ch.scope_id) : null,
          is_private: Number(ch.is_private || 0),
          is_archived: Number(ch.is_archived || 0),
        },
        req.user
      );
      if (!perms.canRead || !perms.canWrite) {
        return res.status(403).json({ error: 'You do not have permission to post in this channel' });
      }

      const mute = await queryOne<{ reason: string; expires_at: string | null }>(
        'SELECT reason, expires_at FROM chat_mutes WHERE user_id = $1 AND (expires_at IS NULL OR expires_at > $2)',
        [req.user!.id, new Date().toISOString()]
      );
      if (mute) {
        return res.status(403).json({ error: `Chat muted: ${mute.reason}` });
      }

      const slowSec = Number(ch.slow_mode_sec || 0);
      if (slowSec > 0 && !perms.canModerate) {
        const last = await queryOne<{ created_at: string }>(
          'SELECT created_at FROM chat_messages WHERE channel_id = $1 AND user_id = $2 ORDER BY created_at DESC LIMIT 1',
          [channelId, req.user!.id]
        );
        if (last) {
          const diffSec = (Date.now() - new Date(last.created_at).getTime()) / 1000;
          if (diffSec < slowSec) {
            const wait = Math.ceil(slowSec - diffSec);
            return res.status(429).json({ error: `Slow mode active. Please wait ${wait}s.` });
          }
        }
      }

      const schema = z.object({
        body: z.string().max(1500).default(''),
        replyToId: z.string().max(64).nullable().optional(),
        attachmentIds: z.array(z.string().max(64)).max(4).optional(),
      });
      const parsed = schema.safeParse(req.body);
      if (!parsed.success) return res.status(400).json({ error: 'Invalid message payload' });

      const bodyText = parsed.data.body.trim();
      const attIds = parsed.data.attachmentIds || [];
      if (!bodyText && attIds.length === 0) {
        return res.status(400).json({ error: 'Message cannot be empty' });
      }
      if (attIds.length > 0 && !perms.canAttach) {
        return res.status(403).json({ error: 'Attachments are disabled in this channel' });
      }

      const mentionMatches = Array.from(bodyText.matchAll(/@([A-Za-z0-9_.-]{2,32})/g)).map((m) => m[1]);
      const mentions = Array.from(new Set(mentionMatches));
      const msgId = `msg_${crypto.randomUUID().slice(0, 12)}`;
      const now = new Date().toISOString();

      await withTransaction(async () => {
        await execute(
          `INSERT INTO chat_messages (id, channel_id, user_id, reply_to_id, body, mentions_json, created_at)
           VALUES ($1, $2, $3, $4, $5, $6, $7)`,
          [msgId, channelId, req.user!.id, parsed.data.replyToId ?? null, bodyText, JSON.stringify(mentions), now]
        );

        for (const attId of attIds) {
          await execute(
            `UPDATE message_attachments SET message_id = $1 WHERE id = $2 AND uploader_id = $3 AND scope_type = 'channel' AND scope_id = $4`,
            [msgId, attId, req.user!.id, channelId]
          );
        }

        await execute(
          `INSERT INTO message_read_states (channel_id, user_id, last_read_message_id, last_read_at)
           VALUES ($1, $2, $3, $4)
           ON CONFLICT(channel_id, user_id) DO UPDATE SET last_read_message_id = EXCLUDED.last_read_message_id, last_read_at = EXCLUDED.last_read_at`,
          [channelId, req.user!.id, msgId, now]
        );
      });

      const row = await queryOne<Record<string, unknown>>(
        `SELECT m.*, u.display_name, u.avatar_url, u.avatar_frame, u.role, u.elo, c.tag as clan_tag
         FROM chat_messages m
         JOIN users u ON u.id = m.user_id
         LEFT JOIN clan_members cm ON cm.user_id = u.id
         LEFT JOIN clans c ON c.id = cm.clan_id
         WHERE m.id = $1`,
        [msgId]
      );

      const [hydrated] = row ? await hydrateChatMessages([row], req.user!.id) : [];
      await publishRealtimeEvent(`channel:${channelId}`, 'chat_message', {
        channelId,
        message: hydrated,
      });

      for (const handle of mentions.slice(0, 5)) {
        const target = await queryOne<{ id: string }>(
          'SELECT id FROM users WHERE LOWER(username) = LOWER($1) OR LOWER(display_name) = LOWER($2) LIMIT 1',
          [handle, handle]
        );
        if (target && target.id !== req.user!.id && !(await isUserBlockedBetween(target.id, req.user!.id))) {
          await emitNotificationToUser({
            userId: target.id,
            title: `${req.user!.displayName} mentioned you in #${String(ch.name)}`,
            body: bodyText.slice(0, 140),
            category: 'chat_mention',
            actionUrl: `#/community/${encodeURIComponent(channelId)}`,
            actorId: req.user!.id,
            actorName: req.user!.displayName,
            actorAvatar: req.user!.avatarUrl,
          });
        }
      }

      res.json({ ok: true, message: hydrated });
    })
  );

  app.patch(
    '/api/chat/messages/:id',
    requireAuth,
    asyncHandler(async (req: AuthenticatedRequest, res) => {
      const schema = z.object({ body: z.string().min(1).max(1500) });
      const parsed = schema.safeParse(req.body);
      if (!parsed.success) return res.status(400).json({ error: 'Invalid message body' });

      const existing = await queryOne<Record<string, unknown>>('SELECT * FROM chat_messages WHERE id = $1', [
        req.params.id,
      ]);
      if (!existing || existing.deleted_at) return res.status(404).json({ error: 'Message not found' });
      if (String(existing.user_id) !== req.user!.id) {
        return res.status(403).json({ error: 'You can only edit your own messages' });
      }

      const now = new Date().toISOString();
      await execute('UPDATE chat_messages SET body = $1, edited_at = $2 WHERE id = $3', [
        parsed.data.body.trim(),
        now,
        req.params.id,
      ]);

      await publishRealtimeEvent(`channel:${String(existing.channel_id)}`, 'chat_message_updated', {
        channelId: String(existing.channel_id),
        messageId: req.params.id,
        body: parsed.data.body.trim(),
        editedAt: now,
      });
      res.json({ ok: true, editedAt: now });
    })
  );

  app.delete(
    '/api/chat/messages/:id',
    requireAuth,
    asyncHandler(async (req: AuthenticatedRequest, res) => {
      const existing = await queryOne<Record<string, unknown>>('SELECT * FROM chat_messages WHERE id = $1', [
        req.params.id,
      ]);
      if (!existing) return res.status(404).json({ error: 'Message not found' });

      const isOwner = String(existing.user_id) === req.user!.id;
      const isMod = hasMinimumRole(req.user!.role, 'Moderator') || userHasPermission(req.user, 'can_moderate');
      if (!isOwner && !isMod) return res.status(403).json({ error: 'Permission denied' });

      const now = new Date().toISOString();
      await execute('UPDATE chat_messages SET deleted_at = $1, deleted_by = $2 WHERE id = $3', [
        now,
        req.user!.id,
        req.params.id,
      ]);
      await execute('DELETE FROM pinned_messages WHERE message_id = $1', [req.params.id]);

      await publishRealtimeEvent(`channel:${String(existing.channel_id)}`, 'chat_message_deleted', {
        channelId: String(existing.channel_id),
        messageId: req.params.id,
      });
      res.json({ ok: true });
    })
  );

  app.post(
    '/api/chat/messages/:id/reactions',
    requireAuth,
    asyncHandler(async (req: AuthenticatedRequest, res) => {
      const schema = z.object({ emoji: z.string().min(1).max(16) });
      const parsed = schema.safeParse(req.body);
      if (!parsed.success) return res.status(400).json({ error: 'Invalid emoji' });

      const msg = await queryOne<{ id: string; channel_id: string; deleted_at: string | null }>(
        'SELECT id, channel_id, deleted_at FROM chat_messages WHERE id = $1',
        [req.params.id]
      );
      if (!msg || msg.deleted_at) return res.status(404).json({ error: 'Message not found' });
      if (!(await canUserAccessScope(req.user!.id, 'channel', msg.channel_id, req.user!.role))) {
        return res.status(403).json({ error: 'Access denied' });
      }

      const exists = await queryOne(
        'SELECT 1 as ok FROM message_reactions WHERE message_id = $1 AND user_id = $2 AND emoji = $3',
        [msg.id, req.user!.id, parsed.data.emoji]
      );
      if (exists) {
        await execute('DELETE FROM message_reactions WHERE message_id = $1 AND user_id = $2 AND emoji = $3', [
          msg.id,
          req.user!.id,
          parsed.data.emoji,
        ]);
      } else {
        await execute(
          'INSERT INTO message_reactions (message_id, user_id, emoji, created_at) VALUES ($1, $2, $3, $4)',
          [msg.id, req.user!.id, parsed.data.emoji, new Date().toISOString()]
        );
      }

      const allReact = await queryAll<{ emoji: string; count: number }>(
        'SELECT emoji, COUNT(*)::int as count FROM message_reactions WHERE message_id = $1 GROUP BY emoji',
        [msg.id]
      );

      await publishRealtimeEvent(`channel:${msg.channel_id}`, 'chat_reaction_updated', {
        channelId: msg.channel_id,
        messageId: msg.id,
        reactions: allReact,
        actorId: req.user!.id,
      });
      res.json({ ok: true, reacted: !exists, reactions: allReact });
    })
  );

  app.post(
    '/api/chat/channels/:id/pins/:messageId',
    requireAuth,
    asyncHandler(async (req: AuthenticatedRequest, res) => {
      const ch = await queryOne<Record<string, unknown>>('SELECT * FROM chat_channels WHERE id = $1', [req.params.id]);
      if (!ch) return res.status(404).json({ error: 'Channel not found' });

      const perms = await evaluateChannelPerms(
        {
          id: String(ch.id),
          category: String(ch.category),
          scope_id: ch.scope_id ? String(ch.scope_id) : null,
          is_private: Number(ch.is_private || 0),
          is_archived: Number(ch.is_archived || 0),
        },
        req.user
      );
      if (!perms.canPin && !perms.canModerate) {
        return res.status(403).json({ error: 'Pinning requires moderator or clan officer permissions' });
      }

      const exists = await queryOne('SELECT 1 as ok FROM pinned_messages WHERE channel_id = $1 AND message_id = $2', [
        req.params.id,
        req.params.messageId,
      ]);
      if (exists) {
        await execute('DELETE FROM pinned_messages WHERE channel_id = $1 AND message_id = $2', [
          req.params.id,
          req.params.messageId,
        ]);
      } else {
        await execute(
          'INSERT INTO pinned_messages (channel_id, message_id, pinned_by, pinned_at) VALUES ($1, $2, $3, $4)',
          [req.params.id, req.params.messageId, req.user!.id, new Date().toISOString()]
        );
      }

      await publishRealtimeEvent(`channel:${req.params.id}`, 'chat_pin_updated', {
        channelId: req.params.id,
        messageId: req.params.messageId,
        pinned: !exists,
      });
      res.json({ ok: true, pinned: !exists });
    })
  );

  app.post(
    '/api/chat/channels/:id/read',
    requireAuth,
    asyncHandler(async (req: AuthenticatedRequest, res) => {
      const latest = await queryOne<{ id: string }>(
        'SELECT id FROM chat_messages WHERE channel_id = $1 ORDER BY created_at DESC LIMIT 1',
        [req.params.id]
      );
      const now = new Date().toISOString();
      await execute(
        `INSERT INTO message_read_states (channel_id, user_id, last_read_message_id, last_read_at)
         VALUES ($1, $2, $3, $4)
         ON CONFLICT(channel_id, user_id) DO UPDATE SET last_read_message_id = EXCLUDED.last_read_message_id, last_read_at = EXCLUDED.last_read_at`,
        [req.params.id, req.user!.id, latest?.id ?? null, now]
      );
      res.json({ ok: true });
    })
  );

  app.post(
    '/api/chat/reports',
    requireAuth,
    asyncHandler(async (req: AuthenticatedRequest, res) => {
      const schema = z.object({
        targetUserId: z.string().max(64).optional(),
        messageId: z.string().max(64).optional(),
        dmId: z.string().max(64).optional(),
        reason: z.string().min(3).max(80),
        details: z.string().max(500).default(''),
      });
      const parsed = schema.safeParse(req.body);
      if (!parsed.success) return res.status(400).json({ error: 'Invalid report payload' });

      const id = `mrep_${crypto.randomUUID().slice(0, 10)}`;
      await execute(
        `INSERT INTO message_reports (id, reporter_id, target_user_id, message_id, dm_id, reason, details, status, created_at)
         VALUES ($1, $2, $3, $4, $5, $6, $7, 'open', $8)`,
        [
          id,
          req.user!.id,
          parsed.data.targetUserId ?? null,
          parsed.data.messageId ?? null,
          parsed.data.dmId ?? null,
          parsed.data.reason,
          parsed.data.details,
          new Date().toISOString(),
        ]
      );
      res.json({ ok: true, id });
    })
  );

  // ---------------- DIRECT MESSAGES & GROUP CHATS ----------------
  app.get(
    '/api/dms/conversations',
    requireAuth,
    asyncHandler(async (req: AuthenticatedRequest, res) => {
      const convRows = await queryAll<Record<string, unknown>>(
        `SELECT c.*, cm.status as member_status, cm.muted, cm.last_read_at
         FROM conversation_members cm
         JOIN conversations c ON c.id = cm.conversation_id
         WHERE cm.user_id = $1
         ORDER BY c.updated_at DESC`,
        [req.user!.id]
      );

      const conversations = await Promise.all(
        convRows.map(async (c) => {
          const convId = String(c.id);
          const membersRaw = await queryAll<Record<string, unknown>>(
            `SELECT u.id as user_id, u.display_name, u.avatar_url, u.avatar_frame, u.elo, cl.tag as clan_tag
             FROM conversation_members m
             JOIN users u ON u.id = m.user_id
             LEFT JOIN clan_members clm ON clm.user_id = u.id
             LEFT JOIN clans cl ON cl.id = clm.clan_id
             WHERE m.conversation_id = $1`,
            [convId]
          );

          const lastMsg = await queryOne<{ body: string; created_at: string; deleted_at: string | null }>(
            'SELECT body, created_at, deleted_at FROM direct_messages WHERE conversation_id = $1 ORDER BY created_at DESC LIMIT 1',
            [convId]
          );

          const lastRead = c.last_read_at ? String(c.last_read_at) : null;
          const unreadRow = lastRead
            ? await queryOne<{ c: number }>(
                'SELECT COUNT(*)::int as c FROM direct_messages WHERE conversation_id = $1 AND deleted_at IS NULL AND created_at > $2 AND sender_id != $3',
                [convId, lastRead, req.user!.id]
              )
            : await queryOne<{ c: number }>(
                'SELECT COUNT(*)::int as c FROM direct_messages WHERE conversation_id = $1 AND deleted_at IS NULL AND sender_id != $2',
                [convId, req.user!.id]
              );

          const members = await Promise.all(
            membersRaw.map(async (m) => {
              const uid = String(m.user_id);
              return {
                userId: uid,
                displayName: String(m.display_name),
                avatarUrl: String(m.avatar_url || ''),
                avatarFrame: String(m.avatar_frame || 'default'),
                elo: Number(m.elo || 1000),
                presenceStatus: (await getEffectiveUserPresence(uid, req.user!.id)).status,
                clanTag: m.clan_tag ? String(m.clan_tag) : null,
              };
            })
          );

          return {
            id: convId,
            type: String(c.type),
            name: c.name ? String(c.name) : null,
            status: String(c.member_status),
            muted: Boolean(c.muted),
            unreadCount: unreadRow?.c ?? 0,
            lastMessageAt: lastMsg?.created_at || String(c.updated_at),
            lastMessagePreview: lastMsg ? (lastMsg.deleted_at ? '[deleted]' : lastMsg.body.slice(0, 80)) : null,
            members,
          };
        })
      );

      res.json({ conversations });
    })
  );

  app.post(
    '/api/dms/conversations',
    requireAuth,
    asyncHandler(async (req: AuthenticatedRequest, res) => {
      const schema = z.object({
        participantIds: z.array(z.string().min(1).max(64)).min(1).max(10),
        name: z.string().max(48).optional(),
      });
      const parsed = schema.safeParse(req.body);
      if (!parsed.success) return res.status(400).json({ error: 'Invalid conversation request' });

      const others = Array.from(new Set(parsed.data.participantIds.filter((id) => id !== req.user!.id)));
      if (others.length === 0) return res.status(400).json({ error: 'Select at least one recipient' });

      for (const pid of others) {
        if (await isUserBlockedBetween(req.user!.id, pid)) {
          return res.status(403).json({ error: 'Cannot start a conversation with a blocked user' });
        }
      }

      if (others.length === 1) {
        const targetId = others[0];
        const existing = await queryOne<{ id: string }>(
          `SELECT c.id FROM conversations c
           JOIN conversation_members m1 ON m1.conversation_id = c.id AND m1.user_id = $1
           JOIN conversation_members m2 ON m2.conversation_id = c.id AND m2.user_id = $2
           WHERE c.type = 'dm' LIMIT 1`,
          [req.user!.id, targetId]
        );
        if (existing) {
          await execute(
            "UPDATE conversation_members SET status = 'accepted' WHERE conversation_id = $1 AND user_id = $2 AND status = 'archived'",
            [existing.id, req.user!.id]
          );
          return res.json({ ok: true, conversationId: existing.id, reused: true });
        }

        const targetRow = await queryOne<{ id: string; dm_privacy: string }>(
          'SELECT id, dm_privacy FROM users WHERE id = $1 AND deleted_at IS NULL',
          [targetId]
        );
        if (!targetRow) return res.status(404).json({ error: 'Recipient not found' });

        const areFriends = Boolean(
          await queryOne("SELECT 1 as ok FROM friends WHERE user_id = $1 AND friend_id = $2 AND status = 'accepted'", [
            targetId,
            req.user!.id,
          ])
        );
        if (targetRow.dm_privacy === 'nobody' && !hasMinimumRole(req.user!.role, 'Moderator')) {
          return res.status(403).json({ error: 'This player only allows system messages (DMs disabled)' });
        }
        const targetStatus = targetRow.dm_privacy === 'friends' && !areFriends ? 'request' : 'accepted';

        const convId = `dm_${crypto.randomUUID().slice(0, 12)}`;
        const now = new Date().toISOString();
        await withTransaction(async () => {
          await execute(
            'INSERT INTO conversations (id, type, name, owner_id, created_at, updated_at) VALUES ($1, $2, $3, $4, $5, $6)',
            [convId, 'dm', null, req.user!.id, now, now]
          );
          await execute(
            'INSERT INTO conversation_members (conversation_id, user_id, status, muted, last_read_at, joined_at) VALUES ($1, $2, $3, 0, $4, $5)',
            [convId, req.user!.id, 'accepted', now, now]
          );
          await execute(
            'INSERT INTO conversation_members (conversation_id, user_id, status, muted, last_read_at, joined_at) VALUES ($1, $2, $3, 0, NULL, $4)',
            [convId, targetId, targetStatus, now]
          );
        });

        await publishRealtimeEvent(`user:${targetId}`, 'dm_conversation_created', {
          conversationId: convId,
          status: targetStatus,
        });
        return res.json({ ok: true, conversationId: convId, status: targetStatus });
      }

      const convId = `grp_${crypto.randomUUID().slice(0, 12)}`;
      const now = new Date().toISOString();
      await withTransaction(async () => {
        await execute(
          'INSERT INTO conversations (id, type, name, owner_id, created_at, updated_at) VALUES ($1, $2, $3, $4, $5, $6)',
          [convId, 'group', parsed.data.name?.trim() || 'CS2 Squad Chat', req.user!.id, now, now]
        );
        await execute(
          'INSERT INTO conversation_members (conversation_id, user_id, status, muted, last_read_at, joined_at) VALUES ($1, $2, $3, 0, $4, $5)',
          [convId, req.user!.id, 'accepted', now, now]
        );
        for (const pid of others) {
          const isFriend = Boolean(
            await queryOne("SELECT 1 as ok FROM friends WHERE user_id = $1 AND friend_id = $2 AND status = 'accepted'", [
              pid,
              req.user!.id,
            ])
          );
          await execute(
            'INSERT INTO conversation_members (conversation_id, user_id, status, muted, last_read_at, joined_at) VALUES ($1, $2, $3, 0, NULL, $4) ON CONFLICT DO NOTHING',
            [convId, pid, isFriend ? 'accepted' : 'request', now]
          );
        }
      });

      for (const pid of others) {
        await publishRealtimeEvent(`user:${pid}`, 'dm_conversation_created', { conversationId: convId });
      }
      res.json({ ok: true, conversationId: convId });
    })
  );

  app.get(
    '/api/dms/conversations/:id/messages',
    requireAuth,
    asyncHandler(async (req: AuthenticatedRequest, res) => {
      const convId = req.params.id;
      const member = await queryOne('SELECT 1 as ok FROM conversation_members WHERE conversation_id = $1 AND user_id = $2', [
        convId,
        req.user!.id,
      ]);
      if (!member) return res.status(403).json({ error: 'Not a conversation member' });

      const now = new Date().toISOString();
      await execute('UPDATE conversation_members SET last_read_at = $1 WHERE conversation_id = $2 AND user_id = $3', [
        now,
        convId,
        req.user!.id,
      ]);

      const rows = await queryAll<Record<string, unknown>>(
        `SELECT dm.*, u.display_name, u.avatar_url, u.avatar_frame
         FROM direct_messages dm
         JOIN users u ON u.id = dm.sender_id
         WHERE dm.conversation_id = $1
         ORDER BY dm.created_at ASC
         LIMIT 120`,
        [convId]
      );

      const attAll = await queryAll<Record<string, unknown>>(
        "SELECT * FROM message_attachments WHERE scope_type = 'dm' AND scope_id = $1",
        [convId]
      );
      const attById = new Map(
        attAll.map((a) => [
          String(a.id),
          {
            id: String(a.id),
            filename: String(a.filename),
            mimeType: String(a.mime_type),
            sizeBytes: Number(a.size_bytes || 0),
            url: String(a.url),
          },
        ])
      );

      res.json({
        messages: rows.map((r) => {
          const ids = JSON.parse(String(r.attachment_ids_json || '[]')) as string[];
          return {
            id: String(r.id),
            conversationId: String(r.conversation_id),
            senderId: String(r.sender_id),
            displayName: String(r.display_name),
            avatarUrl: String(r.avatar_url || ''),
            avatarFrame: String(r.avatar_frame || 'default'),
            body: r.deleted_at ? '' : String(r.body),
            attachments: r.deleted_at ? [] : ids.map((id) => attById.get(id)).filter(Boolean),
            editedAt: r.edited_at ? String(r.edited_at) : null,
            deletedAt: r.deleted_at ? String(r.deleted_at) : null,
            createdAt: String(r.created_at),
          };
        }),
      });
    })
  );

  app.post(
    '/api/dms/conversations/:id/messages',
    requireAuth,
    asyncHandler(async (req: AuthenticatedRequest, res) => {
      const convId = req.params.id;
      const conv = await queryOne<Record<string, unknown>>('SELECT * FROM conversations WHERE id = $1', [convId]);
      if (!conv) return res.status(404).json({ error: 'Conversation not found' });

      const members = await queryAll<{ user_id: string; muted: number; status: string }>(
        'SELECT user_id, muted, status FROM conversation_members WHERE conversation_id = $1',
        [convId]
      );
      const me = members.find((m) => m.user_id === req.user!.id);
      if (!me) return res.status(403).json({ error: 'Not a member of this conversation' });

      if (String(conv.type) === 'dm') {
        const other = members.find((m) => m.user_id !== req.user!.id);
        if (other && (await isUserBlockedBetween(req.user!.id, other.user_id))) {
          return res.status(403).json({ error: 'Messaging blocked between these accounts' });
        }
      }

      const schema = z.object({
        body: z.string().max(1500).default(''),
        attachmentIds: z.array(z.string().max(64)).max(4).optional(),
      });
      const parsed = schema.safeParse(req.body);
      if (!parsed.success) return res.status(400).json({ error: 'Invalid DM payload' });

      const bodyText = parsed.data.body.trim();
      const attIds = parsed.data.attachmentIds || [];
      if (!bodyText && attIds.length === 0) {
        return res.status(400).json({ error: 'Message cannot be empty' });
      }

      const dmId = `dmsg_${crypto.randomUUID().slice(0, 12)}`;
      const now = new Date().toISOString();

      await withTransaction(async () => {
        await execute(
          `INSERT INTO direct_messages (id, conversation_id, sender_id, body, attachment_ids_json, created_at)
           VALUES ($1, $2, $3, $4, $5, $6)`,
          [dmId, convId, req.user!.id, bodyText, JSON.stringify(attIds), now]
        );
        await execute('UPDATE conversations SET updated_at = $1 WHERE id = $2', [now, convId]);
        await execute(
          "UPDATE conversation_members SET last_read_at = $1, status = 'accepted' WHERE conversation_id = $2 AND user_id = $3",
          [now, convId, req.user!.id]
        );
        for (const attId of attIds) {
          await execute(
            `UPDATE message_attachments SET message_id = $1 WHERE id = $2 AND uploader_id = $3 AND scope_type = 'dm' AND scope_id = $4`,
            [dmId, attId, req.user!.id, convId]
          );
        }
      });

      const attRows =
        attIds.length > 0
          ? await queryAll<Record<string, unknown>>(
              'SELECT * FROM message_attachments WHERE id = ANY($1::text[])',
              [attIds]
            )
          : [];

      const attachments = attRows.map((a) => ({
        id: String(a.id),
        filename: String(a.filename),
        mimeType: String(a.mime_type),
        sizeBytes: Number(a.size_bytes || 0),
        url: String(a.url),
      }));

      const messagePayload = {
        id: dmId,
        conversationId: convId,
        senderId: req.user!.id,
        displayName: req.user!.displayName,
        avatarUrl: req.user!.avatarUrl,
        avatarFrame: req.user!.avatarFrame,
        body: bodyText,
        attachments,
        editedAt: null,
        deletedAt: null,
        createdAt: now,
      };

      await publishRealtimeEvent(`dm:${convId}`, 'dm_message', { conversationId: convId, message: messagePayload });
      for (const m of members) {
        if (m.user_id !== req.user!.id) {
          await publishRealtimeEvent(`user:${m.user_id}`, 'dm_message', {
            conversationId: convId,
            message: messagePayload,
          });
          if (!m.muted) {
            await emitNotificationToUser({
              userId: m.user_id,
              title: `DM · ${req.user!.displayName}`,
              body: bodyText ? bodyText.slice(0, 120) : 'Sent an image attachment',
              category: 'direct_message',
              actionUrl: `#/community/dm/${encodeURIComponent(convId)}`,
              actorId: req.user!.id,
              actorName: req.user!.displayName,
              actorAvatar: req.user!.avatarUrl,
            });
          }
        }
      }

      res.json({ ok: true, message: messagePayload });
    })
  );

  app.patch(
    '/api/dms/conversations/:id',
    requireAuth,
    asyncHandler(async (req: AuthenticatedRequest, res) => {
      const schema = z.object({
        status: z.enum(['accepted', 'archived']).optional(),
        muted: z.boolean().optional(),
      });
      const parsed = schema.safeParse(req.body);
      if (!parsed.success) return res.status(400).json({ error: 'Invalid conversation update' });

      const convId = req.params.id;
      const exists = await queryOne('SELECT 1 as ok FROM conversation_members WHERE conversation_id = $1 AND user_id = $2', [
        convId,
        req.user!.id,
      ]);
      if (!exists) return res.status(403).json({ error: 'Not a member' });

      if (parsed.data.status) {
        await execute('UPDATE conversation_members SET status = $1 WHERE conversation_id = $2 AND user_id = $3', [
          parsed.data.status,
          convId,
          req.user!.id,
        ]);
      }
      if (parsed.data.muted !== undefined) {
        await execute('UPDATE conversation_members SET muted = $1 WHERE conversation_id = $2 AND user_id = $3', [
          parsed.data.muted ? 1 : 0,
          convId,
          req.user!.id,
        ]);
      }
      res.json({ ok: true });
    })
  );

  app.delete(
    '/api/dms/messages/:id',
    requireAuth,
    asyncHandler(async (req: AuthenticatedRequest, res) => {
      const msg = await queryOne<Record<string, unknown>>('SELECT * FROM direct_messages WHERE id = $1', [req.params.id]);
      if (!msg) return res.status(404).json({ error: 'Message not found' });
      if (String(msg.sender_id) !== req.user!.id) return res.status(403).json({ error: 'Permission denied' });

      const now = new Date().toISOString();
      await execute('UPDATE direct_messages SET deleted_at = $1 WHERE id = $2', [now, req.params.id]);
      await publishRealtimeEvent(`dm:${String(msg.conversation_id)}`, 'dm_message_deleted', {
        conversationId: String(msg.conversation_id),
        messageId: req.params.id,
      });
      res.json({ ok: true });
    })
  );
}
