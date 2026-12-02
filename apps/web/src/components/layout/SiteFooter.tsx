import Link from 'next/link';
import { getLocale, getTranslations } from 'next-intl/server';
import { articlePath, isArticleLocale } from '@rutamigo/config';
import { Logo } from '@rutamigo/ui';

export async function SiteFooter() {
  const t = await getTranslations('footer');
  const locale = await getLocale();
  const year = new Date().getFullYear();

  return (
    <footer className="bg-ink py-12 text-paper/70">
      <div className="container-page flex flex-col gap-6 sm:flex-row sm:items-center sm:justify-between">
        <div className="space-y-2">
          <Logo className="text-paper" markClassName="size-8" textClassName="text-xl" />
          <p className="text-sm">{t('tagline')}</p>
        </div>
        <nav aria-label={t('links')} className="flex flex-wrap gap-x-6 gap-y-2 text-sm font-semibold">
          <Link href={articlePath(isArticleLocale(locale) ? locale : 'es', 'news')} className="hover:text-sun">
            {t('news')}
          </Link>
          <a href={`/${isArticleLocale(locale) ? locale : 'es'}/feed.xml`} className="hover:text-sun">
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
