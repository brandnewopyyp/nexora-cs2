import type { MusicPlaylist, MusicSettings, MusicTrack } from '../types/nexora';

export interface StoredTrackRecord {
  id: string;
  title: string;
  artist: string;
  durationSec: number;
  audioUrl: string;
  artworkUrl: string | null;
  isDefault: boolean;
  isLocal?: boolean;
  sortOrder?: number;
  audioBlob?: Blob;
  artworkBlob?: Blob;
  createdAt: string;
}

const DB_NAME = 'nexora_music_db';
const DB_VERSION = 1;

export const DEFAULT_MUSIC_SETTINGS: MusicSettings = {
  volume: 0.1, // Mandatory 10% default volume
  muted: false,
  permanentlyDisabled: false,
  shuffle: false,
  repeat: 'all',
  activePlaylistId: 'default',
  defaultPlaylistId: 'default',
  lastTrackId: null,
  lastPositionSec: 0,
};

function openMusicDb(): Promise<IDBDatabase> {
  return new Promise((resolve, reject) => {
    if (typeof indexedDB === 'undefined') {
      reject(new Error('IndexedDB unavailable'));
      return;
    }
    const req = indexedDB.open(DB_NAME, DB_VERSION);
    req.onupgradeneeded = () => {
      const db = req.result;
      if (!db.objectStoreNames.contains('tracks')) {
        db.createObjectStore('tracks', { keyPath: 'id' });
      }
      if (!db.objectStoreNames.contains('playlists')) {
        db.createObjectStore('playlists', { keyPath: 'id' });
      }
      if (!db.objectStoreNames.contains('settings')) {
        db.createObjectStore('settings', { keyPath: 'key' });
      }
    };
    req.onsuccess = () => resolve(req.result);
    req.onerror = () => reject(req.error || new Error('Failed to open IndexedDB'));
  });
}

function txPromise<T>(req: IDBRequest<T>): Promise<T> {
  return new Promise((resolve, reject) => {
    req.onsuccess = () => resolve(req.result);
    req.onerror = () => reject(req.error);
  });
}

export async function loadMusicSettings(): Promise<MusicSettings> {
  try {
    const db = await openMusicDb();
    const tx = db.transaction('settings', 'readonly');
    const rec = await txPromise<{ key: string; value: MusicSettings } | undefined>(
      tx.objectStore('settings').get('prefs')
    );
    if (!rec?.value) return { ...DEFAULT_MUSIC_SETTINGS };
    return {
      ...DEFAULT_MUSIC_SETTINGS,
      ...rec.value,
      volume:
        typeof rec.value.volume === 'number' && Number.isFinite(rec.value.volume)
          ? Math.max(0, Math.min(1, rec.value.volume))
          : 0.1,
    };
  } catch {
    return { ...DEFAULT_MUSIC_SETTINGS };
  }
}

export async function saveMusicSettings(settings: MusicSettings): Promise<void> {
  try {
    const db = await openMusicDb();
    const tx = db.transaction('settings', 'readwrite');
    await txPromise(tx.objectStore('settings').put({ key: 'prefs', value: settings }));
  } catch {
    // ignore storage fallback errors
  }
}

export async function loadStoredTracks(): Promise<StoredTrackRecord[]> {
  try {
    const db = await openMusicDb();
    const tx = db.transaction('tracks', 'readonly');
    const items = await txPromise<StoredTrackRecord[]>(tx.objectStore('tracks').getAll());
    return (items || []).sort((a, b) => (a.sortOrder ?? 999) - (b.sortOrder ?? 999));
  } catch {
    return [];
  }
}

export async function putStoredTrack(track: StoredTrackRecord): Promise<void> {
  try {
    const db = await openMusicDb();
    const tx = db.transaction('tracks', 'readwrite');
    await txPromise(tx.objectStore('tracks').put(track));
  } catch {
    // ignore storage errors in restricted environments
  }
}

export async function deleteStoredTrack(trackId: string): Promise<void> {
  try {
    const db = await openMusicDb();
    const tx = db.transaction('tracks', 'readwrite');
    await txPromise(tx.objectStore('tracks').delete(trackId));
  } catch {
    // ignore storage errors
  }
}

export async function clearDefaultStoredTracks(): Promise<void> {
  try {
    const tracks = await loadStoredTracks();
    const db = await openMusicDb();
    const tx = db.transaction('tracks', 'readwrite');
    const store = tx.objectStore('tracks');
    for (const t of tracks) {
      if (t.isDefault) {
        store.delete(t.id);
      }
    }
    await new Promise<void>((resolve, reject) => {
      tx.oncomplete = () => resolve();
      tx.onerror = () => reject(tx.error);
    });
  } catch {
    // ignore storage errors
  }
}

export async function loadPlaylists(): Promise<MusicPlaylist[]> {
  try {
    const db = await openMusicDb();
    const tx = db.transaction('playlists', 'readonly');
    const items = await txPromise<MusicPlaylist[]>(tx.objectStore('playlists').getAll());
    return items || [];
  } catch {
    return [];
  }
}

export async function putPlaylist(playlist: MusicPlaylist): Promise<void> {
  try {
    const db = await openMusicDb();
    const tx = db.transaction('playlists', 'readwrite');
    await txPromise(tx.objectStore('playlists').put(playlist));
  } catch {
    // ignore storage errors
  }
}

export async function deletePlaylist(playlistId: string): Promise<void> {
  try {
    const db = await openMusicDb();
    const tx = db.transaction('playlists', 'readwrite');
    await txPromise(tx.objectStore('playlists').delete(playlistId));
  } catch {
    // ignore storage errors
  }
}

export function hydrateTrackForPlayback(
  rec: StoredTrackRecord,
  objectUrlsToCleanup: string[]
): MusicTrack {
  let audioUrl = rec.audioUrl;
  if (rec.audioBlob instanceof Blob) {
    audioUrl = URL.createObjectURL(rec.audioBlob);
    objectUrlsToCleanup.push(audioUrl);
  }
  let artworkUrl = rec.artworkUrl;
  if (rec.artworkBlob instanceof Blob) {
    artworkUrl = URL.createObjectURL(rec.artworkBlob);
    objectUrlsToCleanup.push(artworkUrl);
  }
  return {
    id: rec.id,
    title: rec.title,
    artist: rec.artist,
    durationSec: rec.durationSec,
    audioUrl,
    artworkUrl,
    isDefault: rec.isDefault,
    isLocal: rec.isLocal,
    sortOrder: rec.sortOrder,
  };
}
