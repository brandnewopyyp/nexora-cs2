import { useCallback, useEffect, useState } from 'react';
import {
  Activity,
  Ban,
  Check,
  Copy,
  Eye,
  ExternalLink,
  ShieldAlert,
  Swords,
  Trophy,
  X,
} from 'lucide-react';
import { useNexora } from '../context/NexoraContext';
import { useRealtime } from '../context/RealtimeContext';
import { formatUlaanbaatarDate } from '../i18n/translations';
import { AvatarWithFrame } from '../components/profile/AvatarWithFrame';
import { RankBadge } from '../components/ranks/RankBadge';
import { InteractiveCard, MagneticButton, MagneticLink, SkeletonBlock } from '../components/ui/MotionPrimitives';
import { resolveDirectMapImage } from '../utils/cs2Maps';
import type { MatchLobbyRecord } from '../types/nexora';

export function MatchLobbyPage({ lobbyId }: { lobbyId?: string | null }) {
  const { user, apiFetch, lang, navigate, showToast } = useNexora();
  const { activeLobby, setActiveLobby, subscribeScopes, onEvent } = useRealtime();

  const targetId = lobbyId || activeLobby?.id || null;
  const [lobby, setLobby] = useState<MatchLobbyRecord | null>(activeLobby);
  const [loading, setLoading] = useState(Boolean(targetId));
  const [copiedIp, setCopiedIp] = useState(false);

  const fetchLobby = useCallback(async () => {
    if (!targetId) {
      setLoading(false);
      return;
    }
    try {
      const res = await apiFetch<{ lobby: MatchLobbyRecord }>(`/api/matchmaking/lobbies/${encodeURIComponent(targetId)}`);
      setLobby(res.lobby);
      if (user && res.lobby.players.some((p) => p.userId === user.id)) {
        setActiveLobby(res.lobby);
      }
    } catch {
      setLobby(null);
    } finally {
      setLoading(false);
    }
  }, [apiFetch, setActiveLobby, targetId, user]);

  useEffect(() => {
    if (targetId) {
      subscribeScopes([`match:${targetId}`]);
      fetchLobby();
    } else {
      setLoading(false);
    }
  }, [fetchLobby, subscribeScopes, targetId]);

  useEffect(() => {
    return onEvent((ev) => {
      if (
        (ev.eventType === 'lobby_updated' || ev.eventType === 'match_live_event' || ev.eventType === 'match_found') &&
        ev.payload.lobby
      ) {
        const nextLobby = ev.payload.lobby as MatchLobbyRecord;
        if (!targetId || nextLobby.id === targetId) {
          setLobby(nextLobby);
        }
      } else if (ev.eventType === 'match_live_event' && targetId) {
        fetchLobby();
      }
    });
  }, [fetchLobby, onEvent, targetId]);

  const handleVeto = async (mapName: string) => {
    if (!lobby) return;
    try {
      const res = await apiFetch<{ lobby: MatchLobbyRecord }>(`/api/matchmaking/lobbies/${lobby.id}/veto`, {
        method: 'POST',
        body: JSON.stringify({ mapName }),
      });
      setLobby(res.lobby);
    } catch (err) {
      showToast((err as Error).message);
    }
  };

  const handleCancel = async () => {
    if (!lobby) return;
    try {
      await apiFetch(`/api/matchmaking/lobbies/${lobby.id}/cancel`, { method: 'POST' });
      await fetchLobby();
      showToast(lang === 'mn' ? 'Лобби цуцлагдлаа' : 'Match lobby cancelled');
    } catch (err) {
      showToast((err as Error).message);
    }
  };

  if (loading) {
    return (
      <div className="space-y-4">
        <SkeletonBlock className="h-32 rounded-2xl" />
        <SkeletonBlock className="h-80 rounded-2xl" />
      </div>
    );
  }

  if (!lobby) {
    return (
      <InteractiveCard tilt={false} className="mx-auto max-w-xl p-8 text-center space-y-4">
        <Swords className="mx-auto h-8 w-8 text-[var(--nx-accent)]" />
        <h1 className="font-display text-xl font-bold text-[var(--nx-text)]">
          {lang === 'mn' ? 'Идэвхтэй тоглолтын өрөө алга' : 'No Active Match Lobby'}
        </h1>
        <p className="text-xs text-[var(--nx-muted)]">
          {lang === 'mn'
            ? 'Тоглолт эхлүүлэхийн тулд Тоглох хуудсаас дараалалд орж эсвэл Scrim үүсгэнэ үү.'
            : 'Join a live matchmaking queue or create a custom scrim from the Play Arena to enter a lobby.'}
        </p>
        <MagneticButton onClick={() => navigate('play')} className="rounded-xl px-5 py-2.5 text-xs">
          {lang === 'mn' ? 'Тоглох хуудас руу очих' : 'Open Play & Matchmaking'}
        </MagneticButton>
      </InteractiveCard>
    );
  }

  const ctPlayers = lobby.players.filter((p) => p.team === 'CT');
  const tPlayers = lobby.players.filter((p) => p.team === 'T');
  const isParticipant = Boolean(user && lobby.players.some((p) => p.userId === user.id));

  return (
    <div className="space-y-6">
      {/* Top Scoreboard & Lobby Status Banner */}
      <InteractiveCard tilt={false} className="p-5">
        <div className="flex flex-col md:flex-row md:items-center justify-between gap-4">
          <div>
            <div className="flex items-center gap-2 text-xs text-[var(--nx-accent)] font-mono">
              <span>{lobby.mode}</span>
              <span>·</span>
              <span>{lobby.region}</span>
              <span>·</span>
              <span className="uppercase">{lobby.status}</span>
            </div>
            <h1 className="mt-1 font-display text-2xl font-bold text-white">
              {lobby.selectedMap ? `${lobby.selectedMap}` : lang === 'mn' ? 'Газрын зураг сонгох (Veto)' : 'Match Room & Map Veto'}
            </h1>
          </div>

          {/* Scoreboard Counter */}
          <div className="flex items-center gap-4 rounded-2xl border border-white/10 bg-black/40 px-5 py-3 font-mono tabular-nums">
            <div className="text-center">
              <div className="text-[10px] text-[#38BDF8]">CT</div>
              <div className="text-2xl font-bold text-white">{lobby.scoreCt}</div>
            </div>
            <span className="text-[var(--nx-muted)] text-lg">:</span>
            <div className="text-center">
              <div className="text-[10px] text-[#F2CB7B]">T</div>
              <div className="text-2xl font-bold text-white">{lobby.scoreT}</div>
            </div>
          </div>

          {/* Actions & Spectator Guard */}
          <div className="flex flex-wrap items-center gap-2">
            {!isParticipant && (
              <span className="inline-flex items-center gap-1.5 rounded-lg border border-white/10 bg-white/[0.03] px-3 py-1.5 text-xs text-[var(--nx-muted)]">
                <Eye className="h-3.5 w-3.5 text-[#F2CB7B]" />
                <span>
                  {lang === 'mn' ? `Ажиглагч (${lobby.spectatorDelaySec}s саатал)` : `Spectator (${lobby.spectatorDelaySec}s delay)`}
                </span>
              </span>
            )}
            {lobby.connectAddress ? (
              <div className="flex items-center gap-2">
                <MagneticLink
                  href={`steam://connect/${lobby.connectAddress}`}
                  className="rounded-xl bg-[var(--nx-accent)] px-4 py-2 text-xs text-black font-bold"
                >
                  <ExternalLink className="h-3.5 w-3.5" />
                  <span>{lang === 'mn' ? 'CS2 Сервер рүү орох' : 'Join CS2 Server'}</span>
                </MagneticLink>
                <MagneticButton
                  variant="secondary"
                  onClick={() => {
                    navigator.clipboard.writeText(`connect ${lobby.connectAddress}`);
                    setCopiedIp(true);
                    setTimeout(() => setCopiedIp(false), 1800);
                  }}
                  className="rounded-xl px-3 py-2 text-xs"
                >
                  {copiedIp ? <Check className="h-3.5 w-3.5 text-[#59D98E]" /> : <Copy className="h-3.5 w-3.5" />}
                  <span>{lobby.connectAddress}</span>
                </MagneticButton>
              </div>
            ) : (
              lobby.selectedMap && (
                <div className="inline-flex items-center gap-1.5 rounded-xl border border-[#F2CB7B]/35 bg-[#F2CB7B]/10 px-3 py-2 text-xs text-[#F2CB7B]">
                  <ShieldAlert className="h-3.5 w-3.5" />
                  <span>
                    {lang === 'mn'
                      ? 'Тоглоомын сервер тохируулагдаагүй (Webhook / RCON хүлээж байна)'
                      : 'Dedicated CS2 server not provisioned yet (Awaiting game server allocation)'}
                  </span>
                </div>
              )
            )}
            {isParticipant && !['completed', 'cancelled'].includes(lobby.status) && (
              <button
                type="button"
                onClick={handleCancel}
                className="rounded-xl border border-[#F05252]/35 px-3 py-2 text-xs text-[#F05252] hover:bg-[#F05252]/10"
              >
                <X className="inline h-3.5 w-3.5 mr-1" />
                {lang === 'mn' ? 'Цуцлах' : 'Cancel'}
              </button>
            )}
          </div>
        </div>
      </InteractiveCard>

      {/* Interactive Map Veto Grid with Official /assets/cs2/ Artwork */}
      {lobby.status === 'veto' && (
        <InteractiveCard tilt={false} className="p-5 space-y-4">
          <div className="flex items-center justify-between">
            <h2 className="font-display text-base font-bold text-white">
              {lang === 'mn' ? 'Газрын зургийн хориг (1 үлдтэл дарна уу)' : 'Interactive Map Veto — Ban maps until 1 decider remains'}
            </h2>
            <span className="font-mono text-xs text-[var(--nx-muted)]">
              {lobby.mapPool.length - lobby.bannedMaps.length} {lang === 'mn' ? 'үлдсэн' : 'remaining'}
            </span>
          </div>
          <div className="grid grid-cols-2 sm:grid-cols-4 lg:grid-cols-7 gap-3">
            {lobby.mapPool.map((m) => {
              const banned = lobby.bannedMaps.includes(m);
              return (
                <button
                  key={m}
                  type="button"
                  disabled={banned || !isParticipant}
                  onClick={() => handleVeto(m)}
                  className={`group relative overflow-hidden rounded-xl border text-left transition-all ${
                    banned
                      ? 'border-white/10 opacity-40 grayscale cursor-not-allowed'
                      : 'border-white/20 hover:border-[#F05252] hover:-translate-y-0.5'
                  }`}
                >
                  <div className="relative h-24 w-full bg-[#07090F]">
                    <img
                      src={resolveDirectMapImage(m).image}
                      alt={m}
                      referrerPolicy="no-referrer"
                      className="h-full w-full object-cover"
                    />
                    <div className="absolute inset-0 bg-gradient-to-t from-black/90 via-black/40 to-transparent" />
                    {banned && (
                      <div className="absolute inset-0 flex items-center justify-center bg-black/55">
                        <Ban className="h-7 w-7 text-[#F05252]" />
                      </div>
                    )}
                    <div className="absolute bottom-2 left-2.5 right-2.5 flex items-center justify-between">
                      <span className="font-mono text-xs font-bold text-white">{m}</span>
                    </div>
                  </div>
                </button>
              );
            })}
          </div>
        </InteractiveCard>
      )}

      {/* Teams Roster Cards */}
      <div className="grid grid-cols-1 lg:grid-cols-2 gap-6">
        {[
          { label: 'Counter-Terrorists (CT)', color: '#38BDF8', players: ctPlayers },
          { label: 'Terrorists (T)', color: '#F2CB7B', players: tPlayers },
        ].map((team) => (
          <InteractiveCard key={team.label} tilt={false} className="p-5 space-y-3">
            <div className="flex items-center justify-between border-b border-[var(--nx-border)] pb-2.5">
              <h3 className="font-display text-sm font-bold" style={{ color: team.color }}>
                {team.label}
              </h3>
              <span className="font-mono text-xs text-[var(--nx-muted)]">{team.players.length} players</span>
            </div>
            {team.players.length === 0 ? (
              <p className="text-xs text-[var(--nx-muted)] py-4">
                {lang === 'mn' ? 'Тоглогч хүлээгдэж байна.' : 'Awaiting players on this side.'}
              </p>
            ) : (
              <div className="space-y-2">
                {team.players.map((p) => (
                  <button
                    key={p.userId}
                    type="button"
                    onClick={() => navigate('profile', p.userId)}
                    className="flex w-full items-center justify-between rounded-xl border border-white/10 bg-white/[0.02] px-3 py-2 text-left text-xs hover:border-[var(--nx-accent)]/50 transition-colors"
                  >
                    <div className="flex items-center gap-2.5 min-w-0">
                      <AvatarWithFrame src={p.avatarUrl} alt={p.displayName} frameId={p.avatarFrame} size="xs" />
                      <div className="min-w-0">
                        <div className="truncate font-semibold text-white">{p.displayName}</div>
                        <div className="mt-0.5 flex items-center gap-1.5">
                          <RankBadge rank={p.rankInfo} lang={lang} size="xs" />
                        </div>
                      </div>
                    </div>
                    <div className="flex items-center gap-4 font-mono text-[11px] tabular-nums shrink-0">
                      <span className="text-white/80">
                        {p.kills ?? 0}/{p.deaths ?? 0}/{p.assists ?? 0}
                      </span>
                      <span className="text-[var(--nx-accent)]">{p.eloAtStart}</span>
                      {lobby.status === 'completed' && typeof p.eloDelta === 'number' && (
                        <span className={p.eloDelta >= 0 ? 'text-[#59D98E] font-bold' : 'text-[#F05252] font-bold'}>
                          {p.eloDelta >= 0 ? `+${p.eloDelta}` : p.eloDelta}
                        </span>
                      )}
                    </div>
                  </button>
                ))}
              </div>
            )}
          </InteractiveCard>
        ))}
      </div>

      {/* Live Round-by-Round Event Log (from /api/integrations/gameserver/events) */}
      <InteractiveCard tilt={false} className="p-5 space-y-3">
        <div className="flex items-center gap-2">
          <Activity className="h-4 w-4 text-[var(--nx-accent)]" />
          <h3 className="font-display text-sm font-bold text-white">
            {lang === 'mn' ? 'Тоглолтын амьд үйл явдал' : 'Live CS2 Round Telemetry'}
          </h3>
        </div>
        {lobby.liveEvents.length === 0 ? (
          <p className="text-xs text-[var(--nx-muted)]">
            {lang === 'mn'
              ? 'Одоогоор CS2 тоглоомын серверээс раундын телеметр ирээгүй байна.'
              : 'No signed CS2 game-server round events received for this lobby yet.'}
          </p>
        ) : (
          <div className="space-y-1.5 max-h-60 overflow-y-auto">
            {lobby.liveEvents.map((ev) => (
              <div
                key={ev.id}
                className="flex items-center justify-between rounded-lg border border-white/5 bg-white/[0.02] px-3 py-2 text-xs"
              >
                <div className="flex items-center gap-2">
                  <span className="font-mono text-[#F2CB7B]">R{ev.roundNumber}</span>
                  <span className="font-semibold text-white">{ev.eventType}</span>
                  <span className="text-[var(--nx-muted)] truncate max-w-md">{JSON.stringify(ev.payload)}</span>
                </div>
                <span className="text-[10px] text-[var(--nx-muted)] tabular-nums">
                  {formatUlaanbaatarDate(ev.createdAt, lang)}
                </span>
              </div>
            ))}
          </div>
        )}
      </InteractiveCard>
    </div>
  );
}

void Trophy;
