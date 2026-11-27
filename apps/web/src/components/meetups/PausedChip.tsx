'use client';

import { Pause } from 'lucide-react';
import { useTranslations } from 'next-intl';

/** "Paused" on a recurring meetup that is not generating occurrences. */
export function PausedChip() {
  const t = useTranslations('series');
  return (
    <span className="inline-flex items-center gap-1 rounded-full bg-warning-soft px-2.5 py-0.5 text-xs font-bold text-foreground">
      <Pause className="size-3.5" aria-hidden="true" />
      {t('paused')}
    </span>
  );
}
