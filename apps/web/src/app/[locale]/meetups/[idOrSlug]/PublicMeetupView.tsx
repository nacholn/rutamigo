'use client';

import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import Link from 'next/link';
import { ArrowLeft, CalendarDays, UsersRound } from 'lucide-react';
import { useLocale, useTranslations } from 'next-intl';
import type { PublicMeetupDetail } from '@rutamigo/config';
import { CapacityMeter } from '@/components/meetups/MeetupBadges';
import { MeetupHero, MeetupMeetingPoint, MeetupStatGrid } from '@/components/meetups/MeetupInfo';
import { MeetupNotFound, MeetupPageSkeleton, MeetupSection } from '@/components/meetups/MeetupStates';
import { PublicMeetupCta } from '@/components/meetups/PublicMeetupCta';
import { ListErrorState } from '@/components/ui/ListGrid';
import { buttonClass } from '@/components/ui/form';
import { publicApi } from '@/lib/api';
import { publicGroupPath } from '@/lib/groups';
import { browserTimeZone } from '@/lib/meetups';

type State =
  | { status: 'loading' }
  | { status: 'notFound' }
  | { status: 'error' }
  | { status: 'ready'; meetup: PublicMeetupDetail };

/** A public meetup (GET /api/public/meetups/:idOrSlug): no people besides the organiser's name. */
export function PublicMeetupView({ idOrSlug }: { idOrSlug: string }) {
  const t = useTranslations('meetups');
  const locale = useLocale();
  const timeZone = useMemo(browserTimeZone, []);
  const [state, setState] = useState<State>({ status: 'loading' });
  const requestId = useRef(0);

  const load = useCallback(async () => {
    const id = ++requestId.current;
    setState({ status: 'loading' });
    const res = await publicApi<PublicMeetupDetail>(`/api/public/meetups/${encodeURIComponent(idOrSlug)}`);
    if (id !== requestId.current) return;
    if (res.ok) setState({ status: 'ready', meetup: res.data });
    else if (res.status === 404 || res.status === 400) setState({ status: 'notFound' });
    else setState({ status: 'error' });
  }, [idOrSlug]);

  useEffect(() => {
    void load();
  }, [load]);

  const listHref = `/${locale}/meetups`;

  return (
    <div className="mx-auto max-w-3xl space-y-6">
      <Link href={listHref} className="inline-flex min-h-11 items-center gap-2 rounded-full px-2 text-sm font-bold text-primary hover:bg-primary-soft">
        <ArrowLeft className="size-4" aria-hidden="true" />
        {t('public.all')}
      </Link>
      {state.status === 'loading' ? (
        <MeetupPageSkeleton />
      ) : state.status === 'notFound' ? (
        <MeetupNotFound
          action={
            <Link href={listHref} className={buttonClass('sun')}>
              <CalendarDays aria-hidden="true" />
              {t('public.all')}
            </Link>
          }
        />
      ) : state.status === 'error' ? (
        <ListErrorState title={t('detail.loadError')} onRetry={() => void load()} />
      ) : (
        <>
          <MeetupHero meetup={state.meetup} viewerTimeZone={timeZone}>
            {state.meetup.organizerName && (
              <p className="text-sm text-muted-foreground">{t('public.organiser', { name: state.meetup.organizerName })}</p>
            )}
          </MeetupHero>
          <MeetupStatGrid meetup={state.meetup} />
          {state.meetup.description && (
            <MeetupSection title={t('detail.description')}>
              <p className="whitespace-pre-wrap break-words">{state.meetup.description}</p>
            </MeetupSection>
          )}
          <MeetupSection title={t('detail.meetingPoint')}>
            <MeetupMeetingPoint
              meetingPointName={state.meetup.meetingPointName}
              latitude={state.meetup.meetingLatitude}
              longitude={state.meetup.meetingLongitude}
              municipality={state.meetup.municipality}
            />
          </MeetupSection>
          <MeetupSection title={t('detail.places')}>
            <CapacityMeter counts={state.meetup.counts} />
          </MeetupSection>
          {state.meetup.group && (
            <MeetupSection title={t('detail.group')}>
              <Link
                href={publicGroupPath(locale, state.meetup.group.slug)}
                className="flex min-h-11 items-center gap-3 rounded-xl font-bold hover:bg-muted"
              >
                <span className="flex size-12 items-center justify-center rounded-full bg-secondary-soft text-secondary" aria-hidden="true">
                  <UsersRound className="size-6" />
                </span>
                {state.meetup.group.name}
              </Link>
            </MeetupSection>
          )}
          <PublicMeetupCta meetupId={state.meetup.id} title={state.meetup.title} />
        </>
      )}
    </div>
  );
}
