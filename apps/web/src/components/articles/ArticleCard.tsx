import Link from 'next/link';
import { useTranslations } from 'next-intl';
import { Newspaper } from 'lucide-react';
import { articlePath, type ArticleSummary } from '@rutamigo/config';
import { cn } from '@rutamigo/ui';
import { ResponsiveImage } from '@/components/images/ResponsiveImage';
import { formatArticleDate } from '@/lib/articles-api';
import { ArticleTags } from './ArticleTags';

/**
 * One article in a list: cover (or the news icon), title, summary, date and reading time.
 * The whole card is one link; `headingLevel` keeps the outline right where it is used.
 * `compact` = small horizontal row (private home rail).
 */
export function ArticleCard({
  article,
  headingLevel = 'h2',
  compact = false,
  className,
}: {
  article: ArticleSummary;
  headingLevel?: 'h2' | 'h3';
  compact?: boolean;
  className?: string;
}) {
  const t = useTranslations('articles');
  const Heading = headingLevel;
  const href = articlePath(article.locale, article.type, article.slug);
  const date = (
    <time dateTime={article.publishedAt}>
      {formatArticleDate(article.publishedAt, article.locale)}
    </time>
  );

  if (compact) {
    return (
      <article
        className={cn(
          'group relative flex items-center gap-3 rounded-md px-1 py-1.5 hover:bg-muted',
          className
        )}
      >
        {article.coverImage ? (
          <ResponsiveImage
            pathBase={article.coverImage}
            alt=""
            size="thumb"
            sizes="64px"
            className="size-14 shrink-0 rounded-md"
          />
        ) : (
          <span
            aria-hidden="true"
            className="flex size-14 shrink-0 items-center justify-center rounded-md bg-primary-soft"
          >
            <Newspaper className="size-6 text-primary" />
          </span>
        )}
        <span className="min-w-0">
          <Heading className="line-clamp-2 text-sm font-bold leading-snug">
            <Link
              href={href}
              className="after:absolute after:inset-0 after:content-[''] group-hover:text-primary"
            >
              {article.title}
            </Link>
          </Heading>
          <span className="block text-xs text-muted-foreground">{date}</span>
        </span>
      </article>
    );
  }

  return (
    <article
      className={cn(
        'group relative flex flex-col overflow-hidden rounded-2xl border border-border bg-card shadow-card transition-colors hover:border-primary',
        className
      )}
    >
      {article.coverImage ? (
        <ResponsiveImage
          pathBase={article.coverImage}
          alt={article.coverAlt ?? ''}
          sizes="(max-width: 640px) 100vw, 400px"
          className="aspect-[16/9] w-full"
        />
      ) : (
        <div
          aria-hidden="true"
          className="flex aspect-[16/9] w-full items-center justify-center bg-gradient-route"
        >
          <Newspaper className="size-12 text-paper" />
        </div>
      )}
      <div className="flex flex-1 flex-col gap-2 p-5">
        {/* Older cached API answers may lack the classification. */}
        {article.category && (
          <ArticleTags category={article.category} sports={article.sports ?? []} />
        )}
        <Heading className="font-heading text-lg font-bold leading-snug">
          {/* The link covers the card (after:absolute) so the whole card is clickable. */}
          <Link
            href={href}
            className="after:absolute after:inset-0 after:content-[''] group-hover:text-primary"
          >
            {article.title}
          </Link>
        </Heading>
        {article.excerpt && <p className="text-muted-foreground">{article.excerpt}</p>}
        <p className="mt-auto pt-2 text-sm text-muted-foreground">
          {date}
          {' · '}
          {t('readingTime', { count: article.readingMinutes })}
        </p>
      </div>
    </article>
  );
}
