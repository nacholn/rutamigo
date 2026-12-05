import { beforeEach, describe, expect, it, vi } from 'vitest';
import { query } from '@/lib/db';
import { GET as getCities } from '@/app/api/public/groups/cities/route';
import { GET as getMunicipalities } from '@/app/api/public/municipalities/route';
import { makeRequest, municipalityRow } from '../../helpers';

vi.mock('@/lib/db', () => ({ query: vi.fn() }));
const mockedQuery = vi.mocked(query);
const rows = (r: unknown[]) => ({ rows: r }) as never;

beforeEach(() => {
  vi.clearAllMocks();
  vi.spyOn(console, 'error').mockImplementation(() => {});
});

describe('GET /api/public/groups/cities', () => {
  it('lists towns with public groups and their counts', async () => {
    mockedQuery.mockResolvedValue(
      rows([{ id: '36057', slug: 'vigo', name: 'Vigo', province_code: '36', province_name: 'Pontevedra', latitude: '42.2406', longitude: '-8.7207', group_count: '3' }])
    );
    const res = await getCities();
    expect(res.status).toBe(200);
    expect((await res.json()).data).toEqual([
      {
        id: '36057',
        slug: 'vigo',
        name: 'Vigo',
        provinceCode: '36',
        provinceName: 'Pontevedra',
        latitude: 42.2406,
        longitude: -8.7207,
        groupCount: 3,
      },
    ]);
    const sql = String(mockedQuery.mock.calls[0][0]);
    expect(sql).toContain('g.is_active');
    expect(sql).toContain("g.visibility = 'public'");
  });

  it('answers 500 without leaking the error', async () => {
    mockedQuery.mockRejectedValue(new Error('boom'));
    const res = await getCities();
    expect(res.status).toBe(500);
    expect(JSON.stringify(await res.json())).not.toContain('boom');
  });
});

describe('GET /api/public/municipalities?slug=', () => {
  const call = (qs: string) => getMunicipalities(makeRequest(`/api/public/municipalities?${qs}`));

  it('looks a town up by slug, parameterized', async () => {
    mockedQuery.mockResolvedValue(rows([{ ...municipalityRow(), slug: 'vigo' }]));
    const res = await call('slug=vigo');
    expect(res.status).toBe(200);
    expect((await res.json()).data[0]).toMatchObject({ slug: 'vigo' });
    expect(mockedQuery.mock.calls[0][1]).toEqual(['vigo']);
  });

  it('answers an empty list for an unknown slug', async () => {
    mockedQuery.mockResolvedValue(rows([]));
    expect((await (await call('slug=nowhere')).json()).data).toEqual([]);
  });

  it('rejects a malformed slug', async () => {
    const res = await call('slug=Vigo%20Centro');
    expect(res.status).toBe(400);
    expect((await res.json()).details).toEqual({ field: 'slug' });
    expect(mockedQuery).not.toHaveBeenCalled();
  });
});
