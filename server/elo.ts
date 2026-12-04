import crypto from 'node:crypto';
import { execute, queryAll, queryOne, withTransaction } from './db.ts';
import type { RankDefinition, RankProgressInfo, RankUpEvent } from '../src/types/nexora.ts';

export function mapRankRow(r: Record<string, unknown>): RankDefinition {
  return {
    id: String(r.id),
    name: String(r.name),
    nameMn: String(r.name_mn),
    minElo: Number(r.min_elo),
    color: String(r.color),
    secondaryColor: String(r.secondary_color),
    glowColor: String(r.glow_color),
    iconKey: String(r.icon_key),
    customIconUrl: r.custom_icon_url ? String(r.custom_icon_url) : null,
    tierOrder: Number(r.tier_order),
    animationTier: Number(r.animation_tier ?? 1),
  };
}

export async function getAllRanks(): Promise<RankDefinition[]> {
  const rows = await queryAll<Record<string, unknown>>(
    'SELECT * FROM ranks ORDER BY min_elo ASC, tier_order ASC'
  );
  return rows.map(mapRankRow);
}

export function resolveRankForElo(elo: number, ranksList?: RankDefinition[]): RankProgressInfo {
  const ranks = ranksList && ranksList.length > 0 ? ranksList : [];
  if (ranks.length === 0) {
    const fallback: RankDefinition = {
      id: 'rank_silver_3',
      name: 'Silver III',
      nameMn: 'Мөнгө III',
      minElo: 1000,
      color: '#CBD5E1',
      secondaryColor: '#64748B',
      glowColor: '#F1F5F9',
      iconKey: 'silver_3',
      customIconUrl: null,
      tierOrder: 6,
      animationTier: 1,
    };
    return { currentRank: fallback, nextRank: null, eloToNext: 0, progressPercent: 100 };
  }

  let currentIdx = 0;
  for (let i = 0; i < ranks.length; i++) {
    if (elo >= ranks[i].minElo) {
      currentIdx = i;
    }
  }

  const currentRank = ranks[currentIdx];
  const nextRank = currentIdx < ranks.length - 1 ? ranks[currentIdx + 1] : null;
  if (!nextRank) {
    return { currentRank, nextRank: null, eloToNext: 0, progressPercent: 100 };
  }

  const span = Math.max(1, nextRank.minElo - currentRank.minElo);
  const progress = Math.max(0, Math.min(100, Math.round(((elo - currentRank.minElo) / span) * 100)));
  const eloToNext = Math.max(0, nextRank.minElo - elo);
  return { currentRank, nextRank, eloToNext, progressPercent: progress };
}

export interface MatchPlayerInput {
  steamId64?: string;
  userId?: string;
  team: 'CT' | 'T';
  kills?: number;
  deaths?: number;
  assists?: number;
  adr?: number;
  hsPercent?: number;
}

