'use client';

import { useLocale, useTranslations } from 'next-intl';
import { ListGrid } from '@/components/ui/ListGrid';
import { formatDayKey, groupMeetupsByDay, relativeDay, todayKey } from '@/lib/meetups';
import { MeetupCard, type MeetupCardData } from './MeetupCard';

/** "Today · Saturday 5 December" — the day key is already in the viewer's zone. */
export function useDayHeader(timeZone: string, now?: Date) {
  const t = useTranslations('meetups.dayHeader');
  const locale = useLocale();
  return (day: string) => {
    const relative = relativeDay(day, timeZone, now);
    const withYear = day.slice(0, 4) !== todayKey(timeZone, now).slice(0, 4);
    const date = formatDayKey(day, locale, { withYear });
    return relative ? t('relative', { relative: t(relative), date }) : date;
  };
}

/**
 * A meetup list grouped by day (in the viewer's zone, not UTC), one heading per day and the
 * cards of that day in a grid. Infinite scroll lives on the last group.
 */
export function MeetupDayGroups({
  items,
  hrefOf,
  timeZone,
  label,
  hasMore,
  loadingMore,
  onLoadMore,
  loadMoreError,
  onRetry,
  now,
}: {
  items: MeetupCardData[];
  hrefOf: (meetup: MeetupCardData) => string;
  timeZone: string;
  label: string;
  hasMore?: boolean;
  loadingMore?: boolean;
  onLoadMore?: () => void;
  loadMoreError?: string | null;
  onRetry?: () => void;
  now?: Date;
}) {
  const header = useDayHeader(timeZone, now);
  const groups = groupMeetupsByDay(items, timeZone);

  return (
    <div className="space-y-6" aria-label={label} role="region">
      {groups.map((group, index) => {
        const last = index === groups.length - 1;
        const headingId = `meetup-day-${group.day}-${index}`;
        return (
          <section key={`${group.day}-${index}`} aria-labelledby={headingId} className="space-y-3">
            <h2 id={headingId} className="text-sm font-extrabold uppercase tracking-wide text-muted-foreground first-letter:uppercase">
              {header(group.day)}
            </h2>
            <ListGrid
              label={header(group.day)}
              {...(last ? { hasMore, loadingMore, onLoadMore, loadMoreError, onRetry } : {})}
            >
              {group.items.map((meetup) => (
                <MeetupCard key={meetup.id} meetup={meetup} href={hrefOf(meetup)} timeZone={timeZone} />
              ))}
            </ListGrid>
          </section>
        );
      })}
    </div>
  );
}
