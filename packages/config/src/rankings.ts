/**
 * Monthly rankings (Block 11), shared by backend, web and webadmin.
 *
 * Two categories per calendar month (Europe/Madrid): `general` (interaction: going out and
 * taking part) and `organizers` (meetups organised that really happened). Each one is ranked
 * for every sport and for all sports together (`sport = 'all'`). See
 * docs/features/FEATURE_RANKINGS.md.
 *
 * Scoring config: every signal has an integer `weight` (points per item; ≤ 0 for penalties)
 * and an optional `cap` (max items counted per month; `null` = uncapped). The backend stores
 * the live values in `ranking_config` (editable from webadmin) and falls back to these defaults
 * for anything missing.
 */
import { SPORT_SLUGS, type SportSlug } from './sports';
import { localDateInZone } from './meetup-series';
import type { UserSummary } from './types';

export const RANKING_CATEGORIES = ['general', 'organizers'] as const;
export type RankingCategory = (typeof RANKING_CATEGORIES)[number];

/** `all` = every sport together; otherwise one sport of the catalogue. */
export const RANKING_ALL_SPORTS = 'all';
export type RankingSport = typeof RANKING_ALL_SPORTS | SportSlug;
export const RANKING_SPORTS: readonly RankingSport[] = [RANKING_ALL_SPORTS, ...SPORT_SLUGS];

/** Months are calendar months in this zone. */
export const RANKING_TIMEZONE = 'Europe/Madrid';

/**
 * The previous month stays open (recomputed every refresh, attendance is often marked a day
 * late) until this day of the next month; the first refresh from that day closes it for good.
 */
export const RANKING_FINALIZE_DAY = 3;

/** Positions shown as a badge (podium). */
export const RANKING_PODIUM_SIZE = 3;

export const RANKING_DEFAULT_LIMIT = 20;
export const RANKING_MAX_LIMIT = 100;

// ── Signals and config ──────────────────────────────────────────────────────────

export const GENERAL_SIGNALS = [
  'meetupAttended',
  'meetupJoined',
  'meetupSignup',
  'noShow',
  'comment',
  'photo',
  'friendship',
  'groupJoined',
  'activeDay',
] as const;
export type GeneralSignal = (typeof GENERAL_SIGNALS)[number];

export const ORGANIZER_SIGNALS = ['meetupHeld', 'participant', 'seriesOccurrence', 'lateCancellation'] as const;
export type OrganizerSignal = (typeof ORGANIZER_SIGNALS)[number];

export type RankingSignal = GeneralSignal | OrganizerSignal;

/** Signals whose weight must be ≤ 0. */
export const RANKING_PENALTY_SIGNALS: readonly RankingSignal[] = ['noShow', 'lateCancellation'];

/**
 * Signals tied to one sport (they come from a meetup, which has exactly one sport). The rest
 * (friendships, groups joined, active days) only count in `sport = 'all'`.
 */
export const RANKING_SPORT_SIGNALS: readonly RankingSignal[] = [
  'meetupAttended',
  'meetupJoined',
  'meetupSignup',
  'noShow',
  'comment',
  'photo',
  'meetupHeld',
  'participant',
  'seriesOccurrence',
  'lateCancellation',
];

export interface RankingSignalConfig {
  /** Points per item (integer). Penalties are ≤ 0. */
  weight: number;
  /** Max items counted per month and sport; null = uncapped. */
  cap: number | null;
}

export interface RankingEligibility {
  /** Meetups taken part in (general) or held with someone else (organizers) needed to rank. */
  minMeetups: number;
  /** Days with activity in the month needed to rank (both categories). */
  minActiveDays: number;
}

export interface RankingConfig {
  general: Record<GeneralSignal, RankingSignalConfig>;
  organizers: Record<OrganizerSignal, RankingSignalConfig>;
  eligibility: RankingEligibility;
}

export const RANKING_CONFIG_KEYS = ['general', 'organizers', 'eligibility'] as const;
export type RankingConfigKey = (typeof RANKING_CONFIG_KEYS)[number];

/**
 * Defaults. The seed of migration 1801200000000_rankings.mjs is a frozen copy (a test compares
 * them). Going out weighs far more than chatting: a month of capped interaction (~100 points)
 * equals about ten meetups.
 */
