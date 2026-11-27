'use client';

import { useEffect, useId, useState } from 'react';
import { useTranslations } from 'next-intl';
import { ConfirmDialog, cn } from '@rutamigo/ui';

export type EditScope = 'this' | 'future';

/**
 * Editing an occurrence of a series (group managers): "Only this meetup" (PATCH the meetup; it
 * detaches from the series) or "This and following" (the series edit page).
 */
export function EditScopeDialog({
  open,
  onOpenChange,
  onChoose,
}: {
  open: boolean;
  onOpenChange: (open: boolean) => void;
  onChoose: (scope: EditScope) => void;
}) {
  const t = useTranslations('series.editScope');
  const name = useId();
  const [scope, setScope] = useState<EditScope>('this');
  useEffect(() => {
    if (open) setScope('this');
  }, [open]);

  return (
    <ConfirmDialog
      open={open}
      onOpenChange={onOpenChange}
      title={t('title')}
      description={t('description')}
      confirmText={t('continue')}
      cancelText={t('cancel')}
      onConfirm={() => onChoose(scope)}
    >
      <fieldset className="space-y-2">
        <legend className="sr-only">{t('title')}</legend>
        {(['this', 'future'] as const).map((value) => (
          <label
            key={value}
            className={cn(
              'flex min-h-14 cursor-pointer items-start gap-3 rounded-xl border p-3',
              scope === value ? 'border-primary bg-primary-soft' : 'border-input'
            )}
          >
            <input
              type="radio"
              name={name}
              value={value}
              checked={scope === value}
              onChange={() => setScope(value)}
              className="mt-1 size-5 accent-primary"
            />
            <span>
              <span className="block font-bold">{t(`${value}.label`)}</span>
              <span className="block text-sm text-muted-foreground">{t(`${value}.hint`)}</span>
            </span>
          </label>
        ))}
      </fieldset>
    </ConfirmDialog>
  );
}
