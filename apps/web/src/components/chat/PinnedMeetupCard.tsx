'use client';

import { useEffect, useState } from 'react';
import Link from 'next/link';
import { ChevronDown, ChevronUp, MapPin, Users } from 'lucide-react';
import { useLocale, useTranslations } from 'next-intl';
import type { ConversationDetail, MeetupCounts, MeetupStatus, MeetupSummary, ParticipantStatus, SportSlug } from '@rutamigo/config';
import { SportBadge, cn } from '@rutamigo/ui';
import { Button } from '@/components/ui/form';
import { IconButton } from '@/components/ui/IconButton';
import { useMeetupActions } from '@/hooks/useMeetupActions';
import { useMeetupDetail } from '@/hooks/useMeetupDetail';
import { fetchCursorPage } from '@/hooks/usePagedList';
import { haptic } from '@/lib/haptics';
import { formatMeetupShort, privateMeetupPath } from '@/lib/meetups';

/** What the strip needs from a meetup (summary in group chats, detail in meetup chats). */
export interface PinnedMeetup {
  id: string;
  title: string;
  sport: SportSlug;
  startsAt: string;
  status: MeetupStatus;
  counts: MeetupCounts;
  myStatus: ParticipantStatus | null;
  isOrganizer: boolean;
  place: string | null;
  cancellationReason?: string | null;
}

const SPORT_BORDER: Record<SportSlug, string> = {
  running: 'border-sport-running',
  trail: 'border-sport-trail',
  trekking: 'border-sport-trekking',
  cycling: 'border-sport-cycling',
};

const COLLAPSE_KEY = 'ra-chat-pinned-collapsed:';

function readCollapsed(conversationId: string): boolean {
  try {
    return sessionStorage.getItem(COLLAPSE_KEY + conversationId) === '1';
  } catch {
    return false;
  }
}

function writeCollapsed(conversationId: string, collapsed: boolean): void {
  try {
    if (collapsed) sessionStorage.setItem(COLLAPSE_KEY + conversationId, '1');
    else sessionStorage.removeItem(COLLAPSE_KEY + conversationId);
  } catch {
    // Storage blocked (private mode): the strip just starts open next time.
  }
}

export function summaryToPinned(meetup: MeetupSummary): PinnedMeetup {
  return {
    id: meetup.id,
    title: meetup.title,
    sport: meetup.sport,
    startsAt: meetup.startsAt,
    status: meetup.status,
    counts: meetup.counts,
    myStatus: meetup.myStatus,
    isOrganizer: meetup.isOrganizer,
    place: meetup.municipality?.name ?? null,
  };
}

/**
 * The meetup pinned under the thread header (CHAT_UX.md, "Tarjeta fijada"): sport stripe, when,
 * where, seats and my status, with "Join" when I am not in yet. Collapsible per conversation.
 * Cancelled → destructive tint with the reason. `label` names the strip ("Next meetup" in groups).
 */
