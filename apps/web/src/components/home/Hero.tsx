import { getLocale, getTranslations } from 'next-intl/server';
import { CalendarDays, MapPin, Mountain, Timer, Users } from 'lucide-react';
import { SportBadge } from '@rutamigo/ui';
import { AccountCta } from './AccountCta';

/** The route that draws itself across the hero. Same path feeds the moving runner dot. */
const ROUTE_PATH =
  'M-40 618 C 160 606 280 566 440 586 S 660 632 820 556 S 990 330 1130 352 S 1320 420 1480 320';

/** Dark hero: headline, CTAs, animated route and a sample meetup card. */
export async function Hero() {
  const t = await getTranslations('hero');
  const locale = await getLocale();

  return (
    <section className="relative isolate overflow-hidden bg-ink text-paper">
      {/* Glows in the brand colours */}
      <div aria-hidden="true" className="pointer-events-none absolute inset-0 -z-10">
        <div className="ra-breathe absolute -left-40 top-10 size-[34rem] rounded-full bg-coral/40 blur-[120px]" />
        <div className="ra-breathe absolute -right-32 top-40 size-[30rem] rounded-full bg-grape/50 blur-[120px] [animation-delay:-3s]" />
        <div className="ra-breathe absolute bottom-[-12rem] left-1/3 size-[26rem] rounded-full bg-berry/30 blur-[120px] [animation-delay:-6s]" />
      </div>

      {/* Contour lines + the route */}
      <svg
        aria-hidden="true"
        viewBox="0 0 1440 640"
        preserveAspectRatio="xMidYMid slice"
        className="absolute inset-0 -z-10 h-full w-full"
      >
        <defs>
          <linearGradient id="hero-route" x1="0" x2="1" y1="0" y2="0">
            <stop offset="0" stopColor="var(--brand-coral)" />
            <stop offset="0.5" stopColor="var(--brand-berry)" />
            <stop offset="1" stopColor="var(--brand-sun)" />
          </linearGradient>
        </defs>
        <g fill="none" stroke="var(--brand-paper)" strokeOpacity="0.06" strokeWidth="1.5">
          {[0, 1, 2, 3, 4, 5, 6].map((i) => (
            <path
              key={i}
              d={`M-40 ${180 + i * 70} C 240 ${120 + i * 70} 480 ${260 + i * 70} 760 ${190 + i * 70} S 1240 ${120 + i * 70} 1480 ${200 + i * 70}`}
            />
          ))}
        </g>
        <path
          d={ROUTE_PATH}
          fill="none"
          stroke="url(#hero-route)"
          strokeWidth="6"
          strokeLinecap="round"
          strokeDasharray="2 16"
          strokeOpacity="0.35"
        />
        <path
          d={ROUTE_PATH}
          fill="none"
          stroke="url(#hero-route)"
          strokeWidth="6"
          strokeLinecap="round"
          className="ra-draw"
          style={{ ['--len' as string]: 1700 }}
        />
        <g className="ra-runner">
          <circle r="11" fill="var(--brand-sun)" />
          <circle r="22" fill="var(--brand-sun)" opacity="0.25" />
          <animateMotion dur="9s" repeatCount="indefinite" path={ROUTE_PATH} begin="2.4s" />
        </g>
      </svg>

      <div className="container-page grid items-center gap-14 pb-24 pt-36 lg:grid-cols-[1.15fr_0.85fr] lg:pb-32 lg:pt-44">
        <div>
          <p className="ra-rise mb-6 inline-flex items-center gap-2 rounded-full border border-paper/15 bg-paper/5 px-4 py-1.5 text-xs font-bold uppercase tracking-[0.2em] text-sun backdrop-blur">
            <span className="size-1.5 rounded-full bg-sun" aria-hidden="true" />
            {t('eyebrow')}
          </p>
          <h1 className="ra-rise text-[2.6rem] font-black leading-[1.02] sm:text-6xl lg:text-7xl [--d:80ms]">
            {t('title1')}
            <br />
            <span className="text-gradient-route">{t('title2')}</span>{' '}
            <span className="text-gradient-route">{t('title3')}</span>
          </h1>
          <p className="ra-rise mt-6 max-w-xl text-lg text-paper/75 [--d:160ms]">{t('subtitle')}</p>
          <div className="ra-rise mt-10 flex flex-wrap gap-4 [--d:240ms]">
            <AccountCta
              locale={locale}
              labels={{ register: t('cta'), onboarding: t('ctaOnboarding'), meetups: t('ctaSignedIn') }}
              className="group inline-flex h-14 items-center gap-2 rounded-full bg-sun px-7 text-base font-extrabold text-ink shadow-glow transition-transform hover:-translate-y-0.5"
              iconClassName="size-5 transition-transform group-hover:translate-x-1"
            />
            <a
              href="#sports"
              className="inline-flex h-14 items-center rounded-full border border-paper/25 px-7 text-base font-bold text-paper transition-colors hover:bg-paper/10"
            >
              {t('secondary')}
            </a>
          </div>
        </div>

        <MeetupCard />
      </div>
    </section>
  );
}

