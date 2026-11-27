'use client';

import Link from 'next/link';
import { usePathname, useSearchParams } from 'next/navigation';
import { Compass, Trash2, UserRound, UsersRound } from 'lucide-react';
import { useLocale, useTranslations } from 'next-intl';
import type { MeetupDetail, MeetupGuest, MeetupParticipant, ParticipantStatus } from '@rutamigo/config';
import { cn } from '@rutamigo/ui';
import { StatusPill } from '@/components/groups/GroupCard';
import { MeetupNotFound, MeetupPageSkeleton, MeetupSection } from '@/components/meetups/MeetupStates';
import { UserListCard } from '@/components/people/UserListCard';
import { DetailSubheader } from '@/components/ui/DetailSubheader';
import { ListEmptyState, ListErrorState, ListGrid, ListSkeleton } from '@/components/ui/ListGrid';
import { buttonClass } from '@/components/ui/form';
import { useAuth } from '@/contexts/AuthContext';
import { useMeetupActions } from '@/hooks/useMeetupActions';
import { useMeetupDetail } from '@/hooks/useMeetupDetail';
import { usePagedList } from '@/hooks/usePagedList';
import { isMeetupManager, privateMeetupPath } from '@/lib/meetups';

const TABS: readonly ParticipantStatus[] = ['signed_up', 'waitlisted'];

/** Signed up / Waitlist (with positions) and the guests with who brought them. */
export function MeetupParticipantsView({ id }: { id: string }) {
  const t = useTranslations('meetups');
  const locale = useLocale();
  const { state, reload } = useMeetupDetail(id);

  if (state.status === 'loading') return <MeetupPageSkeleton />;
  if (state.status === 'notFound') {
    return (
      <div className="mx-auto max-w-3xl">
        <DetailSubheader title={t('participantsPage.title')} backFallbackHref={`/${locale}/private/meetups`} />
        <MeetupNotFound
          action={
            <Link href={`/${locale}/private/meetups`} className={buttonClass('sun')}>
              <Compass aria-hidden="true" />
              {t('notFound.action')}
            </Link>
          }
        />
      </div>
    );
  }
  if (state.status === 'error') {
    return <ListErrorState title={t('detail.loadError')} onRetry={() => void reload()} />;
  }
  return <Participants meetup={state.meetup} onGuestsChanged={() => void reload({ silent: true })} />;
}

function Participants({ meetup, onGuestsChanged }: { meetup: MeetupDetail; onGuestsChanged: () => void }) {
  const t = useTranslations('meetups.participantsPage');
  const locale = useLocale();
  const pathname = usePathname();
  const searchParams = useSearchParams();
  const tab: ParticipantStatus = searchParams.get('tab') === 'waitlisted' ? 'waitlisted' : 'signed_up';
  const list = usePagedList<MeetupParticipant>(`/api/private/meetups/${encodeURIComponent(meetup.id)}/participants`, { status: tab });
  const href = privateMeetupPath(locale, meetup.id);
  const counts = { signed_up: meetup.counts.signedUp, waitlisted: meetup.counts.waitlisted };

  return (
    <div className="mx-auto max-w-3xl space-y-6">
      <DetailSubheader title={t('title')} backFallbackHref={href} />
      <div>
        <h1 className="text-3xl font-black sm:text-4xl">{t('title')}</h1>
        <p className="mt-1 text-muted-foreground">{meetup.title}</p>
      </div>

      <nav aria-label={t('tabsLabel')} className="overflow-x-auto">
        <ul className="flex min-w-max gap-1 rounded-full bg-muted p-1">
          {TABS.map((key) => (
            <li key={key} className="flex-1">
              <Link
                href={key === 'signed_up' ? pathname : `${pathname}?tab=${key}`}
                replace
                scroll={false}
                aria-current={key === tab ? 'page' : undefined}
                className={cn(
                  'flex min-h-11 items-center justify-center gap-2 rounded-full px-4 text-sm font-bold transition-colors',
                  key === tab ? 'bg-ink text-paper shadow-card' : 'text-muted-foreground hover:text-foreground'
                )}
              >
                {t(`tabs.${key}`)}
                <span className="tabular">{counts[key]}</span>
              </Link>
            </li>
          ))}
        </ul>
      </nav>

      {list.status === 'loading' || list.status === 'idle' ? (
        <ListSkeleton count={4} />
      ) : list.status === 'error' ? (
        <ListErrorState onRetry={list.retry} />
      ) : list.items.length === 0 ? (
        <ListEmptyState icon={<UsersRound />} title={t(`empty.${tab}`)} />
      ) : (
        <ListGrid
          label={t(`tabs.${tab}`)}
          hasMore={list.hasMore}
          loadingMore={list.loadingMore}
          onLoadMore={list.loadMore}
          loadMoreError={list.loadMoreError}
          onRetry={list.retry}
        >
          {list.items.map((p) => (
            <UserListCard
              key={p.userId}
              user={p}
              aside={
                p.isOrganizer ? (
                  <StatusPill tone="manager">{t('organiser')}</StatusPill>
                ) : p.waitlistPosition !== null ? (
                  <StatusPill tone="pending" className="tabular">
                    {t('position', { position: p.waitlistPosition })}
                  </StatusPill>
                ) : undefined
              }
            />
          ))}
        </ListGrid>
      )}

      {tab === 'signed_up' && <Guests meetup={meetup} participants={list.items} onChanged={onGuestsChanged} />}
    </div>
  );
}

function Guests({
  meetup,
  participants,
  onChanged,
}: {
  meetup: MeetupDetail;
  participants: MeetupParticipant[];
  onChanged: () => void;
}) {
  const t = useTranslations('meetups.participantsPage');
  const { user } = useAuth();
  const actions = useMeetupActions(meetup.id);
  const manager = isMeetupManager(meetup);
  const names = new Map([...meetup.participants, ...participants].map((p) => [p.userId, p.name]));

  if (meetup.guests.length === 0) return null;

  const removable = (g: MeetupGuest) => meetup.status === 'scheduled' && (manager || (user && g.addedBy === user.id));

  return (
    <MeetupSection title={t('guests', { count: meetup.guests.length })}>
      <ul className="divide-y divide-border">
        {meetup.guests.map((g) => (
          <li key={g.id} className="flex min-h-14 items-center gap-3 py-2">
            <span className="flex size-10 shrink-0 items-center justify-center rounded-full bg-muted" aria-hidden="true">
              <UserRound className="size-5" />
            </span>
            <div className="min-w-0 flex-1">
              <p className="truncate font-bold">{g.name}</p>
              <p className="truncate text-sm text-muted-foreground">
                {g.addedBy && names.get(g.addedBy) ? t('addedBy', { name: names.get(g.addedBy)! }) : t('addedByUnknown')}
              </p>
            </div>
            {removable(g) && (
              <button
                type="button"
                aria-label={t('removeGuest', { name: g.name })}
                disabled={actions.busy !== null}
                onClick={async () => {
                  const res = await actions.removeGuest(g.id);
                  if (res.ok) onChanged();
                }}
                className="inline-flex size-11 items-center justify-center rounded-full text-destructive hover:bg-destructive-soft disabled:opacity-50"
              >
                <Trash2 className="size-5" aria-hidden="true" />
              </button>
            )}
          </li>
        ))}
      </ul>
    </MeetupSection>
  );
}
