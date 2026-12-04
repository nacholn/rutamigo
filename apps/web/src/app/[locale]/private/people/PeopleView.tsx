'use client';

import { useState } from 'react';
import Link from 'next/link';
import { Check, SlidersHorizontal, UserPlus, UserRoundSearch, UsersRound, X } from 'lucide-react';
import { useLocale, useTranslations } from 'next-intl';
import { SPORT_SLUGS, isSportSlug, type UserSearchItem } from '@rutamigo/config';
import { cn } from '@rutamigo/ui';
import { MunicipalityPicker } from '@/components/profile/MunicipalityPicker';
import { UserListCard } from '@/components/people/UserListCard';
import { FilterPanel } from '@/components/ui/FilterPanel';
import { ListCardAction } from '@/components/ui/ListCardShell';
import { ListEmptyState, ListErrorState, ListGrid, ListSkeleton } from '@/components/ui/ListGrid';
import { Button, Field, TextInput, inputClass } from '@/components/ui/form';
import { usePagedList } from '@/hooks/usePagedList';
import { useRelationshipActions } from '@/hooks/useRelationshipActions';
import { useMunicipality } from '@/hooks/useMunicipality';
import { useUrlFilters } from '@/hooks/useUrlFilters';

/** Query-string filters of the people search ('' = any). `municipality` is an INE code. */
export const PEOPLE_FILTER_DEFAULTS = { q: '', sport: '', municipality: '' };

/** The applied filters as GET /api/private/users params. */
export function peopleSearchParams(filters: typeof PEOPLE_FILTER_DEFAULTS) {
  return {
    q: filters.q.trim(),
    sport: isSportSlug(filters.sport) ? filters.sport : '',
    municipalityId: filters.municipality,
  };
}

/**
 * People search (GET /api/private/users): name, sport and town filters kept in the URL,
 * results sorted by name with infinite scroll. "Add friend" works right from the row.
 */
export function PeopleView() {
  const t = useTranslations('social.people');
  const locale = useLocale();

  return (
    <div className="mx-auto max-w-5xl">
      <div className="flex flex-wrap items-end justify-between gap-3">
        <div>
          <h1 className="text-3xl font-black sm:text-4xl">{t('title')}</h1>
          <p className="mt-2 text-muted-foreground">{t('subtitle')}</p>
        </div>
        <Link
          href={`/${locale}/private/contacts`}
          className="inline-flex min-h-11 items-center gap-2 rounded-full px-3 text-sm font-bold text-primary hover:bg-primary-soft"
        >
          <UsersRound className="size-4" aria-hidden="true" />
          {t('contactsLink')}
        </Link>
      </div>

      <PeopleSearch className="mt-6" />
    </div>
  );
}

