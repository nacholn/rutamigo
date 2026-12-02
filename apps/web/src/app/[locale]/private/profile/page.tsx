'use client';

import { useMemo, useState, type FormEvent, type ReactNode } from 'react';
import Link from 'next/link';
import { usePathname, useRouter } from 'next/navigation';
import { Bell, ChevronRight, Contact, Eye, Trophy } from 'lucide-react';
import { useLocale, useTranslations } from 'next-intl';
import {
  PROFILE_BIO_MAX_LENGTH,
  WEB_LOCALES,
  isWebLocale,
  parseProfilePayload,
  type Municipality,
  type Profile,
  type ProfileFieldError,
  type ProfileSport,
  type SupportedLocale,
} from '@rutamigo/config';
import { toast } from '@rutamigo/ui';
import { PageSubfooter } from '@/components/layout/ShellSlots';
import { NavBadge, NavBadgeLabel } from '@/components/layout/private-nav';
import { MunicipalityPicker } from '@/components/profile/MunicipalityPicker';
import { AvatarEditor } from '@/components/profile/AvatarEditor';
import { RankingBadges } from '@/components/rankings/RankingBadges';
import { SportPreferencesEditor } from '@/components/profile/SportPreferencesEditor';
import { Button, Field, TextArea, TextInput, inputClass } from '@/components/ui/form';
import { useAuth } from '@/contexts/AuthContext';
import { useShellBadges } from '@/contexts/ShellBadgesContext';
import { useUnsavedChanges } from '@/hooks/useUnsavedChanges';
import { privateApi } from '@/lib/api';
import { formSnapshot } from '@/lib/formSnapshot';
import { profileErrorFromApi, profileErrorKey } from '@/lib/profile-form';
import { switchLocalePath } from '@/lib/utils';

function Section({ title, children }: { title: string; children: ReactNode }) {
  return (
    <section className="rounded-lg border border-border bg-card p-4 sm:p-5">
      <h2 className="text-lg font-extrabold">{title}</h2>
      <div className="mt-5 space-y-5">{children}</div>
    </section>
  );
}

const FORM_ID = 'profile-settings-form';

/** Contacts (with the friend-request badge), how others see you, rankings and notification settings. */
function ProfileLinks({ userId }: { userId: string }) {
  const t = useTranslations('social');
  const notificationsT = useTranslations('notifications.preferences');
  const rankingsT = useTranslations('rankings');
  const locale = useLocale();
  const { badges } = useShellBadges();
  const row =
    'flex min-h-14 items-center gap-3 rounded-lg border border-border bg-card px-4 py-3 font-bold shadow-card transition-colors hover:bg-muted';
  return (
    <nav aria-label={t('contacts.title')} className="mt-6 grid gap-3 sm:grid-cols-2">
      <Link href={`/${locale}/private/contacts`} className={row}>
        <Contact className="size-5 shrink-0 text-primary" aria-hidden="true" />
        <span className="min-w-0 flex-1">
          <span className="block">{t('contacts.link')}</span>
          <span className="block truncate text-sm font-normal text-muted-foreground">{t('contacts.linkHint')}</span>
        </span>
        <NavBadge count={badges.friendRequests} />
        <NavBadgeLabel count={badges.friendRequests} />
        <ChevronRight className="size-5 shrink-0 text-muted-foreground" aria-hidden="true" />
      </Link>
      <Link href={`/${locale}/private/users/${userId}`} className={row}>
        <Eye className="size-5 shrink-0 text-secondary" aria-hidden="true" />
        <span className="min-w-0 flex-1">{t('profile.viewPublic')}</span>
        <ChevronRight className="size-5 shrink-0 text-muted-foreground" aria-hidden="true" />
      </Link>
      <Link href={`/${locale}/private/rankings`} className={row}>
        <Trophy className="size-5 shrink-0 text-secondary" aria-hidden="true" />
        <span className="min-w-0 flex-1">
          <span className="block">{rankingsT('link')}</span>
          <span className="block truncate text-sm font-normal text-muted-foreground">{rankingsT('linkHint')}</span>
        </span>
        <ChevronRight className="size-5 shrink-0 text-muted-foreground" aria-hidden="true" />
      </Link>
      <Link href={`/${locale}/private/profile/notifications`} className={row}>
        <Bell className="size-5 shrink-0 text-primary" aria-hidden="true" />
        <span className="min-w-0 flex-1">
          <span className="block">{notificationsT('link')}</span>
          <span className="block truncate text-sm font-normal text-muted-foreground">{notificationsT('linkHint')}</span>
        </span>
        <ChevronRight className="size-5 shrink-0 text-muted-foreground" aria-hidden="true" />
      </Link>
    </nav>
  );
}

/** What the form edits, in a comparable shape (formSnapshot). */
function formValues(profile: Profile) {
  return {
    name: profile.name,
    bio: profile.bio ?? '',
    municipalityId: profile.municipality?.id ?? null,
    locale: profile.locale,
    sports: profile.sports,
  };
}

/**
 * Profile settings: PATCH /api/private/me with the whole form. Unsaved edits (sports editor
 * included) are guarded: leaving asks first. Save lives in the shell's subfooter.
 */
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
  const [locale, setLocale] = useState<SupportedLocale>(isWebLocale(profile.locale) ? profile.locale : 'en');
  const [sports, setSports] = useState<ProfileSport[]>(profile.sports);
  const [error, setError] = useState<ProfileFieldError | null>(null);
  const [saving, setSaving] = useState(false);

  // After a save `profile` is the saved one, so the snapshot moves with it.
  const savedSnapshot = useMemo(() => formSnapshot(formValues(profile)), [profile]);
  const dirty =
    formSnapshot({ name, bio, municipalityId: municipality?.id ?? null, locale, sports }) !== savedSnapshot;
  useUnsavedChanges(dirty);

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

    // The form takes what the server stored, so it is clean again.
    setName(res.data.name);
    setBio(res.data.bio ?? '');
    setMunicipality(res.data.municipality);
    setLocale(res.data.locale);
    setSports(res.data.sports);
    setProfile(res.data);
    toast.success(t('settings.saved'));
    // Plain router on purpose: the guard has not seen the clean state yet in this tick.
    if (res.data.locale !== currentLocale) router.replace(switchLocalePath(pathname, res.data.locale));
  };

  return (
    <div className="mx-auto max-w-2xl">
      <h1 className="text-3xl font-black sm:text-4xl">{t('settings.title')}</h1>
      <p className="mt-2 text-muted-foreground">{t('settings.subtitle')}</p>

      <ProfileLinks userId={profile.userId} />

      <AvatarEditor profile={profile} onChange={setProfile} className="mt-6" />

      <RankingBadges className="mt-6" />

      <form id={FORM_ID} onSubmit={handleSubmit} noValidate className="mt-8 space-y-6">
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
                {WEB_LOCALES.map((l) => (
                  <option key={l} value={l}>
                    {languagesT(l)}
                  </option>
                ))}
              </select>
            )}
          </Field>
        </Section>

      </form>

      <PageSubfooter>
        <p className="mr-auto hidden text-sm font-semibold text-muted-foreground sm:block" aria-live="polite">
          {dirty ? t('settings.unsaved') : ''}
        </p>
        <Button type="submit" form={FORM_ID} variant="sun" loading={saving} className="w-full sm:w-auto">
          {t('settings.save')}
        </Button>
      </PageSubfooter>
    </div>
  );
}
