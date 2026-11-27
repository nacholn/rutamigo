'use client';

import { useId } from 'react';
import { useTranslations } from 'next-intl';
import { ConfirmDialog } from '@rutamigo/ui';
import type { JoinConfirmation } from '@/hooks/useGroupMembership';

/** The join confirmation of useJoinConfirmation; `ask` groups add "don't ask me again". */
export function JoinConfirmDialog({
  confirmation,
  groupName,
  approval,
}: {
  confirmation: JoinConfirmation;
  groupName: string;
  /** Approval groups: "send request" wording. */
  approval: boolean;
}) {
  const t = useTranslations('groups.joinDialog');
  const checkboxId = useId();
  return (
    <ConfirmDialog
      open={confirmation.open}
      onOpenChange={confirmation.setOpen}
      title={t(approval ? 'requestTitle' : 'title', { name: groupName })}
      description={t(approval ? 'requestDescription' : 'description')}
      confirmText={t(approval ? 'requestConfirm' : 'confirm')}
      cancelText={t('cancel')}
      onConfirm={confirmation.confirm}
    >
      {confirmation.canSkip && (
        <label htmlFor={checkboxId} className="flex min-h-11 cursor-pointer items-center gap-3 text-sm font-semibold">
          <input
            id={checkboxId}
            type="checkbox"
            className="size-5 accent-primary"
            checked={confirmation.dontAskAgain}
            onChange={(e) => confirmation.setDontAskAgain(e.target.checked)}
          />
          {t('dontAskAgain')}
        </label>
      )}
    </ConfirmDialog>
  );
}
