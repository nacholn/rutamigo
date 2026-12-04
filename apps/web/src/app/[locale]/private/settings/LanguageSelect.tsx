'use client';

import { useState } from 'react';
import { usePathname, useRouter } from 'next/navigation';
import { Languages } from 'lucide-react';
import { useLocale, useTranslations } from 'next-intl';
import { WEB_LOCALES, isWebLocale, type Profile, type SupportedLocale } from '@rutamigo/config';
import { cn, toast } from '@rutamigo/ui';
import { inputClass } from '@/components/ui/form';
import { useAuth } from '@/contexts/AuthContext';
import { privateApi } from '@/lib/api';
import { switchLocalePath } from '@/lib/utils';

/**
 * Settings → Account → Language: saves at once (PATCH /api/private/me `{ locale }`, the same
 * field the profile form edits) and moves to the same page in the new language.
 */
export function LanguageSelect({ profile }: { profile: Profile }) {
  const t = useTranslations('settings.language');
  const languagesT = useTranslations('languages');
  const currentLocale = useLocale();
  const router = useRouter();
  const pathname = usePathname();
  const { setProfile } = useAuth();
  const [value, setValue] = useState<SupportedLocale>(isWebLocale(profile.locale) ? profile.locale : 'en');
  const [saving, setSaving] = useState(false);

  const change = async (next: SupportedLocale) => {
    const previous = value;
    setValue(next);
    setSaving(true);
    const res = await privateApi<Profile>('/api/private/me', { method: 'PATCH', json: { locale: next } });
    setSaving(false);
    if (!res.ok) {
      setValue(previous);
      toast.error(t('error'));
      return;
    }
    setProfile(res.data);
    toast.success(t('saved'));
    if (res.data.locale !== currentLocale) router.replace(switchLocalePath(pathname, res.data.locale));
  };

  return (
    <div className="flex min-h-12 items-center gap-3">
      <Languages className="size-5 shrink-0 text-primary" aria-hidden="true" />
      <label htmlFor="settings-language" className="min-w-0 flex-1 font-bold">
        {t('title')}
      </label>
      <select
        id="settings-language"
        value={value}
        disabled={saving}
        aria-busy={saving || undefined}
        onChange={(e) => void change(e.target.value as SupportedLocale)}
        className={cn(inputClass, 'w-auto min-w-36')}
      >
        {WEB_LOCALES.map((l) => (
          <option key={l} value={l}>
            {languagesT(l)}
          </option>
        ))}
      </select>
    </div>
  );
}
