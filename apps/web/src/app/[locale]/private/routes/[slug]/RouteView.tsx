'use client';

import { useState } from 'react';
import Link from 'next/link';
import { CalendarPlus, Compass, Download, ExternalLink, Pencil, Trash2, UsersRound } from 'lucide-react';
import { useLocale, useTranslations } from 'next-intl';
import type { RouteDeleted, RouteDetail } from '@rutamigo/config';
import { ConfirmDialog, toast } from '@rutamigo/ui';
import { PageSubfooter } from '@/components/layout/ShellSlots';
import { RouteMap } from '@/components/map/RouteMap';
import { MeetupPageSkeleton, MeetupSection } from '@/components/meetups/MeetupStates';
import { UserAvatar } from '@/components/people/UserAvatar';
import { userProfilePath } from '@/components/people/UserListCard';
import { RouteEstimates, RouteHero, RouteStatGrid } from '@/components/routes/RouteInfo';
import { RouteNotFound } from '@/components/routes/RouteNotFound';
import { RoutePhotos } from '@/components/routes/RoutePhotos';
import { DetailSubheader, detailSubheaderAction } from '@/components/ui/DetailSubheader';
import { ListErrorState } from '@/components/ui/ListGrid';
import { Alert, Button, buttonClass } from '@/components/ui/form';
import { useAuth } from '@/contexts/AuthContext';
import { useGuardedRouter } from '@/hooks/useGuardedRouter';
import { useRouteDetail } from '@/hooks/useRouteDetail';
import { privateApi } from '@/lib/api';
import { privateGroupPath } from '@/lib/groups';
import { newMeetupWithRoutePath, privateRoutePath, privateRoutesPath, routeApiError } from '@/lib/routes';

/** A route (GET /api/private/routes/:idOrSlug). 404 → "not available". */
export function RouteView({ slug }: { slug: string }) {
  const t = useTranslations('routes');
  const locale = useLocale();
  const { state, reload, update } = useRouteDetail(slug);
  const listHref = privateRoutesPath(locale);

  if (state.status === 'loading') return <MeetupPageSkeleton />;
  if (state.status === 'notFound') {
    return (
      <div className="mx-auto max-w-3xl">
        <DetailSubheader title={t('detail.title')} backFallbackHref={listHref} />
        <RouteNotFound
          action={
            <Link href={listHref} className={buttonClass('sun')}>
              <Compass aria-hidden="true" />
              {t('notFound.action')}
            </Link>
          }
        />
      </div>
    );
  }
  if (state.status === 'error') {
    return (
      <div className="mx-auto max-w-3xl">
        <DetailSubheader title={t('detail.title')} backFallbackHref={listHref} />
        <ListErrorState title={t('detail.loadError')} onRetry={() => void reload()} />
      </div>
    );
  }
  return <ReadyRoute route={state.route} onCover={(mainImagePathBase) => update((r) => ({ ...r, mainImagePathBase, mainImageCredit: r.mainImagePathBase === mainImagePathBase ? r.mainImageCredit : null }))} />;
}

