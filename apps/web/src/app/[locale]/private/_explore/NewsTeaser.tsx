'use client';

import { useCallback, useEffect, useRef, useState } from 'react';
import { Newspaper } from 'lucide-react';
import { useLocale, useTranslations } from 'next-intl';
import { articlePath, isArticleLocale, type ArticleSummary, type PaginatedData } from '@rutamigo/config';
import { ArticleCard } from '@/components/articles/ArticleCard';
import { ExploreError, ExploreSection } from '@/components/explore/ExploreSection';
import { ListSkeleton } from '@/components/ui/ListGrid';
import { privateApi } from '@/lib/api';

type TeaserState = { status: 'loading' } | { status: 'error' } | { status: 'ready'; items: ArticleSummary[] };

/** How many news the private home shows. */
export const NEWS_TEASER_LIMIT = 3;

/**
 * «Novedades» in the private home: the latest published news marked "show in Novedades", in
 * the reader's language. Hidden when there are none (nothing to announce is not an empty state).
 */
export function NewsTeaser() {
  const t = useTranslations('articles.teaser');
  const rawLocale = useLocale();
  const locale = isArticleLocale(rawLocale) ? rawLocale : 'es';
  const [state, setState] = useState<TeaserState>({ status: 'loading' });
  const requestId = useRef(0);

  const load = useCallback(async () => {
    const id = ++requestId.current;
    setState({ status: 'loading' });
    const res = await privateApi<PaginatedData<ArticleSummary>>(
      `/api/private/articles?locale=${locale}&limit=${NEWS_TEASER_LIMIT}`
    );
    if (id !== requestId.current) return;
    setState(res.ok && res.data ? { status: 'ready', items: res.data.items } : { status: 'error' });
  }, [locale]);

  useEffect(() => {
    void load();
  }, [load]);

  if (state.status === 'ready' && state.items.length === 0) return null;

  return (
    <ExploreSection
      id="news"
      icon={<Newspaper />}
      title={t('title')}
      seeAll={{ href: articlePath(locale, 'news'), label: t('seeAll') }}
    >
      {state.status === 'loading' ? (
        <ListSkeleton count={2} />
      ) : state.status === 'error' ? (
        <ExploreError onRetry={() => void load()} />
      ) : (
        <ul className="space-y-1" data-testid="news-teaser">
          {state.items.map((article) => (
            <li key={article.id}>
              <ArticleCard article={article} headingLevel="h3" compact />
            </li>
          ))}
        </ul>
      )}
    </ExploreSection>
  );
}
