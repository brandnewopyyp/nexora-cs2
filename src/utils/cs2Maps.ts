export interface Cs2MapDefinition {
  key: string;
  displayName: string;
  image: string;
  accentColor: string;
  isCommunity?: boolean;
}

export const FALLBACK_MAP_KEY = 'de_mirage';
export const FALLBACK_MAP_IMAGE = '/assets/cs2/map_mirage_s2.webp';

export const CS2_MAP_REGISTRY: Record<string, Cs2MapDefinition> = {
  de_mirage: {
    key: 'de_mirage',
    displayName: 'Mirage',
    image: '/assets/cs2/map_mirage_s2.webp',
    accentColor: '#F2CB7B',
  },
  de_inferno: {
    key: 'de_inferno',
    displayName: 'Inferno',
    image: '/assets/cs2/map_inferno.webp',
    accentColor: '#F97316',
  },
  de_nuke: {
    key: 'de_nuke',
    displayName: 'Nuke',
    image: '/assets/cs2/map_nuke_s2.webp',
    accentColor: '#38BDF8',
  },
  de_anubis: {
    key: 'de_anubis',
    displayName: 'Anubis',
    image: '/assets/cs2/map_anubis_canal.webp',
    accentColor: '#EAB308',
  },
  de_ancient: {
    key: 'de_ancient',
    displayName: 'Ancient',
    image: '/assets/cs2/map_ancient_s2.webp',
    accentColor: '#59D98E',
  },
  de_dust2: {
    key: 'de_dust2',
    displayName: 'Dust II',
    image: '/assets/cs2/map_dust2_s2.webp',
    accentColor: '#F59E0B',
  },
  de_train: {
    key: 'de_train',
    displayName: 'Train',
    image: '/assets/cs2/map_train_s2.webp',
    accentColor: '#659BFF',
  },
  de_vertigo: {
    key: 'de_vertigo',
    displayName: 'Vertigo',
    image: '/assets/cs2/map_vertigo_s2.webp',
    accentColor: '#FB923C',
  },
  cs_office: {
    key: 'cs_office',
    displayName: 'Office',
    image: '/assets/cs2/map_office_s2.webp',
    accentColor: '#60A5FA',
  },
  de_overpass: {
    key: 'de_overpass',
    displayName: 'Overpass',
    image: '/assets/cs2/map_overpass_s2.webp',
    accentColor: '#8B5CF6',
  },
  cs_italy: {
    key: 'cs_italy',
    displayName: 'Italy',
    image: '/assets/cs2/map_italy_alley.webp',
    accentColor: '#FBBF24',
  },
  surf_utopia_njv: {
    key: 'surf_utopia_njv',
    displayName: 'Surf Utopia',
    image: '/assets/cs2/map_surf_community.webp',
    accentColor: '#38BDF8',
    isCommunity: true,
  },
  bhop_arcane: {
    key: 'bhop_arcane',
    displayName: 'Bhop Arcane',
    image: '/assets/cs2/map_bhop_community.webp',
    accentColor: '#7C5CFF',
    isCommunity: true,
  },
  kz_gull_v2: {
    key: 'kz_gull_v2',
    displayName: 'KZ Gull v2',
    image: '/assets/cs2/map_bhop_community.webp',
    accentColor: '#34D399',
    isCommunity: true,
  },
  am_must2: {
    key: 'am_must2',
    displayName: 'Aim Must2',
    image: '/assets/cs2/map_aim_community.webp',
    accentColor: '#659BFF',
    isCommunity: true,
  },
};

const MAP_ALIASES: Record<string, string> = {
  mirage: 'de_mirage',
  inferno: 'de_inferno',
  nuke: 'de_nuke',
  anubis: 'de_anubis',
  ancient: 'de_ancient',
  dust2: 'de_dust2',
  dust_2: 'de_dust2',
  dust_ii: 'de_dust2',
  de_dust_2: 'de_dust2',
  train: 'de_train',
  vertigo: 'de_vertigo',
  office: 'cs_office',
  de_office: 'cs_office',
  overpass: 'de_overpass',
  italy: 'cs_italy',
  de_italy: 'cs_italy',
};

const COMMUNITY_PREFIX_ASSETS: Array<{
  prefixes: string[];
  image: string;
  accentColor: string;
}> = [
  {
    prefixes: ['surf_'],
    image: '/assets/cs2/map_surf_community.webp',
    accentColor: '#38BDF8',
  },
  {
    prefixes: ['bhop_', 'kz_'],
    image: '/assets/cs2/map_bhop_community.webp',
    accentColor: '#7C5CFF',
  },
  {
    prefixes: ['am_', 'aim_', 'awp_'],
    image: '/assets/cs2/map_aim_community.webp',
    accentColor: '#659BFF',
  },
];

export const PRIORITY_PRELOAD_MAPS = [
  'de_mirage',
  'de_nuke',
  'de_inferno',
  'de_anubis',
  'de_dust2',
  'de_ancient',
] as const;

