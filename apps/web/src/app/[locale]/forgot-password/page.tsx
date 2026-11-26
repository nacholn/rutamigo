'use client';

import { useState, type FormEvent } from 'react';
import Link from 'next/link';
import { useLocale, useTranslations } from 'next-intl';
import { AuthShell } from '@/components/auth/AuthShell';
import { Alert, Button, Field, TextInput } from '@/components/ui/form';
import { isEmail, sendPasswordReset, type AuthErrorKey } from '@/lib/auth';

export default function ForgotPasswordPage() {
  const t = useTranslations('auth');
  const locale = useLocale();
  const [email, setEmail] = useState('');
  const [error, setError] = useState<string | undefined>();
  const [formError, setFormError] = useState<AuthErrorKey | null>(null);
  const [submitting, setSubmitting] = useState(false);
  const [sentTo, setSentTo] = useState<string | null>(null);

  const backLink = (
    <Link href={`/${locale}/login`} className="font-bold text-primary hover:underline">
      {t('forgot.back')}
    </Link>
  );

  const handleSubmit = async (event: FormEvent) => {
    event.preventDefault();
    const fieldError = !email.trim()
      ? t('validation.emailRequired')
      : !isEmail(email)
        ? t('validation.emailInvalid')
        : undefined;
    setError(fieldError);
    setFormError(null);
    if (fieldError) return;

    setSubmitting(true);
    const result = await sendPasswordReset(email, locale);
    setSubmitting(false);
    // Same answer whether the email has an account or not (no account enumeration).
    if (result.error === 'rateLimited' || result.error === 'network') setFormError(result.error);
    else setSentTo(email.trim());
  };

  if (sentTo) {
    return (
      <AuthShell title={t('forgot.sentTitle')} footer={backLink}>
        <Alert tone="success">{t('forgot.sentText', { email: sentTo })}</Alert>
      </AuthShell>
    );
  }

  return (
    <AuthShell title={t('forgot.title')} subtitle={t('forgot.subtitle')} footer={backLink}>
      <form onSubmit={handleSubmit} noValidate className="space-y-5">
        {formError && <Alert>{t(`errors.${formError}`)}</Alert>}
        <Field id="email" label={t('email')} error={error}>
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
        <Button type="submit" variant="sun" className="w-full" loading={submitting}>
          {t('forgot.submit')}
        </Button>
      </form>
    </AuthShell>
  );
}
