'use client';

import { ImageIcon } from 'lucide-react';
import { useTranslations } from 'next-intl';
import type { MainImageResult } from '@rutamigo/config';
import { toast } from '@rutamigo/ui';
import { ImagePicker } from '@/components/images/ImagePicker';
import { privateApi, type ApiResult } from '@/lib/api';
import { imageUploadError, photoForm } from '@/lib/images';
import { GroupSection } from './GroupStates';

/**
 * Group owner / admins: change or remove the main image (PUT / DELETE
 * /api/private/groups/:id/main-image, field `image`). `onChange` gets the new path base.
 */
export function GroupMainImageEditor({
  groupId,
  pathBase,
  groupName,
  onChange,
}: {
  groupId: string;
  pathBase: string | null;
  groupName: string;
  onChange: (pathBase: string | null) => void;
}) {
  const t = useTranslations('images');
  const path = `/api/private/groups/${encodeURIComponent(groupId)}/main-image` as const;

  const done = (res: ApiResult<MainImageResult>, success: string) => {
    if (!res.ok) {
      const error = imageUploadError(res);
      toast.error(t(`errors.${error.key}`, error.values));
      return false;
    }
    onChange(res.data.mainImagePathBase);
    toast.success(success);
    return true;
  };

  return (
    <GroupSection title={t('groupImage.title')}>
      <ImagePicker
        pathBase={pathBase}
        shape="wide"
        alt={t('groupImage.alt', { name: groupName })}
        placeholder={<ImageIcon className="size-8 text-muted-foreground" aria-hidden="true" />}
        onUpload={async (file) =>
          done(await privateApi<MainImageResult>(path, { method: 'PUT', body: photoForm('image', [file]) }), t('groupImage.saved'))
        }
        onRemove={async () => done(await privateApi<MainImageResult>(path, { method: 'DELETE' }), t('groupImage.removed'))}
        texts={{
          add: t('groupImage.add'),
          change: t('groupImage.change'),
          remove: t('groupImage.remove'),
          removeTitle: t('groupImage.removeTitle'),
          removeDescription: t('groupImage.removeDescription'),
          cancel: t('cancel'),
        }}
      />
    </GroupSection>
  );
}
