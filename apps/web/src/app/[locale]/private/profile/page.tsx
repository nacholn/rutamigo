'use client';

import { useState, type FormEvent, type ReactNode } from 'react';
import { usePathname, useRouter } from 'next/navigation';
import { useLocale, useTranslations } from 'next-intl';
import {
  PROFILE_BIO_MAX_LENGTH,
  SUPPORTED_LOCALES,
  parseProfilePayload,
  type Municipality,
  type Profile,
  type ProfileFieldError,
  type ProfileSport,
  type SupportedLocale,
} from '@rutamigo/config';
import { toast } from '@rutamigo/ui';
import { MunicipalityPicker } from '@/components/profile/MunicipalityPicker';
import { SportPreferencesEditor } from '@/components/profile/SportPreferencesEditor';
import { Button, Field, TextArea, TextInput, inputClass } from '@/components/ui/form';
import { useAuth } from '@/contexts/AuthContext';
import { privateApi } from '@/lib/api';
import { profileErrorFromApi, profileErrorKey } from '@/lib/profile-form';
import { switchLocalePath } from '@/lib/utils';

function Section({ title, children }: { title: string; children: ReactNode }) {
  return (
    <section className="rounded-2xl border border-border bg-card p-5 shadow-card sm:p-6">
      <h2 className="text-lg font-extrabold">{title}</h2>
      <div className="mt-5 space-y-5">{children}</div>
    </section>
  );
}

/** Profile settings: PATCH /api/private/me with the whole form. */
export default function ProfileSettingsPage() {
  const { profile } = useAuth();
  // PrivateShell only renders pages once the profile is loaded.
  return profile ? <ProfileForm profile={profile} /> : null;
}

function ProfileForm({ profile }: { profile: Profile }) {
  const t = useTranslations('profile');
  const languagesT = useTranslations('languages');
  const currentLocale = useLocale();
  const router = useRouter();
  const pathname = usePathname();
  const { setProfile } = useAuth();

  const [name, setName] = useState(profile.name);
  const [bio, setBio] = useState(profile.bio ?? '');
  const [municipality, setMunicipality] = useState<Municipality | null>(profile.municipality);
  const [locale, setLocale] = useState<SupportedLocale>(profile.locale);
  const [sports, setSports] = useState<ProfileSport[]>(profile.sports);
  const [error, setError] = useState<ProfileFieldError | null>(null);
  const [saving, setSaving] = useState(false);

  const message = (field: ProfileFieldError['field']) =>
    error?.field === field ? t(profileErrorKey(error)) : null;

  const handleSubmit = async (event: FormEvent) => {
    event.preventDefault();
    setError(null);
    const parsed = parseProfilePayload(
      { name, bio, municipalityId: municipality?.id ?? null, locale, sports },
      'update'
    );
    if (!parsed.ok) return setError(parsed);

    setSaving(true);
    const res = await privateApi<Profile>('/api/private/me', { method: 'PATCH', json: parsed.value });
    setSaving(false);

    if (!res.ok) {
      const fieldError = res.status === 400 ? profileErrorFromApi(res.details) : null;
      if (fieldError) setError(fieldError);
      else toast.error(t('errors.save'));
      return;
    }

    setProfile(res.data);
    toast.success(t('settings.saved'));
    if (res.data.locale !== currentLocale) router.replace(switchLocalePath(pathname, res.data.locale));
  };

  return (
    <div className="mx-auto max-w-2xl">
      <h1 className="text-3xl font-black sm:text-4xl">{t('settings.title')}</h1>
      <p className="mt-2 text-muted-foreground">{t('settings.subtitle')}</p>

      <form onSubmit={handleSubmit} noValidate className="mt-8 space-y-6">
        <Section title={t('settings.about')}>
          <Field id="name" label={t('fields.name')} error={message('name')}>
            {(aria) => (
              <TextInput
                {...aria}
                autoComplete="name"
                placeholder={t('fields.namePlaceholder')}
                value={name}
                onChange={(e) => setName(e.target.value)}
              />
            )}
          </Field>
          <Field
            id="bio"
            label={t('fields.bio')}
            hint={t('fields.bioHint', { max: PROFILE_BIO_MAX_LENGTH })}
            error={message('bio')}
          >
            {(aria) => (
              <TextArea
                {...aria}
                maxLength={PROFILE_BIO_MAX_LENGTH}
                value={bio}
                onChange={(e) => setBio(e.target.value)}
              />
            )}
          </Field>
          <Field id="municipality" label={t('fields.municipality')} error={message('municipalityId')}>
            {(aria) => <MunicipalityPicker aria={aria} value={municipality} onChange={setMunicipality} />}
          </Field>
        </Section>

        <Section title={t('settings.sports')}>
          <SportPreferencesEditor
            value={sports}
            onChange={setSports}
            error={error?.field === 'sports' ? { message: t(profileErrorKey(error)), index: error.index } : null}
          />
        </Section>

        <Section title={t('settings.account')}>
          <Field id="email" label={t('fields.email')}>
            {(aria) => <TextInput {...aria} type="email" value={profile.email} readOnly disabled />}
          </Field>
          <Field id="locale" label={t('fields.locale')} error={message('locale')}>
            {(aria) => (
              <select
                {...aria}
                value={locale}
                onChange={(e) => setLocale(e.target.value as SupportedLocale)}
                className={inputClass}
              >
                {SUPPORTED_LOCALES.map((l) => (
                  <option key={l} value={l}>
                    {languagesT(l)}
                  </option>
                ))}
              </select>
            )}
          </Field>
        </Section>

        <div className="sticky bottom-0 -mx-4 border-t border-border bg-background/95 px-4 py-4 backdrop-blur pb-safe sm:static sm:mx-0 sm:border-0 sm:bg-transparent sm:p-0">
          <Button type="submit" variant="sun" loading={saving} className="w-full sm:w-auto">
            {t('settings.save')}
          </Button>
        </div>
      </form>
    </div>
  );
}
