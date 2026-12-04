import './env.ts';
import { AsyncLocalStorage } from 'node:async_hooks';
import crypto from 'node:crypto';
import fs from 'node:fs';
import path from 'node:path';
import pg from 'pg';

const { Pool } = pg;

const DATA_DIR = path.resolve(process.cwd(), 'data');
if (!fs.existsSync(DATA_DIR)) {
  fs.mkdirSync(DATA_DIR, { recursive: true });
}

export const UPLOADS_DIR = path.join(DATA_DIR, 'uploads');
if (!fs.existsSync(UPLOADS_DIR)) {
  fs.mkdirSync(UPLOADS_DIR, { recursive: true });
}

function shouldUseSsl(connectionString: string): boolean {
  const lower = connectionString.toLowerCase();
  if (lower.includes('sslmode=disable')) return false;
  if (
    lower.includes('sslmode=require') ||
    lower.includes('sslmode=verify-full') ||
    lower.includes('sslmode=verify-ca')
  ) {
    return true;
  }
  return !lower.includes('localhost') && !lower.includes('127.0.0.1');
}

function createPool(): pg.Pool {
  const connectionString = process.env.DATABASE_URL?.trim();
  if (!connectionString) {
    throw new Error(
      'DATABASE_URL environment variable is required to connect to Neon PostgreSQL.'
    );
  }
  const instance = new Pool({
    connectionString,
    ssl: shouldUseSsl(connectionString) ? { rejectUnauthorized: false } : undefined,
    max: 15,
    idleTimeoutMillis: 30000,
    connectionTimeoutMillis: 15000,
  });
  instance.on('error', (err) => {
    console.error('[PostgreSQL Pool Error]', err.message);
  });
  return instance;
}

export const pool: pg.Pool = createPool();

interface TxContext {
  client: pg.PoolClient;
  savepointDepth: number;
}

const txStorage = new AsyncLocalStorage<TxContext>();

function getQueryable(): pg.Pool | pg.PoolClient {
  return txStorage.getStore()?.client ?? pool;
}

export async function queryAll<T extends Record<string, unknown> = Record<string, unknown>>(
  sql: string,
  params: unknown[] = []
): Promise<T[]> {
  const res = await getQueryable().query<T>(sql, params);
  return res.rows;
}

export async function queryOne<T extends Record<string, unknown> = Record<string, unknown>>(
  sql: string,
  params: unknown[] = []
): Promise<T | undefined> {
  const res = await getQueryable().query<T>(sql, params);
  return res.rows[0];
}

export async function execute(
  sql: string,
  params: unknown[] = []
): Promise<{ rowCount: number; rows: Record<string, unknown>[] }> {
  const res = await getQueryable().query(sql, params);
  return { rowCount: res.rowCount ?? 0, rows: res.rows as Record<string, unknown>[] };
}

export async function withTransaction<T>(fn: () => Promise<T>): Promise<T> {
  const current = txStorage.getStore();
  if (current) {
    const nextDepth = current.savepointDepth + 1;
    const spName = `sp_${nextDepth}`;
    await current.client.query(`SAVEPOINT ${spName}`);
    try {
      const result = await txStorage.run(
        { client: current.client, savepointDepth: nextDepth },
        fn
      );
      await current.client.query(`RELEASE SAVEPOINT ${spName}`);
      return result;
    } catch (err) {
      try {
        await current.client.query(`ROLLBACK TO SAVEPOINT ${spName}`);
        await current.client.query(`RELEASE SAVEPOINT ${spName}`);
      } catch {
        // ignore rollback savepoint errors
      }
      throw err;
    }
  }

  const client = await pool.connect();
  try {
    await client.query('BEGIN');
    const result = await txStorage.run({ client, savepointDepth: 0 }, fn);
    await client.query('COMMIT');
    return result;
  } catch (err) {
    try {
      await client.query('ROLLBACK');
    } catch {
      // ignore rollback errors
    }
    throw err;
  } finally {
    client.release();
  }
}

export async function closeDatabase(): Promise<void> {
  await pool.end();
}

let initPromise: Promise<void> | null = null;

export async function initDatabase(): Promise<void> {
  if (initPromise) return initPromise;
  initPromise = (async () => {
    await applySchemaAndMigrations();
    await migrateLegacyFictionalCosmetics();
    const seededInitialUsers = await seedInitialData();
    await seedRanksRolesAndMusic(seededInitialUsers);
    await seedRichPlayerProfiles(seededInitialUsers);
    await seedV6CommunityEcosystem(seededInitialUsers);
  })().catch((err) => {
    initPromise = null;
    throw err;
  });
  return initPromise;
}

