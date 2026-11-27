import { existsSync, mkdtempSync, readdirSync, rmSync } from 'fs';
import { tmpdir } from 'os';
import { join } from 'path';
import sharp from 'sharp';
import { afterAll, beforeAll, beforeEach, describe, expect, it, vi } from 'vitest';
import { FOLDER_SIZES, IMAGE_LIMITS, imageUrl, isImagePathBase } from '@rutamigo/config';
import {
  deleteLocalImage,
  deleteLocalImagesQuietly,
  processAndSaveImage,
  validateImage,
} from '@/lib/local-images';
import { ensurePathWithinBase, FileValidationError } from '@/lib/local-files';

/**
 * Real sharp in a temp IMAGES_STORAGE_PATH. sharp is wrapped only so a test can make the Nth
 * `toFile` fail (rollback of the sizes already written); everything else is the real library.
 */
const failure = vi.hoisted(() => ({ at: 0, calls: 0, error: null as Error | null }));

vi.mock('sharp', async (importOriginal) => {
  const real = ((await importOriginal()) as { default: typeof import('sharp') }).default;
  const wrapped = ((...args: Parameters<typeof real>) => {
    const instance = real(...args);
    const toFile = instance.toFile.bind(instance);
    instance.toFile = (async (path: string) => {
      failure.calls += 1;
      if (failure.at && failure.calls === failure.at) throw failure.error ?? new Error('write failed');
      return toFile(path);
    }) as typeof instance.toFile;
    return instance;
  }) as typeof real;
  Object.assign(wrapped, real);
  return { default: wrapped };
});

const ENTITY = 'aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaaaa';
let dir: string;

beforeAll(() => {
  // libvips keeps files it read open (Windows then cannot delete the temp folder).
  sharp.cache(false);
  dir = mkdtempSync(join(tmpdir(), 'ra-images-'));
  process.env.IMAGES_STORAGE_PATH = dir;
});

afterAll(() => {
  delete process.env.IMAGES_STORAGE_PATH;
  rmSync(dir, { recursive: true, force: true, maxRetries: 3 });
});

beforeEach(() => {
  failure.at = 0;
  failure.calls = 0;
  failure.error = null;
  vi.spyOn(console, 'error').mockImplementation(() => {});
});

const photo = (width: number, height: number) =>
  sharp({ create: { width, height, channels: 3, background: { r: 200, g: 80, b: 40 } } })
    .jpeg()
    .toBuffer();

const filesOf = (folder: string) => {
  const path = join(dir, folder, ENTITY);
  return existsSync(path) ? readdirSync(path).sort() : [];
};

describe('processAndSaveImage', () => {
  it('writes the four WebP sizes of a meetup photo, never upscaling', async () => {
    const base = await processAndSaveImage(await photo(1000, 500), 'meetups', ENTITY);
    expect(base).toMatch(new RegExp(`^meetups/${ENTITY}/[a-z0-9]+-[0-9a-f]{16}$`));
    expect(isImagePathBase(base)).toBe(true);

    const widths: Record<string, number> = {};
    for (const width of ['200', '480', '768', '1440']) {
      const meta = await sharp(join(dir, `${base}_${width}.webp`)).metadata();
      expect(meta.format).toBe('webp');
      widths[width] = meta.width ?? 0;
    }
    expect(widths).toEqual({ '200': 200, '480': 480, '768': 768, '1440': 1000 });
    expect(imageUrl(base, 'large')).toBe(`/uploads/images/${base}_1440.webp`);
  });

  it('writes avatars in the thumb and small sizes only (and imageUrl never asks for more)', async () => {
    const base = await processAndSaveImage(await photo(900, 900), 'profiles', ENTITY);
    const files = filesOf('profiles').filter((f) => f.startsWith(base.split('/')[2]));
    expect(files.map((f) => f.replace(/^.*_/, ''))).toEqual(['200.webp', '480.webp']);
    expect(FOLDER_SIZES.profiles).toEqual(['thumb', 'small']);
    expect(imageUrl(base, 'large')).toBe(`/uploads/images/${base}_480.webp`);
  });

  it('uses random names: the same bytes twice give two different path bases', async () => {
    const buffer = await photo(50, 50);
    const [a, b] = [await processAndSaveImage(buffer, 'groups', ENTITY), await processAndSaveImage(buffer, 'groups', ENTITY)];
    expect(a).not.toBe(b);
  });

  it('honours the EXIF orientation without crashing (portrait stays portrait)', async () => {
    const rotated = await sharp({ create: { width: 300, height: 100, channels: 3, background: '#336699' } })
      .jpeg()
      .withMetadata({ orientation: 6 })
      .toBuffer();
    const base = await processAndSaveImage(rotated, 'routes', ENTITY);
    const meta = await sharp(join(dir, `${base}_200.webp`)).metadata();
    expect(meta.width).toBe(100);
    expect(meta.height).toBe(300);
    expect(meta.orientation).toBeUndefined();
  });

  it('refuses unknown folders and non-UUID ids before writing anything', async () => {
    const buffer = await photo(10, 10);
    await expect(processAndSaveImage(buffer, 'meetups', '../../etc')).rejects.toThrow('Invalid entity id');
    await expect(processAndSaveImage(buffer, 'avatars' as never, ENTITY)).rejects.toThrow('Invalid image folder');
    expect(existsSync(join(dir, 'avatars'))).toBe(false);
  });

  it('rolls back the sizes already written when one fails halfway (400 invalid_image)', async () => {
    const before = filesOf('meetups');
    failure.at = 3; // the third size
    const error = await processAndSaveImage(await photo(800, 600), 'meetups', ENTITY).catch((e) => e);
    expect(error).toBeInstanceOf(FileValidationError);
    expect(error).toMatchObject({ status: 400, code: 'invalid_image' });
    expect(filesOf('meetups')).toEqual(before);
  });

  it('rolls back and rethrows disk errors as they are (a 500, not the user\'s fault)', async () => {
    const before = filesOf('meetups');
    failure.at = 2;
    failure.error = Object.assign(new Error('no space left'), { code: 'ENOSPC' });
    const error = await processAndSaveImage(await photo(800, 600), 'meetups', ENTITY).catch((e) => e);
    expect(error).not.toBeInstanceOf(FileValidationError);
    expect(error.code).toBe('ENOSPC');
    expect(filesOf('meetups')).toEqual(before);
  });
});

