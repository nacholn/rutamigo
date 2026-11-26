import { beforeEach, describe, expect, it, vi } from 'vitest';
import { query } from '@/lib/db';
import { GET as getHealth } from '@/app/api/public/health/route';
import { GET as getSports } from '@/app/api/public/sports/route';
import { GET as getMunicipalities } from '@/app/api/public/municipalities/route';
import { makeRequest, municipalityRow } from '../../helpers';

vi.mock('@/lib/db', () => ({ query: vi.fn() }));
const mockedQuery = vi.mocked(query);

const rows = (r: unknown[]) => ({ rows: r }) as never;

beforeEach(() => {
  vi.clearAllMocks();
  vi.spyOn(console, 'error').mockImplementation(() => {});
});

describe('GET /api/public/health', () => {
  it('answers ok when the database responds', async () => {
    mockedQuery.mockResolvedValue(rows([{ '?column?': 1 }]));
    const res = await getHealth();
    expect(res.status).toBe(200);
    expect((await res.json()).data).toMatchObject({ status: 'ok', database: 'up' });
  });

  it('answers 503 when the database is down', async () => {
    mockedQuery.mockRejectedValue(new Error('down'));
    const res = await getHealth();
    expect(res.status).toBe(503);
  });
});

describe('GET /api/public/sports', () => {
  it('maps rows to camelCase and only asks for active sports', async () => {
    mockedQuery.mockResolvedValue(
      rows([
        {
          slug: 'trail',
          name: { es: 'Trail running' },
          color: '#19C37D',
          icon: 'mountain',
          primary_metric: 'pace',
          display_order: 1,
          is_active: true,
          disciplines: [{ slug: 'ultra', name: { es: 'Ultra trail' }, display_order: 2 }],
        },
      ])
    );
    const res = await getSports();
    const body = await res.json();
    expect(body.data[0]).toMatchObject({
      slug: 'trail',
      primaryMetric: 'pace',
      disciplines: [{ slug: 'ultra', displayOrder: 2 }],
    });
    expect(mockedQuery.mock.calls[0][1]).toEqual([false]);
  });
});

describe('GET /api/public/municipalities', () => {
  const call = (qs: string) => getMunicipalities(makeRequest(`/api/public/municipalities?${qs}`));

  it('searches by normalised name, never passing raw input into the SQL text', async () => {
    mockedQuery.mockResolvedValue(rows([municipalityRow()]));
    const res = await call('search=VÍGO%25');
    expect(res.status).toBe(200);
    expect((await res.json()).data[0]).toMatchObject({ id: '36057', latitude: 42.231356 });
    const [sql, params] = mockedQuery.mock.calls[0];
    expect(sql).not.toContain('vigo');
    expect(params).toEqual(['vigo', '%vigo%', 'vigo%', 10, null]);
  });

  it('filters by province and caps the limit', async () => {
    mockedQuery.mockResolvedValue(rows([]));
    await call('search=vigo&province=36&limit=500');
    expect(mockedQuery.mock.calls[0][1]).toEqual(['vigo', '%vigo%', 'vigo%', 20, '36']);
  });

  it('rejects too-short searches and bad provinces', async () => {
    expect((await call('search=v')).status).toBe(400);
    expect((await call('search=vigo&province=99')).status).toBe(400);
    expect(mockedQuery).not.toHaveBeenCalled();
  });

  it('looks a municipality up by INE code', async () => {
    mockedQuery.mockResolvedValue(rows([municipalityRow()]));
    const res = await call('id=36057');
    expect((await res.json()).data).toHaveLength(1);
    expect((await call('id=abc')).status).toBe(400);
  });

  it('returns the nearest towns within the radius', async () => {
    mockedQuery.mockResolvedValue(
      rows([
        municipalityRow({ id: '36038', name: 'Pontevedra', latitude: '42.431', longitude: '-8.6444' }),
        municipalityRow(),
      ])
    );
    const res = await call('lat=42.2314&lng=-8.7124&radius=30');
    const data = (await res.json()).data;
    expect(data.map((m: { id: string }) => m.id)).toEqual(['36057', '36038']);
    expect(data[0].distanceKm).toBeLessThan(1);
  });

  it('validates coordinates and radius', async () => {
    expect((await call('lat=200&lng=0')).status).toBe(400);
    expect((await call('lat=42&lng=-8&radius=500')).status).toBe(400);
  });
});