async function applySchemaAndMigrations(): Promise<void> {
  const existingTable = await pool.query<{ exists: boolean }>(
    `SELECT EXISTS (
       SELECT 1 FROM information_schema.tables
       WHERE table_schema = 'public' AND table_name = 'schema_migrations'
     ) AS exists`
  );
  if (existingTable.rows[0]?.exists) {
    const applied = await pool.query(
      `SELECT 1 FROM schema_migrations WHERE id = $1 LIMIT 1`,
      ['v7_neon_postgresql_initial']
    );
    if ((applied.rowCount ?? 0) > 0) {
      return;
    }
  }

  await pool.query(`
    CREATE TABLE IF NOT EXISTS schema_migrations (
      id TEXT PRIMARY KEY,
      applied_at TEXT NOT NULL
    );

    CREATE TABLE IF NOT EXISTS users (
      id TEXT PRIMARY KEY,
      steam_id64 TEXT UNIQUE,
      username TEXT NOT NULL,
      display_name TEXT NOT NULL,
      avatar_url TEXT NOT NULL DEFAULT '',
      banner_url TEXT,
      accent_color TEXT NOT NULL DEFAULT '#659BFF',
      avatar_frame TEXT NOT NULL DEFAULT 'default',
      role TEXT NOT NULL DEFAULT 'Player',
      level INTEGER NOT NULL DEFAULT 1,
      elo INTEGER NOT NULL DEFAULT 1000,
      division TEXT NOT NULL DEFAULT 'Silver Elite',
      nex_points INTEGER NOT NULL DEFAULT 0,
      vip_tier TEXT,
      discord_id TEXT UNIQUE,
      discord_username TEXT,
      privacy_profile_public INTEGER NOT NULL DEFAULT 1,
      last_seen_at TEXT NOT NULL,
      created_at TEXT NOT NULL,
      peak_elo INTEGER NOT NULL DEFAULT 1000,
      peak_rank_id TEXT,
      seasonal_elo INTEGER NOT NULL DEFAULT 1000,
      placement_matches_played INTEGER NOT NULL DEFAULT 0,
      season_wins INTEGER NOT NULL DEFAULT 0,
      season_losses INTEGER NOT NULL DEFAULT 0,
      bio TEXT NOT NULL DEFAULT '',
      social_links_json TEXT NOT NULL DEFAULT '{}',
      username_gradient TEXT NOT NULL DEFAULT 'none',
      username_color TEXT NOT NULL DEFAULT '#F5F7FA',
      profile_card_style TEXT NOT NULL DEFAULT 'obsidian-glass',
      featured_achievement_ids_json TEXT NOT NULL DEFAULT '[]',
      featured_cosmetic_ids_json TEXT NOT NULL DEFAULT '[]',
      featured_badges_json TEXT NOT NULL DEFAULT '[]',
      profile_bg_speed DOUBLE PRECISION NOT NULL DEFAULT 1.0,
      profile_glow_intensity DOUBLE PRECISION NOT NULL DEFAULT 1.0,
      notification_prefs_json TEXT NOT NULL DEFAULT '{}',
      dm_privacy TEXT NOT NULL DEFAULT 'everyone',
      friend_request_privacy TEXT NOT NULL DEFAULT 'everyone',
      presence_privacy TEXT NOT NULL DEFAULT 'everyone',
      quiet_mode INTEGER NOT NULL DEFAULT 0,
      notif_sound_enabled INTEGER NOT NULL DEFAULT 1,
      deleted_at TEXT
    );

    CREATE TABLE IF NOT EXISTS sessions (
      id TEXT PRIMARY KEY,
      user_id TEXT NOT NULL REFERENCES users(id) ON DELETE CASCADE,
      token_hash TEXT NOT NULL UNIQUE,
      expires_at TEXT NOT NULL,
      created_at TEXT NOT NULL
    );

    CREATE TABLE IF NOT EXISTS user_preferences (
      user_id TEXT PRIMARY KEY REFERENCES users(id) ON DELETE CASCADE,
      theme_id TEXT NOT NULL DEFAULT 'obsidian',
      language TEXT NOT NULL DEFAULT 'mn',
      bg_settings_json TEXT NOT NULL DEFAULT '{}'
    );

    CREATE TABLE IF NOT EXISTS servers (
      id TEXT PRIMARY KEY,
      name TEXT NOT NULL,
      mode TEXT NOT NULL,
      map TEXT NOT NULL,
      host TEXT NOT NULL,
      port INTEGER NOT NULL,
      region TEXT NOT NULL DEFAULT 'MN-UB',
      max_players INTEGER NOT NULL DEFAULT 10,
      players_online INTEGER NOT NULL DEFAULT 0,
      latency_ms INTEGER,
      status TEXT NOT NULL DEFAULT 'unverified',
      last_checked_at TEXT,
      query_error TEXT,
      is_private INTEGER NOT NULL DEFAULT 0,
      tickrate INTEGER NOT NULL DEFAULT 128,
      vac_secured INTEGER NOT NULL DEFAULT 1,
      created_at TEXT NOT NULL
    );

    CREATE TABLE IF NOT EXISTS server_snapshots (
      id TEXT PRIMARY KEY,
      server_id TEXT NOT NULL REFERENCES servers(id) ON DELETE CASCADE,
      players_online INTEGER NOT NULL,
      map TEXT NOT NULL,
      latency_ms INTEGER,
      status TEXT NOT NULL,
      recorded_at TEXT NOT NULL
    );

    CREATE TABLE IF NOT EXISTS favorite_servers (
      user_id TEXT NOT NULL REFERENCES users(id) ON DELETE CASCADE,
      server_id TEXT NOT NULL REFERENCES servers(id) ON DELETE CASCADE,
      created_at TEXT NOT NULL,
      PRIMARY KEY (user_id, server_id)
    );

    CREATE TABLE IF NOT EXISTS seasons (
      id TEXT PRIMARY KEY,
      name TEXT NOT NULL,
      name_mn TEXT NOT NULL,
      status TEXT NOT NULL,
      starts_at TEXT NOT NULL,
      ends_at TEXT NOT NULL
    );

    CREATE TABLE IF NOT EXISTS player_statistics (
      user_id TEXT PRIMARY KEY REFERENCES users(id) ON DELETE CASCADE,
      wins INTEGER NOT NULL DEFAULT 0,
      losses INTEGER NOT NULL DEFAULT 0,
      kills INTEGER NOT NULL DEFAULT 0,
      deaths INTEGER NOT NULL DEFAULT 0,
      headshots INTEGER NOT NULL DEFAULT 0,
      damage_dealt INTEGER NOT NULL DEFAULT 0,
      rounds_played INTEGER NOT NULL DEFAULT 0,
      playtime_hours DOUBLE PRECISION NOT NULL DEFAULT 0,
      weekly_elo_delta INTEGER NOT NULL DEFAULT 0,
      monthly_elo_delta INTEGER NOT NULL DEFAULT 0
    );

    CREATE TABLE IF NOT EXISTS matches (
      id TEXT PRIMARY KEY,
      server_id TEXT REFERENCES servers(id) ON DELETE SET NULL,
      season_id TEXT REFERENCES seasons(id) ON DELETE SET NULL,
      map TEXT NOT NULL,
      mode TEXT NOT NULL,
      score_ct INTEGER NOT NULL DEFAULT 0,
      score_t INTEGER NOT NULL DEFAULT 0,
      status TEXT NOT NULL DEFAULT 'completed',
      mvp_user_id TEXT REFERENCES users(id) ON DELETE SET NULL,
      started_at TEXT NOT NULL,
      ended_at TEXT
    );

    CREATE TABLE IF NOT EXISTS match_players (
      id TEXT PRIMARY KEY,
      match_id TEXT NOT NULL REFERENCES matches(id) ON DELETE CASCADE,
      user_id TEXT NOT NULL REFERENCES users(id) ON DELETE CASCADE,
      team TEXT NOT NULL,
      kills INTEGER NOT NULL DEFAULT 0,
      deaths INTEGER NOT NULL DEFAULT 0,
      assists INTEGER NOT NULL DEFAULT 0,
      adr DOUBLE PRECISION NOT NULL DEFAULT 0,
      hs_percent DOUBLE PRECISION NOT NULL DEFAULT 0,
      elo_delta INTEGER NOT NULL DEFAULT 0
    );

    CREATE TABLE IF NOT EXISTS cosmetics (
      id TEXT PRIMARY KEY,
      name TEXT NOT NULL,
      category TEXT NOT NULL,
      rarity TEXT NOT NULL,
      collection TEXT NOT NULL,
      weapon_type TEXT NOT NULL,
      primary_color TEXT NOT NULL,
      secondary_color TEXT NOT NULL,
      pattern_style TEXT NOT NULL,
      points_price INTEGER NOT NULL DEFAULT 0,
      duration_days INTEGER,
      description TEXT NOT NULL,
      description_mn TEXT NOT NULL,
      featured INTEGER NOT NULL DEFAULT 0,
      image_url TEXT,
      supports_3d INTEGER NOT NULL DEFAULT 1,
      source_id TEXT,
      weapon_name TEXT,
      rarity_color TEXT NOT NULL DEFAULT '#659BFF',
      wears_json TEXT NOT NULL DEFAULT '[]',
      collections_json TEXT NOT NULL DEFAULT '[]',
      min_float DOUBLE PRECISION,
      max_float DOUBLE PRECISION,
      stattrak_available INTEGER NOT NULL DEFAULT 0,
      souvenir_available INTEGER NOT NULL DEFAULT 0,
      source_name TEXT NOT NULL DEFAULT 'ByMykel CSGO-API',
      last_synced_at TEXT,
      image_status TEXT NOT NULL DEFAULT 'pending',
      image_width INTEGER,
      image_height INTEGER,
      image_content_type TEXT,
      image_checked_at TEXT,
      is_published INTEGER NOT NULL DEFAULT 1,
      is_enabled INTEGER NOT NULL DEFAULT 1
    );

    CREATE TABLE IF NOT EXISTS loadouts (
      id TEXT PRIMARY KEY,
      user_id TEXT NOT NULL REFERENCES users(id) ON DELETE CASCADE,
      side TEXT NOT NULL,
      slot TEXT NOT NULL,
      cosmetic_id TEXT NOT NULL REFERENCES cosmetics(id) ON DELETE CASCADE,
      wear_float DOUBLE PRECISION NOT NULL DEFAULT 0.035,
      pattern_seed INTEGER NOT NULL DEFAULT 412,
      stat_trak INTEGER NOT NULL DEFAULT 1,
      stat_trak_kills INTEGER NOT NULL DEFAULT 0,
      name_tag TEXT NOT NULL DEFAULT '',
      sticker_id TEXT,
      charm_id TEXT,
      updated_at TEXT NOT NULL,
      UNIQUE(user_id, side, slot)
    );

    CREATE TABLE IF NOT EXISTS saved_presets (
      id TEXT PRIMARY KEY,
      user_id TEXT NOT NULL REFERENCES users(id) ON DELETE CASCADE,
      name TEXT NOT NULL,
      config_json TEXT NOT NULL,
      share_code TEXT NOT NULL UNIQUE,
      created_at TEXT NOT NULL
    );

    CREATE TABLE IF NOT EXISTS user_entitlements (
      id TEXT PRIMARY KEY,
      user_id TEXT NOT NULL REFERENCES users(id) ON DELETE CASCADE,
      cosmetic_id TEXT NOT NULL REFERENCES cosmetics(id) ON DELETE CASCADE,
      source TEXT NOT NULL,
      gifted_by TEXT REFERENCES users(id) ON DELETE SET NULL,
      expires_at TEXT,
      created_at TEXT NOT NULL
    );

    CREATE TABLE IF NOT EXISTS wishlist_items (
      user_id TEXT NOT NULL REFERENCES users(id) ON DELETE CASCADE,
      cosmetic_id TEXT NOT NULL REFERENCES cosmetics(id) ON DELETE CASCADE,
      created_at TEXT NOT NULL,
      PRIMARY KEY (user_id, cosmetic_id)
    );

    CREATE TABLE IF NOT EXISTS reward_transactions (
      id TEXT PRIMARY KEY,
      user_id TEXT NOT NULL REFERENCES users(id) ON DELETE CASCADE,
      amount INTEGER NOT NULL,
      balance_after INTEGER NOT NULL,
      type TEXT NOT NULL,
      description TEXT NOT NULL,
      reference_id TEXT UNIQUE,
      created_at TEXT NOT NULL
    );

    CREATE TABLE IF NOT EXISTS challenges (
      id TEXT PRIMARY KEY,
      title TEXT NOT NULL,
      title_mn TEXT NOT NULL,
      description TEXT NOT NULL,
      description_mn TEXT NOT NULL,
      reward_points INTEGER NOT NULL,
      target_value INTEGER NOT NULL,
      period TEXT NOT NULL
    );

    CREATE TABLE IF NOT EXISTS user_challenges (
      user_id TEXT NOT NULL REFERENCES users(id) ON DELETE CASCADE,
      challenge_id TEXT NOT NULL REFERENCES challenges(id) ON DELETE CASCADE,
      progress_value INTEGER NOT NULL DEFAULT 0,
      claimed INTEGER NOT NULL DEFAULT 0,
      updated_at TEXT NOT NULL,
      PRIMARY KEY (user_id, challenge_id)
    );

    CREATE TABLE IF NOT EXISTS achievements (
      id TEXT PRIMARY KEY,
      title TEXT NOT NULL,
      title_mn TEXT NOT NULL,
      description TEXT NOT NULL,
      description_mn TEXT NOT NULL,
      reward_points INTEGER NOT NULL,
      rarity TEXT NOT NULL
    );

    CREATE TABLE IF NOT EXISTS user_achievements (
      user_id TEXT NOT NULL REFERENCES users(id) ON DELETE CASCADE,
      achievement_id TEXT NOT NULL REFERENCES achievements(id) ON DELETE CASCADE,
      unlocked_at TEXT NOT NULL,
      PRIMARY KEY (user_id, achievement_id)
    );

    CREATE TABLE IF NOT EXISTS clans (
      id TEXT PRIMARY KEY,
      name TEXT NOT NULL UNIQUE,
      tag TEXT NOT NULL UNIQUE,
      description TEXT NOT NULL DEFAULT '',
      accent_color TEXT NOT NULL DEFAULT '#659BFF',
      elo INTEGER NOT NULL DEFAULT 1200,
      wins INTEGER NOT NULL DEFAULT 0,
      losses INTEGER NOT NULL DEFAULT 0,
      owner_id TEXT NOT NULL REFERENCES users(id) ON DELETE CASCADE,
      created_at TEXT NOT NULL,
      banner_url TEXT,
      logo_url TEXT,
      recruiting INTEGER NOT NULL DEFAULT 1,
      min_elo_req INTEGER NOT NULL DEFAULT 0,
      discord_invite TEXT,
      updated_at TEXT
    );

    CREATE TABLE IF NOT EXISTS clan_members (
      clan_id TEXT NOT NULL REFERENCES clans(id) ON DELETE CASCADE,
      user_id TEXT NOT NULL UNIQUE REFERENCES users(id) ON DELETE CASCADE,
      role TEXT NOT NULL DEFAULT 'Member',
      joined_at TEXT NOT NULL,
      PRIMARY KEY (clan_id, user_id)
    );

    CREATE TABLE IF NOT EXISTS clan_invitations (
      id TEXT PRIMARY KEY,
      clan_id TEXT NOT NULL REFERENCES clans(id) ON DELETE CASCADE,
      user_id TEXT NOT NULL REFERENCES users(id) ON DELETE CASCADE,
      type TEXT NOT NULL DEFAULT 'application',
      status TEXT NOT NULL DEFAULT 'pending',
      created_at TEXT NOT NULL
    );

    CREATE TABLE IF NOT EXISTS clan_territories (
      id TEXT PRIMARY KEY,
      name TEXT NOT NULL,
      name_mn TEXT NOT NULL,
      region_code TEXT NOT NULL,
      x DOUBLE PRECISION NOT NULL,
      y DOUBLE PRECISION NOT NULL,
      points_per_day INTEGER NOT NULL,
      owner_clan_id TEXT REFERENCES clans(id) ON DELETE SET NULL,
      contested_by TEXT,
      next_match_at TEXT
    );

    CREATE TABLE IF NOT EXISTS clan_matches (
      id TEXT PRIMARY KEY,
      clan_a_id TEXT NOT NULL REFERENCES clans(id) ON DELETE CASCADE,
      clan_b_id TEXT NOT NULL REFERENCES clans(id) ON DELETE CASCADE,
      territory_id TEXT REFERENCES clan_territories(id) ON DELETE SET NULL,
      map TEXT NOT NULL,
      score_a INTEGER NOT NULL DEFAULT 0,
      score_b INTEGER NOT NULL DEFAULT 0,
      status TEXT NOT NULL,
      scheduled_at TEXT NOT NULL
    );

    CREATE TABLE IF NOT EXISTS friends (
      user_id TEXT NOT NULL REFERENCES users(id) ON DELETE CASCADE,
      friend_id TEXT NOT NULL REFERENCES users(id) ON DELETE CASCADE,
      status TEXT NOT NULL DEFAULT 'pending',
      created_at TEXT NOT NULL,
      is_favorite INTEGER NOT NULL DEFAULT 0,
      updated_at TEXT,
      PRIMARY KEY (user_id, friend_id)
    );

    CREATE TABLE IF NOT EXISTS community_reviews (
      id TEXT PRIMARY KEY,
      user_id TEXT NOT NULL REFERENCES users(id) ON DELETE CASCADE,
      rating INTEGER NOT NULL,
      body TEXT NOT NULL,
      created_at TEXT NOT NULL
    );

    CREATE TABLE IF NOT EXISTS articles (
      id TEXT PRIMARY KEY,
      title TEXT NOT NULL,
      title_mn TEXT NOT NULL,
      category TEXT NOT NULL,
      summary TEXT NOT NULL,
      summary_mn TEXT NOT NULL,
      content TEXT NOT NULL,
      author_name TEXT NOT NULL,
      published_at TEXT NOT NULL
    );

    CREATE TABLE IF NOT EXISTS events (
      id TEXT PRIMARY KEY,
      title TEXT NOT NULL,
      title_mn TEXT NOT NULL,
      type TEXT NOT NULL,
      starts_at TEXT NOT NULL,
      prize_pool TEXT NOT NULL,
      status TEXT NOT NULL,
      participants_count INTEGER NOT NULL DEFAULT 0
    );

    CREATE TABLE IF NOT EXISTS notifications (
      id TEXT PRIMARY KEY,
      user_id TEXT NOT NULL REFERENCES users(id) ON DELETE CASCADE,
      title TEXT NOT NULL,
      body TEXT NOT NULL,
      category TEXT NOT NULL,
      read INTEGER NOT NULL DEFAULT 0,
      created_at TEXT NOT NULL,
      action_url TEXT,
      actor_id TEXT,
      actor_name TEXT,
      actor_avatar TEXT,
      meta_json TEXT NOT NULL DEFAULT '{}'
    );

    CREATE TABLE IF NOT EXISTS moderation_actions (
      id TEXT PRIMARY KEY,
      target_name TEXT NOT NULL,
      steam_id64 TEXT,
      type TEXT NOT NULL,
      reason TEXT NOT NULL,
      duration_label TEXT NOT NULL,
      issued_by TEXT NOT NULL,
      active INTEGER NOT NULL DEFAULT 1,
      created_at TEXT NOT NULL,
      expires_at TEXT
    );

    CREATE TABLE IF NOT EXISTS reports (
      id TEXT PRIMARY KEY,
      reporter_id TEXT NOT NULL REFERENCES users(id) ON DELETE CASCADE,
      target_name TEXT NOT NULL,
      target_steam_id TEXT,
      reason TEXT NOT NULL,
      details TEXT NOT NULL,
      status TEXT NOT NULL DEFAULT 'open',
      created_at TEXT NOT NULL
    );

    CREATE TABLE IF NOT EXISTS appeals (
      id TEXT PRIMARY KEY,
      user_id TEXT NOT NULL REFERENCES users(id) ON DELETE CASCADE,
      moderation_id TEXT REFERENCES moderation_actions(id) ON DELETE SET NULL,
      statement TEXT NOT NULL,
      status TEXT NOT NULL DEFAULT 'pending',
      reviewer_note TEXT,
      created_at TEXT NOT NULL
    );

    CREATE TABLE IF NOT EXISTS tickets (
      id TEXT PRIMARY KEY,
      user_id TEXT NOT NULL REFERENCES users(id) ON DELETE CASCADE,
      subject TEXT NOT NULL,
      category TEXT NOT NULL,
      status TEXT NOT NULL DEFAULT 'open',
      priority TEXT NOT NULL DEFAULT 'normal',
      created_at TEXT NOT NULL,
      updated_at TEXT NOT NULL
    );

    CREATE TABLE IF NOT EXISTS ticket_messages (
      id TEXT PRIMARY KEY,
      ticket_id TEXT NOT NULL REFERENCES tickets(id) ON DELETE CASCADE,
      author_id TEXT NOT NULL REFERENCES users(id) ON DELETE CASCADE,
      body TEXT NOT NULL,
      created_at TEXT NOT NULL
    );

    CREATE TABLE IF NOT EXISTS reservations (
      id TEXT PRIMARY KEY,
      user_id TEXT NOT NULL REFERENCES users(id) ON DELETE CASCADE,
      server_name TEXT NOT NULL,
      mode TEXT NOT NULL,
      map TEXT NOT NULL,
      max_players INTEGER NOT NULL,
      region TEXT NOT NULL,
      access_pin TEXT NOT NULL,
      status TEXT NOT NULL,
      connect_address TEXT,
      provider_name TEXT NOT NULL,
      starts_at TEXT NOT NULL,
      ends_at TEXT NOT NULL,
      created_at TEXT NOT NULL
    );

    CREATE TABLE IF NOT EXISTS gift_codes (
      code TEXT PRIMARY KEY,
      points_amount INTEGER NOT NULL,
      cosmetic_id TEXT REFERENCES cosmetics(id) ON DELETE SET NULL,
      max_uses INTEGER NOT NULL DEFAULT 1,
      uses_count INTEGER NOT NULL DEFAULT 0,
      expires_at TEXT
    );

    CREATE TABLE IF NOT EXISTS audit_logs (
      id TEXT PRIMARY KEY,
      actor_id TEXT,
      actor_name TEXT NOT NULL,
      action TEXT NOT NULL,
      target TEXT NOT NULL,
      details TEXT NOT NULL,
      created_at TEXT NOT NULL
    );

    CREATE TABLE IF NOT EXISTS integration_events (
      event_id TEXT PRIMARY KEY,
      source_server TEXT NOT NULL,
      event_type TEXT NOT NULL,
      payload_hash TEXT NOT NULL,
      received_at TEXT NOT NULL
    );

    CREATE TABLE IF NOT EXISTS system_settings (
      key TEXT PRIMARY KEY,
      value TEXT NOT NULL,
      updated_at TEXT NOT NULL
    );

    CREATE TABLE IF NOT EXISTS ranks (
      id TEXT PRIMARY KEY,
      name TEXT NOT NULL,
      name_mn TEXT NOT NULL,
      min_elo INTEGER NOT NULL,
      color TEXT NOT NULL,
      secondary_color TEXT NOT NULL,
      glow_color TEXT NOT NULL,
      icon_key TEXT NOT NULL,
      custom_icon_url TEXT,
      tier_order INTEGER NOT NULL,
      animation_tier INTEGER NOT NULL DEFAULT 1
    );

    CREATE TABLE IF NOT EXISTS elo_history (
      id TEXT PRIMARY KEY,
      user_id TEXT NOT NULL REFERENCES users(id) ON DELETE CASCADE,
      match_id TEXT REFERENCES matches(id) ON DELETE SET NULL,
      elo_before INTEGER NOT NULL,
      elo_after INTEGER NOT NULL,
      delta INTEGER NOT NULL,
      rank_before_id TEXT,
      rank_after_id TEXT,
      reason TEXT NOT NULL,
      season_id TEXT,
      actor_id TEXT,
      created_at TEXT NOT NULL
    );

    CREATE TABLE IF NOT EXISTS custom_roles (
      id TEXT PRIMARY KEY,
      name TEXT NOT NULL UNIQUE,
      name_mn TEXT NOT NULL,
      slug TEXT NOT NULL UNIQUE,
      color TEXT NOT NULL,
      gradient_to TEXT,
      animated_gradient INTEGER NOT NULL DEFAULT 0,
      icon_key TEXT NOT NULL DEFAULT 'shield',
      custom_icon_url TEXT,
      priority INTEGER NOT NULL DEFAULT 10,
      permissions_json TEXT NOT NULL DEFAULT '[]',
      is_staff INTEGER NOT NULL DEFAULT 0,
      is_system INTEGER NOT NULL DEFAULT 0,
      created_at TEXT NOT NULL
    );

    CREATE TABLE IF NOT EXISTS user_roles (
      user_id TEXT NOT NULL REFERENCES users(id) ON DELETE CASCADE,
      role_id TEXT NOT NULL REFERENCES custom_roles(id) ON DELETE CASCADE,
      expires_at TEXT,
      assigned_by TEXT,
      assigned_at TEXT NOT NULL,
      PRIMARY KEY (user_id, role_id)
    );

    CREATE TABLE IF NOT EXISTS music_tracks (
      id TEXT PRIMARY KEY,
      title TEXT NOT NULL,
      artist TEXT NOT NULL,
      duration_sec DOUBLE PRECISION NOT NULL DEFAULT 64,
      audio_url TEXT NOT NULL,
      artwork_url TEXT,
      sort_order INTEGER NOT NULL DEFAULT 0,
      is_default INTEGER NOT NULL DEFAULT 1,
      created_at TEXT NOT NULL
    );

    CREATE TABLE IF NOT EXISTS user_music_sync (
      user_id TEXT PRIMARY KEY REFERENCES users(id) ON DELETE CASCADE,
      playlists_json TEXT NOT NULL DEFAULT '[]',
      settings_json TEXT NOT NULL DEFAULT '{}',
      updated_at TEXT NOT NULL
    );

    CREATE TABLE IF NOT EXISTS cosmetic_collections (
      id TEXT PRIMARY KEY,
      name TEXT NOT NULL,
      image_url TEXT,
      item_count INTEGER NOT NULL DEFAULT 0,
      last_synced_at TEXT
    );

    CREATE TABLE IF NOT EXISTS cosmetic_sync_logs (
      id TEXT PRIMARY KEY,
      mode TEXT NOT NULL,
      status TEXT NOT NULL,
      imported_count INTEGER NOT NULL DEFAULT 0,
      updated_count INTEGER NOT NULL DEFAULT 0,
      verified_images INTEGER NOT NULL DEFAULT 0,
      failed_images INTEGER NOT NULL DEFAULT 0,
      skipped_count INTEGER NOT NULL DEFAULT 0,
      errors_json TEXT NOT NULL DEFAULT '[]',
      started_at TEXT NOT NULL,
      finished_at TEXT
    );

    CREATE TABLE IF NOT EXISTS user_presence (
      user_id TEXT PRIMARY KEY REFERENCES users(id) ON DELETE CASCADE,
      status TEXT NOT NULL DEFAULT 'offline',
      manual_status TEXT NOT NULL DEFAULT 'auto',
      activity_text TEXT NOT NULL DEFAULT '',
      lobby_id TEXT,
      match_id TEXT,
      server_id TEXT,
      last_heartbeat_at TEXT NOT NULL,
      updated_at TEXT NOT NULL
    );

    CREATE TABLE IF NOT EXISTS user_blocks (
      blocker_id TEXT NOT NULL REFERENCES users(id) ON DELETE CASCADE,
      blocked_id TEXT NOT NULL REFERENCES users(id) ON DELETE CASCADE,
      created_at TEXT NOT NULL,
      PRIMARY KEY (blocker_id, blocked_id)
    );

    CREATE TABLE IF NOT EXISTS chat_channels (
      id TEXT PRIMARY KEY,
      slug TEXT NOT NULL UNIQUE,
      name TEXT NOT NULL,
      name_mn TEXT NOT NULL,
      description TEXT NOT NULL DEFAULT '',
      description_mn TEXT NOT NULL DEFAULT '',
      category TEXT NOT NULL DEFAULT 'community',
      scope_id TEXT,
      slow_mode_sec INTEGER NOT NULL DEFAULT 0,
      is_private INTEGER NOT NULL DEFAULT 0,
      is_archived INTEGER NOT NULL DEFAULT 0,
      sort_order INTEGER NOT NULL DEFAULT 0,
      created_by TEXT,
      created_at TEXT NOT NULL
    );

    CREATE TABLE IF NOT EXISTS channel_permissions (
      channel_id TEXT NOT NULL REFERENCES chat_channels(id) ON DELETE CASCADE,
      role_slug TEXT NOT NULL,
      can_read INTEGER NOT NULL DEFAULT 1,
      can_write INTEGER NOT NULL DEFAULT 1,
      can_attach INTEGER NOT NULL DEFAULT 1,
      can_pin INTEGER NOT NULL DEFAULT 0,
      can_moderate INTEGER NOT NULL DEFAULT 0,
      PRIMARY KEY (channel_id, role_slug)
    );

    CREATE TABLE IF NOT EXISTS chat_messages (
      id TEXT PRIMARY KEY,
      channel_id TEXT NOT NULL REFERENCES chat_channels(id) ON DELETE CASCADE,
      user_id TEXT NOT NULL REFERENCES users(id) ON DELETE CASCADE,
      reply_to_id TEXT,
      body TEXT NOT NULL,
      mentions_json TEXT NOT NULL DEFAULT '[]',
      edited_at TEXT,
      deleted_at TEXT,
      deleted_by TEXT,
      created_at TEXT NOT NULL
    );

    CREATE TABLE IF NOT EXISTS message_attachments (
      id TEXT PRIMARY KEY,
      uploader_id TEXT NOT NULL REFERENCES users(id) ON DELETE CASCADE,
      scope_type TEXT NOT NULL,
      scope_id TEXT NOT NULL,
      message_id TEXT,
      filename TEXT NOT NULL,
      mime_type TEXT NOT NULL,
      size_bytes INTEGER NOT NULL DEFAULT 0,
      url TEXT NOT NULL,
      created_at TEXT NOT NULL
    );

    CREATE TABLE IF NOT EXISTS message_reactions (
      message_id TEXT NOT NULL REFERENCES chat_messages(id) ON DELETE CASCADE,
      user_id TEXT NOT NULL REFERENCES users(id) ON DELETE CASCADE,
      emoji TEXT NOT NULL,
      created_at TEXT NOT NULL,
      PRIMARY KEY (message_id, user_id, emoji)
    );

    CREATE TABLE IF NOT EXISTS pinned_messages (
      channel_id TEXT NOT NULL REFERENCES chat_channels(id) ON DELETE CASCADE,
      message_id TEXT NOT NULL REFERENCES chat_messages(id) ON DELETE CASCADE,
      pinned_by TEXT NOT NULL REFERENCES users(id) ON DELETE CASCADE,
      pinned_at TEXT NOT NULL,
      PRIMARY KEY (channel_id, message_id)
    );

    CREATE TABLE IF NOT EXISTS message_read_states (
      channel_id TEXT NOT NULL REFERENCES chat_channels(id) ON DELETE CASCADE,
      user_id TEXT NOT NULL REFERENCES users(id) ON DELETE CASCADE,
      last_read_message_id TEXT,
      last_read_at TEXT NOT NULL,
      PRIMARY KEY (channel_id, user_id)
    );

    CREATE TABLE IF NOT EXISTS message_reports (
      id TEXT PRIMARY KEY,
      reporter_id TEXT NOT NULL REFERENCES users(id) ON DELETE CASCADE,
      target_user_id TEXT REFERENCES users(id) ON DELETE SET NULL,
      message_id TEXT,
      dm_id TEXT,
      reason TEXT NOT NULL,
      details TEXT NOT NULL DEFAULT '',
      status TEXT NOT NULL DEFAULT 'open',
      reviewed_by TEXT,
      created_at TEXT NOT NULL
    );

    CREATE TABLE IF NOT EXISTS chat_mutes (
      user_id TEXT PRIMARY KEY REFERENCES users(id) ON DELETE CASCADE,
      muted_by TEXT NOT NULL,
      reason TEXT NOT NULL,
      expires_at TEXT,
      created_at TEXT NOT NULL
    );

    CREATE TABLE IF NOT EXISTS conversations (
      id TEXT PRIMARY KEY,
      type TEXT NOT NULL DEFAULT 'dm',
      name TEXT,
      owner_id TEXT REFERENCES users(id) ON DELETE SET NULL,
      created_at TEXT NOT NULL,
      updated_at TEXT NOT NULL
    );

    CREATE TABLE IF NOT EXISTS conversation_members (
      conversation_id TEXT NOT NULL REFERENCES conversations(id) ON DELETE CASCADE,
      user_id TEXT NOT NULL REFERENCES users(id) ON DELETE CASCADE,
      status TEXT NOT NULL DEFAULT 'accepted',
      muted INTEGER NOT NULL DEFAULT 0,
      last_read_at TEXT,
      joined_at TEXT NOT NULL,
      PRIMARY KEY (conversation_id, user_id)
    );

    CREATE TABLE IF NOT EXISTS direct_messages (
      id TEXT PRIMARY KEY,
      conversation_id TEXT NOT NULL REFERENCES conversations(id) ON DELETE CASCADE,
      sender_id TEXT NOT NULL REFERENCES users(id) ON DELETE CASCADE,
      reply_to_id TEXT,
      body TEXT NOT NULL,
      attachment_ids_json TEXT NOT NULL DEFAULT '[]',
      edited_at TEXT,
      deleted_at TEXT,
      created_at TEXT NOT NULL
    );

    CREATE TABLE IF NOT EXISTS clan_announcements (
      id TEXT PRIMARY KEY,
      clan_id TEXT NOT NULL REFERENCES clans(id) ON DELETE CASCADE,
      author_id TEXT NOT NULL REFERENCES users(id) ON DELETE CASCADE,
      title TEXT NOT NULL,
      body TEXT NOT NULL,
      pinned INTEGER NOT NULL DEFAULT 0,
      created_at TEXT NOT NULL
    );

    CREATE TABLE IF NOT EXISTS parties (
      id TEXT PRIMARY KEY,
      leader_id TEXT NOT NULL REFERENCES users(id) ON DELETE CASCADE,
      mode TEXT NOT NULL DEFAULT 'Competitive 5v5',
      region TEXT NOT NULL DEFAULT 'MN-UB',
      privacy TEXT NOT NULL DEFAULT 'friends',
      max_size INTEGER NOT NULL DEFAULT 5,
      status TEXT NOT NULL DEFAULT 'idle',
      created_at TEXT NOT NULL,
      updated_at TEXT NOT NULL
    );

    CREATE TABLE IF NOT EXISTS party_members (
      party_id TEXT NOT NULL REFERENCES parties(id) ON DELETE CASCADE,
      user_id TEXT NOT NULL UNIQUE REFERENCES users(id) ON DELETE CASCADE,
      is_ready INTEGER NOT NULL DEFAULT 0,
      joined_at TEXT NOT NULL,
      PRIMARY KEY (party_id, user_id)
    );

    CREATE TABLE IF NOT EXISTS party_invitations (
      id TEXT PRIMARY KEY,
      party_id TEXT NOT NULL REFERENCES parties(id) ON DELETE CASCADE,
      inviter_id TEXT NOT NULL REFERENCES users(id) ON DELETE CASCADE,
      invitee_id TEXT NOT NULL REFERENCES users(id) ON DELETE CASCADE,
      status TEXT NOT NULL DEFAULT 'pending',
      expires_at TEXT NOT NULL,
      created_at TEXT NOT NULL
    );

    CREATE TABLE IF NOT EXISTS party_messages (
      id TEXT PRIMARY KEY,
      party_id TEXT NOT NULL REFERENCES parties(id) ON DELETE CASCADE,
      user_id TEXT NOT NULL REFERENCES users(id) ON DELETE CASCADE,
      body TEXT NOT NULL,
      created_at TEXT NOT NULL
    );

    CREATE TABLE IF NOT EXISTS matchmaking_queues (
      id TEXT PRIMARY KEY,
      slug TEXT NOT NULL UNIQUE,
      name TEXT NOT NULL,
      name_mn TEXT NOT NULL,
      mode TEXT NOT NULL,
      team_size INTEGER NOT NULL DEFAULT 5,
      max_players INTEGER NOT NULL DEFAULT 10,
      region TEXT NOT NULL DEFAULT 'MN-UB',
      min_elo INTEGER NOT NULL DEFAULT 0,
      is_enabled INTEGER NOT NULL DEFAULT 1
    );

    CREATE TABLE IF NOT EXISTS queue_entries (
      id TEXT PRIMARY KEY,
      queue_id TEXT NOT NULL REFERENCES matchmaking_queues(id) ON DELETE CASCADE,
      user_id TEXT NOT NULL UNIQUE REFERENCES users(id) ON DELETE CASCADE,
      party_id TEXT,
      elo_snapshot INTEGER NOT NULL DEFAULT 1000,
      region TEXT NOT NULL DEFAULT 'MN-UB',
      status TEXT NOT NULL DEFAULT 'queued',
      joined_at TEXT NOT NULL
    );

    CREATE TABLE IF NOT EXISTS match_lobbies (
      id TEXT PRIMARY KEY,
      queue_id TEXT,
      match_id TEXT,
      mode TEXT NOT NULL,
      region TEXT NOT NULL DEFAULT 'MN-UB',
      status TEXT NOT NULL DEFAULT 'accepting',
      map_pool_json TEXT NOT NULL DEFAULT '[]',
      selected_map TEXT,
      server_id TEXT REFERENCES servers(id) ON DELETE SET NULL,
      connect_address TEXT,
      accept_deadline_at TEXT,
      veto_deadline_at TEXT,
      spectator_delay_sec INTEGER NOT NULL DEFAULT 30,
      created_at TEXT NOT NULL,
      updated_at TEXT NOT NULL
    );

    CREATE TABLE IF NOT EXISTS match_lobby_players (
      lobby_id TEXT NOT NULL REFERENCES match_lobbies(id) ON DELETE CASCADE,
      user_id TEXT NOT NULL REFERENCES users(id) ON DELETE CASCADE,
      team TEXT NOT NULL,
      elo_at_start INTEGER NOT NULL DEFAULT 1000,
      accepted INTEGER NOT NULL DEFAULT 0,
      accepted_at TEXT,
      PRIMARY KEY (lobby_id, user_id)
    );

    CREATE TABLE IF NOT EXISTS map_votes (
      lobby_id TEXT NOT NULL REFERENCES match_lobbies(id) ON DELETE CASCADE,
      user_id TEXT NOT NULL REFERENCES users(id) ON DELETE CASCADE,
      map_name TEXT NOT NULL,
      action TEXT NOT NULL DEFAULT 'ban',
      created_at TEXT NOT NULL,
      PRIMARY KEY (lobby_id, user_id, map_name)
    );

    CREATE TABLE IF NOT EXISTS live_match_events (
      id TEXT PRIMARY KEY,
      match_id TEXT NOT NULL,
      round_number INTEGER NOT NULL DEFAULT 0,
      event_type TEXT NOT NULL,
      payload_json TEXT NOT NULL,
      source_server TEXT,
      created_at TEXT NOT NULL
    );

    CREATE TABLE IF NOT EXISTS tournaments (
      id TEXT PRIMARY KEY,
      title TEXT NOT NULL,
      title_mn TEXT NOT NULL,
      description TEXT NOT NULL DEFAULT '',
      description_mn TEXT NOT NULL DEFAULT '',
      format TEXT NOT NULL DEFAULT 'single_elim',
      team_size INTEGER NOT NULL DEFAULT 5,
      max_teams INTEGER NOT NULL DEFAULT 8,
      map_pool_json TEXT NOT NULL DEFAULT '[]',
      reward_points_pool INTEGER NOT NULL DEFAULT 0,
      reward_cosmetic_id TEXT REFERENCES cosmetics(id) ON DELETE SET NULL,
      status TEXT NOT NULL DEFAULT 'registration',
      banner_url TEXT,
      starts_at TEXT NOT NULL,
      checkin_opens_at TEXT,
      created_by TEXT,
      created_at TEXT NOT NULL
    );

    CREATE TABLE IF NOT EXISTS tournament_teams (
      id TEXT PRIMARY KEY,
      tournament_id TEXT NOT NULL REFERENCES tournaments(id) ON DELETE CASCADE,
      name TEXT NOT NULL,
      tag TEXT NOT NULL,
      captain_id TEXT NOT NULL REFERENCES users(id) ON DELETE CASCADE,
      clan_id TEXT REFERENCES clans(id) ON DELETE SET NULL,
      seed INTEGER NOT NULL DEFAULT 1,
      checked_in INTEGER NOT NULL DEFAULT 0,
      status TEXT NOT NULL DEFAULT 'registered',
      created_at TEXT NOT NULL
    );

    CREATE TABLE IF NOT EXISTS tournament_roster (
      team_id TEXT NOT NULL REFERENCES tournament_teams(id) ON DELETE CASCADE,
      user_id TEXT NOT NULL REFERENCES users(id) ON DELETE CASCADE,
      role TEXT NOT NULL DEFAULT 'starter',
      joined_at TEXT NOT NULL,
      PRIMARY KEY (team_id, user_id)
    );

    CREATE TABLE IF NOT EXISTS tournament_matches (
      id TEXT PRIMARY KEY,
      tournament_id TEXT NOT NULL REFERENCES tournaments(id) ON DELETE CASCADE,
      stage TEXT NOT NULL DEFAULT 'playoffs',
      bracket_group TEXT NOT NULL DEFAULT 'upper',
      round_num INTEGER NOT NULL DEFAULT 1,
      match_order INTEGER NOT NULL DEFAULT 1,
      team_a_id TEXT REFERENCES tournament_teams(id) ON DELETE SET NULL,
      team_b_id TEXT REFERENCES tournament_teams(id) ON DELETE SET NULL,
      score_a INTEGER NOT NULL DEFAULT 0,
      score_b INTEGER NOT NULL DEFAULT 0,
      winner_team_id TEXT REFERENCES tournament_teams(id) ON DELETE SET NULL,
      next_match_id TEXT,
      loser_next_match_id TEXT,
      map TEXT NOT NULL DEFAULT 'de_mirage',
      lobby_id TEXT,
      status TEXT NOT NULL DEFAULT 'pending',
      scheduled_at TEXT,
      completed_at TEXT
    );

    CREATE TABLE IF NOT EXISTS tournament_standings (
      tournament_id TEXT NOT NULL REFERENCES tournaments(id) ON DELETE CASCADE,
      team_id TEXT NOT NULL REFERENCES tournament_teams(id) ON DELETE CASCADE,
      played INTEGER NOT NULL DEFAULT 0,
      wins INTEGER NOT NULL DEFAULT 0,
      losses INTEGER NOT NULL DEFAULT 0,
      points INTEGER NOT NULL DEFAULT 0,
      round_diff INTEGER NOT NULL DEFAULT 0,
      PRIMARY KEY (tournament_id, team_id)
    );

    CREATE TABLE IF NOT EXISTS tournament_rewards (
      id TEXT PRIMARY KEY,
      tournament_id TEXT NOT NULL REFERENCES tournaments(id) ON DELETE CASCADE,
      team_id TEXT,
      user_id TEXT NOT NULL REFERENCES users(id) ON DELETE CASCADE,
      placement INTEGER NOT NULL,
      points_awarded INTEGER NOT NULL DEFAULT 0,
      cosmetic_id TEXT,
      distributed_at TEXT NOT NULL
    );

    CREATE TABLE IF NOT EXISTS discord_connections (
      user_id TEXT PRIMARY KEY REFERENCES users(id) ON DELETE CASCADE,
      discord_id TEXT UNIQUE,
      discord_username TEXT,
      avatar_hash TEXT,
      guild_member INTEGER NOT NULL DEFAULT 0,
      sync_rank INTEGER NOT NULL DEFAULT 1,
      sync_clan INTEGER NOT NULL DEFAULT 1,
      rich_presence_enabled INTEGER NOT NULL DEFAULT 0,
      connected_at TEXT NOT NULL,
      last_synced_at TEXT
    );

    CREATE TABLE IF NOT EXISTS discord_sync_rules (
      id TEXT PRIMARY KEY,
      rule_type TEXT NOT NULL,
      nexora_key TEXT NOT NULL,
      discord_role_name TEXT NOT NULL,
      discord_channel_label TEXT NOT NULL DEFAULT '',
      enabled INTEGER NOT NULL DEFAULT 1,
      updated_at TEXT NOT NULL
    );

    CREATE TABLE IF NOT EXISTS notification_preferences (
      user_id TEXT PRIMARY KEY REFERENCES users(id) ON DELETE CASCADE,
      prefs_json TEXT NOT NULL DEFAULT '{}',
      quiet_mode INTEGER NOT NULL DEFAULT 0,
      sound_enabled INTEGER NOT NULL DEFAULT 1,
      updated_at TEXT NOT NULL
    );

    CREATE TABLE IF NOT EXISTS profile_showcases (
      user_id TEXT PRIMARY KEY REFERENCES users(id) ON DELETE CASCADE,
      layout_json TEXT NOT NULL DEFAULT '[]',
      accent_color TEXT,
      card_style TEXT,
      updated_at TEXT NOT NULL
    );

    CREATE TABLE IF NOT EXISTS profile_showcase_modules (
      id TEXT PRIMARY KEY,
      user_id TEXT NOT NULL REFERENCES users(id) ON DELETE CASCADE,
      module_type TEXT NOT NULL,
      title TEXT NOT NULL DEFAULT '',
      config_json TEXT NOT NULL DEFAULT '{}',
      sort_order INTEGER NOT NULL DEFAULT 0,
      is_visible INTEGER NOT NULL DEFAULT 1,
      updated_at TEXT NOT NULL
    );

    CREATE TABLE IF NOT EXISTS realtime_events (
      seq SERIAL PRIMARY KEY,
      scope TEXT NOT NULL,
      event_type TEXT NOT NULL,
      payload_json TEXT NOT NULL,
      created_at TEXT NOT NULL
    );
  `);

  // Safe idempotent upgrades for any pre-existing partial schema
  await pool.query(`
    ALTER TABLE users ADD COLUMN IF NOT EXISTS peak_elo INTEGER NOT NULL DEFAULT 1000;
    ALTER TABLE users ADD COLUMN IF NOT EXISTS peak_rank_id TEXT;
    ALTER TABLE users ADD COLUMN IF NOT EXISTS seasonal_elo INTEGER NOT NULL DEFAULT 1000;
    ALTER TABLE users ADD COLUMN IF NOT EXISTS placement_matches_played INTEGER NOT NULL DEFAULT 0;
    ALTER TABLE users ADD COLUMN IF NOT EXISTS season_wins INTEGER NOT NULL DEFAULT 0;
    ALTER TABLE users ADD COLUMN IF NOT EXISTS season_losses INTEGER NOT NULL DEFAULT 0;
    ALTER TABLE users ADD COLUMN IF NOT EXISTS bio TEXT NOT NULL DEFAULT '';
    ALTER TABLE users ADD COLUMN IF NOT EXISTS social_links_json TEXT NOT NULL DEFAULT '{}';
    ALTER TABLE users ADD COLUMN IF NOT EXISTS username_gradient TEXT NOT NULL DEFAULT 'none';
    ALTER TABLE users ADD COLUMN IF NOT EXISTS username_color TEXT NOT NULL DEFAULT '#F5F7FA';
    ALTER TABLE users ADD COLUMN IF NOT EXISTS profile_card_style TEXT NOT NULL DEFAULT 'obsidian-glass';
    ALTER TABLE users ADD COLUMN IF NOT EXISTS featured_achievement_ids_json TEXT NOT NULL DEFAULT '[]';
    ALTER TABLE users ADD COLUMN IF NOT EXISTS featured_cosmetic_ids_json TEXT NOT NULL DEFAULT '[]';
    ALTER TABLE users ADD COLUMN IF NOT EXISTS featured_badges_json TEXT NOT NULL DEFAULT '[]';
    ALTER TABLE users ADD COLUMN IF NOT EXISTS profile_bg_speed DOUBLE PRECISION NOT NULL DEFAULT 1.0;
    ALTER TABLE users ADD COLUMN IF NOT EXISTS profile_glow_intensity DOUBLE PRECISION NOT NULL DEFAULT 1.0;
    ALTER TABLE users ADD COLUMN IF NOT EXISTS notification_prefs_json TEXT NOT NULL DEFAULT '{}';
    ALTER TABLE users ADD COLUMN IF NOT EXISTS dm_privacy TEXT NOT NULL DEFAULT 'everyone';
    ALTER TABLE users ADD COLUMN IF NOT EXISTS friend_request_privacy TEXT NOT NULL DEFAULT 'everyone';
    ALTER TABLE users ADD COLUMN IF NOT EXISTS presence_privacy TEXT NOT NULL DEFAULT 'everyone';
    ALTER TABLE users ADD COLUMN IF NOT EXISTS quiet_mode INTEGER NOT NULL DEFAULT 0;
    ALTER TABLE users ADD COLUMN IF NOT EXISTS notif_sound_enabled INTEGER NOT NULL DEFAULT 1;
    ALTER TABLE users ADD COLUMN IF NOT EXISTS deleted_at TEXT;

    ALTER TABLE friends ADD COLUMN IF NOT EXISTS is_favorite INTEGER NOT NULL DEFAULT 0;
    ALTER TABLE friends ADD COLUMN IF NOT EXISTS updated_at TEXT;

    ALTER TABLE clans ADD COLUMN IF NOT EXISTS banner_url TEXT;
    ALTER TABLE clans ADD COLUMN IF NOT EXISTS logo_url TEXT;
    ALTER TABLE clans ADD COLUMN IF NOT EXISTS recruiting INTEGER NOT NULL DEFAULT 1;
    ALTER TABLE clans ADD COLUMN IF NOT EXISTS min_elo_req INTEGER NOT NULL DEFAULT 0;
    ALTER TABLE clans ADD COLUMN IF NOT EXISTS discord_invite TEXT;
    ALTER TABLE clans ADD COLUMN IF NOT EXISTS updated_at TEXT;

    ALTER TABLE notifications ADD COLUMN IF NOT EXISTS action_url TEXT;
    ALTER TABLE notifications ADD COLUMN IF NOT EXISTS actor_id TEXT;
    ALTER TABLE notifications ADD COLUMN IF NOT EXISTS actor_name TEXT;
    ALTER TABLE notifications ADD COLUMN IF NOT EXISTS actor_avatar TEXT;
    ALTER TABLE notifications ADD COLUMN IF NOT EXISTS meta_json TEXT NOT NULL DEFAULT '{}';

    ALTER TABLE cosmetics ADD COLUMN IF NOT EXISTS source_id TEXT;
    ALTER TABLE cosmetics ADD COLUMN IF NOT EXISTS weapon_name TEXT;
    ALTER TABLE cosmetics ADD COLUMN IF NOT EXISTS rarity_color TEXT NOT NULL DEFAULT '#659BFF';
    ALTER TABLE cosmetics ADD COLUMN IF NOT EXISTS wears_json TEXT NOT NULL DEFAULT '[]';
    ALTER TABLE cosmetics ADD COLUMN IF NOT EXISTS collections_json TEXT NOT NULL DEFAULT '[]';
    ALTER TABLE cosmetics ADD COLUMN IF NOT EXISTS min_float DOUBLE PRECISION;
    ALTER TABLE cosmetics ADD COLUMN IF NOT EXISTS max_float DOUBLE PRECISION;
    ALTER TABLE cosmetics ADD COLUMN IF NOT EXISTS stattrak_available INTEGER NOT NULL DEFAULT 0;
    ALTER TABLE cosmetics ADD COLUMN IF NOT EXISTS souvenir_available INTEGER NOT NULL DEFAULT 0;
    ALTER TABLE cosmetics ADD COLUMN IF NOT EXISTS source_name TEXT NOT NULL DEFAULT 'ByMykel CSGO-API';
    ALTER TABLE cosmetics ADD COLUMN IF NOT EXISTS last_synced_at TEXT;
    ALTER TABLE cosmetics ADD COLUMN IF NOT EXISTS image_status TEXT NOT NULL DEFAULT 'pending';
    ALTER TABLE cosmetics ADD COLUMN IF NOT EXISTS image_width INTEGER;
    ALTER TABLE cosmetics ADD COLUMN IF NOT EXISTS image_height INTEGER;
    ALTER TABLE cosmetics ADD COLUMN IF NOT EXISTS image_content_type TEXT;
    ALTER TABLE cosmetics ADD COLUMN IF NOT EXISTS image_checked_at TEXT;
    ALTER TABLE cosmetics ADD COLUMN IF NOT EXISTS is_published INTEGER NOT NULL DEFAULT 1;
    ALTER TABLE cosmetics ADD COLUMN IF NOT EXISTS is_enabled INTEGER NOT NULL DEFAULT 1;
  `);

  await pool.query(`
    CREATE INDEX IF NOT EXISTS idx_servers_mode ON servers(mode);
    CREATE INDEX IF NOT EXISTS idx_snapshots_server ON server_snapshots(server_id, recorded_at);
    CREATE INDEX IF NOT EXISTS idx_ledger_user ON reward_transactions(user_id, created_at);
    CREATE INDEX IF NOT EXISTS idx_audit_created ON audit_logs(created_at);
    CREATE INDEX IF NOT EXISTS idx_elo_history_user ON elo_history(user_id, created_at);
    CREATE INDEX IF NOT EXISTS idx_ranks_order ON ranks(tier_order, min_elo);

    CREATE INDEX IF NOT EXISTS idx_cosmetics_pub_cat ON cosmetics(is_published, is_enabled, image_status, category);
    CREATE INDEX IF NOT EXISTS idx_cosmetics_pub_sort ON cosmetics(source_name, is_published, is_enabled, image_status, featured DESC, points_price DESC, name ASC);
    CREATE INDEX IF NOT EXISTS idx_cosmetics_pub_col ON cosmetics(source_name, is_published, is_enabled, image_status, collection);
    CREATE INDEX IF NOT EXISTS idx_cosmetics_rarity ON cosmetics(rarity);
    CREATE INDEX IF NOT EXISTS idx_cosmetics_collection ON cosmetics(collection);
    CREATE INDEX IF NOT EXISTS idx_cosmetics_name ON cosmetics(name);
    CREATE INDEX IF NOT EXISTS idx_cosmetics_featured ON cosmetics(featured, is_published);

    CREATE INDEX IF NOT EXISTS idx_chat_messages_chan_time ON chat_messages(channel_id, created_at DESC);
    CREATE INDEX IF NOT EXISTS idx_dm_conv_time ON direct_messages(conversation_id, created_at DESC);
    CREATE INDEX IF NOT EXISTS idx_conv_members_user ON conversation_members(user_id, status);
    CREATE INDEX IF NOT EXISTS idx_attachments_scope ON message_attachments(scope_type, scope_id);
    CREATE INDEX IF NOT EXISTS idx_notifications_user_read ON notifications(user_id, read, created_at DESC);
    CREATE INDEX IF NOT EXISTS idx_queue_entries_status ON queue_entries(queue_id, status, joined_at);
    CREATE INDEX IF NOT EXISTS idx_tournament_matches_tour ON tournament_matches(tournament_id, round_num, match_order);
    CREATE INDEX IF NOT EXISTS idx_realtime_events_seq ON realtime_events(seq);
    CREATE INDEX IF NOT EXISTS idx_showcase_user_order ON profile_showcase_modules(user_id, sort_order);
  `);

  await pool.query(
    `INSERT INTO schema_migrations (id, applied_at) VALUES ($1, $2) ON CONFLICT DO NOTHING`,
    ['v7_neon_postgresql_initial', new Date().toISOString()]
  );
}

