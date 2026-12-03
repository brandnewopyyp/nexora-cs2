import { createContext, useCallback, useContext, useEffect, useMemo, useRef, useState } from 'react';
import type { ReactNode } from 'react';
import {
  clearDefaultStoredTracks,
  DEFAULT_MUSIC_SETTINGS,
  deletePlaylist,
  deleteStoredTrack,
  hydrateTrackForPlayback,
  loadMusicSettings,
  loadPlaylists,
  loadStoredTracks,
  putPlaylist,
  putStoredTrack,
  saveMusicSettings,
  type StoredTrackRecord,
} from '../engine/musicDb';
import { useNexora } from './NexoraContext';
import type { MusicPlaylist, MusicSettings, MusicTrack } from '../types/nexora';

interface MusicContextValue {
  tracks: MusicTrack[];
  playlists: MusicPlaylist[];
  activePlaylist: MusicPlaylist | null;
  playlistTracks: MusicTrack[];
  currentTrack: MusicTrack | null;
  settings: MusicSettings;
  isPlaying: boolean;
  isPanelOpen: boolean;
  setIsPanelOpen: (open: boolean) => void;
  currentTimeSec: number;
  durationSec: number;
  analyserLevels: number[];
  autoplayBlocked: boolean;
  togglePlay: () => void;
  playTrack: (trackId: string, startSec?: number) => void;
  nextTrack: () => void;
  prevTrack: () => void;
  seek: (seconds: number) => void;
  setVolume: (vol: number) => void;
  toggleMute: () => void;
  togglePermanentlyDisabled: () => void;
  toggleShuffle: () => void;
  cycleRepeat: () => void;
  selectPlaylist: (playlistId: string) => void;
  createPlaylist: (name: string) => Promise<void>;
  setDefaultPlaylist: (playlistId: string) => void;
  reorderPlaylistTracks: (playlistId: string, orderedTrackIds: string[]) => Promise<void>;
  addTrackToPlaylist: (playlistId: string, trackId: string) => Promise<void>;
  uploadLocalTracks: (files: FileList | File[]) => Promise<void>;
  updateTrackInfo: (
    trackId: string,
    patch: { title?: string; artist?: string },
    artworkFile?: File | null
  ) => Promise<void>;
  removeTrack: (trackId: string) => Promise<void>;
  restoreDefaultSoundtrack: () => Promise<void>;
}

const MusicContext = createContext<MusicContextValue | null>(null);

const SUPPORTED_AUDIO_EXT = /\.(mp3|wav|ogg|m4a|flac)$/i;
const CROSSFADE_MS = 900;

function stripAudioExt(name: string): string {
  return name.replace(/\.(mp3|wav|ogg|m4a|flac)$/i, '').replace(/[_-]+/g, ' ').trim() || 'Untitled Track';
}

async function probeAudioDuration(url: string): Promise<number> {
  return new Promise((resolve) => {
    const audio = new Audio();
    audio.preload = 'metadata';
    const done = (val: number) => {
      audio.src = '';
      resolve(Number.isFinite(val) && val > 0 ? Math.round(val) : 64);
    };
    audio.onloadedmetadata = () => done(audio.duration);
    audio.onerror = () => done(64);
    audio.src = url;
  });
}

