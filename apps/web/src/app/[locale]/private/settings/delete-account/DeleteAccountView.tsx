'use client';

import { useState, type FormEvent } from 'react';
import { CalendarX, Download, UserX, UsersRound, Clock } from 'lucide-react';
import { useLocale, useTranslations } from 'next-intl';
import { ACCOUNT_PURGE_AFTER_DAYS, DELETE_ACCOUNT_CONFIRMATION } from '@rutamigo/config';
import { ConfirmDialog, toast } from '@rutamigo/ui';
import { DetailSubheader } from '@/components/ui/DetailSubheader';
import { Button, Field, TextInput, buttonClass } from '@/components/ui/form';
import { useAuth } from '@/contexts/AuthContext';
import { useAccountExport } from '@/hooks/useAccountExport';
import { deleteAccount, deleteConfirmationMatches, setFlashToast } from '@/lib/account';

const CONSEQUENCES = [
  { key: 'anonymised', icon: UserX },
  { key: 'meetups', icon: CalendarX },
  { key: 'groups', icon: UsersRound },
  { key: 'permanent', icon: Clock },
] as const;

/** Solid destructive button (the form's Button has no destructive variant yet). */
const destructiveButton = buttonClass(
  'primary',
  'w-full bg-destructive text-destructive-foreground hover:bg-destructive/90 sm:w-auto'
);

/**
 * /private/settings/delete-account (docs/features/FEATURE_PRIVACY.md, "Web"): what happens,
 * "download your data first", then type DELETE (the same word in every language) and confirm
 * in a dialog. On success: sign out and land on the home page with a toast (FlashToast).
 */
export function DeleteAccountView() {
  const t = useTranslations('account.delete');
  const settingsT = useTranslations('settings');
  const common = useTranslations('common');
  const locale = useLocale();
  const { signOut } = useAuth();
  const { downloading, download } = useAccountExport();
  const [typed, setTyped] = useState('');
  const [error, setError] = useState<string | null>(null);
  const [confirmOpen, setConfirmOpen] = useState(false);
  const [deleting, setDeleting] = useState(false);
  const word = DELETE_ACCOUNT_CONFIRMATION;
  const matches = deleteConfirmationMatches(typed);

  const handleSubmit = (event: FormEvent) => {
    event.preventDefault();
    if (!matches) {
      setError(t('mismatch', { word }));
      return;
    }
    setError(null);
    setConfirmOpen(true);
  };

  const handleDelete = async () => {
    setDeleting(true);
    const res = await deleteAccount();
    if (!res.ok) {
      setDeleting(false);
      const code = (res.details as { code?: unknown } | undefined)?.code;
      if (res.status === 400 && code === 'confirmation_mismatch') {
        setError(t('mismatch', { word }));
      } else {
        toast.error(t('error'));
      }
      return;
    }
    setFlashToast('accountDeleted');
    await signOut(`/${locale}`);
  };

  return (
    <div className="mx-auto max-w-2xl space-y-6">
      <DetailSubheader title={t('title')} backFallbackHref={`/${locale}/private/settings`} backLabel={common('back')} />
      <div>
        <h1 className="text-3xl font-black sm:text-4xl">{t('title')}</h1>
        <p className="mt-2 text-muted-foreground">{t('intro')}</p>
      </div>

      <section aria-labelledby="delete-consequences" className="rounded-lg border border-border bg-card p-4 sm:p-5">
        <h2 id="delete-consequences" className="text-lg font-extrabold">
          {t('consequencesTitle')}
        </h2>
        <ul className="mt-4 space-y-3">
          {CONSEQUENCES.map(({ key, icon: Icon }) => (
            <li key={key} className="flex gap-3">
              <Icon className="mt-0.5 size-5 shrink-0 text-destructive" aria-hidden="true" />
              <span>{t(`consequences.${key}`, { days: ACCOUNT_PURGE_AFTER_DAYS })}</span>
            </li>
          ))}
        </ul>
      </section>

      <section
        aria-labelledby="delete-download"
        className="flex flex-col gap-3 rounded-lg border border-border bg-card p-4 sm:flex-row sm:items-center sm:p-5"
      >
        <div className="min-w-0 flex-1">
          <h2 id="delete-download" className="text-lg font-extrabold">
            {t('downloadTitle')}
          </h2>
          <p className="mt-1 text-sm text-muted-foreground">{t('downloadHint')}</p>
        </div>
        <Button variant="outline" loading={downloading} onClick={() => void download()} className="w-full sm:w-auto">
          <Download className="size-4" aria-hidden="true" />
          {downloading ? settingsT('download.loading') : settingsT('download.title')}
        </Button>
      </section>

      <form
        onSubmit={handleSubmit}
        noValidate
        className="space-y-4 rounded-lg border border-destructive bg-destructive-soft p-4 sm:p-5"
      >
        <Field id="delete-confirm" label={t('confirmLabel', { word })} hint={t('confirmHint')} error={error}>
          {(aria) => (
            <TextInput
              {...aria}
              value={typed}
              onChange={(e) => {
                setTyped(e.target.value);
                if (error) setError(null);
              }}
              autoComplete="off"
              autoCapitalize="characters"
              autoCorrect="off"
              spellCheck={false}
              placeholder={word}
              className="font-bold tracking-widest"
            />
          )}
        </Field>
        <button type="submit" disabled={!matches || deleting} className={destructiveButton} aria-busy={deleting || undefined}>
          {t('submit')}
        </button>
      </form>

      <ConfirmDialog
        open={confirmOpen}
        onOpenChange={setConfirmOpen}
        title={t('dialogTitle')}
        description={t('dialogDescription', { days: ACCOUNT_PURGE_AFTER_DAYS })}
        confirmText={t('dialogConfirm')}
        cancelText={t('cancel')}
        variant="destructive"
        onConfirm={() => void handleDelete()}
      />
    </div>
  );
}
