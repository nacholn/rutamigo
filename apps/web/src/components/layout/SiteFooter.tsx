import Link from 'next/link';
import { getLocale, getTranslations } from 'next-intl/server';
import { articlePath, isArticleLocale, publicPath } from '@rutamigo/config';
import { Logo } from '@rutamigo/ui';

export async function SiteFooter() {
  const t = await getTranslations('footer');
  const locale = await getLocale();
  const year = new Date().getFullYear();
  const articleLocale = isArticleLocale(locale) ? locale : 'es';

  return (
    <footer className="bg-ink py-12 text-paper/70">
      <div className="container-page flex flex-col gap-6 sm:flex-row sm:items-center sm:justify-between">
        <div className="space-y-2">
          <Logo className="text-paper" markClassName="size-8" textClassName="text-xl" />
          <p className="text-sm">{t('tagline')}</p>
        </div>
        <nav aria-label={t('links')} className="flex flex-wrap gap-x-6 gap-y-2 text-sm font-semibold">
          <Link href={publicPath(locale, 'groups')} className="hover:text-sun">
            {t('groups')}
          </Link>
          <Link href={publicPath(locale, 'meetups')} className="hover:text-sun">
            {t('meetups')}
          </Link>
          <Link href={publicPath(locale, 'cities')} className="hover:text-sun">
            {t('cities')}
          </Link>
          <Link href={articlePath(articleLocale, 'news')} className="hover:text-sun">
            {t('news')}
          </Link>
          <a href={`/${articleLocale}/feed.xml`} target="_blank" rel="noopener" className="hover:text-sun">
            RSS
          </a>
        </nav>
        <p className="text-xs">
          © {year} Rutamigo. {t('rights')}
        </p>
      </div>
    </footer>
  );
}
