import { municipalityRow, summaryRow, type FakeResult } from './helpers';

/**
 * An in-memory set of routes (with sports, photos, groups and references) that the fake `query`
 * reads and mutates. Route statements are recognised by their `/* route:<name> *\/` or
 * `/* admin-route:<name> *\/` tag; shared helpers (profiles, sports, municipalities, groups) by
 * fragments. Every tag is pushed to `events` (and `failOn` makes that statement throw).
 */

export const ROUTE_A = 'a0000000-0000-4000-8000-00000000000a';
export const ROUTE_B = 'b0000000-0000-4000-8000-00000000000b';
export const R_GROUP = 'c0000000-0000-4000-8000-00000000000c';
export const IMG_1 = 'd0000000-0000-4000-8000-00000000000d';

export type Row = Record<string, unknown>;

export interface RWorld {
  routes: Record<string, Row>;
  sports: Record<string, { sport: string; estimated_minutes: number | null; estimate_is_manual: boolean }[]>;
  images: { id: string; route_id: string; image_path_base: string; uploaded_by: string | null; created_at: Date }[];
  groupRoutes: { group_id: string; route_id: string; created_at: Date }[];
  groups: Record<string, { id: string; slug: string; name: string; visibility: string; join_policy: string; is_active: boolean }>;
  members: Record<string, Record<string, { role: string; status: string }>>;
  profiles: Record<string, { is_active: boolean; is_admin?: boolean }>;
  municipalities: Set<string>;
  inactiveSports: Set<string>;
  refs: Record<string, { meetups: number; series: number }>;
  searchRows: Row[];
  events: string[];
  failOn: string | null;
}

export const pathOf = (route: string, n: string) => `routes/${route}/${n}-0123456789abcdef`;

export function routeRow(overrides: Row = {}): Row {
  return {
    id: ROUTE_A,
    slug: 'ruta-del-faro-a0000000',
    title: 'Ruta del faro',
    description: null,
    municipality_id: '36057',
    start_latitude: null,
    start_longitude: null,
    end_latitude: null,
    end_longitude: null,
    distance_km: '12.50',
    elevation_gain_m: 300,
    elevation_loss_m: null,
    max_altitude_m: null,
    min_altitude_m: null,
    route_type: null,
    terrain: [],
    difficulty: null,
    gpx_file_path: null,
    gpx_original_name: null,
    url: null,
    bbox: null,
    polyline: null,
    points_count: null,
    map_image_path_base: null,
    main_image_path_base: null,
    is_published: true,
    created_by: null,
    created_at: new Date('2026-11-20T10:00:00Z'),
    updated_at: new Date('2026-11-20T10:00:00Z'),
    deleted_at: null,
    ...overrides,
  };
}

export function newRouteWorld(owner: string): RWorld {
  return {
    routes: { [ROUTE_A]: routeRow({ created_by: owner }) },
    sports: { [ROUTE_A]: [{ sport: 'trail', estimated_minutes: 120, estimate_is_manual: false }] },
    images: [],
    groupRoutes: [],
    groups: {
      [R_GROUP]: { id: R_GROUP, slug: 'trail-vigo', name: 'Trail Vigo', visibility: 'public', join_policy: 'open', is_active: true },
    },
    members: { [R_GROUP]: {} },
    profiles: {},
    municipalities: new Set(['36057', '36038']),
    inactiveSports: new Set(),
    refs: {},
    searchRows: [],
    events: [],
    failOn: null,
  };
}

const TAG_RE = /^\s*\/\* ((?:admin-)?route):([a-z-]+) \*\//;

/** Splits "a, b, c" at top-level commas (no parentheses inside our VALUES lists matter). */
const splitList = (text: string) => text.split(',').map((s) => s.trim());

function valueOf(token: string, params: unknown[]): unknown {
  const m = /^\$(\d+)/.exec(token);
  if (m) return params[Number(m[1]) - 1];
  if (token === 'true') return true;
  if (token === 'false') return false;
  return null;
}

function manages(w: RWorld, routeId: string, viewer: string): boolean {
  return w.groupRoutes.some((gr) => {
    const g = w.groups[gr.group_id];
    const m = w.members[gr.group_id]?.[viewer];
    return gr.route_id === routeId && g?.is_active && m?.status === 'active' && (m.role === 'owner' || m.role === 'admin');
  });
}

function detailOf(w: RWorld, r: Row): Row {
  const polyline = typeof r.polyline === 'string' ? JSON.parse(r.polyline) : r.polyline;
  return {
    ...r,
    polyline,
    municipality_name: 'Vigo',
    province_name: 'Pontevedra',
    has_gpx: r.gpx_file_path !== null,
    sports: w.sports[r.id as string] ?? [],
    meetups_count: String(w.refs[r.id as string]?.meetups ?? 0),
    groups_count: String(w.groupRoutes.filter((g) => g.route_id === r.id).length),
    creator_name: r.created_by && w.profiles[r.created_by as string]?.is_active ? 'Owner' : null,
  };
}