export async function applyMatchResultElo(params: {
  matchId: string;
  scoreCt: number;
  scoreT: number;
  players: MatchPlayerInput[];
  reasonPrefix?: string;
  seasonId?: string;
}): Promise<{ updates: Array<{ userId: string; delta: number; eloAfter: number }>; rankUps: RankUpEvent[] }> {
  const ranks = await getAllRanks();
  const seasonId = params.seasonId || 's1';
  const now = new Date().toISOString();

  return withTransaction(async () => {
    const resolvedPlayers: Array<
      MatchPlayerInput & {
        userRow: {
          id: string;
          display_name: string;
          elo: number;
          peak_elo: number;
          seasonal_elo: number;
          placement_matches_played: number;
        };
      }
    > = [];

    for (const p of params.players) {
      let row:
        | {
            id: string;
            display_name: string;
            elo: number;
            peak_elo: number;
            seasonal_elo: number;
            placement_matches_played: number;
          }
        | undefined;
      if (p.userId) {
        row = await queryOne(
          'SELECT id, display_name, elo, peak_elo, seasonal_elo, placement_matches_played FROM users WHERE id = $1 FOR UPDATE',
          [p.userId]
        );
      } else if (p.steamId64) {
        row = await queryOne(
          'SELECT id, display_name, elo, peak_elo, seasonal_elo, placement_matches_played FROM users WHERE steam_id64 = $1 FOR UPDATE',
          [p.steamId64]
        );
      }
      if (row) {
        resolvedPlayers.push({ ...p, userRow: row });
      }
    }

    if (resolvedPlayers.length === 0) {
      return { updates: [], rankUps: [] };
    }

    const ctPlayers = resolvedPlayers.filter((p) => p.team === 'CT');
    const tPlayers = resolvedPlayers.filter((p) => p.team === 'T');
    const avgCt =
      ctPlayers.length > 0 ? ctPlayers.reduce((s, p) => s + p.userRow.elo, 0) / ctPlayers.length : 1200;
    const avgT =
      tPlayers.length > 0 ? tPlayers.reduce((s, p) => s + p.userRow.elo, 0) / tPlayers.length : 1200;

    const ctOutcome = params.scoreCt > params.scoreT ? 1 : params.scoreCt < params.scoreT ? 0 : 0.5;
    const marginMult = Math.min(1.25, 1 + Math.abs(params.scoreCt - params.scoreT) * 0.02);

    const updates: Array<{ userId: string; delta: number; eloAfter: number }> = [];
    const rankUps: RankUpEvent[] = [];

    for (const p of resolvedPlayers) {
      const u = p.userRow;
      const myTeamAvg = p.team === 'CT' ? avgCt : avgT;
      const oppTeamAvg = p.team === 'CT' ? avgT : avgCt;
      const actualScore = p.team === 'CT' ? ctOutcome : 1 - ctOutcome;
      const expected = 1 / (1 + Math.pow(10, (oppTeamAvg - myTeamAvg) / 400));

      const isPlacement = u.placement_matches_played < 5;
      const baseK = isPlacement ? 48 : u.elo >= 3000 ? 18 : 28;
      const delta = Math.round(baseK * marginMult * (actualScore - expected));
      const eloBefore = u.elo;
      const eloAfter = Math.max(0, eloBefore + delta);
      const nextSeasonal = Math.max(0, u.seasonal_elo + delta);
      const nextPeakElo = Math.max(u.peak_elo || eloBefore, eloAfter);
      const nextPlacement = u.placement_matches_played + 1;

      const beforeInfo = resolveRankForElo(eloBefore, ranks);
      const afterInfo = resolveRankForElo(eloAfter, ranks);
      const peakInfo = resolveRankForElo(nextPeakElo, ranks);

      const won = actualScore === 1 ? 1 : 0;
      const lost = actualScore === 0 ? 1 : 0;

      await execute(
        `UPDATE users
         SET elo = $1,
             seasonal_elo = $2,
             peak_elo = $3,
             peak_rank_id = $4,
             division = $5,
             placement_matches_played = $6,
             season_wins = season_wins + $7,
             season_losses = season_losses + $8
         WHERE id = $9`,
        [
          eloAfter,
          nextSeasonal,
          nextPeakElo,
          peakInfo.currentRank.id,
          afterInfo.currentRank.name,
          nextPlacement,
          won,
          lost,
          u.id,
        ]
      );

      const kills = Math.max(0, Math.round(p.kills ?? 0));
      const deaths = Math.max(0, Math.round(p.deaths ?? 0));
      const hsEst = Math.round(kills * (Math.max(0, Math.min(100, p.hsPercent ?? 0)) / 100));
      const dmgEst = Math.round((p.adr ?? 0) * Math.max(1, params.scoreCt + params.scoreT));

      await execute(
        `UPDATE player_statistics
         SET wins = wins + $1,
             losses = losses + $2,
             kills = kills + $3,
             deaths = deaths + $4,
             headshots = headshots + $5,
             damage_dealt = damage_dealt + $6,
             rounds_played = rounds_played + $7,
             weekly_elo_delta = weekly_elo_delta + $8,
             monthly_elo_delta = monthly_elo_delta + $9
         WHERE user_id = $10`,
        [won, lost, kills, deaths, hsEst, dmgEst, params.scoreCt + params.scoreT, delta, delta, u.id]
      );

      await execute(
        `INSERT INTO match_players (id, match_id, user_id, team, kills, deaths, assists, adr, hs_percent, elo_delta)
         VALUES ($1, $2, $3, $4, $5, $6, $7, $8, $9, $10)`,
        [
          crypto.randomUUID(),
          params.matchId,
          u.id,
          p.team,
          kills,
          deaths,
          Math.max(0, Math.round(p.assists ?? 0)),
          p.adr ?? 0,
          p.hsPercent ?? 0,
          delta,
        ]
      );

      await execute(
        `INSERT INTO elo_history (id, user_id, match_id, elo_before, elo_after, delta, rank_before_id, rank_after_id, reason, season_id, actor_id, created_at)
         VALUES ($1, $2, $3, $4, $5, $6, $7, $8, $9, $10, 'gameserver', $11)`,
        [
          crypto.randomUUID(),
          u.id,
          params.matchId,
          eloBefore,
          eloAfter,
          delta,
          beforeInfo.currentRank.id,
          afterInfo.currentRank.id,
          params.reasonPrefix || `Competitive Match (${params.scoreCt}:${params.scoreT})`,
          seasonId,
          now,
        ]
      );

      updates.push({ userId: u.id, delta, eloAfter });

      if (afterInfo.currentRank.tierOrder > beforeInfo.currentRank.tierOrder) {
        rankUps.push({
          userId: u.id,
          displayName: u.display_name,
          oldRank: beforeInfo.currentRank,
          newRank: afterInfo.currentRank,
          oldElo: eloBefore,
          newElo: eloAfter,
          delta,
        });
      }
    }

    return { updates, rankUps };
  });
}

