import { useCallback, useEffect, useState } from 'react';
import type { FormEvent } from 'react';
import { Calendar, CheckCircle2, Play, Plus, Trophy, Users, X } from 'lucide-react';
import { AnimatePresence, motion } from 'motion/react';
import { useNexora } from '../context/NexoraContext';
import { useRealtime } from '../context/RealtimeContext';
import { formatUlaanbaatarDate } from '../i18n/translations';
import { BracketViewer } from '../components/tournaments/BracketViewer';
import { InteractiveCard, MagneticButton, SkeletonBlock, SPRING_SNAPPY } from '../components/ui/MotionPrimitives';
import type { TournamentMatchNode, TournamentRecord } from '../types/nexora';

export function TournamentsPage({ tournamentId }: { tournamentId?: string | null }) {
  const { user, apiFetch, lang, showToast, setAuthModalOpen } = useNexora();
  const { subscribeScopes, onEvent } = useRealtime();

  const [tournaments, setTournaments] = useState<TournamentRecord[]>([]);
  const [selectedId, setSelectedId] = useState<string | null>(tournamentId || null);
  const [loading, setLoading] = useState(true);

  // Team registration form
  const [teamName, setTeamName] = useState('');
  const [teamTag, setTeamTag] = useState('');

  // Referee score modal
  const [reportingMatch, setReportingMatch] = useState<TournamentMatchNode | null>(null);
  const [scoreA, setScoreA] = useState(13);
  const [scoreB, setScoreB] = useState(8);

  const loadTournaments = useCallback(async () => {
    try {
      const res = await apiFetch<{ tournaments: TournamentRecord[] }>('/api/tournaments');
      setTournaments(res.tournaments || []);
      if (!selectedId && res.tournaments?.length > 0) {
        setSelectedId(res.tournaments[0].id);
      }
    } catch {
      // ignore
    } finally {
      setLoading(false);
    }
  }, [apiFetch, selectedId]);

  useEffect(() => {
    loadTournaments();
  }, [loadTournaments]);

  useEffect(() => {
    if (selectedId) {
      subscribeScopes([`tournament:${selectedId}`]);
    }
  }, [selectedId, subscribeScopes]);

  useEffect(() => {
    return onEvent((ev) => {
      if (ev.eventType === 'tournament_updated' && ev.payload.tournament) {
        const updated = ev.payload.tournament as TournamentRecord;
        setTournaments((prev) => prev.map((t) => (t.id === updated.id ? updated : t)));
      } else if (ev.eventType === 'tournament_created') {
        loadTournaments();
      }
    });
  }, [loadTournaments, onEvent]);

  const active = tournaments.find((t) => t.id === selectedId) || tournaments[0] || null;
  const canManage = Boolean(
    user &&
      (['Moderator', 'Senior Moderator', 'Administrator', 'Manager', 'Owner'].includes(user.role) ||
        user.permissions?.includes('can_manage_tournaments'))
  );

  const myTeam = active?.teams.find((tm) => tm.captainId === user?.id) || null;

  const handleRegisterTeam = async (e: FormEvent) => {
    e.preventDefault();
    if (!user) return setAuthModalOpen(true);
    if (!active) return;
    try {
      const res = await apiFetch<{ tournament: TournamentRecord }>(`/api/tournaments/${active.id}/register`, {
        method: 'POST',
        body: JSON.stringify({ name: teamName, tag: teamTag }),
      });
      setTournaments((prev) => prev.map((t) => (t.id === res.tournament.id ? res.tournament : t)));
      setTeamName('');
      setTeamTag('');
      showToast(lang === 'mn' ? 'Баг тэмцээнд бүртгэгдлээ' : 'Team registered in tournament');
    } catch (err) {
      showToast((err as Error).message);
    }
  };

  const handleCheckIn = async () => {
    if (!active) return;
    try {
      const res = await apiFetch<{ tournament: TournamentRecord }>(`/api/tournaments/${active.id}/checkin`, {
        method: 'POST',
      });
      setTournaments((prev) => prev.map((t) => (t.id === res.tournament.id ? res.tournament : t)));
      showToast(lang === 'mn' ? 'Check-in баталгаажлаа' : 'Team checked in');
    } catch (err) {
      showToast((err as Error).message);
    }
  };

  const handleGenerateBracket = async () => {
    if (!active) return;
    try {
      const res = await apiFetch<{ tournament: TournamentRecord }>(`/api/tournaments/${active.id}/generate-bracket`, {
        method: 'POST',
      });
      setTournaments((prev) => prev.map((t) => (t.id === res.tournament.id ? res.tournament : t)));
      showToast(lang === 'mn' ? 'Шатлал амжилттай үүслээ' : 'Tournament bracket generated');
    } catch (err) {
      showToast((err as Error).message);
    }
  };

  const handleSubmitMatchResult = async (e: FormEvent) => {
    e.preventDefault();
    if (!active || !reportingMatch) return;
    try {
      const res = await apiFetch<{ tournament: TournamentRecord }>(
        `/api/tournaments/${active.id}/matches/${reportingMatch.id}/result`,
        {
          method: 'POST',
          body: JSON.stringify({ scoreA: Number(scoreA), scoreB: Number(scoreB) }),
        }
      );
      setTournaments((prev) => prev.map((t) => (t.id === res.tournament.id ? res.tournament : t)));
      setReportingMatch(null);
      showToast(lang === 'mn' ? 'Үр дүн бүртгэгдэж баг ахилаа' : 'Match result recorded');
    } catch (err) {
      showToast((err as Error).message);
    }
  };

  return (
    <div className="space-y-6">
      <div>
        <h1 className="font-display text-2xl font-bold text-[var(--nx-text)]">
          {lang === 'mn' ? 'NEXORA CS2 Тэмцээн ба Шатлал' : 'NEXORA CS2 Tournaments & Brackets'}
        </h1>
        <p className="mt-1 text-xs sm:text-sm text-[var(--nx-muted)]">
          {lang === 'mn'
            ? 'Албан ёсны 5v5, Wingman болон клан тэмцээнүүд, автомат шатлал ба NEX онооны шагналын сан'
            : 'Single/Double elimination and Round-Robin CS2 cups with verified rosters, live brackets, and deterministic NEX rewards'}
        </p>
      </div>

      {loading ? (
        <SkeletonBlock className="h-64 rounded-2xl" />
      ) : (
        <div className="grid grid-cols-1 lg:grid-cols-12 gap-6">
          {/* Left Tournament Selector */}
          <div className="lg:col-span-4 space-y-3">
            {tournaments.map((t) => {
              const selected = active?.id === t.id;
              return (
                <InteractiveCard
                  key={t.id}
                  tilt={false}
                  onClick={() => setSelectedId(t.id)}
                  className={`p-4 space-y-2 cursor-pointer ${
                    selected ? 'border-[var(--nx-accent)] ring-1 ring-[var(--nx-accent)]' : ''
                  }`}
                >
                  <div className="flex items-center justify-between text-xs">
                    <span className="font-mono uppercase text-[var(--nx-accent)]">{t.format.replace('_', ' ')}</span>
                    <span className="font-mono text-[#F2CB7B] tabular-nums">{t.rewardPointsPool.toLocaleString()} NEX</span>
                  </div>
                  <h2 className="font-display text-base font-bold text-white">{lang === 'mn' ? t.titleMn : t.title}</h2>
                  <div className="flex items-center justify-between text-[11px] text-[var(--nx-muted)] tabular-nums">
                    <span className="inline-flex items-center gap-1">
                      <Users className="h-3.5 w-3.5" />
                      {t.teams.length}/{t.maxTeams}
                    </span>
                    <span className="inline-flex items-center gap-1">
                      <Calendar className="h-3.5 w-3.5" />
                      {formatUlaanbaatarDate(t.startsAt, lang)}
                    </span>
                  </div>
                </InteractiveCard>
              );
            })}
          </div>

          {/* Right Tournament Detail & Interactive Bracket */}
          {active && (
            <div className="lg:col-span-8 space-y-5">
              <InteractiveCard tilt={false} className="p-6 space-y-4">
                <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-3">
                  <div>
                    <div className="flex items-center gap-2 text-xs font-mono text-[var(--nx-accent)]">
                      <span>{active.teamSize}v{active.teamSize}</span>
                      <span>·</span>
                      <span className="uppercase">{active.status}</span>
                    </div>
                    <h2 className="mt-1 font-display text-xl font-bold text-white">
                      {lang === 'mn' ? active.titleMn : active.title}
                    </h2>
                    <p className="mt-1 text-xs text-[var(--nx-muted)]">
                      {lang === 'mn' ? active.descriptionMn : active.description}
                    </p>
                  </div>

                  <div className="flex flex-wrap items-center gap-2 shrink-0">
                    {myTeam && !myTeam.checkedIn && (
                      <MagneticButton onClick={handleCheckIn} className="rounded-xl px-4 py-2 text-xs">
                        <CheckCircle2 className="h-3.5 w-3.5" />
                        <span>{lang === 'mn' ? 'Check-in хийх' : 'Check In Team'}</span>
                      </MagneticButton>
                    )}
                    {canManage && active.teams.length >= 2 && (
                      <MagneticButton variant="secondary" onClick={handleGenerateBracket} className="rounded-xl px-4 py-2 text-xs">
                        <Play className="h-3.5 w-3.5 text-[var(--nx-accent)]" />
                        <span>{lang === 'mn' ? 'Шатлал үүсгэх' : 'Generate Bracket'}</span>
                      </MagneticButton>
                    )}
                  </div>
                </div>

                {/* Team Registration Form */}
                {['registration', 'checkin'].includes(active.status) && !myTeam && (
                  <form onSubmit={handleRegisterTeam} className="flex flex-wrap items-center gap-2 border-t border-[var(--nx-border)] pt-4">
                    <input
                      required
                      minLength={2}
                      maxLength={32}
                      value={teamName}
                      onChange={(e) => setTeamName(e.target.value)}
                      placeholder={lang === 'mn' ? 'Багийн нэр' : 'Team Name'}
                      className="flex-1 min-w-[160px] rounded-lg border border-white/15 bg-black/40 px-3 py-2 text-xs text-white"
                    />
                    <input
                      required
                      minLength={2}
                      maxLength={6}
                      value={teamTag}
                      onChange={(e) => setTeamTag(e.target.value.toUpperCase())}
                      placeholder="TAG"
                      className="w-24 rounded-lg border border-white/15 bg-black/40 px-3 py-2 font-mono text-xs uppercase text-white"
                    />
                    <MagneticButton type="submit" className="rounded-xl px-4 py-2 text-xs">
                      <Plus className="h-3.5 w-3.5" />
                      <span>{lang === 'mn' ? 'Бүртгүүлэх' : 'Register Team'}</span>
                    </MagneticButton>
                  </form>
                )}
              </InteractiveCard>

              {/* Interactive SVG Bracket Tree */}
              {active.matches.length > 0 && (
                <div className="space-y-2">
                  <div className="flex items-center justify-between text-xs text-[var(--nx-muted)]">
                    <span className="font-semibold text-white">
                      {lang === 'mn' ? 'Тэмцээний Шатлал (Томруулах боломжтой)' : 'Interactive Bracket Tree'}
                    </span>
                    {canManage && <span>{lang === 'mn' ? 'Бэлэн тоглолт дээр дарж оноо оруулна уу' : 'Click any ready match to report scores'}</span>}
                  </div>
                  <BracketViewer
                    matches={active.matches}
                    canManage={canManage}
                    onReportMatch={(m) => {
                      setReportingMatch(m);
                      setScoreA(13);
                      setScoreB(8);
                    }}
                  />
                </div>
              )}

              {/* Registered Teams & Standings */}
              <div className="grid grid-cols-1 md:grid-cols-2 gap-4">
                <InteractiveCard tilt={false} className="p-4 space-y-2.5">
                  <div className="flex items-center gap-2 text-sm font-bold text-white">
                    <Users className="h-4 w-4 text-[var(--nx-accent)]" />
                    <span>{lang === 'mn' ? 'Бүртгэлтэй багууд' : 'Registered Teams'}</span>
                  </div>
                  {active.teams.length === 0 ? (
                    <p className="text-xs text-[var(--nx-muted)]">
                      {lang === 'mn' ? 'Одоогоор бүртгэлтэй баг алга.' : 'No teams registered yet.'}
                    </p>
                  ) : (
                    <div className="divide-y divide-[var(--nx-border)] text-xs">
                      {active.teams.map((tm) => (
                        <div key={tm.id} className="flex items-center justify-between py-2">
                          <div>
                            <span className="font-mono font-bold text-[var(--nx-accent)]">[{tm.tag}]</span>{' '}
                            <span className="font-semibold text-white">{tm.name}</span>
                          </div>
                          <span className={tm.checkedIn ? 'text-[#59D98E] font-mono' : 'text-[var(--nx-muted)] font-mono'}>
                            {tm.checkedIn ? 'CHECKED IN' : `#${tm.seed}`}
                          </span>
                        </div>
                      ))}
                    </div>
                  )}
                </InteractiveCard>

                <InteractiveCard tilt={false} className="p-4 space-y-2.5">
                  <div className="flex items-center gap-2 text-sm font-bold text-white">
                    <Trophy className="h-4 w-4 text-[#F2CB7B]" />
                    <span>{lang === 'mn' ? 'Онооны хүснэгт' : 'Tournament Standings'}</span>
                  </div>
                  {active.standings.length === 0 ? (
                    <p className="text-xs text-[var(--nx-muted)]">
                      {lang === 'mn' ? 'Одоогоор тоглолт эхлээгүй байна.' : 'Standings populate once matches begin.'}
                    </p>
                  ) : (
                    <div className="divide-y divide-[var(--nx-border)] text-xs tabular-nums font-mono">
                      {active.standings.map((st, idx) => (
                        <div key={st.teamId} className="flex items-center justify-between py-2">
                          <span className="text-white">
                            {idx + 1}. [{st.teamTag}] {st.teamName}
                          </span>
                          <span className="text-[#F2CB7B]">
                            {st.wins}W-{st.losses}L · {st.points}pts
                          </span>
                        </div>
                      ))}
                    </div>
                  )}
                </InteractiveCard>
              </div>
            </div>
          )}
        </div>
      )}

      {/* Referee Score Modal */}
      <AnimatePresence>
        {reportingMatch && (
          <motion.div
            initial={{ opacity: 0 }}
            animate={{ opacity: 1 }}
            exit={{ opacity: 0 }}
            className="fixed inset-0 z-50 flex items-center justify-center bg-black/75 p-4"
            onClick={() => setReportingMatch(null)}
          >
            <motion.form
              initial={{ opacity: 0, scale: 0.95 }}
              animate={{ opacity: 1, scale: 1 }}
              exit={{ opacity: 0, scale: 0.95 }}
              transition={SPRING_SNAPPY}
              onClick={(e) => e.stopPropagation()}
              onSubmit={handleSubmitMatchResult}
              className="w-full max-w-sm rounded-2xl border border-white/15 bg-[#0A0C12] p-5 space-y-4 shadow-2xl"
            >
              <div className="flex items-center justify-between">
                <h3 className="font-display text-base font-bold text-white">
                  {lang === 'mn' ? 'Тоглолтын оноо бүртгэх' : 'Record Match Result'}
                </h3>
                <button type="button" onClick={() => setReportingMatch(null)}>
                  <X className="h-4 w-4 text-[var(--nx-muted)]" />
                </button>
              </div>
              <div className="grid grid-cols-2 gap-3 text-xs">
                <div className="space-y-1">
                  <label className="text-white font-semibold">{reportingMatch.teamAName || 'Team A'}</label>
                  <input
                    type="number"
                    min={0}
                    max={50}
                    value={scoreA}
                    onChange={(e) => setScoreA(Number(e.target.value))}
                    className="w-full rounded-lg border border-white/15 bg-black/40 px-3 py-2 font-mono text-sm text-white"
                  />
                </div>
                <div className="space-y-1">
                  <label className="text-white font-semibold">{reportingMatch.teamBName || 'Team B'}</label>
                  <input
                    type="number"
                    min={0}
                    max={50}
                    value={scoreB}
                    onChange={(e) => setScoreB(Number(e.target.value))}
                    className="w-full rounded-lg border border-white/15 bg-black/40 px-3 py-2 font-mono text-sm text-white"
                  />
                </div>
              </div>
              <MagneticButton type="submit" className="w-full rounded-xl py-2.5 text-xs">
                {lang === 'mn' ? 'Хадгалах & Дараагийн шат руу' : 'Confirm Score & Advance Winner'}
              </MagneticButton>
            </motion.form>
          </motion.div>
        )}
      </AnimatePresence>
    </div>
  );
}
