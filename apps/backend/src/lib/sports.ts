import type { LocalizedText, Sport } from '@rutamigo/config';
import { query } from './db';

interface SportRow {
  slug: Sport['slug'];
  name: LocalizedText;
  color: string;
  icon: string;
  primary_metric: Sport['primaryMetric'];
  display_order: number;
  is_active: boolean;
  disciplines: { slug: string; name: LocalizedText; display_order: number }[] | null;
}

export function toSport(row: SportRow): Sport {
  return {
    slug: row.slug,
    name: row.name,
    color: row.color,
    icon: row.icon,
    primaryMetric: row.primary_metric,
    displayOrder: row.display_order,
    isActive: row.is_active,
    disciplines: (row.disciplines ?? []).map((d) => ({
      slug: d.slug as Sport['disciplines'][number]['slug'],
      name: d.name,
      displayOrder: d.display_order,
    })),
  };
}

/** The slugs among `slugs` that are active sports (inactive ones cannot be chosen anymore). */
export async function activeSportSlugs(slugs: string[]): Promise<Set<string>> {
  if (slugs.length === 0) return new Set();
  const result = await query<{ slug: string }>(
    'SELECT slug FROM sports WHERE is_active AND slug = ANY($1::varchar[])',
    [slugs]
  );
  return new Set(result.rows.map((r) => r.slug));
}

/**
 * The sports catalogue with its disciplines, in display order. The public API only shows
 * active ones; the admin panel sees everything.
 */
export async function listSports({ includeInactive = false } = {}): Promise<Sport[]> {
  const result = await query<SportRow>(
    `SELECT s.slug, s.name, s.color, s.icon, s.primary_metric, s.display_order, s.is_active,
            COALESCE(
              json_agg(
                json_build_object('slug', d.slug, 'name', d.name, 'display_order', d.display_order)
                ORDER BY d.display_order
              ) FILTER (WHERE d.slug IS NOT NULL),
              '[]'
            ) AS disciplines
     FROM sports s
     LEFT JOIN sport_disciplines d ON d.sport = s.slug AND ($1 OR d.is_active)
     WHERE $1 OR s.is_active
     GROUP BY s.slug
     ORDER BY s.display_order, s.slug`,
    [includeInactive]
  );
  return result.rows.map(toSport);
}
