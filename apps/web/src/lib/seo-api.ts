import type {
  CityGroupCount,
  CursorPage,
  GroupSummary,
  MunicipalityBySlug,
  PublicGroupDetail,
  PublicMeetupDetail,
  PublicMeetupSummary,
  PublicRouteDetail,
  PublicSitemap,
} from '@rutamigo/config';
import { fetchPublic } from './server-api';

/**
 * Server-only reads for the SEO of the public detail pages and the sitemap. The detail fetch is
 * shared by generateMetadata and the page (same URL and revalidate → one request per render).
 */
const DETAIL_REVALIDATE = 300;
const SITEMAP_REVALIDATE = 3600;

/** `missing` = the backend says it does not exist (404/400); `unavailable` = we could not ask. */
export type DetailFetch<T> = { kind: 'found'; data: T } | { kind: 'missing' } | { kind: 'unavailable' };

async function detail<T>(path: `/api/public/${string}`): Promise<DetailFetch<T>> {
  const result = await fetchPublic<T>(path, { revalidate: DETAIL_REVALIDATE });
  if (result.ok) return { kind: 'found', data: result.data };
  return result.status === 404 || result.status === 400 ? { kind: 'missing' } : { kind: 'unavailable' };
}

export const getPublicMeetupForSeo = (idOrSlug: string) =>
  detail<PublicMeetupDetail>(`/api/public/meetups/${encodeURIComponent(idOrSlug)}`);
export const getPublicGroupForSeo = (slug: string) =>
  detail<PublicGroupDetail>(`/api/public/groups/${encodeURIComponent(slug)}`);
export const getPublicRouteForSeo = (slug: string) =>
  detail<PublicRouteDetail>(`/api/public/routes/${encodeURIComponent(slug)}`);

const EMPTY_SITEMAP: PublicSitemap = { meetups: [], groups: [], routes: [] };

/** Indexable meetups, groups and routes; empty lists when the backend is down. */
export async function getPublicSitemap(): Promise<PublicSitemap> {
  const result = await fetchPublic<PublicSitemap>('/api/public/sitemap', { revalidate: SITEMAP_REVALIDATE });
  return result.ok ? result.data : EMPTY_SITEMAP;
}

const CITIES_REVALIDATE = 900;

/** Towns with public groups (the city directory); `null` when the backend could not be asked. */
export async function getCitiesWithGroups(): Promise<CityGroupCount[] | null> {
  const result = await fetchPublic<CityGroupCount[]>('/api/public/groups/cities', { revalidate: CITIES_REVALIDATE });
  return result.ok ? result.data : null;
}

/** A town by its slug (the city page). */
export async function getCityBySlug(slug: string): Promise<DetailFetch<MunicipalityBySlug>> {
  const result = await fetchPublic<MunicipalityBySlug[]>(
    `/api/public/municipalities?slug=${encodeURIComponent(slug)}`,
    { revalidate: CITIES_REVALIDATE }
  );
  if (!result.ok) return result.status === 400 ? { kind: 'missing' } : { kind: 'unavailable' };
  return result.data[0] ? { kind: 'found', data: result.data[0] } : { kind: 'missing' };
}

/** Public groups (most members first) and upcoming public meetups of one town; `null` = API down. */
export async function getCityListings(
  municipalityId: string
): Promise<{ groups: GroupSummary[] | null; meetups: PublicMeetupSummary[] | null }> {
  const id = encodeURIComponent(municipalityId);
  const [groups, meetups] = await Promise.all([
    fetchPublic<CursorPage<GroupSummary>>(`/api/public/groups?municipalityId=${id}&sort=members&limit=50`, {
      revalidate: CITIES_REVALIDATE,
    }),
    fetchPublic<CursorPage<PublicMeetupSummary>>(`/api/public/meetups?municipalityId=${id}&limit=6`, {
      revalidate: CITIES_REVALIDATE,
    }),
  ]);
  return {
    groups: groups.ok ? groups.data.items : null,
    meetups: meetups.ok ? meetups.data.items : null,
  };
}