export async function migrateLegacyFictionalCosmetics(): Promise<void> {
  await withTransaction(async () => {
    await execute(
      `DELETE FROM cosmetics
       WHERE (id LIKE 'cos_%' OR source_name = 'legacy_fictional_unpublished')
         AND id NOT IN (SELECT cosmetic_id FROM user_entitlements)
         AND id NOT IN (SELECT cosmetic_id FROM loadouts)
         AND id NOT IN (SELECT cosmetic_id FROM wishlist_items)`
    );

    await execute(
      `UPDATE cosmetics
       SET is_published = 0,
           is_enabled = 0,
           featured = 0,
           image_url = NULL,
           image_status = 'missing',
           source_name = 'legacy_fictional_unpublished'
       WHERE id LIKE 'cos_%'`
    );
  });
}

export async function applyAtomicPointsTransaction(params: {
  userId: string;
  amount: number;
  type: string;
  description: string;
  referenceId?: string;
}): Promise<{ ok: boolean; newBalance: number; error?: string }> {
  return withTransaction(async () => {
    if (params.referenceId) {
      const existing = await queryOne<{ id: string }>(
        'SELECT id FROM reward_transactions WHERE reference_id = $1',
        [params.referenceId]
      );
      if (existing) {
        const user = await queryOne<{ nex_points: number }>(
          'SELECT nex_points FROM users WHERE id = $1',
          [params.userId]
        );
        return {
          ok: false,
          newBalance: user?.nex_points ?? 0,
          error: 'Duplicate transaction reference',
        };
      }
    }

    const user = await queryOne<{ nex_points: number }>(
      'SELECT nex_points FROM users WHERE id = $1 FOR UPDATE',
      [params.userId]
    );
    if (!user) {
      return { ok: false, newBalance: 0, error: 'User not found' };
    }

    const nextBalance = user.nex_points + params.amount;
    if (nextBalance < 0) {
      return {
        ok: false,
        newBalance: user.nex_points,
        error: 'Insufficient NEX Points balance',
      };
    }

    await execute('UPDATE users SET nex_points = $1 WHERE id = $2', [
      nextBalance,
      params.userId,
    ]);
    await execute(
      `INSERT INTO reward_transactions (id, user_id, amount, balance_after, type, description, reference_id, created_at)
       VALUES ($1, $2, $3, $4, $5, $6, $7, $8)`,
      [
        crypto.randomUUID(),
        params.userId,
        params.amount,
        nextBalance,
        params.type,
        params.description,
        params.referenceId ?? null,
        new Date().toISOString(),
      ]
    );

    return { ok: true, newBalance: nextBalance };
  });
}