describe('validateImage', () => {
  it('rejects bytes that are not a photo, an empty file and one over 10 MB (413)', async () => {
    await expect(validateImage(Buffer.from('%PDF-1.7 not a photo'))).rejects.toMatchObject({ status: 400, code: 'invalid_image' });
    await expect(validateImage(Buffer.from('<svg xmlns="http://www.w3.org/2000/svg"/>'))).rejects.toMatchObject({
      code: 'invalid_image',
    });
    await expect(validateImage(Buffer.alloc(0))).rejects.toMatchObject({ status: 400, code: 'required' });
    await expect(validateImage(Buffer.alloc(IMAGE_LIMITS.maxBytes + 1))).rejects.toMatchObject({ status: 413, code: 'too_large' });
  });

  it('accepts png and webp', async () => {
    const png = await sharp({ create: { width: 4, height: 4, channels: 4, background: '#fff' } }).png().toBuffer();
    const webp = await sharp(png).webp().toBuffer();
    await expect(validateImage(png)).resolves.toBeUndefined();
    await expect(validateImage(webp)).resolves.toBeUndefined();
  });
});

describe('deleteLocalImage', () => {
  it('deletes every size, is idempotent and refuses foreign paths', async () => {
    const base = await processAndSaveImage(await photo(300, 300), 'meetups', ENTITY);
    await deleteLocalImage(base);
    expect(existsSync(join(dir, `${base}_200.webp`))).toBe(false);
    await expect(deleteLocalImage(base)).resolves.toBeUndefined();
    await expect(deleteLocalImage('../../secret')).rejects.toThrow('Invalid image path');
    await expect(deleteLocalImage(`meetups/${ENTITY}/../../../x-0123456789abcdef`)).rejects.toThrow('Invalid image path');
    await expect(deleteLocalImage(`quotes/${ENTITY}/x-0123456789abcdef`)).rejects.toThrow('Invalid image path');
  });

  it('quiet delete never throws and skips values that are not ours', async () => {
    const base = await processAndSaveImage(await photo(50, 50), 'profiles', ENTITY);
    await expect(deleteLocalImagesQuietly([base, null, '', '../../etc/passwd', 'https://x.supabase.co/a.png'])).resolves.toBeUndefined();
    expect(existsSync(join(dir, `${base}_200.webp`))).toBe(false);
  });
});

describe('ensurePathWithinBase', () => {
  it('accepts children and refuses the base itself, parents and siblings', () => {
    expect(() => ensurePathWithinBase(dir, join(dir, 'meetups', 'a.webp'))).not.toThrow();
    expect(() => ensurePathWithinBase(dir, dir)).toThrow();
    expect(() => ensurePathWithinBase(dir, join(dir, '..', 'x'))).toThrow();
    expect(() => ensurePathWithinBase(dir, `${dir}-evil/x`)).toThrow();
  });
});