export function PinnedMeetupCard({
  meetup,
  conversationId,
  timeZone,
  label,
  onJoined,
}: {
  meetup: PinnedMeetup;
  conversationId: string;
  timeZone: string;
  label?: string;
  onJoined?: (status: ParticipantStatus, counts: MeetupCounts) => void;
}) {
  const t = useTranslations('chat.pinned');
  const m = useTranslations('meetups');
  const sports = useTranslations('sports');
  const locale = useLocale();
  const actions = useMeetupActions(meetup.id);
  const [collapsed, setCollapsed] = useState(false);
  useEffect(() => setCollapsed(readCollapsed(conversationId)), [conversationId]);

  const cancelled = meetup.status === 'cancelled';
  const occupied = meetup.counts.signedUp + meetup.counts.guests;
  const seats =
    meetup.counts.capacity === null
      ? m('capacity.unlimited', { occupied })
      : m('capacity.summary', { occupied, capacity: meetup.counts.capacity });
  const mine = meetup.isOrganizer ? m('myStatus.organiser') : meetup.myStatus ? m(`myStatus.${meetup.myStatus}`) : null;
  const canJoin = !cancelled && meetup.status === 'scheduled' && !meetup.myStatus && !meetup.isOrganizer;
  const full = meetup.counts.capacity !== null && occupied >= meetup.counts.capacity;
  const href = privateMeetupPath(locale, meetup.id);
  const when = formatMeetupShort(meetup.startsAt, locale, timeZone);

  const toggle = () => {
    setCollapsed((value) => {
      writeCollapsed(conversationId, !value);
      return !value;
    });
  };

  const join = async () => {
    const res = await actions.join();
    if (res.ok) {
      haptic('success');
      onJoined?.(res.data.status, res.data.counts);
    }
  };

  return (
    <section
      aria-label={label ?? t('label')}
      data-testid="pinned-meetup"
      className={cn(
        'shrink-0 border-b border-l-4 border-b-border px-3 py-2 sm:px-4',
        cancelled ? 'border-l-destructive bg-destructive-soft' : cn(SPORT_BORDER[meetup.sport], 'bg-card/95 backdrop-blur')
      )}
    >
      <div className="mx-auto flex max-w-3xl items-center gap-3">
        <Link href={href} className="press flex min-h-11 min-w-0 flex-1 flex-col justify-center rounded-xl" aria-label={t('open', { title: meetup.title })}>
          <span className="flex min-w-0 items-center gap-2 text-xs">
            {label && <span className="font-bold uppercase text-muted-foreground">{label}</span>}
            <SportBadge sport={meetup.sport}>{sports(`${meetup.sport}.name`)}</SportBadge>
            <span className="truncate font-heading text-sm font-bold tabular text-foreground">{when}</span>
          </span>
          {!collapsed && (
            <span className="mt-1 flex min-w-0 flex-wrap items-center gap-x-3 gap-y-0.5 text-sm text-muted-foreground">
              {label && <span className="w-full truncate font-bold text-foreground">{meetup.title}</span>}
              {cancelled ? (
                <span className="font-semibold text-destructive">
                  {m('status.cancelled')}
                  {meetup.cancellationReason ? `: «${meetup.cancellationReason}»` : ''}
                </span>
              ) : (
                <>
                  {meetup.place && (
                    <span className="inline-flex min-w-0 items-center gap-1">
                      <MapPin className="size-4 shrink-0" aria-hidden="true" />
                      <span className="truncate">{meetup.place}</span>
                    </span>
                  )}
                  <span className="inline-flex items-center gap-1 tabular">
                    <Users className="size-4 shrink-0" aria-hidden="true" />
                    {seats}
                  </span>
                  {mine && <span className="font-bold text-success">{mine}</span>}
                </>
              )}
            </span>
          )}
        </Link>
        {canJoin && !collapsed && (
          <Button
            variant="sun"
            className="h-11 shrink-0 px-4 text-sm"
            loading={actions.busy === 'join'}
            onClick={() => void join()}
          >
            {full ? t('joinWaitlist') : t('join')}
          </Button>
        )}
        <IconButton
          label={collapsed ? t('expand') : t('collapse')}
          icon={collapsed ? <ChevronDown /> : <ChevronUp />}
          aria-expanded={!collapsed}
          onClick={toggle}
          className="text-muted-foreground"
        />
      </div>
    </section>
  );
}

/** Meetup chats: the conversation's meetup, from GET /meetups/:id (meeting point, reason). */
function MeetupChatPin({ detail, timeZone }: { detail: ConversationDetail; timeZone: string }) {
  const { state, update } = useMeetupDetail(detail.meetup!.id);
  if (state.status !== 'ready') return null;
  const meetup = state.meetup;
  return (
    <PinnedMeetupCard
      conversationId={detail.id}
      timeZone={timeZone}
      meetup={{
        id: meetup.id,
        title: meetup.title,
        sport: meetup.sport,
        startsAt: meetup.startsAt,
        status: meetup.status,
        counts: meetup.counts,
        myStatus: meetup.myStatus,
        isOrganizer: meetup.isOrganizer,
        place: meetup.meetingPointName ?? meetup.municipality?.name ?? null,
        cancellationReason: meetup.cancellationReason,
      }}
      onJoined={(myStatus, counts) => update((current) => ({ ...current, myStatus, counts }))}
    />
  );
}

/** Group chats: the group's next meetup (GET /meetups?groupId=&limit=1); nothing when none. */
function GroupChatPin({ detail, timeZone }: { detail: ConversationDetail; timeZone: string }) {
  const t = useTranslations('chat.pinned');
  const groupId = detail.group!.id;
  const [meetup, setMeetup] = useState<PinnedMeetup | null>(null);
  useEffect(() => {
    let live = true;
    void fetchCursorPage<MeetupSummary>('/api/private/meetups', { groupId }, null, 1)
      .then((res) => {
        const next = res.ok ? res.data.items[0] : undefined;
        if (live) setMeetup(next ? summaryToPinned(next) : null);
      })
      .catch(() => undefined);
    return () => {
      live = false;
    };
  }, [groupId]);
  if (!meetup) return null;
  return (
    <PinnedMeetupCard
      conversationId={detail.id}
      timeZone={timeZone}
      meetup={meetup}
      label={t('nextMeetup')}
      onJoined={(myStatus, counts) => setMeetup((current) => (current ? { ...current, myStatus, counts } : current))}
    />
  );
}

/** The pinned strip of a thread: the meetup (meetup chats) or the next one (group chats). */
export function ThreadPin({ detail, timeZone }: { detail: ConversationDetail; timeZone: string }) {
  if (detail.kind === 'meetup' && detail.meetup) return <MeetupChatPin detail={detail} timeZone={timeZone} />;
  if (detail.kind === 'group' && detail.group) return <GroupChatPin detail={detail} timeZone={timeZone} />;
  return null;
}
