'use client';

import Link from 'next/link';
import { Bell, CalendarDays, MessageCircle, UsersRound } from 'lucide-react';
import { useLocale, useTranslations } from 'next-intl';
import { ListEmptyState } from '@/components/ui/ListGrid';

const ICONS = {
  meetups: CalendarDays,
  groups: UsersRound,
  chat: MessageCircle,
  notifications: Bell,
} as const;

export type ComingSoonSection = keyof typeof ICONS;

/** Placeholder for private sections that are not built yet: page title + "coming soon". */
export function ComingSoon({ section }: { section: ComingSoonSection }) {
  const t = useTranslations(`private.soon.${section}`);
  const soon = useTranslations('private.soon');
  const locale = useLocale();
  const Icon = ICONS[section];

  return (
    <div className="mx-auto max-w-2xl">
      <h1 className="text-3xl font-black sm:text-4xl">{t('title')}</h1>
      <ListEmptyState
        className="mt-6"
        icon={<Icon />}
        title={soon('heading')}
        body={t('body')}
        action={
          <Link
            href={`/${locale}/private`}
            className="inline-flex min-h-11 items-center rounded-full bg-sun px-5 text-sm font-extrabold text-ink transition-transform hover:-translate-y-0.5"
          >
            {soon('backToExplore')}
          </Link>
        }
      />
    </div>
  );
}
