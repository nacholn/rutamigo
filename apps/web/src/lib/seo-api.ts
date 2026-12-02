import type { PublicGroupDetail, PublicMeetupDetail, PublicRouteDetail, PublicSitemap } from '@rutamigo/config';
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