export function routeHandler(w: RWorld) {
  return (sql: string, params: unknown[]): FakeResult | undefined => {
    const p = params as string[];
    const t = TAG_RE.exec(sql);
    if (t) {
      const name = `${t[1]}:${t[2]}`;
      w.events.push(name);
      if (w.failOn === name) throw new Error('db down');
      const byKey = (key: string) =>
        Object.values(w.routes).find((r) => (sql.includes('r.id = $1') ? r.id === key : r.slug === key));
      switch (name) {
        case 'route:access': {
          const r = byKey(p[0]);
          if (!r) return { rows: [] };
          return {
            rows: [
              {
                id: r.id,
                slug: r.slug,
                created_by: r.created_by,
                is_published: r.is_published,
                deleted: r.deleted_at !== null,
                manages: manages(w, r.id as string, p[1]),
              },
            ],
          };
        }
        case 'route:detail':
        case 'admin-route:detail': {
          const r = w.routes[p[0]];
          return { rows: r ? [detailOf(w, r)] : [] };
        }
        case 'route:public-detail': {
          const r = Object.values(w.routes).find((x) => x.slug === p[0] && x.is_published && x.deleted_at === null);
          return { rows: r ? [detailOf(w, r)] : [] };
        }
        case 'route:images':
          return { rows: w.images.filter((i) => i.route_id === p[0]) };
        case 'route:groups':
          return {
            rows: w.groupRoutes
              .filter((gr) => gr.route_id === p[0] && w.groups[gr.group_id]?.is_active)
              .map((gr) => w.groups[gr.group_id]),
          };
        case 'route:creator':
          return { rows: w.profiles[p[0]]?.is_active ? [summaryRow(p[0], 'Owner')] : [] };
        case 'route:search':
          return { rows: w.searchRows };
        case 'admin-route:list': {
          const rows = Object.values(w.routes).map((r) => ({ ...detailOf(w, r), total: String(Object.keys(w.routes).length) }));
          return { rows };
        }
        case 'route:group-list':
          return {
            rows: w.groupRoutes
              .filter((gr) => gr.group_id === p[0] && w.routes[gr.route_id])
              .map((gr) => ({ ...detailOf(w, w.routes[gr.route_id]), added_at: gr.created_at })),
          };
        case 'route:group-lock':
          return { rows: [{ id: p[0] }] };
        case 'route:group-has':
          return { rows: w.groupRoutes.filter((g) => g.group_id === p[0] && g.route_id === p[1]).map(() => ({})) };
        case 'route:group-count':
          return { rows: [{ count: String(w.groupRoutes.filter((g) => g.group_id === p[0]).length) }] };
        case 'route:group-attach':
          w.groupRoutes.push({ group_id: p[0], route_id: p[1], created_at: new Date() });
          return { rowCount: 1 };
        case 'route:group-detach': {
          const before = w.groupRoutes.length;
          w.groupRoutes = w.groupRoutes.filter((g) => !(g.group_id === p[0] && g.route_id === p[1]));
          return { rowCount: before - w.groupRoutes.length };
        }
        case 'route:insert': {
          const cols = splitList(/INSERT INTO routes \(([\s\S]*?)\)\s*VALUES/.exec(sql)![1]);
          const vals = splitList(/VALUES \(([\s\S]*?)\)\s*$/.exec(sql.trim())![1]);
          const row: Row = {};
          cols.forEach((c, i) => (row[c] = valueOf(vals[i], params)));
          w.routes[row.id as string] = routeRow({ ...row, created_at: new Date(), updated_at: new Date() });
          return { rowCount: 1 };
        }
        case 'route:sports-clear':
          w.sports[p[0]] = [];
          return { rowCount: 1 };
        case 'route:sports-insert': {
          const [, sports, minutes, manual] = params as [string, string[], (number | null)[], boolean[]];
          w.sports[p[0]] = sports.map((s, i) => ({ sport: s, estimated_minutes: minutes[i], estimate_is_manual: manual[i] }));
          return { rowCount: sports.length };
        }
        case 'route:has-gpx':
          return { rows: w.routes[p[0]] ? [{ has: w.routes[p[0]].gpx_file_path !== null }] : [] };
        case 'route:current': {
          const r = w.routes[p[0]];
          return { rows: r ? [{ ...r, sports: w.sports[p[0]] ?? [] }] : [] };
        }
        case 'route:update': {
          const r = w.routes[p[0]];
          const old = { ...r };
          const setPart = sql.slice(sql.indexOf(' SET ') + 5, sql.lastIndexOf('WHERE id = $1'));
          for (const m of setPart.matchAll(/(\w+) = \$(\d+)/g)) r[m[1]] = params[Number(m[2]) - 1];
          if (setPart.includes('main_image_path_base = CASE')) {
            const n = Number(/THEN \$(\d+)/.exec(setPart)![1]);
            r.main_image_path_base =
              old.main_image_path_base === null || old.main_image_path_base === old.map_image_path_base
                ? params[n - 1]
                : old.main_image_path_base;
          }
          return { rowCount: 1 };
        }
        case 'route:references':
          return { rows: [{ meetups: String(w.refs[p[0]]?.meetups ?? 0), series: String(w.refs[p[0]]?.series ?? 0) }] };
        case 'route:files': {
          const r = w.routes[p[0]];
          return {
            rows: r
              ? [{ ...r, images: w.images.filter((i) => i.route_id === p[0]).map((i) => i.image_path_base) }]
              : [],
          };
        }
        case 'route:delete':
          delete w.routes[p[0]];
          w.images = w.images.filter((i) => i.route_id !== p[0]);
          w.groupRoutes = w.groupRoutes.filter((g) => g.route_id !== p[0]);
          return { rowCount: 1 };
        case 'route:soft-delete':
          w.routes[p[0]].deleted_at = new Date();
          return { rowCount: 1 };
        case 'route:detach-all':
          w.groupRoutes = w.groupRoutes.filter((g) => g.route_id !== p[0]);
          return { rowCount: 1 };
        case 'admin-route:lock':
          return { rows: w.routes[p[0]] ? [{ id: p[0] }] : [] };
        case 'route:image-count':
          return { rows: [{ count: String(w.images.filter((i) => i.route_id === p[0]).length) }] };
        case 'route:image-insert': {
          const paths = params[1] as string[];
          const rows = paths.map((path, i) => {
            const img = {
              id: `e000000${i}-0000-4000-8000-00000000000e`,
              route_id: p[0],
              image_path_base: path,
              uploaded_by: p[2],
              created_at: new Date(Date.now() + i),
            };
            w.images.push(img);
            return img;
          });
          return { rows };
        }
        case 'route:image-cover': {
          const r = w.routes[p[0]];
          if (r.main_image_path_base === null || r.main_image_path_base === r.map_image_path_base) r.main_image_path_base = p[1];
          return { rows: [{ main_image_path_base: r.main_image_path_base }] };
        }
        case 'route:image-target':
          return { rows: w.images.filter((i) => i.id === p[0] && i.route_id === p[1]) };
        case 'route:image-delete':
          w.images = w.images.filter((i) => i.id !== p[0]);
          return { rowCount: 1 };
        case 'route:image-move-cover': {
          const r = w.routes[p[0]];
          if (r.main_image_path_base === p[1]) {
            r.main_image_path_base = w.images.find((i) => i.route_id === p[0])?.image_path_base ?? r.map_image_path_base;
          }
          return { rows: [{ main_image_path_base: r.main_image_path_base }] };
        }
        default:
          throw new Error(`unhandled ${name}`);
      }
    }

    // Shared helpers
    if (sql.startsWith('SELECT is_active FROM profiles')) {
      return { rows: w.profiles[p[0]] ? [{ is_active: w.profiles[p[0]].is_active }] : [] };
    }
    if (sql.startsWith('SELECT is_admin, is_active FROM profiles')) {
      const pr = w.profiles[p[0]];
      return { rows: pr ? [{ is_admin: Boolean(pr.is_admin), is_active: pr.is_active }] : [] };
    }
    if (sql.includes('FROM profiles WHERE user_id = ANY')) {
      const ids = params[0] as string[];
      return { rows: ids.filter((id) => id in w.profiles).map((id) => ({ user_id: id, is_active: w.profiles[id].is_active })) };
    }
    if (sql.startsWith('SELECT slug FROM sports WHERE is_active')) {
      return { rows: (params[0] as string[]).filter((s) => !w.inactiveSports.has(s)).map((slug) => ({ slug })) };
    }
    if (sql.includes('FROM municipalities WHERE id = $1')) {
      return { rows: w.municipalities.has(p[0]) ? [municipalityRow({ id: p[0] })] : [] };
    }
    if (sql.includes('FROM municipalities') && sql.includes('latitude BETWEEN')) {
      // Vigo's centre (42.23, -8.71) for anything near the fixture start (42.0, -8.7).
      const lat = Number(params[0]);
      return { rows: lat < 42.3 && lat > 41.5 ? [municipalityRow()] : [] };
    }
    if (sql.startsWith('SELECT id, slug, name, visibility, join_policy FROM groups')) {
      const g = w.groups[p[0]];
      return { rows: g && g.is_active ? [g] : [] };
    }
    if (sql.includes('FROM (SELECT 1) one')) {
      const m = w.members[p[0]]?.[p[1]];
      return { rows: [{ role: m?.role ?? null, status: m?.status ?? null, invitation_id: null }] };
    }
    return undefined;
  };
}
