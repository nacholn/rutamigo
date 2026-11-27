import { fireEvent, render, screen, waitFor, within } from '@testing-library/react';
import { NextIntlClientProvider } from 'next-intl';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import type { ApiResult } from '@/lib/api';
import type { MeetupImage, MeetupImagePage } from '@rutamigo/config';
import es from '@/messages/es.json';
import { privateApi } from '@/lib/api';
import { checkPhoto, imageUploadError, normalizeImageFile, photoCheckError, sniffImageType } from '@/lib/images';
import { ResponsiveImage } from '@/components/images/ResponsiveImage';
import { PhotoUploader } from '@/components/images/PhotoUploader';
import { Lightbox } from '@/components/images/Lightbox';
import { MeetupPhotos } from '@/components/meetups/MeetupPhotos';
import { UserAvatar } from '@/components/people/UserAvatar';

vi.mock('@/lib/api', () => ({ privateApi: vi.fn(), publicApi: vi.fn() }));
const toasts = vi.hoisted(() => ({ success: vi.fn(), error: vi.fn(), info: vi.fn(), warning: vi.fn() }));
vi.mock('@rutamigo/ui', async (importOriginal) => ({
  ...(await importOriginal<typeof import('@rutamigo/ui')>()),
  toast: toasts,
}));

const api = vi.mocked(privateApi);
const ok = <T,>(data: T, status = 200): ApiResult<T> => ({ ok: true, data, status });
const fail = (status: number, details?: unknown): ApiResult<never> => ({ ok: false, error: 'Error', status, details });

let intlErrors: string[] = [];
const wrapper = ({ children }: { children: React.ReactNode }) => (
  <NextIntlClientProvider locale="es" messages={es} timeZone="Europe/Madrid" onError={(e) => intlErrors.push(e.message)}>
    {children}
  </NextIntlClientProvider>
);

const JPEG = [0xff, 0xd8, 0xff, 0xe0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0];
const PNG = [0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a, 0, 0, 0, 0, 0, 0, 0, 0];
const ftyp = (brand: string) => [0, 0, 0, 0x18, ...'ftyp'.split('').map((c) => c.charCodeAt(0)), ...brand.split('').map((c) => c.charCodeAt(0)), 0, 0, 0, 0];
const file = (bytes: number[], name = 'photo.jpg', type = 'image/jpeg') => new File([new Uint8Array(bytes)], name, { type });

const MEETUP = 'meetups/7c0d5a8e-1f2b-4c3d-9e4f-5a6b7c8d9e0f/mk2x9a-0123456789abcdef';
const AVATAR = 'profiles/7c0d5a8e-1f2b-4c3d-9e4f-5a6b7c8d9e0f/mk2x9a-0123456789abcdef';

beforeEach(() => {
  api.mockReset();
  Object.values(toasts).forEach((fn) => fn.mockReset());
  intlErrors = [];
});
afterEach(() => {
  expect(intlErrors).toEqual([]);
});

