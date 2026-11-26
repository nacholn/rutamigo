import { setRequestLocale } from 'next-intl/server';
import { Facts } from '@/components/home/Facts';
import { Hero } from '@/components/home/Hero';
import { HowItWorks } from '@/components/home/HowItWorks';
import { JoinCta } from '@/components/home/JoinCta';
import { SportCards } from '@/components/home/SportCards';
import { SiteFooter } from '@/components/layout/SiteFooter';
import { SiteHeader } from '@/components/layout/SiteHeader';

export default async function HomePage(props: { params: Promise<{ locale: string }> }) {
  const { locale } = await props.params;
  setRequestLocale(locale);

  return (
    <>
      <SiteHeader locale={locale} />
      <main>
        <Hero />
        <Facts />
        <SportCards />
        <HowItWorks />
        <JoinCta />
      </main>
      <SiteFooter />
    </>
  );
}
