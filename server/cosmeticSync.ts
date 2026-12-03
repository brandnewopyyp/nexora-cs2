import crypto from 'node:crypto';
import net from 'node:net';
import { db } from './db.ts';
import type { CosmeticAdminReport, CosmeticCategory, CosmeticItem } from '../src/types/nexora.ts';

export const ALLOWED_COSMETIC_IMAGE_HOSTS = new Set([
  'community.akamai.steamstatic.com',
  'community.cloudflare.steamstatic.com',
  'community.fastly.steamstatic.com',
  'cdn.steamstatic.com',
  'cdn.akamai.steamstatic.com',
  'steamcdn-a.akamaihd.net',
  'raw.githubusercontent.com',
  'avatars.steamstatic.com',
]);

const PRIMARY_BYMYKEL_BASE = 'https://raw.githubusercontent.com/ByMykel/CSGO-API/main/public/api/en';
const FALLBACK_BYMYKEL_BASE = 'https://bymykel.github.io/CSGO-API/api/en';

const SUPPORTED_CATEGORIES = new Set<CosmeticCategory>([
  'Rifles',
  'Pistols',
  'SMGs',
  'Heavy',
  'Knives',
  'Gloves',
  'Agents',
  'Stickers',
  'Charms',
  'Music Kits',
  'Graffiti',
  'Patches',
  'Collections',
]);

const FEATURED_ITEM_NAMES = [
  '★ Karambit | Doppler',
  'AWP | Dragon Lore',
  'AK-47 | Vulcan',
  '★ Butterfly Knife | Fade',
  "★ Sport Gloves | Pandora's Box",
  'M4A1-S | Printstream',
  'AK-47 | Asiimov',
];

let syncInProgress = false;
let validationInProgress = false;
let schedulerStarted = false;
let catalogCacheVersion = 1;

export function getCosmeticCatalogCacheVersion(): number {
  return catalogCacheVersion;
}

export function invalidateCosmeticCatalogCache(): void {
  catalogCacheVersion += 1;
}

export function isCosmeticSyncRunning(): boolean {
  return syncInProgress;
}

export function isCosmeticValidationRunning(): boolean {
  return validationInProgress;
}

export function isAllowedCosmeticAssetUrl(rawUrl: string | null | undefined): boolean {
  if (!rawUrl || typeof rawUrl !== 'string') return false;
  const trimmed = rawUrl.trim();
  if (trimmed.length < 12 || trimmed.length > 2048) return false;

  let parsed: URL;
  try {
    parsed = new URL(trimmed);
  } catch {
    return false;
  }

  if (parsed.protocol !== 'https:') return false;
  if (parsed.username || parsed.password) return false;
  if (!parsed.pathname || parsed.pathname === '/') return false;

  const host = parsed.hostname.toLowerCase();
  if (host === 'localhost' || host.endsWith('.local') || net.isIP(host) !== 0) {
    return false;
  }

  return ALLOWED_COSMETIC_IMAGE_HOSTS.has(host);
}

export function inspectImageBuffer(buf: Buffer): {
  valid: boolean;
  format?: 'png' | 'jpeg' | 'webp' | 'gif';
  width?: number;
  height?: number;
} {
  if (!buf || buf.length < 16) return { valid: false };

  // PNG: 89 50 4E 47 0D 0A 1A 0A + IHDR
  if (
    buf.length >= 24 &&
    buf[0] === 0x89 &&
    buf[1] === 0x50 &&
    buf[2] === 0x4e &&
    buf[3] === 0x47 &&
    buf[4] === 0x0d &&
    buf[5] === 0x0a &&
    buf[6] === 0x1a &&
    buf[7] === 0x0a &&
    buf.toString('ascii', 12, 16) === 'IHDR'
  ) {
    const width = buf.readUInt32BE(16);
    const height = buf.readUInt32BE(20);
    if (width > 0 && height > 0 && width <= 16384 && height <= 16384) {
      return { valid: true, format: 'png', width, height };
    }
    return { valid: false };
  }

  // GIF: GIF87a / GIF89a
  if (buf.length >= 10 && (buf.toString('ascii', 0, 6) === 'GIF87a' || buf.toString('ascii', 0, 6) === 'GIF89a')) {
    const width = buf.readUInt16LE(6);
    const height = buf.readUInt16LE(8);
    if (width > 0 && height > 0) {
      return { valid: true, format: 'gif', width, height };
    }
    return { valid: false };
  }

  // WEBP: RIFF....WEBP
  if (buf.length >= 30 && buf.toString('ascii', 0, 4) === 'RIFF' && buf.toString('ascii', 8, 12) === 'WEBP') {
    const chunk = buf.toString('ascii', 12, 16);
    if (chunk === 'VP8X' && buf.length >= 30) {
      const width = 1 + (buf[24] | (buf[25] << 8) | (buf[26] << 16));
      const height = 1 + (buf[27] | (buf[28] << 8) | (buf[29] << 16));
      if (width > 0 && height > 0) return { valid: true, format: 'webp', width, height };
    } else if (chunk === 'VP8 ' && buf.length >= 30) {
      const width = buf.readUInt16LE(26) & 0x3fff;
      const height = buf.readUInt16LE(28) & 0x3fff;
      if (width > 0 && height > 0) return { valid: true, format: 'webp', width, height };
    } else if (chunk === 'VP8L' && buf.length >= 25) {
      const bits = buf.readUInt32LE(21);
      const width = (bits & 0x3fff) + 1;
      const height = ((bits >> 14) & 0x3fff) + 1;
      if (width > 0 && height > 0) return { valid: true, format: 'webp', width, height };
    }
    return { valid: false };
  }

  // JPEG: FF D8 ... SOFn
  if (buf[0] === 0xff && buf[1] === 0xd8) {
    let offset = 2;
    while (offset + 8 < buf.length) {
      if (buf[offset] !== 0xff) {
        offset += 1;
        continue;
      }
      const marker = buf[offset + 1];
      if (marker === 0xd8 || marker === 0xd9 || marker === 0x01 || (marker >= 0xd0 && marker <= 0xd7)) {
        offset += 2;
        continue;
      }
      if (offset + 4 > buf.length) break;
      const segLen = buf.readUInt16BE(offset + 2);
      if (
        (marker >= 0xc0 && marker <= 0xc3) ||
        (marker >= 0xc5 && marker <= 0xc7) ||
        (marker >= 0xc9 && marker <= 0xcb) ||
        (marker >= 0xcd && marker <= 0xcf)
      ) {
        if (offset + 9 <= buf.length) {
          const height = buf.readUInt16BE(offset + 5);
          const width = buf.readUInt16BE(offset + 7);
          if (width > 0 && height > 0) return { valid: true, format: 'jpeg', width, height };
        }
        break;
      }
      if (segLen < 2) break;
      offset += 2 + segLen;
    }
  }

  return { valid: false };
}