describe('picking photos', () => {
  it('sniffs the real format from the first bytes', () => {
    expect(sniffImageType(new Uint8Array(JPEG))).toBe('image/jpeg');
    expect(sniffImageType(new Uint8Array(PNG))).toBe('image/png');
    expect(sniffImageType(new Uint8Array(ftyp('avif')))).toBe('image/avif');
    expect(sniffImageType(new Uint8Array(ftyp('heic')))).toBe('heic');
    expect(sniffImageType(new Uint8Array([0x25, 0x50, 0x44, 0x46]))).toBeNull();
  });

  it('checkPhoto: HEIC gets its own answer, size before reading, wrong bytes refused', async () => {
    expect(await checkPhoto(file(JPEG))).toBe('ok');
    expect(await checkPhoto(file(ftyp('heic'), 'IMG_1.HEIC', 'image/heic'))).toBe('heic');
    // HEIC by name when the bytes say nothing.
    expect(await checkPhoto(file([1, 2, 3], 'IMG_2.heic', ''))).toBe('heic');
    expect(await checkPhoto(file([0x25, 0x50, 0x44, 0x46], 'doc.jpg'))).toBe('type');
    expect(await checkPhoto(file(JPEG), 4)).toBe('size');
    expect(photoCheckError('heic').key).toBe('heic');
    expect(photoCheckError('size')).toEqual({ key: 'tooLarge', values: { max: 5, mb: 10 } });
  });

  it('normalizeImageFile rewraps Android files without type or extension', async () => {
    const res = await normalizeImageFile(file(PNG, '1000034', ''));
    expect(res.ok).toBe(true);
    if (res.ok) {
      expect(res.file.type).toBe('image/png');
      expect(res.file.name).toBe('1000034.png');
    }
    const same = file(JPEG);
    expect(await normalizeImageFile(same)).toEqual({ ok: true, file: same });
    expect(await normalizeImageFile(file(ftyp('mif1'), 'x', ''))).toEqual({ ok: false, error: 'heic' });
    expect(await normalizeImageFile(file([1, 2, 3], 'notes.txt', 'text/plain'))).toEqual({ ok: false, error: 'type' });
  });

  it('maps upload errors to messages', () => {
    expect(imageUploadError(fail(413, { code: 'too_large' })).key).toBe('tooLarge');
    expect(imageUploadError(fail(400, { field: 'photos', code: 'invalid_image' })).key).toBe('invalid');
    expect(imageUploadError(fail(400, { field: 'photos', code: 'too_many' })).key).toBe('tooMany');
    expect(imageUploadError(fail(409, { reason: 'image_limit', scope: 'user', max: 5, remaining: 0 }))).toEqual({
      key: 'limitUser',
      values: { max: 5, mb: 10 },
    });
    expect(imageUploadError(fail(409, { reason: 'image_limit', scope: 'meetup', max: 20 })).key).toBe('limitMeetup');
    expect(imageUploadError(fail(409, { reason: 'meetup_cancelled' })).key).toBe('cancelled');
    expect(imageUploadError(fail(403, { reason: 'not_group_manager' })).key).toBe('notManager');
    expect(imageUploadError(fail(404, { reason: 'image_not_found' })).key).toBe('gone');
    expect(imageUploadError({ ok: false, error: 'network', status: 0 }).key).toBe('network');
    for (const key of ['tooLarge', 'invalid', 'tooMany', 'limitUser', 'limitMeetup', 'cancelled', 'notManager', 'gone', 'network', 'heic', 'type']) {
      expect((es.images.errors as Record<string, string>)[key], key).toBeTruthy();
    }
  });
});

describe('ResponsiveImage and avatars', () => {
  it('lists only the sizes the folder stores in srcset', () => {
    const { container, rerender } = render(<ResponsiveImage pathBase={AVATAR} alt="" size="large" />);
    const img = () => container.querySelector('img')!;
    // Avatars have thumb + small: "large" falls back to 480 and srcset never mentions 768/1440.
    expect(img().getAttribute('src')).toBe(`/uploads/images/${AVATAR}_480.webp`);
    expect(img().getAttribute('srcset')).toBe(`/uploads/images/${AVATAR}_200.webp 200w, /uploads/images/${AVATAR}_480.webp 480w`);
    rerender(<ResponsiveImage pathBase={MEETUP} alt="" size="large" />);
    expect(img().getAttribute('srcset')).toContain('_1440.webp 1440w');
    expect(img().getAttribute('srcset')?.split(', ')).toHaveLength(4);
  });

  it('shows the photo and falls back to initials when it fails', () => {
    const { container } = render(<UserAvatar name="Vera Viewer" sport="running" pathBase={AVATAR} />);
    const img = container.querySelector('img')!;
    expect(img.getAttribute('src')).toBe(`/uploads/images/${AVATAR}_200.webp`);
    fireEvent.error(img);
    expect(container.querySelector('img')).toBeNull();
    expect(container.textContent).toBe('VV');
  });

  it('uses initials without a photo', () => {
    const { container } = render(<UserAvatar name="Olga Org" sport={null} />);
    expect(container.querySelector('img')).toBeNull();
    expect(container.textContent).toBe('OO');
  });
});

