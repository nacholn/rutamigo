'use client';

import { useEffect, useId, useMemo, useState } from 'react';
import { Check, Plus, Route as RouteIcon } from 'lucide-react';
import { useTranslations } from 'next-intl';
import type { GroupRouteList, RouteSummary, SportSlug } from '@rutamigo/config';
import { SportBadge } from '@rutamigo/ui';
import { Field, TextInput } from '@/components/ui/form';
import { LoadMoreButton, ListErrorState, ListSkeleton } from '@/components/ui/ListGrid';
import { Modal } from '@/components/ui/Modal';
import { useDebouncedValue } from '@/hooks/useDebouncedValue';
import { usePagedList } from '@/hooks/usePagedList';
import { privateApi } from '@/lib/api';
import { useRouteFacts } from './RouteCard';

const PAGE = 10;

/**
 * "Choose a route": search by name (published routes and mine), optionally only those with
 * `sport`, with the group's routes listed first when `groupId` is given. Picking calls
 * `onPick` (the caller closes it). `disabledIds` are shown as already chosen / added.
 */
export function RoutePickerDialog({
  open,
  onClose,
  onPick,
  title,
  sport,
  groupId,
  disabledIds,
  busyId,
}: {
  open: boolean;
  onClose: () => void;
  onPick: (route: RouteSummary) => void;
  title: string;
  sport?: SportSlug | null;
  groupId?: string | null;
  disabledIds?: ReadonlySet<string>;
  busyId?: string | null;
}) {
  const t = useTranslations('routes.picker');
  const sportsT = useTranslations('sports');
  const inputId = useId();
  const [q, setQ] = useState('');
  const query = useDebouncedValue(q.trim(), 300);
  const params = useMemo(() => (open ? { q: query || null, sport: sport ?? null } : null), [open, query, sport]);
  const list = usePagedList<RouteSummary>('/api/private/routes', params, { pageSize: PAGE });
  const [groupRoutes, setGroupRoutes] = useState<RouteSummary[]>([]);

  useEffect(() => {
    if (!open || !groupId) return setGroupRoutes([]);
    let cancelled = false;
    void privateApi<GroupRouteList>(`/api/private/groups/${encodeURIComponent(groupId)}/routes`).then((res) => {
      if (!cancelled && res.ok && Array.isArray(res.data?.items)) setGroupRoutes(res.data.items);
    });
    return () => {
      cancelled = true;
    };
  }, [open, groupId]);

  useEffect(() => {
    if (!open) setQ('');
  }, [open]);

  const matches = (r: RouteSummary) =>
    (!sport || r.sports.some((s) => s.sport === sport)) && (!query || r.title.toLowerCase().includes(query.toLowerCase()));
  const fromGroup = groupRoutes.filter(matches);
  const groupIds = new Set(fromGroup.map((r) => r.id));
  const others = list.items.filter((r) => !groupIds.has(r.id));

  const rows = (items: RouteSummary[]) => (
    <ul className="space-y-2">
      {items.map((route) => (
        <li key={route.id}>
          <PickRow route={route} onPick={() => onPick(route)} disabled={disabledIds?.has(route.id) ?? false} busy={busyId === route.id} />
        </li>
      ))}
    </ul>
  );

  return (
    <Modal open={open} onClose={onClose} title={title} closeLabel={t('close')} initialFocusId={inputId}>
      <div className="space-y-4">
        <Field id={inputId} label={t('search')} hint={sport ? t('sportOnly', { sport: sportsT(`${sport}.name`) }) : undefined}>
          {(aria) => (
            <TextInput
              {...aria}
              type="search"
              autoComplete="off"
              enterKeyHint="search"
              maxLength={100}
              placeholder={t('searchPlaceholder')}
              value={q}
              onChange={(e) => setQ(e.target.value)}
            />
          )}
        </Field>

        {fromGroup.length > 0 && (
          <section aria-label={t('groupRoutes')} className="space-y-2">
            <h3 className="text-sm font-bold uppercase tracking-wide text-muted-foreground">{t('groupRoutes')}</h3>
            {rows(fromGroup)}
          </section>
        )}

        <section aria-label={t('allRoutes')} className="space-y-2">
          {fromGroup.length > 0 && <h3 className="text-sm font-bold uppercase tracking-wide text-muted-foreground">{t('allRoutes')}</h3>}
          {list.status === 'loading' || list.status === 'idle' ? (
            <ListSkeleton count={2} label={t('loading')} />
          ) : list.status === 'error' ? (
            <ListErrorState onRetry={list.retry} />
          ) : others.length === 0 ? (
            fromGroup.length === 0 && (
              <p className="flex items-center gap-2 py-4 text-muted-foreground">
                <RouteIcon className="size-5" aria-hidden="true" />
                {t('empty')}
              </p>
            )
          ) : (
            rows(others)
          )}
          {list.hasMore && (
            <LoadMoreButton onClick={list.loadMore} loading={list.loadingMore} label={t('loadMore')} loadingLabel={t('loading')} />
          )}
        </section>
      </div>
    </Modal>
  );
}

function PickRow({ route, onPick, disabled, busy }: { route: RouteSummary; onPick: () => void; disabled: boolean; busy: boolean }) {
  const t = useTranslations('routes.picker');
  const sportsT = useTranslations('sports');
  const facts = useRouteFacts();
  return (
    <button
      type="button"
      onClick={onPick}
      disabled={disabled || busy}
      aria-label={disabled ? t('chosen', { title: route.title }) : t('choose', { title: route.title })}
      className="flex min-h-16 w-full items-center gap-3 rounded-xl border border-border bg-card px-3 py-2 text-left transition-colors hover:bg-muted disabled:opacity-60"
    >
      <span className="min-w-0 flex-1">
        <span className="block truncate font-bold">{route.title}</span>
        <span className="block truncate text-sm text-muted-foreground tabular">
          {[route.municipality.name, ...facts(route)].join(' · ')}
        </span>
        <span className="mt-1 flex flex-wrap gap-1">
          {route.sports.map((s) => (
            <SportBadge key={s.sport} sport={s.sport}>
              {sportsT(`${s.sport}.name`)}
            </SportBadge>
          ))}
        </span>
      </span>
      <span className="inline-flex size-11 shrink-0 items-center justify-center rounded-full bg-primary-soft text-primary" aria-hidden="true">
        {disabled ? <Check className="size-5" /> : <Plus className="size-5" />}
      </span>
    </button>
  );
}
