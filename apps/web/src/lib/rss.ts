import { articlePath, type ArticleLocale, type ArticleSummary } from '@rutamigo/config';
import { APP_URL } from './seo';

const xml = (text: string) =>
  text
    .replace(/&/g, '&amp;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;')
    .replace(/"/g, '&quot;')
    .replace(/'/g, '&apos;');

/** RSS 2.0 document of published articles (newest first, as given). */
export function buildRss({
  locale,
  title,
  description,
  items,
  categoryNames = {},
}: {
  locale: ArticleLocale;
  title: string;
  description: string;
  items: ArticleSummary[];
  /** Translated names of categories and sports, for `<category>`. */
  categoryNames?: Record<string, string>;
}): string {
  const home = `${APP_URL}/${locale}`;
  const self = `${APP_URL}/${locale}/feed.xml`;
  const entries = items
    .map((item) => {
      const url = `${APP_URL}${articlePath(item.locale, item.type, item.slug)}`;
      const categories = [item.category as string | undefined, ...(item.sports ?? [])]
        .filter((key): key is string => Boolean(key))
        .map((key) => `\n      <category>${xml(categoryNames[key] ?? key)}</category>`)
        .join('');
      return `    <item>
      <title>${xml(item.title)}</title>
      <link>${xml(url)}</link>
      <guid isPermaLink="true">${xml(url)}</guid>
      <pubDate>${new Date(item.publishedAt).toUTCString()}</pubDate>
      <description>${xml(item.excerpt)}</description>${categories}
    </item>`;
    })
    .join('\n');
  return `<?xml version="1.0" encoding="UTF-8"?>
<rss version="2.0" xmlns:atom="http://www.w3.org/2005/Atom">
  <channel>
    <title>${xml(title)}</title>
    <link>${xml(home)}</link>
    <description>${xml(description)}</description>
    <language>${locale}</language>
    <atom:link href="${xml(self)}" rel="self" type="application/rss+xml" />
${entries}
  </channel>
</rss>
`;
}
