import type { CursorPage, GroupSummary, PublicMeetupSummary } from '@rutamigo/config';
import { fetchPublic } from './server-api';

/** ISR window of the landing (seconds). Keep in sync with `revalidate` in app/[locale]/page.tsx. */
export const LANDING_REVALIDATE = 300;

/** Cards per live section of the landing. */
export const LANDING_LIST_SIZE = 6;

export interface LandingData {
  /** Next public meetups (soonest first); null when the API failed (section hidden). */
  meetups: PublicMeetupSummary[] | null;
  /** Most popular public groups: `sort=members` (most members first, then name). */
  groups: GroupSummary[] | null;
}

const items = <T>(res: { ok: true; data: CursorPage<T> } | { ok: false }): T[] | null =>
  res.ok && Array.isArray(res.data.items) ? res.data.items : null;

/** Server-only: the landing's live data, both requests in parallel. Never throws. */
export async function getLandingData(): Promise<LandingData> {
  const [meetups, groups] = await Promise.all([
    fetchPublic<CursorPage<PublicMeetupSummary>>(`/api/public/meetups?limit=${LANDING_LIST_SIZE}`, {
      revalidate: LANDING_REVALIDATE,
    }),
    fetchPublic<CursorPage<GroupSummary>>(`/api/public/groups?sort=members&limit=${LANDING_LIST_SIZE}`, {
      revalidate: LANDING_REVALIDATE,
    }),
  ]);
  return { meetups: items(meetups), groups: items(groups) };
}
