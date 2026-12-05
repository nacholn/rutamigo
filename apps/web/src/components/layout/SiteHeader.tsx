import Link from 'next/link';
import { getTranslations } from 'next-intl/server';
import { WEB_LOCALES, articlePath, isArticleLocale, publicPath, type WebLocale } from '@rutamigo/config';
import { Logo, cn } from '@rutamigo/ui';
import { HeaderAccountLinks } from './HeaderAccountLinks';

/** The public sections of the main navigation. */
export type SiteSection = 'groups' | 'meetups' | 'news';

/**
 * Transparent header over the dark hero: logo, Groups · Meetups · News, language switch and CTA.
 * On mobile the three links sit in a compact row under the bar (no menu to open): pages with an
 * Ink band leave room for it (`SITE_HEADER_BAND`).
 * `alternates` = the same page in each language (an article has its own slug per language);
 * without it the switch goes to each language's landing. `section` marks the current link.
 */
export async function SiteHeader({
  locale,
  alternates,
  section,
}: {
  locale: string;
  alternates?: Partial<Record<WebLocale, string>>;
  section?: SiteSection;
}) {
  const t = await getTranslations('nav');
  const links: { key: SiteSection; href: string; label: string }[] = [
    { key: 'groups', href: publicPath(locale, 'groups'), label: t('groups') },
    { key: 'meetups', href: publicPath(locale, 'meetups'), label: t('meetups') },
    { key: 'news', href: articlePath(isArticleLocale(locale) ? locale : 'es', 'news'), label: t('news') },
  ];
  const navLinks = (className: string) =>
    links.map((link) => (
      <Link
        key={link.key}
        href={link.href}
        aria-current={link.key === section ? 'page' : undefined}
        data-testid={`nav-${link.key}`}
        className={cn(className, link.key === section ? 'text-sun' : 'hover:text-sun')}
      >
        {link.label}
      </Link>
    ));

  return (
    <header className="absolute inset-x-0 top-0 z-30">
      <div className="container-page flex h-header items-center justify-between gap-4">
        <Link href={`/${locale}`} className="rounded-lg text-paper" aria-label="Rutamigo">
          <Logo markClassName="size-9" textClassName="text-xl sm:text-2xl" />
        </Link>

        <nav aria-label={t('main')} className="hidden items-center gap-8 text-sm font-semibold text-paper/80 md:flex">
          {navLinks('transition-colors')}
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
      <nav
        aria-label={t('main')}
        className="container-page flex h-11 items-center gap-6 border-t border-paper/10 text-sm font-semibold text-paper/80 md:hidden"
      >
        {navLinks('inline-flex min-h-11 items-center transition-colors')}
      </nav>
    </header>
  );
}

/** Classes of the Ink band behind the header on inner pages: room for the bar and, on mobile, the link row. */
export const SITE_HEADER_BAND = 'relative bg-ink pt-header max-md:pb-11';