export const RANKING_DEFAULT_CONFIG: RankingConfig = {
  general: {
    /** Held meetup, attendance confirmed (present / completed). */
    meetupAttended: { weight: 10, cap: 20 },
    /** Held meetup with a seat, attendance not taken (still signed_up) or did_not_finish. */
    meetupJoined: { weight: 6, cap: 20 },
    /** Seat in a non-cancelled meetup of the month organised by someone else. */
    meetupSignup: { weight: 3, cap: 20 },
    /** Marked no-show in a held meetup. */
    noShow: { weight: -8, cap: null },
    comment: { weight: 1, cap: 30 },
    photo: { weight: 2, cap: 10 },
    friendship: { weight: 2, cap: 10 },
    groupJoined: { weight: 3, cap: 5 },
    activeDay: { weight: 2, cap: 25 },
  },
  organizers: {
    /** Own meetup that happened (not cancelled) with ≥ 1 other registered participant. */
    meetupHeld: { weight: 15, cap: 30 },
    /** Other registered participants of those meetups (no-shows excluded). */
    participant: { weight: 3, cap: 150 },
    /** Held meetups that are occurrences of a recurring series (bonus on top of meetupHeld). */
    seriesOccurrence: { weight: 5, cap: 30 },
    /** Own meetup with people signed up, cancelled by the organiser < 24 h before its start. */
    lateCancellation: { weight: -10, cap: null },
  },
  eligibility: { minMeetups: 1, minActiveDays: 1 },
};

/** Exported for the default flat views (tables, docs). Alias of the default config. */
export const RANKING_DEFAULT_WEIGHTS = RANKING_DEFAULT_CONFIG;

export const RANKING_WEIGHT_LIMIT = 1000;
export const RANKING_CAP_LIMIT = 1000;
export const RANKING_ELIGIBILITY_LIMIT = 31;

// ── API shapes ──────────────────────────────────────────────────────────────────

/** Stored per user / period / category / sport (monthly_rankings.breakdown). */
export interface RankingBreakdown {
  /** Raw items in the month (before caps). */
  counts: Partial<Record<RankingSignal, number>>;
  /** Points each signal contributed (after caps). */
  points: Partial<Record<RankingSignal, number>>;
  /** Met the eligibility thresholds. */
  eligible: boolean;
}

export interface RankingRow {
  rank: number;
  score: number;
  user: UserSummary;
}

export interface MyRanking {
  /** null = not ranked (not eligible, score 0, excluded or no activity). */
  rank: number | null;
  score: number;
  breakdown: RankingBreakdown | null;
  /** Points to reach the next better position (tying it is enough); null if first or unranked. */
  toNext: number | null;
  /** Points to reach the podium (0 when on it); null if unranked. */
  podiumGap: number | null;
  /** Excluded from the rankings from webadmin. */
  excluded: boolean;
}

export interface RankingList {
  period: string;
  category: RankingCategory;
  sport: RankingSport;
  isFinal: boolean;
  /** Last refresh of this period/category; null if never computed. */
  refreshedAt: string | null;
  items: RankingRow[];
  me: MyRanking;
  /**
   * The minimums to rank as ranking_config has them now (defaults if never changed), for the
   * "how to get ranked" hint. Optional so older backends / fixtures stay valid.
   */
  eligibility?: RankingEligibility;
}

export interface RankingPeriod {
  period: string;
  isFinal: boolean;
  refreshedAt: string | null;
  finalizedAt: string | null;
}

export interface RankingBadge {
  period: string;
  category: RankingCategory;
  sport: RankingSport;
  rank: number;
}

export interface AdminRankingRow {
  rank: number | null;
  score: number;
  userId: string;
  name: string;
  email: string;
  isActive: boolean;
  excluded: boolean;
  breakdown: RankingBreakdown;
  updatedAt: string;
}

export interface AdminRankingList {
  period: string;
  category: RankingCategory;
  sport: RankingSport;
  isFinal: boolean;
  refreshedAt: string | null;
  items: AdminRankingRow[];
  total: number;
  limit: number;
  offset: number;
}

export interface RankingRefreshPeriodResult {
  period: string;
  category: RankingCategory;
  /** `final` = already finalized, not touched. */
  status: 'refreshed' | 'finalized' | 'final';
  rows: number;
  ranked: number;
  removed: number;
}

export interface RankingRefreshResult {
  results: RankingRefreshPeriodResult[];
}

// ── Periods ─────────────────────────────────────────────────────────────────────

const PERIOD_RE = /^(\d{4})-(0[1-9]|1[0-2])$/;

export const isRankingPeriod = (value: unknown): value is string =>
  typeof value === 'string' && PERIOD_RE.test(value) && Number(value.slice(0, 4)) >= 2000;

