import { getTranslations } from 'next-intl/server';
import { Backpack, Bike, Footprints, Mountain, type LucideIcon } from 'lucide-react';
import { SPORT_DISCIPLINES, SPORT_SLUGS, type SportSlug } from '@rutamigo/config';
import { cn } from '@rutamigo/ui';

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

export async function SportCards() {
  const t = await getTranslations('sports');

  return (
    <section id="sports" className="scroll-mt-8 py-24">
      <div className="container-page">
        <div className="max-w-2xl">
          <h2 className="text-3xl font-black sm:text-5xl">{t('title')}</h2>
          <p className="mt-4 text-lg text-muted-foreground">{t('subtitle')}</p>
        </div>

        <ul className="mt-14 grid gap-6 md:grid-cols-2 xl:grid-cols-4">
          {SPORT_SLUGS.map((sport) => {
            const Icon = ICONS[sport];
            const s = STYLE[sport];
            return (
              <li key={sport} className="group">
                <article
                  className={cn(
                    'relative flex h-full flex-col overflow-hidden rounded-[1.75rem] border border-border bg-card p-7 shadow-card transition-all duration-300 group-hover:-translate-y-1.5',
                    s.glow
                  )}
                >
                  <div className={cn('absolute inset-x-0 top-0 h-1.5', s.bar)} aria-hidden="true" />
                  <span
                    className={cn(
                      'flex size-14 items-center justify-center rounded-2xl transition-transform duration-300 group-hover:-rotate-6',
                      s.icon
                    )}
                  >
                    <Icon className="size-7" aria-hidden="true" />
                  </span>
                  <h3 className="mt-6 text-2xl font-extrabold">{t(`${sport}.name`)}</h3>
                  <p className="mt-2 text-muted-foreground">{t(`${sport}.tagline`)}</p>
                  <p className="mt-4 text-xs font-bold uppercase tracking-widest text-foreground/60">
                    {t(`${sport}.metric`)}
                  </p>
                  <div className="mt-auto pt-6">
                    <p className="sr-only">{t('disciplinesLabel')}</p>
                    <ul className="flex flex-wrap gap-2">
                      {SPORT_DISCIPLINES[sport].map((d) => (
                        <li key={d} className={cn('rounded-full px-3 py-1 text-xs font-bold', s.chip)}>
                          {t(`disciplines.${sport}.${d}`)}
                        </li>
                      ))}
                    </ul>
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
