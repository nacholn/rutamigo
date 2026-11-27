import { fireEvent, render, screen, waitFor, within } from '@testing-library/react';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { IMAGE_LIMITS, imageUrl, type GroupImage } from '@rutamigo/config';
import GroupsPage from '@/app/groups/page';
import { GroupImagesPanel } from '@/components/GroupImagesPanel';
import { INVALID_IMAGE_MESSAGE, TOO_LARGE_MESSAGE, gallerySlots, imageErrorMessage, pickGalleryFiles } from '@/lib/group-images';
import { expectOnlyWebadminCalls, fail, group, mockFetch, ok, page, route, signIn } from './group-fixtures';

const MAIN = 'groups/11111111-1111-4111-8111-111111111111/mabc1-0123456789abcdef';
const NEW_MAIN = 'groups/11111111-1111-4111-8111-111111111111/mabc2-0123456789abcdef';

const photo = (n: number): GroupImage => ({
  id: `i${n}`,
  pathBase: `groups/11111111-1111-4111-8111-111111111111/p${n}-0123456789abcdef`,
  displayOrder: n,
  createdAt: '2026-11-20T08:00:00.000Z',
});
const photos = (count: number) => Array.from({ length: count }, (_, i) => photo(i + 1));

const imageFile = (name = 'foto.jpg', type = 'image/jpeg', size?: number) => {
  const file = new File([new Uint8Array(16)], name, { type });
  if (size !== undefined) Object.defineProperty(file, 'size', { value: size });
  return file;
};

const galleryRoute = (count: number) =>
  route('GET', /groups\/g1\/images$/, () => ok({ items: photos(count), max: IMAGE_LIMITS.groupGalleryMax }));

/** Requests with a FormData body: [url, method, form, headers]. */
function formCalls(fetchMock: ReturnType<typeof mockFetch>) {
  return fetchMock.mock.calls
    .filter(([, init]) => init?.body instanceof FormData)
    .map(([input, init]) => ({
      url: String(input),
      method: init?.method ?? 'GET',
      form: init!.body as FormData,
      headers: new Headers(init?.headers),
    }));
}

const choose = (label: string, files: File[]) => fireEvent.change(screen.getByLabelText(label), { target: { files } });

let created: string[];
let revoked: string[];

