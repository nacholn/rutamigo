'use client';

import { useEffect, useState } from 'react';
import { CalendarDays, MapPin, Mountain, Timer, Users } from 'lucide-react';
import type { SportSlug } from '@rutamigo/config';
import { SportBadge, cn } from '@rutamigo/ui';

/** One illustrative meetup (sample content from `hero.cards.<sport>`). */
export interface HeroSampleCard {
  sport: SportSlug;
  label: string;
  title: string;
  when: string;
  where: string;
  distance: string;
  elevation: string;
  pace: string;
  going: string;
  seats: string;
  badge: string;
}

export interface HeroCarouselLabels {
  label: string;
  distance: string;
  elevation: string;
  pace: string;
  /** «Ver ejemplo de {sport}», already filled per card. */
  show: string[];
}

/** Literal classes per sport so Tailwind can see them. */
const ELEVATION_ICON: Record<SportSlug, string> = {
  running: 'text-sport-running-strong',
  trail: 'text-sport-trail-strong',
  trekking: 'text-sport-trekking-strong',
  cycling: 'text-sport-cycling-strong',
};

const AVATARS = ['bg-coral', 'bg-grape', 'bg-sport-trekking', 'bg-berry'];

export const HERO_CAROUSEL_INTERVAL_MS = 6000;

const prefersReducedMotion = () =>
  typeof window !== 'undefined' &&
  typeof window.matchMedia === 'function' &&
  window.matchMedia('(prefers-reduced-motion: reduce)').matches;

/**
 * The hero's sample meetup card, one per sport, cross-fading every few seconds. Pauses while
 * hovered or focused and never moves on its own with prefers-reduced-motion; the dots pick a
 * card. All cards share one grid cell, so the height never jumps.
 */
export function HeroMeetupCarousel({
  cards,
  labels,
  intervalMs = HERO_CAROUSEL_INTERVAL_MS,
}: {
  cards: HeroSampleCard[];
  labels: HeroCarouselLabels;
  intervalMs?: number;
}) {
  const [active, setActive] = useState(0);
  const [paused, setPaused] = useState(false);
  const [reduced, setReduced] = useState(true);

  useEffect(() => setReduced(prefersReducedMotion()), []);

  useEffect(() => {
    if (paused || reduced || cards.length < 2) return;
    const id = window.setInterval(() => setActive((i) => (i + 1) % cards.length), intervalMs);
    return () => window.clearInterval(id);
  }, [paused, reduced, cards.length, intervalMs]);

  const current = cards[active];
  if (!current) return null;

  return (
    <section
      aria-roledescription="carousel"
      aria-label={labels.label}
      className="relative mx-auto w-full max-w-sm lg:mx-0 lg:justify-self-end"
      onMouseEnter={() => setPaused(true)}
      onMouseLeave={() => setPaused(false)}
      onFocus={() => setPaused(true)}
      onBlur={() => setPaused(false)}
    >
      <div
        aria-hidden="true"
        className="ra-float absolute -right-6 -top-8 z-10 rounded-2xl bg-paper/10 px-4 py-3 text-sm font-bold text-sun backdrop-blur [--tilt:6deg]"
      >
        {current.badge}
      </div>
      <div className="ra-float grid [--tilt:-2deg] [animation-delay:-2s]">
        {cards.map((card, i) => (
          <article
            key={card.sport}
            aria-hidden={i !== active}
            inert={i !== active}
            data-testid={`hero-card-${card.sport}`}
            className={cn(
              'relative col-start-1 row-start-1 overflow-hidden rounded-[1.75rem] bg-paper p-6 text-ink shadow-raised transition-opacity duration-700 motion-reduce:transition-none',
              i === active ? 'opacity-100' : 'pointer-events-none opacity-0'
            )}
          >
            <div className="absolute inset-x-0 top-0 h-1.5 bg-gradient-route" aria-hidden="true" />
            <div className="flex items-center justify-between">
              <SportBadge sport={card.sport}>{card.label}</SportBadge>
              <span className="text-xs font-bold text-muted-foreground">{card.seats}</span>
            </div>
            <h2 className="mt-4 text-xl font-extrabold leading-tight">{card.title}</h2>
            <ul className="mt-4 space-y-2 text-sm font-medium text-muted-foreground">
              <li className="flex items-center gap-2">
                <CalendarDays className="size-4 text-primary" aria-hidden="true" />
                {card.when}
              </li>
              <li className="flex items-center gap-2">
                <MapPin className="size-4 text-primary" aria-hidden="true" />
                {card.where}
              </li>
            </ul>
            <dl className="mt-5 grid grid-cols-3 gap-2 rounded-2xl bg-muted p-3 text-center">
              <div>
                <dt className="sr-only">{labels.distance}</dt>
                <dd className="font-heading text-base font-bold tabular">{card.distance}</dd>
              </div>
              <div className="flex flex-col items-center">
                <dt className="sr-only">{labels.elevation}</dt>
                <dd className="flex items-center gap-1 font-heading text-base font-bold tabular">
                  <Mountain className={cn('size-4', ELEVATION_ICON[card.sport])} aria-hidden="true" />
                  {card.elevation}
                </dd>
              </div>
              <div className="flex flex-col items-center">
                <dt className="sr-only">{labels.pace}</dt>
                <dd className="flex items-center gap-1 text-xs font-bold tabular">
                  <Timer className="size-4 text-secondary" aria-hidden="true" />
                  {card.pace}
                </dd>
              </div>
            </dl>
            <div className="mt-5 flex items-center justify-between">
              <div className="flex -space-x-2" aria-hidden="true">
                {AVATARS.map((bg) => (
                  <span key={bg} className={`size-8 rounded-full border-2 border-paper ${bg}`} />
                ))}
              </div>
              <p className="flex items-center gap-1.5 text-sm font-bold">
                <Users className="size-4" aria-hidden="true" />
                {card.going}
              </p>
            </div>
          </article>
        ))}
      </div>
      {cards.length > 1 && (
        <div className="mt-5 flex justify-center gap-1 lg:justify-end">
          {cards.map((card, i) => (
            <button
              key={card.sport}
              type="button"
              onClick={() => setActive(i)}
              aria-label={labels.show[i]}
              aria-pressed={i === active}
              className="group flex size-11 items-center justify-center rounded-full"
            >
              <span
                className={cn(
                  'block h-2 rounded-full transition-all duration-300',
                  i === active ? 'w-6 bg-sun' : 'w-2 bg-paper/40 group-hover:bg-paper/70'
                )}
              />
            </button>
          ))}
        </div>
      )}
    </section>
  );
}
