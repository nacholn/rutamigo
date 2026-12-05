import Link from 'next/link';
import { useTranslations } from 'next-intl';
import { ArrowRight, CalendarDays, MapPin, Users } from 'lucide-react';
import { publicPath, type PublicMeetupSummary } from '@rutamigo/config';
import { SportBadge, cn } from '@rutamigo/ui';
import { ResponsiveImage } from '@/components/images/ResponsiveImage';
import { ListCardShell } from '@/components/ui/ListCardShell';
import { seatsState } from '@/lib/home';
import { formatMeetupShort, publicMeetupPath } from '@/lib/meetups';
import { SPORT_AVATAR_TINT } from '@/lib/social';

/**
 * Landing: the next public meetups, rendered on the server from ISR data. `null` (API down) or
 * an empty list hides the whole section; the page still renders.
 */
export function UpcomingMeetups({ meetups, locale }: { meetups: PublicMeetupSummary[] | null; locale: string }) {
  const t = useTranslations('home.meetups');
  if (!meetups || meetups.length === 0) return null;

  return (
    <section id="meetups" aria-labelledby="landing-meetups" className="scroll-mt-8 py-20">
      <div className="container-page">
        <SectionHeader
          id="landing-meetups"
          title={t('title')}
          subtitle={t('subtitle')}
          seeAll={{ href: publicPath(locale, 'meetups'), label: t('seeAll') }}
        />
        <ul className="mt-10 grid gap-4 md:grid-cols-2 lg:grid-cols-3">
          {meetups.map((meetup) => (
            <li key={meetup.id} className="min-w-0">
              <LandingMeetupCard meetup={meetup} locale={locale} />
            </li>
          ))}
        </ul>
      </div>
    </section>
  );
}

/** Title, one line and "See all" of a live landing section. */
export function SectionHeader({
  id,
  title,
  subtitle,
  seeAll,
}: {
  id: string;
  title: string;
  subtitle: string;
  seeAll: { href: string; label: string };
}) {
  return (
    <div className="flex flex-wrap items-end justify-between gap-4">
      <div className="max-w-2xl">
        <h2 id={id} className="text-3xl font-black sm:text-5xl">
          {title}
        </h2>
        <p className="mt-4 text-lg text-muted-foreground">{subtitle}</p>
      </div>
      <Link
        href={seeAll.href}
        className="group inline-flex min-h-11 items-center gap-2 rounded-full px-4 font-bold text-primary hover:bg-primary-soft"
      >
        {seeAll.label}
        <ArrowRight className="size-5 transition-transform group-hover:translate-x-1" aria-hidden="true" />
      </Link>
    </div>
  );
}

/**
 * Compact card (same shell and size as the group cards): photo or the sport's tint on the
 * left, sport and date in the meetup's own zone, title, town and seats.
 */
export function LandingMeetupCard({ meetup, locale }: { meetup: PublicMeetupSummary; locale: string }) {
  const t = useTranslations('home.meetups');
  const sportsT = useTranslations('sports');
  const seats = seatsState(meetup.counts);
  const sportName = meetup.discipline
    ? sportsT(`disciplines.${meetup.sport}.${meetup.discipline}`)
    : sportsT(`${meetup.sport}.name`);

  return (
    <ListCardShell
      href={publicMeetupPath(locale, meetup.slug)}
      title={meetup.title}
      thumbnail={
        meetup.mainImagePathBase ? (
          <ResponsiveImage pathBase={meetup.mainImagePathBase} alt="" size="small" sizes="96px" className="absolute inset-0 size-full" />
        ) : (
          <CalendarDays />
        )
      }
      thumbnailClassName={SPORT_AVATAR_TINT[meetup.sport]}
      meta={
        <>
          <SportBadge sport={meetup.sport}>{sportName}</SportBadge>
          <time dateTime={meetup.startsAt} className="font-semibold text-muted-foreground tabular">
            {formatMeetupShort(meetup.startsAt, locale, meetup.timezone)}
          </time>
        </>
      }
      subtitle={
        <span className="flex min-w-0 items-center gap-x-1.5">
          <span className="inline-flex min-w-0 items-center gap-1">
            <MapPin className="size-4 shrink-0" aria-hidden="true" />
            <span className="truncate">{meetup.municipality.name}</span>
          </span>
          <span aria-hidden="true">·</span>
          <span
            className={cn(
              'inline-flex shrink-0 items-center gap-1 font-semibold tabular',
              seats.key === 'full' ? 'text-destructive' : 'text-foreground'
            )}
          >
            <Users className="size-4" aria-hidden="true" />
            {t(seats.key, { count: seats.count })}
          </span>
        </span>
      }
    />
  );
}