export async function adjustUserEloAudited(params: {
  userId: string;
  newElo: number;
  reason: string;
  actorId: string;
  actorName: string;
}): Promise<{ ok: boolean; error?: string; eloAfter?: number; rankUp?: RankUpEvent | null }> {
  const ranks = await getAllRanks();
  return withTransaction(async () => {
    const user = await queryOne<{
      id: string;
      display_name: string;
      elo: number;
      peak_elo: number;
      seasonal_elo: number;
    }>('SELECT id, display_name, elo, peak_elo, seasonal_elo FROM users WHERE id = $1 FOR UPDATE', [
      params.userId,
    ]);
    if (!user) {
      return { ok: false, error: 'User not found' };
    }

    const clamped = Math.max(0, Math.min(20000, Math.round(params.newElo)));
    const delta = clamped - user.elo;
    const nextPeakElo = Math.max(user.peak_elo || user.elo, clamped);
    const nextSeasonal = Math.max(0, user.seasonal_elo + delta);

    const beforeInfo = resolveRankForElo(user.elo, ranks);
    const afterInfo = resolveRankForElo(clamped, ranks);
    const peakInfo = resolveRankForElo(nextPeakElo, ranks);
    const now = new Date().toISOString();

    await execute(
      `UPDATE users
       SET elo = $1,
           seasonal_elo = $2,
           peak_elo = $3,
           peak_rank_id = $4,
           division = $5
       WHERE id = $6`,
      [clamped, nextSeasonal, nextPeakElo, peakInfo.currentRank.id, afterInfo.currentRank.name, user.id]
    );

    await execute(
      `INSERT INTO elo_history (id, user_id, match_id, elo_before, elo_after, delta, rank_before_id, rank_after_id, reason, season_id, actor_id, created_at)
       VALUES ($1, $2, NULL, $3, $4, $5, $6, $7, $8, 's1', $9, $10)`,
      [
        crypto.randomUUID(),
        user.id,
        user.elo,
        clamped,
        delta,
        beforeInfo.currentRank.id,
        afterInfo.currentRank.id,
        `Admin adjustment: ${params.reason}`,
        params.actorId,
        now,
      ]
    );

    await execute(
      `INSERT INTO audit_logs (id, actor_id, actor_name, action, target, details, created_at) VALUES ($1, $2, $3, $4, $5, $6, $7)`,
      [
        crypto.randomUUID(),
        params.actorId,
        params.actorName,
        'ELO_ADJUST',
        user.display_name,
        `${user.elo} -> ${clamped} (${delta >= 0 ? '+' : ''}${delta}): ${params.reason}`,
        now,
      ]
    );

    const rankUp: RankUpEvent | null =
      afterInfo.currentRank.tierOrder > beforeInfo.currentRank.tierOrder
        ? {
            userId: user.id,
            displayName: user.display_name,
            oldRank: beforeInfo.currentRank,
            newRank: afterInfo.currentRank,
            oldElo: user.elo,
            newElo: clamped,
            delta,
          }
        : null;

    return { ok: true, eloAfter: clamped, rankUp };
  });
}

