import { readdirSync, readFileSync } from 'fs';
import { join } from 'path';
import { describe, expect, it } from 'vitest';
import { ARTICLE_IMPORT_LIMITS, isArticleCategory, isSportSlug } from '@rutamigo/config';
import { checkBundle, isAllowedImageUrl } from '@/lib/article-import';

/**
 * The news files in the repo (data/news-import/*.json) are imported from the webadmin in every
 * environment: they must pass the same checks as the import endpoint, so a bad file fails here
 * and not in front of an admin.
 */
const DIR = join(__dirname, '../../../../../../data/news-import');
const files = readdirSync(DIR).filter((name) => name.endsWith('.json'));

describe('news import files', () => {
  it('there is at least one file', () => {
    expect(files.length).toBeGreaterThan(0);
  });

  describe.each(files)('%s', (name) => {
    const bundle = JSON.parse(readFileSync(join(DIR, name), 'utf8')) as {
      version: number;
      items: {
        status?: string;
        category?: string;
        sports?: string[];
        cover?: { url: string; credit: string } | null;
        translations: { locale: string; bodyMd: string }[];
      }[];
    };

    it('passes the import validation, item by item', () => {
      const check = checkBundle(bundle as unknown as Record<string, unknown>);
      expect(check.ok).toBe(true);
      if (!check.ok) return;
      const rejected = check.items.filter((item) => !('value' in item));
      expect(rejected).toEqual([]);
    });

    it('stays within the limits and imports drafts only', () => {
      expect(bundle.version).toBe(1);
      expect(bundle.items.length).toBeLessThanOrEqual(ARTICLE_IMPORT_LIMITS.maxItems);
      for (const item of bundle.items) {
        expect(item.status).toBe('draft');
        expect(isArticleCategory(item.category)).toBe(true);
        expect(item.sports?.every((sport) => isSportSlug(sport))).toBe(true);
      }
    });

    it('has every item in Spanish and English, with its source linked', () => {
      for (const item of bundle.items) {
        expect(item.translations.map((t) => t.locale).sort()).toEqual(['en', 'es']);
        for (const t of item.translations) {
          expect(t.bodyMd).toMatch(t.locale === 'es' ? /Fuente: \[.+\]\(https:\/\// : /Source: \[.+\]\(https:\/\//);
        }
      }
    });

    it('takes covers only from allowed hosts and credits each one', () => {
      for (const item of bundle.items.filter((i) => i.cover)) {
        expect(isAllowedImageUrl(item.cover!.url)).toBe(true);
        expect(item.cover!.credit).toMatch(/ · Wikimedia Commons$/);
      }
    });
  });
});
