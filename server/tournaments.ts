import crypto from 'node:crypto';
import type { Express } from 'express';
import { z } from 'zod';
import { AuthenticatedRequest, hasMinimumRole, requireAuth, userHasPermission } from './auth.ts';
import { applyAtomicPointsTransaction, execute, queryAll, queryOne, withTransaction } from './db.ts';
import { asyncHandler } from './http.ts';
import { emitNotificationToUser, publishRealtimeEvent } from './realtime.ts';

async function getHydratedTournament(tournamentId: string) {
  const t = await queryOne<Record<string, unknown>>('SELECT * FROM tournaments WHERE id = $1', [tournamentId]);
  if (!t) return null;

  const teamRows = await queryAll<Record<string, unknown>>(
    `SELECT tt.*,
            (SELECT COUNT(*)::int FROM tournament_roster tr WHERE tr.team_id = tt.id) as roster_count
     FROM tournament_teams tt
     WHERE tt.tournament_id = $1
     ORDER BY tt.seed ASC, tt.created_at ASC`,
    [tournamentId]
  );

  const teamMap = new Map(
    teamRows.map((tr) => [
      String(tr.id),
      {
        id: String(tr.id),
        name: String(tr.name),
        tag: String(tr.tag),
        captainId: String(tr.captain_id),
        clanId: tr.clan_id ? String(tr.clan_id) : null,
        seed: Number(tr.seed || 1),
        checkedIn: Boolean(tr.checked_in),
        rosterCount: Number(tr.roster_count || 1),
      },
    ])
  );

  const matchRows = await queryAll<Record<string, unknown>>(
    'SELECT * FROM tournament_matches WHERE tournament_id = $1 ORDER BY stage ASC, round_num ASC, match_order ASC',
    [tournamentId]
  );

  const standingRows = await queryAll<Record<string, unknown>>(
    `SELECT ts.*, tt.name as team_name, tt.tag as team_tag
     FROM tournament_standings ts
     JOIN tournament_teams tt ON tt.id = ts.team_id
     WHERE ts.tournament_id = $1
     ORDER BY ts.points DESC, ts.wins DESC, ts.round_diff DESC`,
    [tournamentId]
  );

  return {
    id: tournamentId,
    title: String(t.title),
    titleMn: String(t.title_mn),
    description: String(t.description || ''),
    descriptionMn: String(t.description_mn || ''),
    format: String(t.format),
    teamSize: Number(t.team_size || 5),
    maxTeams: Number(t.max_teams || 8),
    mapPool: JSON.parse(String(t.map_pool_json || '[]')),
    rewardPointsPool: Number(t.reward_points_pool || 0),
    rewardCosmeticId: t.reward_cosmetic_id ? String(t.reward_cosmetic_id) : null,
    status: String(t.status),
    bannerUrl: t.banner_url ? String(t.banner_url) : null,
    startsAt: String(t.starts_at),
    checkinOpensAt: t.checkin_opens_at ? String(t.checkin_opens_at) : null,
    teams: Array.from(teamMap.values()),
    matches: matchRows.map((m) => {
      const ta = m.team_a_id ? teamMap.get(String(m.team_a_id)) : undefined;
      const tb = m.team_b_id ? teamMap.get(String(m.team_b_id)) : undefined;
      return {
        id: String(m.id),
        tournamentId,
        stage: String(m.stage),
        bracketGroup: String(m.bracket_group),
        roundNum: Number(m.round_num),
        matchOrder: Number(m.match_order),
        teamAId: m.team_a_id ? String(m.team_a_id) : null,
        teamATag: ta?.tag ?? null,
        teamAName: ta?.name ?? null,
        teamBId: m.team_b_id ? String(m.team_b_id) : null,
        teamBTag: tb?.tag ?? null,
        teamBName: tb?.name ?? null,
        scoreA: Number(m.score_a || 0),
        scoreB: Number(m.score_b || 0),
        winnerTeamId: m.winner_team_id ? String(m.winner_team_id) : null,
        nextMatchId: m.next_match_id ? String(m.next_match_id) : null,
        loserNextMatchId: m.loser_next_match_id ? String(m.loser_next_match_id) : null,
        map: String(m.map || 'de_mirage'),
        lobbyId: m.lobby_id ? String(m.lobby_id) : null,
        status: String(m.status),
        scheduledAt: m.scheduled_at ? String(m.scheduled_at) : null,
      };
    }),
    standings: standingRows.map((s) => ({
      teamId: String(s.team_id),
      teamName: String(s.team_name),
      teamTag: String(s.team_tag),
      played: Number(s.played || 0),
      wins: Number(s.wins || 0),
      losses: Number(s.losses || 0),
      points: Number(s.points || 0),
      roundDiff: Number(s.round_diff || 0),
    })),
  };
}

