import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { DELETED_USER_NAME } from '@rutamigo/config';
import { filenameFromDisposition, privateDownload } from '@/lib/api';
import {
  EXPORT_FALLBACK_FILENAME,
  deleteConfirmationMatches,
  displayName,
  downloadAccountExport,
  setFlashToast,
  takeFlashToast,
} from '@/lib/account';

const getSession = vi.fn();
const refreshSession = vi.fn();
vi.mock('@/lib/supabase', () => ({
  getSupabase: () => ({ auth: { getSession, refreshSession } }),
}));

const file = (body: string, disposition?: string) =>
  new Response(body, {
    status: 200,
    headers: {
      'Content-Type': 'application/json',
      ...(disposition ? { 'Content-Disposition': disposition } : {}),
    },
  });

beforeEach(() => {
  getSession.mockReset();
  refreshSession.mockReset();
  getSession.mockResolvedValue({ data: { session: { access_token: 'abc' } } });
});

afterEach(() => {
  vi.restoreAllMocks();
});

describe('filenameFromDisposition', () => {
  it('reads plain, quoted and RFC 5987 filenames', () => {
    expect(filenameFromDisposition('attachment; filename="rutamigo-data-2026-12-04.json"')).toBe('rutamigo-data-2026-12-04.json');
    expect(filenameFromDisposition('attachment; filename=data.json')).toBe('data.json');
    expect(filenameFromDisposition("attachment; filename*=UTF-8''mis%20datos.json")).toBe('mis datos.json');
    expect(filenameFromDisposition('attachment')).toBeNull();
    expect(filenameFromDisposition(null)).toBeNull();
  });
});

describe('privateDownload', () => {
  it('sends the token and returns the blob with its filename', async () => {
    const fetchMock = vi
      .spyOn(globalThis, 'fetch')
      .mockResolvedValue(file('{"exportVersion":1}', 'attachment; filename="export.json"'));
    const res = await privateDownload('/api/private/me/export');
    expect(new Headers(fetchMock.mock.calls[0][1]?.headers).get('Authorization')).toBe('Bearer abc');
    expect(res.ok).toBe(true);
    if (res.ok) {
      expect(res.filename).toBe('export.json');
      expect(await res.blob.text()).toBe('{"exportVersion":1}');
    }
  });

  it('parses error envelopes and reports a missing session', async () => {
    vi.spyOn(globalThis, 'fetch').mockResolvedValue(
      new Response(JSON.stringify({ success: false, error: 'Profile not found', details: { reason: 'no_profile' } }), {
        status: 404,
      })
    );
    expect(await privateDownload('/api/private/me/export')).toEqual({
      ok: false,
      error: 'Profile not found',
      status: 404,
      details: { reason: 'no_profile' },
    });
    getSession.mockResolvedValue({ data: { session: null } });
    expect(await privateDownload('/api/private/me/export')).toMatchObject({ ok: false, error: 'no_session' });
  });
});

describe('downloadAccountExport', () => {
  it('saves the blob through an object URL and a temporary download link', async () => {
    vi.spyOn(globalThis, 'fetch').mockResolvedValue(file('{}', 'attachment; filename="rutamigo-data.json"'));
    const createObjectURL = vi.fn(() => 'blob:export');
    const revokeObjectURL = vi.fn();
    Object.assign(URL, { createObjectURL, revokeObjectURL });
    const clicked: { href: string; download: string }[] = [];
    vi.spyOn(HTMLAnchorElement.prototype, 'click').mockImplementation(function (this: HTMLAnchorElement) {
      clicked.push({ href: this.getAttribute('href') ?? '', download: this.download });
    });

    expect(await downloadAccountExport()).toBe(true);
    expect(createObjectURL).toHaveBeenCalledWith(expect.any(Blob));
    expect(clicked).toEqual([{ href: 'blob:export', download: 'rutamigo-data.json' }]);
    // The temporary link is gone and the URL is revoked afterwards.
    expect(document.querySelector('a[download]')).toBeNull();
    await vi.waitFor(() => expect(revokeObjectURL).toHaveBeenCalledWith('blob:export'));
  });

  it('falls back to a default filename and returns false on errors', async () => {
    vi.spyOn(globalThis, 'fetch').mockResolvedValueOnce(file('{}'));
    Object.assign(URL, { createObjectURL: vi.fn(() => 'blob:x'), revokeObjectURL: vi.fn() });
    const names: string[] = [];
    vi.spyOn(HTMLAnchorElement.prototype, 'click').mockImplementation(function (this: HTMLAnchorElement) {
      names.push(this.download);
    });
    expect(await downloadAccountExport()).toBe(true);
    expect(names).toEqual([EXPORT_FALLBACK_FILENAME]);

    vi.spyOn(globalThis, 'fetch').mockResolvedValueOnce(new Response('{"success":false,"error":"x"}', { status: 500 }));
    expect(await downloadAccountExport()).toBe(false);
  });
});

describe('account helpers', () => {
  it('matches the confirmation word exactly (case sensitive)', () => {
    expect(deleteConfirmationMatches('DELETE')).toBe(true);
    expect(deleteConfirmationMatches(' DELETE ')).toBe(true);
    expect(deleteConfirmationMatches('delete')).toBe(false);
    expect(deleteConfirmationMatches('ELIMINAR')).toBe(false);
  });

  it('translates the stored name of deleted people only', () => {
    const t = (key: 'deletedUser') => (key === 'deletedUser' ? 'Usuario eliminado' : key);
    expect(displayName(DELETED_USER_NAME, t)).toBe('Usuario eliminado');
    expect(displayName('Ana García', t)).toBe('Ana García');
  });

  it('keeps a flash toast for exactly one read', () => {
    expect(takeFlashToast()).toBeNull();
    setFlashToast('accountDeleted');
    expect(takeFlashToast()).toBe('accountDeleted');
    expect(takeFlashToast()).toBeNull();
  });
});
