import { afterEach, describe, expect, it, vi } from 'vitest';
import { createTranslator } from 'next-intl';
import type { PublicGroupDetail, PublicMeetupDetail, PublicRouteDetail } from '@rutamigo/config';
import es from '@/messages/es.json';
import en from '@/messages/en.json';
import { clip, detailMetadata, formatMeetupWhen, groupMeta, meetupMeta, routeMeta, type Translate } from '@/lib/seo-detail';
import { getPublicMeetupForSeo, getPublicSitemap } from '@/lib/seo-api';
import { groupLd, meetupEventLd } from '@/lib/structured-data';
import { APP_URL } from '@/lib/seo';
import sitemap from '@/app/sitemap';

const tEs = createTranslator({ locale: 'es', messages: es }) as unknown as Translate;
const tEn = createTranslator({ locale: 'en', messages: en }) as unknown as Translate;

const town = { id: '28045', name: 'Cercedilla', provinceName: 'Madrid' };

// Only the fields the SEO helpers read; the rest of the DTO is irrelevant here.
const meetup = (overrides: Partial<PublicMeetupDetail> = {}) =>
  ({
    id: 'aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaaaa',
    slug: 'trail-por-la-fuenfria',
    sport: 'trail',
    title: 'Trail por la Fuenfría',
    startsAt: '2026-12-12T08:00:00.000Z',
    timezone: 'Europe/Madrid',
    municipality: town,
    level: 'intermediate',
    distanceKm: 14.5,
    description: null,
    status: 'scheduled',
    ...overrides,
  }) as PublicMeetupDetail;

const group = (overrides: Partial<PublicGroupDetail> = {}) =>
  ({
    slug: 'corredores-sierra',
    name: 'Corredores de la Sierra',
    sports: [
      { sport: 'running', levels: [], disciplines: [], isPrimary: true },
      { sport: 'trail', levels: [], disciplines: [], isPrimary: false },
    ],
    municipality: town,
    description: null,
    counts: { members: 23 },
    ...overrides,
  }) as PublicGroupDetail;

const route = (overrides: Partial<PublicRouteDetail> = {}) =>
  ({
    slug: 'pena-lara',
    title: 'Subida a Peñalara',
    municipality: town,
    sports: [{ sport: 'trekking', estimatedMinutes: 240, estimateIsManual: false }],
    distanceKm: 11.2,
    elevationGainM: 640.4,
    description: null,
    ...overrides,
  }) as PublicRouteDetail;

afterEach(() => {
  vi.unstubAllGlobals();
});

describe('clip', () => {
  it('keeps short text and cuts long text at a word with an ellipsis', () => {
    expect(clip('  Hola   mundo ')).toBe('Hola mundo');
    const long = clip('palabra '.repeat(40));
    expect(long.length).toBeLessThanOrEqual(155);
    expect(long.endsWith('palabra…')).toBe(true);
  });
});

describe('detail titles and descriptions', () => {
  it('describes a meetup with its sport, local date and time, town, level and distance', () => {
    // 08:00 UTC is 09:00 in Madrid in winter: the meetup's own time zone, not the server's.
    expect(formatMeetupWhen('2026-12-12T08:00:00.000Z', 'Europe/Madrid', 'es')).toMatch(/9:00/);
    const meta = meetupMeta(meetup(), 'es', tEs);
    expect(meta.title).toBe('Trail por la Fuenfría · Trail en Cercedilla');
    expect(meta.description).toMatch(/^Trail el sáb.* 12 dic.*9:00 en Cercedilla · Intermedio · 14,5 km$/);
    expect(meetupMeta(meetup({ description: 'Subimos por la calzada romana.' }), 'en', tEn).description).toMatch(
      /in Cercedilla · Intermediate · 14.5 km\. Subimos por la calzada romana\.$/
    );
  });

  it('describes a group by its sports and town, or by its own text', () => {
    expect(groupMeta(group(), 'es', tEs)).toEqual({
      title: 'Corredores de la Sierra',
      description: 'Grupo de Running y Trail en Cercedilla · 23 miembros',
    });
    expect(groupMeta(group({ municipality: null, description: 'Salimos los martes.' }), 'en', tEn).description).toBe(
      'Running and Trail group. Salimos los martes.'
    );
  });

  it('puts the distance in a route title and the elevation gain in its description', () => {
    expect(routeMeta(route(), 'es', tEs)).toEqual({
      title: 'Subida a Peñalara · 11,2 km en Cercedilla',
      description: 'Ruta de Trekking desde Cercedilla · 11,2 km · 640 m de desnivel',
    });
    expect(routeMeta(route({ distanceKm: null }), 'en', tEn).title).toBe('Subida a Peñalara in Cercedilla');
  });
});

