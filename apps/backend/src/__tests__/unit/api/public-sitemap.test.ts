import { beforeEach, describe, expect, it, vi } from 'vitest';
import { GET } from '@/app/api/public/sitemap/route';
import { query } from '@/lib/db';

vi.mock('@/lib/db', () => ({ query: vi.fn() }));

const mockedQuery = vi.mocked(query);
const rows = (r: unknown[]) => ({ rows: r, rowCount: r.length }) as never;
const NOW = new Date('2026-12-01T10:00:00.000Z');

beforeEach(() => {
  mockedQuery.mockReset();
  vi.spyOn(console, 'error').mockImplementation(() => undefined);
});

describe('GET /api/public/sitemap', () => {
  it('lists upcoming public meetups, public groups and published routes', async () => {
    const seen: string[] = [];
    mockedQuery.mockImplementation((async (sql: string, params: unknown[]) => {
      seen.push(sql);
      expect(params).toEqual([10_000]);
      if (/FROM meetups m/.test(sql)) return rows([{ slug: 'quedada-sierra', updated_at: NOW }]);
      if (/FROM groups g/.test(sql)) return rows([{ slug: 'trail-madrid', updated_at: NOW.toISOString() }]);
      return rows([{ slug: 'pena-lara', updated_at: NOW }]);
    }) as never);

    const res = await GET();
    expect(res.status).toBe(200);
    expect(res.headers.get('Cache-Control')).toContain('3600');
    const { data } = await res.json();
    const entry = (slug: string) => [{ slug, updatedAt: NOW.toISOString() }];
    expect(data).toEqual({ meetups: entry('quedada-sierra'), groups: entry('trail-madrid'), routes: entry('pena-lara') });

    const [meetups, groups, routes] = seen;
    expect(meetups).toContain("m.visibility = 'public'");
    expect(meetups).toContain("g.is_active AND g.visibility = 'public'");
    expect(meetups).toMatch(/m\.status = 'scheduled' AND m\.starts_at > now\(\)/);
    expect(groups).toContain("g.is_active AND g.visibility = 'public'");
    expect(routes).toContain('r.is_published AND r.deleted_at IS NULL');
  });

  it('answers 500 without leaking the error', async () => {
    mockedQuery.mockRejectedValue(new Error('relation "meetups" does not exist'));
    const res = await GET();
    expect(res.status).toBe(500);
    expect(JSON.stringify(await res.json())).not.toContain('relation');
  });
});
