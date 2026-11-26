'use client';

import { useEffect, useRef, useState, type FormEvent } from 'react';
import { useRouter } from 'next/navigation';
import { useLocale, useTranslations } from 'next-intl';
import {
  formatPace,
  parseProfileName,
  parseProfilePayload,
  parseProfileSports,
  type Municipality,
  type Profile,
  type ProfileFieldError,
  type ProfileSport,
} from '@rutamigo/config';
import { Logo, SportBadge, cn, toast } from '@rutamigo/ui';
import { AccountError } from '@/components/auth/AccountError';
import { MunicipalityPicker } from '@/components/profile/MunicipalityPicker';
import { SportPreferencesEditor } from '@/components/profile/SportPreferencesEditor';
import { Alert, Button, Field, Spinner, TextInput } from '@/components/ui/form';
import { useAuth } from '@/contexts/AuthContext';
import { useAccountRedirect } from '@/hooks/useAccountRedirect';
import { privateApi } from '@/lib/api';
import { profileErrorFromApi, profileErrorKey } from '@/lib/profile-form';

const STEPS = ['about', 'sports', 'confirm'] as const;
type Step = (typeof STEPS)[number];

/** Which step shows each field, to jump back to it when the server rejects it. */
const STEP_OF: Record<ProfileFieldError['field'], Step> = {
  name: 'about',
  bio: 'about',
  municipalityId: 'about',
  locale: 'about',
  sports: 'sports',
  acceptTerms: 'confirm',
};

