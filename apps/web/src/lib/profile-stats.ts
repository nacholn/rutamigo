import type { UserStatsTotals, UserStatsWeek } from '@rutamigo/config';

/**
 * Helpers of the profile's "Progress" card (docs/features/FEATURE_PROFILE.md, "Web"): chart
 * scale, month labels and how distance, time and elevation read.
 */

/** Profile tabs (`?tab=`, default summary). Groups and routes only exist for your own profile. */
export const PROFILE_TABS = ['summary', 'activity', 'groups', 'routes'] as const;
export type ProfileTab = (typeof PROFILE_TABS)[number];
export const OTHER_PROFILE_TABS = ['summary', 'activity'] as const satisfies readonly ProfileTab[];

export function readProfileTab(value: string | null | undefined, self: boolean): ProfileTab {
  const allowed: readonly ProfileTab[] = self ? PROFILE_TABS : OTHER_PROFILE_TABS;
  return allowed.includes(value as ProfileTab) ? (value as ProfileTab) : 'summary';
}

/** `pathname?tab=x`, the default tab without the param. */
export const profileTabHref = (pathname: string, tab: ProfileTab) => (tab === 'summary' ? pathname : `${pathname}?tab=${tab}`);

/**
 * The top of the chart's scale: the smallest "nice" number (1, 2, 2.5, 5 × 10ⁿ) ≥ `max`, so
 * the three gridlines (0, half, top) read as round values. 10 km when everything is zero.
 */
export function niceMax(max: number): number {
  if (!Number.isFinite(max) || max <= 0) return 10;
  const power = 10 ** Math.floor(Math.log10(max));
  const step = [1, 2, 2.5, 5, 10].find((s) => s * power >= max - 1e-9) ?? 10;
  return step * power;
}

/** True when the weeks have no distance at all (flat line + empty hint). */
export const isEmptyWeeks = (weeks: readonly UserStatsWeek[]): boolean => weeks.every((w) => w.distanceKm <= 0);

/** Date of a `YYYY-MM-DD` key at noon UTC (format it with `timeZone: 'UTC'`). */
export function weekDate(weekStart: string, plusDays = 0): Date {
  const [y, m, d] = weekStart.split('-').map(Number);
  return new Date(Date.UTC(y!, (m ?? 1) - 1, (d ?? 1) + plusDays, 12));
}

/** Indexes of the weeks that start a new month (the first week always does), with the label. */
export function monthTicks(weeks: readonly Pick<UserStatsWeek, 'weekStart'>[], locale: string): { index: number; label: string }[] {
  const format = new Intl.DateTimeFormat(locale, { month: 'short', timeZone: 'UTC' });
  const ticks: { index: number; label: string }[] = [];
  let previous = '';
  weeks.forEach((week, index) => {
    const month = week.weekStart.slice(0, 7);
    if (month !== previous) ticks.push({ index, label: format.format(weekDate(week.weekStart)).replace('.', '') });
    previous = month;
  });
  return ticks;
}

/** "30 nov – 6 dic": Monday to Sunday of a week. */
export function weekRangeLabel(weekStart: string, locale: string): string {
  const format = new Intl.DateTimeFormat(locale, { day: 'numeric', month: 'short', timeZone: 'UTC' });
  return `${format.format(weekDate(weekStart))} – ${format.format(weekDate(weekStart, 6))}`;
}

/** "25,5" (always one decimal). */
export const formatKm = (km: number, locale: string) =>
  new Intl.NumberFormat(locale, { minimumFractionDigits: 1, maximumFractionDigits: 1 }).format(km);

/** "1.400" (whole metres). */
export const formatMetres = (m: number, locale: string) => new Intl.NumberFormat(locale, { maximumFractionDigits: 0 }).format(m);

/** Short number for the chart's axis: "12,5", "20". */
export const formatAxis = (value: number, locale: string) => new Intl.NumberFormat(locale, { maximumFractionDigits: 1 }).format(value);

/** Minutes as hours and minutes: { h: 4, m: 30 }. */
export function splitMinutes(minutes: number): { h: number; m: number } {
  const total = Math.max(0, Math.round(minutes));
  return { h: Math.floor(total / 60), m: total % 60 };
}

export const ZERO_TOTALS: UserStatsTotals = { meetups: 0, distanceKm: 0, elevationM: 0, durationMin: 0 };