async function seedInitialData(): Promise<boolean> {
  const srvRow = await queryOne<{ c: number }>('SELECT COUNT(*)::int as c FROM servers');
  const usrRow = await queryOne<{ c: number }>('SELECT COUNT(*)::int as c FROM users');
  if ((srvRow?.c ?? 0) > 0 || (usrRow?.c ?? 0) > 0) {
    return false;
  }

  const now = new Date().toISOString();

  await withTransaction(async () => {
    await execute(
      `INSERT INTO seasons (id, name, name_mn, status, starts_at, ends_at)
       VALUES ($1, $2, $3, $4, $5, $6)
       ON CONFLICT (id) DO NOTHING`,
      [
        's1',
        'Season 1: Steppe Vanguard',
        '1-р улирал: Талын Тэргүүн',
        'active',
        '2026-10-01T00:00:00Z',
        '2026-12-31T23:59:59Z',
      ]
    );

    const sampleUsers = [
      {
        id: 'usr_bat',
        steam: '76561198000000101',
        username: 'temuujin_mn',
        display: 'Temuujin',
        role: 'Owner',
        level: 42,
        elo: 2480,
        division: 'Global Elite',
        points: 4200,
        vip: 'NEXORA Vanguard',
        wins: 148,
        losses: 62,
        kills: 4120,
        deaths: 2890,
        hs: 2140,
        dmg: 462000,
        rounds: 4920,
        hours: 612.5,
        wDelta: 112,
        mDelta: 340,
      },
      {
        id: 'usr_khuslen',
        steam: '76561198000000102',
        username: 'khuslen_awp',
        display: 'Khuslen',
        role: 'Administrator',
        level: 38,
        elo: 2315,
        division: 'Supreme Master',
        points: 3150,
        vip: 'NEXORA Vanguard',
        wins: 122,
        losses: 68,
        kills: 3560,
        deaths: 2610,
        hs: 1620,
        dmg: 388000,
        rounds: 4410,
        hours: 510.2,
        wDelta: 84,
        mDelta: 245,
      },
      {
        id: 'usr_bilguun',
        steam: '76561198000000103',
        username: 'bilguun_rifler',
        display: 'Bilguun',
        role: 'Senior Moderator',
        level: 31,
        elo: 2140,
        division: 'Legendary Eagle',
        points: 2400,
        vip: 'VIP Plus',
        wins: 96,
        losses: 59,
        kills: 2840,
        deaths: 2290,
        hs: 1580,
        dmg: 315000,
        rounds: 3650,
        hours: 398.0,
        wDelta: 62,
        mDelta: 190,
      },
      {
        id: 'usr_anand',
        steam: '76561198000000104',
        username: 'anand_igl',
        display: 'Anand',
        role: 'Moderator',
        level: 27,
        elo: 1985,
        division: 'Distinguished Master',
        points: 1850,
        vip: null,
        wins: 84,
        losses: 54,
        kills: 2150,
        deaths: 1880,
        hs: 1140,
        dmg: 251000,
        rounds: 3120,
        hours: 320.4,
        wDelta: 40,
        mDelta: 135,
      },
      {
        id: 'usr_saruul',
        steam: '76561198000000105',
        username: 'saruul_entry',
        display: 'Saruul',
        role: 'Helper',
        level: 24,
        elo: 1840,
        division: 'Master Guardian II',
        points: 1290,
        vip: 'VIP',
        wins: 72,
        losses: 51,
        kills: 1990,
        deaths: 1840,
        hs: 1095,
        dmg: 238000,
        rounds: 2890,
        hours: 275.8,
        wDelta: 28,
        mDelta: 105,
      },
      {
        id: 'usr_enkh',
        steam: '76561198000000106',
        username: 'enkhjin_surf',
        display: 'Enkhjin',
        role: 'Player',
        level: 21,
        elo: 1710,
        division: 'Master Guardian I',
        points: 960,
        vip: null,
        wins: 61,
        losses: 48,
        kills: 1680,
        deaths: 1590,
        hs: 860,
        dmg: 194000,
        rounds: 2420,
        hours: 230.1,
        wDelta: -14,
        mDelta: 74,
      },
    ];

    for (const u of sampleUsers) {
      await execute(
        `INSERT INTO users (id, steam_id64, username, display_name, avatar_url, accent_color, role, level, elo, peak_elo, seasonal_elo, division, placement_matches_played, nex_points, vip_tier, last_seen_at, created_at)
         VALUES ($1, $2, $3, $4, $5, $6, $7, $8, $9, $10, $11, $12, 5, $13, $14, $15, $16)`,
        [
          u.id,
          u.steam,
          u.username,
          u.display,
          '',
          '#659BFF',
          u.role,
          u.level,
          u.elo,
          u.elo,
          u.elo,
          u.division,
          u.points,
          u.vip,
          now,
          now,
        ]
      );
      await execute(
        `INSERT INTO player_statistics (user_id, wins, losses, kills, deaths, headshots, damage_dealt, rounds_played, playtime_hours, weekly_elo_delta, monthly_elo_delta)
         VALUES ($1, $2, $3, $4, $5, $6, $7, $8, $9, $10, $11)`,
        [
          u.id,
          u.wins,
          u.losses,
          u.kills,
          u.deaths,
          u.hs,
          u.dmg,
          u.rounds,
          u.hours,
          u.wDelta,
          u.mDelta,
        ]
      );
    }

    const servers = [
      ['srv_comp_1', 'NEXORA UB #1 | Competitive 5v5 [128T]', 'Competitive 5v5', 'de_mirage', '103.143.40.10', 27015, 'MN-UB', 10, 128, 0],
      ['srv_comp_2', 'NEXORA UB #2 | Competitive 5v5 [128T]', 'Competitive 5v5', 'de_inferno', '103.143.40.10', 27016, 'MN-UB', 10, 128, 0],
      ['srv_retake_1', 'NEXORA UB #3 | Tactical Retake [Instant]', 'Retake', 'de_ancient', '103.143.40.11', 27015, 'MN-UB', 10, 128, 0],
      ['srv_retake_2', 'NEXORA UB #4 | Pistols & Rifle Retake', 'Retake', 'de_anubis', '103.143.40.11', 27016, 'MN-UB', 10, 128, 0],
      ['srv_dm_1', 'NEXORA UB #5 | Headshot Only DM FFA', 'Deathmatch', 'de_dust2', '103.143.40.12', 27015, 'MN-UB', 18, 128, 0],
      ['srv_dm_2', 'NEXORA UB #6 | Warmup Multi-Weapon DM', 'Deathmatch', 'de_mirage', '103.143.40.12', 27016, 'MN-UB', 18, 128, 0],
      ['srv_casual_1', 'NEXORA UB #7 | Public Casual 10v10', 'Casual', 'de_nuke', '103.143.40.13', 27015, 'MN-UB', 20, 64, 0],
      ['srv_surf_1', 'NEXORA UB #8 | Tier 1-3 Surf Timer', 'Surf', 'surf_utopia_njv', '103.143.40.14', 27015, 'MN-UB', 24, 128, 0],
      ['srv_kz_1', 'NEXORA UB #9 | Movement & KZ Climb', 'KZ', 'kz_gull_v2', '103.143.40.14', 27016, 'MN-UB', 24, 128, 0],
      ['srv_move_1', 'NEXORA UB #10 | Bhop & Movement Arena', 'Movement', 'bhop_arcane', '103.143.40.14', 27017, 'MN-UB', 24, 128, 0],
      ['srv_duel_1', 'NEXORA UB #11 | 1v1 Multi-Arena Duel', 'Duel 1v1', 'am_must2', '103.143.40.15', 27015, 'MN-UB', 16, 128, 0],
      ['srv_priv_1', 'NEXORA Private Scrim Node #1', 'Private', 'de_overpass', '103.143.40.20', 27020, 'MN-UB', 10, 128, 1],
    ];

    for (const s of servers) {
      await execute(
        `INSERT INTO servers (id, name, mode, map, host, port, region, max_players, players_online, status, is_private, tickrate, vac_secured, created_at)
         VALUES ($1, $2, $3, $4, $5, $6, $7, $8, 0, 'unverified', $9, $10, 1, $11)`,
        [s[0], s[1], s[2], s[3], s[4], s[5], s[6], s[7], s[9], s[8], now]
      );
    }

    const clans = [
      ['clan_wolves', 'Steppe Wolves', 'WOLF', 'Улаанбаатарын шилдэг өрсөлдөөнт баг. Өдөр бүрийн scrim ба клан дайн.', '#659BFF', 1890, 34, 9, 'usr_bat'],
      ['clan_khaan', 'Khaan Esports', 'KHAN', 'Тактик, сахилга бат, өндөр түвшний багийн ажиллагаа.', '#F2CB7B', 1765, 29, 12, 'usr_khuslen'],
      ['clan_altai', 'Altai Vanguard', 'ALTA', 'Баруун бүсийн хурдтай дайралтын баг.', '#34D399', 1640, 21, 14, 'usr_bilguun'],
      ['clan_gobi', 'Gobi Mirage', 'GOBI', 'Говийн салхи шиг хурдан довтолгоо ба клач тоглолт.', '#F97316', 1520, 18, 16, 'usr_anand'],
    ];
    for (const c of clans) {
      await execute(
        `INSERT INTO clans (id, name, tag, description, accent_color, elo, wins, losses, owner_id, created_at)
         VALUES ($1, $2, $3, $4, $5, $6, $7, $8, $9, $10)`,
        [...c, now]
      );
    }

    const clanMembers: Array<[string, string, string]> = [
      ['clan_wolves', 'usr_bat', 'Leader'],
      ['clan_khaan', 'usr_khuslen', 'Leader'],
      ['clan_altai', 'usr_bilguun', 'Leader'],
      ['clan_gobi', 'usr_anand', 'Leader'],
      ['clan_wolves', 'usr_saruul', 'Officer'],
    ];
    for (const cm of clanMembers) {
      await execute(
        `INSERT INTO clan_members (clan_id, user_id, role, joined_at) VALUES ($1, $2, $3, $4)`,
        [cm[0], cm[1], cm[2], now]
      );
    }

    const territories = [
      ['ter_ub', 'Ulaanbaatar Citadel', 'Улаанбаатар Цайз', 'UB-01', 54, 42, 250, 'clan_wolves', 'KHAN', '2026-12-01T12:00:00Z'],
      ['ter_altai', 'Altai Peaks', 'Алтай Нуруу', 'AL-02', 18, 34, 180, 'clan_altai', null, null],
      ['ter_khangai', 'Khangai Ridge', 'Хангайн Хяр', 'KH-03', 38, 46, 200, 'clan_khaan', 'WOLF', '2026-12-02T14:00:00Z'],
      ['ter_gobi', 'Gobi Bastion', 'Говийн Боомт', 'GB-04', 56, 72, 190, 'clan_gobi', null, null],
      ['ter_khovsgol', 'Khovsgol Ice Spire', 'Хөвсгөл Мөсөн Оргил', 'KV-05', 34, 20, 210, 'clan_wolves', null, null],
      ['ter_dornod', 'Dornod Steppe', 'Дорнодын Тал', 'DN-06', 79, 44, 175, 'clan_khaan', 'GOBI', '2026-12-03T13:00:00Z'],
      ['ter_orkhon', 'Orkhon Valley', 'Орхоны Хөндий', 'OR-07', 46, 36, 220, null, 'WOLF vs ALTA', '2026-12-04T12:00:00Z'],
    ];
    for (const t of territories) {
      await execute(
        `INSERT INTO clan_territories (id, name, name_mn, region_code, x, y, points_per_day, owner_clan_id, contested_by, next_match_at)
         VALUES ($1, $2, $3, $4, $5, $6, $7, $8, $9, $10)`,
        t
      );
    }

    await execute(
      `INSERT INTO clan_matches (id, clan_a_id, clan_b_id, territory_id, map, score_a, score_b, status, scheduled_at)
       VALUES ($1, $2, $3, $4, $5, $6, $7, $8, $9)`,
      ['cm_1', 'clan_wolves', 'clan_khaan', 'ter_ub', 'de_mirage', 0, 0, 'scheduled', '2026-12-01T12:00:00Z']
    );
    await execute(
      `INSERT INTO clan_matches (id, clan_a_id, clan_b_id, territory_id, map, score_a, score_b, status, scheduled_at)
       VALUES ($1, $2, $3, $4, $5, $6, $7, $8, $9)`,
      ['cm_2', 'clan_altai', 'clan_gobi', 'ter_orkhon', 'de_inferno', 13, 9, 'completed', '2026-11-26T12:00:00Z']
    );

    const challenges = [
      ['ch_daily_1', 'Daily Warmup', 'Өдрийн бие халаалт', 'Complete 25 eliminations on any NEXORA Deathmatch server.', 'NEXORA Deathmatch сервер дээр 25 устгал хийнэ үү.', 120, 25, 'daily'],
      ['ch_daily_2', 'Clutch Protocol', 'Клач протокол', 'Win 3 retake rounds as CT or T.', 'Retake сервер дээр 3 үе хожно уу.', 150, 3, 'daily'],
      ['ch_weekly_1', 'Ulaanbaatar Marathon', 'Улаанбаатарын Марафон', 'Play 10 verified competitive matches this week.', 'Энэ 7 хоногт 10 өрсөлдөөнт тоглолт дуусгана уу.', 600, 10, 'weekly'],
      ['ch_season_1', 'Steppe Vanguard', 'Талын Тэргүүн', 'Reach 2000 ELO during Season 1.', '1-р улиралд 2000 ELO чансаанд хүрнэ үү.', 1500, 2000, 'seasonal'],
    ];
    for (const ch of challenges) {
      await execute(
        `INSERT INTO challenges (id, title, title_mn, description, description_mn, reward_points, target_value, period)
         VALUES ($1, $2, $3, $4, $5, $6, $7, $8)`,
        ch
      );
    }

    const achievements = [
      ['ach_first_blood', 'First Blood', 'Анхны цус', 'Link your Steam account and join your first NEXORA match.', 'Steam бүртгэлээ холбож анхны тоглолтод оролцох.', 100, 'Common'],
      ['ach_sharpshooter', 'Precision Tactician', 'Мэргэн буудагч', 'Maintain 55%+ headshot rate over 10 matches.', '10 тоглолт дараалан 55%+ толгойн онолттой тоглох.', 350, 'Rare'],
      ['ach_clan_war', 'Banner Bearer', 'Туг баригч', 'Participate in a scheduled Clan Territory War.', 'Кланы газар нутгийн дайнд оролцох.', 400, 'Epic'],
      ['ach_collector', 'Vault Curator', 'Цуглуулгын эзэн', 'Save 3 custom 3D cosmetic loadout presets.', '3 ширхэг 3D скин тохиргоо хадгалах.', 200, 'Uncommon'],
    ];
    for (const a of achievements) {
      await execute(
        `INSERT INTO achievements (id, title, title_mn, description, description_mn, reward_points, rarity)
         VALUES ($1, $2, $3, $4, $5, $6, $7)`,
        a
      );
    }

    const matches = [
      ['m_101', 'srv_comp_1', 's1', 'de_mirage', 'Competitive 5v5', 13, 10, 'completed', 'usr_bat', '2026-11-28T14:00:00Z', '2026-11-28T14:46:00Z'],
      ['m_102', 'srv_comp_2', 's1', 'de_inferno', 'Competitive 5v5', 11, 13, 'completed', 'usr_khuslen', '2026-11-28T16:15:00Z', '2026-11-28T17:04:00Z'],
      ['m_103', 'srv_retake_1', 's1', 'de_ancient', 'Retake', 8, 5, 'completed', 'usr_bilguun', '2026-11-29T09:00:00Z', '2026-11-29T09:18:00Z'],
    ];
    for (const m of matches) {
      await execute(
        `INSERT INTO matches (id, server_id, season_id, map, mode, score_ct, score_t, status, mvp_user_id, started_at, ended_at)
         VALUES ($1, $2, $3, $4, $5, $6, $7, $8, $9, $10, $11)`,
        m
      );
    }

    await execute(
      `INSERT INTO articles (id, title, title_mn, category, summary, summary_mn, content, author_name, published_at)
       VALUES ($1, $2, $3, $4, $5, $6, $7, $8, $9)`,
      [
        'art_1',
        'NEXORA CS2 Season 1: Steppe Vanguard Launch',
        'NEXORA CS2 1-р улирал: Талын Тэргүүн эхэллээ',
        'Announcement',
        'Competitive 128-tick Ulaanbaatar servers, Territory Clan Wars, and 3D Skin Studio are now live.',
        'Улаанбаатарын 128-тик өрсөлдөөнт серверүүд, Кланы газар нутгийн дайн болон 3D Скин студи ашиглалтад орлоо.',
        'Full details on Season 1 rating calibration, fair play rules, and weekly territory battles.',
        'Temuujin',
        now,
      ]
    );
    await execute(
      `INSERT INTO articles (id, title, title_mn, category, summary, summary_mn, content, author_name, published_at)
       VALUES ($1, $2, $3, $4, $5, $6, $7, $8, $9)`,
      [
        'art_2',
        'Patch 1.4: Source A2S Telemetry & Signed Game Server Events',
        'Шинэчлэлт 1.4: Бодит цагийн сервер телеметри ба Аюулгүй байдал',
        'Patch Notes',
        'Added HMAC-SHA256 signed server heartbeats, replay protection, and automated Surf/KZ timer integration.',
        'Тоглоомын серверийн гарын үсэгтэй холболт, A2S шууд шалгалт болон Surf/KZ цаг хэмжигч нэмэгдлээ.',
        'Technical breakdown of the server-to-server integration API.',
        'Khuslen',
        now,
      ]
    );

    await execute(
      `INSERT INTO events (id, title, title_mn, type, starts_at, prize_pool, status, participants_count)
       VALUES ($1, $2, $3, $4, $5, $6, $7, $8)`,
      ['ev_1', 'Ulaanbaatar Winter Open 5v5', 'Улаанбаатарын Өвлийн Нээлттэй Тэмцээн 5v5', 'Tournament', '2026-12-12T10:00:00Z', '15,000 NEX + Vanguard', 'upcoming', 16]
    );
    await execute(
      `INSERT INTO events (id, title, title_mn, type, starts_at, prize_pool, status, participants_count)
       VALUES ($1, $2, $3, $4, $5, $6, $7, $8)`,
      ['ev_2', 'Friday Night 1v1 Aim Cup', 'Баасан гарагийн 1v1 Буудлагын Цом', 'Duel Cup', '2026-12-05T12:00:00Z', '4,000 NEX', 'upcoming', 32]
    );

    await execute(
      `INSERT INTO gift_codes (code, points_amount, cosmetic_id, max_uses, uses_count, expires_at)
       VALUES ($1, $2, $3, $4, $5, $6)`,
      ['NEXORA-UB-2026', 500, null, 100, 0, '2026-12-31T23:59:59Z']
    );

    await execute(
      `INSERT INTO moderation_actions (id, target_name, steam_id64, type, reason, duration_label, issued_by, active, created_at, expires_at)
       VALUES ($1, $2, $3, $4, $5, $6, $7, $8, $9, $10)`,
      ['mod_1', 'SampleCheater01', '76561198000009991', 'ban', 'Verified Anti-Cheat Detection (Seed Record)', 'Permanent', 'Bilguun', 1, now, null]
    );
    await execute(
      `INSERT INTO moderation_actions (id, target_name, steam_id64, type, reason, duration_label, issued_by, active, created_at, expires_at)
       VALUES ($1, $2, $3, $4, $5, $6, $7, $8, $9, $10)`,
      ['mod_2', 'VoiceSpammer02', '76561198000009992', 'mute', 'Repeated voice channel disruption (Seed Record)', '24 Hours', 'Anand', 1, now, null]
    );
  });

  return true;
}