describe('PhotoUploader', () => {
  let created: string[];
  let revoked: string[];
  beforeEach(() => {
    created = [];
    revoked = [];
    let n = 0;
    URL.createObjectURL = vi.fn(() => {
      const url = `blob:preview-${++n}`;
      created.push(url);
      return url;
    });
    URL.revokeObjectURL = vi.fn((url: string) => void revoked.push(url));
  });

  const pick = (files: File[]) => {
    const input = document.querySelector('input[type="file"]') as HTMLInputElement;
    fireEvent.change(input, { target: { files } });
  };

  it('accepts up to the remaining photos, explains the rest and revokes previews', async () => {
    const onUpload = vi.fn(async () => true);
    const { unmount } = render(<PhotoUploader remaining={2} onUpload={onUpload} />, { wrapper });
    expect(screen.getByText('Puedes añadir 2 fotos más (hasta 5 a la vez)')).toBeInTheDocument();
    pick([file(JPEG, 'a.jpg'), file(ftyp('heic'), 'b.heic', 'image/heic'), file(JPEG, 'c.jpg'), file(JPEG, 'd.jpg')]);
    expect(await screen.findByRole('button', { name: 'Subir 2 fotos' })).toBeInTheDocument();
    const alert = screen.getByRole('alert');
    expect(within(alert).getByText(/^b\.heic: Las fotos HEIC/)).toBeInTheDocument();
    expect(within(alert).getByText('Como mucho 2 fotos ahora: el resto no se ha añadido.')).toBeInTheDocument();
    expect(created).toHaveLength(2);

    fireEvent.click(screen.getByRole('button', { name: 'Quitar a.jpg' }));
    expect(revoked).toEqual([created[0]]);
    unmount();
    expect(revoked).toEqual([created[0], created[1]]);
  });

  it('uploads and clears the previews once stored', async () => {
    const onUpload = vi.fn(async () => true);
    render(<PhotoUploader remaining={5} onUpload={onUpload} />, { wrapper });
    pick([file(JPEG, 'a.jpg')]);
    fireEvent.click(await screen.findByRole('button', { name: 'Subir 1 foto' }));
    await waitFor(() => expect(onUpload).toHaveBeenCalledTimes(1));
    expect((onUpload.mock.calls[0] as unknown as [File[]])[0][0]!.name).toBe('a.jpg');
    await waitFor(() => expect(screen.queryByRole('button', { name: 'Subir 1 foto' })).toBeNull());
    expect(revoked).toEqual(created);
  });

  it('says so when nothing more can be added', () => {
    render(<PhotoUploader remaining={0} onUpload={vi.fn()} />, { wrapper });
    expect(screen.getByText(es.images.uploader.limitReached)).toBeInTheDocument();
    expect(document.querySelector('input[type="file"]')).toBeNull();
  });
});

describe('Lightbox', () => {
  it('moves with arrows, closes with Esc and keeps focus inside', () => {
    const onIndexChange = vi.fn();
    const onClose = vi.fn();
    render(<Lightbox images={[MEETUP, `${MEETUP.slice(0, -1)}e`]} index={0} onIndexChange={onIndexChange} onClose={onClose} label="Fotos" />, { wrapper });
    const dialog = screen.getByRole('dialog', { name: 'Fotos' });
    expect(dialog).toHaveAttribute('aria-modal', 'true');
    expect(document.activeElement).toBe(within(dialog).getByRole('button', { name: es.images.lightbox.close }));
    fireEvent.keyDown(document, { key: 'ArrowRight' });
    expect(onIndexChange).toHaveBeenCalledWith(1);
    fireEvent.keyDown(document, { key: 'ArrowLeft' });
    expect(onIndexChange).toHaveBeenCalledTimes(1);
    fireEvent.keyDown(document, { key: 'Tab' });
    expect(dialog.contains(document.activeElement)).toBe(true);
    fireEvent.keyDown(document, { key: 'Escape' });
    expect(onClose).toHaveBeenCalled();
  });
});

