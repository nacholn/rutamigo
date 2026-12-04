'use client';

import { useTranslations } from 'next-intl';
import { cn } from '@/lib/utils';

/**
 * Author and licence of a photo that is not ours («Foto: Autor · CC BY-SA 4.0 · Wikimedia
 * Commons»): CC BY / BY-SA require it next to the photo. Nothing without a credit.
 */
export function PhotoCredit({ credit, className }: { credit?: string | null; className?: string }) {
  const t = useTranslations('images');
  if (!credit) return null;
  return (
    <p data-testid="photo-credit" className={cn('px-5 pt-1 text-right text-xs text-muted-foreground sm:px-6', className)}>
      {t('photoCredit', { credit })}
    </p>
  );
}
