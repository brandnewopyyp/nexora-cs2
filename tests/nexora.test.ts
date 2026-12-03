import crypto from 'node:crypto';
import fs from 'node:fs';
import path from 'node:path';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { getEffectivePermissions, getUserCustomRoles, hasMinimumRole, hashPassword, mapUserRow, verifyPassword } from '../server/auth';
import {
  applyAtomicPointsTransaction,
  db,
  initDatabase,
  migrateLegacyFictionalCosmetics,
  UPLOADS_DIR,
} from '../server/db';
import {
  inspectImageBuffer,
  isAllowedCosmeticAssetUrl,
  mapCosmeticRow,
  normalizeByMykelItem,
  parseByMykelAllJson,
} from '../server/cosmeticSync';
import { adjustUserEloAudited, applyMatchResultElo, getAllRanks, performSeasonalReset, resolveRankForElo } from '../server/elo';
import { verifyGameServerSignature } from '../server/gameserverIntegration';
import { isAllowedServerIp, querySourceA2SInfo } from '../server/sourceQuery';
import { canUserAccessScope } from '../server/chat';
import { getHydratedMatchLobby, COMPETITIVE_MAP_POOL } from '../server/matchmaking';
import { getEffectiveUserPresence, getRealtimeHealthStats, publishRealtimeEvent, setUserPresence } from '../server/realtime';
import { resolveUploadPath, saveValidatedUpload } from '../server/uploads';
import { NEXORA_THEMES, getThemeById } from '../src/engine/themes';
import {
  DEFAULT_LIQUID_GLASS_SETTINGS,
  LIQUID_GLASS_PRESETS,
  clampLiquidGlassSettings,
  getLiquidGlassPresetById,
} from '../src/engine/liquidGlass';
import { TRANSLATIONS, formatUlaanbaatarDate } from '../src/i18n/translations';
import {
  CS2_MAP_REGISTRY,
  FALLBACK_MAP_IMAGE,
  normalizeMapKey,
  resolveDirectMapImage,
  resolveMapImage,
} from '../src/utils/cs2Maps';

