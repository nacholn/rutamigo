import Link from 'next/link';
import { useTranslations } from 'next-intl';
import { ArrowRight, CalendarDays, MapPin, Users } from 'lucide-react';
import { publicPath, type PublicMeetupSummary } from '@rutamigo/config';
import { SportBadge, cn } from '@rutamigo/ui';
import { ResponsiveImage } from '@/components/images/ResponsiveImage';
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
        <ul className="mt-10 grid gap-6 sm:grid-cols-2 lg:grid-cols-3">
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

/** Cover (photo or the sport's tint), sport, date in the meetup's own zone, town and seats. */
export function LandingMeetupCard({ meetup, locale }: { meetup: PublicMeetupSummary; locale: string }) {
  const t = useTranslations('home.meetups');
  const sportsT = useTranslations('sports');
  const seats = seatsState(meetup.counts);
  const sportName = meetup.discipline
    ? sportsT(`disciplines.${meetup.sport}.${meetup.discipline}`)
    : sportsT(`${meetup.sport}.name`);

  return (
    <article className="group relative flex h-full flex-col overflow-hidden rounded-[1.75rem] border border-border bg-card shadow-card transition-transform duration-300 hover:-translate-y-1">
      <div className={cn('relative aspect-[16/9] overflow-hidden', SPORT_AVATAR_TINT[meetup.sport])}>
        {meetup.mainImagePathBase ? (
          <ResponsiveImage
            pathBase={meetup.mainImagePathBase}
            alt=""
            size="medium"
            sizes="(min-width: 1024px) 33vw, (min-width: 640px) 50vw, 100vw"
            className="absolute inset-0 size-full"
          />
        ) : (
          <div className="absolute inset-0 bg-gradient-route opacity-25" aria-hidden="true" />
        )}
        <div className="absolute left-4 top-4">
          <SportBadge sport={meetup.sport} variant="solid">
            {sportName}
          </SportBadge>
        </div>
      </div>
      <div className="flex flex-1 flex-col p-5">
        <h3 className="text-lg font-extrabold leading-tight">
          <Link
            href={publicMeetupPath(locale, meetup.slug)}
            className="after:absolute after:inset-0 after:content-[''] focus-visible:outline-none focus-visible:after:rounded-[1.75rem] focus-visible:after:ring-2 focus-visible:after:ring-ring"
          >
            {meetup.title}
          </Link>
        </h3>
        <ul className="mt-3 space-y-1.5 text-sm font-medium text-muted-foreground">
          <li className="flex items-center gap-2">
            <CalendarDays className="size-4 shrink-0 text-primary" aria-hidden="true" />
            <time dateTime={meetup.startsAt} className="tabular">
              {formatMeetupShort(meetup.startsAt, locale, meetup.timezone)}
            </time>
          </li>
          <li className="flex min-w-0 items-center gap-2">
            <MapPin className="size-4 shrink-0 text-primary" aria-hidden="true" />
            <span className="truncate">{meetup.municipality.name}</span>
          </li>
        </ul>
        <p
          className={cn(
            'mt-auto flex items-center gap-1.5 pt-4 text-sm font-bold tabular',
            seats.key === 'full' ? 'text-destructive' : 'text-foreground'
          )}
        >
          <Users className="size-4" aria-hidden="true" />
          {t(seats.key, { count: seats.count })}
        </p>
      </div>
    </article>
  );
}
