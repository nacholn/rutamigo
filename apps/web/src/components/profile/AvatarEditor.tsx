'use client';

import { useTranslations } from 'next-intl';
import type { AvatarResult, Profile } from '@rutamigo/config';
import { cn, toast } from '@rutamigo/ui';
import { ImagePicker } from '@/components/images/ImagePicker';
import { avatarTint } from '@/lib/social';
import { privateApi } from '@/lib/api';
import { imageUploadError, photoForm } from '@/lib/images';
import { initials } from '@/lib/utils';

/**
 * Profile photo: PUT /api/private/me/avatar (`avatar`) and DELETE. The stored path base goes
 * into the AuthContext profile right away (header, lists), independent of the profile form.
 */
export function AvatarEditor({
  profile,
  onChange,
  className,
}: {
  profile: Profile;
  onChange: (profile: Profile) => void;
  className?: string;
}) {
  const t = useTranslations('images');
  const primary = profile.sports.find((s) => s.isPrimary)?.sport ?? profile.sports[0]?.sport ?? null;

  const fail = (res: Parameters<typeof imageUploadError>[0]) => {
    const error = imageUploadError(res);
    toast.error(t(`errors.${error.key}`, error.values));
    return false;
  };

  const upload = async (file: File) => {
    const res = await privateApi<AvatarResult>('/api/private/me/avatar', { method: 'PUT', body: photoForm('avatar', [file]) });
    if (!res.ok) return fail(res);
    onChange({ ...profile, avatarPathBase: res.data.avatarPathBase });
    toast.success(t('avatar.saved'));
    return true;
  };

  const remove = async () => {
    const res = await privateApi<AvatarResult>('/api/private/me/avatar', { method: 'DELETE' });
    if (!res.ok) return fail(res);
    onChange({ ...profile, avatarPathBase: null });
    toast.success(t('avatar.removed'));
    return true;
  };

  return (
    <section
      aria-labelledby="avatar-editor-title"
      className={cn('rounded-2xl border border-border bg-card p-5 shadow-card sm:p-6', className)}
    >
      <h2 id="avatar-editor-title" className="text-lg font-extrabold">
        {t('avatar.title')}
      </h2>
      <div className="mt-4">
        <ImagePicker
          pathBase={profile.avatarPathBase}
          onUpload={upload}
          onRemove={remove}
          shape="circle"
          alt={t('avatar.alt', { name: profile.name })}
          placeholder={
            <span
              aria-hidden="true"
              className={cn('flex size-full items-center justify-center font-heading text-3xl font-black', avatarTint(primary))}
            >
              {initials(profile.name) || '?'}
            </span>
          }
          texts={{
            add: t('avatar.add'),
            change: t('avatar.change'),
            remove: t('avatar.remove'),
            removeTitle: t('avatar.removeTitle'),
            removeDescription: t('avatar.removeDescription'),
            cancel: t('cancel'),
          }}
        />
      </div>
    </section>
  );
}
