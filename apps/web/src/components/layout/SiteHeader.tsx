import Link from 'next/link';
import { getTranslations } from 'next-intl/server';
import { SUPPORTED_LOCALES } from '@rutamigo/config';
import { Logo, cn } from '@rutamigo/ui';
import { HeaderAccountLinks } from './HeaderAccountLinks';

/** Transparent header over the dark hero: logo, anchors, language switch and CTA. */
export async function SiteHeader({ locale }: { locale: string }) {
  const t = await getTranslations('nav');

  return (
    <header className="absolute inset-x-0 top-0 z-30">
      <div className="container-page flex h-header items-center justify-between gap-4">
        <Link href={`/${locale}`} className="rounded-lg text-paper" aria-label="Rutamigo">
          <Logo markClassName="size-9" textClassName="text-xl sm:text-2xl" />
        </Link>

        <nav className="hidden items-center gap-8 text-sm font-semibold text-paper/80 md:flex">
          <a href="#sports" className="transition-colors hover:text-sun">
            {t('sports')}
          </a>
          <a href="#how" className="transition-colors hover:text-sun">
            {t('how')}
          </a>
        </nav>

        <div className="flex items-center gap-3">
          <nav aria-label={t('language')} className="flex rounded-full bg-paper/10 p-1 text-xs font-bold">
            {SUPPORTED_LOCALES.map((l) => (
              <Link
                key={l}
                href={`/${l}`}
                hrefLang={l}
                aria-current={l === locale ? 'true' : undefined}
                className={cn(
                  'rounded-full px-2.5 py-1 uppercase transition-colors',
                  l === locale ? 'bg-paper text-ink' : 'text-paper/70 hover:text-paper'
                )}
              >
                {l}
              </Link>
            ))}
          </nav>
          <HeaderAccountLinks locale={locale} />
        </div>
      </div>
    </header>
  );
}