/** First sign-in: name, town and sports. Creates the profile with POST /api/private/me. */
export default function OnboardingPage() {
  const t = useTranslations('onboarding');
  const profileT = useTranslations('profile');
  const sportsT = useTranslations('sports');
  const levelsT = useTranslations('levels');
  const common = useTranslations('common');
  const locale = useLocale();
  const router = useRouter();
  const { user, setProfile } = useAuth();
  const status = useAccountRedirect('onboarding');

  const [step, setStep] = useState<Step>('about');
  const [name, setName] = useState('');
  const prefilled = useRef(false);
  const [municipality, setMunicipality] = useState<Municipality | null>(null);
  const [sports, setSports] = useState<ProfileSport[]>([]);
  const [acceptTerms, setAcceptTerms] = useState(false);
  const [error, setError] = useState<ProfileFieldError | null>(null);
  const [saveFailed, setSaveFailed] = useState(false);
  const [submitting, setSubmitting] = useState(false);

  // Google accounts bring a name: suggest it once the session is known.
  useEffect(() => {
    if (prefilled.current || !user) return;
    prefilled.current = true;
    const metadata = user.user_metadata ?? {};
    const suggested = (metadata.full_name ?? metadata.name) as unknown;
    if (typeof suggested === 'string') setName((current) => current || suggested);
  }, [user]);

  if (status === 'error') return <AccountError />;
  if (status !== 'needsOnboarding') return <Spinner label={common('loading')} />;

  const stepIndex = STEPS.indexOf(step);
  const message = (field: ProfileFieldError['field']) =>
    error?.field === field ? profileT(profileErrorKey(error)) : null;

  const payload = () => ({
    name,
    municipalityId: municipality?.id,
    locale,
    sports,
    acceptTerms,
  });

  const goNext = () => {
    setError(null);
    if (step === 'about') {
      const parsedName = parseProfileName(name);
      if (!parsedName.ok) return setError(parsedName);
      if (!municipality) return setError({ field: 'municipalityId', code: 'required' });
      setName(parsedName.value);
      setStep('sports');
    } else if (step === 'sports') {
      const parsed = parseProfileSports(sports);
      if (!parsed.ok) return setError(parsed);
      setStep('confirm');
    }
    window.scrollTo({ top: 0 });
  };

  const handleSubmit = async (event: FormEvent) => {
    event.preventDefault();
    if (step !== 'confirm') return goNext();

    setError(null);
    setSaveFailed(false);
    const parsed = parseProfilePayload(payload(), 'create');
    if (!parsed.ok) {
      setError(parsed);
      return setStep(STEP_OF[parsed.field]);
    }

    setSubmitting(true);
    const res = await privateApi<Profile>('/api/private/me', { method: 'POST', json: parsed.value });
    setSubmitting(false);

    if (res.ok) {
      setProfile(res.data);
      toast.success(t('created'));
      return router.replace(`/${locale}/private`);
    }
    // Created meanwhile (another tab): just reload it.
    if (res.status === 409) return router.replace(`/${locale}/private`);
    const fieldError = res.status === 400 ? profileErrorFromApi(res.details) : null;
    if (fieldError) {
      setError(fieldError);
      setStep(STEP_OF[fieldError.field]);
    } else {
      setSaveFailed(true);
    }
  };

  return (
    <div className="min-h-dvh bg-background">
      <header className="container-page flex h-header items-center">
        <Logo markClassName="size-9" textClassName="text-xl" />
      </header>

      <main className="container-page pb-16">
        <div className="mx-auto max-w-xl">
          <p className="text-sm font-bold uppercase tracking-wide text-primary">
            {t('step', { current: stepIndex + 1, total: STEPS.length })} · {t(`steps.${step}`)}
          </p>
          <ol className="mt-3 grid grid-cols-3 gap-2" aria-hidden="true">
            {STEPS.map((s, i) => (
              <li key={s} className={cn('h-1.5 rounded-full', i <= stepIndex ? 'bg-gradient-route' : 'bg-muted')} />
            ))}
          </ol>

          <h1 className="mt-8 text-3xl font-black sm:text-4xl">{t(`${step}.title`)}</h1>
          <p className="mt-3 text-muted-foreground">{t(`${step}.text`)}</p>

          <form onSubmit={handleSubmit} noValidate className="mt-8 space-y-6">
            {step === 'about' && (
              <>
                <Field id="name" label={profileT('fields.name')} error={message('name')}>
                  {(aria) => (
                    <TextInput
                      {...aria}
                      autoComplete="name"
                      placeholder={profileT('fields.namePlaceholder')}
                      value={name}
                      onChange={(e) => setName(e.target.value)}
                    />
                  )}
                </Field>
                <Field id="municipality" label={profileT('fields.municipality')} error={message('municipalityId')}>
                  {(aria) => <MunicipalityPicker aria={aria} value={municipality} onChange={setMunicipality} />}
                </Field>
              </>
            )}

            {step === 'sports' && (
              <SportPreferencesEditor
                value={sports}
                onChange={setSports}
                error={error?.field === 'sports' ? { message: profileT(profileErrorKey(error)), index: error.index } : null}
              />
            )}

            {step === 'confirm' && (
              <>
                <dl className="divide-y divide-border rounded-2xl border border-border bg-card shadow-card">
                  <div className="flex justify-between gap-4 p-4">
                    <dt className="text-muted-foreground">{t('confirm.name')}</dt>
                    <dd className="text-right font-bold">{name}</dd>
                  </div>
                  <div className="flex justify-between gap-4 p-4">
                    <dt className="text-muted-foreground">{t('confirm.where')}</dt>
                    <dd className="text-right font-bold">
                      {municipality?.name} <span className="font-normal text-muted-foreground">· {municipality?.provinceName}</span>
                    </dd>
                  </div>
                  <div className="space-y-2 p-4">
                    <dt className="text-muted-foreground">{t('confirm.sports')}</dt>
                    {sports.map((s) => (
                      <dd key={s.sport} className="flex flex-wrap items-center gap-2">
                        <SportBadge sport={s.sport}>{sportsT(`${s.sport}.name`)}</SportBadge>
                        <span className="text-sm font-semibold">{levelsT(s.level)}</span>
                        {s.paceSecPerKm ? (
                          <span className="text-sm text-muted-foreground tabular">
                            {profileT('sports.paceValue', { pace: formatPace(s.paceSecPerKm) })}
                          </span>
                        ) : null}
                      </dd>
                    ))}
                  </div>
                </dl>

                <div className="space-y-1.5">
                  <label className="flex min-h-11 cursor-pointer items-start gap-3">
                    <input
                      type="checkbox"
                      checked={acceptTerms}
                      onChange={(e) => setAcceptTerms(e.target.checked)}
                      aria-invalid={error?.field === 'acceptTerms' || undefined}
                      aria-describedby={error?.field === 'acceptTerms' ? 'terms-error' : undefined}
                      className="mt-1 size-5 shrink-0 accent-primary"
                    />
                    <span>{t('confirm.terms')}</span>
                  </label>
                  {message('acceptTerms') && (
                    <p id="terms-error" role="alert" className="text-sm font-semibold text-destructive">
                      {message('acceptTerms')}
                    </p>
                  )}
                </div>
                {saveFailed && <Alert>{profileT('errors.save')}</Alert>}
              </>
            )}

            <div className="flex items-center justify-between gap-3 pt-2">
              {stepIndex > 0 ? (
                <Button variant="ghost" onClick={() => { setError(null); setStep(STEPS[stepIndex - 1]); }}>
                  {common('back')}
                </Button>
              ) : (
                <span />
              )}
              <Button type="submit" variant="sun" loading={submitting} className="min-w-40">
                {step === 'confirm' ? t('confirm.submit') : common('next')}
              </Button>
            </div>
          </form>
        </div>
      </main>
    </div>
  );
}
