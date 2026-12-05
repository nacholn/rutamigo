import { describe, expect, it, vi } from 'vitest';
import {
  RESERVED_ARTICLE_SLUGS,
  articleLandingPath,
  isReservedArticleSlug,
  parseArticleLanding,
  publicAlternates,
  publicPath,
} from '@rutamigo/config';

vi.mock('@/lib/db', () => ({ query: vi.fn(), withTransaction: vi.fn() }));

import { parseArticleInput } from '@/lib/articles';
import { RESERVED_GROUP_SLUGS } from '@/lib/groups';

describe('public paths', () => {
  it('translates the public sections', () => {
    expect(publicPath('es', 'groups')).toBe('/es/grupos');
    expect(publicPath('en', 'groups', 'trail-vigo')).toBe('/en/groups/trail-vigo');
    expect(publicPath('es', 'meetups', 'abc')).toBe('/es/citas/abc');
    expect(publicPath('es', 'cities', 'vigo')).toBe('/es/grupos/ciudades/vigo');
    expect(publicPath('fr', 'cities')).toBe('/fr/groups/cities');
    expect(publicAlternates('meetups')).toEqual({ es: '/es/citas', en: '/en/meetups' });
  });

  it('reserves the city directory words as group slugs', () => {
    expect(RESERVED_GROUP_SLUGS.has('ciudades')).toBe(true);
    expect(RESERVED_GROUP_SLUGS.has('cities')).toBe(true);
  });
});

describe('news landings', () => {
  it('parses category and sport segments per language', () => {
    expect(parseArticleLanding('es', 'competiciones')).toEqual({ kind: 'category', value: 'competition' });
    expect(parseArticleLanding('en', 'races')).toEqual({ kind: 'category', value: 'competition' });
    expect(parseArticleLanding('es', 'ciclismo')).toEqual({ kind: 'sport', value: 'cycling' });
    expect(parseArticleLanding('en', 'hiking')).toEqual({ kind: 'sport', value: 'trekking' });
    expect(parseArticleLanding('en', 'competiciones')).toBeNull();
    expect(parseArticleLanding('es', 'mi-quedada')).toBeNull();
    expect(articleLandingPath('en', 'news', { kind: 'sport', value: 'trekking' })).toBe('/en/news/hiking');
  });

  it('reserves every landing word as an article slug', () => {
    for (const word of ['competiciones', 'races', 'eventos', 'running', 'trail', 'hiking', 'ciclismo', 'latest']) {
      expect(isReservedArticleSlug(word)).toBe(true);
    }
    expect(RESERVED_ARTICLE_SLUGS.size).toBe(14);
  });

  it('refuses an article whose slug is a landing word', () => {
    const result = parseArticleInput(
      { type: 'news', translations: [{ locale: 'es', title: 'Running', slug: 'running' }] },
      true
    );
    expect(result).toMatchObject({ ok: false, field: 'translations.0.slug' });
  });
});