export const isRankingCategory = (value: unknown): value is RankingCategory =>
  typeof value === 'string' && (RANKING_CATEGORIES as readonly string[]).includes(value);

export const isRankingSport = (value: unknown): value is RankingSport =>
  typeof value === 'string' && (RANKING_SPORTS as readonly string[]).includes(value);

/** The month ("YYYY-MM") of `now` in Europe/Madrid. */
export const rankingPeriodOf = (now: Date): string => localDateInZone(now, RANKING_TIMEZONE).slice(0, 7);

/** "YYYY-MM" + `months`. */
export function shiftRankingPeriod(period: string, months: number): string {
  const [year, month] = period.split('-').map(Number);
  const index = year * 12 + (month - 1) + months;
  return `${Math.floor(index / 12)}-${String((index % 12) + 1).padStart(2, '0')}`;
}

/** First local day of the month and of the next one ("YYYY-MM-DD"), the period's [start, end). */
export const rankingPeriodBounds = (period: string) => ({
  startDate: `${period}-01`,
  endDate: `${shiftRankingPeriod(period, 1)}-01`,
});

// ── Config validation ───────────────────────────────────────────────────────────

export type RankingConfigPatch = {
  general?: Partial<Record<GeneralSignal, Partial<RankingSignalConfig>>>;
  organizers?: Partial<Record<OrganizerSignal, Partial<RankingSignalConfig>>>;
  eligibility?: Partial<RankingEligibility>;
};

export type RankingConfigError = {
  ok: false;
  /** `general.comment.weight`, `eligibility.minMeetups`, `body`… */
  field: string;
  code: 'invalid_body' | 'unknown_key' | 'invalid' | 'not_integer' | 'out_of_range' | 'empty';
};

export type RankingConfigParseResult = { ok: true; value: RankingConfigPatch } | RankingConfigError;

const isPlainObject = (value: unknown): value is Record<string, unknown> =>
  !!value && typeof value === 'object' && !Array.isArray(value);

const SIGNALS_BY_CATEGORY: Record<RankingCategory, readonly RankingSignal[]> = {
  general: GENERAL_SIGNALS,
  organizers: ORGANIZER_SIGNALS,
};

function checkWeight(signal: RankingSignal, value: unknown, field: string): RankingConfigError | null {
  if (typeof value !== 'number' || !Number.isFinite(value)) return { ok: false, field, code: 'invalid' };
  if (!Number.isInteger(value)) return { ok: false, field, code: 'not_integer' };
  const penalty = RANKING_PENALTY_SIGNALS.includes(signal);
  const inRange = penalty
    ? value <= 0 && value >= -RANKING_WEIGHT_LIMIT
    : value >= 0 && value <= RANKING_WEIGHT_LIMIT;
  return inRange ? null : { ok: false, field, code: 'out_of_range' };
}

function checkCap(value: unknown, field: string): RankingConfigError | null {
  if (value === null) return null;
  if (typeof value !== 'number' || !Number.isFinite(value)) return { ok: false, field, code: 'invalid' };
  if (!Number.isInteger(value)) return { ok: false, field, code: 'not_integer' };
  return value >= 1 && value <= RANKING_CAP_LIMIT ? null : { ok: false, field, code: 'out_of_range' };
}

/**
 * Validates PATCH /api/webadmin/rankings/config: a partial `{ general?: { <signal>?: { weight?,
 * cap? } }, organizers?: …, eligibility?: { minMeetups?, minActiveDays? } }`. Weights are
 * integers in ±RANKING_WEIGHT_LIMIT (≤ 0 for penalties, ≥ 0 otherwise), caps integers
 * 1..RANKING_CAP_LIMIT or null, eligibility integers 0..31 (minMeetups ≥ 1).
 */