/** Filters button + chips, the filter panel and the results (also Explore's People tab). */
export function PeopleSearch({ className }: { className?: string }) {
  const t = useTranslations('social.people');
  const filtersT = useTranslations('filters');
  const sportsT = useTranslations('sports');
  const filters = useUrlFilters(PEOPLE_FILTER_DEFAULTS);
  const [panelOpen, setPanelOpen] = useState(false);
  const [town, setTown] = useMunicipality(filters.draft.municipality);
  const [appliedTown] = useMunicipality(filters.applied.municipality);
  const list = usePagedList<UserSearchItem>('/api/private/users', peopleSearchParams(filters.applied));

  const chips = [
    filters.applied.q && { key: 'q' as const, label: `“${filters.applied.q}”` },
    isSportSlug(filters.applied.sport) && { key: 'sport' as const, label: sportsT(`${filters.applied.sport}.name`) },
    filters.applied.municipality && {
      key: 'municipality' as const,
      label: appliedTown?.name ?? filters.applied.municipality,
    },
  ].filter((chip): chip is { key: 'q' | 'sport' | 'municipality'; label: string } => Boolean(chip));

  const updateItem = (userId: string, patch: Partial<UserSearchItem>) =>
    list.setItems((items) => items.map((item) => (item.userId === userId ? { ...item, ...patch } : item)));

  return (
    <div className={className}>
      <div className="flex flex-wrap items-center gap-2">
        <Button
          variant="outline"
          onClick={() => setPanelOpen((open) => !open)}
          aria-expanded={panelOpen}
          aria-controls="people-filters"
          className="px-5"
        >
          <SlidersHorizontal aria-hidden="true" />
          {t('filters')}
          {chips.length > 0 && (
            <span className="inline-flex size-6 items-center justify-center rounded-full bg-primary text-xs text-primary-foreground tabular">
              {chips.length}
            </span>
          )}
        </Button>
        {chips.map((chip) => (
          <button
            key={chip.key}
            type="button"
            onClick={() => filters.removeKey(chip.key)}
            aria-label={t('removeFilter', { label: chip.label })}
            className="inline-flex min-h-11 items-center gap-1.5 rounded-full bg-secondary-soft px-4 text-sm font-bold text-foreground hover:bg-muted"
          >
            {chip.label}
            <X className="size-4" aria-hidden="true" />
          </button>
        ))}
      </div>

      {panelOpen && (
        <div id="people-filters" className="mt-4">
          <FilterPanel
            title={t('filtersTitle')}
            onSearch={() => {
              filters.apply();
              setPanelOpen(false);
            }}
            onCancel={() => {
              filters.cancel();
              setPanelOpen(false);
            }}
            onClear={filters.clear}
            canClear={filters.hasDraft}
          >
            <div className="grid gap-4 sm:grid-cols-3">
              <Field id="people-q" label={t('name')}>
                {(aria) => (
                  <TextInput
                    {...aria}
                    type="search"
                    autoComplete="off"
                    enterKeyHint="search"
                    maxLength={100}
                    placeholder={t('namePlaceholder')}
                    value={filters.draft.q}
                    onChange={(e) => filters.setDraft({ q: e.target.value })}
                  />
                )}
              </Field>
              <Field id="people-sport" label={filtersT('sport')}>
                {(aria) => (
                  <select
                    {...aria}
                    className={inputClass}
                    value={filters.draft.sport}
                    onChange={(e) => filters.setDraft({ sport: e.target.value })}
                  >
                    <option value="">{filtersT('any')}</option>
                    {SPORT_SLUGS.map((slug) => (
                      <option key={slug} value={slug}>
                        {sportsT(`${slug}.name`)}
                      </option>
                    ))}
                  </select>
                )}
              </Field>
              <Field id="people-municipality" label={filtersT('municipality')}>
                {(aria) => (
                  <MunicipalityPicker
                    aria={aria}
                    value={town}
                    onChange={(next) => {
                      setTown(next);
                      filters.setDraft({ municipality: next?.id ?? '' });
                    }}
                  />
                )}
              </Field>
            </div>
          </FilterPanel>
        </div>
      )}

      <div className="mt-6">
        {list.status === 'loading' || list.status === 'idle' ? (
          <ListSkeleton />
        ) : list.status === 'error' ? (
          <ListErrorState onRetry={list.retry} />
        ) : list.items.length === 0 ? (
          <ListEmptyState icon={<UserRoundSearch />} title={t('empty.title')} body={t('empty.body')} />
        ) : (
          <ListGrid
            label={t('resultsLabel')}
            hasMore={list.hasMore}
            loadingMore={list.loadingMore}
            onLoadMore={list.loadMore}
            loadMoreError={list.loadMoreError}
            onRetry={list.retry}
          >
            {list.items.map((person) => (
              <PersonRow key={person.userId} person={person} onChange={(patch) => updateItem(person.userId, patch)} />
            ))}
          </ListGrid>
        )}
      </div>
    </div>
  );
}

function RelationshipPill({ relationship }: { relationship: UserSearchItem['relationship'] }) {
  const t = useTranslations('social.relationship');
  if (relationship === 'none') return null;
  return (
    <span
      className={cn(
        'shrink-0 rounded-full px-2.5 py-0.5 text-xs font-bold',
        relationship === 'friends' ? 'bg-success-soft text-success' : 'bg-secondary-soft text-foreground'
      )}
    >
      {t(relationship)}
    </span>
  );
}

function PersonRow({
  person,
  onChange,
}: {
  person: UserSearchItem;
  onChange: (patch: Partial<UserSearchItem>) => void;
}) {
  const t = useTranslations('social.actions');
  const rel = useTranslations('social.relationship');
  const actions = useRelationshipActions(person.userId);

  // Optimistic: shows "sent" at once, back to "none" if it fails.
  const add = async () => {
    onChange({ relationship: 'pending_outgoing' });
    const res = await actions.send();
    if (res.ok) onChange({ relationship: res.data.status === 'accepted' ? 'friends' : 'pending_outgoing' });
    else onChange({ relationship: 'none' });
  };

  return (
    <UserListCard
      user={person}
      aside={<RelationshipPill relationship={person.relationship} />}
      action={
        person.relationship === 'none' ? (
          <ListCardAction
            label={t('addNamed', { name: person.name })}
            icon={<UserPlus />}
            onClick={() => void add()}
            disabled={actions.busy !== null}
          />
        ) : person.relationship === 'pending_outgoing' ? (
          <ListCardAction label={rel('pending_outgoing')} icon={<Check />} done disabled />
        ) : undefined
      }
    />
  );
}