export const DEFAULT_RANKS_SEED = [
  ['rank_bronze_1', 'Bronze I', 'Хүрэл I', 0, '#B8734A', '#6E3E22', '#CD7F32', 'bronze_1', 1, 1],
  ['rank_bronze_2', 'Bronze II', 'Хүрэл II', 200, '#C47D52', '#7A4728', '#D98840', 'bronze_2', 2, 1],
  ['rank_bronze_3', 'Bronze III', 'Хүрэл III', 400, '#D1895C', '#88512E', '#E5964E', 'bronze_3', 3, 1],
  ['rank_silver_1', 'Silver I', 'Мөнгө I', 600, '#94A3B8', '#475569', '#CBD5E1', 'silver_1', 4, 1],
  ['rank_silver_2', 'Silver II', 'Мөнгө II', 800, '#A8B7CC', '#526176', '#E2E8F0', 'silver_2', 5, 1],
  ['rank_silver_3', 'Silver III', 'Мөнгө III', 1000, '#CBD5E1', '#64748B', '#F1F5F9', 'silver_3', 6, 1],
  ['rank_gold_1', 'Gold I', 'Алт I', 1200, '#D9A94E', '#855817', '#F2CB7B', 'gold_1', 7, 2],
  ['rank_gold_2', 'Gold II', 'Алт II', 1400, '#E6B85C', '#966318', '#F6D58E', 'gold_2', 8, 2],
  ['rank_gold_3', 'Gold III', 'Алт III', 1600, '#F2CB7B', '#A8701B', '#FDE68A', 'gold_3', 9, 2],
  ['rank_plat_1', 'Platinum I', 'Платинум I', 1800, '#38BDF8', '#0C4A6E', '#7DD3FC', 'plat_1', 10, 3],
  ['rank_plat_2', 'Platinum II', 'Платинум II', 2000, '#22D3EE', '#155E75', '#67E8F9', 'plat_2', 11, 3],
  ['rank_plat_3', 'Platinum III', 'Платинум III', 2200, '#60A5FA', '#1E3A8A', '#93C5FD', 'plat_3', 12, 3],
  ['rank_diamond_1', 'Diamond I', 'Алмаз I', 2400, '#818CF8', '#312E81', '#A5B4FC', 'diamond_1', 13, 4],
  ['rank_diamond_2', 'Diamond II', 'Алмаз II', 2600, '#659BFF', '#1E40AF', '#93C5FD', 'diamond_2', 14, 4],
  ['rank_diamond_3', 'Diamond III', 'Алмаз III', 2800, '#38BDF8', '#3B82F6', '#BAE6FD', 'diamond_3', 15, 4],
  ['rank_master', 'Master', 'Мастер', 3000, '#A855F7', '#4C1D95', '#C084FC', 'master', 16, 5],
  ['rank_grandmaster', 'Grandmaster', 'Их Мастер', 3400, '#EC4899', '#831843', '#F472B6', 'grandmaster', 17, 5],
  ['rank_elite', 'Elite', 'Элит', 3800, '#F43F5E', '#881337', '#FB7185', 'elite', 18, 5],
  ['rank_immortal', 'Immortal', 'Үхэшгүй', 4200, '#34D399', '#064E3B', '#6EE7B7', 'immortal', 19, 5],
  ['rank_nexora_legend', 'NEXORA Legend', 'NEXORA Домог', 5000, '#F2CB7B', '#8B5CF6', '#A855F7', 'nexora_legend', 20, 6],
] as const;

