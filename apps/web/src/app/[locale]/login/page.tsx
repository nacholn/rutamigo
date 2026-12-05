'use client';

import { Suspense, useEffect, useState, type FormEvent } from 'react';
import Link from 'next/link';
import { useSearchParams } from 'next/navigation';
import { useLocale, useTranslations } from 'next-intl';
import { AuthShell, OrDivider } from '@/components/auth/AuthShell';
import { AppleButton } from '@/components/auth/AppleButton';
import { GoogleButton } from '@/components/auth/GoogleButton';
import { Alert, Button, Field, PasswordInput, TextInput } from '@/components/ui/form';
import { useAccountRedirect } from '@/hooks/useAccountRedirect';
import { isEmail, signInWithEmail, type AuthErrorKey } from '@/lib/auth';
import { cn } from '@/lib/utils';

const CONTACT_EMAIL = process.env.NEXT_PUBLIC_CONTACT_EMAIL || 'hola@rutamigo.com';

function LoginForm() {
  const t = useTranslations('auth');
  const common = useTranslations('common');
  const locale = useLocale();
  const params = useSearchParams();
  const next = params.get('next');
  const status = useAccountRedirect('guest', { next });

  const [email, setEmail] = useState('');
  const [password, setPassword] = useState('');
  const [errors, setErrors] = useState<{ email?: string; password?: string }>({});
  const [formError, setFormError] = useState<AuthErrorKey | null>(null);
  const [submitting, setSubmitting] = useState(false);

  const blocked = status === 'blocked' || params.get('reason') === 'blocked';

  // A blocked account is signed out right after signing in: stop the spinner.
  useEffect(() => {
    if (status === 'blocked') setSubmitting(false);
  }, [status]);

  const handleSubmit = async (event: FormEvent) => {
    event.preventDefault();
    const nextErrors = {
      email: !email.trim()
        ? t('validation.emailRequired')
        : !isEmail(email)
          ? t('validation.emailInvalid')
          : undefined,
      password: password ? undefined : t('validation.passwordRequired'),
    };
    setErrors(nextErrors);
    setFormError(null);
    if (nextErrors.email || nextErrors.password) return;

    setSubmitting(true);
    const { error } = await signInWithEmail(email, password);
    if (error) {
      setFormError(error);
      setSubmitting(false);
    }
    // On success the auth context loads the profile and useAccountRedirect moves on.
  };

  return (
    <AuthShell
      title={t('login.title')}
      subtitle={t('login.subtitle')}
      footer={
        <>
          {t('login.noAccount')}{' '}
          <Link href={`/${locale}/register`} className="font-bold text-primary hover:underline">
            {t('login.register')}
          </Link>
        </>
      }
    >
      <div className="space-y-4">
        {blocked && <Alert>{t('login.blocked', { email: CONTACT_EMAIL })}</Alert>}
        {formError && <Alert>{t(`errors.${formError}`)}</Alert>}
      </div>

      <div className={cn('space-y-3', (blocked || formError) && 'mt-6')}>
        <GoogleButton next={next ?? undefined} onError={setFormError} />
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
        <Field id="password" label={t('password')} error={errors.password}>
          {(aria) => (
            <PasswordInput
              {...aria}
              autoComplete="current-password"
              value={password}
              onChange={(e) => setPassword(e.target.value)}
              showLabel={t('showPassword')}
              hideLabel={t('hidePassword')}
            />
          )}
        </Field>
        <div className="text-right">
          <Link href={`/${locale}/forgot-password`} className="text-sm font-semibold text-primary hover:underline">
            {t('login.forgot')}
          </Link>
        </div>
        <Button type="submit" variant="sun" className="w-full" loading={submitting}>
          {t('login.submit')}
        </Button>
      </form>
    </AuthShell>
  );
}

export default function LoginPage() {
  return (
    <Suspense>
      <LoginForm />
    </Suspense>
  );
}
