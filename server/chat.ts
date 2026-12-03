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
import { db } from './db.ts';
import { getAllRanks, resolveRankForElo } from './elo.ts';
import { emitNotificationToUser, getEffectiveUserPresence, publishRealtimeEvent } from './realtime.ts';
import { resolveUploadPath, saveValidatedUpload } from './uploads.ts';

function isUserBlockedBetween(userA: string, userB: string): boolean {
  const row = db
    .prepare(
      'SELECT 1 FROM user_blocks WHERE (blocker_id = ? AND blocked_id = ?) OR (blocker_id = ? AND blocked_id = ?)'
    )
    .get(userA, userB, userB, userA);
  return Boolean(row);
}

export function canUserAccessScope(
  userId: string | null,
  scopeType: string,
  scopeId: string,
  userRole?: string
): boolean {
  if (scopeType === 'channel') {
    const ch = db
      .prepare('SELECT id, category, scope_id, is_private FROM chat_channels WHERE id = ?')
      .get(scopeId) as { id: string; category: string; scope_id: string | null; is_private: number } | undefined;
    if (!ch) return false;
    if (ch.category === 'community' && ch.is_private === 0) return true;
    if (!userId) return false;
    if (userRole && hasMinimumRole(userRole, 'Moderator')) return true;
    if (ch.category === 'clan' && ch.scope_id) {
      const mem = db
        .prepare('SELECT role FROM clan_members WHERE clan_id = ? AND user_id = ?')
        .get(ch.scope_id, userId) as { role: string } | undefined;
      if (!mem) return false;
      if (ch.id.startsWith('ch_clan_off_') && mem.role === 'Member') return false;
      return true;
    }
    return false;
  }

  if (!userId) return false;

  if (scopeType === 'dm') {
    return Boolean(
      db.prepare('SELECT 1 FROM conversation_members WHERE conversation_id = ? AND user_id = ?').get(scopeId, userId)
    );
  }
  if (scopeType === 'clan') {
    return Boolean(db.prepare('SELECT 1 FROM clan_members WHERE clan_id = ? AND user_id = ?').get(scopeId, userId));
  }
  if (scopeType === 'party') {
    return Boolean(db.prepare('SELECT 1 FROM party_members WHERE party_id = ? AND user_id = ?').get(scopeId, userId));
  }
  return false;
}