describe('meetup photos', () => {
  const MEETUP_ID = '7c0d5a8e-1f2b-4c3d-9e4f-5a6b7c8d9e0f';
  const image = (id: string, canDelete: boolean): MeetupImage => ({
    id,
    pathBase: `meetups/${MEETUP_ID}/mk2x9a-${id.padStart(16, '0')}`,
    uploadedBy: { userId: 'u', name: 'Ulises', avatarPathBase: null, municipality: null, primarySport: 'running' },
    createdAt: '2026-11-20T10:00:00.000Z',
    canDelete,
  });
  const pageOf = (items: MeetupImage[], extra: Partial<MeetupImagePage> = {}): ApiResult<MeetupImagePage> =>
    ok({ items, nextCursor: null, canUpload: false, remaining: 0, ...extra });

  it('hides upload and delete without permission', async () => {
    api.mockImplementation(async () => pageOf([image('1', false)]) as never);
    render(<MeetupPhotos meetupId={MEETUP_ID} />, { wrapper });
    fireEvent.click(await screen.findByRole('button', { name: 'Ver foto 1 de 1' }));
    expect(screen.getByRole('dialog')).toBeInTheDocument();
    expect(screen.queryByRole('button', { name: es.images.gallery.delete })).toBeNull();
    expect(screen.queryByText(es.images.uploader.pick)).toBeNull();
  });

  it('offers upload with what is left and deletes own photos after confirming', async () => {
    api.mockImplementation(async (url: string, init?: { method?: string }) => {
      if (init?.method === 'DELETE') return ok({ id: '1', deleted: true, mainImagePathBase: null }) as never;
      return pageOf([image('1', true)], { canUpload: true, remaining: 3 }) as never;
    });
    const onCover = vi.fn();
    render(<MeetupPhotos meetupId={MEETUP_ID} onCoverChange={onCover} />, { wrapper });
    expect(await screen.findByText('Puedes añadir 3 fotos más (hasta 5 a la vez)')).toBeInTheDocument();
    fireEvent.click(screen.getByRole('button', { name: 'Ver foto 1 de 1' }));
    fireEvent.click(screen.getByRole('button', { name: es.images.gallery.delete }));
    const confirm = await screen.findByRole('alertdialog');
    fireEvent.click(within(confirm).getByRole('button', { name: es.images.gallery.delete }));
    await waitFor(() =>
      expect(api).toHaveBeenCalledWith(`/api/private/meetups/${MEETUP_ID}/images/1`, { method: 'DELETE' })
    );
    await waitFor(() => expect(screen.getByText(es.images.gallery.empty)).toBeInTheDocument());
    expect(onCover).toHaveBeenCalled();
    expect(toasts.success).toHaveBeenCalledWith(es.images.gallery.deleted);
  });

  it('explains a 409 image_limit from the upload', async () => {
    URL.createObjectURL = vi.fn(() => 'blob:x');
    URL.revokeObjectURL = vi.fn();
    api.mockImplementation(async (_url: string, init?: { method?: string; body?: unknown }) => {
      if (init?.method === 'POST') {
        expect(init.body).toBeInstanceOf(FormData);
        expect((init.body as FormData).getAll('photos')).toHaveLength(1);
        return fail(409, { reason: 'image_limit', scope: 'meetup', max: 20, remaining: 0 }) as never;
      }
      return pageOf([], { canUpload: true, remaining: 1 }) as never;
    });
    render(<MeetupPhotos meetupId={MEETUP_ID} />, { wrapper });
    await screen.findByText(es.images.gallery.empty);
    fireEvent.change(document.querySelector('input[type="file"]')!, { target: { files: [file(JPEG)] } });
    fireEvent.click(await screen.findByRole('button', { name: 'Subir 1 foto' }));
    await waitFor(() => expect(toasts.error).toHaveBeenCalledWith('Esta cita ya tiene el máximo de 20 fotos.'));
  });
});