export function parseRankingConfigPatch(value: unknown): RankingConfigParseResult {
  if (!isPlainObject(value)) return { ok: false, field: 'body', code: 'invalid_body' };
  const patch: RankingConfigPatch = {};
  let touched = 0;

  for (const [key, section] of Object.entries(value)) {
    if (key === 'eligibility') {
      if (!isPlainObject(section)) return { ok: false, field: key, code: 'invalid' };
      const parsed: Partial<RankingEligibility> = {};
      for (const [name, raw] of Object.entries(section)) {
        const field = `eligibility.${name}`;
        if (name !== 'minMeetups' && name !== 'minActiveDays') return { ok: false, field, code: 'unknown_key' };
        if (typeof raw !== 'number' || !Number.isFinite(raw)) return { ok: false, field, code: 'invalid' };
        if (!Number.isInteger(raw)) return { ok: false, field, code: 'not_integer' };
        const min = name === 'minMeetups' ? 1 : 0;
        if (raw < min || raw > RANKING_ELIGIBILITY_LIMIT) return { ok: false, field, code: 'out_of_range' };
        parsed[name] = raw;
        touched++;
      }
      patch.eligibility = parsed;
      continue;
    }
    if (!isRankingCategory(key)) return { ok: false, field: key, code: 'unknown_key' };
    if (!isPlainObject(section)) return { ok: false, field: key, code: 'invalid' };
    const signals = SIGNALS_BY_CATEGORY[key];
    const parsedSection: Record<string, Partial<RankingSignalConfig>> = {};
    for (const [signal, raw] of Object.entries(section)) {
      const base = `${key}.${signal}`;
      if (!(signals as readonly string[]).includes(signal)) return { ok: false, field: base, code: 'unknown_key' };
      if (!isPlainObject(raw)) return { ok: false, field: base, code: 'invalid' };
      const parsed: Partial<RankingSignalConfig> = {};
      for (const [prop, v] of Object.entries(raw)) {
        const field = `${base}.${prop}`;
        if (prop === 'weight') {
          const error = checkWeight(signal as RankingSignal, v, field);
          if (error) return error;
          parsed.weight = v as number;
        } else if (prop === 'cap') {
          const error = checkCap(v, field);
          if (error) return error;
          parsed.cap = v as number | null;
        } else {
          return { ok: false, field, code: 'unknown_key' };
        }
        touched++;
      }
      parsedSection[signal] = parsed;
    }
    if (key === 'general') patch.general = parsedSection as RankingConfigPatch['general'];
    else patch.organizers = parsedSection as RankingConfigPatch['organizers'];
  }

  if (touched === 0) return { ok: false, field: 'body', code: 'empty' };
  return { ok: true, value: patch };
}

/**
 * The config stored in `ranking_config` (possibly partial, stale or tampered) merged over the
 * defaults: unknown keys and invalid values are ignored, so scoring never breaks.
 */
export function mergeRankingConfig(stored: Partial<Record<string, unknown>>): RankingConfig {
  const merged: RankingConfig = {
    general: { ...RANKING_DEFAULT_CONFIG.general },
    organizers: { ...RANKING_DEFAULT_CONFIG.organizers },
    eligibility: { ...RANKING_DEFAULT_CONFIG.eligibility },
  };
  for (const category of RANKING_CATEGORIES) {
    const section = stored[category];
    if (!isPlainObject(section)) continue;
    const target = merged[category] as Record<string, RankingSignalConfig>;
    for (const signal of SIGNALS_BY_CATEGORY[category]) {
      const raw = section[signal];
      if (!isPlainObject(raw)) continue;
      const next = { ...target[signal] };
      if (!checkWeight(signal, raw.weight, 'w')) next.weight = raw.weight as number;
      if ('cap' in raw && !checkCap(raw.cap, 'c')) next.cap = raw.cap as number | null;
      target[signal] = next;
    }
  }
  const eligibility = stored.eligibility;
  if (isPlainObject(eligibility)) {
    const { minMeetups, minActiveDays } = eligibility;
    if (Number.isInteger(minMeetups) && (minMeetups as number) >= 1 && (minMeetups as number) <= RANKING_ELIGIBILITY_LIMIT) {
      merged.eligibility.minMeetups = minMeetups as number;
    }
    if (Number.isInteger(minActiveDays) && (minActiveDays as number) >= 0 && (minActiveDays as number) <= RANKING_ELIGIBILITY_LIMIT) {
      merged.eligibility.minActiveDays = minActiveDays as number;
    }
  }
  return merged;
}

/** Applies a validated patch on top of a full config. */
export function applyRankingConfigPatch(config: RankingConfig, patch: RankingConfigPatch): RankingConfig {
  const next: RankingConfig = {
    general: { ...config.general },
    organizers: { ...config.organizers },
    eligibility: { ...config.eligibility, ...patch.eligibility },
  };
  for (const category of RANKING_CATEGORIES) {
    const section = patch[category] as Partial<Record<RankingSignal, Partial<RankingSignalConfig>>> | undefined;
    if (!section) continue;
    const target = next[category] as Record<string, RankingSignalConfig>;
    for (const [signal, change] of Object.entries(section)) {
      if (change) target[signal] = { ...target[signal], ...change };
    }
  }
  return next;
}
