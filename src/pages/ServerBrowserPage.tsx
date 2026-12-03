import { useCallback, useEffect, useMemo, useState } from 'react';
import { AnimatePresence, motion, useReducedMotion } from 'motion/react';
import {
  Check,
  Copy,
  Crosshair,
  ExternalLink,
  Eye,
  LayoutGrid,
  List,
  Play,
  RefreshCw,
  Search,
  Server,
  ShieldCheck,
  Swords,
  Table,
  Users,
  X,
} from 'lucide-react';
import { useNexora } from '../context/NexoraContext';
import { useRealtime } from '../context/RealtimeContext';
import { formatUlaanbaatarDate } from '../i18n/translations';
import { CinematicModeCard, GAME_MODE_CARDS } from '../components/ui/CinematicModeCard';
import { PlayServerCard } from '../components/play/PlayServerCard';
import { RankBadge, RoleBadges } from '../components/ranks/RankBadge';
import { EloProgressBar } from '../components/ranks/RankBadge';
import {
  AnimatedTabs,
  EASE_EXPO,
  InteractiveCard,
  MagneticButton,
  MagneticLink,
  SkeletonBlock,
  SPRING_SNAPPY,
} from '../components/ui/MotionPrimitives';
import { SteamIcon } from '../components/ui/SteamIcon';
import { formatMapDisplayName, preloadPriorityMapImages, resolveMapImage } from '../utils/cs2Maps';
import type { MatchmakingQueueRecord, ServerRecord } from '../types/nexora';

type ViewMode = 'grid' | 'list' | 'table';
type SortKey = 'players' | 'latency' | 'activity';