export function MusicProvider({ children }: { children: ReactNode }) {
  const { user, apiFetch, showToast, lang } = useNexora();

  const [tracks, setTracks] = useState<MusicTrack[]>([]);
  const [playlists, setPlaylists] = useState<MusicPlaylist[]>([]);
  const [settings, setSettings] = useState<MusicSettings>(DEFAULT_MUSIC_SETTINGS);
  const [isPlaying, setIsPlaying] = useState(false);
  const [isPanelOpen, setIsPanelOpen] = useState(false);
  const [currentTimeSec, setCurrentTimeSec] = useState(0);
  const [durationSec, setDurationSec] = useState(0);
  const [autoplayBlocked, setAutoplayBlocked] = useState(false);
  const [analyserLevels, setAnalyserLevels] = useState<number[]>(() => new Array(14).fill(0.12));
  const [initialized, setInitialized] = useState(false);

  const objectUrlsRef = useRef<string[]>([]);
  const deckARef = useRef<HTMLAudioElement | null>(null);
  const deckBRef = useRef<HTMLAudioElement | null>(null);
  const activeDeckRef = useRef<'a' | 'b'>('a');
  const fadeRafRef = useRef<number | null>(null);
  const visRafRef = useRef<number | null>(null);
  const audioCtxRef = useRef<AudioContext | null>(null);
  const analyserRef = useRef<AnalyserNode | null>(null);
  const sourceAttachedRef = useRef<{ a: boolean; b: boolean }>({ a: false, b: false });
  const settingsRef = useRef(settings);
  const currentTrackIdRef = useRef<string | null>(null);
  const loadedTrackIdRef = useRef<string | null>(null);
  const syncTimerRef = useRef<number | null>(null);

  settingsRef.current = settings;

  const getActiveDeck = useCallback((): HTMLAudioElement | null => {
    return activeDeckRef.current === 'a' ? deckARef.current : deckBRef.current;
  }, []);

  const getIdleDeck = useCallback((): HTMLAudioElement | null => {
    return activeDeckRef.current === 'a' ? deckBRef.current : deckARef.current;
  }, []);

  const ensureWebAudio = useCallback(() => {
    if (typeof window === 'undefined') return;
    const AC =
      window.AudioContext ||
      (window as unknown as { webkitAudioContext?: typeof AudioContext }).webkitAudioContext;
    if (!AC) return;

    if (!audioCtxRef.current) {
      try {
        const ctx = new AC();
        const analyser = ctx.createAnalyser();
        analyser.fftSize = 64;
        analyser.smoothingTimeConstant = 0.78;
        analyser.connect(ctx.destination);
        audioCtxRef.current = ctx;
        analyserRef.current = analyser;
      } catch {
        return;
      }
    }

    if (audioCtxRef.current.state === 'suspended') {
      audioCtxRef.current.resume().catch(() => {});
    }

    if (audioCtxRef.current && analyserRef.current) {
      if (deckARef.current && !sourceAttachedRef.current.a) {
        try {
          const srcA = audioCtxRef.current.createMediaElementSource(deckARef.current);
          srcA.connect(analyserRef.current);
          sourceAttachedRef.current.a = true;
        } catch {
          // media element source can only be attached once
        }
      }
      if (deckBRef.current && !sourceAttachedRef.current.b) {
        try {
          const srcB = audioCtxRef.current.createMediaElementSource(deckBRef.current);
          srcB.connect(analyserRef.current);
          sourceAttachedRef.current.b = true;
        } catch {
          // ignore
        }
      }
    }
  }, []);

  const persistSettings = useCallback(
    (next: MusicSettings) => {
      setSettings(next);
      settingsRef.current = next;
      saveMusicSettings(next);

      if (user) {
        if (syncTimerRef.current) window.clearTimeout(syncTimerRef.current);
        syncTimerRef.current = window.setTimeout(() => {
          apiFetch('/api/music/sync', {
            method: 'PUT',
            body: JSON.stringify({
              preferences: next,
              playlists,
            }),
          }).catch(() => {});
        }, 800);
      }
    },
    [apiFetch, playlists, user]
  );

  // Initialize audio elements + load defaults + IndexedDB
  useEffect(() => {
    const a = new Audio();
    const b = new Audio();
    a.preload = 'auto';
    b.preload = 'auto';
    a.crossOrigin = 'anonymous';
    b.crossOrigin = 'anonymous';
    deckARef.current = a;
    deckBRef.current = b;

    let cancelled = false;

    const bootstrap = async () => {
      const [savedSettings, storedTracks, storedPlaylists, serverDefaults] = await Promise.all([
        loadMusicSettings(),
        loadStoredTracks(),
        loadPlaylists(),
        apiFetch<{ tracks: MusicTrack[] }>('/api/music/defaults').catch(() => ({ tracks: [] })),
      ]);
      if (cancelled) return;

      const defaultTracks: MusicTrack[] = serverDefaults.tracks || [];
      const mergedMap = new Map<string, StoredTrackRecord>();

      // Ensure default platform tracks are present alongside any user edits/local tracks
      for (const dt of defaultTracks) {
        mergedMap.set(dt.id, {
          ...dt,
          isDefault: true,
          createdAt: new Date().toISOString(),
        });
      }
      for (const st of storedTracks) {
        mergedMap.set(st.id, st);
      }

      const urls: string[] = [];
      const hydrated = Array.from(mergedMap.values())
        .sort((a, b) => (a.sortOrder ?? 999) - (b.sortOrder ?? 999))
        .map((rec) => hydrateTrackForPlayback(rec, urls));
      objectUrlsRef.current = urls;

      let nextPlaylists = storedPlaylists;
      if (nextPlaylists.length === 0) {
        const defPl: MusicPlaylist = {
          id: 'default',
          name: 'NEXORA Ambient',
          trackIds: hydrated.map((t) => t.id),
          isDefault: true,
        };
        nextPlaylists = [defPl];
        await putPlaylist(defPl);
      } else {
        // Ensure default playlist picks up newly added server default tracks if they aren't tracked anywhere
        const defIdx = nextPlaylists.findIndex((p) => p.id === 'default');
        if (defIdx >= 0) {
          const existing = new Set(nextPlaylists[defIdx].trackIds);
          const additions = hydrated
            .filter((t) => t.isDefault && !existing.has(t.id) && !storedTracks.some((s) => s.id === t.id))
            .map((t) => t.id);
          if (additions.length > 0) {
            nextPlaylists[defIdx] = {
              ...nextPlaylists[defIdx],
              trackIds: [...nextPlaylists[defIdx].trackIds, ...additions],
            };
            await putPlaylist(nextPlaylists[defIdx]);
          }
        }
      }

      // Optional authenticated account sync merge
      if (user) {
        try {
          const synced = await apiFetch<{
            preferences: Partial<MusicSettings> | null;
            playlists: MusicPlaylist[];
          }>('/api/music/sync');
          if (synced.preferences) {
            Object.assign(savedSettings, synced.preferences);
          }
          if (Array.isArray(synced.playlists) && synced.playlists.length > 0) {
            const localIds = new Set(nextPlaylists.map((p) => p.id));
            for (const sp of synced.playlists) {
              if (!localIds.has(sp.id)) {
                nextPlaylists.push(sp);
                await putPlaylist(sp);
              }
            }
          }
        } catch {
          // ignore sync failure
        }
      }

      if (cancelled) return;
      setTracks(hydrated);
      setPlaylists(nextPlaylists);
      setSettings(savedSettings);
      settingsRef.current = savedSettings;
      setInitialized(true);
    };

    bootstrap();

    return () => {
      cancelled = true;
      a.pause();
      b.pause();
      a.src = '';
      b.src = '';
      objectUrlsRef.current.forEach((u) => URL.revokeObjectURL(u));
      if (fadeRafRef.current) cancelAnimationFrame(fadeRafRef.current);
      if (visRafRef.current) cancelAnimationFrame(visRafRef.current);
      if (audioCtxRef.current) {
        audioCtxRef.current.close().catch(() => {});
      }
    };
  }, [apiFetch, user]);

  const activePlaylist = useMemo(() => {
    return (
      playlists.find((p) => p.id === settings.activePlaylistId) ||
      playlists.find((p) => p.id === settings.defaultPlaylistId) ||
      playlists[0] ||
      null
    );
  }, [playlists, settings.activePlaylistId, settings.defaultPlaylistId]);

  const playlistTracks = useMemo(() => {
    if (!activePlaylist) return tracks;
    const byId = new Map(tracks.map((t) => [t.id, t]));
    const list = activePlaylist.trackIds.map((id) => byId.get(id)).filter((t): t is MusicTrack => Boolean(t));
    return list.length > 0 ? list : tracks;
  }, [activePlaylist, tracks]);

  const currentTrack = useMemo(() => {
    if (playlistTracks.length === 0) return tracks[0] || null;
    if (settings.lastTrackId) {
      const found = playlistTracks.find((t) => t.id === settings.lastTrackId) || tracks.find((t) => t.id === settings.lastTrackId);
      if (found) return found;
    }
    return playlistTracks[0] || null;
  }, [playlistTracks, settings.lastTrackId, tracks]);

  currentTrackIdRef.current = currentTrack?.id || null;

  const effectiveTargetVolume = useCallback((s: MusicSettings) => {
    return s.muted || s.permanentlyDisabled ? 0 : s.volume;
  }, []);

  // Crossfade play helper
  const crossfadeToTrack = useCallback(
    async (track: MusicTrack, startSec = 0, shouldPlay = true) => {
      const prevDeck = getActiveDeck();
      const nextDeck = getIdleDeck();
      if (!prevDeck || !nextDeck) return;

      const s = settingsRef.current;
      const targetVol = effectiveTargetVolume(s);

      if (fadeRafRef.current) {
        cancelAnimationFrame(fadeRafRef.current);
        fadeRafRef.current = null;
      }

      nextDeck.src = track.audioUrl;
      nextDeck.currentTime = Math.max(0, startSec);
      nextDeck.volume = 0;

      activeDeckRef.current = activeDeckRef.current === 'a' ? 'b' : 'a';
      loadedTrackIdRef.current = track.id;
      setDurationSec(track.durationSec || 64);
      setCurrentTimeSec(startSec);

      const nextSettings: MusicSettings = {
        ...s,
        lastTrackId: track.id,
        lastPositionSec: startSec,
      };
      persistSettings(nextSettings);

      if (!shouldPlay || s.permanentlyDisabled) {
        prevDeck.pause();
        nextDeck.volume = targetVol;
        setIsPlaying(false);
        return;
      }

      ensureWebAudio();

      try {
        await nextDeck.play();
        setIsPlaying(true);
        setAutoplayBlocked(false);
      } catch {
        setIsPlaying(false);
        setAutoplayBlocked(true);
        prevDeck.pause();
        nextDeck.volume = targetVol;
        return;
      }

      const prevStartVol = prevDeck.paused ? 0 : prevDeck.volume;
      const startedAt = performance.now();

      const step = (now: number) => {
        const p = Math.min(1, (now - startedAt) / CROSSFADE_MS);
        const eased = p * (2 - p);
        const curTarget = effectiveTargetVolume(settingsRef.current);
        nextDeck.volume = curTarget * eased;
        prevDeck.volume = prevStartVol * (1 - eased);
        if (p < 1) {
          fadeRafRef.current = requestAnimationFrame(step);
        } else {
          prevDeck.pause();
          prevDeck.volume = 0;
          fadeRafRef.current = null;
        }
      };
      fadeRafRef.current = requestAnimationFrame(step);
    },
    [effectiveTargetVolume, ensureWebAudio, getActiveDeck, getIdleDeck, persistSettings]
  );

  const pickNextTrack = useCallback(
    (direction: 1 | -1): MusicTrack | null => {
      const list = playlistTracks.length > 0 ? playlistTracks : tracks;
      if (list.length === 0) return null;
      const curIdx = list.findIndex((t) => t.id === currentTrackIdRef.current);

      if (settingsRef.current.shuffle && list.length > 1) {
        let nextIdx = Math.floor(Math.random() * list.length);
        if (nextIdx === curIdx) nextIdx = (curIdx + 1) % list.length;
        return list[nextIdx];
      }

      const base = curIdx < 0 ? 0 : curIdx;
      const nextIdx = (base + direction + list.length) % list.length;
      return list[nextIdx];
    },
    [playlistTracks, tracks]
  );

  // Sync volume immediately on decks whenever volume/mute/permanentlyDisabled changes
  useEffect(() => {
    const target = effectiveTargetVolume(settings);
    const active = getActiveDeck();
    if (active && !fadeRafRef.current) {
      active.volume = target;
    }
    if (settings.permanentlyDisabled) {
      deckARef.current?.pause();
      deckBRef.current?.pause();
      setIsPlaying(false);
    }
  }, [effectiveTargetVolume, getActiveDeck, settings]);

  // Initial load & autoplay handling (never re-enables if muted or permanentlyDisabled!)
  useEffect(() => {
    if (!initialized || !currentTrack || loadedTrackIdRef.current) return;
    const deck = getActiveDeck();
    if (!deck) return;

    deck.src = currentTrack.audioUrl;
    deck.currentTime = settings.lastPositionSec || 0;
    deck.volume = effectiveTargetVolume(settings);
    loadedTrackIdRef.current = currentTrack.id;
    setDurationSec(currentTrack.durationSec || 64);
    setCurrentTimeSec(settings.lastPositionSec || 0);

    if (settings.permanentlyDisabled || settings.muted) {
      setIsPlaying(false);
      return;
    }

    deck
      .play()
      .then(() => {
        ensureWebAudio();
        setIsPlaying(true);
        setAutoplayBlocked(false);
      })
      .catch(() => {
        setIsPlaying(false);
        setAutoplayBlocked(true);
      });
  }, [currentTrack, effectiveTargetVolume, ensureWebAudio, getActiveDeck, initialized, settings]);

  // Start softly on first permitted user gesture ONLY if autoplay was blocked AND user hasn't muted or disabled
  useEffect(() => {
    if (!autoplayBlocked) return;

    const unlock = () => {
      const s = settingsRef.current;
      if (s.muted || s.permanentlyDisabled) {
        setAutoplayBlocked(false);
        return;
      }
      const deck = getActiveDeck();
      if (!deck || !deck.src) return;
      ensureWebAudio();
      deck.volume = s.volume;
      deck
        .play()
        .then(() => {
          setIsPlaying(true);
          setAutoplayBlocked(false);
        })
        .catch(() => {});
    };

    window.addEventListener('pointerdown', unlock, { once: true });
    window.addEventListener('keydown', unlock, { once: true });
    return () => {
      window.removeEventListener('pointerdown', unlock);
      window.removeEventListener('keydown', unlock);
    };
  }, [autoplayBlocked, ensureWebAudio, getActiveDeck]);

  // Progress & Ended event wiring across both decks
  useEffect(() => {
    const a = deckARef.current;
    const b = deckBRef.current;
    if (!a || !b) return;

    let lastSavedPos = 0;

    const onTimeUpdate = (deckId: 'a' | 'b', el: HTMLAudioElement) => {
      if (activeDeckRef.current !== deckId) return;
      const cur = el.currentTime || 0;
      const dur = Number.isFinite(el.duration) && el.duration > 0 ? el.duration : durationSec;
      setCurrentTimeSec(cur);
      if (dur > 0) setDurationSec(dur);

      if (Math.abs(cur - lastSavedPos) >= 4) {
        lastSavedPos = cur;
        saveMusicSettings({
          ...settingsRef.current,
          lastTrackId: currentTrackIdRef.current,
          lastPositionSec: Math.floor(cur),
        });
      }
    };

    const onEnded = (deckId: 'a' | 'b', el: HTMLAudioElement) => {
      if (activeDeckRef.current !== deckId) return;
      const s = settingsRef.current;
      if (s.permanentlyDisabled) return;

      if (s.repeat === 'one') {
        el.currentTime = 0;
        el.play().catch(() => {});
        return;
      }

      const list = playlistTracks.length > 0 ? playlistTracks : tracks;
      const curIdx = list.findIndex((t) => t.id === currentTrackIdRef.current);
      if (s.repeat === 'off' && curIdx === list.length - 1 && !s.shuffle) {
        setIsPlaying(false);
        return;
      }

      const nxt = pickNextTrack(1);
      if (nxt) {
        crossfadeToTrack(nxt, 0, true);
      }
    };

    const handleTimeA = () => onTimeUpdate('a', a);
    const handleTimeB = () => onTimeUpdate('b', b);
    const handleEndA = () => onEnded('a', a);
    const handleEndB = () => onEnded('b', b);

    a.addEventListener('timeupdate', handleTimeA);
    b.addEventListener('timeupdate', handleTimeB);
    a.addEventListener('ended', handleEndA);
    b.addEventListener('ended', handleEndB);

    return () => {
      a.removeEventListener('timeupdate', handleTimeA);
      b.removeEventListener('timeupdate', handleTimeB);
      a.removeEventListener('ended', handleEndA);
      b.removeEventListener('ended', handleEndB);
    };
  }, [crossfadeToTrack, durationSec, pickNextTrack, playlistTracks, tracks]);

  // Reactive Audio Visualizer animation loop
  useEffect(() => {
    if (!isPlaying || settings.muted || settings.permanentlyDisabled) {
      setAnalyserLevels(new Array(14).fill(0.12));
      return;
    }

    const bins = new Uint8Array(32);
    let lastUpdate = 0;

    const tick = (now: number) => {
      if (now - lastUpdate > 65) {
        lastUpdate = now;
        const analyser = analyserRef.current;
        let levels: number[] = [];
        if (analyser && audioCtxRef.current?.state === 'running') {
          analyser.getByteFrequencyData(bins);
          const sum = bins.reduce((acc, v) => acc + v, 0);
          if (sum > 0) {
            levels = Array.from({ length: 14 }, (_, idx) => {
              const val = bins[idx % 20] / 255;
              return Math.max(0.14, Math.min(1, val * 1.15));
            });
          }
        }
        if (levels.length === 0) {
          // Smooth harmonic visualizer fallback tied cleanly to playback time
          const t = now * 0.004;
          levels = Array.from({ length: 14 }, (_, i) => {
            const wave = 0.25 + 0.48 * Math.abs(Math.sin(t + i * 0.62) * Math.cos(t * 0.65 - i * 0.31));
            return Math.max(0.14, Math.min(0.95, wave));
          });
        }
        setAnalyserLevels(levels);
      }
      visRafRef.current = requestAnimationFrame(tick);
    };

    visRafRef.current = requestAnimationFrame(tick);
    return () => {
      if (visRafRef.current) cancelAnimationFrame(visRafRef.current);
    };
  }, [isPlaying, settings.muted, settings.permanentlyDisabled]);

  const togglePlay = useCallback(() => {
    if (settingsRef.current.permanentlyDisabled) {
      persistSettings({ ...settingsRef.current, permanentlyDisabled: false });
    }
    const deck = getActiveDeck();
    if (!deck) return;

    if (isPlaying) {
      deck.pause();
      setIsPlaying(false);
      persistSettings({ ...settingsRef.current, lastPositionSec: Math.floor(deck.currentTime || 0) });
      return;
    }

    if (!deck.src && currentTrack) {
      crossfadeToTrack(currentTrack, settingsRef.current.lastPositionSec || 0, true);
      return;
    }

    ensureWebAudio();
    deck.volume = effectiveTargetVolume(settingsRef.current);
    deck
      .play()
      .then(() => {
        setIsPlaying(true);
        setAutoplayBlocked(false);
      })
      .catch(() => {
        setAutoplayBlocked(true);
      });
  }, [crossfadeToTrack, currentTrack, effectiveTargetVolume, ensureWebAudio, getActiveDeck, isPlaying, persistSettings]);

  const playTrack = useCallback(
    (trackId: string, startSec = 0) => {
      const target = tracks.find((t) => t.id === trackId);
      if (!target) return;
      if (settingsRef.current.permanentlyDisabled) {
        persistSettings({ ...settingsRef.current, permanentlyDisabled: false });
      }
      crossfadeToTrack(target, startSec, true);
    },
    [crossfadeToTrack, persistSettings, tracks]
  );

  const nextTrack = useCallback(() => {
    const nxt = pickNextTrack(1);
    if (nxt) crossfadeToTrack(nxt, 0, isPlaying || !settingsRef.current.permanentlyDisabled);
  }, [crossfadeToTrack, isPlaying, pickNextTrack]);

  const prevTrack = useCallback(() => {
    const deck = getActiveDeck();
    if (deck && deck.currentTime > 4) {
      deck.currentTime = 0;
      setCurrentTimeSec(0);
      return;
    }
    const prv = pickNextTrack(-1);
    if (prv) crossfadeToTrack(prv, 0, isPlaying || !settingsRef.current.permanentlyDisabled);
  }, [crossfadeToTrack, getActiveDeck, isPlaying, pickNextTrack]);

  const seek = useCallback(
    (seconds: number) => {
      const deck = getActiveDeck();
      if (!deck) return;
      const clamped = Math.max(0, Math.min(durationSec || 64, seconds));
      deck.currentTime = clamped;
      setCurrentTimeSec(clamped);
      saveMusicSettings({ ...settingsRef.current, lastPositionSec: Math.floor(clamped) });
    },
    [durationSec, getActiveDeck]
  );

  const setVolume = useCallback(
    (vol: number) => {
      const clamped = Math.max(0, Math.min(1, vol));
      const next: MusicSettings = {
        ...settingsRef.current,
        volume: clamped,
        muted: clamped === 0 ? true : false,
      };
      persistSettings(next);
    },
    [persistSettings]
  );

  const toggleMute = useCallback(() => {
    const s = settingsRef.current;
    const nextMuted = !s.muted;
    persistSettings({ ...s, muted: nextMuted });
  }, [persistSettings]);

  const togglePermanentlyDisabled = useCallback(() => {
    const s = settingsRef.current;
    const nextDisabled = !s.permanentlyDisabled;
    persistSettings({ ...s, permanentlyDisabled: nextDisabled });
    if (nextDisabled) {
      deckARef.current?.pause();
      deckBRef.current?.pause();
      setIsPlaying(false);
    }
  }, [persistSettings]);

  const toggleShuffle = useCallback(() => {
    persistSettings({ ...settingsRef.current, shuffle: !settingsRef.current.shuffle });
  }, [persistSettings]);

  const cycleRepeat = useCallback(() => {
    const order: MusicSettings['repeat'][] = ['all', 'one', 'off'];
    const idx = order.indexOf(settingsRef.current.repeat);
    persistSettings({ ...settingsRef.current, repeat: order[(idx + 1) % order.length] });
  }, [persistSettings]);

  const selectPlaylist = useCallback(
    (playlistId: string) => {
      persistSettings({ ...settingsRef.current, activePlaylistId: playlistId });
    },
    [persistSettings]
  );

  const createPlaylist = useCallback(
    async (name: string) => {
      const trimmed = name.trim();
      if (!trimmed) return;
      const pl: MusicPlaylist = {
        id: `pl_${Date.now().toString(36)}`,
        name: trimmed.slice(0, 40),
        trackIds: currentTrack ? [currentTrack.id] : [],
        isDefault: false,
      };
      await putPlaylist(pl);
      setPlaylists((prev) => {
        const next = [...prev, pl];
        if (user) {
          apiFetch('/api/music/sync', {
            method: 'PUT',
            body: JSON.stringify({ preferences: settingsRef.current, playlists: next }),
          }).catch(() => {});
        }
        return next;
      });
      persistSettings({ ...settingsRef.current, activePlaylistId: pl.id });
    },
    [apiFetch, currentTrack, persistSettings, user]
  );

  const setDefaultPlaylist = useCallback(
    (playlistId: string) => {
      persistSettings({ ...settingsRef.current, defaultPlaylistId: playlistId });
      setPlaylists((prev) => {
        const next = prev.map((p) => ({ ...p, isDefault: p.id === playlistId }));
        next.forEach((p) => putPlaylist(p).catch(() => {}));
        return next;
      });
    },
    [persistSettings]
  );

  const reorderPlaylistTracks = useCallback(
    async (playlistId: string, orderedTrackIds: string[]) => {
      setPlaylists((prev) => {
        const next = prev.map((p) => (p.id === playlistId ? { ...p, trackIds: orderedTrackIds } : p));
        const changed = next.find((p) => p.id === playlistId);
        if (changed) putPlaylist(changed).catch(() => {});
        if (user) {
          apiFetch('/api/music/sync', {
            method: 'PUT',
            body: JSON.stringify({ preferences: settingsRef.current, playlists: next }),
          }).catch(() => {});
        }
        return next;
      });
    },
    [apiFetch, user]
  );

  const addTrackToPlaylist = useCallback(async (playlistId: string, trackId: string) => {
    setPlaylists((prev) => {
      const next = prev.map((p) => {
        if (p.id !== playlistId || p.trackIds.includes(trackId)) return p;
        const updated = { ...p, trackIds: [...p.trackIds, trackId] };
        putPlaylist(updated).catch(() => {});
        return updated;
      });
      return next;
    });
  }, []);

  const uploadLocalTracks = useCallback(
    async (files: FileList | File[]) => {
      const fileList = Array.from(files).filter((f) => SUPPORTED_AUDIO_EXT.test(f.name) || f.type.startsWith('audio/'));
      if (fileList.length === 0) {
        showToast(lang === 'mn' ? 'MP3, WAV, OGG, M4A эсвэл FLAC файл сонгоно уу' : 'Unsupported audio file format');
        return;
      }

      const addedTracks: MusicTrack[] = [];
      for (const file of fileList) {
        const id = `loc_${Date.now().toString(36)}_${Math.random().toString(36).slice(2, 6)}`;
        const tempUrl = URL.createObjectURL(file);
        const dur = await probeAudioDuration(tempUrl);
        objectUrlsRef.current.push(tempUrl);

        const record: StoredTrackRecord = {
          id,
          title: stripAudioExt(file.name),
          artist: lang === 'mn' ? 'Миний сан' : 'Local Library',
          durationSec: dur,
          audioUrl: tempUrl,
          artworkUrl: null,
          isDefault: false,
          isLocal: true,
          sortOrder: 500 + addedTracks.length,
          audioBlob: file,
          createdAt: new Date().toISOString(),
        };

        await putStoredTrack(record);
        addedTracks.push({
          id: record.id,
          title: record.title,
          artist: record.artist,
          durationSec: record.durationSec,
          audioUrl: tempUrl,
          artworkUrl: null,
          isDefault: false,
          isLocal: true,
          sortOrder: record.sortOrder,
        });
      }

      setTracks((prev) => [...prev, ...addedTracks]);

      const targetPlId = activePlaylist?.id || 'default';
      setPlaylists((prev) =>
        prev.map((p) => {
          if (p.id !== targetPlId) return p;
          const updated = { ...p, trackIds: [...p.trackIds, ...addedTracks.map((t) => t.id)] };
          putPlaylist(updated).catch(() => {});
          return updated;
        })
      );

      if (addedTracks[0] && !settingsRef.current.permanentlyDisabled) {
        crossfadeToTrack(addedTracks[0], 0, true);
      }
      showToast(
        lang === 'mn'
          ? `${addedTracks.length} дуу амжилттай нэмэгдлээ`
          : `Added ${addedTracks.length} track(s) to IndexedDB library`
      );
    },
    [activePlaylist?.id, crossfadeToTrack, lang, showToast]
  );

  const updateTrackInfo = useCallback(
    async (trackId: string, patch: { title?: string; artist?: string }, artworkFile?: File | null) => {
      const existingStored = (await loadStoredTracks()).find((t) => t.id === trackId);
      const existingLive = tracks.find((t) => t.id === trackId);
      if (!existingLive) return;

      let nextArtworkUrl = existingLive.artworkUrl;
      let artworkBlob = existingStored?.artworkBlob;
      if (artworkFile) {
        artworkBlob = artworkFile;
        nextArtworkUrl = URL.createObjectURL(artworkFile);
        objectUrlsRef.current.push(nextArtworkUrl);
      }

      const nextTitle = patch.title !== undefined ? patch.title.trim() || existingLive.title : existingLive.title;
      const nextArtist = patch.artist !== undefined ? patch.artist.trim() || existingLive.artist : existingLive.artist;

      const updatedStored: StoredTrackRecord = {
        id: trackId,
        title: nextTitle,
        artist: nextArtist,
        durationSec: existingLive.durationSec,
        audioUrl: existingStored?.audioUrl || existingLive.audioUrl,
        artworkUrl: nextArtworkUrl,
        isDefault: existingLive.isDefault,
        isLocal: existingLive.isLocal,
        sortOrder: existingLive.sortOrder,
        audioBlob: existingStored?.audioBlob,
        artworkBlob,
        createdAt: existingStored?.createdAt || new Date().toISOString(),
      };
      await putStoredTrack(updatedStored);

      setTracks((prev) =>
        prev.map((t) =>
          t.id === trackId ? { ...t, title: nextTitle, artist: nextArtist, artworkUrl: nextArtworkUrl } : t
        )
      );
      showToast(lang === 'mn' ? 'Дууны мэдээлэл хадгалагдлаа' : 'Track metadata updated');
    },
    [lang, showToast, tracks]
  );

  const removeTrack = useCallback(
    async (trackId: string) => {
      await deleteStoredTrack(trackId).catch(() => {});
      setTracks((prev) => prev.filter((t) => t.id !== trackId));
      setPlaylists((prev) =>
        prev.map((p) => {
          const filtered = p.trackIds.filter((id) => id !== trackId);
          const updated = { ...p, trackIds: filtered };
          putPlaylist(updated).catch(() => {});
          return updated;
        })
      );
      if (currentTrackIdRef.current === trackId) {
        const next = tracks.find((t) => t.id !== trackId);
        if (next) crossfadeToTrack(next, 0, isPlaying);
      }
    },
    [crossfadeToTrack, isPlaying, tracks]
  );

  const restoreDefaultSoundtrack = useCallback(async () => {
    await clearDefaultStoredTracks();
    const res = await apiFetch<{ tracks: MusicTrack[] }>('/api/music/defaults').catch(() => ({ tracks: [] }));
    const defaults = res.tracks || [];
    for (const dt of defaults) {
      await putStoredTrack({ ...dt, isDefault: true, createdAt: new Date().toISOString() });
    }

    const stored = await loadStoredTracks();
    const urls: string[] = [];
    const hydrated = stored.map((rec) => hydrateTrackForPlayback(rec, urls));
    objectUrlsRef.current.push(...urls);
    setTracks(hydrated);

    const defPl: MusicPlaylist = {
      id: 'default',
      name: 'NEXORA Ambient',
      trackIds: defaults.map((t) => t.id),
      isDefault: true,
    };
    await putPlaylist(defPl);
    setPlaylists((prev) => {
      const others = prev.filter((p) => p.id !== 'default').map((p) => ({ ...p, isDefault: false }));
      others.forEach((p) => putPlaylist(p).catch(() => {}));
      return [defPl, ...others];
    });
    persistSettings({
      ...settingsRef.current,
      activePlaylistId: 'default',
      defaultPlaylistId: 'default',
      lastTrackId: defaults[0]?.id || null,
      lastPositionSec: 0,
    });
    if (defaults[0]) {
      crossfadeToTrack(defaults[0], 0, !settingsRef.current.permanentlyDisabled && !settingsRef.current.muted);
    }
    showToast(lang === 'mn' ? 'Анхдагч ая сэргээгдлээ' : 'Default ambient soundtrack restored');
  }, [apiFetch, crossfadeToTrack, lang, persistSettings, showToast]);

  // Keep clean reference to deletePlaylist unused-check avoided if needed
  void deletePlaylist;

  return (
    <MusicContext.Provider
      value={{
        tracks,
        playlists,
        activePlaylist,
        playlistTracks,
        currentTrack,
        settings,
        isPlaying,
        isPanelOpen,
        setIsPanelOpen,
        currentTimeSec,
        durationSec,
        analyserLevels,
        autoplayBlocked,
        togglePlay,
        playTrack,
        nextTrack,
        prevTrack,
        seek,
        setVolume,
        toggleMute,
        togglePermanentlyDisabled,
        toggleShuffle,
        cycleRepeat,
        selectPlaylist,
        createPlaylist,
        setDefaultPlaylist,
        reorderPlaylistTracks,
        addTrackToPlaylist,
        uploadLocalTracks,
        updateTrackInfo,
        removeTrack,
        restoreDefaultSoundtrack,
      }}
    >
      {children}
    </MusicContext.Provider>
  );
}

export function useMusic() {
  const ctx = useContext(MusicContext);
  if (!ctx) throw new Error('useMusic must be used inside MusicProvider');
  return ctx;
}
