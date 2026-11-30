import { describe, expect, it } from 'vitest';
import { RANKING_DEFAULT_CONFIG, applyRankingConfigPatch, type RankingConfig } from '@rutamigo/config';
import {
  RANKING_STATS_SQL,
  buildCategoryEntries,
  buildRankingEntries,
  competitionRanks,
  emptyCounts,
  rowsToMonthStats,
  scopeCounts,
  scoreCategory,
  type SignalCounts,
  type UserMonthStats,
} from '@/lib/rankings-score';

const counts = (values: Partial<SignalCounts>): SignalCounts => ({ ...emptyCounts(), ...values });

const user = (
  userId: string,
  base: Partial<SignalCounts>,
  sports: Record<string, Partial<SignalCounts>>,
  flags: Partial<Pick<UserMonthStats, 'excluded' | 'isActive'>> = {}
): UserMonthStats => ({
  userId,
  excluded: flags.excluded ?? false,
  isActive: flags.isActive ?? true,
  base: counts(base),
  sports: new Map(Object.entries(sports).map(([s, c]) => [s, counts(c)])),
});

describe('RANKING_STATS_SQL', () => {
  it('never counts cancelled meetups, their RSVPs, comments or photos, nor the waitlist or guests', () => {
    expect(RANKING_STATS_SQL).toContain("m.status <> 'cancelled' AND (m.status = 'finished' OR m.starts_at <= b.now_at)) AS held");
    expect(RANKING_STATS_SQL).toContain("COUNT(*) FILTER (WHERE meetup_status <> 'cancelled' AND NOT own) AS meetup_signup");
    expect(RANKING_STATS_SQL).toContain("WHERE m.status <> 'cancelled' AND c.created_at >= b.from_at");
    expect(RANKING_STATS_SQL).toContain("i.uploaded_by IS NOT NULL AND m.status <> 'cancelled'");
    expect(RANKING_STATS_SQL).toContain("WHERE mp.status = 'signed_up'");
    expect(RANKING_STATS_SQL).not.toContain('meetup_guests');
  });

  it('bounds everything to the month in Madrid time and takes values as parameters', () => {
    expect(RANKING_STATS_SQL).toContain("($1::date::timestamp AT TIME ZONE 'Europe/Madrid') AS from_at");
    expect(RANKING_STATS_SQL).toContain("($2::date::timestamp AT TIME ZONE 'Europe/Madrid') AS to_at");
    expect(RANKING_STATS_SQL).toContain('WHERE day >= $1::date AND day < $2::date');
  });

  it('only penalises late cancellations made by the organiser within 24 h', () => {
    expect(RANKING_STATS_SQL).toMatch(
      /pm\.status = 'cancelled' AND pm\.cancelled_by = pm\.created_by\s+AND pm\.cancelled_at > pm\.starts_at - INTERVAL '24 hours'/
    );
  });
});

describe('rowsToMonthStats', () => {
  it('groups the base row and the sport rows per user', () => {
    const stats = rowsToMonthStats([
      { user_id: 'u1', sport: null, exclude_from_ranking: true, is_active: true, friendship: '2', active_day: 3 },
      { user_id: 'u1', sport: 'trail', meetup_attended: '1', comment: 4 },
      { user_id: 'u2', sport: 'running', meetup_joined: 2 },
      { user_id: 'u2', sport: null, exclude_from_ranking: false, is_active: false },
    ]);
    expect(stats).toHaveLength(2);
    const [u1, u2] = stats;
    expect(u1.excluded).toBe(true);
    expect(u1.base.friendship).toBe(2);
    expect(u1.base.activeDay).toBe(3);
    expect(u1.sports.get('trail')).toMatchObject({ meetupAttended: 1, comment: 4 });
    expect(u2.isActive).toBe(false);
    expect(u2.sports.get('running')?.meetupJoined).toBe(2);
  });
});

describe('scoreCategory (general)', () => {
  const config = RANKING_DEFAULT_CONFIG;

  it('adds weight × count per signal', () => {
    const result = scoreCategory('general', counts({ meetupAttended: 2, meetupSignup: 1, comment: 3, activeDay: 4 }), 4, config);
    expect(result.score).toBe(2 * 10 + 3 + 3 + 4 * 2);
    expect(result.breakdown.points).toEqual({ meetupAttended: 20, meetupSignup: 3, comment: 3, activeDay: 8 });
    expect(result.breakdown.counts).toEqual({ meetupAttended: 2, meetupSignup: 1, comment: 3, activeDay: 4 });
    expect(result.eligible).toBe(true);
  });

  it('applies the monthly caps (in items) but keeps the raw count in the breakdown', () => {
    const result = scoreCategory('general', counts({ meetupAttended: 1, comment: 500, photo: 99, activeDay: 31 }), 31, config);
    expect(result.breakdown.points.comment).toBe(30);
    expect(result.breakdown.points.photo).toBe(20);
    expect(result.breakdown.points.activeDay).toBe(50);
    expect(result.breakdown.counts.comment).toBe(500);
  });

  it('penalises no-shows (uncapped) and never goes below 0', () => {
    const penalised = scoreCategory('general', counts({ meetupAttended: 2, noShow: 1, activeDay: 1 }), 1, config);
    expect(penalised.score).toBe(20 - 8 + 2);
    const negative = scoreCategory('general', counts({ meetupJoined: 1, noShow: 5, activeDay: 1 }), 1, config);
    expect(negative.score).toBe(0);
    expect(negative.breakdown.points.noShow).toBe(-40);
  });

  it('needs a meetup taken part in and an active day to be eligible', () => {
    expect(scoreCategory('general', counts({ comment: 30, friendship: 10, activeDay: 20 }), 20, config).eligible).toBe(false);
    expect(scoreCategory('general', counts({ meetupAttended: 3 }), 0, config).eligible).toBe(false);
    expect(scoreCategory('general', counts({ meetupJoined: 1 }), 1, config).eligible).toBe(true);
    // A signup alone (meetup not held yet) or a no-show is not taking part.
    expect(scoreCategory('general', counts({ meetupSignup: 3, noShow: 1 }), 1, config).eligible).toBe(false);
  });

  it('uses the weights, caps and thresholds of the live config', () => {
    const custom: RankingConfig = applyRankingConfigPatch(config, {
      general: { comment: { weight: 5, cap: null }, noShow: { weight: 0 } },
      eligibility: { minMeetups: 2, minActiveDays: 0 },
    });
    const result = scoreCategory('general', counts({ meetupAttended: 1, comment: 100, noShow: 2 }), 0, custom);
    expect(result.breakdown.points).toEqual({ meetupAttended: 10, comment: 500, noShow: 0 });
    expect(result.eligible).toBe(false);
    expect(scoreCategory('general', counts({ meetupAttended: 2 }), 0, custom).eligible).toBe(true);
  });
});

