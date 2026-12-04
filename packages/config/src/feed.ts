import type { MeetupSummary } from './meetups';
import type { Visibility } from './constants';

/**
 * Social feed (GET /api/private/feed). See docs/features/FEATURE_FEED.md.
 *
 * Items are a discriminated union on `type`, sorted by `ts` (newest first). Every item carries a
 * stable `id` (unique within the feed) that the web can use as React key.
 */

export const FEED_TABS = ['following', 'nearby', 'mine'] as const;
export type FeedTab = (typeof FEED_TABS)[number];

export function isFeedTab(value: unknown): value is FeedTab {
  return typeof value === 'string' && (FEED_TABS as readonly string[]).includes(value);
}

export const FEED_ITEM_TYPES = ['meetup', 'photos', 'group_join', 'attended'] as const;
export type FeedItemType = (typeof FEED_ITEM_TYPES)[number];

export const FEED_DEFAULT_LIMIT = 20;
export const FEED_MAX_LIMIT = 50;
/** Friends shown on a meetup card (`friendsGoing`); `friendsGoingCount` has the total. */
export const FEED_FRIENDS_GOING_MAX = 3;
/** Photos shown on a photos card; `photoCount` has the total. */
export const FEED_PHOTOS_MAX = 4;
/** How far back past events (photos, group joins, attendance) reach in following / nearby. */
export const FEED_LOOKBACK_DAYS = 60;
/** nearby: towns within this radius of the viewer's town, plus the whole province. */
export const FEED_NEARBY_RADIUS_KM = 30;

/** A person on a feed card (public data only). */
export interface FeedPerson {
  userId: string;
  name: string;
  avatarPathBase: string | null;
}

/** The meetup's route, when it has one (and it is not deleted). */
export interface FeedRouteSummary {
  id: string;
  slug: string;
  title: string;
  distanceKm: number | null;
  elevationGainM: number | null;
  /** External link of the route (Wikiloc, Strava…). */
  url: string | null;
}

export type FeedViewerStatus = 'going' | 'waitlist' | 'none';

/** A meetup on a feed card: the usual MeetupSummary plus the social bits. */
export interface FeedMeetup extends MeetupSummary {
  route: FeedRouteSummary | null;
  stravaUrl: string | null;
  /** Seats taken: signed-up people (organiser included) + guests. */
  goingCount: number;
  /** Seat cap; null = no cap (same as counts.capacity). */
  capacity: number | null;
  /** going = has a seat, waitlist = in the queue, none = not signed up. */
  viewerStatus: FeedViewerStatus;
  /** Up to FEED_FRIENDS_GOING_MAX friends with a seat whose activity the viewer may see, latest first. */
  friendsGoing: FeedPerson[];
  friendsGoingCount: number;
}

export interface FeedPhoto {
  id: string;
  /** Build the URL with imageUrl(pathBase, size). */
  pathBase: string;
  /** null when the uploader's account is gone. */
  authorId: string | null;
  authorName: string | null;
}

export interface FeedGroupRef {
  id: string;
  slug: string;
  name: string;
  visibility: Visibility;
  mainImagePathBase: string | null;
  memberCount: number;
}

interface FeedItemBase {
  /** Unique within the feed, e.g. `meetup:<id>`, `attended:<meetupId>:<userId>`. */
  id: string;
  /** ISO instant the item is sorted by (newest first). */
  ts: string;
}

/** An upcoming meetup (or, in `mine`, a past one) relevant to the viewer. */
export interface FeedMeetupItem extends FeedItemBase {
  type: 'meetup';
  meetup: FeedMeetup;
}

/** Recent photos of a meetup, grouped per meetup (latest first). */
export interface FeedPhotosItem extends FeedItemBase {
  type: 'photos';
  meetup: FeedMeetup;
  photos: FeedPhoto[];
  photoCount: number;
}

/** A friend joined a group. */
export interface FeedGroupJoinItem extends FeedItemBase {
  type: 'group_join';
  friend: FeedPerson;
  group: FeedGroupRef;
}

/** A friend attended a finished meetup. */
export interface FeedAttendedItem extends FeedItemBase {
  type: 'attended';
  friend: FeedPerson;
  meetup: FeedMeetup;
}

export type FeedItem = FeedMeetupItem | FeedPhotosItem | FeedGroupJoinItem | FeedAttendedItem;

/** GET /api/private/feed response (same shape as CursorPage<FeedItem>). */
export interface FeedPage {
  items: FeedItem[];
  nextCursor: string | null;
}