export function ServerBrowserPage({ initialMode }: { initialMode?: string | null }) {
  const { servers, refreshData, apiFetch, user, setAuthModalOpen, navigate, lang, t, showToast } = useNexora();
  const { activeLobby, activeParty, onEvent, refreshActiveLobby } = useRealtime();
  const reduceMotion = useReducedMotion();

  const [viewMode, setViewMode] = useState<ViewMode>('grid');
  const [search, setSearch] = useState('');
  const [modeFilter, setModeFilter] = useState(initialMode || 'All');
  const [mapFilter, setMapFilter] = useState('All');
  const [favoritesOnly, setFavoritesOnly] = useState(false);
  const [hideEmpty, setHideEmpty] = useState(false);
  const [hideFull, setHideFull] = useState(false);
  const [sortBy, setSortBy] = useState<SortKey>('players');
  const [refreshing, setRefreshing] = useState(false);
  const [copiedId, setCopiedId] = useState<string | null>(null);
  const [selectedServer, setSelectedServer] = useState<ServerRecord | null>(null);
  const [queues, setQueues] = useState<MatchmakingQueueRecord[]>([]);
  const [myQueueId, setMyQueueId] = useState<string | null>(null);
  const [queueBusy, setQueueBusy] = useState(false);

  const loadQueues = async () => {
    try {
      const res = await apiFetch<{ queues: MatchmakingQueueRecord[]; myQueue: { queueId: string } | null }>(
        '/api/matchmaking/queues'
      );
      setQueues(res.queues || []);
      setMyQueueId(res.myQueue?.queueId || null);
    } catch {
      // ignore
    }
  };

  useEffect(() => {
    preloadPriorityMapImages();
  }, []);

  useEffect(() => {
    loadQueues();
  }, [user?.id]);

  useEffect(() => {
    return onEvent((evt) => {
      if (evt.eventType === 'queue_updated' || evt.eventType === 'match_found' || evt.eventType === 'lobby_updated') {
        loadQueues();
      }
    });
  }, [onEvent]);

  const handleJoinQueue = async (queueId: string) => {
    if (!user) return setAuthModalOpen(true);
    setQueueBusy(true);
    try {
      const res = await apiFetch<{ ok: boolean; matchedLobbyId?: string | null }>('/api/matchmaking/queue/join', {
        method: 'POST',
        body: JSON.stringify({ queueId }),
      });
      await Promise.all([loadQueues(), refreshActiveLobby()]);
      if (res.matchedLobbyId) {
        navigate('match-lobby', res.matchedLobbyId);
      } else {
        showToast(lang === 'mn' ? 'Тоглолтын дараалалд орлоо' : 'Entered live matchmaking queue');
      }
    } catch (err) {
      showToast((err as Error).message);
    } finally {
      setQueueBusy(false);
    }
  };

  const handleLeaveQueue = async () => {
    setQueueBusy(true);
    try {
      await apiFetch('/api/matchmaking/queue/leave', { method: 'POST' });
      await loadQueues();
      showToast(lang === 'mn' ? 'Дарааллаас гарлаа' : 'Left matchmaking queue');
    } catch (err) {
      showToast((err as Error).message);
    } finally {
      setQueueBusy(false);
    }
  };

  const handleLaunchCustomScrim = async () => {
    if (!user) return setAuthModalOpen(true);
    setQueueBusy(true);
    try {
      const res = await apiFetch<{ ok: boolean; lobby: { id: string } }>('/api/matchmaking/scrim', {
        method: 'POST',
        body: JSON.stringify({ mode: 'Custom Scrim', region: 'MN-UB' }),
      });
      await refreshActiveLobby();
      if (res.lobby?.id) {
        navigate('match-lobby', res.lobby.id);
      }
    } catch (err) {
      showToast((err as Error).message);
    } finally {
      setQueueBusy(false);
    }
  };

  const modes = useMemo(() => ['All', ...Array.from(new Set(servers.map((s) => s.mode)))], [servers]);
  const maps = useMemo(() => ['All', ...Array.from(new Set(servers.map((s) => s.map)))], [servers]);

  const filtered = useMemo(() => {
    const q = search.trim().toLowerCase();
    return servers
      .filter((s) => {
        if (favoritesOnly && !s.isFavorite) return false;
        if (modeFilter !== 'All' && s.mode !== modeFilter) return false;
        if (mapFilter !== 'All' && s.map !== mapFilter) return false;
        if (hideEmpty && s.playersOnline === 0) return false;
        if (hideFull && s.playersOnline >= s.maxPlayers) return false;
        if (q && !s.name.toLowerCase().includes(q) && !s.map.toLowerCase().includes(q) && !s.host.includes(q)) {
          return false;
        }
        return true;
      })
      .sort((a, b) => {
        if (sortBy === 'players') return b.playersOnline - a.playersOnline;
        if (sortBy === 'latency') return (a.latencyMs ?? 9999) - (b.latencyMs ?? 9999);
        return (b.lastCheckedAt || '').localeCompare(a.lastCheckedAt || '');
      });
  }, [favoritesOnly, hideEmpty, hideFull, mapFilter, modeFilter, search, servers, sortBy]);

  const handleRefresh = async () => {
    setRefreshing(true);
    try {
      await apiFetch('/api/servers/refresh', { method: 'POST' });
      await refreshData();
      showToast(lang === 'mn' ? 'Серверүүдийн A2S шалгалт шинэчлэгдлээ' : 'Source A2S probe completed');
    } catch (err) {
      showToast((err as Error).message);
    } finally {
      setRefreshing(false);
    }
  };

  const handleCopy = useCallback(
    (srv: ServerRecord) => {
      const cmd = `connect ${srv.host}:${srv.port}`;
      navigator.clipboard?.writeText(cmd).catch(() => {});
      setCopiedId(srv.id);
      showToast(`${t('copied')}: ${cmd}`);
      setTimeout(() => setCopiedId((p) => (p === srv.id ? null : p)), 1800);
    },
    [showToast, t]
  );

  const handleToggleFav = useCallback(
    async (id: string) => {
      if (!user) {
        setAuthModalOpen(true);
        return;
      }
      try {
        await apiFetch(`/api/servers/${id}/favorite`, { method: 'POST' });
        await refreshData();
      } catch (err) {
        showToast((err as Error).message);
      }
    },
    [apiFetch, refreshData, setAuthModalOpen, showToast, user]
  );

  const handleOpenDetails = useCallback((srv: ServerRecord) => {
    setSelectedServer(srv);
  }, []);

  const handleWatchLobby = useCallback(
    (lobbyId: string) => {
      setSelectedServer(null);
      navigate('match-lobby', lobbyId);
    },
    [navigate]
  );

  return (
    <div className="space-y-6">
      {/* Header */}
      <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-4">
        <div>
          <h1 className="font-display text-2xl font-bold">
            {lang === 'mn' ? 'CS2 Тоглох ба Сервер Хөтөч' : 'Play CS2 · Arenas & Server Browser'}
          </h1>
          <p className="mt-1 text-xs sm:text-sm text-[var(--nx-muted)]">
            {lang === 'mn'
              ? 'Горимын картаар шүүж бодит Source A2S_INFO UDP серверүүд рүү шууд холбогдоорой'
              : 'Filter by visual arena mode and connect directly to live Source A2S_INFO UDP servers'}
          </p>
        </div>

        <div className="flex items-center gap-2">
          <MagneticButton
            variant="secondary"
            strength={3.5}
            onClick={handleRefresh}
            disabled={refreshing}
            className="rounded-xl px-3.5 py-2 text-xs"
          >
            <RefreshCw className={`h-3.5 w-3.5 ${refreshing ? 'animate-spin' : ''}`} />
            <span>{t('refreshServers')}</span>
          </MagneticButton>

          <AnimatedTabs
            layoutGroupId="play-view-tabs"
            active={viewMode}
            onChange={setViewMode}
            items={[
              { id: 'grid', label: lang === 'mn' ? 'Карт' : 'Cards', icon: LayoutGrid },
              { id: 'list', label: lang === 'mn' ? 'Жагсаалт' : 'List', icon: List },
              { id: 'table', label: lang === 'mn' ? 'Хүснэгт' : 'Table', icon: Table },
            ]}
          />
        </div>
      </div>

      {/* Competitive Lobby & Active Rank Standing */}
      <InteractiveCard tilt={false} className="p-4 flex flex-col md:flex-row md:items-center justify-between gap-4">
        {user ? (
          <>
            <div className="flex items-center gap-3 min-w-0">
              <RankBadge rank={user.rank} lang={lang} size="md" showName={false} />
              <div className="min-w-0 space-y-0.5">
                <div className="flex flex-wrap items-center gap-2">
                  <span className="font-display text-sm font-bold text-[var(--nx-text)]">{user.displayName}</span>
                  <RankBadge rank={user.rank} lang={lang} size="xs" />
                  <RoleBadges roles={user.customRoles} lang={lang} max={2} />
                </div>
                <div className="text-xs text-[var(--nx-muted)] tabular-nums">
                  {user.placementMatchesPlayed < 5
                    ? lang === 'mn'
                      ? `Байршуулах тоглолт: ${user.placementMatchesPlayed}/5`
                      : `Placements: ${user.placementMatchesPlayed}/5`
                    : `${user.seasonWins}W / ${user.seasonLosses}L · Peak ${user.peakElo} ELO`}
                </div>
              </div>
            </div>
            <div className="flex-1 max-w-sm">
              <EloProgressBar elo={user.elo} rank={user.rank} nextRank={user.nextRank} lang={lang} />
            </div>
            <div className="flex items-center gap-2 shrink-0">
              <MagneticButton
                variant="secondary"
                onClick={() => navigate('leaderboards')}
                className="rounded-lg px-3 py-1.5 text-xs"
              >
                {lang === 'mn' ? 'Чансаа' : 'Ladder'}
              </MagneticButton>
              <MagneticButton
                variant="secondary"
                onClick={() => navigate('matches')}
                className="rounded-lg px-3 py-1.5 text-xs"
              >
                {lang === 'mn' ? 'Түүх' : 'Matches'}
              </MagneticButton>
            </div>
          </>
        ) : (
          <div className="flex w-full flex-col sm:flex-row sm:items-center justify-between gap-3">
            <div className="text-xs text-[var(--nx-muted)]">
              {lang === 'mn'
                ? 'Өрсөлдөөнт 5v5 серверүүд дээр тоглож 20 шатлалт NEXORA цолоо ахиулаарай.'
                : 'Sign in with Steam to track your 20-tier NEXORA rank, placement matches, and seasonal ELO across Competitive 5v5 lobbies.'}
            </div>
            <MagneticButton variant="steam" onClick={() => setAuthModalOpen(true)} className="rounded-lg px-4 py-1.5 text-xs shrink-0">
              <SteamIcon className="h-3.5 w-3.5 text-[#66C0F4]" />
              <span>{lang === 'mn' ? 'Steam-ээр нэвтрэх' : 'Sign in with Steam'}</span>
            </MagneticButton>
          </div>
        )}
      </InteractiveCard>

      {/* Live Matchmaking Queues & Custom Scrim Launcher */}
      <section className="space-y-3">
        <div className="flex flex-wrap items-center justify-between gap-2">
          <div className="flex items-center gap-2">
            <Crosshair className="h-4 w-4 text-[var(--nx-accent)]" />
            <span className="text-xs font-semibold uppercase tracking-wider text-[var(--nx-muted)]">
              {lang === 'mn' ? 'Шууд Тоглолтын Дараалал ба Скрим' : 'Live Matchmaking Queues & Custom Scrim'}
            </span>
          </div>
          <div className="flex items-center gap-2">
            {activeLobby && (
              <MagneticButton
                onClick={() => navigate('match-lobby', activeLobby.id)}
                className="rounded-lg bg-[#59D98E] px-3 py-1.5 text-xs font-semibold text-[#06080D]"
              >
                <Play className="h-3.5 w-3.5" />
                <span>{lang === 'mn' ? 'Идэвхтэй Лобби руу орох' : 'Open Active Lobby'}</span>
              </MagneticButton>
            )}
            <MagneticButton
              variant="secondary"
              disabled={queueBusy}
              onClick={handleLaunchCustomScrim}
              className="rounded-lg px-3 py-1.5 text-xs"
            >
              <Swords className="h-3.5 w-3.5 text-[var(--nx-accent)]" />
              <span>{lang === 'mn' ? 'Custom Scrim Лобби үүсгэх' : 'Create Custom Scrim'}</span>
            </MagneticButton>
          </div>
        </div>

        <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-3 gap-3">
          {queues.map((q) => {
            const isQueuedHere = myQueueId === q.id;
            return (
              <InteractiveCard key={q.id} tilt={false} className="p-4 flex flex-col justify-between gap-3">
                <div className="space-y-1">
                  <div className="flex items-center justify-between gap-2 text-[11px]">
                    <span className="font-mono text-[var(--nx-accent)]">
                      {q.teamSize}v{q.teamSize} · {q.region}
                    </span>
                    <span className="inline-flex items-center gap-1 font-mono text-[var(--nx-muted)] tabular-nums">
                      <Users className="h-3 w-3" />
                      {q.queuedCount}/{q.maxPlayers}
                    </span>
                  </div>
                  <div className="font-display text-sm font-bold text-[var(--nx-text)]">
                    {lang === 'mn' ? q.nameMn : q.name}
                  </div>
                  <div className="text-[11px] text-[var(--nx-muted)]">
                    {q.mode} · Min {q.minElo} ELO
                    {activeParty ? ` · Party (${activeParty.members.length})` : ''}
                  </div>
                </div>

                <div className="flex items-center justify-between gap-2 pt-2 border-t border-[var(--nx-border)]">
                  {isQueuedHere ? (
                    <MagneticButton
                      variant="danger"
                      disabled={queueBusy}
                      onClick={handleLeaveQueue}
                      className="w-full rounded-lg py-1.5 text-xs"
                    >
                      {lang === 'mn' ? 'Дарааллаас гарах' : 'Leave Queue'}
                    </MagneticButton>
                  ) : (
                    <MagneticButton
                      disabled={queueBusy || !q.isEnabled || Boolean(activeLobby)}
                      onClick={() => handleJoinQueue(q.id)}
                      className="w-full rounded-lg py-1.5 text-xs"
                    >
                      {!q.isEnabled
                        ? lang === 'mn' ? 'Түр хаалттай' : 'Disabled'
                        : lang === 'mn' ? 'Дараалалд орох' : 'Find Match'}
                    </MagneticButton>
                  )}
                </div>
              </InteractiveCard>
            );
          })}
        </div>
      </section>

      {/* Image-Based Game Mode Filter Cards Inside Play Page */}
      <section className="space-y-3">
        <div className="flex items-center justify-between">
          <span className="text-xs font-semibold uppercase tracking-wider text-[var(--nx-muted)]">
            {lang === 'mn' ? 'Тоглоомын горимоор шүүх' : 'Select Arena Mode'}
          </span>
          {modeFilter !== 'All' && (
            <button
              type="button"
              onClick={() => setModeFilter('All')}
              className="text-xs font-medium text-[var(--nx-accent)] hover:underline"
            >
              {lang === 'mn' ? 'Бүх горимыг харуулах' : 'Show all modes'}
            </button>
          )}
        </div>
        <div className="grid grid-cols-2 sm:grid-cols-3 lg:grid-cols-5 gap-3">
          {GAME_MODE_CARDS.map((card, idx) => {
            const matching = servers.filter((s) => card.matchModes.includes(s.mode));
            const onlinePlayers = matching.reduce(
              (sum, s) => sum + (s.status === 'online' ? s.playersOnline : 0),
              0
            );
            const isSelected = modeFilter === card.modeFilter;
            return (
              <CinematicModeCard
                key={card.id}
                card={card}
                index={idx}
                compact
                active={isSelected}
                onlinePlayers={onlinePlayers}
                serverCount={matching.length}
                lang={lang}
                onSelect={() =>
                  setModeFilter((prev) => (prev === card.modeFilter ? 'All' : card.modeFilter))
                }
              />
            );
          })}
        </div>

        <div className="flex flex-wrap items-center gap-1.5 pt-1">
          {modes.map((m) => (
            <button
              key={m}
              type="button"
              onClick={() => setModeFilter(m)}
              className={`rounded-lg px-2.5 py-1 text-xs font-medium transition-colors whitespace-nowrap ${
                modeFilter === m
                  ? 'bg-[#659BFF] text-white'
                  : 'border border-[var(--nx-border)] bg-[var(--nx-surface-panel)] text-[var(--nx-muted)] hover:text-[var(--nx-text)]'
              }`}
            >
              {m === 'All' ? (lang === 'mn' ? 'Бүх горим' : 'All Modes') : m}
            </button>
          ))}
        </div>
      </section>

      {/* Filters Toolbar */}
      <InteractiveCard tilt={false} className="p-4 grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-5 gap-3">
        <div className="relative z-10 lg:col-span-2 group">
          <Search className="absolute left-3 top-2.5 h-4 w-4 text-[var(--nx-muted)] transition-colors group-focus-within:text-[var(--nx-accent)]" />
          <input
            value={search}
            onChange={(e) => setSearch(e.target.value)}
            placeholder={lang === 'mn' ? 'Нэр, map, IP-аар шүүх...' : 'Filter by name, map, or IP...'}
            className="w-full rounded-lg border border-[var(--nx-border)] bg-[var(--nx-surface-elevated)] pl-9 pr-3 py-2 text-xs text-[var(--nx-text)] focus:border-[var(--nx-accent)] focus:ring-1 focus:ring-[var(--nx-accent)]/40 focus:outline-none transition-all"
          />
        </div>

        <select
          value={modeFilter}
          onChange={(e) => setModeFilter(e.target.value)}
          className="relative z-10 rounded-lg border border-[var(--nx-border)] bg-[var(--nx-surface-elevated)] px-3 py-2 text-xs text-[var(--nx-text)] focus:border-[var(--nx-accent)] focus:outline-none"
        >
          {modes.map((m) => (
            <option key={m} value={m}>
              {m === 'All' ? (lang === 'mn' ? 'Бүх горим' : 'All Modes') : m}
            </option>
          ))}
        </select>

        <select
          value={mapFilter}
          onChange={(e) => setMapFilter(e.target.value)}
          className="relative z-10 rounded-lg border border-[var(--nx-border)] bg-[var(--nx-surface-elevated)] px-3 py-2 text-xs text-[var(--nx-text)] focus:border-[var(--nx-accent)] focus:outline-none"
        >
          {maps.map((m) => (
            <option key={m} value={m}>
              {m === 'All' ? (lang === 'mn' ? 'Бүх газрын зураг' : 'All Maps') : m}
            </option>
          ))}
        </select>

        <select
          value={sortBy}
          onChange={(e) => setSortBy(e.target.value as SortKey)}
          className="relative z-10 rounded-lg border border-[var(--nx-border)] bg-[var(--nx-surface-elevated)] px-3 py-2 text-xs text-[var(--nx-text)] focus:border-[var(--nx-accent)] focus:outline-none"
        >
          <option value="players">{lang === 'mn' ? 'Тоглогчоор эрэмбэлэх' : 'Sort: Players'}</option>
          <option value="latency">{lang === 'mn' ? 'Пингээр эрэмбэлэх' : 'Sort: Latency'}</option>
          <option value="activity">{lang === 'mn' ? 'Шинэчлэлтээр' : 'Sort: Activity'}</option>
        </select>

        <div className="relative z-10 sm:col-span-2 lg:col-span-5 flex flex-wrap items-center gap-4 pt-1 text-xs text-[var(--nx-muted)]">
          <label className="inline-flex items-center gap-1.5 cursor-pointer">
            <input
              type="checkbox"
              checked={favoritesOnly}
              onChange={(e) => setFavoritesOnly(e.target.checked)}
              className="accent-[var(--nx-accent)]"
            />
            <span>{lang === 'mn' ? 'Дуртай серверүүд' : 'Favorites only'}</span>
          </label>
          <label className="inline-flex items-center gap-1.5 cursor-pointer">
            <input
              type="checkbox"
              checked={hideEmpty}
              onChange={(e) => setHideEmpty(e.target.checked)}
              className="accent-[var(--nx-accent)]"
            />
            <span>{lang === 'mn' ? 'Хоосон серверийг нуух' : 'Hide empty'}</span>
          </label>
          <label className="inline-flex items-center gap-1.5 cursor-pointer">
            <input
              type="checkbox"
              checked={hideFull}
              onChange={(e) => setHideFull(e.target.checked)}
              className="accent-[var(--nx-accent)]"
            />
            <span>{lang === 'mn' ? 'Дүүрсэн серверийг нуух' : 'Hide full'}</span>
          </label>
        </div>
      </InteractiveCard>

      {/* Results */}
      {refreshing ? (
        <div className="grid grid-cols-1 md:grid-cols-2 gap-4">
          {[0, 1, 2, 3, 4, 5].map((i) => (
            <SkeletonBlock key={i} className="h-[184px] rounded-[22px]" />
          ))}
        </div>
      ) : filtered.length === 0 ? (
        <InteractiveCard tilt={false} className="p-10 text-center">
          <Server className="h-8 w-8 mx-auto text-[var(--nx-muted)] mb-2" />
          <p className="text-sm font-medium">
            {lang === 'mn' ? 'Шүүлтүүрт тохирох сервер олдсонгүй' : 'No servers match the active filters'}
          </p>
        </InteractiveCard>
      ) : viewMode === 'grid' || viewMode === 'list' ? (
        <div
          data-testid="play-servers-list"
          className={
            viewMode === 'list'
              ? 'grid grid-cols-1 gap-3.5'
              : 'grid grid-cols-1 md:grid-cols-2 gap-4'
          }
        >
          {filtered.map((srv, idx) => (
            <PlayServerCard
              key={srv.id}
              srv={srv}
              index={idx}
              lang={lang}
              variant={viewMode}
              isCopied={copiedId === srv.id}
              onCopy={handleCopy}
              onToggleFav={handleToggleFav}
              onOpenDetails={handleOpenDetails}
              onWatchLobby={handleWatchLobby}
            />
          ))}
        </div>
      ) : (
        <InteractiveCard tilt={false} className="overflow-x-auto">
          <table className="w-full text-left text-xs">
            <thead className="border-b border-[var(--nx-border)] text-[var(--nx-muted)]">
              <tr>
                <th className="py-3 px-4">{lang === 'mn' ? 'Сервер' : 'Server'}</th>
                <th className="py-3 px-3">{lang === 'mn' ? 'Горим' : 'Mode'}</th>
                <th className="py-3 px-3">Map</th>
                <th className="py-3 px-3 text-right">{lang === 'mn' ? 'Тоглогч' : 'Players'}</th>
                <th className="py-3 px-3">{lang === 'mn' ? 'Төлөв' : 'Status'}</th>
                <th className="py-3 px-3">{lang === 'mn' ? 'Шалгасан' : 'Last Update'}</th>
                <th className="py-3 px-4 text-right">{lang === 'mn' ? 'Үйлдэл' : 'Actions'}</th>
              </tr>
            </thead>
            <tbody className="divide-y divide-[var(--nx-border)]">
              {filtered.map((srv, idx) => (
                <motion.tr
                  key={srv.id}
                  initial={reduceMotion ? false : { opacity: 0, x: -6 }}
                  animate={{ opacity: 1, x: 0 }}
                  transition={{ duration: 0.2, delay: idx * 0.02, ease: EASE_EXPO }}
                  className="hover:bg-white/5 transition-colors"
                >
                  <td className="py-2.5 px-4 font-medium">
                    <div className="flex items-center gap-2">
                      {srv.vacSecured && <ShieldCheck className="h-3.5 w-3.5 text-[#59D98E] shrink-0" />}
                      <span className="truncate max-w-[260px]">{srv.name}</span>
                    </div>
                  </td>
                  <td className="py-2.5 px-3 text-[var(--nx-muted)]">{srv.mode}</td>
                  <td className="py-2.5 px-3 font-mono">{srv.map}</td>
                  <td className="py-2.5 px-3 text-right font-mono tabular-nums">
                    {srv.playersOnline}/{srv.maxPlayers}
                  </td>
                  <td className="py-2.5 px-3">
                    <span className={srv.status === 'online' ? 'text-[#59D98E]' : 'text-[var(--nx-muted)]'}>
                      {srv.status}
                    </span>
                  </td>
                  <td className="py-2.5 px-3 text-[var(--nx-muted)]">
                    {formatUlaanbaatarDate(srv.lastCheckedAt, lang)}
                  </td>
                  <td className="py-2.5 px-4 text-right">
                    <div className="inline-flex items-center gap-1.5">
                      <button
                        type="button"
                        onClick={() => handleCopy(srv)}
                        className="rounded border border-white/10 px-2 py-1 hover:bg-white/10"
                      >
                        {copiedId === srv.id ? 'OK' : 'IP'}
                      </button>
                      <a
                        href={`steam://connect/${srv.host}:${srv.port}`}
                        className="rounded bg-[var(--nx-accent)] px-2.5 py-1 text-white font-semibold"
                      >
                        Join
                      </a>
                    </div>
                  </td>
                </motion.tr>
              ))}
            </tbody>
          </table>
        </InteractiveCard>
      )}

      {/* Server Details Modal / Bottom Sheet */}
      <AnimatePresence>
        {selectedServer && (
          <div className="fixed inset-0 z-50 flex items-end sm:items-center justify-center p-0 sm:p-4">
            <motion.div
              initial={{ opacity: 0 }}
              animate={{ opacity: 1 }}
              exit={{ opacity: 0 }}
              onClick={() => setSelectedServer(null)}
              className="fixed inset-0 bg-black/75 backdrop-blur-sm"
            />
            {(() => {
              const modalMap = resolveMapImage({
                status: selectedServer.status,
                currentMap: selectedServer.currentMap ?? selectedServer.map,
              });
              const modalPlayers = selectedServer.playerCount ?? selectedServer.playersOnline ?? 0;
              return (
                <motion.div
                  data-testid="server-details-modal"
                  initial={reduceMotion ? false : { opacity: 0, y: 24, scale: 0.96 }}
                  animate={{ opacity: 1, y: 0, scale: 1 }}
                  exit={reduceMotion ? undefined : { opacity: 0, y: 16, scale: 0.96 }}
                  transition={SPRING_SNAPPY}
                  className="relative z-10 w-full sm:max-w-lg overflow-hidden rounded-t-[24px] sm:rounded-[24px] border border-[var(--nx-border)] nx-glass-overlay nx-glass-rim shadow-2xl"
                >
                  <div className="relative h-44 w-full overflow-hidden bg-[#08090D]">
                    <img
                      src={modalMap.image}
                      alt={modalMap.displayName}
                      referrerPolicy="no-referrer"
                      className="h-full w-full object-cover"
                    />
                    <div className="absolute inset-0 bg-gradient-to-t from-[#0D0F15] via-[#0D0F15]/45 to-transparent" />
                    <button
                      type="button"
                      onClick={() => setSelectedServer(null)}
                      aria-label="Close server details"
                      className="absolute right-3 top-3 flex h-9 w-9 items-center justify-center rounded-full border border-white/20 bg-black/55 text-white hover:bg-black/75"
                    >
                      <X className="h-4 w-4" />
                    </button>
                    <div className="absolute bottom-3 left-4 right-4">
                      <div className="text-[11px] font-semibold text-[#F2CB7B]">
                        {selectedServer.mode} · {selectedServer.region} · {selectedServer.tickrate}T
                      </div>
                      <h2 className="mt-0.5 font-display text-lg font-bold text-white leading-tight">
                        {selectedServer.name}
                      </h2>
                    </div>
                  </div>

                  <div className="p-5 space-y-4">
                    <div className="grid grid-cols-2 gap-3 text-xs">
                      <div className="rounded-xl border border-white/10 bg-white/[0.03] p-3">
                        <div className="text-[var(--nx-muted)]">{lang === 'mn' ? 'Газрын зураг' : 'Map'}</div>
                        <div className="mt-1 font-mono font-bold text-white">
                          {formatMapDisplayName(selectedServer.currentMap ?? selectedServer.map)} (
                          {selectedServer.currentMap ?? selectedServer.map ?? modalMap.mapKey})
                        </div>
                      </div>
                      <div className="rounded-xl border border-white/10 bg-white/[0.03] p-3">
                        <div className="text-[var(--nx-muted)]">{lang === 'mn' ? 'Тоглогч' : 'Players'}</div>
                        <div className="mt-1 font-mono font-bold text-white tabular-nums">
                          {modalPlayers} / {selectedServer.maxPlayers}
                        </div>
                      </div>
                      <div className="rounded-xl border border-white/10 bg-white/[0.03] p-3">
                        <div className="text-[var(--nx-muted)]">{lang === 'mn' ? 'Төлөв' : 'Status'}</div>
                        <div className="mt-1 font-semibold text-white">
                          {selectedServer.status}
                          {selectedServer.latencyMs != null ? ` (${selectedServer.latencyMs}ms)` : ''}
                        </div>
                      </div>
                      <div className="rounded-xl border border-white/10 bg-white/[0.03] p-3">
                        <div className="text-[var(--nx-muted)]">{lang === 'mn' ? 'Хаяг' : 'Endpoint'}</div>
                        <div className="mt-1 font-mono text-white">
                          {selectedServer.host}:{selectedServer.port}
                        </div>
                      </div>
                    </div>

                    {selectedServer.liveScore && (
                      <div className="flex items-center justify-between rounded-xl border border-[#F2CB7B]/35 bg-[#F2CB7B]/10 px-4 py-2.5 text-xs">
                        <span className="font-semibold text-[#F2CB7B]">
                          {lang === 'mn' ? 'Шууд оноо' : 'Live Match Score'}
                        </span>
                        <span className="font-mono font-bold text-white tabular-nums">
                          CT {selectedServer.liveScore.scoreCt} : {selectedServer.liveScore.scoreT} T
                        </span>
                      </div>
                    )}

                    {selectedServer.queryError && (
                      <div className="rounded-xl border border-white/10 bg-white/[0.03] px-3.5 py-2.5 text-xs text-[var(--nx-muted)]">
                        {selectedServer.queryError}
                      </div>
                    )}

                    <div className="flex items-center gap-2.5 pt-1">
                      <MagneticButton
                        variant="secondary"
                        onClick={() => handleCopy(selectedServer)}
                        className="h-11 rounded-xl px-4 text-xs"
                      >
                        {copiedId === selectedServer.id ? (
                          <Check className="h-4 w-4 text-[#59D98E]" />
                        ) : (
                          <Copy className="h-4 w-4" />
                        )}
                        <span>{copiedId === selectedServer.id ? 'Copied' : 'Copy Connect'}</span>
                      </MagneticButton>
                      {selectedServer.activeLobbyId ? (
                        <MagneticButton
                          variant="primary"
                          onClick={() => handleWatchLobby(selectedServer.activeLobbyId!)}
                          className="h-11 flex-1 rounded-xl bg-[#F2CB7B] text-xs font-bold text-[#08090D]"
                        >
                          <Eye className="h-4 w-4" />
                          <span>{lang === 'mn' ? 'Шууд лобби үзэх' : 'Watch Live Match'}</span>
                        </MagneticButton>
                      ) : (
                        <MagneticLink
                          href={`steam://connect/${selectedServer.host}:${selectedServer.port}`}
                          className="h-11 flex-1 rounded-xl bg-[var(--nx-accent)] text-xs font-bold text-white"
                        >
                          <ExternalLink className="h-4 w-4" />
                          <span>{lang === 'mn' ? 'CS2 руу холбогдох' : 'Join CS2 Server'}</span>
                        </MagneticLink>
                      )}
                    </div>
                  </div>
                </motion.div>
              );
            })()}
          </div>
        )}
      </AnimatePresence>
    </div>
  );
}