describe('scoreCategory (organizers)', () => {
  it('scores held meetups, participants and series, and penalises late cancellations', () => {
    const result = scoreCategory(
      'organizers',
      counts({ meetupHeld: 2, participant: 7, seriesOccurrence: 1, lateCancellation: 1 }),
      1,
      RANKING_DEFAULT_CONFIG
    );
    expect(result.score).toBe(30 + 21 + 5 - 10);
    expect(result.eligible).toBe(true);
  });

  it('is not eligible without a held meetup with someone else', () => {
    const result = scoreCategory('organizers', counts({ lateCancellation: 2 }), 5, RANKING_DEFAULT_CONFIG);
    expect(result).toMatchObject({ score: 0, eligible: false });
  });
});

describe('scopeCounts (per-sport split)', () => {
  const stats = user('u', { friendship: 3, groupJoined: 1, activeDay: 5 }, {
    trail: { meetupAttended: 2, comment: 1 },
    running: { meetupAttended: 1, noShow: 1 },
  });

  it("'all' sums every sport plus the signals without sport", () => {
    expect(scopeCounts(stats, 'all')).toMatchObject({
      meetupAttended: 3,
      noShow: 1,
      comment: 1,
      friendship: 3,
      groupJoined: 1,
      activeDay: 5,
    });
  });

  it('a sport only has its own meetup signals (no friendships, groups or active days)', () => {
    expect(scopeCounts(stats, 'trail')).toMatchObject({ meetupAttended: 2, comment: 1, friendship: 0, activeDay: 0 });
    expect(scopeCounts(stats, 'cycling')).toEqual(emptyCounts());
  });
});

describe('competitionRanks', () => {
  it('ranks 1, 2, 2, 4 with ties sharing a position', () => {
    const ranked = competitionRanks([
      { userId: 'c', score: 10 },
      { userId: 'a', score: 30 },
      { userId: 'b', score: 10 },
      { userId: 'd', score: 5 },
    ]);
    expect(ranked.map((r) => [r.userId, r.rank])).toEqual([
      ['a', 1],
      ['b', 2],
      ['c', 2],
      ['d', 4],
    ]);
  });
});

describe('buildCategoryEntries', () => {
  const config = RANKING_DEFAULT_CONFIG;
  const users = [
    user('a', { activeDay: 2 }, { trail: { meetupAttended: 2 } }),
    user('b', { activeDay: 2 }, { trail: { meetupAttended: 2 } }),
    user('c', { activeDay: 1 }, { running: { meetupAttended: 5 } }, { excluded: true }),
    user('d', { activeDay: 1 }, { running: { meetupAttended: 1 } }, { isActive: false }),
    user('e', { activeDay: 9, friendship: 4 }, {}),
    user('f', { activeDay: 1 }, { trail: { meetupJoined: 1 } }),
  ];
  const entries = buildCategoryEntries('general', users, config);
  const find = (userId: string, sport: string) => entries.find((e) => e.userId === userId && e.sport === sport);

  it('ranks per scope among eligible, active, not excluded users with score > 0', () => {
    expect(find('a', 'all')?.rank).toBe(1);
    expect(find('b', 'all')?.rank).toBe(1);
    expect(find('f', 'all')?.rank).toBe(3);
    expect(find('c', 'all')).toMatchObject({ rank: null, score: 52 });
    expect(find('d', 'all')?.rank).toBeNull();
    expect(find('e', 'all')).toMatchObject({ rank: null, eligible: false });
  });

  it('stores one row per sport with activity plus all, and ranks each sport on its own', () => {
    expect(find('a', 'trail')).toMatchObject({ rank: 1, score: 20 });
    expect(find('f', 'trail')).toMatchObject({ rank: 3, score: 6 });
    expect(find('c', 'running')?.rank).toBeNull();
    expect(find('a', 'running')).toBeUndefined();
    expect(find('e', 'trail')).toBeUndefined();
  });

  it('organizers only lists people with organiser signals', () => {
    const organizers = buildRankingEntries(
      [...users, user('o', { activeDay: 1 }, { trail: { meetupHeld: 1, participant: 3 } })],
      config
    ).organizers;
    expect(organizers.map((e) => [e.userId, e.sport, e.rank])).toEqual([
      ['o', 'all', 1],
      ['o', 'trail', 1],
    ]);
  });
});
