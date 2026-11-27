'use client';

import Link from 'next/link';
import { ArrowRight, Lightbulb, MapPin } from 'lucide-react';
import { useFormatter, useLocale, useTranslations } from 'next-intl';
import { MAX_PENDING_GROUP_SUGGESTIONS, type GroupSuggestion } from '@rutamigo/config';
import { SportBadge } from '@rutamigo/ui';
import { StatusPill } from '@/components/groups/GroupCard';
import { DetailSubheader } from '@/components/ui/DetailSubheader';
import { ListEmptyState, ListErrorState, ListGrid, ListSkeleton } from '@/components/ui/ListGrid';
import { buttonClass } from '@/components/ui/form';
import { usePagedList } from '@/hooks/usePagedList';
import { privateGroupPath } from '@/lib/groups';
import { SuggestGroupLink } from '@/components/groups/SuggestGroupLink';

const NO_PARAMS = {};

/** My group suggestions (newest first) with their review status and the admin's note. */
export function SuggestionsView() {
  const t = useTranslations('groups.suggestions');
  const locale = useLocale();
  const list = usePagedList<GroupSuggestion>('/api/private/group-suggestions', NO_PARAMS);

  return (
    <div className="mx-auto max-w-5xl">
      <DetailSubheader title={t('title')} backFallbackHref={`/${locale}/private/groups`} />
      <div className="flex flex-wrap items-end justify-between gap-3">
        <div>
          <h1 className="text-3xl font-black sm:text-4xl">{t('title')}</h1>
          <p className="mt-2 max-w-xl text-muted-foreground">
            {t('subtitle', { max: MAX_PENDING_GROUP_SUGGESTIONS })}
          </p>
        </div>
        <SuggestGroupLink />
      </div>

      <div className="mt-6">
        {list.status === 'loading' || list.status === 'idle' ? (
          <ListSkeleton count={3} />
        ) : list.status === 'error' ? (
          <ListErrorState onRetry={list.retry} />
        ) : list.items.length === 0 ? (
          <ListEmptyState
            icon={<Lightbulb />}
            title={t('empty.title')}
            body={t('empty.body')}
            action={
              <Link href={`/${locale}/private/groups/suggestions/new`} className={buttonClass('sun')}>
                <Lightbulb aria-hidden="true" />
                {t('empty.action')}
              </Link>
            }
          />
        ) : (
          <ListGrid
            label={t('title')}
            hasMore={list.hasMore}
            loadingMore={list.loadingMore}
            onLoadMore={list.loadMore}
            loadMoreError={list.loadMoreError}
            onRetry={list.retry}
          >
            {list.items.map((suggestion) => (
              <SuggestionCard key={suggestion.id} suggestion={suggestion} />
            ))}
          </ListGrid>
        )}
      </div>
    </div>
  );
}

export function SuggestionCard({ suggestion }: { suggestion: GroupSuggestion }) {
  const t = useTranslations('groups');
  const sportsT = useTranslations('sports');
  const format = useFormatter();
  const locale = useLocale();

  return (
    <article className="flex h-full flex-col gap-2 rounded-2xl border border-border bg-card p-4">
      <div className="flex items-start gap-2">
        <h2 className="min-w-0 flex-1 break-words text-lg font-extrabold">{suggestion.name}</h2>
        <StatusPill tone={suggestion.status}>{t(`suggestions.status.${suggestion.status}`)}</StatusPill>
      </div>
      <div className="flex flex-wrap items-center gap-1.5">
        {suggestion.sports.map((sport) => (
          <SportBadge key={sport} sport={sport}>
            {sportsT(`${sport}.name`)}
          </SportBadge>
        ))}
      </div>
      <p className="flex flex-wrap items-center gap-x-1.5 text-sm text-muted-foreground">
        <span>{t(`types.${suggestion.type}`)}</span>
        {suggestion.municipality && (
          <>
            <span aria-hidden="true">·</span>
            <span className="inline-flex items-center gap-1">
              <MapPin className="size-4" aria-hidden="true" />
              {suggestion.municipality.name}
            </span>
          </>
        )}
        <span aria-hidden="true">·</span>
        <span>
          {t('suggestions.sentOn', {
            date: format.dateTime(new Date(suggestion.createdAt), { day: 'numeric', month: 'short', year: 'numeric' }),
          })}
        </span>
      </p>
      {suggestion.adminNote && (
        <p className="rounded-xl bg-muted px-3 py-2 text-sm">
          <span className="font-bold">{t('suggestions.adminNote')}</span> {suggestion.adminNote}
        </p>
      )}
      {suggestion.status === 'approved' && suggestion.createdGroup && (
        <Link
          href={privateGroupPath(locale, suggestion.createdGroup.slug)}
          className="mt-auto inline-flex min-h-11 items-center gap-1.5 self-start rounded-full px-1 text-sm font-bold text-primary hover:underline"
        >
          {t('suggestions.goToGroup')}
          <ArrowRight className="size-4" aria-hidden="true" />
        </Link>
      )}
    </article>
  );
}
