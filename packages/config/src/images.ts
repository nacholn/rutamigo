/**
 * Uploaded images (and GPX files): sizes, limits and URL helpers shared by the backend, the web
 * and the admin panel. See docs/features/FEATURE_IMAGES.md.
 *
 * Every photo is stored as WebP in some of the IMAGE_WIDTHS (never upscaled) as
 * `{folder}/{entityId}/{imageId}_{width}.webp`. The database keeps only the path base
 * `{folder}/{entityId}/{imageId}` (`*_path_base` columns) and URLs are rebuilt with `imageUrl()`.
 * `imageId` is random (`{base36 time}-{16 hex}`), never derived from the content.
 */

import type { UserSummary } from './types';

/** WebP widths in px. A photo narrower than a width is stored at its own width. */
export const IMAGE_WIDTHS = {
  thumb: 200,
  small: 480,
  medium: 768,
  large: 1440,
} as const;
export type ImageSize = keyof typeof IMAGE_WIDTHS;

/** Sizes from smallest to largest. */
export const IMAGE_SIZES = ['thumb', 'small', 'medium', 'large'] as const satisfies readonly ImageSize[];

/** Storage folders, one per kind of entity. The entity id (UUID) is the next path segment. */
/** `chats`: photos sent in a conversation (entity = conversation id). */
/** `articles`: cover and body photos of news articles (entity = article id). */
export const IMAGE_FOLDERS = ['profiles', 'groups', 'meetups', 'routes', 'chats', 'articles'] as const;
export type ImageFolder = (typeof IMAGE_FOLDERS)[number];

/**
 * Sizes written per folder. Avatars are small (thumb + small only); group main image and
 * gallery, meetup and route photos get all four; chat photos thumb, medium and large. Ask only for a size the folder has: use the
 * typed helpers (`avatarUrl`) or `imageUrl`, which falls back to the largest available size.
 */
export const FOLDER_SIZES = {
  profiles: ['thumb', 'small'],
  groups: IMAGE_SIZES,
  meetups: IMAGE_SIZES,
  routes: IMAGE_SIZES,
  chats: ['thumb', 'medium', 'large'],
  articles: IMAGE_SIZES,
} as const satisfies Record<ImageFolder, readonly ImageSize[]>;

/** Sizes available in a folder, as a type: `FolderSize<'profiles'>` = `'thumb' | 'small'`. */
export type FolderSize<F extends ImageFolder> = (typeof FOLDER_SIZES)[F][number];
export type AvatarSize = FolderSize<'profiles'>;

const MB = 1024 * 1024;

export const IMAGE_LIMITS = {
  /** Per file, checked from the declared size before anything is read (413 above it). */
  maxBytes: 10 * MB,
  /** Photos per multipart request (meetup photos, group gallery). */
  perRequestMax: 5,
  /** Photos a meetup can hold in total. */
  meetupPhotosMax: 20,
  /** Photos one person can add to one meetup. */
  meetupPhotosPerUserMax: 5,
  /** Photos in a group's gallery (the main image is separate). */
  groupGalleryMax: 12,
  /** Photos the public meetup detail previews. */
  meetupPreview: 6,
} as const;

/** Uploaded non-image files (GPX tracks of routes). */
export const FILE_LIMITS = {
  gpxMaxBytes: 10 * MB,
} as const;

/** Formats sharp must detect in the bytes (the declared content type is never trusted). */
export const ACCEPTED_IMAGE_FORMATS = ['jpeg', 'png', 'webp', 'gif', 'avif', 'tiff', 'heif'] as const;

/** For `<input type="file" accept>`. HEIC is accepted only if the server's sharp can decode it. */
export const ACCEPTED_IMAGE_MIME_TYPES = [
  'image/jpeg',
  'image/png',
  'image/webp',
  'image/gif',
  'image/avif',
  'image/tiff',
  'image/heic',
  'image/heif',
] as const;

const UUID = '[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}';

/** `{folder}/{uuid}/{imageId}`: exactly what the `*_path_base` columns store. */
export const IMAGE_PATH_BASE_RE = new RegExp(`^(${IMAGE_FOLDERS.join('|')})/${UUID}/[a-z0-9]+-[0-9a-f]{16}$`);

export function isImagePathBase(value: unknown): value is string {
  return typeof value === 'string' && value.length <= 200 && IMAGE_PATH_BASE_RE.test(value);
}

export function isImageFolder(value: unknown): value is ImageFolder {
  return typeof value === 'string' && (IMAGE_FOLDERS as readonly string[]).includes(value);
}

