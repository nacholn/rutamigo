'use client';

import { useState, type FormEvent } from 'react';
import Link from 'next/link';
import { MailCheck } from 'lucide-react';
import { useLocale, useTranslations } from 'next-intl';
import { toast } from '@rutamigo/ui';
import { AuthShell, OrDivider } from '@/components/auth/AuthShell';
import { AppleButton } from '@/components/auth/AppleButton';
import { GoogleButton } from '@/components/auth/GoogleButton';
import { Alert, Button, Field, PasswordInput, TextInput } from '@/components/ui/form';
import { useAccountRedirect } from '@/hooks/useAccountRedirect';
import {
  MIN_PASSWORD_LENGTH,
  isEmail,
  resendConfirmation,
  signUpWithEmail,
  type AuthErrorKey,
} from '@/lib/auth';

export default function RegisterPage() {
  const t = useTranslations('auth');
  const common = useTranslations('common');
  const locale = useLocale();
  useAccountRedirect('guest');

  const [email, setEmail] = useState('');
  const [password, setPassword] = useState('');
  const [errors, setErrors] = useState<{ email?: string; password?: string }>({});
  const [formError, setFormError] = useState<AuthErrorKey | null>(null);
  const [submitting, setSubmitting] = useState(false);
  const [sentTo, setSentTo] = useState<string | null>(null);
  const [resending, setResending] = useState(false);

  const handleSubmit = async (event: FormEvent) => {
    event.preventDefault();
    const nextErrors = {
      email: !email.trim()
        ? t('validation.emailRequired')
        : !isEmail(email)
          ? t('validation.emailInvalid')
          : undefined,
      password:
        password.length < MIN_PASSWORD_LENGTH
          ? t('validation.passwordShort', { min: MIN_PASSWORD_LENGTH })
          : undefined,
    };
    setErrors(nextErrors);
    setFormError(null);
    if (nextErrors.email || nextErrors.password) return;

    setSubmitting(true);
    const { error, needsConfirmation } = await signUpWithEmail(email, password, locale);
    setSubmitting(false);
    if (error) return setFormError(error);
    if (needsConfirmation) setSentTo(email.trim());
    // Without confirmation the session already started: useAccountRedirect → onboarding.
  };

  const handleResend = async () => {
    if (!sentTo) return;
    setResending(true);
    const { error } = await resendConfirmation(sentTo, locale);
    setResending(false);
    if (error) toast.error(t(`errors.${error}`));
    else toast.success(t('register.resent'));
  };

  if (sentTo) {
    return (
      <AuthShell title={t('register.checkEmailTitle')}>
        <div className="flex flex-col items-start gap-6">
          <span className="flex size-14 items-center justify-center rounded-2xl bg-success-soft text-success">
            <MailCheck className="size-7" aria-hidden="true" />
          </span>
          <p className="text-lg">{t('register.checkEmailText', { email: sentTo })}</p>
          <div className="flex w-full flex-col gap-3 sm:flex-row">
            <Button variant="outline" loading={resending} onClick={handleResend}>
              {t('register.resend')}
            </Button>
            <Button variant="ghost" onClick={() => setSentTo(null)}>
              {t('register.useAnother')}
            </Button>
          </div>
        </div>
      </AuthShell>
    );
  }

  return (
    <AuthShell
      title={t('register.title')}
      subtitle={t('register.subtitle')}
      footer={
        <>
          {t('register.hasAccount')}{' '}
          <Link href={`/${locale}/login`} className="font-bold text-primary hover:underline">
            {t('register.login')}
          </Link>
        </>
      }
    >
      {formError && (
        <div className="mb-6">
          <Alert>{t(`errors.${formError}`)}</Alert>
        </div>
      )}
      <div className="space-y-3">
        <GoogleButton onError={setFormError} />
        <AppleButton onError={setFormError} />
      </div>
      <OrDivider label={common('or')} />

      <form onSubmit={handleSubmit} noValidate className="space-y-5">
        <Field id="email" label={t('email')} error={errors.email}>
          {(aria) => (
            <TextInput
              {...aria}
              type="email"
              autoComplete="email"
              inputMode="email"
              placeholder={t('emailPlaceholder')}
              value={email}
              onChange={(e) => setEmail(e.target.value)}
            />
          )}
        </Field>
        <Field
          id="password"
          label={t('password')}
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
        <Button type="submit" variant="sun" className="w-full" loading={submitting}>
          {t('register.submit')}
        </Button>
      </form>
    </AuthShell>
  );
}
