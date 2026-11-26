'use client';

import type { ReactNode } from 'react';
import Link from 'next/link';
import { useLocale, useTranslations } from 'next-intl';
import { Logo, LogoMark } from '@rutamigo/ui';

/**
 * Layout of the auth pages: brand panel on desktop (Ink with the route gradient), just the
 * logo on the phone, and a narrow column for the form.
 */
export function AuthShell({
  title,
  subtitle,
  children,
  footer,
}: {
  title: string;
  subtitle?: string;
  children: ReactNode;
  footer?: ReactNode;
}) {
  const locale = useLocale();
  const hero = useTranslations('hero');
  const t = useTranslations('auth');

  return (
    <div className="min-h-dvh lg:grid lg:grid-cols-[minmax(0,5fr)_minmax(0,6fr)]">
      <aside className="relative hidden overflow-hidden bg-ink p-12 text-paper lg:flex lg:flex-col lg:justify-between">
        <div className="ra-breathe pointer-events-none absolute -left-24 top-1/3 size-[28rem] rounded-full bg-gradient-route opacity-40 blur-3xl" aria-hidden="true" />
        <LogoMark className="pointer-events-none absolute -bottom-20 -right-16 size-80 rotate-12 opacity-15" title="" />
        <Link href={`/${locale}`} className="relative w-fit rounded-lg" aria-label={t('backHome')}>
          <Logo markClassName="size-10" textClassName="text-2xl" />
        </Link>
        <p className="relative font-heading text-5xl font-black leading-tight">
          {hero('title1')}
          <br />
          {hero('title2')} <span className="text-sun">{hero('title3')}</span>
        </p>
      </aside>

      <main className="flex min-h-dvh flex-col px-4 py-6 sm:px-8 lg:min-h-0">
        <Link href={`/${locale}`} className="w-fit rounded-lg lg:hidden" aria-label={t('backHome')}>
          <Logo markClassName="size-9" textClassName="text-xl" />
        </Link>
        <div className="mx-auto flex w-full max-w-md flex-1 flex-col justify-center py-10">
          <h1 className="text-3xl font-black sm:text-4xl">{title}</h1>
          {subtitle && <p className="mt-3 text-muted-foreground">{subtitle}</p>}
          <div className="mt-8">{children}</div>
          {footer && <div className="mt-8 text-center text-sm text-muted-foreground">{footer}</div>}
        </div>
      </main>
    </div>
  );
}

/** "──── or ────" between Google and the email form. */
export function OrDivider({ label }: { label: string }) {
  return (
    <div className="my-6 flex items-center gap-4 text-sm text-muted-foreground" role="separator">
      <span className="h-px flex-1 bg-border" />
      {label}
      <span className="h-px flex-1 bg-border" />
    </div>
  );
}
