/**
 * Multi-sport catalogue. The database tables `sports` and `sport_disciplines` are the source of
 * truth at runtime (seeded by the initial migration with these same slugs); these constants
 * give the apps type safety. A test checks that the migration seeds exactly these slugs.
 */

export const SPORT_SLUGS = ['running', 'trail', 'trekking'] as const;
export type SportSlug = (typeof SPORT_SLUGS)[number];

/** What a sport is usually measured by: pace (min/km) or total duration. */
export const PRIMARY_METRICS = ['pace', 'duration'] as const;
export type PrimaryMetric = (typeof PRIMARY_METRICS)[number];

export const SPORT_DISCIPLINES = {
  running: ['road', 'track', 'cross_country', 'urban'],
  trail: ['short', 'marathon', 'ultra', 'vertical', 'skyrunning'],
  trekking: ['hiking', 'mountain', 'long_distance', 'nordic_walking'],
} as const satisfies Record<SportSlug, readonly string[]>;

export type DisciplineSlug = (typeof SPORT_DISCIPLINES)[SportSlug][number];

export const SPORT_PRIMARY_METRIC: Record<SportSlug, PrimaryMetric> = {
  running: 'pace',
  trail: 'pace',
  trekking: 'duration',
};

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

export function isValidPace(value: unknown): value is number {
  return (
    typeof value === 'number' &&
    Number.isInteger(value) &&
    value >= MIN_PACE_SEC_PER_KM &&
    value <= MAX_PACE_SEC_PER_KM
  );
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
