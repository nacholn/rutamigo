import { existsSync, mkdtempSync, readdirSync, readFileSync, rmSync } from 'fs';
import { tmpdir } from 'os';
import { join, resolve } from 'path';
import { NextRequest } from 'next/server';
import { afterAll, beforeAll, describe, expect, it, vi } from 'vitest';
import {
  availableSizes,
  avatarUrl,
  FILE_LIMITS,
  IMAGE_LIMITS,
  imageFolderOf,
  imageSrcSet,
  imageSrcSetAttr,
  imageUrl,
  isImagePathBase,
} from '@rutamigo/config';
import { readFiles, readForm, readSingleFile, rejectUnknownForm } from '@/lib/form-data';
import { deleteStoredFile, isGpxFilePath, saveRouteGpx, validateGpx } from '@/lib/local-files';

const ID = 'aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaaaa';
const BASE = `meetups/${ID}/mi1abc-0123456789abcdef`;
const AVATAR = `profiles/${ID}/mi1abc-0123456789abcdef`;

describe('image helpers (config)', () => {
  it('recognises only strict path bases', () => {
    expect(isImagePathBase(BASE)).toBe(true);
    expect(isImagePathBase(`../${BASE}`)).toBe(false);
    expect(isImagePathBase(`avatars/${ID}/mi1abc-0123456789abcdef`)).toBe(false);
    expect(isImagePathBase(`meetups/${ID}/mi1abc-0123456789abcdef_200.webp`)).toBe(false);
    expect(isImagePathBase(`meetups/not-a-uuid/mi1abc-0123456789abcdef`)).toBe(false);
    expect(isImagePathBase(42)).toBe(false);
    expect(imageFolderOf(AVATAR)).toBe('profiles');
    expect(imageFolderOf('x')).toBeNull();
  });

  it('builds URLs only with sizes the folder stores', () => {
    expect(imageUrl(BASE, 'medium')).toBe(`/uploads/images/${BASE}_768.webp`);
    expect(imageUrl(AVATAR, 'medium')).toBe(`/uploads/images/${AVATAR}_480.webp`);
    expect(avatarUrl(AVATAR, 'thumb')).toBe(`/uploads/images/${AVATAR}_200.webp`);
    expect(availableSizes(AVATAR)).toEqual(['thumb', 'small']);
    expect(imageSrcSet(AVATAR).map((e) => e.width)).toEqual([200, 480]);
    expect(imageSrcSet(BASE)).toHaveLength(4);
    expect(imageSrcSetAttr(AVATAR)).toBe(`/uploads/images/${AVATAR}_200.webp 200w, /uploads/images/${AVATAR}_480.webp 480w`);
  });
});

describe('form-data helpers', () => {
  const form = (entries: [string, string | File][]) => {
    const f = new FormData();
    for (const [k, v] of entries) f.append(k, v);
    return f;
  };
  const file = (bytes = 3, name = 'a.jpg') => new File([new Uint8Array(bytes)], name, { type: 'image/jpeg' });

  it('rejectUnknownForm answers 400 with the first unknown field', async () => {
    expect(rejectUnknownForm(form([['avatar', file()]]), ['avatar'])).toBeNull();
    const res = rejectUnknownForm(form([['avatar', file()], ['userId', 'x']]), ['avatar']);
    expect(res?.status).toBe(400);
    expect((await res!.json()).details).toEqual({ field: 'userId' });
  });

  it('readSingleFile checks presence, count and size before reading the bytes', async () => {
    let r = await readSingleFile(form([]), 'avatar');
    expect(r.ok).toBe(false);
    if (!r.ok) expect((await r.response.json()).details).toEqual({ field: 'avatar', code: 'required' });
    r = await readSingleFile(form([['avatar', 'text']]), 'avatar');
    expect(!r.ok && r.response.status).toBe(400);
    r = await readSingleFile(form([['avatar', file()], ['avatar', file()]]), 'avatar');
    if (!r.ok) expect((await r.response.json()).details).toEqual({ field: 'avatar', code: 'too_many' });

    // A File that claims 10 MB + 1: refused from file.size, its bytes are never read.
    const huge = file();
    Object.defineProperty(huge, 'size', { value: IMAGE_LIMITS.maxBytes + 1 });
    const read = vi.spyOn(huge, 'arrayBuffer');
    r = await readSingleFile({ getAll: () => [huge] } as unknown as FormData, 'avatar');
    expect(!r.ok && r.response.status).toBe(413);
    if (!r.ok) expect((await r.response.json()).details).toEqual({ field: 'avatar', code: 'too_large' });
    expect(read).not.toHaveBeenCalled();

    r = await readSingleFile(form([['avatar', file(5)]]), 'avatar');
    expect(r.ok && r.buffer.length).toBe(5);
  });

  it('readFiles enforces 1..max files and the size of each one', async () => {
    let r = await readFiles(form([]), 'photos', 5);
    expect(!r.ok && r.response.status).toBe(400);
    r = await readFiles(form(Array.from({ length: 6 }, () => ['photos', file()] as [string, File])), 'photos', 5);
    if (!r.ok) expect((await r.response.json()).details).toEqual({ field: 'photos', code: 'too_many' });
    const big = file();
    Object.defineProperty(big, 'size', { value: IMAGE_LIMITS.maxBytes + 1 });
    r = await readFiles({ getAll: () => [file(), big] } as unknown as FormData, 'photos', 5);
    expect(!r.ok && r.response.status).toBe(413);
    r = await readFiles(form([['photos', file(2)], ['photos', file(4)]]), 'photos', 5);
    expect(r.ok && r.buffers.map((b) => b.length)).toEqual([2, 4]);
  });

  it('readForm refuses a declared body that is obviously too big, and non-multipart bodies', async () => {
    const big = new NextRequest('http://localhost/x', {
      method: 'PUT',
      body: 'x',
      headers: { 'content-length': String(IMAGE_LIMITS.maxBytes * 3) },
    });
    const r1 = await readForm(big);
    expect(!r1.ok && r1.response.status).toBe(413);
    const json = new NextRequest('http://localhost/x', { method: 'PUT', body: '{}', headers: { 'content-type': 'application/json' } });
    const r2 = await readForm(json);
    expect(!r2.ok && r2.response.status).toBe(400);
  });
});

