import { SITEMAP_LIMIT_PER_TYPE, type PublicSitemap, type SitemapSlug } from '@rutamigo/config';
import { query } from '@/lib/db';
import { PUBLIC_MEETUP_SQL } from '@/lib/meetups';

type SlugRow = { slug: string; updated_at: Date | string };

const toEntry = (row: SlugRow): SitemapSlug => ({
  slug: row.slug,
  updatedAt: (row.updated_at instanceof Date ? row.updated_at : new Date(row.updated_at)).toISOString(),
});

/**
 * Upcoming public meetups (same visibility as GET /api/public/meetups/:idOrSlug, only
 * `scheduled` and still to start). Past or cancelled meetups stay reachable but are not listed.
 */
const MEETUPS_SQL = `SELECT m.slug, m.updated_at
     FROM meetups m
     LEFT JOIN groups g ON g.id = m.group_id
     WHERE ${PUBLIC_MEETUP_SQL}
       AND m.status = 'scheduled' AND m.starts_at > now()
     ORDER BY m.starts_at, m.id
     LIMIT $1`;

/** Same rule as getPublicGroup. */
const GROUPS_SQL = `SELECT g.slug, g.updated_at
     FROM groups g
     WHERE g.is_active AND g.visibility = 'public'
     ORDER BY g.member_count DESC, g.id
     LIMIT $1`;

/** Same rule as getPublicRoute. */
const ROUTES_SQL = `SELECT r.slug, r.updated_at
     FROM routes r
     WHERE r.is_published AND r.deleted_at IS NULL
     ORDER BY r.created_at DESC, r.id
     LIMIT $1`;

/** Every indexable public meetup, group and route (slug + last change), capped per type. */
export async function listPublicSitemap(limit = SITEMAP_LIMIT_PER_TYPE): Promise<PublicSitemap> {
  const [meetups, groups, routes] = await Promise.all(
    [MEETUPS_SQL, GROUPS_SQL, ROUTES_SQL].map((sql) => query<SlugRow>(sql, [limit]))
  );
  return {
    meetups: meetups.rows.map(toEntry),
    groups: groups.rows.map(toEntry),
    routes: routes.rows.map(toEntry),
  };
}
