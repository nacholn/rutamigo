'use client';

import type { ReactNode } from 'react';
import { SearchX } from 'lucide-react';
import { useTranslations } from 'next-intl';
import { ListEmptyState } from '@/components/ui/ListGrid';

/** Missing, deleted or unpublished route (the API answers 404 for all of them). */
export function RouteNotFound({ action }: { action?: ReactNode }) {
  const t = useTranslations('routes.notFound');
  return <ListEmptyState icon={<SearchX />} title={t('title')} body={t('body')} action={action} />;
}
