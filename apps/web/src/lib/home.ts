import { GROUP_NEAR_DEFAULT_RADIUS_KM, publicPath, type MeetupCounts, type Profile, type SportSlug } from '@rutamigo/config';
import { MY_GROUPS_PARAM, MY_GROUPS_VALUE } from './meetups';

/**
 * The two home pages (docs/features/FEATURE_HOME.md): per-sport links of the landing, the seats
 * line of its meetup cards, and what the private Explore sections ask for.
 */

// ── Landing ────────────────────────────────────────────────────────────────────

/** Public list filtered by one sport: `/es/citas?sport=trail`. */
export const sportListPath = (locale: string, list: 'meetups' | 'groups', sport: SportSlug) =>
  `${publicPath(locale, list)}?sport=${encodeURIComponent(sport)}`;

/** Which seats line a card shows: free seats, full (waitlist) or no cap. */
export function seatsState(counts: Pick<MeetupCounts, 'seatsLeft'>): { key: 'seatsLeft' | 'full' | 'noLimit'; count: number } {
  if (counts.seatsLeft === null) return { key: 'noLimit', count: 0 };
  if (counts.seatsLeft <= 0) return { key: 'full', count: 0 };
  return { key: 'seatsLeft', count: counts.seatsLeft };
}

// ── Private Explore ────────────────────────────────────────────────────────────

/** "Near me" for Explore: the API default radius (25 km), also one of the filter options. */
export const EXPLORE_RADIUS_KM = GROUP_NEAR_DEFAULT_RADIUS_KM;

/** Rows fetched per Explore section (then filtered on the client) and rows shown. */
export const EXPLORE_FETCH_SIZE = 12;
export const EXPLORE_SHOW = 3;

type ExploreProfile = Pick<Profile, 'municipality' | 'sports'>;

export const profileSports = (profile: ExploreProfile): SportSlug[] => profile.sports.map((s) => s.sport);

/**
 * Query of the "near me" sections (meetups and groups): my town + radius, and `sport` when I
 * practise exactly one (the API takes a single sport; with several the client filters). For
 * meetups also `excludeGoing=true` (the ones I joined or wait for are in "My next meetups").
 * `null` without a town: the section asks to complete the profile instead.
 */
export function exploreNearParams(
  profile: ExploreProfile,
  list: 'meetups' | 'groups' = 'groups'
): Record<string, string> | null {
  const town = profile.municipality?.id;
  if (!town) return null;
  const sports = profileSports(profile);
  return {
    near: town,
    radiusKm: String(EXPLORE_RADIUS_KM),
    ...(sports.length === 1 ? { sport: sports[0] as SportSlug } : {}),
    ...(list === 'meetups' ? { excludeGoing: 'true' } : {}),
  };
}

/**
 * First source of Explore's "Meetups for you": upcoming meetups of my groups that I have not
 * joined yet (any sport: they are my groups). When it brings nothing (no groups, nothing planned
 * or an older API that refuses the params) the section falls back to the near-me query.
 */
export const EXPLORE_GROUP_MEETUPS_PARAMS: Readonly<Record<string, string>> = Object.freeze({
  myGroups: 'true',
  excludeGoing: 'true',
});

/** Where "Meetups for you" comes from once resolved. */
export type ExploreMeetupsSource = 'groups' | 'near';

/** "See all" of the group-meetups source: the Upcoming tab with the "My groups" chip on. */
export const exploreGroupMeetupsHref = (locale: string) => `/${locale}/private/meetups?${MY_GROUPS_PARAM}=${MY_GROUPS_VALUE}`;

/** Whether something with `sports` suits me (no sports of mine, or nothing listed = yes). */
export function sharesSport(sports: readonly SportSlug[], mine: readonly SportSlug[]): boolean {
  if (mine.length === 0 || sports.length === 0) return true;
  return sports.some((s) => mine.includes(s));
}

/** "See all" of a near-me section: the private list with the same filters in the URL. */
export function exploreSeeAllHref(locale: string, list: 'meetups' | 'groups', profile: ExploreProfile): string {
  const params = new URLSearchParams();
  if (list === 'groups') params.set('tab', 'discover');
  const town = profile.municipality?.id;
  if (town) {
    params.set('municipality', town);
    params.set('area', 'near');
    params.set('radius', String(EXPLORE_RADIUS_KM));
  }
  const sports = profileSports(profile);
  if (sports.length === 1) params.set('sport', sports[0] as SportSlug);
  const query = params.toString();
  return `/${locale}/private/${list}${query ? `?${query}` : ''}`;
}