export async function performSeasonalReset(params: {
  actorId: string;
  actorName: string;
  reason: string;
}): Promise<{ resetCount: number }> {
  const ranks = await getAllRanks();
  return withTransaction(async () => {
    const users = await queryAll<{ id: string; elo: number; seasonal_elo: number }>(
      'SELECT id, elo, seasonal_elo FROM users FOR UPDATE'
    );
    const now = new Date().toISOString();

    for (const u of users) {
      const softResetElo = Math.max(400, Math.round(1000 + (u.seasonal_elo - 1000) * 0.4));
      const beforeInfo = resolveRankForElo(u.seasonal_elo, ranks);
      const afterInfo = resolveRankForElo(softResetElo, ranks);
      await execute(
        `UPDATE users SET seasonal_elo = $1, placement_matches_played = 0, season_wins = 0, season_losses = 0 WHERE id = $2`,
        [softResetElo, u.id]
      );
      await execute(
        `INSERT INTO elo_history (id, user_id, match_id, elo_before, elo_after, delta, rank_before_id, rank_after_id, reason, season_id, actor_id, created_at)
         VALUES ($1, $2, NULL, $3, $4, $5, $6, $7, $8, 's1', $9, $10)`,
        [
          crypto.randomUUID(),
          u.id,
          u.seasonal_elo,
          softResetElo,
          softResetElo - u.seasonal_elo,
          beforeInfo.currentRank.id,
          afterInfo.currentRank.id,
          `Seasonal soft reset: ${params.reason}`,
          params.actorId,
          now,
        ]
      );
    }

    await execute(
      `INSERT INTO audit_logs (id, actor_id, actor_name, action, target, details, created_at) VALUES ($1, $2, $3, $4, $5, $6, $7)`,
      [
        crypto.randomUUID(),
        params.actorId,
        params.actorName,
        'SEASONAL_RESET',
        'all_players',
        `Soft-reset seasonal ELO & placements for ${users.length} players (${params.reason})`,
        now,
      ]
    );

    return { resetCount: users.length };
  });
}

export async function getRankDistribution(): Promise<Array<{ rank: RankDefinition; count: number }>> {
  const ranks = await getAllRanks();
  const users = await queryAll<{ elo: number }>('SELECT elo FROM users WHERE deleted_at IS NULL');
  const counts = new Map<string, number>();
  for (const r of ranks) counts.set(r.id, 0);

  for (const u of users) {
    const { currentRank } = resolveRankForElo(u.elo, ranks);
    counts.set(currentRank.id, (counts.get(currentRank.id) ?? 0) + 1);
  }

  return ranks.map((rank) => ({ rank, count: counts.get(rank.id) ?? 0 }));
}