export function registerTournamentRoutes(app: Express) {
  app.get(
    '/api/tournaments',
    asyncHandler(async (_req, res) => {
      const rows = await queryAll<{ id: string }>('SELECT id FROM tournaments ORDER BY starts_at DESC');
      const tournaments = (await Promise.all(rows.map((r) => getHydratedTournament(r.id)))).filter(Boolean);
      res.json({ tournaments });
    })
  );

  app.get(
    '/api/tournaments/:id',
    asyncHandler(async (req, res) => {
      const t = await getHydratedTournament(req.params.id);
      if (!t) return res.status(404).json({ error: 'Tournament not found' });
      res.json({ tournament: t });
    })
  );

  app.post(
    '/api/tournaments',
    requireAuth,
    asyncHandler(async (req: AuthenticatedRequest, res) => {
      if (!hasMinimumRole(req.user!.role, 'Administrator') && !userHasPermission(req.user, 'can_manage_tournaments')) {
        return res.status(403).json({ error: 'Tournament management permission required' });
      }

      const schema = z.object({
        title: z.string().min(4).max(80),
        titleMn: z.string().min(4).max(80),
        description: z.string().max(400).default(''),
        descriptionMn: z.string().max(400).default(''),
        format: z.enum(['single_elim', 'double_elim', 'round_robin', 'groups_playoffs']).default('single_elim'),
        teamSize: z.number().int().min(1).max(5).default(5),
        maxTeams: z.number().int().min(2).max(32).default(8),
        mapPool: z.array(z.string()).default(['de_mirage', 'de_inferno', 'de_dust2', 'de_nuke', 'de_ancient']),
        rewardPointsPool: z.number().int().min(0).max(500000).default(10000),
        rewardCosmeticId: z.string().nullable().optional(),
        startsAt: z.string().min(8),
      });
      const parsed = schema.safeParse(req.body);
      if (!parsed.success) return res.status(400).json({ error: 'Invalid tournament configuration' });

      const id = `tour_${crypto.randomUUID().slice(0, 10)}`;
      const now = new Date().toISOString();
      await execute(
        `INSERT INTO tournaments (id, title, title_mn, description, description_mn, format, team_size, max_teams, map_pool_json, reward_points_pool, reward_cosmetic_id, status, starts_at, created_by, created_at)
         VALUES ($1, $2, $3, $4, $5, $6, $7, $8, $9, $10, $11, 'registration', $12, $13, $14)`,
        [
          id,
          parsed.data.title,
          parsed.data.titleMn,
          parsed.data.description,
          parsed.data.descriptionMn,
          parsed.data.format,
          parsed.data.teamSize,
          parsed.data.maxTeams,
          JSON.stringify(parsed.data.mapPool),
          parsed.data.rewardPointsPool,
          parsed.data.rewardCosmeticId ?? null,
          parsed.data.startsAt,
          req.user!.id,
          now,
        ]
      );

      await publishRealtimeEvent('global', 'tournament_created', { tournamentId: id });
      res.json({ ok: true, tournament: await getHydratedTournament(id) });
    })
  );

  app.post(
    '/api/tournaments/:id/register',
    requireAuth,
    asyncHandler(async (req: AuthenticatedRequest, res) => {
      const schema = z.object({
        name: z.string().min(2).max(36),
        tag: z.string().min(2).max(6).regex(/^[A-Za-z0-9]+$/),
        clanId: z.string().nullable().optional(),
      });
      const parsed = schema.safeParse(req.body);
      if (!parsed.success) return res.status(400).json({ error: 'Invalid team name or tag' });

      const tour = await queryOne<Record<string, unknown>>('SELECT * FROM tournaments WHERE id = $1', [req.params.id]);
      if (!tour) return res.status(404).json({ error: 'Tournament not found' });
      if (!['registration', 'checkin'].includes(String(tour.status))) {
        return res.status(400).json({ error: 'Registration is closed' });
      }

      const teamCountRow = await queryOne<{ c: number }>(
        'SELECT COUNT(*)::int as c FROM tournament_teams WHERE tournament_id = $1',
        [req.params.id]
      );
      const teamCount = teamCountRow?.c ?? 0;
      if (teamCount >= Number(tour.max_teams)) {
        return res.status(409).json({ error: 'Tournament bracket is full' });
      }

      const alreadyInTour = await queryOne(
        `SELECT 1 as ok FROM tournament_roster tr
         JOIN tournament_teams tt ON tt.id = tr.team_id
         WHERE tt.tournament_id = $1 AND tr.user_id = $2`,
        [req.params.id, req.user!.id]
      );
      if (alreadyInTour) return res.status(409).json({ error: 'You are already registered in this tournament' });

      const teamId = `ttm_${crypto.randomUUID().slice(0, 10)}`;
      const now = new Date().toISOString();
      await withTransaction(async () => {
        await execute(
          `INSERT INTO tournament_teams (id, tournament_id, name, tag, captain_id, clan_id, seed, checked_in, status, created_at)
           VALUES ($1, $2, $3, $4, $5, $6, $7, 0, 'registered', $8)`,
          [
            teamId,
            req.params.id,
            parsed.data.name,
            parsed.data.tag.toUpperCase(),
            req.user!.id,
            parsed.data.clanId ?? req.user!.clanId ?? null,
            teamCount + 1,
            now,
          ]
        );
        await execute(
          "INSERT INTO tournament_roster (team_id, user_id, role, joined_at) VALUES ($1, $2, 'captain', $3)",
          [teamId, req.user!.id, now]
        );
        await execute(
          'INSERT INTO tournament_standings (tournament_id, team_id, played, wins, losses, points, round_diff) VALUES ($1, $2, 0, 0, 0, 0, 0) ON CONFLICT DO NOTHING',
          [req.params.id, teamId]
        );
      });

      const hydrated = await getHydratedTournament(req.params.id);
      await publishRealtimeEvent(`tournament:${req.params.id}`, 'tournament_updated', { tournament: hydrated });
      res.json({ ok: true, teamId, tournament: hydrated });
    })
  );

  app.post(
    '/api/tournaments/:id/checkin',
    requireAuth,
    asyncHandler(async (req: AuthenticatedRequest, res) => {
      const team = await queryOne<{ id: string }>(
        'SELECT id FROM tournament_teams WHERE tournament_id = $1 AND captain_id = $2',
        [req.params.id, req.user!.id]
      );
      if (!team) return res.status(403).json({ error: 'Only team captain can check in' });

      await execute('UPDATE tournament_teams SET checked_in = 1 WHERE id = $1', [team.id]);
      const hydrated = await getHydratedTournament(req.params.id);
      await publishRealtimeEvent(`tournament:${req.params.id}`, 'tournament_updated', { tournament: hydrated });
      res.json({ ok: true, tournament: hydrated });
    })
  );

  app.post(
    '/api/tournaments/:id/generate-bracket',
    requireAuth,
    asyncHandler(async (req: AuthenticatedRequest, res) => {
      if (!hasMinimumRole(req.user!.role, 'Administrator') && !userHasPermission(req.user, 'can_manage_tournaments')) {
        return res.status(403).json({ error: 'Tournament management permission required' });
      }

      const tour = await queryOne<Record<string, unknown>>('SELECT * FROM tournaments WHERE id = $1', [req.params.id]);
      if (!tour) return res.status(404).json({ error: 'Tournament not found' });

      const teams = await queryAll<Record<string, unknown>>(
        'SELECT * FROM tournament_teams WHERE tournament_id = $1 ORDER BY seed ASC, created_at ASC',
        [req.params.id]
      );
      if (teams.length < 2) return res.status(400).json({ error: 'At least 2 teams are required to generate brackets' });

      const format = String(tour.format);
      const mapPool = JSON.parse(String(tour.map_pool_json || '["de_mirage"]')) as string[];

      await withTransaction(async () => {
        await execute('DELETE FROM tournament_matches WHERE tournament_id = $1', [req.params.id]);

        if (format === 'round_robin') {
          let order = 1;
          for (let i = 0; i < teams.length; i += 1) {
            for (let j = i + 1; j < teams.length; j += 1) {
              const mId = `tm_${crypto.randomUUID().slice(0, 10)}`;
              await execute(
                `INSERT INTO tournament_matches (id, tournament_id, stage, bracket_group, round_num, match_order, team_a_id, team_b_id, map, status, scheduled_at)
                 VALUES ($1, $2, 'groups', 'round_robin', 1, $3, $4, $5, $6, 'ready', $7)`,
                [
                  mId,
                  req.params.id,
                  order,
                  String(teams[i].id),
                  String(teams[j].id),
                  mapPool[(order - 1) % mapPool.length] || 'de_mirage',
                  String(tour.starts_at),
                ]
              );
              order += 1;
            }
          }
        } else {
          let bracketSize = 2;
          while (bracketSize < teams.length) bracketSize *= 2;
          const totalRounds = Math.log2(bracketSize);
          const rounds: Array<Array<{ id: string; order: number }>> = [];

          for (let r = 1; r <= totalRounds; r += 1) {
            const matchCount = bracketSize / Math.pow(2, r);
            const roundNodes: Array<{ id: string; order: number }> = [];
            for (let i = 0; i < matchCount; i += 1) {
              roundNodes.push({ id: `tm_${crypto.randomUUID().slice(0, 10)}`, order: i + 1 });
            }
            rounds.push(roundNodes);
          }

          for (let rIdx = 0; rIdx < rounds.length; rIdx += 1) {
            const rNum = rIdx + 1;
            const nodes = rounds[rIdx];
            for (let i = 0; i < nodes.length; i += 1) {
              const node = nodes[i];
              const nextNode = rIdx + 1 < rounds.length ? rounds[rIdx + 1][Math.floor(i / 2)] : null;
              const teamA = rIdx === 0 ? (teams[i * 2] ? String(teams[i * 2].id) : null) : null;
              const teamB = rIdx === 0 ? (teams[i * 2 + 1] ? String(teams[i * 2 + 1].id) : null) : null;
              const status = teamA && teamB ? 'ready' : 'pending';
              await execute(
                `INSERT INTO tournament_matches (id, tournament_id, stage, bracket_group, round_num, match_order, team_a_id, team_b_id, next_match_id, map, status, scheduled_at)
                 VALUES ($1, $2, 'playoffs', 'upper', $3, $4, $5, $6, $7, $8, $9, $10)`,
                [
                  node.id,
                  req.params.id,
                  rNum,
                  node.order,
                  teamA,
                  teamB,
                  nextNode?.id ?? null,
                  mapPool[(rNum + i) % mapPool.length] || 'de_mirage',
                  status,
                  String(tour.starts_at),
                ]
              );
            }
          }
        }

        await execute("UPDATE tournaments SET status = 'live' WHERE id = $1", [req.params.id]);
      });

      const hydrated = await getHydratedTournament(req.params.id);
      await publishRealtimeEvent(`tournament:${req.params.id}`, 'tournament_updated', { tournament: hydrated });
      res.json({ ok: true, tournament: hydrated });
    })
  );

  app.post(
    '/api/tournaments/:id/matches/:matchId/result',
    requireAuth,
    asyncHandler(async (req: AuthenticatedRequest, res) => {
      if (!hasMinimumRole(req.user!.role, 'Moderator') && !userHasPermission(req.user, 'can_manage_tournaments')) {
        return res.status(403).json({ error: 'Tournament referee permission required' });
      }

      const schema = z.object({
        scoreA: z.number().int().min(0).max(50),
        scoreB: z.number().int().min(0).max(50),
      });
      const parsed = schema.safeParse(req.body);
      if (!parsed.success || parsed.data.scoreA === parsed.data.scoreB) {
        return res.status(400).json({ error: 'Provide decisive scores (no ties)' });
      }

      const match = await queryOne<Record<string, unknown>>(
        'SELECT * FROM tournament_matches WHERE id = $1 AND tournament_id = $2',
        [req.params.matchId, req.params.id]
      );
      if (!match || !match.team_a_id || !match.team_b_id) {
        return res.status(400).json({ error: 'Match does not have both teams assigned' });
      }
      if (String(match.status) === 'completed') {
        return res.status(409).json({ error: 'Match result already recorded' });
      }

      const teamAId = String(match.team_a_id);
      const teamBId = String(match.team_b_id);
      const winnerId = parsed.data.scoreA > parsed.data.scoreB ? teamAId : teamBId;
      const loserId = winnerId === teamAId ? teamBId : teamAId;
      const diff = Math.abs(parsed.data.scoreA - parsed.data.scoreB);
      const now = new Date().toISOString();

      const tour = await queryOne<Record<string, unknown>>('SELECT * FROM tournaments WHERE id = $1', [req.params.id]);
      if (!tour) return res.status(404).json({ error: 'Tournament not found' });

      await withTransaction(async () => {
        await execute(
          `UPDATE tournament_matches
           SET score_a = $1, score_b = $2, winner_team_id = $3, status = 'completed', completed_at = $4
           WHERE id = $5`,
          [parsed.data.scoreA, parsed.data.scoreB, winnerId, now, req.params.matchId]
        );

        await execute(
          `UPDATE tournament_standings SET played = played + 1, wins = wins + 1, points = points + 3, round_diff = round_diff + $1
           WHERE tournament_id = $2 AND team_id = $3`,
          [diff, req.params.id, winnerId]
        );
        await execute(
          `UPDATE tournament_standings SET played = played + 1, losses = losses + 1, round_diff = round_diff - $1
           WHERE tournament_id = $2 AND team_id = $3`,
          [diff, req.params.id, loserId]
        );

        if (match.next_match_id) {
          const nextMatch = await queryOne<Record<string, unknown>>('SELECT * FROM tournament_matches WHERE id = $1', [
            String(match.next_match_id),
          ]);
          if (nextMatch) {
            const isEvenOrder = Number(match.match_order) % 2 === 1;
            if (isEvenOrder || !nextMatch.team_a_id) {
              await execute('UPDATE tournament_matches SET team_a_id = $1 WHERE id = $2', [
                winnerId,
                String(match.next_match_id),
              ]);
            } else {
              await execute('UPDATE tournament_matches SET team_b_id = $1 WHERE id = $2', [
                winnerId,
                String(match.next_match_id),
              ]);
            }
            const refreshedNext = await queryOne<{ team_a_id: string | null; team_b_id: string | null }>(
              'SELECT team_a_id, team_b_id FROM tournament_matches WHERE id = $1',
              [String(match.next_match_id)]
            );
            if (refreshedNext?.team_a_id && refreshedNext?.team_b_id) {
              await execute("UPDATE tournament_matches SET status = 'ready' WHERE id = $1", [
                String(match.next_match_id),
              ]);
            }
          }
        } else {
          const incRow = await queryOne<{ c: number }>(
            "SELECT COUNT(*)::int as c FROM tournament_matches WHERE tournament_id = $1 AND status != 'completed'",
            [req.params.id]
          );

          if ((incRow?.c ?? 0) === 0) {
            await execute("UPDATE tournaments SET status = 'completed' WHERE id = $1", [req.params.id]);
            const pool = Number(tour.reward_points_pool || 0);
            if (pool > 0) {
              const allocations = [
                { teamId: winnerId, placement: 1, share: 0.65 },
                { teamId: loserId, placement: 2, share: 0.35 },
              ];
              for (const alloc of allocations) {
                const roster = await queryAll<{ user_id: string }>(
                  'SELECT user_id FROM tournament_roster WHERE team_id = $1',
                  [alloc.teamId]
                );
                const perPlayer = Math.floor((pool * alloc.share) / Math.max(1, roster.length));
                if (perPlayer <= 0) continue;
                for (const r of roster) {
                  const refId = `tour_reward:${req.params.id}:${alloc.placement}:${r.user_id}`;
                  const applied = await applyAtomicPointsTransaction({
                    userId: r.user_id,
                    amount: perPlayer,
                    type: 'tournament_reward',
                    description: `Tournament #${alloc.placement} Prize — ${String(tour.title)}`,
                    referenceId: refId,
                  });
                  if (applied.ok) {
                    await execute(
                      `INSERT INTO tournament_rewards (id, tournament_id, team_id, user_id, placement, points_awarded, cosmetic_id, distributed_at)
                       VALUES ($1, $2, $3, $4, $5, $6, $7, $8)`,
                      [
                        `trew_${crypto.randomUUID().slice(0, 10)}`,
                        req.params.id,
                        alloc.teamId,
                        r.user_id,
                        alloc.placement,
                        perPlayer,
                        alloc.placement === 1 && tour.reward_cosmetic_id ? String(tour.reward_cosmetic_id) : null,
                        now,
                      ]
                    );
                    if (alloc.placement === 1 && tour.reward_cosmetic_id) {
                      await execute(
                        'INSERT INTO user_entitlements (id, user_id, cosmetic_id, source, created_at) VALUES ($1, $2, $3, $4, $5) ON CONFLICT DO NOTHING',
                        [`ue_${crypto.randomUUID().slice(0, 10)}`, r.user_id, String(tour.reward_cosmetic_id), 'tournament', now]
                      );
                    }
                  }
                }
              }
            }
          }
        }
      });

      const capRows = await queryAll<{ captain_id: string }>(
        'SELECT captain_id FROM tournament_teams WHERE id = ANY($1::text[])',
        [[teamAId, teamBId]]
      );
      for (const c of capRows) {
        await emitNotificationToUser({
          userId: c.captain_id,
          title: `Tournament Update · ${String(tour.title)}`,
          body: `Match result recorded (${parsed.data.scoreA}:${parsed.data.scoreB}).`,
          category: 'tournament_update',
          actionUrl: `#/tournaments/${req.params.id}`,
        });
      }

      const hydrated = await getHydratedTournament(req.params.id);
      await publishRealtimeEvent(`tournament:${req.params.id}`, 'tournament_updated', { tournament: hydrated });
      res.json({ ok: true, tournament: hydrated });
    })
  );
}