describe('detailMetadata', () => {
  it('points the canonical at the slug, lists every web locale and adds the card image', () => {
    const meta = detailMetadata({
      locale: 'en',
      section: 'meetups',
      slug: 'trail-por-la-fuenfria',
      title: 'T',
      description: 'D',
      image: `${APP_URL}/uploads/images/x_1440.webp`,
    });
    expect(meta.alternates?.canonical).toBe(`${APP_URL}/en/meetups/trail-por-la-fuenfria`);
    expect(meta.alternates?.languages).toEqual({
      es: `${APP_URL}/es/citas/trail-por-la-fuenfria`,
      en: `${APP_URL}/en/meetups/trail-por-la-fuenfria`,
      'x-default': `${APP_URL}/es/citas/trail-por-la-fuenfria`,
    });
    expect(meta.twitter).toMatchObject({ card: 'summary_large_image' });
    expect(meta.robots).toBeUndefined();
  });

  it('keeps a cancelled meetup out of the index', () => {
    const meta = detailMetadata({ locale: 'es', section: 'meetups', slug: 's', title: 'T', description: 'D', noindex: true });
    expect(meta.robots).toEqual({ index: false, follow: true });
    expect(meta.twitter).toMatchObject({ card: 'summary' });
  });
});

describe('JSON-LD', () => {
  it('builds a SportsEvent with end time, place, coordinates and the group as organiser', () => {
    const input = {
      name: 'Trail por la Fuenfría',
      description: 'D',
      path: '/es/meetups/trail-por-la-fuenfria',
      startDate: '2026-12-12T08:00:00.000Z',
      durationMinutes: 90,
      cancelled: false,
      sport: 'Trail',
      town,
      meetingPoint: 'Estación de Cercedilla',
      latitude: 40.74,
      longitude: -4.05,
      organizer: { name: 'Corredores de la Sierra', path: '/es/groups/corredores-sierra' },
    };
    const ld = meetupEventLd(input);
    expect(ld).toMatchObject({
      '@type': 'SportsEvent',
      endDate: '2026-12-12T09:30:00.000Z',
      eventStatus: 'https://schema.org/EventScheduled',
      location: {
        name: 'Estación de Cercedilla',
        address: { addressLocality: 'Cercedilla', addressRegion: 'Madrid', addressCountry: 'ES' },
        geo: { latitude: 40.74, longitude: -4.05 },
      },
      organizer: { '@type': 'SportsOrganization', url: `${APP_URL}/es/groups/corredores-sierra` },
    });
    const cancelled = meetupEventLd({ ...input, durationMinutes: null, cancelled: true, organizer: null });
    expect(cancelled.eventStatus).toBe('https://schema.org/EventCancelled');
    expect(cancelled).not.toHaveProperty('endDate');
    expect(cancelled).not.toHaveProperty('organizer');
  });

  it('builds a SportsOrganization with only the links it has', () => {
    const ld = groupLd({ name: 'G', path: '/es/groups/g', sports: ['Running'], town: null, sameAs: [null, 'https://instagram.com/g'] });
    expect(ld).toMatchObject({ '@type': 'SportsOrganization', sameAs: ['https://instagram.com/g'] });
    expect(ld).not.toHaveProperty('address');
  });
});

describe('server reads', () => {
  const answer = (status: number, body: unknown) =>
    vi.stubGlobal('fetch', vi.fn().mockResolvedValue(new Response(JSON.stringify(body), { status })));

  it('tells a missing page from a backend that could not be asked', async () => {
    answer(404, { success: false, error: 'Not found' });
    expect(await getPublicMeetupForSeo('no-existe')).toEqual({ kind: 'missing' });
    answer(500, { success: false, error: 'x' });
    expect(await getPublicMeetupForSeo('no-existe')).toEqual({ kind: 'unavailable' });
    vi.stubGlobal('fetch', vi.fn().mockRejectedValue(new Error('offline')));
    expect(await getPublicMeetupForSeo('no-existe')).toEqual({ kind: 'unavailable' });
    expect(await getPublicSitemap()).toEqual({ meetups: [], groups: [], routes: [] });
  });

  it('lists meetups, groups and routes in the sitemap in every web locale', async () => {
    const updatedAt = '2026-12-01T10:00:00.000Z';
    vi.stubGlobal(
      'fetch',
      vi.fn(async (url: string) => {
        const data = url.endsWith('/api/public/sitemap')
          ? { meetups: [{ slug: 'quedada', updatedAt }], groups: [{ slug: 'grupo', updatedAt }], routes: [{ slug: 'ruta', updatedAt }] }
          : [];
        return new Response(JSON.stringify({ success: true, data }));
      })
    );
    const entries = await sitemap();
    const meetupEntry = entries.find((e) => e.url === `${APP_URL}/en/meetups/quedada`);
    expect(meetupEntry).toMatchObject({
      lastModified: updatedAt,
      changeFrequency: 'daily',
      alternates: { languages: { es: `${APP_URL}/es/citas/quedada`, 'x-default': `${APP_URL}/es/citas/quedada` } },
    });
    for (const path of ['/es/citas/quedada', '/es/grupos/grupo', '/en/groups/grupo', '/es/routes/ruta', '/en/routes/ruta', '/es/grupos', '/en/meetups']) {
      expect(entries.some((e) => e.url === `${APP_URL}${path}`)).toBe(true);
    }
    expect(entries.some((e) => e.url.includes('/fr/'))).toBe(false);
  });
});