function evaluateChannelPerms(
  channel: { id: string; category: string; scope_id: string | null; is_private: number; is_archived: number },
  user: AuthenticatedRequest['user']
) {
  const isMod = Boolean(user && (hasMinimumRole(user.role, 'Moderator') || userHasPermission(user, 'can_moderate')));
  const isAdmin = Boolean(
    user && (hasMinimumRole(user.role, 'Administrator') || userHasPermission(user, 'can_manage_channels'))
  );

  if (channel.category === 'clan' && channel.scope_id) {
    if (!user) return { canRead: false, canWrite: false, canAttach: false, canPin: false, canModerate: false };
    const mem = db
      .prepare('SELECT role FROM clan_members WHERE clan_id = ? AND user_id = ?')
      .get(channel.scope_id, user.id) as { role: string } | undefined;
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

  const permRows = db
    .prepare('SELECT * FROM channel_permissions WHERE channel_id = ?')
    .all(channel.id) as Array<Record<string, unknown>>;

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

function hydrateChatMessages(rows: Array<Record<string, unknown>>, viewerId: string | null) {
  if (rows.length === 0) return [];
  const ranks = getAllRanks();
  const msgIds = rows.map((r) => String(r.id));
  const placeholders = msgIds.map(() => '?').join(',');

  const reactionRows = db
    .prepare(`SELECT message_id, user_id, emoji FROM message_reactions WHERE message_id IN (${placeholders})`)
    .all(...msgIds) as Array<{ message_id: string; user_id: string; emoji: string }>;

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

  const attRows = db
    .prepare(`SELECT * FROM message_attachments WHERE message_id IN (${placeholders})`)
    .all(...msgIds) as Array<Record<string, unknown>>;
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

  const pinSet = new Set(
    (
      db
        .prepare(`SELECT message_id FROM pinned_messages WHERE message_id IN (${placeholders})`)
        .all(...msgIds) as Array<{ message_id: string }>
    ).map((p) => p.message_id)
  );

  const replyIds = Array.from(new Set(rows.map((r) => r.reply_to_id).filter(Boolean).map(String)));
  const replyMap = new Map<string, { displayName: string; body: string }>();
  if (replyIds.length > 0) {
    const rPh = replyIds.map(() => '?').join(',');
    const rRows = db
      .prepare(
        `SELECT m.id, m.body, m.deleted_at, u.display_name
         FROM chat_messages m JOIN users u ON u.id = m.user_id WHERE m.id IN (${rPh})`
      )
      .all(...replyIds) as Array<Record<string, unknown>>;
    for (const r of rRows) {
      replyMap.set(String(r.id), {
        displayName: String(r.display_name),
        body: r.deleted_at ? '[deleted]' : String(r.body).slice(0, 120),
      });
    }
  }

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
      customRoles: getUserCustomRoles(uid).roles,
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
    (req: AuthenticatedRequest, res) => {
      const scopeType = String(req.query.scopeType || 'channel');
      const scopeId = String(req.query.scopeId || '');
      if (!['channel', 'dm', 'clan', 'party'].includes(scopeType) || !scopeId) {
        return res.status(400).json({ error: 'Invalid attachment scope' });
      }
      if (!canUserAccessScope(req.user!.id, scopeType, scopeId, req.user!.role)) {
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
      db.prepare(
        `INSERT INTO message_attachments (id, uploader_id, scope_type, scope_id, message_id, filename, mime_type, size_bytes, url, created_at)
         VALUES (?, ?, ?, ?, NULL, ?, ?, ?, ?, ?)`
      ).run(attId, req.user!.id, scopeType, scopeId, saved.filename, saved.mime, bodyBuf.length, url, now);

      res.json({
        attachment: {
          id: attId,
          filename: saved.filename,
          mimeType: saved.mime,
          sizeBytes: bodyBuf.length,
          url,
        },
      });
    }
  );

  app.get('/api/attachments/:id', (req: AuthenticatedRequest, res) => {
    const att = db
      .prepare('SELECT * FROM message_attachments WHERE id = ?')
      .get(req.params.id) as Record<string, unknown> | undefined;
    if (!att) return res.status(404).json({ error: 'Attachment not found' });

    const scopeType = String(att.scope_type);
    const scopeId = String(att.scope_id);
    if (!canUserAccessScope(req.user?.id ?? null, scopeType, scopeId, req.user?.role)) {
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
  });

  // ---------------- CHANNELS & MESSAGES ----------------
  app.get('/api/chat/channels', (req: AuthenticatedRequest, res) => {
    const allChannels = db
      .prepare('SELECT * FROM chat_channels WHERE is_archived = 0 ORDER BY category ASC, sort_order ASC, name ASC')
      .all() as Array<Record<string, unknown>>;

    const readMap = new Map<string, string>();
    if (req.user) {
      const reads = db
        .prepare('SELECT channel_id, last_read_at FROM message_read_states WHERE user_id = ?')
        .all(req.user.id) as Array<{ channel_id: string; last_read_at: string }>;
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
      const perms = evaluateChannelPerms(ch, req.user);
      if (!perms.canRead) continue;

      let unreadCount = 0;
      if (req.user) {
        const lastRead = readMap.get(ch.id);
        unreadCount = lastRead
          ? (
              db
                .prepare(
                  'SELECT COUNT(*) as c FROM chat_messages WHERE channel_id = ? AND deleted_at IS NULL AND created_at > ? AND user_id != ?'
                )
                .get(ch.id, lastRead, req.user.id) as { c: number }
            ).c
          : (
              db
                .prepare(
                  'SELECT COUNT(*) as c FROM chat_messages WHERE channel_id = ? AND deleted_at IS NULL AND user_id != ?'
                )
                .get(ch.id, req.user.id) as { c: number }
            ).c;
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
  });

  app.get('/api/chat/channels/:id/messages', (req: AuthenticatedRequest, res) => {
    const channelId = req.params.id;
    const ch = db.prepare('SELECT * FROM chat_channels WHERE id = ?').get(channelId) as
      | Record<string, unknown>
      | undefined;
    if (!ch) return res.status(404).json({ error: 'Channel not found' });

    const perms = evaluateChannelPerms(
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
      whereExtra += ' AND m.created_at < ?';
      params.push(before);
    }
    if (q) {
      whereExtra += ' AND m.body LIKE ?';
      params.push(`%${q}%`);
    }
    if (req.user) {
      whereExtra += ' AND m.user_id NOT IN (SELECT blocked_id FROM user_blocks WHERE blocker_id = ?)';
      params.push(req.user.id);
    }

    params.push(limit);
    const rawRows = db
      .prepare(
        `SELECT m.*, u.display_name, u.avatar_url, u.avatar_frame, u.role, u.elo, c.tag as clan_tag
         FROM chat_messages m
         JOIN users u ON u.id = m.user_id
         LEFT JOIN clan_members cm ON cm.user_id = u.id
         LEFT JOIN clans c ON c.id = cm.clan_id
         WHERE m.channel_id = ? ${whereExtra}
         ORDER BY m.created_at DESC
         LIMIT ?`
      )
      .all(...params) as Array<Record<string, unknown>>;

    const messages = hydrateChatMessages(rawRows.reverse(), req.user?.id ?? null);

    // Also fetch pinned messages for this channel
    const pinnedRows = db
      .prepare(
        `SELECT m.*, u.display_name, u.avatar_url, u.avatar_frame, u.role, u.elo, c.tag as clan_tag
         FROM pinned_messages pm
         JOIN chat_messages m ON m.id = pm.message_id
         JOIN users u ON u.id = m.user_id
         LEFT JOIN clan_members cm ON cm.user_id = u.id
         LEFT JOIN clans c ON c.id = cm.clan_id
         WHERE pm.channel_id = ? AND m.deleted_at IS NULL
         ORDER BY pm.pinned_at DESC LIMIT 10`
      )
      .all(channelId) as Array<Record<string, unknown>>;

    res.json({
      messages,
      pinnedMessages: hydrateChatMessages(pinnedRows, req.user?.id ?? null),
      permissions: perms,
    });
  });

  app.post('/api/chat/channels/:id/messages', requireAuth, (req: AuthenticatedRequest, res) => {
    const channelId = req.params.id;
    const ch = db.prepare('SELECT * FROM chat_channels WHERE id = ?').get(channelId) as
      | Record<string, unknown>
      | undefined;
    if (!ch) return res.status(404).json({ error: 'Channel not found' });

    const perms = evaluateChannelPerms(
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

    // Check active mute
    const mute = db
      .prepare("SELECT reason, expires_at FROM chat_mutes WHERE user_id = ? AND (expires_at IS NULL OR expires_at > ?)")
      .get(req.user!.id, new Date().toISOString()) as { reason: string; expires_at: string | null } | undefined;
    if (mute) {
      return res.status(403).json({ error: `Chat muted: ${mute.reason}` });
    }

    // Enforce channel slow mode for non-moderators
    const slowSec = Number(ch.slow_mode_sec || 0);
    if (slowSec > 0 && !perms.canModerate) {
      const last = db
        .prepare('SELECT created_at FROM chat_messages WHERE channel_id = ? AND user_id = ? ORDER BY created_at DESC LIMIT 1')
        .get(channelId, req.user!.id) as { created_at: string } | undefined;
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

    db.transaction(() => {
      db.prepare(
        `INSERT INTO chat_messages (id, channel_id, user_id, reply_to_id, body, mentions_json, created_at)
         VALUES (?, ?, ?, ?, ?, ?, ?)`
      ).run(msgId, channelId, req.user!.id, parsed.data.replyToId ?? null, bodyText, JSON.stringify(mentions), now);

      for (const attId of attIds) {
        db.prepare(
          `UPDATE message_attachments SET message_id = ? WHERE id = ? AND uploader_id = ? AND scope_type = 'channel' AND scope_id = ?`
        ).run(msgId, attId, req.user!.id, channelId);
      }

      db.prepare(
        `INSERT INTO message_read_states (channel_id, user_id, last_read_message_id, last_read_at)
         VALUES (?, ?, ?, ?)
         ON CONFLICT(channel_id, user_id) DO UPDATE SET last_read_message_id = excluded.last_read_message_id, last_read_at = excluded.last_read_at`
      ).run(channelId, req.user!.id, msgId, now);
    })();

    const row = db
      .prepare(
        `SELECT m.*, u.display_name, u.avatar_url, u.avatar_frame, u.role, u.elo, c.tag as clan_tag
         FROM chat_messages m
         JOIN users u ON u.id = m.user_id
         LEFT JOIN clan_members cm ON cm.user_id = u.id
         LEFT JOIN clans c ON c.id = cm.clan_id
         WHERE m.id = ?`
      )
      .get(msgId) as Record<string, unknown>;

    const [hydrated] = hydrateChatMessages([row], req.user!.id);
    publishRealtimeEvent(`channel:${channelId}`, 'chat_message', {
      channelId,
      message: hydrated,
    });

    // Notify mentioned users
    for (const handle of mentions.slice(0, 5)) {
      const target = db
        .prepare('SELECT id FROM users WHERE LOWER(username) = LOWER(?) OR LOWER(display_name) = LOWER(?) LIMIT 1')
        .get(handle, handle) as { id: string } | undefined;
      if (target && target.id !== req.user!.id && !isUserBlockedBetween(target.id, req.user!.id)) {
        emitNotificationToUser({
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
  });

  app.patch('/api/chat/messages/:id', requireAuth, (req: AuthenticatedRequest, res) => {
    const schema = z.object({ body: z.string().min(1).max(1500) });
    const parsed = schema.safeParse(req.body);
    if (!parsed.success) return res.status(400).json({ error: 'Invalid message body' });

    const existing = db.prepare('SELECT * FROM chat_messages WHERE id = ?').get(req.params.id) as
      | Record<string, unknown>
      | undefined;
    if (!existing || existing.deleted_at) return res.status(404).json({ error: 'Message not found' });
    if (String(existing.user_id) !== req.user!.id) {
      return res.status(403).json({ error: 'You can only edit your own messages' });
    }

    const now = new Date().toISOString();
    db.prepare('UPDATE chat_messages SET body = ?, edited_at = ? WHERE id = ?').run(
      parsed.data.body.trim(),
      now,
      req.params.id
    );

    publishRealtimeEvent(`channel:${String(existing.channel_id)}`, 'chat_message_updated', {
      channelId: String(existing.channel_id),
      messageId: req.params.id,
      body: parsed.data.body.trim(),
      editedAt: now,
    });
    res.json({ ok: true, editedAt: now });
  });

  app.delete('/api/chat/messages/:id', requireAuth, (req: AuthenticatedRequest, res) => {
    const existing = db.prepare('SELECT * FROM chat_messages WHERE id = ?').get(req.params.id) as
      | Record<string, unknown>
      | undefined;
    if (!existing) return res.status(404).json({ error: 'Message not found' });

    const isOwner = String(existing.user_id) === req.user!.id;
    const isMod = hasMinimumRole(req.user!.role, 'Moderator') || userHasPermission(req.user, 'can_moderate');
    if (!isOwner && !isMod) return res.status(403).json({ error: 'Permission denied' });

    const now = new Date().toISOString();
    db.prepare('UPDATE chat_messages SET deleted_at = ?, deleted_by = ? WHERE id = ?').run(
      now,
      req.user!.id,
      req.params.id
    );
    db.prepare('DELETE FROM pinned_messages WHERE message_id = ?').run(req.params.id);

    publishRealtimeEvent(`channel:${String(existing.channel_id)}`, 'chat_message_deleted', {
      channelId: String(existing.channel_id),
      messageId: req.params.id,
    });
    res.json({ ok: true });
  });

  app.post('/api/chat/messages/:id/reactions', requireAuth, (req: AuthenticatedRequest, res) => {
    const schema = z.object({ emoji: z.string().min(1).max(16) });
    const parsed = schema.safeParse(req.body);
    if (!parsed.success) return res.status(400).json({ error: 'Invalid emoji' });

    const msg = db.prepare('SELECT id, channel_id, deleted_at FROM chat_messages WHERE id = ?').get(req.params.id) as
      | { id: string; channel_id: string; deleted_at: string | null }
      | undefined;
    if (!msg || msg.deleted_at) return res.status(404).json({ error: 'Message not found' });
    if (!canUserAccessScope(req.user!.id, 'channel', msg.channel_id, req.user!.role)) {
      return res.status(403).json({ error: 'Access denied' });
    }

    const exists = db
      .prepare('SELECT 1 FROM message_reactions WHERE message_id = ? AND user_id = ? AND emoji = ?')
      .get(msg.id, req.user!.id, parsed.data.emoji);
    if (exists) {
      db.prepare('DELETE FROM message_reactions WHERE message_id = ? AND user_id = ? AND emoji = ?').run(
        msg.id,
        req.user!.id,
        parsed.data.emoji
      );
    } else {
      db.prepare('INSERT INTO message_reactions (message_id, user_id, emoji, created_at) VALUES (?, ?, ?, ?)').run(
        msg.id,
        req.user!.id,
        parsed.data.emoji,
        new Date().toISOString()
      );
    }

    const allReact = db
      .prepare('SELECT emoji, COUNT(*) as count FROM message_reactions WHERE message_id = ? GROUP BY emoji')
      .all(msg.id) as Array<{ emoji: string; count: number }>;

    publishRealtimeEvent(`channel:${msg.channel_id}`, 'chat_reaction_updated', {
      channelId: msg.channel_id,
      messageId: msg.id,
      reactions: allReact,
      actorId: req.user!.id,
    });
    res.json({ ok: true, reacted: !exists, reactions: allReact });
  });

  app.post('/api/chat/channels/:id/pins/:messageId', requireAuth, (req: AuthenticatedRequest, res) => {
    const ch = db.prepare('SELECT * FROM chat_channels WHERE id = ?').get(req.params.id) as
      | Record<string, unknown>
      | undefined;
    if (!ch) return res.status(404).json({ error: 'Channel not found' });

    const perms = evaluateChannelPerms(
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

    const exists = db
      .prepare('SELECT 1 FROM pinned_messages WHERE channel_id = ? AND message_id = ?')
      .get(req.params.id, req.params.messageId);
    if (exists) {
      db.prepare('DELETE FROM pinned_messages WHERE channel_id = ? AND message_id = ?').run(
        req.params.id,
        req.params.messageId
      );
    } else {
      db.prepare('INSERT INTO pinned_messages (channel_id, message_id, pinned_by, pinned_at) VALUES (?, ?, ?, ?)').run(
        req.params.id,
        req.params.messageId,
        req.user!.id,
        new Date().toISOString()
      );
    }

    publishRealtimeEvent(`channel:${req.params.id}`, 'chat_pin_updated', {
      channelId: req.params.id,
      messageId: req.params.messageId,
      pinned: !exists,
    });
    res.json({ ok: true, pinned: !exists });
  });

  app.post('/api/chat/channels/:id/read', requireAuth, (req: AuthenticatedRequest, res) => {
    const latest = db
      .prepare('SELECT id FROM chat_messages WHERE channel_id = ? ORDER BY created_at DESC LIMIT 1')
      .get(req.params.id) as { id: string } | undefined;
    const now = new Date().toISOString();
    db.prepare(
      `INSERT INTO message_read_states (channel_id, user_id, last_read_message_id, last_read_at)
       VALUES (?, ?, ?, ?)
       ON CONFLICT(channel_id, user_id) DO UPDATE SET last_read_message_id = excluded.last_read_message_id, last_read_at = excluded.last_read_at`
    ).run(req.params.id, req.user!.id, latest?.id ?? null, now);
    res.json({ ok: true });
  });

  app.post('/api/chat/reports', requireAuth, (req: AuthenticatedRequest, res) => {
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
    db.prepare(
      `INSERT INTO message_reports (id, reporter_id, target_user_id, message_id, dm_id, reason, details, status, created_at)
       VALUES (?, ?, ?, ?, ?, ?, ?, 'open', ?)`
    ).run(
      id,
      req.user!.id,
      parsed.data.targetUserId ?? null,
      parsed.data.messageId ?? null,
      parsed.data.dmId ?? null,
      parsed.data.reason,
      parsed.data.details,
      new Date().toISOString()
    );
    res.json({ ok: true, id });
  });

  // ---------------- DIRECT MESSAGES & GROUP CHATS ----------------
  app.get('/api/dms/conversations', requireAuth, (req: AuthenticatedRequest, res) => {
    const convRows = db
      .prepare(
        `SELECT c.*, cm.status as member_status, cm.muted, cm.last_read_at
         FROM conversation_members cm
         JOIN conversations c ON c.id = cm.conversation_id
         WHERE cm.user_id = ?
         ORDER BY c.updated_at DESC`
      )
      .all(req.user!.id) as Array<Record<string, unknown>>;

    const conversations = convRows.map((c) => {
      const convId = String(c.id);
      const members = db
        .prepare(
          `SELECT u.id as user_id, u.display_name, u.avatar_url, u.avatar_frame, u.elo, cl.tag as clan_tag
           FROM conversation_members m
           JOIN users u ON u.id = m.user_id
           LEFT JOIN clan_members clm ON clm.user_id = u.id
           LEFT JOIN clans cl ON cl.id = clm.clan_id
           WHERE m.conversation_id = ?`
        )
        .all(convId) as Array<Record<string, unknown>>;

      const lastMsg = db
        .prepare(
          'SELECT body, created_at, deleted_at FROM direct_messages WHERE conversation_id = ? ORDER BY created_at DESC LIMIT 1'
        )
        .get(convId) as { body: string; created_at: string; deleted_at: string | null } | undefined;

      const lastRead = c.last_read_at ? String(c.last_read_at) : null;
      const unreadCount = lastRead
        ? (
            db
              .prepare(
                'SELECT COUNT(*) as c FROM direct_messages WHERE conversation_id = ? AND deleted_at IS NULL AND created_at > ? AND sender_id != ?'
              )
              .get(convId, lastRead, req.user!.id) as { c: number }
          ).c
        : (
            db
              .prepare(
                'SELECT COUNT(*) as c FROM direct_messages WHERE conversation_id = ? AND deleted_at IS NULL AND sender_id != ?'
              )
              .get(convId, req.user!.id) as { c: number }
          ).c;

      return {
        id: convId,
        type: String(c.type),
        name: c.name ? String(c.name) : null,
        status: String(c.member_status),
        muted: Boolean(c.muted),
        unreadCount,
        lastMessageAt: lastMsg?.created_at || String(c.updated_at),
        lastMessagePreview: lastMsg ? (lastMsg.deleted_at ? '[deleted]' : lastMsg.body.slice(0, 80)) : null,
        members: members.map((m) => {
          const uid = String(m.user_id);
          return {
            userId: uid,
            displayName: String(m.display_name),
            avatarUrl: String(m.avatar_url || ''),
            avatarFrame: String(m.avatar_frame || 'default'),
            elo: Number(m.elo || 1000),
            presenceStatus: getEffectiveUserPresence(uid, req.user!.id).status,
            clanTag: m.clan_tag ? String(m.clan_tag) : null,
          };
        }),
      };
    });

    res.json({ conversations });
  });

  app.post('/api/dms/conversations', requireAuth, (req: AuthenticatedRequest, res) => {
    const schema = z.object({
      participantIds: z.array(z.string().min(1).max(64)).min(1).max(10),
      name: z.string().max(48).optional(),
    });
    const parsed = schema.safeParse(req.body);
    if (!parsed.success) return res.status(400).json({ error: 'Invalid conversation request' });

    const others = Array.from(new Set(parsed.data.participantIds.filter((id) => id !== req.user!.id)));
    if (others.length === 0) return res.status(400).json({ error: 'Select at least one recipient' });

    for (const pid of others) {
      if (isUserBlockedBetween(req.user!.id, pid)) {
        return res.status(403).json({ error: 'Cannot start a conversation with a blocked user' });
      }
    }

    // Reuse existing 1:1 DM if already present
    if (others.length === 1) {
      const targetId = others[0];
      const existing = db
        .prepare(
          `SELECT c.id FROM conversations c
           JOIN conversation_members m1 ON m1.conversation_id = c.id AND m1.user_id = ?
           JOIN conversation_members m2 ON m2.conversation_id = c.id AND m2.user_id = ?
           WHERE c.type = 'dm' LIMIT 1`
        )
        .get(req.user!.id, targetId) as { id: string } | undefined;
      if (existing) {
        db.prepare(
          "UPDATE conversation_members SET status = 'accepted' WHERE conversation_id = ? AND user_id = ? AND status = 'archived'"
        ).run(existing.id, req.user!.id);
        return res.json({ ok: true, conversationId: existing.id, reused: true });
      }

      const targetRow = db.prepare('SELECT id, dm_privacy FROM users WHERE id = ? AND deleted_at IS NULL').get(targetId) as
        | { id: string; dm_privacy: string }
        | undefined;
      if (!targetRow) return res.status(404).json({ error: 'Recipient not found' });

      const areFriends = Boolean(
        db
          .prepare("SELECT 1 FROM friends WHERE user_id = ? AND friend_id = ? AND status = 'accepted'")
          .get(targetId, req.user!.id)
      );
      if (targetRow.dm_privacy === 'nobody' && !hasMinimumRole(req.user!.role, 'Moderator')) {
        return res.status(403).json({ error: 'This player only allows system messages (DMs disabled)' });
      }
      const targetStatus = targetRow.dm_privacy === 'friends' && !areFriends ? 'request' : 'accepted';

      const convId = `dm_${crypto.randomUUID().slice(0, 12)}`;
      const now = new Date().toISOString();
      db.transaction(() => {
        db.prepare('INSERT INTO conversations (id, type, name, owner_id, created_at, updated_at) VALUES (?, ?, ?, ?, ?, ?)').run(
          convId,
          'dm',
          null,
          req.user!.id,
          now,
          now
        );
        db.prepare(
          'INSERT INTO conversation_members (conversation_id, user_id, status, muted, last_read_at, joined_at) VALUES (?, ?, ?, 0, ?, ?)'
        ).run(convId, req.user!.id, 'accepted', now, now);
        db.prepare(
          'INSERT INTO conversation_members (conversation_id, user_id, status, muted, last_read_at, joined_at) VALUES (?, ?, ?, 0, NULL, ?)'
        ).run(convId, targetId, targetStatus, now);
      })();

      publishRealtimeEvent(`user:${targetId}`, 'dm_conversation_created', { conversationId: convId, status: targetStatus });
      return res.json({ ok: true, conversationId: convId, status: targetStatus });
    }

    // Group DM creation
    const convId = `grp_${crypto.randomUUID().slice(0, 12)}`;
    const now = new Date().toISOString();
    db.transaction(() => {
      db.prepare('INSERT INTO conversations (id, type, name, owner_id, created_at, updated_at) VALUES (?, ?, ?, ?, ?, ?)').run(
        convId,
        'group',
        parsed.data.name?.trim() || 'CS2 Squad Chat',
        req.user!.id,
        now,
        now
      );
      db.prepare(
        'INSERT INTO conversation_members (conversation_id, user_id, status, muted, last_read_at, joined_at) VALUES (?, ?, ?, 0, ?, ?)'
      ).run(convId, req.user!.id, 'accepted', now, now);
      for (const pid of others) {
        const isFriend = Boolean(
          db.prepare("SELECT 1 FROM friends WHERE user_id = ? AND friend_id = ? AND status = 'accepted'").get(pid, req.user!.id)
        );
        db.prepare(
          'INSERT OR IGNORE INTO conversation_members (conversation_id, user_id, status, muted, last_read_at, joined_at) VALUES (?, ?, ?, 0, NULL, ?)'
        ).run(convId, pid, isFriend ? 'accepted' : 'request', now);
      }
    })();

    for (const pid of others) {
      publishRealtimeEvent(`user:${pid}`, 'dm_conversation_created', { conversationId: convId });
    }
    res.json({ ok: true, conversationId: convId });
  });

  app.get('/api/dms/conversations/:id/messages', requireAuth, (req: AuthenticatedRequest, res) => {
    const convId = req.params.id;
    const member = db
      .prepare('SELECT 1 FROM conversation_members WHERE conversation_id = ? AND user_id = ?')
      .get(convId, req.user!.id);
    if (!member) return res.status(403).json({ error: 'Not a conversation member' });

    const now = new Date().toISOString();
    db.prepare('UPDATE conversation_members SET last_read_at = ? WHERE conversation_id = ? AND user_id = ?').run(
      now,
      convId,
      req.user!.id
    );

    const rows = db
      .prepare(
        `SELECT dm.*, u.display_name, u.avatar_url, u.avatar_frame
         FROM direct_messages dm
         JOIN users u ON u.id = dm.sender_id
         WHERE dm.conversation_id = ?
         ORDER BY dm.created_at ASC
         LIMIT 120`
      )
      .all(convId) as Array<Record<string, unknown>>;

    const attAll = db
      .prepare("SELECT * FROM message_attachments WHERE scope_type = 'dm' AND scope_id = ?")
      .all(convId) as Array<Record<string, unknown>>;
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
  });

  app.post('/api/dms/conversations/:id/messages', requireAuth, (req: AuthenticatedRequest, res) => {
    const convId = req.params.id;
    const conv = db.prepare('SELECT * FROM conversations WHERE id = ?').get(convId) as Record<string, unknown> | undefined;
    if (!conv) return res.status(404).json({ error: 'Conversation not found' });

    const members = db
      .prepare('SELECT user_id, muted, status FROM conversation_members WHERE conversation_id = ?')
      .all(convId) as Array<{ user_id: string; muted: number; status: string }>;
    const me = members.find((m) => m.user_id === req.user!.id);
    if (!me) return res.status(403).json({ error: 'Not a member of this conversation' });

    if (String(conv.type) === 'dm') {
      const other = members.find((m) => m.user_id !== req.user!.id);
      if (other && isUserBlockedBetween(req.user!.id, other.user_id)) {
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

    db.transaction(() => {
      db.prepare(
        `INSERT INTO direct_messages (id, conversation_id, sender_id, body, attachment_ids_json, created_at)
         VALUES (?, ?, ?, ?, ?, ?)`
      ).run(dmId, convId, req.user!.id, bodyText, JSON.stringify(attIds), now);
      db.prepare('UPDATE conversations SET updated_at = ? WHERE id = ?').run(now, convId);
      db.prepare("UPDATE conversation_members SET last_read_at = ?, status = 'accepted' WHERE conversation_id = ? AND user_id = ?").run(
        now,
        convId,
        req.user!.id
      );
      for (const attId of attIds) {
        db.prepare(
          `UPDATE message_attachments SET message_id = ? WHERE id = ? AND uploader_id = ? AND scope_type = 'dm' AND scope_id = ?`
        ).run(dmId, attId, req.user!.id, convId);
      }
    })();

    const attachments = attIds
      .map((aid) => db.prepare('SELECT * FROM message_attachments WHERE id = ?').get(aid) as Record<string, unknown> | undefined)
      .filter(Boolean)
      .map((a) => ({
        id: String(a!.id),
        filename: String(a!.filename),
        mimeType: String(a!.mime_type),
        sizeBytes: Number(a!.size_bytes || 0),
        url: String(a!.url),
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

    publishRealtimeEvent(`dm:${convId}`, 'dm_message', { conversationId: convId, message: messagePayload });
    for (const m of members) {
      if (m.user_id !== req.user!.id) {
        publishRealtimeEvent(`user:${m.user_id}`, 'dm_message', { conversationId: convId, message: messagePayload });
        if (!m.muted) {
          emitNotificationToUser({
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
  });

  app.patch('/api/dms/conversations/:id', requireAuth, (req: AuthenticatedRequest, res) => {
    const schema = z.object({
      status: z.enum(['accepted', 'archived']).optional(),
      muted: z.boolean().optional(),
    });
    const parsed = schema.safeParse(req.body);
    if (!parsed.success) return res.status(400).json({ error: 'Invalid conversation update' });

    const convId = req.params.id;
    const exists = db
      .prepare('SELECT 1 FROM conversation_members WHERE conversation_id = ? AND user_id = ?')
      .get(convId, req.user!.id);
    if (!exists) return res.status(403).json({ error: 'Not a member' });

    if (parsed.data.status) {
      db.prepare('UPDATE conversation_members SET status = ? WHERE conversation_id = ? AND user_id = ?').run(
        parsed.data.status,
        convId,
        req.user!.id
      );
    }
    if (parsed.data.muted !== undefined) {
      db.prepare('UPDATE conversation_members SET muted = ? WHERE conversation_id = ? AND user_id = ?').run(
        parsed.data.muted ? 1 : 0,
        convId,
        req.user!.id
      );
    }
    res.json({ ok: true });
  });

  app.delete('/api/dms/messages/:id', requireAuth, (req: AuthenticatedRequest, res) => {
    const msg = db.prepare('SELECT * FROM direct_messages WHERE id = ?').get(req.params.id) as
      | Record<string, unknown>
      | undefined;
    if (!msg) return res.status(404).json({ error: 'Message not found' });
    if (String(msg.sender_id) !== req.user!.id) return res.status(403).json({ error: 'Permission denied' });

    const now = new Date().toISOString();
    db.prepare('UPDATE direct_messages SET deleted_at = ? WHERE id = ?').run(now, req.params.id);
    publishRealtimeEvent(`dm:${String(msg.conversation_id)}`, 'dm_message_deleted', {
      conversationId: String(msg.conversation_id),
      messageId: req.params.id,
    });
    res.json({ ok: true });
  });
}
