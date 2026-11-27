/* eslint-disable camelcase */

/**
 * Rutamigo — image uploads (docs/features/FEATURE_IMAGES.md).
 *
 * meetup_images / group_images already have uploaded_by, display_order and created_at
 * (1800100000000, 1800200000000). This adds what the endpoints need:
 * - meetup_images (meetup_id, created_at, id): keyset pages of a meetup's photos (oldest first);
 * - meetup_images (meetup_id, uploaded_by): the per-person limit count;
 * - UNIQUE image_path_base on meetup_images and group_images: a stored image belongs to exactly
 *   one row, so deleting the row may delete its files.
 */

export const shorthands = undefined;

export const up = async (pgm) => {
  pgm.createIndex('meetup_images', ['meetup_id', 'created_at', 'id'], { name: 'meetup_images_keyset_idx' });
  pgm.createIndex('meetup_images', ['meetup_id', 'uploaded_by'], { name: 'meetup_images_uploader_idx' });
  pgm.addConstraint('meetup_images', 'meetup_images_path_base_key', { unique: ['image_path_base'] });
  pgm.addConstraint('group_images', 'group_images_path_base_key', { unique: ['image_path_base'] });
};

export const down = async (pgm) => {
  pgm.dropConstraint('group_images', 'group_images_path_base_key');
  pgm.dropConstraint('meetup_images', 'meetup_images_path_base_key');
  pgm.dropIndex('meetup_images', ['meetup_id', 'uploaded_by'], { name: 'meetup_images_uploader_idx' });
  pgm.dropIndex('meetup_images', ['meetup_id', 'created_at', 'id'], { name: 'meetup_images_keyset_idx' });
};
