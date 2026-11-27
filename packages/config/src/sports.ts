/**
 * Multi-sport catalogue. The database tables `sports` and `sport_disciplines` are the source of
 * truth at runtime (seeded by the initial migration with these same slugs); these constants
 * give the apps type safety. A test checks that the migration seeds exactly these slugs.
 */

export const SPORT_SLUGS = ['running', 'trail', 'trekking', 'cycling'] as const;
export type SportSlug = (typeof SPORT_SLUGS)[number];

/**
 * What a sport is usually measured by: pace (min/km), speed (km/h) or total duration. Pace and
 * speed are both STORED as seconds per km; `speed` only changes how it is shown and typed.
 */
export const PRIMARY_METRICS = ['pace', 'duration', 'speed'] as const;
export type PrimaryMetric = (typeof PRIMARY_METRICS)[number];

export const SPORT_DISCIPLINES = {
  running: ['road', 'track', 'cross_country', 'urban'],
  trail: ['short', 'marathon', 'ultra', 'vertical', 'skyrunning'],
  trekking: ['hiking', 'mountain', 'long_distance', 'nordic_walking'],
  /** The bike type is the discipline (as in Bicicita, e-MTB is one more). */
  cycling: ['road', 'mtb', 'e_mtb', 'gravel', 'enduro', 'urban'],
} as const satisfies Record<SportSlug, readonly string[]>;

export type DisciplineSlug = (typeof SPORT_DISCIPLINES)[SportSlug][number];

export const SPORT_PRIMARY_METRIC: Record<SportSlug, PrimaryMetric> = {
  running: 'pace',
  trail: 'pace',
  trekking: 'duration',
  cycling: 'speed',
};

/** True for the sports that store a pace / speed (seconds per km). */
export function hasPace(sport: SportSlug): boolean {
  return SPORT_PRIMARY_METRIC[sport] !== 'duration';
}

export function isSportSlug(value: unknown): value is SportSlug {
  return typeof value === 'string' && (SPORT_SLUGS as readonly string[]).includes(value);
}

export function isDisciplineOf(sport: SportSlug, value: unknown): value is DisciplineSlug {
  return (
    typeof value === 'string' && (SPORT_DISCIPLINES[sport] as readonly string[]).includes(value)
  );
}

/** The valid disciplines of `sport`, without duplicates; null if the value is not valid. */
export function parseDisciplines(sport: SportSlug, value: unknown): DisciplineSlug[] | null {
  if (!Array.isArray(value)) return null;
  if (!value.every((v) => isDisciplineOf(sport, v))) return null;
  return [...new Set(value as DisciplineSlug[])];
}

// ---------------------------------------------------------------------------------------------
// Levels (the same three levels for every sport)
// ---------------------------------------------------------------------------------------------

export const LEVELS = ['beginner', 'intermediate', 'advanced'] as const;
export type Level = (typeof LEVELS)[number];

export function isLevel(value: unknown): value is Level {
  return typeof value === 'string' && (LEVELS as readonly string[]).includes(value);
}

// ---------------------------------------------------------------------------------------------
// Pace, stored as seconds per km
// ---------------------------------------------------------------------------------------------

/** 2:00 min/km (world class) to 20:00 min/km (brisk walk): anything else is a typo. */
export const MIN_PACE_SEC_PER_KM = 120;
export const MAX_PACE_SEC_PER_KM = 1200;

/**
 * Valid range per sport, in s/km. The database only checks the widest envelope (60–1200);
 * the per-sport range lives here. Cycling: 60 s/km (60 km/h) to 720 s/km (5 km/h).
 */
export const PACE_BOUNDS: Record<SportSlug, { min: number; max: number }> = {
  running: { min: MIN_PACE_SEC_PER_KM, max: MAX_PACE_SEC_PER_KM },
  trail: { min: MIN_PACE_SEC_PER_KM, max: MAX_PACE_SEC_PER_KM },
  trekking: { min: MIN_PACE_SEC_PER_KM, max: MAX_PACE_SEC_PER_KM },
  cycling: { min: 60, max: 720 },
};

function isIntegerBetween(value: unknown, min: number, max: number): value is number {
  return typeof value === 'number' && Number.isInteger(value) && value >= min && value <= max;
}

/** A running pace (2:00–20:00 min/km). Use `isValidPaceFor` when the sport is known. */
export function isValidPace(value: unknown): value is number {
  return isIntegerBetween(value, MIN_PACE_SEC_PER_KM, MAX_PACE_SEC_PER_KM);
}

/** A pace (s/km) inside the range of `sport`. */
export function isValidPaceFor(sport: SportSlug, value: unknown): value is number {
  const { min, max } = PACE_BOUNDS[sport];
  return isIntegerBetween(value, min, max);
}

/** 330 → "5:30" (min/km). */
export function formatPace(secPerKm: number): string {
  const total = Math.round(secPerKm);
  const minutes = Math.floor(total / 60);
  const seconds = total % 60;
  return `${minutes}:${String(seconds).padStart(2, '0')}`;
}

/** "5:30" (also 5'30 and 5.30) → 330; null when it is not a valid pace. */
export function parsePace(value: string): number | null {
  const match = value.trim().match(/^(\d{1,2})[:'.’](\d{2})$/);
  if (!match) return null;
  const seconds = Number(match[2]);
  if (seconds > 59) return null;
  const total = Number(match[1]) * 60 + seconds;
  return isValidPace(total) ? total : null;
}

/** min/km pace → km/h, one decimal: 300 s/km → 12. */
export function paceToSpeedKmh(secPerKm: number): number {
  return Math.round((3600 / secPerKm) * 10) / 10;
}

/** km/h → s/km, rounded to the second: 30 km/h → 120. Null for zero, negative or non-numbers. */
export function speedKmhToPace(kmh: number): number | null {
  if (typeof kmh !== 'number' || !Number.isFinite(kmh) || kmh <= 0) return null;
  return Math.round(3600 / kmh);
}

/** "25", "25.5" or "25,5" (km/h) → s/km valid for `sport`; null otherwise. */
export function parseSpeed(sport: SportSlug, value: string): number | null {
  const trimmed = value.trim().replace(',', '.');
  if (!/^\d{1,2}(\.\d)?$/.test(trimmed)) return null;
  const pace = speedKmhToPace(Number(trimmed));
  return pace !== null && isValidPaceFor(sport, pace) ? pace : null;
}
