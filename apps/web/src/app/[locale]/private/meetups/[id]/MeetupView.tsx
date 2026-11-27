'use client';

import { useMemo, useState } from 'react';
import Link from 'next/link';
import { ChevronRight, Compass, ExternalLink, Pencil, UsersRound } from 'lucide-react';
import { useLocale, useTranslations } from 'next-intl';
import type { MeetupDetail } from '@rutamigo/config';
import { CapacityMeter, MyStatusChip } from '@/components/meetups/MeetupBadges';
import { MeetupComments } from '@/components/meetups/MeetupComments';
import { MeetupPhotos } from '@/components/meetups/MeetupPhotos';
import { MeetupMap } from '@/components/map/MeetupMap';
import { EditScopeDialog } from '@/components/meetups/EditScopeDialog';
import { MeetupHero, MeetupMeetingPoint, MeetupStatGrid } from '@/components/meetups/MeetupInfo';
import { MeetupNotFound, MeetupPageSkeleton, MeetupSection } from '@/components/meetups/MeetupStates';
import { UserAvatar } from '@/components/people/UserAvatar';
import { userProfilePath } from '@/components/people/UserListCard';
import { DetailSubheader, detailSubheaderAction } from '@/components/ui/DetailSubheader';
import { ListErrorState } from '@/components/ui/ListGrid';
import { Alert, buttonClass } from '@/components/ui/form';
import { useRouter } from 'next/navigation';
import { useMeetupDetail } from '@/hooks/useMeetupDetail';
import { privateGroupPath } from '@/lib/groups';
import { browserTimeZone, privateMeetupPath } from '@/lib/meetups';
import { asksEditScope, seriesPath } from '@/lib/meetup-series';
import { MeetupActionsBar } from './MeetupActionsBar';

/**
 * A meetup (GET /api/private/meetups/:idOrSlug): hero with status and progress, stats, meeting
 * point, seats, participants, organiser, group, comments and, in the subfooter, what the
 * viewer can do. 404 → "not available".
 */
