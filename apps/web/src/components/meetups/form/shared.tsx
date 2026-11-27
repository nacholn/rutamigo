'use client';

import type { ReactNode } from 'react';
import { useTranslations } from 'next-intl';
import type { MeetupField } from '@rutamigo/config';
import type { MeetupDraft, MeetupFormError } from '@/lib/meetup-draft';

export type MeetupFormMode = 'create' | 'edit';

export interface MeetupStepProps {
  draft: MeetupDraft;
  set: (patch: Partial<MeetupDraft>) => void;
  /** Translated message of a field's error, or null. */
  error: (field: MeetupField) => string | null;
  mode: MeetupFormMode;
  /** Prefix of the input ids (`${idPrefix}-title`), so errors can focus them. */
  idPrefix: string;
}

/** `(field) => message` over a list of form errors (meetups.fieldErrors.<code>). */
export function useFieldErrors(errors: readonly MeetupFormError[]) {
  const t = useTranslations('meetups.fieldErrors');
  return (field: MeetupField): string | null => {
    const error = errors.find((e) => e.field === field);
    if (!error) return null;
    return t(error.code, { max: error.values?.max ?? 0, occupied: error.values?.occupied ?? 0 });
  };
}

/** "Label (optional)". */
export function OptionalLabel({ children }: { children: ReactNode }) {
  const common = useTranslations('common');
  return (
    <>
      {children} <span className="font-normal text-muted-foreground">({common('optional')})</span>
    </>
  );
}

/** A card holding one step's fields. */
export function StepCard({ title, children }: { title: string; children: ReactNode }) {
  return (
    <section className="space-y-5 rounded-2xl border border-border bg-card p-5 shadow-card sm:p-6">
      <h2 className="text-xl font-extrabold">{title}</h2>
      {children}
    </section>
  );
}

/** Read-only value (group and sport cannot change once the meetup exists). */
export function ReadOnlyValue({ id, children }: { id: string; children: ReactNode }) {
  const t = useTranslations('meetups.form');
  return (
    <div>
      <p id={id} className="flex min-h-12 items-center rounded-xl border border-input bg-muted px-4 font-bold">
        {children}
      </p>
      <p className="mt-1.5 text-sm text-muted-foreground">{t('readOnly')}</p>
    </div>
  );
}