/** Folder of a path base, or null when it is not one. */
export function imageFolderOf(pathBase: string): ImageFolder | null {
  if (!isImagePathBase(pathBase)) return null;
  const folder = pathBase.slice(0, pathBase.indexOf('/'));
  return isImageFolder(folder) ? folder : null;
}

/** Sizes stored for this path base (by its folder). Unknown shapes: every size. */
export function availableSizes(pathBase: string): readonly ImageSize[] {
  const folder = imageFolderOf(pathBase);
  return folder ? FOLDER_SIZES[folder] : IMAGE_SIZES;
}

/**
 * Public path of one size: `/uploads/images/{pathBase}_{width}.webp`. When the folder does not
 * store that size (e.g. `large` of an avatar) the largest stored size below it is used, so the
 * URL always exists.
 */
export function imageUrl(pathBase: string, size: ImageSize): string {
  const sizes = availableSizes(pathBase);
  const wanted = IMAGE_SIZES.indexOf(size);
  const best = [...sizes].reverse().find((s) => IMAGE_SIZES.indexOf(s) <= wanted) ?? sizes[0];
  return `/uploads/images/${pathBase}_${IMAGE_WIDTHS[best]}.webp`;
}

/** Avatar URL, typed to the two sizes avatars have. */
export function avatarUrl(pathBase: string, size: AvatarSize): string {
  return imageUrl(pathBase, size);
}

/** `srcSet` entries for every stored size: `[{ url, width }]`, smallest first. */
export function imageSrcSet(pathBase: string): { url: string; width: number }[] {
  return availableSizes(pathBase).map((size) => ({
    url: `/uploads/images/${pathBase}_${IMAGE_WIDTHS[size]}.webp`,
    width: IMAGE_WIDTHS[size],
  }));
}

/** `srcSet` attribute string: `"/uploads/…_200.webp 200w, /uploads/…_480.webp 480w"`. */
export function imageSrcSetAttr(pathBase: string): string {
  return imageSrcSet(pathBase)
    .map(({ url, width }) => `${url} ${width}w`)
    .join(', ');
}

// ── API shapes ───────────────────────────────────────────────────────────────────

/** Error codes in `details.code` of image uploads (with `details.field`). */
export type ImageUploadErrorCode =
  | 'required'
  | 'too_many'
  | 'too_large'
  | 'invalid_image'
  | 'invalid_file'
  /** GPX with fewer than 2 valid track / route points. */
  | 'gpx_no_points'
  /** GPX with more than ROUTE_LIMITS.gpxMaxPoints points. */
  | 'gpx_too_many_points';

/** PUT /api/private/me/avatar · DELETE → `{ avatarPathBase: null }` */
export interface AvatarResult {
  avatarPathBase: string | null;
}

/** PUT|DELETE /api/private/groups/:id/main-image and /api/webadmin/groups/:id/main-image */
export interface MainImageResult {
  id: string;
  mainImagePathBase: string | null;
}

/** A meetup photo, as GET /api/private/meetups/:id/images lists it. */
export interface MeetupImage {
  id: string;
  pathBase: string;
  /** null when the account is gone. */
  uploadedBy: UserSummary | null;
  createdAt: string;
  /** Uploader, organiser, or owner / admin of the meetup's group. */
  canDelete: boolean;
}

/** GET /api/private/meetups/:id/images?cursor=&limit= (oldest first). */
export interface MeetupImagePage {
  items: MeetupImage[];
  nextCursor: string | null;
  /** The viewer may add photos now (organiser, signed-up participant or group manager; not cancelled). */
  canUpload: boolean;
  /** Photos the viewer can still add (0 when canUpload is false). */
  remaining: number;
}

/** POST /api/private/meetups/:id/images → 201 */
export interface MeetupImagesAdded {
  items: MeetupImage[];
  /** The meetup's cover after the upload (set to the first photo when it had none). */
  mainImagePathBase: string | null;
}

/** DELETE /api/private/meetups/:id/images/:imageId */
export interface MeetupImageDeleted {
  id: string;
  deleted: true;
  mainImagePathBase: string | null;
}

/** A group gallery photo (webadmin). */
export interface GroupImage {
  id: string;
  pathBase: string;
  displayOrder: number;
  createdAt: string;
}

/** GET|POST /api/webadmin/groups/:id/images */
export interface GroupImageList {
  items: GroupImage[];
  max: number;
}