export function ReadyRoute({ route, onCover }: { route: RouteDetail; onCover?: (pathBase: string | null) => void }) {
  const t = useTranslations('routes');
  const locale = useLocale();
  const router = useGuardedRouter();
  const { user } = useAuth();
  const [confirmDelete, setConfirmDelete] = useState(false);
  const [deleting, setDeleting] = useState(false);
  const href = privateRoutePath(locale, route.slug);
  const isMine = route.createdBy?.userId === user?.id;

  const remove = async () => {
    setDeleting(true);
    const res = await privateApi<RouteDeleted>(`/api/private/routes/${encodeURIComponent(route.id)}`, { method: 'DELETE' });
    setDeleting(false);
    if (!res.ok) {
      const failure = routeApiError(res);
      return void toast.error(t(`errors.${failure.kind === 'general' ? failure.key : 'generic'}`, { max: 0 }));
    }
    toast.success(res.data.mode === 'soft' ? t('delete.soft') : t('delete.hard'));
    router.replace(`${privateRoutesPath(locale)}?tab=mine`);
  };

  return (
    <div className="mx-auto max-w-3xl space-y-2 sm:space-y-3">
      <DetailSubheader
        title={route.title}
        backFallbackHref={privateRoutesPath(locale)}
        actions={
          route.permissions.canEdit ? (
            <Link href={`${href}/edit`} aria-label={t('detail.edit')} className={detailSubheaderAction}>
              <Pencil aria-hidden="true" />
              <span className="hidden md:inline">{t('detail.edit')}</span>
            </Link>
          ) : undefined
        }
      />

      <RouteHero route={route}>{!route.isPublished && <Alert tone="info">{t('detail.unpublished')}</Alert>}</RouteHero>

      <RouteMap
        route={route}
        fallback={null}
        label={t('map.label', { title: route.title })}
      />

      <RouteStatGrid route={route} />

      <MeetupSection title={t('estimates.title')}>
        <RouteEstimates sports={route.sports} />
      </MeetupSection>

      {route.description && (
        <MeetupSection title={t('detail.description')}>
          <p className="whitespace-pre-wrap break-words">{route.description}</p>
        </MeetupSection>
      )}

      <MeetupSection title={t('detail.track')}>
        {route.gpxUrl ? (
          <a href={route.gpxUrl} download={route.gpxOriginalName ?? true} className={buttonClass('outline', 'h-11 px-4 text-sm')}>
            <Download aria-hidden="true" />
            {t('detail.download')}
          </a>
        ) : (
          <p className="text-muted-foreground">{t('detail.noGpx')}</p>
        )}
        {route.url && (
          <a href={route.url} target="_blank" rel="noopener noreferrer" className={buttonClass('ghost', 'mt-2 h-11 px-3 text-sm text-primary')}>
            <ExternalLink aria-hidden="true" />
            {t('detail.link')}
          </a>
        )}
      </MeetupSection>

      <RoutePhotos routeId={route.id} initial={route.images} onCover={onCover} />

      <div className="grid gap-4 sm:grid-cols-2">
        <MeetupSection title={t('detail.creator')}>
          {route.createdBy ? (
            <Link href={userProfilePath(locale, route.createdBy.userId)} className="flex min-h-11 items-center gap-3 rounded-xl hover:bg-muted">
              <UserAvatar name={route.createdBy.name} sport={route.createdBy.primarySport} pathBase={route.createdBy.avatarPathBase} />
              <span className="font-bold">{isMine ? t('detail.you') : route.createdBy.name}</span>
            </Link>
          ) : (
            <p className="text-muted-foreground">{t('detail.creatorHidden')}</p>
          )}
          <p className="mt-3 text-sm text-muted-foreground tabular">{t('detail.meetups', { count: route.meetupsCount })}</p>
        </MeetupSection>
        <MeetupSection title={t('detail.groups')}>
          {route.groups.length === 0 ? (
            <p className="text-muted-foreground">{t('detail.noGroups')}</p>
          ) : (
            <ul className="space-y-1">
              {route.groups.map((g) => (
                <li key={g.id}>
                  <Link href={privateGroupPath(locale, g.slug)} className="flex min-h-11 items-center gap-3 rounded-xl font-bold hover:bg-muted">
                    <span className="flex size-10 items-center justify-center rounded-full bg-secondary-soft text-secondary" aria-hidden="true">
                      <UsersRound className="size-5" />
                    </span>
                    {g.name}
                  </Link>
                </li>
              ))}
            </ul>
          )}
        </MeetupSection>
      </div>

      {route.permissions.canDelete && (
        <div className="flex justify-center border-t border-border pt-6">
          <Button variant="ghost" className="text-destructive" onClick={() => setConfirmDelete(true)} loading={deleting}>
            <Trash2 aria-hidden="true" />
            {t('detail.delete')}
          </Button>
        </div>
      )}

      <ConfirmDialog
        open={confirmDelete}
        onOpenChange={setConfirmDelete}
        title={t('delete.title')}
        description={route.meetupsCount > 0 ? t('delete.descriptionInUse', { count: route.meetupsCount }) : t('delete.description')}
        confirmText={t('delete.confirm')}
        cancelText={t('delete.cancel')}
        variant="destructive"
        onConfirm={() => void remove()}
      />

      {route.isPublished && (
        <PageSubfooter>
          <Link href={newMeetupWithRoutePath(locale, route.id)} className={buttonClass('sun', 'w-full sm:w-auto')}>
            <CalendarPlus aria-hidden="true" />
            {t('detail.createMeetup')}
          </Link>
        </PageSubfooter>
      )}
    </div>
  );
}