export const DEFAULT_MUSIC_TRACKS_SEED = [
  {
    id: 'trk_obsidian_horizon',
    title: 'Obsidian Horizon',
    artist: 'NEXORA Sound Lab',
    durationSec: 64,
    audioUrl: '/assets/audio/obsidian_horizon.mp3',
    artworkUrl: '/assets/audio/obsidian_horizon_cover.webp',
    sortOrder: 1,
  },
  {
    id: 'trk_steppe_nocturne',
    title: 'Steppe Nocturne',
    artist: 'NEXORA Sound Lab',
    durationSec: 64,
    audioUrl: '/assets/audio/steppe_nocturne.mp3',
    artworkUrl: '/assets/audio/steppe_nocturne_cover.webp',
    sortOrder: 2,
  },
  {
    id: 'trk_velvet_telemetry',
    title: 'Velvet Telemetry',
    artist: 'NEXORA Sound Lab',
    durationSec: 64,
    audioUrl: '/assets/audio/velvet_telemetry.mp3',
    artworkUrl: '/assets/audio/velvet_telemetry_cover.webp',
    sortOrder: 3,
  },
  {
    id: 'trk_silent_smoke',
    title: 'Silent Smoke',
    artist: 'NEXORA Sound Lab',
    durationSec: 64,
    audioUrl: '/assets/audio/silent_smoke.mp3',
    artworkUrl: '/assets/audio/silent_smoke_cover.webp',
    sortOrder: 4,
  },
] as const;

export async function seedDefaultMusicTracks(): Promise<void> {
  const now = new Date().toISOString();
  await withTransaction(async () => {
    for (const t of DEFAULT_MUSIC_TRACKS_SEED) {
      await execute(
        `INSERT INTO music_tracks (id, title, artist, duration_sec, audio_url, artwork_url, sort_order, is_default, created_at)
         VALUES ($1, $2, $3, $4, $5, $6, $7, 1, $8)
         ON CONFLICT (id) DO UPDATE SET
           title = EXCLUDED.title,
           artist = EXCLUDED.artist,
           duration_sec = EXCLUDED.duration_sec,
           audio_url = EXCLUDED.audio_url,
           artwork_url = EXCLUDED.artwork_url,
           sort_order = EXCLUDED.sort_order,
           is_default = 1`,
        [t.id, t.title, t.artist, t.durationSec, t.audioUrl, t.artworkUrl, t.sortOrder, now]
      );
    }
  });
}

