/* eslint-disable camelcase */

/**
 * Rutamigo — credit of the main photo of groups and routes (docs/features/FEATURE_DEMO_IMPORT.md).
 *
 * The admin import downloads freely licensed photos from Wikimedia Commons (CC BY / BY-SA),
 * which require the author and licence next to the photo: «Autor · Licencia · Wikimedia Commons».
 * NULL = a photo uploaded by a person (no credit shown). The code clears it whenever the main
 * photo changes.
 */

export const shorthands = undefined;

export const up = async (pgm) => {
  pgm.addColumns('groups', { main_image_credit: { type: 'varchar(200)' } });
  pgm.addColumns('routes', { main_image_credit: { type: 'varchar(200)' } });
};

export const down = async (pgm) => {
  pgm.dropColumns('routes', ['main_image_credit']);
  pgm.dropColumns('groups', ['main_image_credit']);
};
