'use client';

import { Lock } from 'lucide-react';
import { useTranslations } from 'next-intl';
import { CONVERSATION_READ_ONLY_REASONS } from '@rutamigo/config';

/** Replaces the composer when the conversation is read-only, with the translated reason. */
export function ReadOnlyBanner({ reason }: { reason: string | null }) {
  const t = useTranslations('chat.readOnly');
  const key = reason && (CONVERSATION_READ_ONLY_REASONS as readonly string[]).includes(reason) ? reason : 'read_only';
  return (
    <div
      role="status"
      data-testid="read-only-banner"
      className="flex items-center gap-3 border-t border-border bg-muted px-4 py-4 pb-safe text-sm font-semibold text-foreground"
    >
      <Lock className="size-5 shrink-0 text-muted-foreground" aria-hidden="true" />
      <p>{t(key)}</p>
    </div>
  );
}
