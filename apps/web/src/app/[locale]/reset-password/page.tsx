'use client';

import { useState, type FormEvent } from 'react';
import Link from 'next/link';
import { useRouter } from 'next/navigation';
import { useLocale, useTranslations } from 'next-intl';
import { toast } from '@rutamigo/ui';
import { AuthShell } from '@/components/auth/AuthShell';
import { Alert, Button, Field, PasswordInput, Spinner } from '@/components/ui/form';
import { useAuth } from '@/contexts/AuthContext';
import { MIN_PASSWORD_LENGTH, updatePassword, type AuthErrorKey } from '@/lib/auth';

/** Reached from the reset email through /auth/callback, which has already started the session. */
export default function ResetPasswordPage() {
  const t = useTranslations('auth');
  const common = useTranslations('common');
  const locale = useLocale();
  const router = useRouter();
  const { status } = useAuth();

  const [password, setPassword] = useState('');
  const [confirm, setConfirm] = useState('');
  const [errors, setErrors] = useState<{ password?: string; confirm?: string }>({});
  const [formError, setFormError] = useState<AuthErrorKey | null>(null);
  const [submitting, setSubmitting] = useState(false);

  if (status === 'loading') return <Spinner label={common('loading')} />;

  if (status === 'signedOut' || status === 'blocked') {
    return (
      <AuthShell title={t('reset.title')}>
        <div className="space-y-6">
          <Alert>{t('reset.invalidLink')}</Alert>
          <Link href={`/${locale}/forgot-password`} className="font-bold text-primary hover:underline">
            {t('reset.requestNew')}
          </Link>
        </div>
      </AuthShell>
    );
  }

  const handleSubmit = async (event: FormEvent) => {
    event.preventDefault();
    const nextErrors = {
      password:
        password.length < MIN_PASSWORD_LENGTH
          ? t('validation.passwordShort', { min: MIN_PASSWORD_LENGTH })
          : undefined,
      confirm: confirm !== password ? t('validation.passwordMismatch') : undefined,
    };
    setErrors(nextErrors);
    setFormError(null);
    if (nextErrors.password || nextErrors.confirm) return;

    setSubmitting(true);
    const { error } = await updatePassword(password);
    setSubmitting(false);
    if (error) return setFormError(error);
    toast.success(t('reset.done'));
    router.replace(`/${locale}/private`);
  };

  return (
    <AuthShell title={t('reset.title')} subtitle={t('reset.subtitle')}>
      <form onSubmit={handleSubmit} noValidate className="space-y-5">
        {formError && <Alert>{t(`errors.${formError}`)}</Alert>}
        <Field
          id="password"
          label={t('reset.password')}
          hint={t('register.passwordHint', { min: MIN_PASSWORD_LENGTH })}
          error={errors.password}
        >
          {(aria) => (
            <PasswordInput
              {...aria}
              autoComplete="new-password"
              value={password}
              onChange={(e) => setPassword(e.target.value)}
              showLabel={t('showPassword')}
              hideLabel={t('hidePassword')}
            />
          )}
        </Field>
        <Field id="confirm" label={t('reset.confirm')} error={errors.confirm}>
          {(aria) => (
            <PasswordInput
              {...aria}
              autoComplete="new-password"
              value={confirm}
              onChange={(e) => setConfirm(e.target.value)}
              showLabel={t('showPassword')}
              hideLabel={t('hidePassword')}
            />
          )}
        </Field>
        <Button type="submit" variant="sun" className="w-full" loading={submitting}>
          {t('reset.submit')}
        </Button>
      </form>
    </AuthShell>
  );
}