export function MeetupView({ idOrSlug }: { idOrSlug: string }) {
  const t = useTranslations('meetups');
  const locale = useLocale();
  const { state, reload } = useMeetupDetail(idOrSlug);
  const listHref = `/${locale}/private/meetups`;

  if (state.status === 'loading') return <MeetupPageSkeleton />;
  if (state.status === 'notFound') {
    return (
      <div className="mx-auto max-w-3xl">
        <DetailSubheader title={t('detail.title')} backFallbackHref={listHref} />
        <MeetupNotFound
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
  return <ReadyMeetup meetup={state.meetup} onChanged={() => void reload({ silent: true })} />;
}

export function ReadyMeetup({ meetup, onChanged, now }: { meetup: MeetupDetail; onChanged: () => void; now?: Date }) {
  const t = useTranslations('meetups');
  const locale = useLocale();
  const timeZone = useMemo(browserTimeZone, []);
  const href = privateMeetupPath(locale, meetup.id);
  const hidden = meetup.counts.signedUp - meetup.participants.length;
  const mapT = useTranslations('map');
  const router = useRouter();
  const askScope = asksEditScope(meetup);
  const [scopeOpen, setScopeOpen] = useState(false);
  const seriesHref = meetup.series ? seriesPath(locale, meetup.series.id) : undefined;

  return (
    <div className="mx-auto max-w-3xl space-y-6">
      <DetailSubheader
        title={meetup.title}
        backFallbackHref={`/${locale}/private/meetups`}
        actions={
          meetup.permissions.canEdit ? (
            askScope ? (
              <button type="button" aria-label={t('actions.edit')} className={detailSubheaderAction} onClick={() => setScopeOpen(true)}>
                <Pencil aria-hidden="true" />
                <span className="hidden md:inline">{t('actions.edit')}</span>
              </button>
            ) : (
              <Link href={`${href}/edit`} aria-label={t('actions.edit')} className={detailSubheaderAction}>
                <Pencil aria-hidden="true" />
                <span className="hidden md:inline">{t('actions.edit')}</span>
              </Link>
            )
          ) : undefined
        }
      />

      <MeetupHero meetup={meetup} viewerTimeZone={timeZone} seriesHref={seriesHref}>
        {(meetup.myStatus || meetup.isOrganizer) && (
          <div className="flex flex-wrap items-center gap-2">
            <MyStatusChip status={meetup.myStatus} organiser={meetup.isOrganizer} />
            {meetup.myStatus === 'waitlisted' && meetup.myWaitlistPosition !== null && (
              <span className="text-sm font-bold tabular">{t('actions.waitlistPosition', { position: meetup.myWaitlistPosition })}</span>
            )}
          </div>
        )}
        {meetup.status === 'scheduled' && meetup.myStatus === null && !meetup.permissions.canJoin && meetup.group?.membership?.status !== 'active' && meetup.group && (
          <Alert tone="info">{t('detail.membersOnly')}</Alert>
        )}
      </MeetupHero>

      <MeetupStatGrid meetup={meetup} />

      {meetup.description && (
        <MeetupSection title={t('detail.description')}>
          <p className="whitespace-pre-wrap break-words">{meetup.description}</p>
        </MeetupSection>
      )}

      <MeetupSection title={t('detail.meetingPoint')}>
        <MeetupMeetingPoint
          meetingPointName={meetup.meetingPointName}
          latitude={meetup.meetingLatitude}
          longitude={meetup.meetingLongitude}
          municipality={meetup.municipality}
        />
        <div className="mt-4">
          <MeetupMap
            point={meetup.meetingLatitude !== null && meetup.meetingLongitude !== null ? { lat: meetup.meetingLatitude, lng: meetup.meetingLongitude } : null}
            centroid={{ lat: meetup.municipality.latitude, lng: meetup.municipality.longitude }}
            label={mapT('label', { place: meetup.meetingPointName ?? meetup.municipality.name })}
          />
        </div>
        {meetup.route && (
          <p className="mt-3 text-sm">
            {t('detail.route')}: <span className="font-bold">{meetup.route.title}</span>
          </p>
        )}
      </MeetupSection>

      <MeetupSection title={t('detail.places')}>
        <CapacityMeter counts={meetup.counts} />
      </MeetupSection>

      <MeetupSection
        title={t('detail.participants', { count: meetup.counts.signedUp })}
        action={
          <Link href={`${href}/participants`} className="inline-flex min-h-11 items-center gap-1 rounded-full px-3 text-sm font-bold text-primary hover:bg-primary-soft">
            {t('detail.seeAll')}
            <ChevronRight className="size-4" aria-hidden="true" />
          </Link>
        }
      >
        {meetup.participants.length === 0 ? (
          <p className="text-muted-foreground">{t('detail.noParticipants')}</p>
        ) : (
          <ul className="flex flex-wrap gap-2" aria-label={t('detail.participantsLabel')}>
            {meetup.participants.map((p) => (
              <li key={p.userId}>
                <Link href={userProfilePath(locale, p.userId)} title={p.name} className="block rounded-full">
                  <UserAvatar name={p.name} sport={p.primarySport} pathBase={p.avatarPathBase} />
                  <span className="sr-only">{p.name}</span>
                </Link>
              </li>
            ))}
            {hidden > 0 && (
              <li className="inline-flex size-12 items-center justify-center rounded-full bg-muted text-sm font-bold tabular" aria-label={t('detail.more', { count: hidden })}>
                +{hidden}
              </li>
            )}
          </ul>
        )}
        {meetup.guests.length > 0 && (
          <p className="mt-3 text-sm text-muted-foreground">
            {t('detail.guestsLine', { count: meetup.guests.length, names: meetup.guests.map((g) => g.name).join(', ') })}
          </p>
        )}
      </MeetupSection>

      <div className="grid gap-4 sm:grid-cols-2">
        <MeetupSection title={t('detail.organiser')}>
          {meetup.organizer ? (
            <Link href={userProfilePath(locale, meetup.organizer.userId)} className="flex min-h-11 items-center gap-3 rounded-xl hover:bg-muted">
              <UserAvatar name={meetup.organizer.name} sport={meetup.organizer.primarySport} pathBase={meetup.organizer.avatarPathBase} />
              <span className="font-bold">{meetup.isOrganizer ? t('detail.you') : meetup.organizer.name}</span>
            </Link>
          ) : (
            <p className="text-muted-foreground">{t('detail.organiserHidden')}</p>
          )}
        </MeetupSection>
        <MeetupSection title={t('detail.group')}>
          {meetup.group ? (
            <Link href={privateGroupPath(locale, meetup.group.slug)} className="flex min-h-11 items-center gap-3 rounded-xl font-bold hover:bg-muted">
              <span className="flex size-12 items-center justify-center rounded-full bg-secondary-soft text-secondary" aria-hidden="true">
                <UsersRound className="size-6" />
              </span>
              {meetup.group.name}
            </Link>
          ) : (
            <p className="text-muted-foreground">{t('detail.personal')}</p>
          )}
        </MeetupSection>
      </div>

      {(meetup.stravaUrl || meetup.instagramUrl || meetup.facebookUrl) && (
        <MeetupSection title={t('detail.links')}>
          <ul className="flex flex-wrap gap-2">
            {(
              [
                ['strava', meetup.stravaUrl],
                ['instagram', meetup.instagramUrl],
                ['facebook', meetup.facebookUrl],
              ] as const
            ).map(([key, url]) =>
              url ? (
                <li key={key}>
                  <a href={url} target="_blank" rel="noopener noreferrer" className={buttonClass('outline', 'h-11 px-4 text-sm')}>
                    <ExternalLink aria-hidden="true" />
                    {t(`detail.link.${key}`)}
                  </a>
                </li>
              ) : null
            )}
          </ul>
        </MeetupSection>
      )}

      <MeetupPhotos meetupId={meetup.id} onCoverChange={onChanged} />

      <MeetupComments meetupId={meetup.id} canComment={meetup.permissions.canComment} timeZone={timeZone} />

      <MeetupActionsBar meetup={meetup} onChanged={onChanged} now={now} onEditRequest={askScope ? () => setScopeOpen(true) : undefined} />

      {askScope && meetup.series && (
        <EditScopeDialog
          open={scopeOpen}
          onOpenChange={setScopeOpen}
          onChoose={(scope) => router.push(scope === 'this' ? `${href}/edit` : `${seriesPath(locale, meetup.series!.id)}/edit`)}
        />
      )}
    </div>
  );
}
