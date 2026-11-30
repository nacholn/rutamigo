'use client';

import { useCallback, useEffect, useMemo, useState } from 'react';
import Link from 'next/link';
import { ChevronRight, Plus, Route as RouteIcon, X } from 'lucide-react';
import { useLocale, useTranslations } from 'next-intl';
import type { GroupRouteChange, GroupRouteList, RouteSummary } from '@rutamigo/config';
import { ConfirmDialog, toast } from '@rutamigo/ui';
import { GroupSection } from '@/components/groups/GroupStates';
import { ListCardAction } from '@/components/ui/ListCardShell';
import { ListEmptyState, ListErrorState, ListGrid, ListSkeleton } from '@/components/ui/ListGrid';
import { Button } from '@/components/ui/form';
import { privateApi } from '@/lib/api';
import { groupRoutesPath, privateRoutePath, routeApiError } from '@/lib/routes';
import { RouteCard } from './RouteCard';
import { RoutePickerDialog } from './RoutePickerDialog';

type Item = GroupRouteList['items'][number];
type State = { status: 'loading' } | { status: 'error' } | { status: 'ready'; items: Item[]; canManage: boolean; max: number };

/** GET /api/private/groups/:id/routes with attach (POST) and detach (DELETE) for managers. */
export function useGroupRoutes(groupId: string) {
  const t = useTranslations('routes');
  const [state, setState] = useState<State>({ status: 'loading' });
  const [busyId, setBusyId] = useState<string | null>(null);
  const base = `/api/private/groups/${encodeURIComponent(groupId)}/routes` as const;

  const load = useCallback(async () => {
    const res = await privateApi<GroupRouteList>(base);
    if (!res.ok || !Array.isArray(res.data?.items)) return setState({ status: 'error' });
    setState({ status: 'ready', items: res.data.items, canManage: res.data.canManage, max: res.data.max });
  }, [base]);

  useEffect(() => {
    void load();
  }, [load]);

  const fail = (res: Parameters<typeof routeApiError>[0]) => {
    const e = routeApiError(res);
    toast.error(t(`errors.${e.kind === 'general' ? e.key : 'generic'}`, { max: e.kind === 'general' ? (e.max ?? 0) : 0 }));
  };

  const add = async (route: RouteSummary) => {
    setBusyId(route.id);
    const res = await privateApi<GroupRouteChange>(`${base}/${encodeURIComponent(route.id)}`, { method: 'POST' });
    setBusyId(null);
    if (!res.ok) return void fail(res);
    toast.success(t('group.added'));
    setState((s) => (s.status === 'ready' && !s.items.some((i) => i.id === route.id) ? { ...s, items: [{ ...route, addedAt: new Date().toISOString() }, ...s.items] } : s));
    return true;
  };

  const remove = async (routeId: string) => {
    setBusyId(routeId);
    const res = await privateApi<GroupRouteChange>(`${base}/${encodeURIComponent(routeId)}`, { method: 'DELETE' });
    setBusyId(null);
    if (!res.ok) return void fail(res);
    toast.success(t('group.removed'));
    setState((s) => (s.status === 'ready' ? { ...s, items: s.items.filter((i) => i.id !== routeId) } : s));
  };

  return { state, busyId, reload: load, add, remove };
}

/**
 * The group's routes: cards (first `limit` with "See all" → /groups/[slug]/routes, or all),
 * and for owners / admins (`canManage`) "Add route" (picker over my and published routes) and a
 * remove button per card behind a confirmation.
 */
export function GroupRoutesSection({ groupId, groupSlug, limit }: { groupId: string; groupSlug: string; limit?: number }) {
  const t = useTranslations('routes.group');
  const locale = useLocale();
  const routes = useGroupRoutes(groupId);
  const [picking, setPicking] = useState(false);
  const [toRemove, setToRemove] = useState<Item | null>(null);
  const { state } = routes;
  const attached = useMemo(() => new Set(state.status === 'ready' ? state.items.map((i) => i.id) : []), [state]);

  if (state.status === 'loading') {
    return (
      <GroupSection title={t('title')}>
        <ListSkeleton count={1} />
      </GroupSection>
    );
  }
  if (state.status === 'error') {
    return (
      <GroupSection title={t('title')}>
        <ListErrorState onRetry={() => void routes.reload()} />
      </GroupSection>
    );
  }

  const shown = limit ? state.items.slice(0, limit) : state.items;
  const full = state.items.length >= state.max;
  const seeAll =
    limit && state.items.length > 0 ? (
      <Link href={groupRoutesPath(locale, groupSlug)} className="inline-flex min-h-11 items-center gap-1 rounded-full px-3 text-sm font-bold text-primary hover:bg-primary-soft">
        {t('seeAll')}
        <ChevronRight className="size-4" aria-hidden="true" />
      </Link>
    ) : undefined;

  return (
    <GroupSection title={state.items.length ? t('titleCount', { count: state.items.length }) : t('title')} action={seeAll}>
      {shown.length === 0 ? (
        <ListEmptyState headingLevel={3} className="border-none px-0 py-4 shadow-none" icon={<RouteIcon />} title={t('empty')} body={state.canManage ? t('emptyManager') : undefined} />
      ) : (
        <ListGrid className="md:grid-cols-1 lg:grid-cols-2" label={t('title')}>
          {shown.map((route) => (
            <RouteCard
              key={route.id}
              route={route}
              href={privateRoutePath(locale, route.slug)}
              action={
                state.canManage ? (
                  <ListCardAction
                    label={t('removeNamed', { title: route.title })}
                    icon={<X />}
                    disabled={routes.busyId === route.id}
                    onClick={() => setToRemove(route)}
                  />
                ) : undefined
              }
            />
          ))}
        </ListGrid>
      )}

      {state.canManage && (
        <div className="mt-4 flex flex-wrap items-center gap-3">
          <Button variant="outline" onClick={() => setPicking(true)} disabled={full}>
            <Plus aria-hidden="true" />
            {t('add')}
          </Button>
          <span className="text-sm text-muted-foreground tabular">{t('count', { count: state.items.length, max: state.max })}</span>
        </div>
      )}

      <RoutePickerDialog
        open={picking}
        onClose={() => setPicking(false)}
        title={t('add')}
        disabledIds={attached}
        busyId={routes.busyId}
        onPick={(route) => {
          void routes.add(route).then((done) => done && setPicking(false));
        }}
      />
      <ConfirmDialog
        open={toRemove !== null}
        onOpenChange={(open) => !open && setToRemove(null)}
        title={t('removeTitle')}
        description={t('removeDescription', { title: toRemove?.title ?? '' })}
        confirmText={t('remove')}
        cancelText={t('cancel')}
        variant="destructive"
        onConfirm={() => {
          if (toRemove) void routes.remove(toRemove.id);
          setToRemove(null);
        }}
      />
    </GroupSection>
  );
}
