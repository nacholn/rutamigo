'use client';

import type { ReactNode } from 'react';
import { SearchX } from 'lucide-react';
import { useTranslations } from 'next-intl';
import { ListEmptyState } from '@/components/ui/ListGrid';

/** Missing, inactive or private group (the API answers 404 for all three). */
export function GroupNotFound({ action }: { action?: ReactNode }) {
  const t = useTranslations('groups.notFound');
  return <ListEmptyState icon={<SearchX />} title={t('title')} body={t('body')} action={action} />;
}

/** Placeholder while a group page loads. */
export function GroupPageSkeleton() {
  const common = useTranslations('common');
  return (
    <div role="status" aria-busy="true" className="mx-auto max-w-3xl space-y-6">
      <span className="sr-only">{common('loading')}</span>
      <div className="flex items-center gap-4 rounded-lg border border-border bg-card p-6" aria-hidden="true">
        <div className="size-20 animate-pulse rounded-2xl bg-muted sm:size-24" />
        <div className="flex-1 space-y-3">
          <div className="h-4 w-1/4 animate-pulse rounded-lg bg-muted" />
          <div className="h-8 w-2/3 animate-pulse rounded-lg bg-muted" />
          <div className="h-4 w-1/2 animate-pulse rounded-lg bg-muted" />
        </div>
      </div>
      <div className="h-40 animate-pulse rounded-lg border border-border bg-card" aria-hidden="true" />
    </div>
  );
}

/** A titled card of the group page. */
export function GroupSection({
  title,
  action,
  children,
}: {
  title: string;
  action?: ReactNode;
  children: ReactNode;
}) {
  return (
    <section className="-mx-4 border-y border-border bg-card sm:mx-0 sm:rounded-lg sm:border-x p-4 sm:p-5">
      <div className="flex flex-wrap items-center justify-between gap-2">
        <h2 className="text-base font-bold">{title}</h2>
        {action}
      </div>
      <div className="mt-4">{children}</div>
    </section>
  );
}
