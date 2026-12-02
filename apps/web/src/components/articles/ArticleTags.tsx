import { useTranslations } from 'next-intl';
import type { ArticleCategory, SportSlug } from '@rutamigo/config';
import { SportBadge, cn } from '@rutamigo/ui';

/**
 * Category and sports of a news item: the category as text, each sport as its coloured badge.
 * No sports = a general item, so only the category shows.
 */
export function ArticleTags({
  category,
  sports,
  className,
}: {
  category: ArticleCategory;
  sports: SportSlug[];
  className?: string;
}) {
  const t = useTranslations('articles');
  const sportsT = useTranslations('sports');
  return (
    <p className={cn('flex flex-wrap items-center gap-2', className)} data-testid="article-tags">
      <span className="text-xs font-bold uppercase tracking-wide text-primary">
        {t(`categories.${category}`)}
      </span>
      {sports.map((sport) => (
        <SportBadge key={sport} sport={sport}>
          {sportsT(`${sport}.name`)}
        </SportBadge>
      ))}
    </p>
  );
}
