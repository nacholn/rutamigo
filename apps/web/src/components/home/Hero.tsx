import { getLocale, getTranslations } from 'next-intl/server';
import { SPORT_SLUGS } from '@rutamigo/config';
import { AccountCta } from './AccountCta';
import { HeroMeetupCarousel, type HeroSampleCard } from './HeroMeetupCarousel';

/** The route that draws itself across the hero. Same path feeds the moving runner dot. */
const ROUTE_PATH =
  'M-40 618 C 160 606 280 566 440 586 S 660 632 820 556 S 990 330 1130 352 S 1320 420 1480 320';

/** Dark hero: headline, CTAs, animated route and a carousel of sample meetups (one per sport). */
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

        <SampleMeetups />
      </div>
    </section>
  );
}

/** Sample cards of the carousel, one per sport (`hero.cards.<sport>`). */
async function SampleMeetups() {
  const t = await getTranslations('hero');
  const cards: HeroSampleCard[] = SPORT_SLUGS.map((sport) => ({
    sport,
    label: t(`cards.${sport}.sport`),
    title: t(`cards.${sport}.title`),
    when: t(`cards.${sport}.when`),
    where: t(`cards.${sport}.where`),
    distance: t(`cards.${sport}.distance`),
    elevation: t(`cards.${sport}.elevation`),
    pace: t(`cards.${sport}.pace`),
    going: t(`cards.${sport}.going`),
    seats: t(`cards.${sport}.seats`),
    badge: t(`cards.${sport}.badge`),
  }));
  return (
    <HeroMeetupCarousel
      cards={cards}
      labels={{
        label: t('cardLabels.label'),
        distance: t('cardLabels.distance'),
        elevation: t('cardLabels.elevation'),
        pace: t('cardLabels.pace'),
        show: cards.map((c) => t('cardLabels.show', { sport: c.label })),
      }}
    />
  );
}
