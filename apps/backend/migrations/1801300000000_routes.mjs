/* eslint-disable camelcase */

/**
 * Block 12 — routes: what the GPX pipeline stores, soft delete, photos and group routes.
 *
 * routes:
 * - end_latitude / end_longitude, min_altitude_m, bbox (numeric[4]: minLat, minLng, maxLat,
 *   maxLng), polyline (jsonb array of [lat, lng], ≤ 300 points), points_count: computed from
 *   the GPX (NULL for manual routes);
 * - gpx_original_name: sanitised file name shown with the download;
 * - map_image_path_base: generated preview (main_image_path_base falls back to it);
 * - deleted_at: soft delete by the owner while meetups still reference the route.
 * route_sports.estimate_is_manual: the owner typed the time (a new GPX keeps it).
 * route_images: unique path, keyset index, uploader index.
 * group_routes.added_by.
 */

export const shorthands = undefined;

export const up = async (pgm) => {
  pgm.addColumns('routes', {
    end_latitude: { type: 'numeric(9,6)' },
    end_longitude: { type: 'numeric(9,6)' },
    min_altitude_m: { type: 'integer' },
    bbox: { type: 'numeric(9,6)[]', comment: '[minLat, minLng, maxLat, maxLng]' },
    polyline: { type: 'jsonb', comment: 'Simplified track: [[lat, lng], ...]' },
    points_count: { type: 'integer' },
    gpx_original_name: { type: 'varchar(120)' },
    map_image_path_base: { type: 'text' },
    deleted_at: { type: 'timestamptz' },
  });
  pgm.addConstraint('routes', 'routes_end_both_or_none', {
    check: '(end_latitude IS NULL) = (end_longitude IS NULL)',
  });
  pgm.addConstraint('routes', 'routes_bbox_shape', {
    check: 'bbox IS NULL OR cardinality(bbox) = 4',
  });
  pgm.addConstraint('routes', 'routes_polyline_array', {
    check: "polyline IS NULL OR jsonb_typeof(polyline) = 'array'",
  });
  pgm.addConstraint('routes', 'routes_points_count_positive', {
    check: 'points_count IS NULL OR points_count >= 2',
  });
  pgm.addConstraint('routes', 'routes_altitudes_ordered', {
    check: 'min_altitude_m IS NULL OR max_altitude_m IS NULL OR min_altitude_m <= max_altitude_m',
  });
  // Lists: newest first, keyset (created_at, id), only live routes.
  pgm.createIndex('routes', [{ name: 'created_at', sort: 'DESC' }, { name: 'id', sort: 'DESC' }], {
    name: 'routes_live_created_idx',
    where: 'deleted_at IS NULL',
  });
  pgm.createIndex('routes', ['municipality_id', 'created_at'], {
    name: 'routes_live_municipality_idx',
    where: 'deleted_at IS NULL',
  });

  pgm.addColumns('route_sports', {
    estimate_is_manual: { type: 'boolean', notNull: true, default: false },
  });

  pgm.addConstraint('route_images', 'route_images_path_unique', { unique: ['image_path_base'] });
  pgm.createIndex('route_images', ['route_id', 'created_at', 'id'], { name: 'route_images_keyset_idx' });
  pgm.createIndex('route_images', 'uploaded_by', { name: 'route_images_uploaded_by_idx' });

  pgm.addColumns('group_routes', {
    added_by: { type: 'uuid', references: 'profiles(user_id)', onDelete: 'SET NULL' },
  });
  pgm.createIndex('group_routes', ['group_id', 'created_at'], { name: 'group_routes_group_created_idx' });
};

export const down = async (pgm) => {
  pgm.dropIndex('group_routes', ['group_id', 'created_at'], { name: 'group_routes_group_created_idx' });
  pgm.dropColumns('group_routes', ['added_by']);

  pgm.dropIndex('route_images', 'uploaded_by', { name: 'route_images_uploaded_by_idx' });
  pgm.dropIndex('route_images', ['route_id', 'created_at', 'id'], { name: 'route_images_keyset_idx' });
  pgm.dropConstraint('route_images', 'route_images_path_unique');

  pgm.dropColumns('route_sports', ['estimate_is_manual']);

  pgm.dropIndex('routes', ['municipality_id', 'created_at'], { name: 'routes_live_municipality_idx' });
  pgm.dropIndex('routes', ['created_at', 'id'], { name: 'routes_live_created_idx' });
  pgm.dropConstraint('routes', 'routes_altitudes_ordered');
  pgm.dropConstraint('routes', 'routes_points_count_positive');
  pgm.dropConstraint('routes', 'routes_polyline_array');
  pgm.dropConstraint('routes', 'routes_bbox_shape');
  pgm.dropConstraint('routes', 'routes_end_both_or_none');
  pgm.dropColumns('routes', [
    'end_latitude',
    'end_longitude',
    'min_altitude_m',
    'bbox',
    'polyline',
    'points_count',
    'gpx_original_name',
    'map_image_path_base',
    'deleted_at',
  ]);
};