describe('local-files (GPX)', () => {
  let dir: string;
  beforeAll(() => {
    dir = mkdtempSync(join(tmpdir(), 'ra-files-'));
    process.env.FILES_STORAGE_PATH = dir;
  });
  afterAll(() => {
    delete process.env.FILES_STORAGE_PATH;
    rmSync(dir, { recursive: true, force: true, maxRetries: 3 });
  });

  const gpx = '<?xml version="1.0"?>\n<gpx version="1.1" creator="x"><trk></trk></gpx>';

  it('sniffs the content, not the name', () => {
    expect(() => validateGpx(Buffer.from(gpx))).not.toThrow();
    expect(() => validateGpx(Buffer.from('﻿  <gpx version="1.1"></gpx>'))).not.toThrow();
    expect(() => validateGpx(Buffer.from('<?xml version="1.0"?><svg></svg>'))).toThrow('not a GPX');
    expect(() => validateGpx(Buffer.from('<html><gpx></gpx></html>'))).toThrow('not a GPX');
    expect(() => validateGpx(Buffer.alloc(0))).toThrow('empty');
    expect(() => validateGpx(Buffer.alloc(FILE_LIMITS.gpxMaxBytes + 1))).toThrow(expect.objectContaining({ status: 413 }));
  });

  it('stores under routes/<id>/<uuid>.gpx, deletes idempotently and refuses foreign paths', async () => {
    const path = await saveRouteGpx(Buffer.from(gpx), ID);
    expect(isGpxFilePath(path)).toBe(true);
    expect(path.startsWith(`/uploads/files/routes/${ID}/`)).toBe(true);
    const stored = readdirSync(join(dir, 'routes', ID));
    expect(stored).toHaveLength(1);
    expect(readFileSync(join(dir, 'routes', ID, stored[0]), 'utf8')).toBe(gpx);

    await deleteStoredFile(path);
    expect(readdirSync(join(dir, 'routes', ID))).toHaveLength(0);
    await expect(deleteStoredFile(path)).resolves.toBeUndefined();
    await expect(deleteStoredFile(null)).resolves.toBeUndefined();
    await expect(deleteStoredFile('/uploads/files/../../etc/passwd')).rejects.toThrow('Invalid file path');
    await expect(deleteStoredFile(`/uploads/files/routes/${ID}/x.pdf`)).rejects.toThrow('Invalid file path');
    await expect(saveRouteGpx(Buffer.from(gpx), '../x')).rejects.toThrow('Invalid route id');
  });
});

describe('public folders and ignore files', () => {
  const repo = resolve(__dirname, '../../../../../..');

  it('apps/web/public/uploads does not exist (Traefik sends /uploads/* to the uploads nginx)', () => {
    const dir = join(repo, 'apps/web/public/uploads');
    const files = existsSync(dir) ? readdirSync(dir, { recursive: true }) : [];
    expect(existsSync(dir), `Move these to apps/web/public/images/: ${files.join(', ')}`).toBe(false);
  });

  it('apps/webadmin/public/uploads does not exist either', () => {
    expect(existsSync(join(repo, 'apps/webadmin/public/uploads'))).toBe(false);
  });

  it('uploaded files are gitignored and dockerignored (folders kept with .gitkeep)', () => {
    const gitignore = readFileSync(join(repo, '.gitignore'), 'utf8');
    const dockerignore = readFileSync(join(repo, '.dockerignore'), 'utf8');
    for (const folder of ['images', 'files']) {
      expect(gitignore).toContain(`apps/backend/public/${folder}/*`);
      expect(gitignore).toContain(`!apps/backend/public/${folder}/.gitkeep`);
      expect(dockerignore).toContain(`apps/backend/public/${folder}/*`);
      expect(existsSync(join(repo, `apps/backend/public/${folder}/.gitkeep`))).toBe(true);
    }
  });
});
