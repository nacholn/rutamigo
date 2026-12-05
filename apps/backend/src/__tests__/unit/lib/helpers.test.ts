import { describe, expect, it } from 'vitest';
import { parsePagination } from '@/lib/pagination';
import { resolveAllowedOrigin } from '@/lib/cors';
import { isSupportedLocale, isUuid, isValidEmail, isValidPhone } from '@/lib/validation';
import { fail, ok, readJson } from '@/lib/api-response';

describe('parsePagination', () => {
  const parse = (qs: string) => parsePagination(new URLSearchParams(qs));

  it('uses the defaults when params are missing or invalid', () => {
    expect(parse('')).toEqual({ limit: 20, offset: 0 });
    expect(parse('limit=abc&offset=-3')).toEqual({ limit: 20, offset: 0 });
  });

  it('clamps the limit to the maximum', () => {
    expect(parse('limit=5000&offset=40')).toEqual({ limit: 100, offset: 40 });
  });
});

describe('validation', () => {
  it('validates emails, phones, locales and uuids', () => {
    expect(isValidEmail('ana@example.com')).toBe(true);
    expect(isValidEmail('ana@')).toBe(false);
    expect(isValidPhone('+34 600 000 000')).toBe(true);
    expect(isValidPhone('call me')).toBe(false);
    expect(isSupportedLocale('fr')).toBe(true);
    expect(isSupportedLocale('de')).toBe(false);
    expect(isUuid('11111111-1111-4111-8111-111111111111')).toBe(true);
    expect(isUuid('1; DROP TABLE profiles')).toBe(false);
  });
});

describe('resolveAllowedOrigin', () => {
  const list = ['http://localhost:3000'];

  it('allows listed origins and rejects others', () => {
    expect(resolveAllowedOrigin('http://localhost:3000', list)).toBe('http://localhost:3000');
    expect(resolveAllowedOrigin('https://evil.com', list)).toBeNull();
    expect(resolveAllowedOrigin(null, list)).toBeNull();
  });

  it('allows https subdomains of the production domain only', () => {
    expect(resolveAllowedOrigin('https://admin.rutamigo.com', list, 'rutamigo.com')).toBe(
      'https://admin.rutamigo.com'
    );
    expect(resolveAllowedOrigin('http://admin.rutamigo.com', list, 'rutamigo.com')).toBeNull();
    expect(resolveAllowedOrigin('https://rutamigo.com.evil.io', list, 'rutamigo.com')).toBeNull();
  });

  it('allows everything with a wildcard', () => {
    expect(resolveAllowedOrigin('https://x.y', ['*'])).toBe('*');
  });

  it('always allows the native app WebView origins, and only those', () => {
    expect(resolveAllowedOrigin('https://localhost', list)).toBe('https://localhost');
    expect(resolveAllowedOrigin('capacitor://localhost', list)).toBe('capacitor://localhost');
    expect(resolveAllowedOrigin('http://localhost', list)).toBeNull();
    expect(resolveAllowedOrigin('https://localhost:8443', list)).toBeNull();
  });
});

describe('api-response', () => {
  it('builds the success and error envelopes', async () => {
    expect(await ok({ a: 1 }, 201).json()).toEqual({ success: true, data: { a: 1 } });
    const res = fail('Nope', 400, { field: 'x' });
    expect(res.status).toBe(400);
    expect(await res.json()).toEqual({ success: false, error: 'Nope', details: { field: 'x' } });
  });

  it('readJson returns null for malformed or non-object bodies', async () => {
    expect(await readJson(new Request('http://x', { method: 'POST', body: '{bad' }))).toBeNull();
    expect(await readJson(new Request('http://x', { method: 'POST', body: '[1]' }))).toBeNull();
    expect(await readJson(new Request('http://x', { method: 'POST', body: '{"a":1}' }))).toEqual({
      a: 1,
    });
  });
});
