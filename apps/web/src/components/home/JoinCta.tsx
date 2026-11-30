import { getLocale, getTranslations } from 'next-intl/server';
import { LogoMark } from '@rutamigo/ui';
import { AccountCta } from './AccountCta';

export async function JoinCta() {
  const t = await getTranslations('cta');
  const locale = await getLocale();

  return (
    <section id="join" className="scroll-mt-8 py-24">
      <div className="container-page">
        <div className="relative overflow-hidden rounded-[2rem] bg-gradient-route px-8 py-14 text-paper shadow-raised sm:px-14">
          <LogoMark
            className="pointer-events-none absolute -bottom-16 -right-10 size-72 rotate-12 opacity-20"
            title=""
          />
          <div className="relative max-w-2xl">
            <h2 className="text-3xl font-black sm:text-5xl">{t('title')}</h2>
            <p className="mt-4 text-lg text-paper/85">{t('text')}</p>
            <AccountCta
              locale={locale}
              labels={{ register: t('button'), onboarding: t('buttonOnboarding'), meetups: t('buttonSignedIn') }}
              className="group mt-8 inline-flex h-14 items-center gap-2 rounded-full bg-ink px-7 font-extrabold text-paper transition-transform hover:-translate-y-0.5"
              iconClassName="size-5 text-sun transition-transform group-hover:translate-x-1"
            />
          </div>
        </div>
      </div>
    </section>
  );
}
