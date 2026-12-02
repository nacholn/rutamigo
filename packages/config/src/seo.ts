/**
 * SEO of the public detail pages (meetups, groups, routes): what the sitemap lists.
 * GET /api/public/sitemap → PublicSitemap.
 */

/** Most URLs of one kind in the sitemap (×2 locales stays well under the 50,000 limit). */
export const SITEMAP_LIMIT_PER_TYPE = 10_000;

export interface SitemapSlug {
  slug: string;
  /** ISO instant of the last change. */
  updatedAt: string;
}

/**
 * Indexable public pages: upcoming public meetups (never cancelled), public active groups and
 * published live routes.
 */
export interface PublicSitemap {
  meetups: SitemapSlug[];
  groups: SitemapSlug[];
  routes: SitemapSlug[];
}
