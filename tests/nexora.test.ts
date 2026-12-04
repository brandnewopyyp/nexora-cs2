import crypto from 'node:crypto';
import fs from 'node:fs';
import path from 'node:path';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { getEffectivePermissions, getUserCustomRoles, hasMinimumRole, hashPassword, mapUserRow, verifyPassword } from '../server/auth';
import {
  applyAtomicPointsTransaction,
  closeDatabase,
  execute,
  initDatabase,
  migrateLegacyFictionalCosmetics,
  queryAll,
  queryOne,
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

  beforeAll(async () => {
    await initDatabase();
    const now = new Date().toISOString();
    await execute(
      `INSERT INTO users (id, username, display_name, role, elo, seasonal_elo, peak_elo, nex_points, privacy_profile_public, last_seen_at, created_at)
       VALUES ($1, $2, $3, 'Player', 990, 990, 990, 500, 0, $4, $5)`,
      [testUserId, testUserId, 'VitestPlayer', now, now]
    );
    await execute(
      `INSERT INTO player_statistics (user_id, wins, losses, kills, deaths, headshots, damage_dealt, rounds_played, playtime_hours, weekly_elo_delta, monthly_elo_delta)
       VALUES ($1, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0)`,
      [testUserId]
    );

    await execute(
      `INSERT INTO users (id, username, display_name, role, elo, seasonal_elo, peak_elo, nex_points, last_seen_at, created_at)
       VALUES ($1, $2, $3, 'Player', 1400, 1400, 1400, 100, $4, $5)`,
      [testOppId, testOppId, 'VitestOpponent', now, now]
    );
    await execute(
      `INSERT INTO player_statistics (user_id, wins, losses, kills, deaths, headshots, damage_dealt, rounds_played, playtime_hours, weekly_elo_delta, monthly_elo_delta)
       VALUES ($1, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0)`,
      [testOppId]
    );
  }, 45000);

  afterAll(async () => {
    await execute('DELETE FROM user_roles WHERE user_id = ANY($1::text[]) OR role_id = $2', [[testUserId, testOppId], testRoleId]);
    await execute('DELETE FROM custom_roles WHERE id = $1', [testRoleId]);
    await execute('DELETE FROM elo_history WHERE user_id = ANY($1::text[]) OR actor_id = $2', [[testUserId, testOppId], testUserId]);
    await execute('DELETE FROM match_players WHERE match_id = $1 OR user_id = ANY($2::text[])', [testMatchId, [testUserId, testOppId]]);
    await execute('DELETE FROM matches WHERE id = $1', [testMatchId]);
    await execute('DELETE FROM audit_logs WHERE actor_id = $1', [testUserId]);
    await execute('DELETE FROM reward_transactions WHERE user_id = ANY($1::text[])', [[testUserId, testOppId]]);
    await execute('DELETE FROM player_statistics WHERE user_id = ANY($1::text[])', [[testUserId, testOppId]]);
    await execute('DELETE FROM users WHERE id = ANY($1::text[])', [[testUserId, testOppId]]);
    for (const f of createdUploadFiles) {
      const target = path.join(UPLOADS_DIR, f);
      if (fs.existsSync(target)) fs.unlinkSync(target);
    }
    await closeDatabase();
  }, 30000);

  it('prevents negative NEX Points balance and rejects duplicate referenceId transactions', async () => {
    const overdraw = await applyAtomicPointsTransaction({
      userId: testUserId,
      amount: -9999,
      type: 'test_overdraw',
      description: 'Should fail safely',
    });
    expect(overdraw.ok).toBe(false);
    expect(overdraw.newBalance).toBe(500);

    const ref = `ref_${crypto.randomUUID()}`;
    const first = await applyAtomicPointsTransaction({
      userId: testUserId,
      amount: 100,
      type: 'test_credit',
      description: 'First credit',
      referenceId: ref,
    });
    expect(first.ok).toBe(true);
    expect(first.newBalance).toBe(600);

    const duplicate = await applyAtomicPointsTransaction({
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

  it('resolves all 20 competitive rank tiers accurately across ELO boundaries', async () => {
    const ranks = await getAllRanks();
    expect(ranks.length).toBeGreaterThanOrEqual(20);
    expect(resolveRankForElo(0, ranks).currentRank.id).toBe('rank_bronze_1');
    expect(resolveRankForElo(1000, ranks).currentRank.id).toBe('rank_silver_3');
    expect(resolveRankForElo(2480, ranks).currentRank.id).toBe('rank_diamond_1');
    const legend = resolveRankForElo(5200, ranks);
    expect(legend.currentRank.id).toBe('rank_nexora_legend');
    expect(legend.nextRank).toBeNull();
    expect(legend.progressPercent).toBe(100);
  });

  it('updates ELO, elo_history, player_statistics, and detects rank-up on match completion', async () => {
    const now = new Date().toISOString();
    await execute(
      `INSERT INTO matches (id, server_id, season_id, map, mode, score_ct, score_t, status, mvp_user_id, started_at, ended_at)
       VALUES ($1, 'srv_comp_1', 's1', 'de_mirage', 'Competitive 5v5', 13, 5, 'completed', $2, $3, $4)`,
      [testMatchId, testUserId, now, now]
    );

    const res = await applyMatchResultElo({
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

    const stats = (await queryOne<{ wins: number; kills: number }>(
      'SELECT wins, kills FROM player_statistics WHERE user_id = $1',
      [testUserId]
    ))!;
    expect(stats.wins).toBe(1);
    expect(stats.kills).toBe(26);
  });

  it('audits manual ELO adjustments and preserves seasonal soft-reset math without mutating test seed state permanently', async () => {
    const snapshot = await queryAll<{
      id: string;
      seasonal_elo: number;
      placement_matches_played: number;
      season_wins: number;
      season_losses: number;
    }>('SELECT id, seasonal_elo, placement_matches_played, season_wins, season_losses FROM users');

    try {
      const adj = await adjustUserEloAudited({
        userId: testUserId,
        newElo: 2000,
        reason: 'Vitest ELO calibration check',
        actorId: testUserId,
        actorName: 'VitestPlayer',
      });
      expect(adj.ok).toBe(true);
      expect(adj.eloAfter).toBe(2000);

      const resetRes = await performSeasonalReset({
        actorId: testUserId,
        actorName: 'VitestPlayer',
        reason: 'Vitest seasonal boundary check',
      });
      expect(resetRes.resetCount).toBeGreaterThan(0);

      const postReset = (await queryOne<{ seasonal_elo: number; placement_matches_played: number }>(
        'SELECT seasonal_elo, placement_matches_played FROM users WHERE id = $1',
        [testUserId]
      ))!;
      expect(postReset.placement_matches_played).toBe(0);
      expect(postReset.seasonal_elo).toBeLessThan(2000);
      expect(postReset.seasonal_elo).toBeGreaterThanOrEqual(1000);
    } finally {
      for (const s of snapshot) {
        await execute(
          `UPDATE users SET seasonal_elo = $1, placement_matches_played = $2, season_wins = $3, season_losses = $4 WHERE id = $5`,
          [s.seasonal_elo, s.placement_matches_played, s.season_wins, s.season_losses, s.id]
        );
      }
    }
  });

  it('isolates non-staff cosmetic roles (is_staff = 0) so they never grant admin permissions', async () => {
    const now = new Date().toISOString();
    await execute(
      `INSERT INTO custom_roles (id, name, name_mn, slug, color, gradient_to, animated_gradient, icon_key, priority, permissions_json, is_staff, is_system, created_at)
       VALUES ($1, 'Vitest VIP Glow', 'Витест VIP', $2, '#F2CB7B', '#8B5CF6', 1, 'gem', 60, $3, 0, 0, $4)`,
      [testRoleId, testRoleId, JSON.stringify(['can_admin_panel', 'can_manage_roles']), now]
    );

    await execute(
      `INSERT INTO user_roles (user_id, role_id, expires_at, assigned_by, assigned_at) VALUES ($1, $2, NULL, $3, $4)`,
      [testUserId, testRoleId, testUserId, now]
    );

    const { roles, staffPermissions } = await getUserCustomRoles(testUserId);
    expect(roles.some((r) => r.roleId === testRoleId)).toBe(true);
    expect(staffPermissions).toEqual([]);
    expect(await getEffectivePermissions(testUserId, 'Player')).toEqual([]);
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

  it('maps V5 profile customization & privacy fields faithfully from database rows', async () => {
    const row = (await queryOne<Record<string, unknown>>('SELECT * FROM users WHERE id = $1', [testUserId]))!;
    const mapped = await mapUserRow(row);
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

  it('safely removes unreferenced fictional cos_* rows and archives referenced legacy items without losing entitlements', async () => {
    const unrefId = `cos_vitest_unref_${crypto.randomUUID().slice(0, 6)}`;
    const refId = `cos_vitest_ref_${crypto.randomUUID().slice(0, 6)}`;
    const entId = `ent_vitest_${crypto.randomUUID().slice(0, 6)}`;
    const authId = `skin_vitest_${crypto.randomUUID().slice(0, 6)}`;

    try {
      await execute(
        `INSERT INTO cosmetics (id, name, category, rarity, collection, weapon_type, primary_color, secondary_color, pattern_style, points_price, description, description_mn, featured, image_url, supports_3d, source_name)
         VALUES ($1, 'Fake Unreferenced Skin', 'Rifles', 'Covert', 'Fake', 'rifle', '#fff', '#000', 'fade', 1000, 'Fake', 'Fake', 0, '/assets/cs2/fake.webp', 1, 'legacy')`,
        [unrefId]
      );
      await execute(
        `INSERT INTO cosmetics (id, name, category, rarity, collection, weapon_type, primary_color, secondary_color, pattern_style, points_price, description, description_mn, featured, image_url, supports_3d, source_name)
         VALUES ($1, 'Legacy Referenced Skin', 'Knives', 'Covert', 'Legacy', 'karambit', '#fff', '#000', 'doppler', 2000, 'Legacy', 'Legacy', 1, '/assets/cs2/fake.webp', 1, 'legacy')`,
        [refId]
      );
      await execute(
        `INSERT INTO user_entitlements (id, user_id, cosmetic_id, source, created_at)
         VALUES ($1, $2, $3, 'shop', $4)`,
        [entId, testUserId, refId, new Date().toISOString()]
      );

      await migrateLegacyFictionalCosmetics();

      expect(await queryOne('SELECT 1 FROM cosmetics WHERE id = $1', [unrefId])).toBeUndefined();
      const archived = (await queryOne<Record<string, unknown>>('SELECT * FROM cosmetics WHERE id = $1', [refId]))!;
      expect(archived).toBeDefined();
      expect(archived.is_published).toBe(0);
      expect(archived.is_enabled).toBe(0);
      expect(archived.image_url).toBeNull();
      expect(archived.source_name).toBe('legacy_fictional_unpublished');
      expect(await queryOne('SELECT 1 FROM user_entitlements WHERE id = $1', [entId])).toBeDefined();

      // Authentic published ByMykel cosmetic mapping check
      const now = new Date().toISOString();
      await execute(
        `INSERT INTO cosmetics (
          id, source_id, name, category, weapon_name, rarity, rarity_color, collection, collections_json, wears_json,
          min_float, max_float, stattrak_available, souvenir_available, weapon_type, primary_color, secondary_color,
          pattern_style, points_price, description, description_mn, featured, image_url, supports_3d,
          source_name, last_synced_at, image_status, image_width, image_height, image_content_type, image_checked_at, is_published, is_enabled
        ) VALUES (
          $1, $2, 'AWP | Asiimov', 'Rifles', 'AWP', 'Covert', '#EB4B4B', 'The Phoenix Collection', '[]', '["Field-Tested"]',
          0.18, 1.0, 1, 0, 'rifle', '#EB4B4B', '#0B0D12',
          'asiimov', 2200, 'Authentic CS2 skin', 'Албан ёсны CS2 скин', 1, 'https://community.akamai.steamstatic.com/economy/image/awp-asiimov', 1,
          'ByMykel CSGO-API', $3, 'verified', 512, 384, 'image/png', $4, 1, 1
        )`,
        [authId, authId, now, now]
      );

      const authRow = (await queryOne<Record<string, unknown>>(
        `SELECT * FROM cosmetics
         WHERE id = $1 AND source_name = 'ByMykel CSGO-API' AND is_published = 1 AND is_enabled = 1 AND image_status = 'verified'`,
        [authId]
      ))!;
      const mapped = mapCosmeticRow(authRow);
      expect(mapped.name).toBe('AWP | Asiimov');
      expect(mapped.rarityColor).toBe('#EB4B4B');
      expect(mapped.minFloat).toBe(0.18);
      expect(mapped.stattrakAvailable).toBe(true);
      expect(mapped.isPublished).toBe(true);
    } finally {
      await execute('DELETE FROM user_entitlements WHERE id = $1', [entId]);
      await execute('DELETE FROM cosmetics WHERE id = ANY($1::text[])', [[unrefId, refId, authId]]);
    }
  });

  it('enforces scope ACLs across public channels, clan/officer channels, DMs, and parties', async () => {
    const clanId = `clan_v6_${crypto.randomUUID().slice(0, 6)}`;
    const convId = `dm_v6_${crypto.randomUUID().slice(0, 6)}`;
    const partyId = `pty_v6_${crypto.randomUUID().slice(0, 6)}`;
    const now = new Date().toISOString();

    try {
      // Seed clan + member + clan channels
      await execute(
        `INSERT INTO clans (id, name, tag, description, owner_id, elo, wins, losses, created_at)
         VALUES ($1, 'V6 Test Clan', 'V6T', 'Test clan', $2, 1200, 0, 0, $3)`,
        [clanId, testUserId, now]
      );
      await execute(
        "INSERT INTO clan_members (clan_id, user_id, role, joined_at) VALUES ($1, $2, 'Member', $3)",
        [clanId, testUserId, now]
      );
      await execute(
        `INSERT INTO chat_channels (id, slug, name, name_mn, category, scope_id, is_private, is_archived, created_at)
         VALUES ($1, $2, 'Clan HQ', 'Клан', 'clan', $3, 1, 0, $4), ($5, $6, 'Officers', 'Офицер', 'clan', $7, 1, 0, $8)`,
        [`ch_clan_${clanId}`, `clan-${clanId}`, clanId, now, `ch_clan_off_${clanId}`, `clan-off-${clanId}`, clanId, now]
      );

      // Seed DM & Party scoped only to testUserId
      await execute(
        "INSERT INTO conversations (id, type, created_at, updated_at) VALUES ($1, 'dm', $2, $3)",
        [convId, now, now]
      );
      await execute(
        'INSERT INTO conversation_members (conversation_id, user_id, joined_at) VALUES ($1, $2, $3)',
        [convId, testUserId, now]
      );
      await execute(
        "INSERT INTO parties (id, leader_id, mode, region, status, created_at, updated_at) VALUES ($1, $2, 'Competitive 5v5', 'MN-UB', 'open', $3, $4)",
        [partyId, testUserId, now, now]
      );
      await execute(
        'INSERT INTO party_members (party_id, user_id, is_ready, joined_at) VALUES ($1, $2, 1, $3)',
        [partyId, testUserId, now]
      );

      // Public community channel allows read for guests and members
      expect(await canUserAccessScope(null, 'channel', 'ch_general')).toBe(true);
      // Member can access member clan channel, NOT officer-only channel, and NOT outsider testOppId
      expect(await canUserAccessScope(testUserId, 'channel', `ch_clan_${clanId}`, 'Player')).toBe(true);
      expect(await canUserAccessScope(testUserId, 'channel', `ch_clan_off_${clanId}`, 'Player')).toBe(false);
      expect(await canUserAccessScope(testOppId, 'channel', `ch_clan_${clanId}`, 'Player')).toBe(false);

      // DM & Party isolation
      expect(await canUserAccessScope(testUserId, 'dm', convId, 'Player')).toBe(true);
      expect(await canUserAccessScope(testOppId, 'dm', convId, 'Player')).toBe(false);
      expect(await canUserAccessScope(testUserId, 'party', partyId, 'Player')).toBe(true);
      expect(await canUserAccessScope(testOppId, 'party', partyId, 'Player')).toBe(false);

      // Revoking clan membership immediately blocks clan channel access
      await execute('DELETE FROM clan_members WHERE clan_id = $1 AND user_id = $2', [clanId, testUserId]);
      expect(await canUserAccessScope(testUserId, 'channel', `ch_clan_${clanId}`, 'Player')).toBe(false);
    } finally {
      await execute('DELETE FROM party_members WHERE party_id = $1', [partyId]);
      await execute('DELETE FROM parties WHERE id = $1', [partyId]);
      await execute('DELETE FROM conversation_members WHERE conversation_id = $1', [convId]);
      await execute('DELETE FROM conversations WHERE id = $1', [convId]);
      await execute('DELETE FROM chat_channels WHERE scope_id = $1', [clanId]);
      await execute('DELETE FROM clan_members WHERE clan_id = $1', [clanId]);
      await execute('DELETE FROM clans WHERE id = $1', [clanId]);
    }
  });

  it('respects user presence privacy settings and invisible status for non-self viewers', async () => {
    try {
      await execute("UPDATE users SET presence_privacy = 'everyone' WHERE id = $1", [testUserId]);
      await setUserPresence(testUserId, { status: 'online', manualStatus: 'online', activityText: 'Retake' });
      expect((await getEffectiveUserPresence(testUserId, testOppId)).status).toBe('online');

      // Invisible hides online status from others while visible to self
      await setUserPresence(testUserId, { status: 'invisible', manualStatus: 'invisible' });
      expect((await getEffectiveUserPresence(testUserId, testOppId)).status).toBe('offline');
      expect((await getEffectiveUserPresence(testUserId, testUserId)).status).toBe('invisible');

      // Friends-only hides online status from strangers
      await setUserPresence(testUserId, { status: 'online', manualStatus: 'online' });
      await execute("UPDATE users SET presence_privacy = 'friends' WHERE id = $1", [testUserId]);
      expect((await getEffectiveUserPresence(testUserId, testOppId)).status).toBe('offline');
    } finally {
      await execute("UPDATE users SET presence_privacy = 'everyone' WHERE id = $1", [testUserId]);
      await execute('DELETE FROM user_presence WHERE user_id = $1', [testUserId]);
    }
  });

  it('hydrates matchmaking lobbies honestly with unconfigured server states and spectator delay enforcement', async () => {
    const lobbyId = `lob_v6_${crypto.randomUUID().slice(0, 6)}`;
    const now = new Date().toISOString();
    const recentEvtId = `lme_recent_${crypto.randomUUID().slice(0, 6)}`;
    const oldEvtId = `lme_old_${crypto.randomUUID().slice(0, 6)}`;
    const oldIso = new Date(Date.now() - 120_000).toISOString();

    try {
      await execute(
        `INSERT INTO matches (id, server_id, season_id, map, mode, score_ct, score_t, status, started_at)
         VALUES ($1, 'srv_comp_1', 's1', 'de_mirage', 'Competitive 5v5', 7, 5, 'live', $2)`,
        [`${lobbyId}_m`, now]
      );

      await execute(
        `INSERT INTO match_lobbies (id, queue_id, match_id, mode, region, status, map_pool_json, selected_map, connect_address, spectator_delay_sec, created_at, updated_at)
         VALUES ($1, 'mq_comp_5v5', $2, 'Competitive 5v5', 'MN-UB', 'live', $3, 'de_mirage', NULL, 30, $4, $5)`,
        [lobbyId, `${lobbyId}_m`, JSON.stringify(COMPETITIVE_MAP_POOL), now, now]
      );

      await execute(
        `INSERT INTO match_lobby_players (lobby_id, user_id, team, elo_at_start, accepted, accepted_at)
         VALUES ($1, $2, 'CT', 1200, 1, $3)`,
        [lobbyId, testUserId, now]
      );

      await execute(
        `INSERT INTO live_match_events (id, match_id, round_number, event_type, payload_json, created_at)
         VALUES ($1, $2, 11, 'round_end', '{"winner":"CT"}', $3), ($4, $5, 12, 'round_end', '{"winner":"T"}', $6)`,
        [oldEvtId, `${lobbyId}_m`, oldIso, recentEvtId, `${lobbyId}_m`, now]
      );

      const spectatorView = await getHydratedMatchLobby(lobbyId, testOppId);
      expect(spectatorView).not.toBeNull();
      expect(spectatorView!.serverConfigured).toBe(false);
      expect(spectatorView!.connectAddress).toBeNull();
      // Spectator only receives events older than 30s delay
      expect(spectatorView!.liveEvents.some((e) => e.id === oldEvtId)).toBe(true);
      expect(spectatorView!.liveEvents.some((e) => e.id === recentEvtId)).toBe(false);

      // Participant sees immediate live events
      const participantView = await getHydratedMatchLobby(lobbyId, testUserId);
      expect(participantView!.liveEvents.some((e) => e.id === recentEvtId)).toBe(true);
    } finally {
      await execute('DELETE FROM live_match_events WHERE match_id = $1', [`${lobbyId}_m`]);
      await execute('DELETE FROM match_lobby_players WHERE lobby_id = $1', [lobbyId]);
      await execute('DELETE FROM match_lobbies WHERE id = $1', [lobbyId]);
      await execute('DELETE FROM matches WHERE id = $1', [`${lobbyId}_m`]);
    }
  });

  it('publishes monotonic realtime_events sequences and persists profile showcase ordering', async () => {
    const seq1 = await publishRealtimeEvent('global', 'test_ping', { n: 1 });
    const seq2 = await publishRealtimeEvent('global', 'test_ping', { n: 2 });
    expect(seq2).toBeGreaterThan(seq1);

    const health = await getRealtimeHealthStats();
    expect(health.latestEventSeq).toBeGreaterThanOrEqual(seq2);

    const modA = `psm_${crypto.randomUUID().slice(0, 8)}`;
    const modB = `psm_${crypto.randomUUID().slice(0, 8)}`;
    const now = new Date().toISOString();
    try {
      await execute(
        `INSERT INTO profile_showcase_modules (id, user_id, module_type, title, config_json, sort_order, is_visible, updated_at)
         VALUES ($1, $2, 'rank_showcase', 'Rank', '{}', 0, 1, $3), ($4, $5, 'custom_spotlight', 'Bio Note', '{"text":"Sniper"}', 1, 1, $6)`,
        [modA, testUserId, now, modB, testUserId, now]
      );

      const rows = await queryAll<{ id: string; module_type: string; sort_order: number }>(
        'SELECT id, module_type, sort_order FROM profile_showcase_modules WHERE user_id = $1 ORDER BY sort_order ASC',
        [testUserId]
      );
      expect(rows.map((r) => r.module_type)).toEqual(['rank_showcase', 'custom_spotlight']);
    } finally {
      await execute('DELETE FROM profile_showcase_modules WHERE id = ANY($1::text[])', [[modA, modB]]);
      await execute('DELETE FROM realtime_events WHERE seq = ANY($1::bigint[])', [[seq1, seq2]]);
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