export async function seedRanksRolesAndMusic(seededInitialUsers = false): Promise<void> {
  const now = new Date().toISOString();

  const rankCount = (await queryOne<{ c: number }>('SELECT COUNT(*)::int as c FROM ranks'))?.c ?? 0;
  if (rankCount === 0) {
    for (const r of DEFAULT_RANKS_SEED) {
      await execute(
        `INSERT INTO ranks (id, name, name_mn, min_elo, color, secondary_color, glow_color, icon_key, custom_icon_url, tier_order, animation_tier)
         VALUES ($1, $2, $3, $4, $5, $6, $7, $8, NULL, $9, $10)
         ON CONFLICT (id) DO NOTHING`,
        [...r]
      );
    }
  }

  const roleCount = (await queryOne<{ c: number }>('SELECT COUNT(*)::int as c FROM custom_roles'))?.c ?? 0;
  if (roleCount === 0) {
    const allAdminPerms = JSON.stringify([
      'can_admin_panel',
      'can_manage_ranks',
      'can_manage_roles',
      'can_manage_music',
      'can_adjust_elo',
      'can_moderate',
      'can_manage_servers',
      'can_publish_articles',
    ]);
    const managerPerms = JSON.stringify([
      'can_admin_panel',
      'can_manage_ranks',
      'can_manage_music',
      'can_adjust_elo',
      'can_moderate',
      'can_manage_servers',
      'can_publish_articles',
    ]);
    const modPerms = JSON.stringify(['can_admin_panel', 'can_moderate', 'can_publish_articles']);
    const helperPerms = JSON.stringify(['can_admin_panel']);

    const rolesSeed = [
      ['role_founder', 'Founder', 'Үүсгэн байгуулагч', 'founder', '#F2CB7B', '#8B5CF6', 1, 'crown', 100, allAdminPerms, 1, 1],
      ['role_owner', 'Owner', 'Эзэмшигч', 'owner', '#F2CB7B', '#F59E0B', 1, 'crown', 95, allAdminPerms, 1, 1],
      ['role_developer', 'Developer', 'Хөгжүүлэгч', 'developer', '#38BDF8', '#659BFF', 1, 'code', 90, allAdminPerms, 1, 1],
      ['role_manager', 'Manager', 'Менежер', 'manager', '#A855F7', '#EC4899', 0, 'sliders', 80, managerPerms, 1, 1],
      ['role_admin', 'Administrator', 'Администратор', 'administrator', '#F43F5E', '#FB7185', 0, 'shield', 70, managerPerms, 1, 1],
      ['role_mod', 'Moderator', 'Модератор', 'moderator', '#34D399', '#10B981', 0, 'gavel', 60, modPerms, 1, 1],
      ['role_helper', 'Helper', 'Туслах', 'helper', '#659BFF', '#38BDF8', 0, 'lifebuoy', 50, helperPerms, 1, 1],
      ['role_partner', 'Partner', 'Түнш', 'partner', '#22D3EE', '#818CF8', 1, 'handshake', 40, '[]', 0, 1],
      ['role_creator', 'Content Creator', 'Контент бүтээгч', 'content-creator', '#EC4899', '#F43F5E', 1, 'video', 35, '[]', 0, 1],
      ['role_verified', 'Verified Player', 'Баталгаажсан', 'verified-player', '#60A5FA', null, 0, 'badge_check', 30, '[]', 0, 1],
      ['role_vip', 'VIP', 'VIP Гишүүн', 'vip', '#F2CB7B', '#D97706', 1, 'gem', 25, '[]', 0, 1],
      ['role_member', 'Member', 'Гишүүн', 'member', '#94A3B8', null, 0, 'user', 10, '[]', 0, 1],
    ] as const;

    for (const r of rolesSeed) {
      await execute(
        `INSERT INTO custom_roles (id, name, name_mn, slug, color, gradient_to, animated_gradient, icon_key, priority, permissions_json, is_staff, is_system, created_at)
         VALUES ($1, $2, $3, $4, $5, $6, $7, $8, $9, $10, $11, $12, $13)
         ON CONFLICT (id) DO NOTHING`,
        [...r, now]
      );
    }

    const initialAssignments: Array<[string, string]> = [
      ['usr_bat', 'role_founder'],
      ['usr_bat', 'role_owner'],
      ['usr_bat', 'role_vip'],
      ['usr_khuslen', 'role_admin'],
      ['usr_khuslen', 'role_developer'],
      ['usr_bilguun', 'role_mod'],
      ['usr_anand', 'role_mod'],
      ['usr_saruul', 'role_helper'],
      ['usr_saruul', 'role_verified'],
      ['usr_enkh', 'role_member'],
    ];
    for (const [uid, rid] of initialAssignments) {
      await execute(
        `INSERT INTO user_roles (user_id, role_id, expires_at, assigned_by, assigned_at)
         SELECT $1, $2, NULL, 'system', $3
         WHERE EXISTS (SELECT 1 FROM users WHERE id = $1)
         ON CONFLICT (user_id, role_id) DO NOTHING`,
        [uid, rid, now]
      );
    }
  }

  const musicCount = (await queryOne<{ c: number }>('SELECT COUNT(*)::int as c FROM music_tracks'))?.c ?? 0;
  if (musicCount === 0) {
    await seedDefaultMusicTracks();
  }

  // Sync only rank labels/history for newly seeded sample users — NEVER overwrite existing users' ELO, roles, or profiles
  if (seededInitialUsers) {
    const allRanks = await queryAll<{ id: string; name: string; min_elo: number }>(
      'SELECT id, name, min_elo FROM ranks ORDER BY min_elo ASC'
    );
    if (allRanks.length > 0) {
      const users = await queryAll<{ id: string; elo: number }>('SELECT id, elo FROM users');
      for (const u of users) {
        let currentRank = allRanks[0];
        for (const rk of allRanks) {
          if (u.elo >= rk.min_elo) currentRank = rk;
        }
        await execute(
          `UPDATE users SET division = $1, peak_rank_id = $2 WHERE id = $3`,
          [currentRank.name, currentRank.id, u.id]
        );
      }
    }
  }
}

export async function seedRichPlayerProfiles(seededInitialUsers = false): Promise<void> {
  if (!seededInitialUsers) return;
  const now = new Date().toISOString();

  const seededProfiles: Array<{
    id: string;
    avatar: string;
    banner: string;
    frame: string;
    gradient: string;
    accent: string;
    bio: string;
    wins: number;
    losses: number;
  }> = [
    {
      id: 'usr_bat',
      avatar: '/assets/cs2/agent_ricksaw.webp',
      banner: '/assets/cs2/map_dust2_s2.webp',
      frame: 'golden-emperor',
      gradient: 'imperial-gold',
      accent: '#F2CB7B',
      bio: 'NEXORA Founder & Steppe Wolves IGL. 128-tick Ulaanbaatar competitive arena architect.',
      wins: 148,
      losses: 62,
    },
    {
      id: 'usr_khuslen',
      avatar: '/assets/cs2/agent_ava.webp',
      banner: '/assets/cs2/map_inferno.webp',
      frame: 'electric-blue',
      gradient: 'electric-cyan',
      accent: '#38BDF8',
      bio: 'Primary AWPer for Khaan Esports. Platform infrastructure & anti-cheat engineering.',
      wins: 122,
      losses: 68,
    },
    {
      id: 'usr_bilguun',
      avatar: '/assets/cs2/agent_miami_darryl.webp',
      banner: '/assets/cs2/map_anubis_canal.webp',
      frame: 'aurora',
      gradient: 'aurora-emerald',
      accent: '#34D399',
      bio: 'Entry rifler · Altai Vanguard captain · Senior Moderator.',
      wins: 96,
      losses: 59,
    },
    {
      id: 'usr_anand',
      avatar: '/assets/cs2/agent_rouchard.webp',
      banner: '/assets/cs2/map_overpass_s2.webp',
      frame: 'crimson-flame',
      gradient: 'crimson-ember',
      accent: '#F97316',
      bio: 'Gobi Mirage tactical caller & utility specialist.',
      wins: 84,
      losses: 54,
    },
    {
      id: 'usr_saruul',
      avatar: '/assets/cs2/agent_jamison.webp',
      banner: '/assets/cs2/map_nuke_s2.webp',
      frame: 'cyberpunk',
      gradient: 'cyber-magenta',
      accent: '#EC4899',
      bio: 'Steppe Wolves Officer · Community Helper.',
      wins: 72,
      losses: 51,
    },
    {
      id: 'usr_enkh',
      avatar: '/assets/cs2/agent_number_k.webp',
      banner: '/assets/cs2/map_nuke_s2.webp',
      frame: 'liquid-chrome',
      gradient: 'obsidian-silver',
      accent: '#7AA2FF',
      bio: 'Tier 1-3 Surf & KZ speedrunner.',
      wins: 61,
      losses: 48,
    },
  ];

  for (const sp of seededProfiles) {
    await execute(
      `UPDATE users SET
        avatar_url = CASE WHEN avatar_url = '' THEN $1 ELSE avatar_url END,
        banner_url = COALESCE(banner_url, $2),
        avatar_frame = CASE WHEN avatar_frame = 'default' THEN $3 ELSE avatar_frame END,
        username_gradient = CASE WHEN username_gradient = 'none' THEN $4 ELSE username_gradient END,
        accent_color = CASE WHEN accent_color = '#659BFF' THEN $5 ELSE accent_color END,
        bio = CASE WHEN bio = '' THEN $6 ELSE bio END,
        season_wins = CASE WHEN season_wins = 0 THEN $7 ELSE season_wins END,
        season_losses = CASE WHEN season_losses = 0 THEN $8 ELSE season_losses END
       WHERE id = $9`,
      [sp.avatar, sp.banner, sp.frame, sp.gradient, sp.accent, sp.bio, sp.wins, sp.losses, sp.id]
    );
  }

  const mpCount = (await queryOne<{ c: number }>('SELECT COUNT(*)::int as c FROM match_players'))?.c ?? 0;
  if (mpCount === 0) {
    const mpRows: Array<[string, string, string, string, number, number, number, number, number, number]> = [
      ['mp_1', 'm_101', 'usr_bat', 'CT', 27, 14, 5, 108.4, 59, 26],
      ['mp_2', 'm_101', 'usr_saruul', 'CT', 21, 16, 4, 86.2, 52, 22],
      ['mp_3', 'm_101', 'usr_khuslen', 'T', 24, 17, 3, 94.0, 46, -18],
      ['mp_4', 'm_101', 'usr_enkh', 'T', 16, 18, 6, 72.5, 50, -16],
      ['mp_5', 'm_102', 'usr_khuslen', 'T', 29, 15, 4, 114.2, 48, 25],
      ['mp_6', 'm_102', 'usr_anand', 'T', 20, 17, 7, 84.1, 55, 20],
      ['mp_7', 'm_102', 'usr_bat', 'CT', 23, 18, 4, 92.6, 56, -17],
      ['mp_8', 'm_102', 'usr_bilguun', 'CT', 19, 18, 5, 79.4, 58, -19],
      ['mp_9', 'm_103', 'usr_bilguun', 'CT', 18, 8, 2, 106.8, 64, 18],
      ['mp_10', 'm_103', 'usr_bat', 'CT', 15, 9, 4, 95.3, 60, 16],
      ['mp_11', 'm_103', 'usr_anand', 'T', 12, 11, 2, 78.9, 50, -14],
    ];
    for (const r of mpRows) {
      await execute(
        `INSERT INTO match_players (id, match_id, user_id, team, kills, deaths, assists, adr, hs_percent, elo_delta)
         VALUES ($1, $2, $3, $4, $5, $6, $7, $8, $9, $10)
         ON CONFLICT (id) DO NOTHING`,
        r
      );
    }

    const allRanks = await queryAll<{ id: string; min_elo: number }>(
      'SELECT id, min_elo FROM ranks ORDER BY min_elo ASC'
    );
    const findRankId = (elo: number) => {
      let rid = allRanks[0]?.id || null;
      for (const rk of allRanks) {
        if (elo >= rk.min_elo) rid = rk.id;
      }
      return rid;
    };

    const series: Array<{ uid: string; matchId: string | null; before: number; after: number; reason: string; ts: string }> = [
      { uid: 'usr_bat', matchId: null, before: 2340, after: 2395, reason: 'Placement calibration #5', ts: '2026-11-22T12:00:00Z' },
      { uid: 'usr_bat', matchId: null, before: 2395, after: 2425, reason: '5v5 Win · de_anubis (13:8)', ts: '2026-11-24T15:20:00Z' },
      { uid: 'usr_bat', matchId: null, before: 2425, after: 2455, reason: '5v5 Win · de_ancient (13:11)', ts: '2026-11-26T18:10:00Z' },
      { uid: 'usr_bat', matchId: 'm_101', before: 2455, after: 2481, reason: 'Match m_101 · de_mirage MVP (13:10)', ts: '2026-11-28T14:46:00Z' },
      { uid: 'usr_bat', matchId: 'm_102', before: 2481, after: 2464, reason: 'Match m_102 · de_inferno (11:13)', ts: '2026-11-28T17:04:00Z' },
      { uid: 'usr_bat', matchId: 'm_103', before: 2464, after: 2480, reason: 'Match m_103 · de_ancient (8:5)', ts: '2026-11-29T09:18:00Z' },
      { uid: 'usr_khuslen', matchId: null, before: 2245, after: 2280, reason: '5v5 Win · de_dust2 (13:7)', ts: '2026-11-25T13:00:00Z' },
      { uid: 'usr_khuslen', matchId: null, before: 2280, after: 2308, reason: '5v5 Win · de_nuke (13:9)', ts: '2026-11-27T17:30:00Z' },
      { uid: 'usr_khuslen', matchId: 'm_101', before: 2308, after: 2290, reason: 'Match m_101 · de_mirage (10:13)', ts: '2026-11-28T14:46:00Z' },
      { uid: 'usr_khuslen', matchId: 'm_102', before: 2290, after: 2315, reason: 'Match m_102 · de_inferno MVP (13:11)', ts: '2026-11-28T17:04:00Z' },
    ];
    for (const s of series) {
      await execute(
        `INSERT INTO elo_history (id, user_id, match_id, elo_before, elo_after, delta, rank_before_id, rank_after_id, reason, season_id, actor_id, created_at)
         VALUES ($1, $2, $3, $4, $5, $6, $7, $8, $9, 's1', 'system', $10)`,
        [
          crypto.randomUUID(),
          s.uid,
          s.matchId,
          s.before,
          s.after,
          s.after - s.before,
          findRankId(s.before),
          findRankId(s.after),
          s.reason,
          s.ts,
        ]
      );
    }
  }

  const uaCount = (await queryOne<{ c: number }>('SELECT COUNT(*)::int as c FROM user_achievements'))?.c ?? 0;
  if (uaCount === 0) {
    const uaSeeds: Array<[string, string]> = [
      ['usr_bat', 'ach_first_blood'],
      ['usr_bat', 'ach_sharpshooter'],
      ['usr_bat', 'ach_clan_war'],
      ['usr_bat', 'ach_collector'],
      ['usr_khuslen', 'ach_first_blood'],
      ['usr_khuslen', 'ach_clan_war'],
      ['usr_bilguun', 'ach_first_blood'],
      ['usr_bilguun', 'ach_sharpshooter'],
    ];
    for (const [uid, aid] of uaSeeds) {
      await execute(
        `INSERT INTO user_achievements (user_id, achievement_id, unlocked_at)
         VALUES ($1, $2, $3) ON CONFLICT DO NOTHING`,
        [uid, aid, now]
      );
    }
  }

  const frCount = (await queryOne<{ c: number }>('SELECT COUNT(*)::int as c FROM friends'))?.c ?? 0;
  if (frCount === 0) {
    const friendSeeds: Array<[string, string]> = [
      ['usr_bat', 'usr_khuslen'],
      ['usr_bat', 'usr_bilguun'],
      ['usr_bat', 'usr_saruul'],
      ['usr_khuslen', 'usr_bat'],
      ['usr_khuslen', 'usr_anand'],
    ];
    for (const [uid, fid] of friendSeeds) {
      await execute(
        `INSERT INTO friends (user_id, friend_id, status, created_at)
         VALUES ($1, $2, 'accepted', $3) ON CONFLICT DO NOTHING`,
        [uid, fid, now]
      );
    }
  }
}