export async function validateSingleImageUrl(
  url: string,
  timeoutMs = 7000
): Promise<{
  ok: boolean;
  status?: number;
  contentType?: string;
  width?: number;
  height?: number;
  reason?: string;
}> {
  if (!isAllowedCosmeticAssetUrl(url)) {
    return { ok: false, reason: 'disallowed_url' };
  }

  const controller = new AbortController();
  const timer = setTimeout(() => controller.abort(), timeoutMs);

  try {
    const res = await fetch(url, {
      method: 'GET',
      headers: {
        Range: 'bytes=0-32767',
        'User-Agent': 'NEXORA-CS2-AssetVerifier/1.0',
      },
      signal: controller.signal,
    });

    if (res.status !== 200 && res.status !== 206) {
      return { ok: false, status: res.status, reason: `http_${res.status}` };
    }

    const contentType = (res.headers.get('content-type') || '').split(';')[0].trim().toLowerCase();
    if (!contentType.startsWith('image/') || contentType.includes('svg')) {
      return { ok: false, status: res.status, contentType, reason: 'invalid_content_type' };
    }

    const reader = res.body?.getReader();
    const chunks: Uint8Array[] = [];
    let total = 0;
    const maxBytes = 128 * 1024;
    if (reader) {
      while (total < maxBytes) {
        const { done, value } = await reader.read();
        if (done || !value) break;
        chunks.push(value);
        total += value.byteLength;
        if (total >= 32768) {
          await reader.cancel().catch(() => {});
          break;
        }
      }
    } else {
      const ab = await res.arrayBuffer();
      chunks.push(new Uint8Array(ab.slice(0, maxBytes)));
    }

    const buf = Buffer.concat(chunks.map((c) => Buffer.from(c)));
    const inspected = inspectImageBuffer(buf);
    if (!inspected.valid || !inspected.width || !inspected.height) {
      return { ok: false, status: res.status, contentType, reason: 'invalid_image_dimensions' };
    }

    return {
      ok: true,
      status: res.status,
      contentType,
      width: inspected.width,
      height: inspected.height,
    };
  } catch (err) {
    return { ok: false, reason: err instanceof Error ? err.message : 'fetch_error' };
  } finally {
    clearTimeout(timer);
  }
}