describe('NEXORA CS2 Core Security, Economy, Telemetry & UI Systems', () => {
  const testUserId = `usr_test_${crypto.randomUUID().slice(0, 8)}`;
  const testOppId = `usr_opp_${crypto.randomUUID().slice(0, 8)}`;
  const testMatchId = `m_test_${crypto.randomUUID().slice(0, 8)}`;
  const testRoleId = `role_test_${crypto.randomUUID().slice(0, 8)}`;
  const createdUploadFiles: string[] = [];

  beforeAll(() => {
    initDatabase();
    const now = new Date().toISOString();
    db.prepare(
      `INSERT INTO users (id, username, display_name, role, elo, seasonal_elo, peak_elo, nex_points, privacy_profile_public, last_seen_at, created_at)
       VALUES (?, ?, ?, 'Player', 990, 990, 990, 500, 0, ?, ?)`
    ).run(testUserId, testUserId, 'VitestPlayer', now, now);
    db.prepare(
      `INSERT INTO player_statistics (user_id, wins, losses, kills, deaths, headshots, damage_dealt, rounds_played, playtime_hours, weekly_elo_delta, monthly_elo_delta)
       VALUES (?, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0)`
    ).run(testUserId);

    db.prepare(
      `INSERT INTO users (id, username, display_name, role, elo, seasonal_elo, peak_elo, nex_points, last_seen_at, created_at)
       VALUES (?, ?, ?, 'Player', 1400, 1400, 1400, 100, ?, ?)`
    ).run(testOppId, testOppId, 'VitestOpponent', now, now);
    db.prepare(
      `INSERT INTO player_statistics (user_id, wins, losses, kills, deaths, headshots, damage_dealt, rounds_played, playtime_hours, weekly_elo_delta, monthly_elo_delta)
       VALUES (?, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0)`
    ).run(testOppId);
  });

  afterAll(() => {
    db.prepare('DELETE FROM user_roles WHERE user_id IN (?, ?) OR role_id = ?').run(testUserId, testOppId, testRoleId);
    db.prepare('DELETE FROM custom_roles WHERE id = ?').run(testRoleId);
    db.prepare('DELETE FROM elo_history WHERE user_id IN (?, ?) OR actor_id = ?').run(testUserId, testOppId, testUserId);
    db.prepare('DELETE FROM match_players WHERE match_id = ? OR user_id IN (?, ?)').run(testMatchId, testUserId, testOppId);
    db.prepare('DELETE FROM matches WHERE id = ?').run(testMatchId);
    db.prepare('DELETE FROM audit_logs WHERE actor_id = ?').run(testUserId);
    db.prepare('DELETE FROM reward_transactions WHERE user_id IN (?, ?)').run(testUserId, testOppId);
    db.prepare('DELETE FROM player_statistics WHERE user_id IN (?, ?)').run(testUserId, testOppId);
    db.prepare('DELETE FROM users WHERE id IN (?, ?)').run(testUserId, testOppId);
    for (const f of createdUploadFiles) {
      const target = path.join(UPLOADS_DIR, f);
      if (fs.existsSync(target)) fs.unlinkSync(target);
    }
  });

  it('prevents negative NEX Points balance and rejects duplicate referenceId transactions', () => {
    const overdraw = applyAtomicPointsTransaction({
      userId: testUserId,
      amount: -9999,
      type: 'test_overdraw',
      description: 'Should fail safely',
    });
    expect(overdraw.ok).toBe(false);
    expect(overdraw.newBalance).toBe(500);

    const ref = `ref_${crypto.randomUUID()}`;
    const first = applyAtomicPointsTransaction({
      userId: testUserId,
      amount: 100,
      type: 'test_credit',
      description: 'First credit',
      referenceId: ref,
    });
    expect(first.ok).toBe(true);
    expect(first.newBalance).toBe(600);

    const duplicate = applyAtomicPointsTransaction({
      userId: testUserId,
      amount: 100,
      type: 'test_credit',
      description: 'Duplicate credit',
      referenceId: ref,
    });
    expect(duplicate.ok).toBe(false);
    expect(duplicate.newBalance).toBe(600);
  });

  it('hashes and verifies scrypt passwords with constant-time comparison', () => {
    const hash = hashPassword('SteppeVanguard2026!');
    expect(hash.includes(':')).toBe(true);
    expect(verifyPassword('SteppeVanguard2026!', hash)).toBe(true);
    expect(verifyPassword('WrongPassword', hash)).toBe(false);
  });

  it('enforces the RBAC role hierarchy from Player up to Owner', () => {
    expect(hasMinimumRole('Player', 'Helper')).toBe(false);
    expect(hasMinimumRole('Helper', 'Helper')).toBe(true);
    expect(hasMinimumRole('Moderator', 'Helper')).toBe(true);
    expect(hasMinimumRole('Moderator', 'Administrator')).toBe(false);
    expect(hasMinimumRole('Owner', 'Administrator')).toBe(true);
  });

  it('resolves all 20 competitive rank tiers accurately across ELO boundaries', () => {
    const ranks = getAllRanks();
    expect(ranks.length).toBeGreaterThanOrEqual(20);
    expect(resolveRankForElo(0, ranks).currentRank.id).toBe('rank_bronze_1');
    expect(resolveRankForElo(1000, ranks).currentRank.id).toBe('rank_silver_3');
    expect(resolveRankForElo(2480, ranks).currentRank.id).toBe('rank_diamond_1');
    const legend = resolveRankForElo(5200, ranks);
    expect(legend.currentRank.id).toBe('rank_nexora_legend');
    expect(legend.nextRank).toBeNull();
    expect(legend.progressPercent).toBe(100);
  });

  it('updates ELO, elo_history, player_statistics, and detects rank-up on match completion', () => {
    const now = new Date().toISOString();
    db.prepare(
      `INSERT INTO matches (id, server_id, season_id, map, mode, score_ct, score_t, status, mvp_user_id, started_at, ended_at)
       VALUES (?, 'srv_comp_1', 's1', 'de_mirage', 'Competitive 5v5', 13, 5, 'completed', ?, ?, ?)`
    ).run(testMatchId, testUserId, now, now);

    const res = applyMatchResultElo({
      matchId: testMatchId,
      scoreCt: 13,
      scoreT: 5,
      players: [
        { userId: testUserId, team: 'CT', kills: 26, deaths: 10, assists: 4, adr: 112.4, hsPercent: 60 },
        { userId: testOppId, team: 'T', kills: 12, deaths: 15, assists: 2, adr: 64.0, hsPercent: 40 },
      ],
      reasonPrefix: 'Vitest verified match',
    });

    const pUpdate = res.updates.find((u) => u.userId === testUserId);
    expect(pUpdate).toBeDefined();
    expect(pUpdate!.delta).toBeGreaterThan(20);
    expect(pUpdate!.eloAfter).toBeGreaterThanOrEqual(1010);
    expect(res.rankUps.some((ru) => ru.userId === testUserId && ru.newRank.id === 'rank_silver_3')).toBe(true);

    const stats = db.prepare('SELECT wins, kills FROM player_statistics WHERE user_id = ?').get(testUserId) as {
      wins: number;
      kills: number;
    };
    expect(stats.wins).toBe(1);
    expect(stats.kills).toBe(26);
  });

  it('audits manual ELO adjustments and preserves seasonal soft-reset math without mutating test seed state permanently', () => {
    const snapshot = db.prepare('SELECT id, seasonal_elo, placement_matches_played, season_wins, season_losses FROM users').all() as Array<{
      id: string;
      seasonal_elo: number;
      placement_matches_played: number;
      season_wins: number;
      season_losses: number;
    }>;

    try {
      const adj = adjustUserEloAudited({
        userId: testUserId,
        newElo: 2000,
        reason: 'Vitest ELO calibration check',
        actorId: testUserId,
        actorName: 'VitestPlayer',
      });
      expect(adj.ok).toBe(true);
      expect(adj.eloAfter).toBe(2000);

      const resetRes = performSeasonalReset({
        actorId: testUserId,
        actorName: 'VitestPlayer',
        reason: 'Vitest seasonal boundary check',
      });
      expect(resetRes.resetCount).toBeGreaterThan(0);

      const postReset = db.prepare('SELECT seasonal_elo, placement_matches_played FROM users WHERE id = ?').get(testUserId) as {
        seasonal_elo: number;
        placement_matches_played: number;
      };
      expect(postReset.placement_matches_played).toBe(0);
      expect(postReset.seasonal_elo).toBeLessThan(2000);
      expect(postReset.seasonal_elo).toBeGreaterThanOrEqual(1000);
    } finally {
      const restore = db.prepare(
        `UPDATE users SET seasonal_elo = ?, placement_matches_played = ?, season_wins = ?, season_losses = ? WHERE id = ?`
      );
      for (const s of snapshot) {
        restore.run(s.seasonal_elo, s.placement_matches_played, s.season_wins, s.season_losses, s.id);
      }
    }
  });

  it('isolates non-staff cosmetic roles (is_staff = 0) so they never grant admin permissions', () => {
    const now = new Date().toISOString();
    db.prepare(
      `INSERT INTO custom_roles (id, name, name_mn, slug, color, gradient_to, animated_gradient, icon_key, priority, permissions_json, is_staff, is_system, created_at)
       VALUES (?, 'Vitest VIP Glow', 'Витест VIP', ?, '#F2CB7B', '#8B5CF6', 1, 'gem', 60, ?, 0, 0, ?)`
    ).run(testRoleId, testRoleId, JSON.stringify(['can_admin_panel', 'can_manage_roles']), now);

    db.prepare(
      `INSERT INTO user_roles (user_id, role_id, expires_at, assigned_by, assigned_at) VALUES (?, ?, NULL, ?, ?)`
    ).run(testUserId, testRoleId, testUserId, now);

    const { roles, staffPermissions } = getUserCustomRoles(testUserId);
    expect(roles.some((r) => r.roleId === testRoleId)).toBe(true);
    expect(staffPermissions).toEqual([]);
    expect(getEffectivePermissions(testUserId, 'Player')).toEqual([]);
  });

  it('validates upload magic bytes (PNG/GIF), blocks spoofed payloads, and prevents upload path traversal', () => {
    const validPng = Buffer.from([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a, 0x00, 0x00, 0x00, 0x0d, 0x49, 0x48, 0x44, 0x52]);
    const pngSave = saveValidatedUpload(validPng, 'image');
    expect(pngSave.ok).toBe(true);
    if (pngSave.ok) {
      createdUploadFiles.push(pngSave.filename);
      expect(pngSave.mime).toBe('image/png');
    }

    const validGif = Buffer.from('GIF89a\x01\x00\x01\x00\x80\x00\x00\xff\xff\xff', 'binary');
    expect(saveValidatedUpload(validGif, 'image', { allowGif: false }).ok).toBe(false);
    const gifSave = saveValidatedUpload(validGif, 'image', { allowGif: true });
    expect(gifSave.ok).toBe(true);
    if (gifSave.ok) {
      createdUploadFiles.push(gifSave.filename);
      expect(gifSave.mime).toBe('image/gif');
    }

    const fakeSvg = Buffer.from('<svg xmlns="http://www.w3.org/2000/svg"><script>alert(1)</script></svg>');
    expect(saveValidatedUpload(fakeSvg, 'image', { allowGif: true }).ok).toBe(false);

    expect(resolveUploadPath('../../etc/passwd')).toBeNull();
    expect(resolveUploadPath('bad_file.svg')).toBeNull();
  });

  it('maps V5 profile customization & privacy fields faithfully from database rows', () => {
    const row = db.prepare('SELECT * FROM users WHERE id = ?').get(testUserId) as Record<string, unknown>;
    const mapped = mapUserRow(row);
    expect(mapped.privacyProfilePublic).toBe(false);
    expect(mapped.profileCardStyle).toBe('obsidian-glass');
    expect(mapped.notificationPrefs.matchResults).toBe(true);
  });

  it('verifies HMAC-SHA256 CS2 game server webhook signatures and blocks expired timestamps', () => {
    const prevSecret = process.env.GAMESERVER_SIGNING_SECRET;
    process.env.GAMESERVER_SIGNING_SECRET = 'nexora-test-signing-secret-123456';
    try {
      const eventId = 'evt_test_12345678';
      const ts = Math.floor(Date.now() / 1000).toString();
      const rawBody = JSON.stringify({ eventId, timestamp: Number(ts), serverId: 'srv_comp_1', type: 'heartbeat', payload: {} });
      const sig = crypto
        .createHmac('sha256', process.env.GAMESERVER_SIGNING_SECRET)
        .update(`${ts}.${eventId}.${rawBody}`)
        .digest('hex');

      expect(verifyGameServerSignature(rawBody, `sha256=${sig}`, ts, eventId).valid).toBe(true);
      expect(verifyGameServerSignature(rawBody, 'sha256=deadbeef', ts, eventId).valid).toBe(false);

      const staleTs = (Math.floor(Date.now() / 1000) - 900).toString();
      expect(verifyGameServerSignature(rawBody, `sha256=${sig}`, staleTs, eventId).valid).toBe(false);
    } finally {
      if (prevSecret === undefined) delete process.env.GAMESERVER_SIGNING_SECRET;
      else process.env.GAMESERVER_SIGNING_SECRET = prevSecret;
    }
  });

  it('blocks private/loopback/metadata IPs for Source A2S probing (SSRF protection)', async () => {
    expect(isAllowedServerIp('127.0.0.1')).toBe(false);
    expect(isAllowedServerIp('10.0.0.5')).toBe(false);
    expect(isAllowedServerIp('169.254.169.254')).toBe(false);
    expect(isAllowedServerIp('192.168.1.10')).toBe(false);
    expect(isAllowedServerIp('103.143.40.10')).toBe(true);

    const blockedRes = await querySourceA2SInfo('127.0.0.1', 27015);
    expect(blockedRes.online).toBe(false);
    expect(blockedRes.error).toContain('SSRF');
  });

  it('defines all 20 unique animated themes and resolves fallback theme cleanly', () => {
    expect(NEXORA_THEMES).toHaveLength(20);
    const ids = new Set(NEXORA_THEMES.map((t) => t.id));
    expect(ids.size).toBe(20);
    expect(getThemeById('nonexistent').id).toBe('obsidian');
  });

  it('maintains key parity between Mongolian and English translations and formats UB time', () => {
    const mnKeys = Object.keys(TRANSLATIONS.mn).sort();
    const enKeys = Object.keys(TRANSLATIONS.en).sort();
    expect(mnKeys).toEqual(enKeys);
    const formatted = formatUlaanbaatarDate('2026-11-29T12:00:00Z', 'en');
    expect(formatted.length).toBeGreaterThan(5);
  });

  it('enforces strict Steam/ByMykel HTTPS CDN allowlist and validates image binary headers', () => {
    expect(
      isAllowedCosmeticAssetUrl(
        'https://community.akamai.steamstatic.com/economy/image/class/730/520026466/512fx384f'
      )
    ).toBe(true);
    expect(
      isAllowedCosmeticAssetUrl(
        'https://raw.githubusercontent.com/ByMykel/counter-strike-image-tracker/main/static/panorama/images/econ/set_dust_2.png'
      )
    ).toBe(true);
    expect(isAllowedCosmeticAssetUrl('http://community.akamai.steamstatic.com/image.png')).toBe(false);
    expect(isAllowedCosmeticAssetUrl('https://127.0.0.1/image.png')).toBe(false);
    expect(isAllowedCosmeticAssetUrl('https://evil.example.com/fake-skin.png')).toBe(false);
    expect(isAllowedCosmeticAssetUrl('https://user:pass@cdn.steamstatic.com/image.png')).toBe(false);

    // Valid 512x384 PNG header
    const pngHeader = Buffer.alloc(24);
    Buffer.from([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a]).copy(pngHeader, 0);
    pngHeader.writeUInt32BE(13, 8);
    pngHeader.write('IHDR', 12, 'ascii');
    pngHeader.writeUInt32BE(512, 16);
    pngHeader.writeUInt32BE(384, 20);
    const okPng = inspectImageBuffer(pngHeader);
    expect(okPng.valid).toBe(true);
    expect(okPng.width).toBe(512);
    expect(okPng.height).toBe(384);

    // HTML error page / 0x0 PNG must fail
    expect(inspectImageBuffer(Buffer.from('<html><body>404 Not Found</body></html>')).valid).toBe(false);
    const zeroPng = Buffer.from(pngHeader);
    zeroPng.writeUInt32BE(0, 16);
    expect(inspectImageBuffer(zeroPng).valid).toBe(false);
  });

  it('normalizes ByMykel CSGO-API skins, charms, collections and deduplicates all.json wear-split entries', () => {
    const rifle = normalizeByMykelItem(
      {
        id: 'skin-weapon_ak47-180',
        name: 'AK-47 | Vulcan',
        description: 'Strong & sleek.<br><br><i>Created with <b>sports</b> finish</i>',
        weapon: { name: 'AK-47' },
        category: { name: 'Rifles' },
        rarity: { name: 'Covert', color: '#eb4b4b' },
        collections: [{ id: 'collection-set-community-3', name: 'The Huntsman Collection' }],
        wears: [{ name: 'Factory New' }, { name: 'Minimal Wear' }, { name: 'Field-Tested' }],
        min_float: 0.0,
        max_float: 0.9,
        stattrak: true,
        souvenir: false,
        image: 'https://community.akamai.steamstatic.com/economy/image/test-vulcan',
      },
      'skins'
    );
    expect(rifle).not.toBeNull();
    expect(rifle!.name).toBe('AK-47 | Vulcan');
    expect(rifle!.category).toBe('Rifles');
    expect(rifle!.rarity).toBe('Covert');
    expect(rifle!.rarityColor).toBe('#EB4B4B');
    expect(rifle!.collection).toBe('The Huntsman Collection');
    expect(rifle!.stattrakAvailable).toBe(1);
    expect(rifle!.featured).toBe(1);
    expect(rifle!.description).not.toContain('<br>');
    expect(rifle!.description).not.toContain('<i>');

    const parsedAll = parseByMykelAllJson({
      'skin-weapon_ak47-180': {
        id: 'skin-weapon_ak47-180',
        name: 'AK-47 | Vulcan',
        category: { name: 'Rifles' },
        rarity: { name: 'Covert', color: '#eb4b4b' },
        image: 'https://community.akamai.steamstatic.com/economy/image/test-vulcan',
      },
      'skin-weapon_ak47-180_0': {
        id: 'skin-weapon_ak47-180_0',
        name: 'AK-47 | Vulcan (Factory New)',
        category: { name: 'Rifles' },
        rarity: { name: 'Covert', color: '#eb4b4b' },
        image: 'https://community.akamai.steamstatic.com/economy/image/test-vulcan',
      },
      'sticker_slab-1': {
        id: 'sticker_slab-1',
        name: 'Sticker Slab | Test',
        image: 'https://community.akamai.steamstatic.com/economy/image/slab',
      },
      'keychain-5': {
        id: 'keychain-5',
        name: 'Charm | Lil Ava',
        rarity: { name: 'High Grade', color: '#4b69ff' },
        image: 'https://community.akamai.steamstatic.com/economy/image/charm',
      },
    });
    expect(parsedAll.map((i) => i.id)).toEqual(['skin-weapon_ak47-180', 'keychain-5']);
    expect(parsedAll[1].category).toBe('Charms');
  });

  it('safely removes unreferenced fictional cos_* rows and archives referenced legacy items without losing entitlements', () => {
    const unrefId = `cos_vitest_unref_${crypto.randomUUID().slice(0, 6)}`;
    const refId = `cos_vitest_ref_${crypto.randomUUID().slice(0, 6)}`;
    const entId = `ent_vitest_${crypto.randomUUID().slice(0, 6)}`;
    const authId = `skin_vitest_${crypto.randomUUID().slice(0, 6)}`;

    try {
      db.prepare(
        `INSERT INTO cosmetics (id, name, category, rarity, collection, weapon_type, primary_color, secondary_color, pattern_style, points_price, description, description_mn, featured, image_url, supports_3d, source_name)
         VALUES (?, 'Fake Unreferenced Skin', 'Rifles', 'Covert', 'Fake', 'rifle', '#fff', '#000', 'fade', 1000, 'Fake', 'Fake', 0, '/assets/cs2/fake.webp', 1, 'legacy')`
      ).run(unrefId);
      db.prepare(
        `INSERT INTO cosmetics (id, name, category, rarity, collection, weapon_type, primary_color, secondary_color, pattern_style, points_price, description, description_mn, featured, image_url, supports_3d, source_name)
         VALUES (?, 'Legacy Referenced Skin', 'Knives', 'Covert', 'Legacy', 'karambit', '#fff', '#000', 'doppler', 2000, 'Legacy', 'Legacy', 1, '/assets/cs2/fake.webp', 1, 'legacy')`
      ).run(refId);
      db.prepare(
        `INSERT INTO user_entitlements (id, user_id, cosmetic_id, source, created_at)
         VALUES (?, ?, ?, 'shop', ?)`
      ).run(entId, testUserId, refId, new Date().toISOString());

      migrateLegacyFictionalCosmetics();

      expect(db.prepare('SELECT 1 FROM cosmetics WHERE id = ?').get(unrefId)).toBeUndefined();
      const archived = db.prepare('SELECT * FROM cosmetics WHERE id = ?').get(refId) as Record<string, unknown>;
      expect(archived).toBeDefined();
      expect(archived.is_published).toBe(0);
      expect(archived.is_enabled).toBe(0);
      expect(archived.image_url).toBeNull();
      expect(archived.source_name).toBe('legacy_fictional_unpublished');
      expect(db.prepare('SELECT 1 FROM user_entitlements WHERE id = ?').get(entId)).toBeDefined();

      // Authentic published ByMykel cosmetic mapping check
      const now = new Date().toISOString();
      db.prepare(
        `INSERT INTO cosmetics (
          id, source_id, name, category, weapon_name, rarity, rarity_color, collection, collections_json, wears_json,
          min_float, max_float, stattrak_available, souvenir_available, weapon_type, primary_color, secondary_color,
          pattern_style, points_price, description, description_mn, featured, image_url, supports_3d,
          source_name, last_synced_at, image_status, image_width, image_height, image_content_type, image_checked_at, is_published, is_enabled
        ) VALUES (
          ?, ?, 'AWP | Asiimov', 'Rifles', 'AWP', 'Covert', '#EB4B4B', 'The Phoenix Collection', '[]', '["Field-Tested"]',
          0.18, 1.0, 1, 0, 'rifle', '#EB4B4B', '#0B0D12',
          'asiimov', 2200, 'Authentic CS2 skin', 'Албан ёсны CS2 скин', 1, 'https://community.akamai.steamstatic.com/economy/image/awp-asiimov', 1,
          'ByMykel CSGO-API', ?, 'verified', 512, 384, 'image/png', ?, 1, 1
        )`
      ).run(authId, authId, now, now);

      const authRow = db
        .prepare(
          `SELECT * FROM cosmetics
           WHERE id = ? AND source_name = 'ByMykel CSGO-API' AND is_published = 1 AND is_enabled = 1 AND image_status = 'verified'`
        )
        .get(authId) as Record<string, unknown>;
      const mapped = mapCosmeticRow(authRow);
      expect(mapped.name).toBe('AWP | Asiimov');
      expect(mapped.rarityColor).toBe('#EB4B4B');
      expect(mapped.minFloat).toBe(0.18);
      expect(mapped.stattrakAvailable).toBe(true);
      expect(mapped.isPublished).toBe(true);
    } finally {
      db.prepare('DELETE FROM user_entitlements WHERE id = ?').run(entId);
      db.prepare('DELETE FROM cosmetics WHERE id IN (?, ?, ?)').run(unrefId, refId, authId);
    }
  });

  it('enforces scope ACLs across public channels, clan/officer channels, DMs, and parties', () => {
    const clanId = `clan_v6_${crypto.randomUUID().slice(0, 6)}`;
    const convId = `dm_v6_${crypto.randomUUID().slice(0, 6)}`;
    const partyId = `pty_v6_${crypto.randomUUID().slice(0, 6)}`;
    const now = new Date().toISOString();

    try {
      // Seed clan + member + clan channels
      db.prepare(
        `INSERT INTO clans (id, name, tag, description, owner_id, elo, wins, losses, created_at)
         VALUES (?, 'V6 Test Clan', 'V6T', 'Test clan', ?, 1200, 0, 0, ?)`
      ).run(clanId, testUserId, now);
      db.prepare("INSERT INTO clan_members (clan_id, user_id, role, joined_at) VALUES (?, ?, 'Member', ?)").run(
        clanId,
        testUserId,
        now
      );
      db.prepare(
        `INSERT INTO chat_channels (id, slug, name, name_mn, category, scope_id, is_private, is_archived, created_at)
         VALUES (?, ?, 'Clan HQ', 'Клан', 'clan', ?, 1, 0, ?), (?, ?, 'Officers', 'Офицер', 'clan', ?, 1, 0, ?)`
      ).run(`ch_clan_${clanId}`, `clan-${clanId}`, clanId, now, `ch_clan_off_${clanId}`, `clan-off-${clanId}`, clanId, now);

      // Seed DM & Party scoped only to testUserId
      db.prepare("INSERT INTO conversations (id, type, created_at, updated_at) VALUES (?, 'dm', ?, ?)").run(
        convId,
        now,
        now
      );
      db.prepare('INSERT INTO conversation_members (conversation_id, user_id, joined_at) VALUES (?, ?, ?)').run(
        convId,
        testUserId,
        now
      );
      db.prepare(
        "INSERT INTO parties (id, leader_id, mode, region, status, created_at, updated_at) VALUES (?, ?, 'Competitive 5v5', 'MN-UB', 'open', ?, ?)"
      ).run(partyId, testUserId, now, now);
      db.prepare('INSERT INTO party_members (party_id, user_id, is_ready, joined_at) VALUES (?, ?, 1, ?)').run(
        partyId,
        testUserId,
        now
      );

      // Public community channel allows read for guests and members
      expect(canUserAccessScope(null, 'channel', 'ch_general')).toBe(true);
      // Member can access member clan channel, NOT officer-only channel, and NOT outsider testOppId
      expect(canUserAccessScope(testUserId, 'channel', `ch_clan_${clanId}`, 'Player')).toBe(true);
      expect(canUserAccessScope(testUserId, 'channel', `ch_clan_off_${clanId}`, 'Player')).toBe(false);
      expect(canUserAccessScope(testOppId, 'channel', `ch_clan_${clanId}`, 'Player')).toBe(false);

      // DM & Party isolation
      expect(canUserAccessScope(testUserId, 'dm', convId, 'Player')).toBe(true);
      expect(canUserAccessScope(testOppId, 'dm', convId, 'Player')).toBe(false);
      expect(canUserAccessScope(testUserId, 'party', partyId, 'Player')).toBe(true);
      expect(canUserAccessScope(testOppId, 'party', partyId, 'Player')).toBe(false);

      // Revoking clan membership immediately blocks clan channel access
      db.prepare('DELETE FROM clan_members WHERE clan_id = ? AND user_id = ?').run(clanId, testUserId);
      expect(canUserAccessScope(testUserId, 'channel', `ch_clan_${clanId}`, 'Player')).toBe(false);
    } finally {
      db.prepare('DELETE FROM party_members WHERE party_id = ?').run(partyId);
      db.prepare('DELETE FROM parties WHERE id = ?').run(partyId);
      db.prepare('DELETE FROM conversation_members WHERE conversation_id = ?').run(convId);
      db.prepare('DELETE FROM conversations WHERE id = ?').run(convId);
      db.prepare('DELETE FROM chat_channels WHERE scope_id = ?').run(clanId);
      db.prepare('DELETE FROM clan_members WHERE clan_id = ?').run(clanId);
      db.prepare('DELETE FROM clans WHERE id = ?').run(clanId);
    }
  });

  it('respects user presence privacy settings and invisible status for non-self viewers', () => {
    try {
      db.prepare("UPDATE users SET presence_privacy = 'everyone' WHERE id = ?").run(testUserId);
      setUserPresence(testUserId, { status: 'online', manualStatus: 'online', activityText: 'Retake' });
      expect(getEffectiveUserPresence(testUserId, testOppId).status).toBe('online');

      // Invisible hides online status from others while visible to self
      setUserPresence(testUserId, { status: 'invisible', manualStatus: 'invisible' });
      expect(getEffectiveUserPresence(testUserId, testOppId).status).toBe('offline');
      expect(getEffectiveUserPresence(testUserId, testUserId).status).toBe('invisible');

      // Friends-only hides online status from strangers
      setUserPresence(testUserId, { status: 'online', manualStatus: 'online' });
      db.prepare("UPDATE users SET presence_privacy = 'friends' WHERE id = ?").run(testUserId);
      expect(getEffectiveUserPresence(testUserId, testOppId).status).toBe('offline');
    } finally {
      db.prepare("UPDATE users SET presence_privacy = 'everyone' WHERE id = ?").run(testUserId);
      db.prepare('DELETE FROM user_presence WHERE user_id = ?').run(testUserId);
    }
  });

  it('hydrates matchmaking lobbies honestly with unconfigured server states and spectator delay enforcement', () => {
    const lobbyId = `lob_v6_${crypto.randomUUID().slice(0, 6)}`;
    const now = new Date().toISOString();
    const recentEvtId = `lme_recent_${crypto.randomUUID().slice(0, 6)}`;
    const oldEvtId = `lme_old_${crypto.randomUUID().slice(0, 6)}`;
    const oldIso = new Date(Date.now() - 120_000).toISOString();

    try {
      db.prepare(
        `INSERT INTO matches (id, server_id, season_id, map, mode, score_ct, score_t, status, started_at)
         VALUES (?, 'srv_comp_1', 's1', 'de_mirage', 'Competitive 5v5', 7, 5, 'live', ?)`
      ).run(`${lobbyId}_m`, now);

      db.prepare(
        `INSERT INTO match_lobbies (id, queue_id, match_id, mode, region, status, map_pool_json, selected_map, connect_address, spectator_delay_sec, created_at, updated_at)
         VALUES (?, 'mq_comp_5v5', ?, 'Competitive 5v5', 'MN-UB', 'live', ?, 'de_mirage', NULL, 30, ?, ?)`
      ).run(lobbyId, `${lobbyId}_m`, JSON.stringify(COMPETITIVE_MAP_POOL), now, now);

      db.prepare(
        `INSERT INTO match_lobby_players (lobby_id, user_id, team, elo_at_start, accepted, accepted_at)
         VALUES (?, ?, 'CT', 1200, 1, ?)`
      ).run(lobbyId, testUserId, now);

      db.prepare(
        `INSERT INTO live_match_events (id, match_id, round_number, event_type, payload_json, created_at)
         VALUES (?, ?, 11, 'round_end', '{"winner":"CT"}', ?), (?, ?, 12, 'round_end', '{"winner":"T"}', ?)`
      ).run(oldEvtId, `${lobbyId}_m`, oldIso, recentEvtId, `${lobbyId}_m`, now);

      const spectatorView = getHydratedMatchLobby(lobbyId, testOppId);
      expect(spectatorView).not.toBeNull();
      expect(spectatorView!.serverConfigured).toBe(false);
      expect(spectatorView!.connectAddress).toBeNull();
      // Spectator only receives events older than 30s delay
      expect(spectatorView!.liveEvents.some((e) => e.id === oldEvtId)).toBe(true);
      expect(spectatorView!.liveEvents.some((e) => e.id === recentEvtId)).toBe(false);

      // Participant sees immediate live events
      const participantView = getHydratedMatchLobby(lobbyId, testUserId);
      expect(participantView!.liveEvents.some((e) => e.id === recentEvtId)).toBe(true);
    } finally {
      db.prepare('DELETE FROM live_match_events WHERE match_id = ?').run(`${lobbyId}_m`);
      db.prepare('DELETE FROM match_lobby_players WHERE lobby_id = ?').run(lobbyId);
      db.prepare('DELETE FROM match_lobbies WHERE id = ?').run(lobbyId);
      db.prepare('DELETE FROM matches WHERE id = ?').run(`${lobbyId}_m`);
    }
  });

  it('publishes monotonic realtime_events sequences and persists profile showcase ordering', () => {
    const seq1 = publishRealtimeEvent('global', 'test_ping', { n: 1 });
    const seq2 = publishRealtimeEvent('global', 'test_ping', { n: 2 });
    expect(seq2).toBeGreaterThan(seq1);

    const health = getRealtimeHealthStats();
    expect(health.latestEventSeq).toBeGreaterThanOrEqual(seq2);

    const modA = `psm_${crypto.randomUUID().slice(0, 8)}`;
    const modB = `psm_${crypto.randomUUID().slice(0, 8)}`;
    const now = new Date().toISOString();
    try {
      db.prepare(
        `INSERT INTO profile_showcase_modules (id, user_id, module_type, title, config_json, sort_order, is_visible, updated_at)
         VALUES (?, ?, 'rank_showcase', 'Rank', '{}', 0, 1, ?), (?, ?, 'custom_spotlight', 'Bio Note', '{"text":"Sniper"}', 1, 1, ?)`
      ).run(modA, testUserId, now, modB, testUserId, now);

      const rows = db
        .prepare('SELECT id, module_type, sort_order FROM profile_showcase_modules WHERE user_id = ? ORDER BY sort_order ASC')
        .all(testUserId) as Array<{ id: string; module_type: string; sort_order: number }>;
      expect(rows.map((r) => r.module_type)).toEqual(['rank_showcase', 'custom_spotlight']);
    } finally {
      db.prepare('DELETE FROM profile_showcase_modules WHERE id IN (?, ?)').run(modA, modB);
      db.prepare('DELETE FROM realtime_events WHERE seq IN (?, ?)').run(seq1, seq2);
    }
  });

  it('validates Liquid Glass presets, optical clamping bounds, and symmetric MN/EN translation keys', () => {
    expect(LIQUID_GLASS_PRESETS.map((p) => p.id)).toEqual([
      'clear',
      'frosted',
      'obsidian',
      'crystal',
      'midnight',
    ]);
    expect(DEFAULT_LIQUID_GLASS_SETTINGS.preset).toBe('obsidian');
    expect(DEFAULT_LIQUID_GLASS_SETTINGS.opacity).toBe(35);
    expect(DEFAULT_LIQUID_GLASS_SETTINGS.blur).toBe(24);
    expect(DEFAULT_LIQUID_GLASS_SETTINGS.borderBrightness).toBe(30);
    expect(DEFAULT_LIQUID_GLASS_SETTINGS.cornerRadius).toBe(24);
    expect(DEFAULT_LIQUID_GLASS_SETTINGS.refraction).toBe(34);
    expect(DEFAULT_LIQUID_GLASS_SETTINGS.reflection).toBe(52);
    expect(getLiquidGlassPresetById('unknown-preset').id).toBe('obsidian');

    const clamped = clampLiquidGlassSettings({
      opacity: 2,
      blur: 120,
      refraction: -20,
      reflection: 150,
      borderBrightness: -5,
      cornerRadius: 64,
      animationSpeed: 9,
      accentColorOverride: 'not-hex',
      navigationLayout: 'invalid' as unknown as 'hybrid',
    });
    expect(clamped.opacity).toBe(15);
    expect(clamped.blur).toBe(50);
    expect(clamped.refraction).toBe(0);
    expect(clamped.reflection).toBe(100);
    expect(clamped.borderBrightness).toBe(0);
    expect(clamped.cornerRadius).toBe(32);
    expect(clamped.animationSpeed).toBe(1.6);
    expect(clamped.accentColorOverride).toBeNull();
    expect(clamped.navigationLayout).toBe('hybrid');

    const mnKeys = Object.keys(TRANSLATIONS.mn).sort();
    const enKeys = Object.keys(TRANSLATIONS.en).sort();
    expect(mnKeys).toEqual(enKeys);
    expect(TRANSLATIONS.en.controlCenter).toBeTruthy();
    expect(TRANSLATIONS.mn.subGlassAppearance).toBeTruthy();
  });

  it('resolves genuine CS2 map backgrounds with normalization and Mirage offline/unknown fallback', () => {
    // Every registered map image must exist locally under public/
    const requiredKeys = [
      'de_mirage',
      'de_inferno',
      'de_nuke',
      'de_anubis',
      'de_ancient',
      'de_dust2',
      'de_train',
      'de_vertigo',
      'cs_office',
      'de_overpass',
    ];
    for (const key of requiredKeys) {
      const def = CS2_MAP_REGISTRY[key];
      expect(def).toBeDefined();
      const assetPath = path.join(process.cwd(), 'public', def.image.replace(/^\//, ''));
      expect(fs.existsSync(assetPath)).toBe(true);
    }

    // Normalization handles casing, whitespace, workshop paths, and aliases
    expect(normalizeMapKey('  DE_NUKE  ')).toBe('de_nuke');
    expect(normalizeMapKey('workshop/3070244462/de_mirage.bsp')).toBe('de_mirage');
    expect(normalizeMapKey('Office')).toBe('cs_office');
    expect(normalizeMapKey('Dust 2')).toBe('de_dust2');

    // Online / live state uses actual active map image
    const nukeOnline = resolveMapImage({ status: 'online', currentMap: 'DE_NUKE' });
    expect(nukeOnline.mapKey).toBe('de_nuke');
    expect(nukeOnline.image).toBe(CS2_MAP_REGISTRY.de_nuke.image);
    expect(nukeOnline.isFallback).toBe(false);

    const trainLive = resolveMapImage({ status: 'live', currentMap: 'de_train' });
    expect(trainLive.mapKey).toBe('de_train');
    expect(trainLive.image).toBe(CS2_MAP_REGISTRY.de_train.image);
    expect(trainLive.isFallback).toBe(false);

    // Offline, error, and unknown always fall back to Mirage
    const offlineNuke = resolveMapImage({ status: 'offline', currentMap: 'de_nuke' });
    expect(offlineNuke.mapKey).toBe('de_mirage');
    expect(offlineNuke.image).toBe(FALLBACK_MAP_IMAGE);
    expect(offlineNuke.isFallback).toBe(true);

    const errorTrain = resolveMapImage({ status: 'error', currentMap: 'de_train' });
    expect(errorTrain.image).toBe(FALLBACK_MAP_IMAGE);
    expect(errorTrain.isFallback).toBe(true);

    const unknownMap = resolveMapImage({ status: 'online', currentMap: 'de_unregistered_custom_xyz' });
    expect(unknownMap.mapKey).toBe('de_mirage');
    expect(unknownMap.image).toBe(FALLBACK_MAP_IMAGE);
    expect(unknownMap.isFallback).toBe(true);

    // Loading / stale preserves last known valid map if available, otherwise Mirage
    const preserved = resolveMapImage({
      status: 'stale',
      currentMap: null,
      lastKnownValidMap: 'de_ancient',
    });
    expect(preserved.mapKey).toBe('de_ancient');
    expect(preserved.image).toBe(CS2_MAP_REGISTRY.de_ancient.image);
    expect(preserved.isFallback).toBe(false);

    const staleNoHistory = resolveMapImage({ status: 'loading', currentMap: 'de_ancient' });
    expect(staleNoHistory.image).toBe(FALLBACK_MAP_IMAGE);
    expect(staleNoHistory.isFallback).toBe(true);

    // Direct lookup supports community prefixes too
    expect(resolveDirectMapImage('surf_mesa_rework').image).toBe('/assets/cs2/map_surf_community.webp');
  });
});