describe('GroupImagesPanel', () => {
  beforeEach(() => {
    vi.restoreAllMocks();
    signIn();
    created = [];
    revoked = [];
    let n = 0;
    URL.createObjectURL = vi.fn(() => {
      const url = `blob:preview-${++n}`;
      created.push(url);
      return url;
    });
    URL.revokeObjectURL = vi.fn((url: string) => {
      revoked.push(url);
    });
  });

  afterEach(() => expectOnlyWebadminCalls());

  it('uploads the main image as FormData `image` and shows it', async () => {
    const onChanged = vi.fn();
    const fetchMock = mockFetch(
      galleryRoute(0),
      route('PUT', /groups\/g1\/main-image$/, () => ok({ id: 'g1', mainImagePathBase: NEW_MAIN }))
    );
    render(<GroupImagesPanel group={group() as never} onClose={() => {}} onChanged={onChanged} />);
    expect(await screen.findByText('Sin imagen principal')).toBeInTheDocument();

    const file = imageFile();
    choose('Elegir imagen principal', [file]);
    expect(screen.getByAltText('Vista previa de la nueva imagen principal')).toHaveAttribute('src', 'blob:preview-1');
    fireEvent.click(screen.getByRole('button', { name: 'Subir imagen' }));

    const img = await screen.findByAltText('Imagen principal de Trail Vigo');
    expect(img).toHaveAttribute('src', imageUrl(NEW_MAIN, 'medium'));
    expect(img.getAttribute('srcset')).toContain('_1440.webp 1440w');

    const [put] = formCalls(fetchMock);
    expect(put.url).toBe('/api/webadmin/groups/g1/main-image');
    expect(put.method).toBe('PUT');
    expect(put.form.getAll('image')).toEqual([file]);
    // The browser must set the multipart boundary itself.
    expect(put.headers.has('Content-Type')).toBe(false);
    expect(revoked).toContain('blob:preview-1');
    expect(onChanged).toHaveBeenCalled();
  });

  it('asks for confirmation before removing the main image', async () => {
    const fetchMock = mockFetch(
      galleryRoute(0),
      route('DELETE', /groups\/g1\/main-image$/, () => ok({ id: 'g1', mainImagePathBase: null }))
    );
    render(<GroupImagesPanel group={group({ mainImagePathBase: MAIN }) as never} onClose={() => {}} onChanged={() => {}} />);
    expect(await screen.findByAltText('Imagen principal de Trail Vigo')).toHaveAttribute('src', imageUrl(MAIN, 'medium'));

    fireEvent.click(screen.getByRole('button', { name: 'Quitar imagen principal' }));
    const dialog = await screen.findByRole('alertdialog');
    expect(fetchMock.mock.calls.some(([, init]) => init?.method === 'DELETE')).toBe(false);

    fireEvent.click(within(dialog).getByRole('button', { name: 'Quitar' }));
    expect(await screen.findByText('Sin imagen principal')).toBeInTheDocument();
    const del = fetchMock.mock.calls.find(([, init]) => init?.method === 'DELETE')!;
    expect(String(del[0])).toBe('/api/webadmin/groups/g1/main-image');
  });

  it('uploads gallery photos as `photos`, keeping only what fits', async () => {
    const fetchMock = mockFetch(
      galleryRoute(9),
      route('POST', /groups\/g1\/images$/, () => ok({ items: photos(12), max: 12 }, 201))
    );
    render(<GroupImagesPanel group={group() as never} onClose={() => {}} onChanged={() => {}} />);
    expect(await screen.findByText('9 / 12')).toBeInTheDocument();

    const files = [1, 2, 3, 4, 5].map((n) => imageFile(`f${n}.png`, 'image/png'));
    choose('Elegir fotos de la galería', files);
    expect(screen.getByText('Solo se han añadido 3 fotos: 2 no caben.')).toBeInTheDocument();
    fireEvent.click(screen.getByRole('button', { name: 'Subir 3 fotos' }));

    expect(await screen.findByText('12 / 12')).toBeInTheDocument();
    const [post] = formCalls(fetchMock);
    expect(post.url).toBe('/api/webadmin/groups/g1/images');
    expect(post.method).toBe('POST');
    expect(post.form.getAll('photos')).toEqual(files.slice(0, 3));
    expect(screen.getByRole('button', { name: 'Añadir fotos' })).toBeDisabled();
    expect(revoked).toEqual(expect.arrayContaining(created));
  });

  it('explains 409 image_limit with the remaining photos', async () => {
    mockFetch(
      galleryRoute(2),
      route('POST', /groups\/g1\/images$/, () =>
        fail('The gallery is full', 409, { reason: 'image_limit', field: 'photos', max: 12, remaining: 1 })
      )
    );
    render(<GroupImagesPanel group={group() as never} onClose={() => {}} onChanged={() => {}} />);
    await screen.findByText('2 / 12');
    choose('Elegir fotos de la galería', [imageFile('a.jpg'), imageFile('b.jpg')]);
    fireEvent.click(screen.getByRole('button', { name: 'Subir 2 fotos' }));
    expect(await screen.findByText('Solo cabe 1 foto más en la galería (máximo 12).')).toBeInTheDocument();
  });

  it('rejects files over 10 MB and non-images before calling the API', async () => {
    const fetchMock = mockFetch(galleryRoute(0));
    render(<GroupImagesPanel group={group() as never} onClose={() => {}} onChanged={() => {}} />);
    await screen.findByText('0 / 12');

    choose('Elegir imagen principal', [imageFile('cv.pdf', 'application/pdf')]);
    expect(screen.getByText(`«cv.pdf»: ${INVALID_IMAGE_MESSAGE}`)).toBeInTheDocument();
    expect(screen.queryByRole('button', { name: 'Subir imagen' })).not.toBeInTheDocument();

    choose('Elegir fotos de la galería', [
      imageFile('grande.jpg', 'image/jpeg', IMAGE_LIMITS.maxBytes + 1),
      imageFile('dibujo.svg', 'image/svg+xml'),
    ]);
    expect(screen.getByText(`«grande.jpg»: ${TOO_LARGE_MESSAGE}`)).toBeInTheDocument();
    expect(screen.getByText(`«dibujo.svg»: ${INVALID_IMAGE_MESSAGE}`)).toBeInTheDocument();
    expect(screen.queryByRole('button', { name: /^Subir/ })).not.toBeInTheDocument();

    expect(created).toEqual([]);
    expect(fetchMock.mock.calls.every(([, init]) => (init?.method ?? 'GET') === 'GET')).toBe(true);
  });

  it('revokes object URLs when a preview is removed, discarded or unmounted', async () => {
    mockFetch(galleryRoute(0));
    const { unmount } = render(<GroupImagesPanel group={group() as never} onClose={() => {}} onChanged={() => {}} />);
    await screen.findByText('0 / 12');

    choose('Elegir fotos de la galería', [imageFile('a.jpg'), imageFile('b.jpg')]);
    fireEvent.click(screen.getByRole('button', { name: 'Quitar a.jpg de la selección' }));
    expect(revoked).toEqual(['blob:preview-1']);

    choose('Elegir imagen principal', [imageFile('m1.jpg')]);
    choose('Elegir imagen principal', [imageFile('m2.jpg')]);
    expect(revoked).toContain('blob:preview-3');
    fireEvent.click(screen.getByRole('button', { name: 'Descartar' }));
    expect(revoked).toContain('blob:preview-4');

    unmount();
    expect(revoked).toContain('blob:preview-2');
    expect(new Set(revoked)).toEqual(new Set(created));
  });

  it('deletes a gallery photo after confirming', async () => {
    const fetchMock = mockFetch(
      galleryRoute(2),
      route('DELETE', /groups\/g1\/images\/i2$/, () => ok({ id: 'i2', deleted: true }))
    );
    render(<GroupImagesPanel group={group() as never} onClose={() => {}} onChanged={() => {}} />);
    fireEvent.click(await screen.findByRole('button', { name: 'Borrar foto 2' }));
    fireEvent.click(within(await screen.findByRole('alertdialog')).getByRole('button', { name: 'Borrar' }));
    expect(await screen.findByText('1 / 12')).toBeInTheDocument();
    expect(fetchMock.mock.calls.some(([u, init]) => init?.method === 'DELETE' && u === '/api/webadmin/groups/g1/images/i2')).toBe(
      true
    );
  });
});

