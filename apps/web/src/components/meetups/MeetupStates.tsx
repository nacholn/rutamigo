'use client';

import type { ReactNode } from 'react';
import { SearchX } from 'lucide-react';
import { useTranslations } from 'next-intl';
import { ListEmptyState } from '@/components/ui/ListGrid';

/** Missing, private or blocked meetup (the API answers 404 for all of them). */
export function MeetupNotFound({ action }: { action?: ReactNode }) {
  const t = useTranslations('meetups.notFound');
  return <ListEmptyState icon={<SearchX />} title={t('title')} body={t('body')} action={action} />;
}

/** Placeholder while a meetup page loads. */
export function MeetupPageSkeleton() {
  const common = useTranslations('common');
  return (
    <div role="status" aria-busy="true" className="mx-auto max-w-3xl space-y-6">
      <span className="sr-only">{common('loading')}</span>
      <div className="space-y-3 rounded-lg border border-border bg-card p-6" aria-hidden="true">
        <div className="h-5 w-1/4 animate-pulse rounded-lg bg-muted" />
        <div className="h-9 w-2/3 animate-pulse rounded-lg bg-muted" />
        <div className="h-4 w-1/2 animate-pulse rounded-lg bg-muted" />
      </div>
      <div className="grid grid-cols-2 gap-3 sm:grid-cols-3" aria-hidden="true">
        {Array.from({ length: 3 }, (_, i) => (
          <div key={i} className="h-20 animate-pulse rounded-lg border border-border bg-card" />
        ))}
      </div>
      <div className="h-40 animate-pulse rounded-lg border border-border bg-card" aria-hidden="true" />
    </div>
  );
}

/** A titled card of the meetup page. */
export function MeetupSection({
  title,
  action,
  id,
  children,
}: {
  title: string;
  action?: ReactNode;
  id?: string;
  children: ReactNode;
}) {
  const headingId = id ? `${id}-title` : undefined;
  return (
    <section id={id} aria-labelledby={headingId} className="scroll-mt-32 -mx-4 border-y border-border bg-card sm:mx-0 sm:rounded-lg sm:border-x p-4 sm:p-5">
      <div className="flex flex-wrap items-center justify-between gap-2">
        <h2 id={headingId} className="text-base font-bold">
          {title}
        </h2>
        {action}
      </div>
      <div className="mt-4">{children}</div>
    </section>
  );
}
