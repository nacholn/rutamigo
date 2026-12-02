import Link from 'next/link';
import { getTranslations } from 'next-intl/server';
import { WEB_LOCALES, articlePath, isArticleLocale, type WebLocale } from '@rutamigo/config';
import { Logo, cn } from '@rutamigo/ui';
import { HeaderAccountLinks } from './HeaderAccountLinks';

/**
 * Transparent header over the dark hero: logo, anchors, news, language switch and CTA.
 * `alternates` = the same page in each language (an article has its own slug per language);
 * without it the switch goes to each language's landing.
 */
export async function SiteHeader({
  locale,
  alternates,
}: {
  locale: string;
  alternates?: Partial<Record<WebLocale, string>>;
}) {
  const t = await getTranslations('nav');
  const newsHref = articlePath(isArticleLocale(locale) ? locale : 'es', 'news');

  return (
    <header className="absolute inset-x-0 top-0 z-30">
      <div className="container-page flex h-header items-center justify-between gap-4">
        <Link href={`/${locale}`} className="rounded-lg text-paper" aria-label="Rutamigo">
          <Logo markClassName="size-9" textClassName="text-xl sm:text-2xl" />
        </Link>

        <nav className="hidden items-center gap-8 text-sm font-semibold text-paper/80 md:flex">
          <Link href={`/${locale}#sports`} className="transition-colors hover:text-sun">
            {t('sports')}
          </Link>
          <Link href={`/${locale}#how`} className="transition-colors hover:text-sun">
            {t('how')}
          </Link>
          <Link href={newsHref} className="transition-colors hover:text-sun" data-testid="nav-news">
            {t('news')}
          </Link>
        </nav>

        <div className="flex items-center gap-3">
          <nav aria-label={t('language')} className="flex rounded-full bg-paper/10 p-1 text-xs font-bold">
            {WEB_LOCALES.map((l) => (
              <Link
                key={l}
                href={alternates?.[l] ?? `/${l}`}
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
