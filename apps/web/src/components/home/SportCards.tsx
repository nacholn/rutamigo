import Link from 'next/link';
import { useTranslations } from 'next-intl';
import { Backpack, Bike, CalendarDays, Footprints, Mountain, UsersRound, type LucideIcon } from 'lucide-react';
import { SPORT_DISCIPLINES, SPORT_SLUGS, type SportSlug } from '@rutamigo/config';
import { cn } from '@rutamigo/ui';
import { sportListPath } from '@/lib/home';

const ICONS: Record<SportSlug, LucideIcon> = {
  running: Footprints,
  trail: Mountain,
  trekking: Backpack,
  cycling: Bike,
};

/** Literal classes per sport so Tailwind can see them. */
const STYLE: Record<SportSlug, { bar: string; icon: string; chip: string; glow: string }> = {
  running: {
    bar: 'bg-sport-running',
    icon: 'bg-sport-running text-ink',
    chip: 'bg-sport-running-soft text-sport-running-strong',
    glow: 'group-hover:shadow-[0_24px_60px_-24px_var(--sport-running)]',
  },
  trail: {
    bar: 'bg-sport-trail',
    icon: 'bg-sport-trail text-ink',
    chip: 'bg-sport-trail-soft text-sport-trail-strong',
    glow: 'group-hover:shadow-[0_24px_60px_-24px_var(--sport-trail)]',
  },
  trekking: {
    bar: 'bg-sport-trekking',
    icon: 'bg-sport-trekking text-ink',
    chip: 'bg-sport-trekking-soft text-sport-trekking-strong',
    glow: 'group-hover:shadow-[0_24px_60px_-24px_var(--sport-trekking)]',
  },
  cycling: {
    bar: 'bg-sport-cycling',
    icon: 'bg-sport-cycling text-ink',
    chip: 'bg-sport-cycling-soft text-sport-cycling-strong',
    glow: 'group-hover:shadow-[0_24px_60px_-24px_var(--sport-cycling)]',
  },
};

const quickLink =
  'inline-flex min-h-11 flex-1 items-center justify-center gap-1.5 rounded-full border border-border px-3 text-sm font-bold text-foreground transition-colors hover:bg-muted [&_svg]:size-4';

/**
 * One card per sport with its disciplines and two quick links: the public meetups and groups
 * of that sport (`/es/citas?sport=…`, `/es/grupos?sport=…`). Compact: icon and name on one row. Sync on purpose (useTranslations works
 * in server components and keeps it testable).
 */
export function SportCards({ locale }: { locale: string }) {
  const t = useTranslations('sports');
  const links = useTranslations('home.sportLinks');

  return (
    <section id="sports" className="scroll-mt-8 py-20">
      <div className="container-page">
        <div className="max-w-2xl">
          <h2 className="text-3xl font-black sm:text-5xl">{t('title')}</h2>
          <p className="mt-4 text-lg text-muted-foreground">{t('subtitle')}</p>
        </div>

        <ul className="mt-10 grid gap-4 sm:grid-cols-2 xl:grid-cols-4">
          {SPORT_SLUGS.map((sport) => {
            const Icon = ICONS[sport];
            const s = STYLE[sport];
            return (
              <li key={sport} className="group">
                <article
                  className={cn(
                    'relative flex h-full flex-col overflow-hidden rounded-[1.5rem] border border-border bg-card p-5 shadow-card transition-all duration-300 group-hover:-translate-y-1',
                    s.glow
                  )}
                >
                  <div className={cn('absolute inset-x-0 top-0 h-1.5', s.bar)} aria-hidden="true" />
                  <div className="flex items-center gap-3">
                    <span
                      className={cn(
                        'flex size-11 shrink-0 items-center justify-center rounded-xl transition-transform duration-300 group-hover:-rotate-6',
                        s.icon
                      )}
                    >
                      <Icon className="size-6" aria-hidden="true" />
                    </span>
                    <div className="min-w-0">
                      <h3 className="text-xl font-extrabold leading-tight">{t(`${sport}.name`)}</h3>
                      <p className="text-[0.7rem] font-bold uppercase tracking-widest text-foreground/60">
                        {t(`${sport}.metric`)}
                      </p>
                    </div>
                  </div>
                  <p className="mt-3 text-sm text-muted-foreground">{t(`${sport}.tagline`)}</p>
                  <div className="mt-auto pt-4">
                    <p className="sr-only">{t('disciplinesLabel')}</p>
                    <ul className="flex flex-wrap gap-1.5">
                      {SPORT_DISCIPLINES[sport].map((d) => (
                        <li key={d} className={cn('rounded-full px-2.5 py-0.5 text-xs font-bold', s.chip)}>
                          {t(`disciplines.${sport}.${d}`)}
                        </li>
                      ))}
                    </ul>
                    <div className="mt-4 flex gap-2">
                      <Link
                        href={sportListPath(locale, 'meetups', sport)}
                        aria-label={links('meetupsLabel', { sport: t(`${sport}.name`) })}
                        className={quickLink}
                      >
                        <CalendarDays aria-hidden="true" />
                        {links('meetups')}
                      </Link>
                      <Link
                        href={sportListPath(locale, 'groups', sport)}
                        aria-label={links('groupsLabel', { sport: t(`${sport}.name`) })}
                        className={quickLink}
                      >
                        <UsersRound aria-hidden="true" />
                        {links('groups')}
                      </Link>
                    </div>
                  </div>
                </article>
              </li>
            );
          })}
        </ul>
      </div>
    </section>
  );
}
