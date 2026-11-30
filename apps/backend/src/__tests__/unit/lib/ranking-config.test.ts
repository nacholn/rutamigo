import path from 'path';
import { pathToFileURL } from 'url';
import { describe, expect, it } from 'vitest';
import {
  RANKING_DEFAULT_CONFIG,
  RANKING_SPORTS,
  SPORT_SLUGS,
  applyRankingConfigPatch,
  isRankingPeriod,
  mergeRankingConfig,
  parseRankingConfigPatch,
  rankingPeriodBounds,
  rankingPeriodOf,
  shiftRankingPeriod,
} from '@rutamigo/config';

const MIGRATION = path.resolve(__dirname, '../../../../migrations/1801200000000_rankings.mjs');

describe('ranking config', () => {
  it('the migration seed is a copy of RANKING_DEFAULT_CONFIG', async () => {
    const migration = (await import(pathToFileURL(MIGRATION).href)) as { RANKING_CONFIG_SEED: unknown };
    expect(migration.RANKING_CONFIG_SEED).toEqual(RANKING_DEFAULT_CONFIG);
  });

  it('ranks all sports together plus every catalogue sport', () => {
    expect(RANKING_SPORTS).toEqual(['all', ...SPORT_SLUGS]);
  });

  it('merges stored values over the defaults, ignoring junk', () => {
    const merged = mergeRankingConfig({
      general: { comment: { weight: 4, cap: null }, noShow: { weight: 5 }, photo: 'x', bogus: { weight: 1 } },
      organizers: { meetupHeld: { weight: 1.5, cap: 3 } },
      eligibility: { minMeetups: 0, minActiveDays: 2 },
      other: 1,
    });
    expect(merged.general.comment).toEqual({ weight: 4, cap: null });
    expect(merged.general.noShow).toEqual(RANKING_DEFAULT_CONFIG.general.noShow);
    expect(merged.general.photo).toEqual(RANKING_DEFAULT_CONFIG.general.photo);
    expect(merged.organizers.meetupHeld).toEqual({ weight: 15, cap: 3 });
    expect(merged.eligibility).toEqual({ minMeetups: 1, minActiveDays: 2 });
    expect(mergeRankingConfig({})).toEqual(RANKING_DEFAULT_CONFIG);
  });

  it('applies a patch without touching the rest', () => {
    const next = applyRankingConfigPatch(RANKING_DEFAULT_CONFIG, {
      general: { comment: { cap: 5 } },
      eligibility: { minActiveDays: 3 },
    });
    expect(next.general.comment).toEqual({ weight: 1, cap: 5 });
    expect(next.general.photo).toEqual(RANKING_DEFAULT_CONFIG.general.photo);
    expect(next.eligibility).toEqual({ minMeetups: 1, minActiveDays: 3 });
    expect(RANKING_DEFAULT_CONFIG.general.comment.cap).toBe(30);
  });
});

describe('parseRankingConfigPatch', () => {
  it('accepts a partial patch', () => {
    expect(
      parseRankingConfigPatch({
        general: { comment: { weight: 2, cap: null }, noShow: { weight: -3 } },
        organizers: { participant: { cap: 10 } },
        eligibility: { minMeetups: 2 },
      })
    ).toEqual({
      ok: true,
      value: {
        general: { comment: { weight: 2, cap: null }, noShow: { weight: -3 } },
        organizers: { participant: { cap: 10 } },
        eligibility: { minMeetups: 2 },
      },
    });
  });

  it.each([
    [null, 'body', 'invalid_body'],
    [[], 'body', 'invalid_body'],
    [{}, 'body', 'empty'],
    [{ general: {} }, 'body', 'empty'],
    [{ weights: {} }, 'weights', 'unknown_key'],
    [{ general: 1 }, 'general', 'invalid'],
    [{ general: { meetupHeld: { weight: 1 } } }, 'general.meetupHeld', 'unknown_key'],
    [{ general: { comment: 3 } }, 'general.comment', 'invalid'],
    [{ general: { comment: { points: 3 } } }, 'general.comment.points', 'unknown_key'],
    [{ general: { comment: { weight: '3' } } }, 'general.comment.weight', 'invalid'],
    [{ general: { comment: { weight: 1.5 } } }, 'general.comment.weight', 'not_integer'],
    [{ general: { comment: { weight: -1 } } }, 'general.comment.weight', 'out_of_range'],
    [{ general: { comment: { weight: 1001 } } }, 'general.comment.weight', 'out_of_range'],
    [{ general: { noShow: { weight: 2 } } }, 'general.noShow.weight', 'out_of_range'],
    [{ organizers: { lateCancellation: { weight: 1 } } }, 'organizers.lateCancellation.weight', 'out_of_range'],
    [{ general: { comment: { cap: 0 } } }, 'general.comment.cap', 'out_of_range'],
    [{ general: { comment: { cap: 2.5 } } }, 'general.comment.cap', 'not_integer'],
    [{ eligibility: { minMeetups: 0 } }, 'eligibility.minMeetups', 'out_of_range'],
    [{ eligibility: { minActiveDays: 32 } }, 'eligibility.minActiveDays', 'out_of_range'],
    [{ eligibility: { minActiveDays: '1' } }, 'eligibility.minActiveDays', 'invalid'],
    [{ eligibility: { other: 1 } }, 'eligibility.other', 'unknown_key'],
  ])('rejects %j (%s: %s)', (body, field, code) => {
    expect(parseRankingConfigPatch(body)).toEqual({ ok: false, field, code });
  });
});

describe('ranking periods', () => {
  it('validates YYYY-MM', () => {
    expect(isRankingPeriod('2026-11')).toBe(true);
    expect(isRankingPeriod('2026-13')).toBe(false);
    expect(isRankingPeriod('2026-1')).toBe(false);
    expect(isRankingPeriod('1999-12')).toBe(false);
    expect(isRankingPeriod(202611)).toBe(false);
  });

  it('uses the month in Madrid time', () => {
    // 23:30 UTC on 31 Dec is already 1 Jan in Madrid.
    expect(rankingPeriodOf(new Date('2026-12-31T23:30:00Z'))).toBe('2027-01');
    expect(rankingPeriodOf(new Date('2026-11-28T10:00:00Z'))).toBe('2026-11');
  });

  it('shifts across years and gives [start, end) days', () => {
    expect(shiftRankingPeriod('2026-01', -1)).toBe('2025-12');
    expect(shiftRankingPeriod('2026-12', 1)).toBe('2027-01');
    expect(rankingPeriodBounds('2026-12')).toEqual({ startDate: '2026-12-01', endDate: '2027-01-01' });
  });
});