/** Illustrative meetup card (sample content, shows what a Rutamigo meetup looks like). */
async function MeetupCard() {
  const t = await getTranslations('hero.card');
  const avatars = ['bg-coral', 'bg-grape', 'bg-sport-trekking', 'bg-berry'];

  return (
    <div className="relative mx-auto w-full max-w-sm lg:mx-0 lg:justify-self-end">
      <div
        aria-hidden="true"
        className="ra-float absolute -right-6 -top-8 rounded-2xl bg-paper/10 px-4 py-3 text-sm font-bold backdrop-blur [--tilt:6deg]"
      >
        <span className="text-sun">+820 m</span> ⛰️
      </div>
      <article className="ra-float relative overflow-hidden rounded-[1.75rem] bg-paper p-6 text-ink shadow-raised [--tilt:-2deg] [animation-delay:-2s]">
        <div className="absolute inset-x-0 top-0 h-1.5 bg-gradient-route" aria-hidden="true" />
        <div className="flex items-center justify-between">
          <SportBadge sport="trail">{t('sport')}</SportBadge>
          <span className="text-xs font-bold text-muted-foreground">{t('seats')}</span>
        </div>
        <h2 className="mt-4 text-xl font-extrabold leading-tight">{t('title')}</h2>
        <ul className="mt-4 space-y-2 text-sm font-medium text-muted-foreground">
          <li className="flex items-center gap-2">
            <CalendarDays className="size-4 text-primary" aria-hidden="true" />
            {t('when')}
          </li>
          <li className="flex items-center gap-2">
            <MapPin className="size-4 text-primary" aria-hidden="true" />
            {t('where')}
          </li>
        </ul>
        <dl className="mt-5 grid grid-cols-3 gap-2 rounded-2xl bg-muted p-3 text-center">
          <div>
            <dt className="sr-only">Distance</dt>
            <dd className="font-heading text-base font-bold tabular">{t('distance')}</dd>
          </div>
          <div className="flex flex-col items-center">
            <dt className="sr-only">Elevation</dt>
            <dd className="flex items-center gap-1 font-heading text-base font-bold tabular">
              <Mountain className="size-4 text-sport-trail-strong" aria-hidden="true" />
              {t('elevation')}
            </dd>
          </div>
          <div className="flex flex-col items-center">
            <dt className="sr-only">Pace</dt>
            <dd className="flex items-center gap-1 text-xs font-bold tabular">
              <Timer className="size-4 text-secondary" aria-hidden="true" />
              {t('pace')}
            </dd>
          </div>
        </dl>
        <div className="mt-5 flex items-center justify-between">
          <div className="flex -space-x-2" aria-hidden="true">
            {avatars.map((bg) => (
              <span key={bg} className={`size-8 rounded-full border-2 border-paper ${bg}`} />
            ))}
          </div>
          <p className="flex items-center gap-1.5 text-sm font-bold">
            <Users className="size-4" aria-hidden="true" />
            18 {t('going')}
          </p>
        </div>
      </article>
    </div>
  );
}
