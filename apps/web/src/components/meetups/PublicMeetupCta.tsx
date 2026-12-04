'use client';

import Link from 'next/link';
import { ArrowRight } from 'lucide-react';
import { useLocale, useTranslations } from 'next-intl';
import { useAuth } from '@/contexts/AuthContext';
import { privateMeetupPath } from '@/lib/meetups';

/**
 * "Join on Rutamigo" on the public meetup pages: guests go to the login with `next` set to the
 * meetup's private page (or the meetups section); signed-in people go straight there.
 */
export function PublicMeetupCta({ meetupId, title }: { meetupId?: string; title?: string }) {
  const t = useTranslations('meetups.public');
  const locale = useLocale();
  const { status } = useAuth();
  const target = meetupId ? privateMeetupPath(locale, meetupId) : `/${locale}/private/meetups`;
  const signedIn = status === 'ready' || status === 'needsOnboarding';
  const href = signedIn ? target : `/${locale}/login?next=${encodeURIComponent(target)}`;

  return (
    <section className="rounded-lg bg-ink px-5 py-6 text-paper dark:bg-card dark:ring-1 dark:ring-border sm:px-8">
      <h2 className="text-2xl font-black sm:text-3xl">{title ? t('ctaTitleMeetup', { title }) : t('ctaTitle')}</h2>
      <p className="mt-2 max-w-xl text-paper/85">{t('ctaText')}</p>
      <div className="mt-6 flex flex-wrap items-center gap-3">
        <Link
          href={href}
          className="group inline-flex h-12 items-center gap-2 rounded-full bg-sun px-6 font-extrabold text-ink transition-transform hover:-translate-y-0.5"
        >
          {signedIn ? t('ctaOpen') : t('ctaJoin')}
          <ArrowRight className="size-5 transition-transform group-hover:translate-x-1" aria-hidden="true" />
        </Link>
        {!signedIn && (
          <Link href={`/${locale}/register`} className="inline-flex min-h-11 items-center rounded-full px-3 text-sm font-bold text-paper/90 hover:text-sun">
            {t('ctaRegister')}
          </Link>
        )}
      </div>
    </section>
  );
}