export async function seedV6CommunityEcosystem(seededInitialUsers = false): Promise<void> {
  const now = new Date().toISOString();

  const defaultChannels: Array<[string, string, string, string, string, string, number, number, number]> = [
    ['ch_general', 'general', 'General', 'Ерөнхий', 'Main Ulaanbaatar CS2 community lounge', 'Улаанбаатарын CS2 нийгэмлэгийн ерөнхий суваг', 0, 0, 1],
    ['ch_cs2', 'cs2-discussion', 'CS2 Discussion', 'CS2 Хэлэлцүүлэг', 'Tactics, utility lineups, and patch meta', 'Тактик, гранатын цэг болон шинэчлэлтийн яриа', 0, 0, 2],
    ['ch_lft', 'looking-for-team', 'Looking for Team', 'Баг хайх (LFT)', 'Find 5v5 teammates, scrim partners, and clan tryouts', '5v5 хамтрагч, бэлтгэлийн баг болон клан хайх', 5, 0, 3],
    ['ch_matchmaking', 'matchmaking', 'Matchmaking', 'Тоглолт хайх', 'Coordinate Competitive 5v5 queues and map vetos', 'Өрсөлдөөнт 5v5 дараалал болон map сонголт', 3, 0, 4],
    ['ch_skins', 'skin-discussion', 'Skin Discussion', 'Скин & Лоадаут', 'Share 3D cosmetic presets, floats, and sticker crafts', '3D скин загвар, float болон стикер хуваалцах', 0, 0, 5],
    ['ch_clans', 'clan-recruitment', 'Clan Recruitment', 'Клан элсэлт', 'Recruit players or promote your competitive roster', 'Кланы элсэлт болон багийн зар сурталчилгаа', 10, 0, 6],
    ['ch_help', 'community-help', 'Community Help', 'Тусламж', 'Ask staff and veterans about servers, ELO, or settings', 'Сервер, ELO болон тохиргооны асуулт хариулт', 0, 0, 7],
    ['ch_announcements', 'announcements', 'Announcements', 'Зарлал', 'Official NEXORA platform updates and tournament bulletins', 'Албан ёсны NEXORA шинэчлэлт болон тэмцээний зар', 0, 0, 8],
    ['ch_suggestions', 'suggestions', 'Suggestions', 'Санал хүсэлт', 'Propose map rotations, server modes, and features', 'Шинэ газрын зураг, горим болон сайжруулалтын санал', 10, 0, 9],
    ['ch_offtopic', 'off-topic', 'Off Topic', 'Чөлөөт яриа', 'Hardware setups, peripherals, and chill chat', 'Тоног төхөөрөмж, перифери болон чөлөөт сэдэв', 0, 0, 10],
  ];

  for (const ch of defaultChannels) {
    await execute(
      `INSERT INTO chat_channels (id, slug, name, name_mn, description, description_mn, category, scope_id, slow_mode_sec, is_private, sort_order, created_by, created_at)
       VALUES ($1, $2, $3, $4, $5, $6, 'community', NULL, $7, $8, $9, 'system', $10)
       ON CONFLICT (id) DO NOTHING`,
      [ch[0], ch[1], ch[2], ch[3], ch[4], ch[5], ch[6], ch[7], ch[8], now]
    );
  }

  const chanPerms: Array<[string, string, number, number, number, number, number]> = [
    ['ch_announcements', 'everyone', 1, 0, 0, 0, 0],
    ['ch_announcements', 'moderator', 1, 1, 1, 1, 1],
    ['ch_announcements', 'administrator', 1, 1, 1, 1, 1],
  ];
  for (const p of chanPerms) {
    await execute(
      `INSERT INTO channel_permissions (channel_id, role_slug, can_read, can_write, can_attach, can_pin, can_moderate)
       VALUES ($1, $2, $3, $4, $5, $6, $7)
       ON CONFLICT (channel_id, role_slug) DO NOTHING`,
      p
    );
  }

  const clans = await queryAll<{ id: string; name: string; tag: string }>('SELECT id, name, tag FROM clans');
  for (const c of clans) {
    await execute(
      `INSERT INTO chat_channels (id, slug, name, name_mn, description, description_mn, category, scope_id, slow_mode_sec, is_private, sort_order, created_by, created_at)
       VALUES ($1, $2, $3, $4, $5, $6, 'clan', $7, 0, 1, 1, 'system', $8)
       ON CONFLICT (id) DO NOTHING`,
      [
        `ch_clan_${c.id}`,
        `clan-${c.id}`,
        `${c.tag} Headquarters`,
        `${c.tag} Төв суваг`,
        `Private tactical channel for [${c.tag}] ${c.name}`,
        `[${c.tag}] ${c.name} кланы дотоод суваг`,
        c.id,
        now,
      ]
    );
    await execute(
      `INSERT INTO chat_channels (id, slug, name, name_mn, description, description_mn, category, scope_id, slow_mode_sec, is_private, sort_order, created_by, created_at)
       VALUES ($1, $2, $3, $4, $5, $6, 'clan', $7, 0, 1, 2, 'system', $8)
       ON CONFLICT (id) DO NOTHING`,
      [
        `ch_clan_off_${c.id}`,
        `clan-officers-${c.id}`,
        `${c.tag} Officers`,
        `${c.tag} Офицерууд`,
        `Leadership channel for [${c.tag}] officers`,
        `[${c.tag}] ахлагч ба офицеруудын суваг`,
        c.id,
        now,
      ]
    );
  }

  const queues: Array<[string, string, string, string, string, number, number, string, number]> = [
    ['q_comp_5v5', 'competitive-5v5', 'Competitive 5v5', 'Өрсөлдөөнт 5v5', 'Competitive 5v5', 5, 10, 'MN-UB', 0],
    ['q_solo_5v5', 'solo-queue', 'Solo Queue 5v5', 'Ганцаарчилсан 5v5', 'Competitive 5v5', 5, 10, 'MN-UB', 0],
    ['q_duo_5v5', 'duo-queue', 'Duo Queue 5v5', 'Хос 5v5', 'Competitive 5v5', 5, 10, 'MN-UB', 0],
    ['q_5stack', 'five-stack', '5-Stack Party Queue', '5-хүний баг 5v5', 'Competitive 5v5', 5, 10, 'MN-UB', 0],
    ['q_unranked', 'community-unranked', 'Community Unranked 5v5', 'Энгийн 5v5', 'Retake', 5, 10, 'MN-UB', 0],
    ['q_clan_war', 'clan-match', 'Clan 5v5 Scrim', 'Кланы 5v5 Тулаан', 'Competitive 5v5', 5, 10, 'MN-UB', 0],
  ];
  for (const q of queues) {
    await execute(
      `INSERT INTO matchmaking_queues (id, slug, name, name_mn, mode, team_size, max_players, region, min_elo, is_enabled)
       VALUES ($1, $2, $3, $4, $5, $6, $7, $8, $9, 1)
       ON CONFLICT (id) DO NOTHING`,
      q
    );
  }

  const syncRules: Array<[string, string, string, string, string]> = [
    ['dsr_rank_legend', 'rank', 'rank_nexora_legend', 'NEXORA Legend', '#announcements'],
    ['dsr_rank_diamond', 'rank', 'rank_diamond_1', 'Diamond Tier', '#competitive-chat'],
    ['dsr_clan_sync', 'clan', 'clan_member', 'Verified Clan Member', '#clan-wars'],
    ['dsr_tourney', 'tournament', 'tournament_live', 'Tournament Contender', '#tournaments'],
  ];
  for (const sr of syncRules) {
    await execute(
      `INSERT INTO discord_sync_rules (id, rule_type, nexora_key, discord_role_name, discord_channel_label, enabled, updated_at)
       VALUES ($1, $2, $3, $4, $5, 1, $6)
       ON CONFLICT (id) DO NOTHING`,
      [...sr, now]
    );
  }

  const tourCount = (await queryOne<{ c: number }>('SELECT COUNT(*)::int as c FROM tournaments'))?.c ?? 0;
  if (tourCount === 0 && seededInitialUsers) {
    const mapPool = JSON.stringify([
      'de_mirage',
      'de_inferno',
      'de_dust2',
      'de_nuke',
      'de_overpass',
      'de_anubis',
      'de_ancient',
    ]);
    await execute(
      `INSERT INTO tournaments (id, title, title_mn, description, description_mn, format, team_size, max_teams, map_pool_json, reward_points_pool, status, banner_url, starts_at, checkin_opens_at, created_by, created_at)
       VALUES ($1, $2, $3, $4, $5, $6, $7, $8, $9, $10, $11, $12, $13, $14, 'usr_bat', $15)
       ON CONFLICT (id) DO NOTHING`,
      [
        'tour_ub_winter',
        'Ulaanbaatar Winter Open 5v5',
        'Улаанбаатарын Өвлийн Нээлттэй Тэмцээн 5v5',
        'Official Season 1 8-team single-elimination bracket on 128-tick Ulaanbaatar servers. Free entry with deterministic NEX Points & cosmetic rewards.',
        '1-р улирлын албан ёсны 8 багийн хасагдах шатны тэмцээн. Үнэ төлбөргүй бүртгэл ба NEX онооны шагналтай.',
        'single_elim',
        5,
        8,
        mapPool,
        15000,
        'registration',
        '/assets/cs2/map_inferno.webp',
        '2026-12-12T10:00:00Z',
        '2026-12-12T09:00:00Z',
        now,
      ]
    );

    const teams: Array<[string, string, string, string, string | null, number]> = [
      ['tt_wolves', 'Steppe Wolves', 'WOLF', 'usr_bat', 'clan_wolves', 1],
      ['tt_khaan', 'Khaan Esports', 'KHAN', 'usr_khuslen', 'clan_khaan', 2],
      ['tt_altai', 'Altai Vanguard', 'ALTA', 'usr_bilguun', 'clan_altai', 3],
      ['tt_gobi', 'Gobi Mirage', 'GOBI', 'usr_anand', 'clan_gobi', 4],
    ];
    for (const tm of teams) {
      await execute(
        `INSERT INTO tournament_teams (id, tournament_id, name, tag, captain_id, clan_id, seed, checked_in, status, created_at)
         VALUES ($1, 'tour_ub_winter', $2, $3, $4, $5, $6, 1, 'checked_in', $7)
         ON CONFLICT (id) DO NOTHING`,
        [tm[0], tm[1], tm[2], tm[3], tm[4], tm[5], now]
      );
      await execute(
        `INSERT INTO tournament_roster (team_id, user_id, role, joined_at)
         VALUES ($1, $2, 'captain', $3)
         ON CONFLICT (team_id, user_id) DO NOTHING`,
        [tm[0], tm[3], now]
      );
    }

    await execute(
      `INSERT INTO tournament_matches (id, tournament_id, stage, bracket_group, round_num, match_order, team_a_id, team_b_id, score_a, score_b, next_match_id, map, status, scheduled_at)
       VALUES ($1, 'tour_ub_winter', 'playoffs', 'upper', 2, 1, NULL, NULL, 0, 0, NULL, 'de_mirage', 'pending', '2026-12-12T13:00:00Z')
       ON CONFLICT (id) DO NOTHING`,
      ['tm_ub_f1']
    );
    await execute(
      `INSERT INTO tournament_matches (id, tournament_id, stage, bracket_group, round_num, match_order, team_a_id, team_b_id, score_a, score_b, next_match_id, map, status, scheduled_at)
       VALUES ($1, 'tour_ub_winter', 'playoffs', 'upper', 1, 1, 'tt_wolves', 'tt_gobi', 0, 0, 'tm_ub_f1', 'de_dust2', 'ready', '2026-12-12T10:30:00Z')
       ON CONFLICT (id) DO NOTHING`,
      ['tm_ub_sf1']
    );
    await execute(
      `INSERT INTO tournament_matches (id, tournament_id, stage, bracket_group, round_num, match_order, team_a_id, team_b_id, score_a, score_b, next_match_id, map, status, scheduled_at)
       VALUES ($1, 'tour_ub_winter', 'playoffs', 'upper', 1, 2, 'tt_khaan', 'tt_altai', 0, 0, 'tm_ub_f1', 'de_inferno', 'ready', '2026-12-12T11:30:00Z')
       ON CONFLICT (id) DO NOTHING`,
      ['tm_ub_sf2']
    );
  }

  const allUsers = await queryAll<{ id: string }>('SELECT id FROM users');
  for (const u of allUsers) {
    await execute(
      `INSERT INTO user_presence (user_id, status, manual_status, activity_text, last_heartbeat_at, updated_at)
       VALUES ($1, 'offline', 'auto', '', $2, $3)
       ON CONFLICT (user_id) DO NOTHING`,
      [u.id, now, now]
    );
  }

  const usersWithShowcase = new Set(
    (await queryAll<{ user_id: string }>('SELECT DISTINCT user_id FROM profile_showcase_modules')).map(
      (r) => r.user_id
    )
  );
  const defaultModules: Array<[string, string]> = [
    ['bio_social', 'Bio & Links'],
    ['rank_showcase', 'Rank & ELO Curve'],
    ['featured_cosmetics', 'Featured CS2 Loadout'],
    ['achievements', 'Achievements & Badges'],
    ['recent_matches', 'Recent Verified Matches'],
    ['clan_banner', 'Clan & Squad'],
    ['stats_summary', 'Career Combat Stats'],
  ];
  for (const u of allUsers) {
    if (!usersWithShowcase.has(u.id)) {
      for (let idx = 0; idx < defaultModules.length; idx++) {
        const [mType, title] = defaultModules[idx];
        await execute(
          `INSERT INTO profile_showcase_modules (id, user_id, module_type, title, config_json, sort_order, is_visible, updated_at)
           VALUES ($1, $2, $3, $4, '{}', $5, 1, $6)
           ON CONFLICT (id) DO NOTHING`,
          [`mod_${u.id}_${mType}`, u.id, mType, title, idx, now]
        );
      }
    }
  }
}