export function normalizeMapKey(rawMap?: string | null): string {
  if (!rawMap || typeof rawMap !== 'string') return '';
  let cleaned = rawMap.trim().toLowerCase();
  if (!cleaned) return '';

  // Handle Steam Workshop paths like "workshop/3070244462/de_mirage"
  if (cleaned.includes('/')) {
    const segments = cleaned.split('/').filter(Boolean);
    cleaned = segments[segments.length - 1] || '';
  }
  if (cleaned.includes('\\')) {
    const segments = cleaned.split('\\').filter(Boolean);
    cleaned = segments[segments.length - 1] || '';
  }

  cleaned = cleaned.replace(/\.bsp$/i, '').replace(/[\s-]+/g, '_').replace(/^_+|_+$/g, '');
  if (!cleaned) return '';

  return MAP_ALIASES[cleaned] || cleaned;
}

export function formatMapDisplayName(rawMap?: string | null): string {
  const normalized = normalizeMapKey(rawMap);
  if (!normalized) return 'Mirage';
  if (CS2_MAP_REGISTRY[normalized]) {
    return CS2_MAP_REGISTRY[normalized].displayName;
  }
  const stripped = normalized.replace(/^(de|cs|ar|am|aim|awp|surf|bhop|kz|ze|fy)_/, '');
  return stripped
    .split('_')
    .filter(Boolean)
    .map((part) => part.charAt(0).toUpperCase() + part.slice(1))
    .join(' ');
}

function lookupRegisteredMap(rawMap?: string | null): Cs2MapDefinition | null {
  const normalized = normalizeMapKey(rawMap);
  if (!normalized) return null;

  const exact = CS2_MAP_REGISTRY[normalized];
  if (exact) return exact;

  for (const group of COMMUNITY_PREFIX_ASSETS) {
    if (group.prefixes.some((p) => normalized.startsWith(p))) {
      return {
        key: normalized,
        displayName: formatMapDisplayName(normalized),
        image: group.image,
        accentColor: group.accentColor,
        isCommunity: true,
      };
    }
  }

  return null;
}

export interface ResolvedMapBackground {
  mapKey: string;
  displayName: string;
  image: string;
  accentColor: string;
  isFallback: boolean;
  reason: 'active_map' | 'preserved_stale' | 'offline_fallback' | 'unknown_fallback';
}

/**
 * Resolves a CS2 map background image strictly from authoritative server state:
 * - online / live: uses normalized server.currentMap if registered, else Mirage fallback
 * - loading / stale: preserves lastKnownValidMap if available & registered, else Mirage fallback
 * - offline / error / unverified / unknown: always returns Mirage fallback
 */
export function resolveMapImage(options: {
  status?: string | null;
  currentMap?: string | null;
  lastKnownValidMap?: string | null;
}): ResolvedMapBackground {
  const status = (options.status || '').trim().toLowerCase();
  const mirage = CS2_MAP_REGISTRY[FALLBACK_MAP_KEY];

  if (status === 'loading' || status === 'stale') {
    const preserved = lookupRegisteredMap(options.lastKnownValidMap);
    if (preserved) {
      return {
        mapKey: preserved.key,
        displayName: preserved.displayName,
        image: preserved.image,
        accentColor: preserved.accentColor,
        isFallback: false,
        reason: 'preserved_stale',
      };
    }
    return {
      mapKey: mirage.key,
      displayName: mirage.displayName,
      image: mirage.image,
      accentColor: mirage.accentColor,
      isFallback: true,
      reason: 'unknown_fallback',
    };
  }

  if (status === 'online' || status === 'live') {
    const active = lookupRegisteredMap(options.currentMap);
    if (active) {
      return {
        mapKey: active.key,
        displayName: active.displayName,
        image: active.image,
        accentColor: active.accentColor,
        isFallback: false,
        reason: 'active_map',
      };
    }
    return {
      mapKey: mirage.key,
      displayName: mirage.displayName,
      image: mirage.image,
      accentColor: mirage.accentColor,
      isFallback: true,
      reason: 'unknown_fallback',
    };
  }

  // offline, error, unverified, unknown, or unavailable -> Mirage fallback
  return {
    mapKey: mirage.key,
    displayName: mirage.displayName,
    image: mirage.image,
    accentColor: mirage.accentColor,
    isFallback: true,
    reason: status === 'offline' || status === 'error' ? 'offline_fallback' : 'unknown_fallback',
  };
}

/**
 * Direct map lookup for non-server contexts (e.g., Match Veto pool, Match History).
 */
export function resolveDirectMapImage(rawMap?: string | null): ResolvedMapBackground {
  return resolveMapImage({ status: 'online', currentMap: rawMap });
}

let preloadedOnce = false;

export function preloadPriorityMapImages(): void {
  if (preloadedOnce || typeof window === 'undefined' || typeof Image === 'undefined') return;
  preloadedOnce = true;

  for (const key of PRIORITY_PRELOAD_MAPS) {
    const def = CS2_MAP_REGISTRY[key];
    if (!def) continue;
    const img = new Image();
    img.decoding = 'async';
    img.src = def.image;
  }
}
