import type { Metadata } from 'next';
import { getTranslations, setRequestLocale } from 'next-intl/server';
import { Facts } from '@/components/home/Facts';
import { Hero } from '@/components/home/Hero';
import { HowItWorks } from '@/components/home/HowItWorks';
import { JoinCta } from '@/components/home/JoinCta';
import { PopularGroups } from '@/components/home/PopularGroups';
import { SportCards } from '@/components/home/SportCards';
import { UpcomingMeetups } from '@/components/home/UpcomingMeetups';
import { SiteFooter } from '@/components/layout/SiteFooter';
import { SiteHeader } from '@/components/layout/SiteHeader';
import { locales } from '@/i18n';
import { getLandingData } from '@/lib/landing-data';
import { jsonLdHtml, organizationLd, websiteLd } from '@/lib/structured-data';

/** ISR: rebuilt at most every 5 minutes (= LANDING_REVALIDATE; a segment option must be a literal). */
export const revalidate = 300;

export async function generateMetadata(props: { params: Promise<{ locale: string }> }): Promise<Metadata> {
  const { locale } = await props.params;
  const t = await getTranslations({ locale, namespace: 'meta' });
  return {
    title: { absolute: t('title') },
    description: t('description'),
    alternates: {
      canonical: `/${locale}`,
      languages: Object.fromEntries(locales.map((l) => [l, `/${l}`])),
    },
    openGraph: { url: `/${locale}`, title: t('title'), description: t('description') },
  };
}

/**
 * Public landing (docs/features/FEATURE_HOME.md): static marketing sections plus the next
 * public meetups and groups, read on the server (INTERNAL_API_URL) with ISR. If the API is
 * down those sections are left out and the rest still renders.
 */
export default async function HomePage(props: { params: Promise<{ locale: string }> }) {
  const { locale } = await props.params;
  setRequestLocale(locale);
  const [{ meetups, groups }, t] = await Promise.all([
    getLandingData(),
    getTranslations({ locale, namespace: 'meta' }),
  ]);
  const jsonLd = [organizationLd(t('description')), websiteLd(locale, t('description'))];

  return (
    <>
      <script type="application/ld+json" dangerouslySetInnerHTML={{ __html: jsonLdHtml(jsonLd) }} />
      <SiteHeader locale={locale} />
      <main>
        <Hero />
        <Facts />
        <UpcomingMeetups meetups={meetups} locale={locale} />
        <PopularGroups groups={groups} locale={locale} />
        <SportCards locale={locale} />
        <HowItWorks />
        <JoinCta />
      </main>
      <SiteFooter />
    </>
  );
}