export function cleanCosmeticDescription(raw: unknown): string {
  if (typeof raw !== 'string' || !raw.trim()) return '';
  return raw
    .replace(/\\n/g, ' ')
    .replace(/<br\s*\/?>/gi, ' ')
    .replace(/<[^>]+>/g, '')
    .replace(/&quot;/g, '"')
    .replace(/&apos;|&#39;/g, "'")
    .replace(/&amp;/g, '&')
    .replace(/\s+/g, ' ')
    .trim()
    .slice(0, 600);
}

function normalizeHex(raw: unknown, fallback = '#659BFF'): string {
  if (typeof raw !== 'string') return fallback;
  const trimmed = raw.trim();
  if (/^#[0-9a-fA-F]{6}$/.test(trimmed)) return trimmed.toUpperCase();
  if (/^[0-9a-fA-F]{6}$/.test(trimmed)) return `#${trimmed.toUpperCase()}`;
  return fallback;
}

function derivePatternStyle(name: string): CosmeticItem['patternStyle'] {
  const lower = name.toLowerCase();
  if (lower.includes('fade')) return 'fade';
  if (lower.includes('doppler') && lower.includes('emerald')) return 'emerald';
  if (lower.includes('emerald')) return 'emerald';
  if (lower.includes('doppler') || lower.includes('marble')) return 'doppler';
  if (lower.includes('asiimov') || lower.includes('printstream') || lower.includes('vulcan')) return 'asiimov';
  if (lower.includes('crimson') || lower.includes('slaughter') || lower.includes('howl') || lower.includes('redline')) {
    return 'crimson_web';
  }
  if (lower.includes('gold') || lower.includes('dragon lore') || lower.includes('arabesque') || lower.includes('tiger')) {
    return 'gold_arabesque';
  }
  return 'damascus';
}

function deriveWeaponType(category: CosmeticCategory, weaponName: string | null, itemName: string): CosmeticItem['weaponType'] {
  const combined = `${weaponName || ''} ${itemName}`.toLowerCase();
  if (category === 'Knives') {
    if (combined.includes('karambit') || combined.includes('talon')) return 'karambit';
    if (combined.includes('butterfly')) return 'butterfly';
    if (combined.includes('m9') || combined.includes('bayonet')) return 'm9';
    return 'knife';
  }
  if (category === 'Gloves') return 'gloves';
  if (category === 'Charms') return 'charm';
  if (category === 'Rifles') return 'rifle';
  if (category === 'Pistols') return 'pistol';
  if (category === 'SMGs') return 'smg';
  if (category === 'Heavy') return 'heavy';
  return 'badge';
}

export function computeVirtualPointsPrice(category: CosmeticCategory, rarityName: string): number {
  const r = rarityName.toLowerCase();
  let base = 400;
  if (r.includes('contraband')) base = 3200;
  else if (r.includes('covert') || r.includes('extraordinary') || r.includes('master')) base = 2200;
  else if (r.includes('classified') || r.includes('exotic') || r.includes('superior')) base = 1350;
  else if (r.includes('restricted') || r.includes('remarkable') || r.includes('exceptional')) base = 750;
  else if (r.includes('mil-spec') || r.includes('high grade') || r.includes('distinguished')) base = 380;
  else if (r.includes('industrial')) base = 220;
  else base = 140;

  if (category === 'Knives' || category === 'Gloves') return Math.max(1800, base + 400);
  if (category === 'Agents') return Math.max(650, Math.round(base * 0.85));
  if (category === 'Stickers' || category === 'Graffiti' || category === 'Patches') {
    return Math.max(120, Math.round(base * 0.45));
  }
  if (category === 'Charms' || category === 'Music Kits') return Math.max(280, Math.round(base * 0.65));
  if (category === 'Collections') return Math.max(500, Math.round(base * 0.5));
  return base;
}

function buildDescriptionMn(category: CosmeticCategory, weaponName: string | null, collection: string): string {
  const catLabels: Record<CosmeticCategory, string> = {
    Rifles: 'Урт бууны скин',
    Pistols: 'Гар бууны скин',
    SMGs: 'Богино зайн бууны скин',
    Heavy: 'Хүнд зэвсгийн скин',
    Knives: 'Хутганы скин',
    Gloves: 'Бээлий',
    Agents: 'CS2 Агент',
    Stickers: 'Зэвсгийн стикер',
    Charms: 'Зэвсгийн зүүлт',
    'Music Kits': 'Хөгжмийн багц',
    Graffiti: 'Граффити',
    Patches: 'Агентын тэмдэг',
    Collections: 'CS2 Цуглуулга',
  };
  const label = catLabels[category] || 'CS2 Эд зүйл';
  const weaponPart = weaponName ? `${weaponName} · ` : '';
  const colPart = collection && collection !== 'Counter-Strike 2' ? ` · ${collection}` : '';
  return `Албан ёсны Counter-Strike 2 ${label} (${weaponPart}ByMykel CSGO-API${colPart}).`;
}

export interface NormalizedCosmeticRecord {
  id: string;
  sourceId: string;
  name: string;
  category: CosmeticCategory;
  weaponName: string | null;
  rarity: string;
  rarityColor: string;
  collection: string;
  collectionsJson: string;
  wearsJson: string;
  minFloat: number | null;
  maxFloat: number | null;
  stattrakAvailable: number;
  souvenirAvailable: number;
  weaponType: CosmeticItem['weaponType'];
  primaryColor: string;
  secondaryColor: string;
  patternStyle: CosmeticItem['patternStyle'];
  pointsPrice: number;
  description: string;
  descriptionMn: string;
  featured: number;
  imageUrl: string | null;
  supports3D: number;
  sourceName: string;
}

export function normalizeByMykelItem(
  raw: Record<string, unknown>,
  endpointHint?:
    | 'skins'
    | 'agents'
    | 'stickers'
    | 'keychains'
    | 'music_kits'
    | 'graffiti'
    | 'patches'
    | 'collections'
    | 'all'
): NormalizedCosmeticRecord | null {
  const id = typeof raw.id === 'string' ? raw.id.trim() : '';
  const name = typeof raw.name === 'string' ? raw.name.trim() : '';
  if (!id || !name) return null;

  // Skip per-wear duplicates & sticker_slab variants when parsing all.json
  if (id.startsWith('sticker_slab-') || id.startsWith('crate-') || id.startsWith('key-') || id.startsWith('tool-') || id.startsWith('pet-') || id.startsWith('collectible-') || id.startsWith('highlight-')) {
    return null;
  }
  if (endpointHint === 'all' && id.startsWith('skin-') && /_\d+$/.test(id)) {
    return null;
  }

  let category: CosmeticCategory | null = null;
  const rawCatObj = raw.category as { name?: string } | undefined;
  const rawCatName = rawCatObj?.name || '';

  if (endpointHint === 'agents' || id.startsWith('agent-')) category = 'Agents';
  else if (endpointHint === 'stickers' || id.startsWith('sticker-')) category = 'Stickers';
  else if (endpointHint === 'keychains' || id.startsWith('keychain-')) category = 'Charms';
  else if (endpointHint === 'music_kits' || id.startsWith('music_kit-')) category = 'Music Kits';
  else if (endpointHint === 'graffiti' || id.startsWith('graffiti-')) category = 'Graffiti';
  else if (endpointHint === 'patches' || id.startsWith('patch-')) category = 'Patches';
  else if (endpointHint === 'collections' || id.startsWith('collection-')) category = 'Collections';
  else if (rawCatName === 'Equipment') category = 'Pistols';
  else if (SUPPORTED_CATEGORIES.has(rawCatName as CosmeticCategory)) {
    category = rawCatName as CosmeticCategory;
  }

  if (!category) return null;

  const rawWeapon = raw.weapon as { name?: string } | undefined;
  const weaponName = typeof rawWeapon?.name === 'string' ? rawWeapon.name.trim() : null;

  const rawRarity = raw.rarity as { name?: string; color?: string } | undefined;
  const rarity =
    typeof rawRarity?.name === 'string' && rawRarity.name.trim()
      ? rawRarity.name.trim()
      : category === 'Collections'
      ? 'Collection'
      : 'Standard Grade';
  const rarityColor = normalizeHex(rawRarity?.color, '#659BFF');

  const rawCollections = Array.isArray(raw.collections)
    ? (raw.collections as Array<{ id?: string; name?: string; image?: string }>)
        .filter((c) => typeof c?.name === 'string')
        .map((c) => ({
          id: String(c.id || ''),
          name: String(c.name),
          image: isAllowedCosmeticAssetUrl(c.image) ? String(c.image) : null,
        }))
    : [];

  const rawCrates = Array.isArray(raw.crates)
    ? (raw.crates as Array<{ id?: string; name?: string; image?: string }>)
        .filter((c) => typeof c?.name === 'string')
    : [];

  const collection =
    category === 'Collections'
      ? name
      : rawCollections[0]?.name || rawCrates[0]?.name || 'Counter-Strike 2';

  const wears = Array.isArray(raw.wears)
    ? (raw.wears as Array<{ name?: string }>)
        .map((w) => (typeof w?.name === 'string' ? w.name.trim() : ''))
        .filter(Boolean)
    : [];

  const minFloat = typeof raw.min_float === 'number' && Number.isFinite(raw.min_float) ? raw.min_float : null;
  const maxFloat = typeof raw.max_float === 'number' && Number.isFinite(raw.max_float) ? raw.max_float : null;

  const stattrakAvailable = raw.stattrak === true ? 1 : 0;
  const souvenirAvailable = raw.souvenir === true ? 1 : 0;

  const imageUrlRaw = typeof raw.image === 'string' ? raw.image.trim() : '';
  const imageUrl = isAllowedCosmeticAssetUrl(imageUrlRaw) ? imageUrlRaw : null;

  const cleanDesc =
    cleanCosmeticDescription(raw.description) ||
    `Official Counter-Strike 2 ${category} item sourced from ByMykel CSGO-API.`;
  const descriptionMn = buildDescriptionMn(category, weaponName, collection);

  const supports3D =
    category === 'Rifles' ||
    category === 'Pistols' ||
    category === 'SMGs' ||
    category === 'Heavy' ||
    category === 'Knives' ||
    category === 'Gloves' ||
    category === 'Charms'
      ? 1
      : 0;

  const patternStyle = derivePatternStyle(name);
  const weaponType = deriveWeaponType(category, weaponName, name);
  const pointsPrice = computeVirtualPointsPrice(category, rarity);
  const featured = FEATURED_ITEM_NAMES.includes(name) ? 1 : 0;

  return {
    id,
    sourceId: id,
    name,
    category,
    weaponName,
    rarity,
    rarityColor,
    collection,
    collectionsJson: JSON.stringify(rawCollections),
    wearsJson: JSON.stringify(wears),
    minFloat,
    maxFloat,
    stattrakAvailable,
    souvenirAvailable,
    weaponType,
    primaryColor: rarityColor,
    secondaryColor: '#0B0D12',
    patternStyle,
    pointsPrice,
    description: cleanDesc,
    descriptionMn,
    featured,
    imageUrl,
    supports3D,
    sourceName: 'ByMykel CSGO-API',
  };
}

export function parseByMykelAllJson(allObj: Record<string, unknown>): NormalizedCosmeticRecord[] {
  const out: NormalizedCosmeticRecord[] = [];
  for (const val of Object.values(allObj)) {
    if (!val || typeof val !== 'object') continue;
    const item = normalizeByMykelItem(val as Record<string, unknown>, 'all');
    if (item) out.push(item);
  }
  return out;
}

async function fetchByMykelEndpointJson<T>(fileName: string): Promise<T> {
  const urls = [`${PRIMARY_BYMYKEL_BASE}/${fileName}`, `${FALLBACK_BYMYKEL_BASE}/${fileName}`];
  let lastError: unknown = null;

  for (const url of urls) {
    for (let attempt = 0; attempt < 2; attempt++) {
      const controller = new AbortController();
      const timer = setTimeout(() => controller.abort(), 25000);
      try {
        const res = await fetch(url, {
          headers: { 'User-Agent': 'NEXORA-CS2-CatalogSync/1.0' },
          signal: controller.signal,
        });
        if (!res.ok) {
          throw new Error(`HTTP ${res.status} from ${url}`);
        }
        return (await res.json()) as T;
      } catch (err) {
        lastError = err;
        await new Promise((r) => setTimeout(r, 300 * (attempt + 1)));
      } finally {
        clearTimeout(timer);
      }
    }
  }
  throw lastError instanceof Error ? lastError : new Error(`Failed to fetch ${fileName}`);
}

export async function validateCosmeticImages(options?: {
  limit?: number;
  onlyPending?: boolean;
  featuredFirst?: boolean;
  concurrency?: number;
}): Promise<{ checked: number; verified: number; failed: number }> {
  if (validationInProgress) {
    return { checked: 0, verified: 0, failed: 0 };
  }
  validationInProgress = true;

  try {
    const limit = Math.max(1, Math.min(options?.limit ?? 400, 20000));
    const concurrency = Math.max(4, Math.min(options?.concurrency ?? 32, 48));
    const whereClause = options?.onlyPending
      ? `WHERE source_name = 'ByMykel CSGO-API' AND image_status IN ('pending', 'broken')`
      : `WHERE source_name = 'ByMykel CSGO-API'`;
    const orderClause = options?.featuredFirst
      ? `ORDER BY featured DESC, CASE category
          WHEN 'Knives' THEN 1
          WHEN 'Gloves' THEN 2
          WHEN 'Rifles' THEN 3
          WHEN 'Pistols' THEN 4
          WHEN 'SMGs' THEN 5
          WHEN 'Heavy' THEN 6
          WHEN 'Agents' THEN 7
          WHEN 'Charms' THEN 8
          WHEN 'Music Kits' THEN 9
          WHEN 'Stickers' THEN 10
          WHEN 'Patches' THEN 11
          WHEN 'Graffiti' THEN 12
          ELSE 13 END, points_price DESC`
      : `ORDER BY featured DESC, points_price DESC`;

    const rows = db
      .prepare(`SELECT id, image_url FROM cosmetics ${whereClause} ${orderClause} LIMIT ?`)
      .all(limit) as Array<{ id: string; image_url: string | null }>;

    if (rows.length === 0) {
      return { checked: 0, verified: 0, failed: 0 };
    }

    let verified = 0;
    let failed = 0;
    let idx = 0;

    const updateStmt = db.prepare(
      `UPDATE cosmetics
       SET image_status = ?,
           image_width = ?,
           image_height = ?,
           image_content_type = ?,
           image_checked_at = ?,
           is_published = ?
       WHERE id = ?`
    );

    const results: Array<{
      id: string;
      status: 'verified' | 'broken' | 'missing';
      width: number | null;
      height: number | null;
      contentType: string | null;
      published: number;
    }> = [];

    const worker = async () => {
      while (idx < rows.length) {
        const current = rows[idx++];
        if (!current) break;
        if (!current.image_url) {
          failed += 1;
          results.push({
            id: current.id,
            status: 'missing',
            width: null,
            height: null,
            contentType: null,
            published: 0,
          });
          continue;
        }
        const check = await validateSingleImageUrl(current.image_url);
        if (check.ok) {
          verified += 1;
          results.push({
            id: current.id,
            status: 'verified',
            width: check.width ?? null,
            height: check.height ?? null,
            contentType: check.contentType ?? null,
            published: 1,
          });
        } else {
          failed += 1;
          results.push({
            id: current.id,
            status: 'broken',
            width: null,
            height: null,
            contentType: check.contentType ?? null,
            published: 0,
          });
        }
      }
    };

    await Promise.all(Array.from({ length: Math.min(concurrency, rows.length) }, () => worker()));

    const checkedAt = new Date().toISOString();
    db.transaction(() => {
      for (const r of results) {
        updateStmt.run(r.status, r.width, r.height, r.contentType, checkedAt, r.published, r.id);
      }
    })();

    invalidateCosmeticCatalogCache();
    return { checked: rows.length, verified, failed };
  } finally {
    validationInProgress = false;
  }
}

let backgroundDrainActive = false;

export function schedulePendingImageDrain(): void {
  if (backgroundDrainActive) return;
  backgroundDrainActive = true;

  const step = async () => {
    try {
      const pending = (
        db
          .prepare(
            `SELECT COUNT(*) as c FROM cosmetics WHERE source_name = 'ByMykel CSGO-API' AND image_status = 'pending'`
          )
          .get() as { c: number }
      ).c;

      if (pending <= 0) {
        backgroundDrainActive = false;
        return;
      }

      if (!syncInProgress && !validationInProgress) {
        await validateCosmeticImages({ limit: 450, onlyPending: true, featuredFirst: true, concurrency: 32 });
      }
      setTimeout(step, 400);
    } catch {
      backgroundDrainActive = false;
    }
  };

  setTimeout(step, 500);
}

export async function syncByMykelCatalog(options?: {
  mode?: 'initial' | 'full' | 'incremental';
  validateFeaturedLimit?: number;
}): Promise<{
  ok: boolean;
  logId: string;
  importedCount: number;
  updatedCount: number;
  verifiedImages: number;
  failedImages: number;
  skippedCount: number;
  errors: string[];
}> {
  if (syncInProgress) {
    return {
      ok: false,
      logId: '',
      importedCount: 0,
      updatedCount: 0,
      verifiedImages: 0,
      failedImages: 0,
      skippedCount: 0,
      errors: ['Synchronization already in progress'],
    };
  }

  syncInProgress = true;
  const logId = `sync_${crypto.randomUUID().slice(0, 12)}`;
  const startedAt = new Date().toISOString();
  const mode = options?.mode || 'full';

  db.prepare(
    `INSERT INTO cosmetic_sync_logs (id, mode, status, started_at) VALUES (?, ?, 'running', ?)`
  ).run(logId, mode, startedAt);

  const errors: string[] = [];
  let importedCount = 0;
  let updatedCount = 0;
  let skippedCount = 0;

  try {
    const endpointSpecs: Array<{
      file: string;
      hint: 'skins' | 'agents' | 'stickers' | 'keychains' | 'music_kits' | 'graffiti' | 'patches' | 'collections';
    }> = [
      { file: 'skins.json', hint: 'skins' },
      { file: 'agents.json', hint: 'agents' },
      { file: 'keychains.json', hint: 'keychains' },
      { file: 'music_kits.json', hint: 'music_kits' },
      { file: 'patches.json', hint: 'patches' },
      { file: 'collections.json', hint: 'collections' },
      { file: 'graffiti.json', hint: 'graffiti' },
      { file: 'stickers.json', hint: 'stickers' },
    ];

    const fetched = await Promise.allSettled(
      endpointSpecs.map(async (spec) => ({
        spec,
        data: await fetchByMykelEndpointJson<Array<Record<string, unknown>>>(spec.file),
      }))
    );

    const dedupMap = new Map<string, NormalizedCosmeticRecord>();
    const collectionRows: Array<{ id: string; name: string; imageUrl: string | null; itemCount: number }> = [];

    for (let i = 0; i < fetched.length; i++) {
      const res = fetched[i];
      const spec = endpointSpecs[i];
      if (res.status === 'rejected') {
        errors.push(`${spec.file}: ${res.reason instanceof Error ? res.reason.message : 'fetch failed'}`);
        continue;
      }
      const arr = Array.isArray(res.value.data) ? res.value.data : Object.values(res.value.data || {});
      for (const raw of arr) {
        if (!raw || typeof raw !== 'object') {
          skippedCount += 1;
          continue;
        }
        if (spec.hint === 'collections') {
          const rObj = raw as { id?: string; name?: string; image?: string; contains?: unknown[] };
          if (typeof rObj.id === 'string' && typeof rObj.name === 'string') {
            collectionRows.push({
              id: rObj.id,
              name: rObj.name,
              imageUrl: isAllowedCosmeticAssetUrl(rObj.image) ? String(rObj.image) : null,
              itemCount: Array.isArray(rObj.contains) ? rObj.contains.length : 0,
            });
          }
        }
        const normalized = normalizeByMykelItem(raw as Record<string, unknown>, spec.hint);
        if (!normalized) {
          skippedCount += 1;
          continue;
        }
        dedupMap.set(normalized.id, normalized);
      }
    }

    const syncedAt = new Date().toISOString();
    const existingRows = db
      .prepare(`SELECT id, image_url, image_status, is_enabled FROM cosmetics`)
      .all() as Array<{ id: string; image_url: string | null; image_status: string; is_enabled: number }>;
    const existingMap = new Map(existingRows.map((r) => [r.id, r]));

    const upsertCos = db.prepare(
      `INSERT INTO cosmetics (
        id, source_id, name, category, weapon_name, rarity, rarity_color, collection, collections_json,
        wears_json, min_float, max_float, stattrak_available, souvenir_available, weapon_type,
        primary_color, secondary_color, pattern_style, points_price, duration_days,
        description, description_mn, featured, image_url, supports_3d, source_name, last_synced_at,
        image_status, is_published, is_enabled
      ) VALUES (
        ?, ?, ?, ?, ?, ?, ?, ?, ?,
        ?, ?, ?, ?, ?, ?,
        ?, ?, ?, ?, NULL,
        ?, ?, ?, ?, ?, ?, ?,
        ?, ?, ?
      )
      ON CONFLICT(id) DO UPDATE SET
        source_id = excluded.source_id,
        name = excluded.name,
        category = excluded.category,
        weapon_name = excluded.weapon_name,
        rarity = excluded.rarity,
        rarity_color = excluded.rarity_color,
        collection = excluded.collection,
        collections_json = excluded.collections_json,
        wears_json = excluded.wears_json,
        min_float = excluded.min_float,
        max_float = excluded.max_float,
        stattrak_available = excluded.stattrak_available,
        souvenir_available = excluded.souvenir_available,
        weapon_type = excluded.weapon_type,
        primary_color = excluded.primary_color,
        secondary_color = excluded.secondary_color,
        pattern_style = excluded.pattern_style,
        points_price = excluded.points_price,
        description = excluded.description,
        description_mn = excluded.description_mn,
        featured = CASE WHEN cosmetics.featured = 1 THEN 1 ELSE excluded.featured END,
        image_url = excluded.image_url,
        supports_3d = excluded.supports_3d,
        source_name = excluded.source_name,
        last_synced_at = excluded.last_synced_at,
        image_status = CASE
          WHEN cosmetics.image_url = excluded.image_url AND cosmetics.image_status = 'verified' THEN 'verified'
          WHEN excluded.image_url IS NULL THEN 'missing'
          ELSE 'pending'
        END,
        is_published = CASE
          WHEN excluded.image_url IS NULL THEN 0
          WHEN cosmetics.image_url = excluded.image_url AND cosmetics.image_status = 'verified' AND cosmetics.is_enabled = 1 THEN 1
          ELSE 0
        END`
    );

    const upsertCol = db.prepare(
      `INSERT INTO cosmetic_collections (id, name, image_url, item_count, last_synced_at)
       VALUES (?, ?, ?, ?, ?)
       ON CONFLICT(id) DO UPDATE SET
         name = excluded.name,
         image_url = excluded.image_url,
         item_count = excluded.item_count,
         last_synced_at = excluded.last_synced_at`
    );

    db.transaction(() => {
      for (const col of collectionRows) {
        upsertCol.run(col.id, col.name, col.imageUrl, col.itemCount, syncedAt);
      }

      for (const item of dedupMap.values()) {
        const prev = existingMap.get(item.id);
        if (prev) updatedCount += 1;
        else importedCount += 1;

        const alreadyVerified = prev && prev.image_url === item.imageUrl && prev.image_status === 'verified';
        const imgStatus = !item.imageUrl ? 'missing' : alreadyVerified ? 'verified' : 'pending';
        const published = alreadyVerified && prev.is_enabled === 1 ? 1 : 0;

        upsertCos.run(
          item.id,
          item.sourceId,
          item.name,
          item.category,
          item.weaponName,
          item.rarity,
          item.rarityColor,
          item.collection,
          item.collectionsJson,
          item.wearsJson,
          item.minFloat,
          item.maxFloat,
          item.stattrakAvailable,
          item.souvenirAvailable,
          item.weaponType,
          item.primaryColor,
          item.secondaryColor,
          item.patternStyle,
          item.pointsPrice,
          item.description,
          item.descriptionMn,
          item.featured,
          item.imageUrl,
          item.supports3D,
          item.sourceName,
          syncedAt,
          imgStatus,
          published,
          prev ? prev.is_enabled : 1
        );
      }

      // Ensure at least 5 iconic verified-eligible items are marked featured across key categories
      const featuredCount = (
        db.prepare(`SELECT COUNT(*) as c FROM cosmetics WHERE featured = 1 AND source_name = 'ByMykel CSGO-API'`).get() as {
          c: number;
        }
      ).c;
      if (featuredCount < 5) {
        db.prepare(
          `UPDATE cosmetics SET featured = 1
           WHERE id IN (
             SELECT id FROM cosmetics
             WHERE source_name = 'ByMykel CSGO-API' AND image_url IS NOT NULL AND category IN ('Knives', 'Gloves', 'Rifles')
             ORDER BY points_price DESC, name ASC
             LIMIT 5
           )`
        ).run();
      }
    })();

    // Ensure top items per category + featured items are immediately validated and published
    const immediateResult = await validateFeaturedAndCategorySeeds(options?.validateFeaturedLimit ?? 260);
    invalidateCosmeticCatalogCache();

    // Kick off non-blocking background validation for remaining pending items
    schedulePendingImageDrain();

    const finishedAt = new Date().toISOString();
    db.prepare(
      `UPDATE cosmetic_sync_logs
       SET status = ?, imported_count = ?, updated_count = ?, verified_images = ?, failed_images = ?, skipped_count = ?, errors_json = ?, finished_at = ?
       WHERE id = ?`
    ).run(
      errors.length > 0 && importedCount + updatedCount === 0 ? 'failed' : 'completed',
      importedCount,
      updatedCount,
      immediateResult.verified,
      immediateResult.failed,
      skippedCount,
      JSON.stringify(errors.slice(0, 20)),
      finishedAt,
      logId
    );

    return {
      ok: true,
      logId,
      importedCount,
      updatedCount,
      verifiedImages: immediateResult.verified,
      failedImages: immediateResult.failed,
      skippedCount,
      errors,
    };
  } catch (err) {
    const msg = err instanceof Error ? err.message : 'Catalog sync error';
    errors.push(msg);
    db.prepare(
      `UPDATE cosmetic_sync_logs SET status = 'failed', errors_json = ?, finished_at = ? WHERE id = ?`
    ).run(JSON.stringify(errors), new Date().toISOString(), logId);
    return {
      ok: false,
      logId,
      importedCount,
      updatedCount,
      verifiedImages: 0,
      failedImages: 0,
      skippedCount,
      errors,
    };
  } finally {
    syncInProgress = false;
  }
}

async function validateFeaturedAndCategorySeeds(totalBudget = 260): Promise<{ verified: number; failed: number }> {
  const categories = Array.from(SUPPORTED_CATEGORIES);
  const perCat = Math.max(12, Math.floor((totalBudget - 20) / categories.length));

  const targetIds = new Set<string>();
  const featuredRows = db
    .prepare(
      `SELECT id FROM cosmetics WHERE source_name = 'ByMykel CSGO-API' AND featured = 1 AND image_url IS NOT NULL LIMIT 25`
    )
    .all() as Array<{ id: string }>;
  featuredRows.forEach((r) => targetIds.add(r.id));

  for (const cat of categories) {
    const catRows = db
      .prepare(
        `SELECT id FROM cosmetics
         WHERE source_name = 'ByMykel CSGO-API' AND category = ? AND image_url IS NOT NULL
         ORDER BY featured DESC, points_price DESC, name ASC
         LIMIT ?`
      )
      .all(cat, perCat) as Array<{ id: string }>;
    catRows.forEach((r) => targetIds.add(r.id));
  }

  const ids = Array.from(targetIds);
  if (ids.length === 0) return { verified: 0, failed: 0 };

  const placeholders = ids.map(() => '?').join(',');
  const rows = db
    .prepare(`SELECT id, image_url FROM cosmetics WHERE id IN (${placeholders}) AND image_status != 'verified'`)
    .all(...ids) as Array<{ id: string; image_url: string | null }>;

  if (rows.length === 0) return { verified: 0, failed: 0 };

  let verified = 0;
  let failed = 0;
  let idx = 0;
  const results: Array<{ id: string; status: string; width: number | null; height: number | null; contentType: string | null; pub: number }> = [];

  const worker = async () => {
    while (idx < rows.length) {
      const row = rows[idx++];
      if (!row?.image_url) continue;
      const chk = await validateSingleImageUrl(row.image_url);
      if (chk.ok) {
        verified += 1;
        results.push({
          id: row.id,
          status: 'verified',
          width: chk.width ?? null,
          height: chk.height ?? null,
          contentType: chk.contentType ?? null,
          pub: 1,
        });
      } else {
        failed += 1;
        results.push({
          id: row.id,
          status: 'broken',
          width: null,
          height: null,
          contentType: chk.contentType ?? null,
          pub: 0,
        });
      }
    }
  };

  await Promise.all(Array.from({ length: Math.min(32, rows.length) }, () => worker()));
  const now = new Date().toISOString();
  const stmt = db.prepare(
    `UPDATE cosmetics SET image_status = ?, image_width = ?, image_height = ?, image_content_type = ?, image_checked_at = ?, is_published = ? WHERE id = ?`
  );
  db.transaction(() => {
    for (const r of results) {
      stmt.run(r.status, r.width, r.height, r.contentType, now, r.pub, r.id);
    }
  })();

  return { verified, failed };
}

export function mapCosmeticRow(r: Record<string, unknown>): CosmeticItem {
  let collections: CosmeticItem['collections'] = [];
  let wears: string[] = [];
  try {
    collections = JSON.parse(String(r.collections_json || '[]'));
  } catch {
    collections = [];
  }
  try {
    wears = JSON.parse(String(r.wears_json || '[]'));
  } catch {
    wears = [];
  }
  return {
    id: String(r.id),
    sourceId: r.source_id ? String(r.source_id) : String(r.id),
    name: String(r.name),
    category: String(r.category),
    weaponName: r.weapon_name ? String(r.weapon_name) : null,
    rarity: String(r.rarity),
    rarityColor: String(r.rarity_color || r.primary_color || '#659BFF'),
    collection: String(r.collection || 'Counter-Strike 2'),
    collections,
    wears,
    minFloat: r.min_float === null || r.min_float === undefined ? null : Number(r.min_float),
    maxFloat: r.max_float === null || r.max_float === undefined ? null : Number(r.max_float),
    stattrakAvailable: Boolean(r.stattrak_available),
    souvenirAvailable: Boolean(r.souvenir_available),
    weaponType: String(r.weapon_type || 'rifle') as CosmeticItem['weaponType'],
    primaryColor: String(r.primary_color || r.rarity_color || '#659BFF'),
    secondaryColor: String(r.secondary_color || '#0B0D12'),
    patternStyle: String(r.pattern_style || 'damascus') as CosmeticItem['patternStyle'],
    pointsPrice: Number(r.points_price || 0),
    durationDays: r.duration_days === null || r.duration_days === undefined ? null : Number(r.duration_days),
    description: String(r.description || ''),
    descriptionMn: String(r.description_mn || ''),
    featured: Boolean(r.featured),
    imageUrl: r.image_url ? String(r.image_url) : null,
    supports3D: Boolean(r.supports_3d),
    sourceName: r.source_name ? String(r.source_name) : 'ByMykel CSGO-API',
    lastSyncedAt: r.last_synced_at ? String(r.last_synced_at) : null,
    imageStatus: r.image_status ? String(r.image_status) : 'pending',
    imageWidth: r.image_width === null || r.image_width === undefined ? null : Number(r.image_width),
    imageHeight: r.image_height === null || r.image_height === undefined ? null : Number(r.image_height),
    isPublished: Boolean(r.is_published),
    isEnabled: r.is_enabled === undefined ? true : Boolean(r.is_enabled),
  };
}

export function getCosmeticAdminReport(): CosmeticAdminReport {
  const countsRow = db
    .prepare(
      `SELECT
         COUNT(*) as total_imported,
         SUM(CASE WHEN is_published = 1 AND is_enabled = 1 AND image_status = 'verified' THEN 1 ELSE 0 END) as published,
         SUM(CASE WHEN image_status = 'verified' THEN 1 ELSE 0 END) as verified_images,
         SUM(CASE WHEN image_status = 'pending' THEN 1 ELSE 0 END) as pending_images,
         SUM(CASE WHEN image_status = 'broken' THEN 1 ELSE 0 END) as broken_images,
         SUM(CASE WHEN image_status = 'missing' THEN 1 ELSE 0 END) as missing_images,
         SUM(CASE WHEN is_enabled = 0 THEN 1 ELSE 0 END) as disabled_items
       FROM cosmetics
       WHERE source_name = 'ByMykel CSGO-API'`
    )
    .get() as Record<string, number | null>;

  const catRows = db
    .prepare(
      `SELECT category, COUNT(*) as c
       FROM cosmetics
       WHERE source_name = 'ByMykel CSGO-API' AND is_published = 1 AND is_enabled = 1 AND image_status = 'verified'
       GROUP BY category`
    )
    .all() as Array<{ category: string; c: number }>;

  const collectionsCount = (db.prepare(`SELECT COUNT(*) as c FROM cosmetic_collections`).get() as { c: number }).c;

  const duplicateGroups = db
    .prepare(
      `SELECT name, COUNT(*) as count
       FROM cosmetics
       WHERE source_name = 'ByMykel CSGO-API'
       GROUP BY name
       HAVING COUNT(*) > 1
       LIMIT 20`
    )
    .all() as Array<{ name: string; count: number }>;

  const syncLogsRows = db
    .prepare(`SELECT * FROM cosmetic_sync_logs ORDER BY started_at DESC LIMIT 15`)
    .all() as Array<Record<string, unknown>>;

  const problemRows = db
    .prepare(
      `SELECT * FROM cosmetics
       WHERE source_name = 'ByMykel CSGO-API' AND (image_status IN ('broken', 'missing') OR is_enabled = 0)
       ORDER BY image_checked_at DESC, name ASC
       LIMIT 60`
    )
    .all() as Array<Record<string, unknown>>;

  const categoryCounts: Record<string, number> = {};
  for (const r of catRows) categoryCounts[r.category] = r.c;

  return {
    totals: {
      totalImported: Number(countsRow?.total_imported || 0),
      published: Number(countsRow?.published || 0),
      verifiedImages: Number(countsRow?.verified_images || 0),
      pendingImages: Number(countsRow?.pending_images || 0),
      brokenImages: Number(countsRow?.broken_images || 0),
      missingImages: Number(countsRow?.missing_images || 0),
      disabledItems: Number(countsRow?.disabled_items || 0),
      duplicateNames: duplicateGroups.length,
      collectionsCount,
    },
    categoryCounts,
    syncInProgress,
    validationInProgress,
    syncLogs: syncLogsRows.map((l) => ({
      id: String(l.id),
      mode: String(l.mode),
      status: String(l.status),
      importedCount: Number(l.imported_count || 0),
      updatedCount: Number(l.updated_count || 0),
      verifiedImages: Number(l.verified_images || 0),
      failedImages: Number(l.failed_images || 0),
      skippedCount: Number(l.skipped_count || 0),
      errors: (() => {
        try {
          return JSON.parse(String(l.errors_json || '[]'));
        } catch {
          return [];
        }
      })(),
      startedAt: String(l.started_at),
      finishedAt: l.finished_at ? String(l.finished_at) : null,
    })),
    problemItems: problemRows.map(mapCosmeticRow),
    duplicateGroups,
  };
}

export function startCosmeticSyncScheduler(): void {
  if (schedulerStarted) return;
  schedulerStarted = true;

  setTimeout(() => {
    const count = (
      db
        .prepare(
          `SELECT COUNT(*) as c FROM cosmetics WHERE source_name = 'ByMykel CSGO-API' AND image_status = 'verified'`
        )
        .get() as { c: number }
    ).c;

    if (count < 50) {
      syncByMykelCatalog({ mode: 'initial', validateFeaturedLimit: 260 }).catch(() => {});
    } else {
      schedulePendingImageDrain();
    }
  }, 800);

  // Periodic background incremental sync every 6 hours
  setInterval(() => {
    syncByMykelCatalog({ mode: 'incremental', validateFeaturedLimit: 120 }).catch(() => {});
  }, 6 * 60 * 60 * 1000);
}
