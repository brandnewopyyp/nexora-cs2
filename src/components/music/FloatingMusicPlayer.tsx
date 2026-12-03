import { useEffect, useRef, useState } from 'react';
import type { DragEvent, FormEvent } from 'react';
import { AnimatePresence, motion, useReducedMotion } from 'motion/react';
import {
  ChevronDown,
  Disc3,
  GripVertical,
  ImagePlus,
  ListMusic,
  Music,
  Pause,
  Pencil,
  Play,
  Plus,
  Power,
  Repeat,
  Repeat1,
  RotateCcw,
  Shuffle,
  SkipBack,
  SkipForward,
  Star,
  Trash2,
  Upload,
  Volume2,
  VolumeX,
  X,
} from 'lucide-react';
import { useMusic } from '../../context/MusicContext';
import { useNexora } from '../../context/NexoraContext';
import { SPRING_SNAPPY } from '../ui/MotionPrimitives';
import type { MusicTrack } from '../../types/nexora';

function formatTime(sec: number): string {
  const safe = Math.max(0, Math.floor(sec || 0));
  const m = Math.floor(safe / 60);
  const s = safe % 60;
  return `${m}:${s < 10 ? '0' : ''}${s}`;
}

export function FloatingMusicPlayer() {
  const { lang } = useNexora();
  const {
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
    uploadLocalTracks,
    updateTrackInfo,
    removeTrack,
    restoreDefaultSoundtrack,
  } = useMusic();

  const reduceMotion = useReducedMotion();
  const fileInputRef = useRef<HTMLInputElement | null>(null);
  const artworkInputRef = useRef<HTMLInputElement | null>(null);

  const [tab, setTab] = useState<'player' | 'library'>('player');
  const [newPlaylistName, setNewPlaylistName] = useState('');
  const [editingTrack, setEditingTrack] = useState<MusicTrack | null>(null);
  const [editTitle, setEditTitle] = useState('');
  const [editArtist, setEditArtist] = useState('');
  const [editArtworkFile, setEditArtworkFile] = useState<File | null>(null);
  const [dragTrackId, setDragTrackId] = useState<string | null>(null);
  const [hiddenOnMobileScroll, setHiddenOnMobileScroll] = useState(false);
  const lastScrollY = useRef(0);

  useEffect(() => {
    const onScroll = () => {
      const y = window.scrollY;
      const isMobile = window.innerWidth < 1024;
      if (!isMobile || isPanelOpen) {
        setHiddenOnMobileScroll(false);
      } else if (y > 90 && y > lastScrollY.current + 6) {
        setHiddenOnMobileScroll(true);
      } else if (y < lastScrollY.current - 4 || y < 56) {
        setHiddenOnMobileScroll(false);
      }
      lastScrollY.current = y;
    };
    window.addEventListener('scroll', onScroll, { passive: true });
    return () => window.removeEventListener('scroll', onScroll);
  }, [isPanelOpen]);

  const openEditTrack = (tr: MusicTrack) => {
    setEditingTrack(tr);
    setEditTitle(tr.title);
    setEditArtist(tr.artist);
    setEditArtworkFile(null);
  };

  const handleSaveEdit = async (e: FormEvent) => {
    e.preventDefault();
    if (!editingTrack) return;
    await updateTrackInfo(
      editingTrack.id,
      { title: editTitle, artist: editArtist },
      editArtworkFile
    );
    setEditingTrack(null);
  };

  const handleCreatePlaylist = async (e: FormEvent) => {
    e.preventDefault();
    if (!newPlaylistName.trim()) return;
    await createPlaylist(newPlaylistName);
    setNewPlaylistName('');
  };

  const handleDropReorder = (targetId: string) => {
    if (!dragTrackId || dragTrackId === targetId || !activePlaylist) {
      setDragTrackId(null);
      return;
    }
    const ids = [...activePlaylist.trackIds];
    const fromIdx = ids.indexOf(dragTrackId);
    const toIdx = ids.indexOf(targetId);
    if (fromIdx < 0 || toIdx < 0) {
      setDragTrackId(null);
      return;
    }
    const [moved] = ids.splice(fromIdx, 1);
    ids.splice(toIdx, 0, moved);
    reorderPlaylistTracks(activePlaylist.id, ids);
    setDragTrackId(null);
  };

  const pct = durationSec > 0 ? Math.min(100, (currentTimeSec / durationSec) * 100) : 0;

  return (
    <div className="fixed bottom-[82px] left-3 lg:bottom-5 lg:left-5 z-50 flex flex-col items-start">
      <input
        ref={fileInputRef}
        type="file"
        multiple
        accept=".mp3,.wav,.ogg,.m4a,.flac,audio/*"
        className="hidden"
        onChange={(e) => {
          if (e.target.files && e.target.files.length > 0) {
            uploadLocalTracks(e.target.files);
            e.target.value = '';
          }
        }}
      />

      <input
        ref={artworkInputRef}
        type="file"
        accept="image/png,image/jpeg,image/webp"
        className="hidden"
        onChange={(e) => {
          const f = e.target.files?.[0] || null;
          setEditArtworkFile(f);
          e.target.value = '';
        }}
      />

      <AnimatePresence mode="wait">
        {!isPanelOpen ? (
          <motion.button
            key="music-collapsed"
            type="button"
            data-testid="music-player-toggle"
            initial={reduceMotion ? false : { opacity: 0, scale: 0.86, y: 10 }}
            animate={
              hiddenOnMobileScroll && !reduceMotion
                ? { opacity: 0, scale: 0.9, y: 72, pointerEvents: 'none' as const }
                : { opacity: 1, scale: 1, y: 0, pointerEvents: 'auto' as const }
            }
            exit={reduceMotion ? undefined : { opacity: 0, scale: 0.86, y: 8 }}
            whileHover={{ scale: 1.05 }}
            whileTap={{ scale: 0.94 }}
            transition={SPRING_SNAPPY}
            onClick={() => setIsPanelOpen(true)}
            aria-label={lang === 'mn' ? 'Хөгжим тоглуулагч нээх' : 'Open music player'}
            className="group hidden lg:flex h-11 items-center gap-2.5 rounded-full border border-[var(--nx-border)] nx-glass-chrome nx-glass-rim px-3.5 text-xs text-white shadow-[0_14px_38px_-8px_rgba(0,0,0,0.86)] hover:border-[var(--nx-accent)]/60 transition-colors"
          >
            {isPlaying && !settings.muted && !settings.permanentlyDisabled ? (
              <span className="flex h-4 items-end gap-[2px]" aria-hidden="true">
                {analyserLevels.slice(0, 4).map((lv, idx) => (
                  <span
                    key={idx}
                    className="w-[3px] rounded-full bg-[var(--nx-accent)] transition-all duration-75"
                    style={{ height: `${Math.max(4, Math.round(lv * 16))}px` }}
                  />
                ))}
              </span>
            ) : (
              <Music
                className={`h-4 w-4 ${
                  settings.permanentlyDisabled ? 'text-[var(--nx-muted)]' : 'text-[var(--nx-accent)]'
                }`}
              />
            )}
            <span className="hidden sm:inline max-w-[130px] truncate font-medium text-white/90">
              {settings.permanentlyDisabled
                ? lang === 'mn'
                  ? 'Дуу хаалттай'
                  : 'Music Off'
                : currentTrack?.title || 'NEXORA Audio'}
            </span>
          </motion.button>
        ) : (
          <motion.div
            key="music-expanded"
            data-testid="music-player-panel"
            initial={reduceMotion ? false : { opacity: 0, scale: 0.92, y: 18 }}
            animate={{ opacity: 1, scale: 1, y: 0 }}
            exit={reduceMotion ? undefined : { opacity: 0, scale: 0.92, y: 16 }}
            transition={SPRING_SNAPPY}
            className="w-[calc(100vw-24px)] max-w-[356px] overflow-hidden rounded-[26px] border border-[var(--nx-border)] nx-glass-overlay nx-glass-rim text-white shadow-[0_28px_72px_-14px_rgba(0,0,0,0.94)]"
          >
            {/* Header Strip */}
            <div className="flex items-center justify-between border-b border-white/10 px-4 py-2.5">
              <div className="flex items-center gap-2">
                <button
                  type="button"
                  onClick={() => setTab('player')}
                  className={`rounded-md px-2 py-1 text-[11px] font-semibold transition-colors ${
                    tab === 'player' ? 'bg-[var(--nx-accent)]/20 text-[var(--nx-accent)]' : 'text-[var(--nx-muted)] hover:text-white'
                  }`}
                >
                  {lang === 'mn' ? 'Тоглуулагч' : 'Player'}
                </button>
                <button
                  type="button"
                  onClick={() => setTab('library')}
                  className={`inline-flex items-center gap-1 rounded-md px-2 py-1 text-[11px] font-semibold transition-colors ${
                    tab === 'library' ? 'bg-[var(--nx-accent)]/20 text-[var(--nx-accent)]' : 'text-[var(--nx-muted)] hover:text-white'
                  }`}
                >
                  <ListMusic className="h-3 w-3" />
                  <span>{lang === 'mn' ? `Сан (${playlistTracks.length})` : `Library (${playlistTracks.length})`}</span>
                </button>
              </div>

              <div className="flex items-center gap-1">
                <button
                  type="button"
                  onClick={togglePermanentlyDisabled}
                  title={
                    settings.permanentlyDisabled
                      ? lang === 'mn'
                        ? 'Арын хөгжим асаах'
                        : 'Enable background music'
                      : lang === 'mn'
                      ? 'Арын хөгжим бүрмөсөн унтраах'
                      : 'Disable background music'
                  }
                  className={`rounded-md p-1.5 transition-colors ${
                    settings.permanentlyDisabled
                      ? 'bg-[#F05252]/15 text-[#F05252]'
                      : 'text-[var(--nx-muted)] hover:bg-white/10 hover:text-white'
                  }`}
                >
                  <Power className="h-3.5 w-3.5" />
                </button>
                <button
                  type="button"
                  onClick={() => setIsPanelOpen(false)}
                  aria-label="Collapse music player"
                  className="rounded-md p-1.5 text-[var(--nx-muted)] hover:bg-white/10 hover:text-white transition-colors"
                >
                  <ChevronDown className="h-4 w-4" />
                </button>
              </div>
            </div>

            {tab === 'player' ? (
              <div className="p-4 space-y-3.5">
                {/* Album Artwork + Track Info */}
                <div className="flex items-center gap-3">
                  <div className="relative h-14 w-14 shrink-0 overflow-hidden rounded-xl border border-white/12 bg-[#121622] flex items-center justify-center">
                    {currentTrack?.artworkUrl ? (
                      <img
                        src={currentTrack.artworkUrl}
                        alt={currentTrack.title}
                        referrerPolicy="no-referrer"
                        className="h-full w-full object-cover"
                      />
                    ) : (
                      <Disc3 className={`h-7 w-7 text-[var(--nx-accent)] ${isPlaying ? 'animate-spin' : ''}`} />
                    )}
                  </div>

                  <div className="min-w-0 flex-1">
                    <div className="flex items-center justify-between gap-1.5">
                      <h3 className="truncate font-display text-sm font-bold text-white">
                        {currentTrack?.title || (lang === 'mn' ? 'Дуу сонгоогүй' : 'No Track Loaded')}
                      </h3>
                      {currentTrack && (
                        <button
                          type="button"
                          onClick={() => openEditTrack(currentTrack)}
                          className="shrink-0 rounded p-1 text-[var(--nx-muted)] hover:bg-white/10 hover:text-white"
                          title={lang === 'mn' ? 'Дуу засах' : 'Edit song info'}
                        >
                          <Pencil className="h-3 w-3" />
                        </button>
                      )}
                    </div>
                    <p className="truncate text-xs text-[var(--nx-muted)]">
                      {currentTrack?.artist || 'NEXORA Sound Lab'}
                    </p>
                    {autoplayBlocked && !settings.muted && !settings.permanentlyDisabled && (
                      <p className="mt-0.5 text-[10px] text-[#F2CB7B]">
                        {lang === 'mn' ? 'Тоглуулах дээр дарна уу' : 'Click Play to start audio'}
                      </p>
                    )}
                  </div>
                </div>

                {/* Live Audio Visualizer Bars */}
                <div
                  className="flex h-7 items-end justify-between gap-1 rounded-xl border border-white/10 bg-black/35 px-2.5 py-1.5"
                  aria-hidden="true"
                >
                  {analyserLevels.map((lv, idx) => (
                    <span
                      key={idx}
                      className="flex-1 rounded-full transition-all duration-75"
                      style={{
                        height: `${Math.max(15, Math.round(lv * 100))}%`,
                        backgroundColor:
                          isPlaying && !settings.muted && !settings.permanentlyDisabled
                            ? 'var(--nx-accent)'
                            : 'rgba(255,255,255,0.16)',
                        opacity: isPlaying ? 0.55 + lv * 0.45 : 0.4,
                      }}
                    />
                  ))}
                </div>

                {/* Seekable Playback Progress */}
                <div className="space-y-1">
                  <input
                    type="range"
                    min={0}
                    max={Math.max(1, durationSec)}
                    step={0.5}
                    value={Math.min(currentTimeSec, durationSec || 1)}
                    onChange={(e) => seek(Number(e.target.value))}
                    aria-label="Seek track position"
                    className="w-full h-1.5 accent-[var(--nx-accent)] cursor-pointer"
                    style={{
                      background: `linear-gradient(90deg, var(--nx-accent) ${pct}%, rgba(255,255,255,0.14) ${pct}%)`,
                    }}
                  />
                  <div className="flex items-center justify-between font-mono text-[10px] text-[var(--nx-muted)] tabular-nums">
                    <span>{formatTime(currentTimeSec)}</span>
                    <span>{formatTime(durationSec)}</span>
                  </div>
                </div>

                {/* Main Transport Controls */}
                <div className="flex items-center justify-between">
                  <button
                    type="button"
                    onClick={toggleShuffle}
                    title={lang === 'mn' ? 'Холих' : 'Shuffle'}
                    className={`rounded-lg p-2 transition-colors ${
                      settings.shuffle ? 'bg-[var(--nx-accent)]/20 text-[var(--nx-accent)]' : 'text-[var(--nx-muted)] hover:text-white'
                    }`}
                  >
                    <Shuffle className="h-3.5 w-3.5" />
                  </button>

                  <div className="flex items-center gap-2">
                    <button
                      type="button"
                      onClick={prevTrack}
                      aria-label="Previous track"
                      className="rounded-lg p-2 text-white/80 hover:bg-white/10 hover:text-white transition-colors"
                    >
                      <SkipBack className="h-4 w-4" />
                    </button>

                    <button
                      type="button"
                      onClick={togglePlay}
                      aria-label={isPlaying ? 'Pause' : 'Play'}
                      className="flex h-9 w-9 items-center justify-center rounded-full bg-[var(--nx-accent)] text-white shadow-lg hover:brightness-110 transition-all"
                    >
                      {isPlaying ? <Pause className="h-4 w-4" /> : <Play className="h-4 w-4 ml-0.5" />}
                    </button>

                    <button
                      type="button"
                      onClick={nextTrack}
                      aria-label="Next track"
                      className="rounded-lg p-2 text-white/80 hover:bg-white/10 hover:text-white transition-colors"
                    >
                      <SkipForward className="h-4 w-4" />
                    </button>
                  </div>

                  <button
                    type="button"
                    onClick={cycleRepeat}
                    title={`Repeat: ${settings.repeat}`}
                    className={`rounded-lg p-2 transition-colors ${
                      settings.repeat !== 'off'
                        ? 'bg-[var(--nx-accent)]/20 text-[var(--nx-accent)]'
                        : 'text-[var(--nx-muted)] hover:text-white'
                    }`}
                  >
                    {settings.repeat === 'one' ? <Repeat1 className="h-3.5 w-3.5" /> : <Repeat className="h-3.5 w-3.5" />}
                  </button>
                </div>

                {/* Volume & Mute Row (Default 10%) */}
                <div className="flex items-center gap-2.5 border-t border-white/10 pt-3">
                  <button
                    type="button"
                    onClick={toggleMute}
                    aria-label={settings.muted ? 'Unmute' : 'Mute'}
                    className="rounded-md p-1 text-[var(--nx-muted)] hover:text-white"
                  >
                    {settings.muted || settings.volume === 0 ? (
                      <VolumeX className="h-4 w-4 text-[#F05252]" />
                    ) : (
                      <Volume2 className="h-4 w-4 text-[var(--nx-accent)]" />
                    )}
                  </button>
                  <input
                    type="range"
                    min={0}
                    max={100}
                    value={settings.muted ? 0 : Math.round(settings.volume * 100)}
                    onChange={(e) => setVolume(Number(e.target.value) / 100)}
                    aria-label="Music volume"
                    className="flex-1 h-1 accent-[var(--nx-accent)] cursor-pointer"
                  />
                  <span className="w-8 text-right font-mono text-[10px] text-[var(--nx-muted)] tabular-nums">
                    {settings.muted ? '0%' : `${Math.round(settings.volume * 100)}%`}
                  </span>
                </div>
              </div>
            ) : (
              <div className="p-3.5 space-y-3 max-h-[380px] flex flex-col">
                {/* Playlist Selector + Default Toggle */}
                <div className="flex items-center gap-1.5">
                  <select
                    value={activePlaylist?.id || 'default'}
                    onChange={(e) => selectPlaylist(e.target.value)}
                    className="flex-1 rounded-xl border border-white/12 bg-black/40 px-2.5 py-1.5 text-xs text-white focus:border-[var(--nx-accent)] focus:outline-none"
                  >
                    {playlists.map((pl) => (
                      <option key={pl.id} value={pl.id}>
                        {pl.name} ({pl.trackIds.length})
                      </option>
                    ))}
                  </select>

                  {activePlaylist && (
                    <button
                      type="button"
                      onClick={() => setDefaultPlaylist(activePlaylist.id)}
                      title={lang === 'mn' ? 'Үндсэн жагсаалт болгох' : 'Set as default playlist'}
                      className={`rounded-xl border border-white/12 p-1.5 transition-colors ${
                        settings.defaultPlaylistId === activePlaylist.id
                          ? 'text-[#F2CB7B] border-[#F2CB7B]/50'
                          : 'text-[var(--nx-muted)] hover:text-white'
                      }`}
                    >
                      <Star className="h-3.5 w-3.5" />
                    </button>
                  )}
                </div>

                {/* New Playlist Form */}
                <form onSubmit={handleCreatePlaylist} className="flex items-center gap-1.5">
                  <input
                    value={newPlaylistName}
                    onChange={(e) => setNewPlaylistName(e.target.value)}
                    placeholder={lang === 'mn' ? 'Шинэ жагсаалтын нэр...' : 'New playlist name...'}
                    className="flex-1 rounded-xl border border-white/10 bg-black/40 px-2.5 py-1.5 text-xs text-white placeholder:text-[var(--nx-muted)] focus:border-[var(--nx-accent)] focus:outline-none"
                  />
                  <button
                    type="submit"
                    className="inline-flex items-center gap-1 rounded-lg bg-white/10 px-2.5 py-1.5 text-xs font-medium hover:bg-white/20"
                  >
                    <Plus className="h-3.5 w-3.5" />
                  </button>
                </form>

                {/* Track Queue with Drag & Drop Reorder */}
                <div className="flex-1 overflow-y-auto space-y-1 pr-0.5 max-h-48">
                  {playlistTracks.map((tr) => {
                    const active = currentTrack?.id === tr.id;
                    return (
                      <div
                        key={tr.id}
                        draggable
                        onDragStart={() => setDragTrackId(tr.id)}
                        onDragOver={(e: DragEvent) => e.preventDefault()}
                        onDrop={() => handleDropReorder(tr.id)}
                        className={`group flex items-center gap-2 rounded-lg px-2 py-1.5 text-xs transition-colors ${
                          active ? 'bg-[var(--nx-accent)]/18 text-white' : 'hover:bg-white/8 text-white/85'
                        }`}
                      >
                        <GripVertical className="h-3.5 w-3.5 shrink-0 cursor-grab text-[var(--nx-muted)]" />
                        <button
                          type="button"
                          onClick={() => playTrack(tr.id)}
                          className="min-w-0 flex-1 text-left"
                        >
                          <div className="truncate font-medium">{tr.title}</div>
                          <div className="truncate text-[10px] text-[var(--nx-muted)]">
                            {tr.artist} · {formatTime(tr.durationSec)}
                          </div>
                        </button>
                        <button
                          type="button"
                          onClick={() => openEditTrack(tr)}
                          className="rounded p-1 text-[var(--nx-muted)] opacity-0 group-hover:opacity-100 hover:text-white"
                          title={lang === 'mn' ? 'Засах' : 'Edit'}
                        >
                          <Pencil className="h-3 w-3" />
                        </button>
                        <button
                          type="button"
                          onClick={() => removeTrack(tr.id)}
                          className="rounded p-1 text-[var(--nx-muted)] opacity-0 group-hover:opacity-100 hover:text-[#F05252]"
                          title={lang === 'mn' ? 'Устгах' : 'Remove'}
                        >
                          <Trash2 className="h-3 w-3" />
                        </button>
                      </div>
                    );
                  })}
                </div>

                {/* Upload & Restore Footer */}
                <div className="flex items-center gap-2 border-t border-white/10 pt-2.5">
                  <button
                    type="button"
                    onClick={() => fileInputRef.current?.click()}
                    className="flex-1 inline-flex items-center justify-center gap-1.5 rounded-lg bg-[var(--nx-accent)] px-3 py-1.5 text-xs font-semibold text-white hover:brightness-110"
                  >
                    <Upload className="h-3.5 w-3.5" />
                    <span>{lang === 'mn' ? 'Дуу хуулах' : 'Upload Audio'}</span>
                  </button>
                  <button
                    type="button"
                    onClick={restoreDefaultSoundtrack}
                    title={lang === 'mn' ? 'Анхдагч сан сэргээх' : 'Restore default soundtrack'}
                    className="inline-flex items-center gap-1 rounded-lg border border-white/12 bg-white/5 px-2.5 py-1.5 text-xs text-[var(--nx-muted)] hover:text-white"
                  >
                    <RotateCcw className="h-3.5 w-3.5" />
                    <span>{lang === 'mn' ? 'Сэргээх' : 'Restore'}</span>
                  </button>
                </div>
              </div>
            )}

            {/* Inline Track Edit Modal */}
            <AnimatePresence>
              {editingTrack && (
                <motion.form
                  initial={{ opacity: 0, y: 8 }}
                  animate={{ opacity: 1, y: 0 }}
                  exit={{ opacity: 0, y: 8 }}
                  onSubmit={handleSaveEdit}
                  className="border-t border-white/12 bg-[#0D101B] p-3.5 space-y-2.5"
                >
                  <div className="flex items-center justify-between text-xs font-semibold">
                    <span>{lang === 'mn' ? 'Дууны мэдээлэл засах' : 'Edit Track Metadata'}</span>
                    <button
                      type="button"
                      onClick={() => setEditingTrack(null)}
                      className="text-[var(--nx-muted)] hover:text-white"
                    >
                      <X className="h-3.5 w-3.5" />
                    </button>
                  </div>
                  <input
                    required
                    value={editTitle}
                    onChange={(e) => setEditTitle(e.target.value)}
                    placeholder={lang === 'mn' ? 'Дууны нэр' : 'Track title'}
                    className="w-full rounded-lg border border-white/12 bg-[#141826] px-2.5 py-1.5 text-xs text-white focus:border-[var(--nx-accent)] focus:outline-none"
                  />
                  <input
                    required
                    value={editArtist}
                    onChange={(e) => setEditArtist(e.target.value)}
                    placeholder={lang === 'mn' ? 'Уран бүтээлч' : 'Artist'}
                    className="w-full rounded-lg border border-white/12 bg-[#141826] px-2.5 py-1.5 text-xs text-white focus:border-[var(--nx-accent)] focus:outline-none"
                  />
                  <div className="flex items-center justify-between gap-2">
                    <button
                      type="button"
                      onClick={() => artworkInputRef.current?.click()}
                      className="inline-flex items-center gap-1.5 rounded-lg border border-white/12 px-2.5 py-1.5 text-[11px] text-[var(--nx-muted)] hover:text-white"
                    >
                      <ImagePlus className="h-3.5 w-3.5" />
                      <span className="truncate max-w-[140px]">
                        {editArtworkFile ? editArtworkFile.name : lang === 'mn' ? 'Ковер зураг' : 'Upload Cover'}
                      </span>
                    </button>
                    <button
                      type="submit"
                      className="rounded-lg bg-[var(--nx-accent)] px-3 py-1.5 text-xs font-semibold text-white"
                    >
                      {lang === 'mn' ? 'Хадгалах' : 'Save'}
                    </button>
                  </div>
                </motion.form>
              )}
            </AnimatePresence>
          </motion.div>
        )}
      </AnimatePresence>
    </div>
  );
}
