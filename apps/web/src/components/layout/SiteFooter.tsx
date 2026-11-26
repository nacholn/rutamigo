import { getTranslations } from 'next-intl/server';
import { Logo } from '@rutamigo/ui';

export async function SiteFooter() {
  const t = await getTranslations('footer');
  const year = new Date().getFullYear();

  return (
    <footer className="bg-ink py-12 text-paper/70">
      <div className="container-page flex flex-col gap-6 sm:flex-row sm:items-center sm:justify-between">
        <div className="space-y-2">
          <Logo className="text-paper" markClassName="size-8" textClassName="text-xl" />
          <p className="text-sm">{t('tagline')}</p>
        </div>
        <p className="text-xs">
          © {year} Rutamigo. {t('rights')}
        </p>
      </div>
    </footer>
  );
}