describe('GroupsPage images', () => {
  beforeEach(() => {
    vi.restoreAllMocks();
    signIn();
  });

  afterEach(() => expectOnlyWebadminCalls());

  it('shows the main image thumbnail and opens the images panel', async () => {
    const fetchMock = mockFetch(
      route('GET', /^\/api\/webadmin\/groups\?/, () => ok(page([group({ mainImagePathBase: MAIN })]))),
      galleryRoute(1)
    );
    const { container } = render(<GroupsPage />);
    await screen.findByText('trail-vigo');
    expect(container.querySelector(`img[src="${imageUrl(MAIN, 'thumb')}"]`)).not.toBeNull();

    fireEvent.click(screen.getByRole('button', { name: 'Imágenes de Trail Vigo' }));
    expect(await screen.findByText('1 / 12')).toBeInTheDocument();
    await waitFor(() =>
      expect(fetchMock.mock.calls.map(([u]) => String(u))).toContain('/api/webadmin/groups/g1/images')
    );
  });
});

describe('group image helpers', () => {
  it('caps gallery slots by the remaining space and the per-request limit', () => {
    expect(gallerySlots(0, 12)).toBe(5);
    expect(gallerySlots(10, 12)).toBe(2);
    expect(gallerySlots(12, 12)).toBe(0);
  });

  it('accepts HEIC by extension when the browser gives no MIME type', () => {
    expect(pickGalleryFiles([imageFile('IMG_1.HEIC', '')], 5).accepted).toHaveLength(1);
    expect(pickGalleryFiles([imageFile('notas', '')], 5).errors).toHaveLength(1);
  });

  it('maps backend error codes to Spanish', () => {
    expect(imageErrorMessage(413, { field: 'image', code: 'too_large' }, 'x')).toBe('Alguna imagen pesa más de 10 MB.');
    expect(imageErrorMessage(400, { field: 'image', code: 'invalid_image' }, 'x')).toContain('no reconoce la imagen');
    expect(imageErrorMessage(409, { reason: 'image_limit', max: 12, remaining: 0 }, 'x')).toContain('está llena');
    expect(imageErrorMessage(500, undefined, 'Internal server error')).toBe('Internal server error');
  });
});
