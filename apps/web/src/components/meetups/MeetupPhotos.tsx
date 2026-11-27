'use client';

import { useState } from 'react';
import { ImageOff, Trash2 } from 'lucide-react';
import { useTranslations } from 'next-intl';
import { ConfirmDialog, toast } from '@rutamigo/ui';
import { PhotoGrid } from '@/components/images/PhotoGrid';
import { PhotoUploader } from '@/components/images/PhotoUploader';
import { Button } from '@/components/ui/form';
import { ListErrorState } from '@/components/ui/ListGrid';
import { useMeetupImages } from '@/hooks/useMeetupImages';
import { imageUploadError } from '@/lib/images';
import { MeetupSection } from './MeetupStates';

/**
 * The meetup page's photos: thumbnails → Lightbox, "load more", the uploader for whoever may
 * add photos (with what is left) and delete for the uploader / organiser / group managers
 * (`canDelete` per photo), behind a confirmation. A moved cover calls `onCoverChange`.
 */
export function MeetupPhotos({ meetupId, onCoverChange }: { meetupId: string; onCoverChange?: () => void }) {
  const t = useTranslations('images');
  const photos = useMeetupImages(meetupId, { onCover: () => onCoverChange?.() });
  const [viewer, setViewer] = useState<number | null>(null);
  const [toDelete, setToDelete] = useState<string | null>(null);

  const errorText = (res: Parameters<typeof imageUploadError>[0]) => {
    const error = imageUploadError(res);
    return t(`errors.${error.key}`, error.values);
  };

  const upload = async (files: File[]) => {
    const res = await photos.upload(files);
    if (!res.ok) {
      toast.error(errorText(res));
      return false;
    }
    toast.success(t('gallery.uploaded', { count: res.data.items.length }));
    return true;
  };

  const confirmDelete = async () => {
    if (!toDelete) return;
    const res = await photos.remove(toDelete);
    setToDelete(null);
    if (!res.ok) return void toast.error(errorText(res));
    toast.success(t('gallery.deleted'));
  };

  const title = photos.status === 'ready' ? t('gallery.titleCount', { count: photos.items.length }) : t('gallery.title');

  return (
    <MeetupSection title={title} id="meetup-photos">
      {photos.status === 'loading' ? (
        <div className="grid grid-cols-3 gap-2 sm:grid-cols-4" role="status" aria-busy="true">
          <span className="sr-only">{t('gallery.loading')}</span>
          {Array.from({ length: 3 }, (_, i) => (
            <div key={i} className="aspect-square animate-pulse rounded-xl bg-muted" aria-hidden="true" />
          ))}
        </div>
      ) : photos.status === 'error' ? (
        <ListErrorState title={t('gallery.loadError')} onRetry={() => void photos.reload()} />
      ) : (
        <div className="space-y-4">
          {photos.items.length === 0 ? (
            <p className="flex items-center gap-2 text-muted-foreground">
              <ImageOff className="size-5" aria-hidden="true" />
              {t('gallery.empty')}
            </p>
          ) : (
            <PhotoGrid
              images={photos.items.map((i) => i.pathBase)}
              label={t('gallery.label')}
              open={viewer}
              onOpenChange={setViewer}
              actionsFor={(index, close) => {
                const image = photos.items[index];
                if (!image) return null;
                return (
                  <>
                    {image.uploadedBy && (
                      <span className="hidden truncate text-sm sm:inline">
                        {t('gallery.by', { name: image.uploadedBy.name })}
                      </span>
                    )}
                    {image.canDelete && (
                      <Button
                        variant="outline"
                        className="h-11 px-4 text-sm"
                        onClick={() => {
                          close();
                          setToDelete(image.id);
                        }}
                      >
                        <Trash2 aria-hidden="true" />
                        {t('gallery.delete')}
                      </Button>
                    )}
                  </>
                );
              }}
            />
          )}
          {photos.hasMore && (
            <Button
              variant="outline"
              className="w-full sm:w-auto"
              onClick={() => void photos.loadMore()}
              loading={photos.loadingMore}
            >
              {t('gallery.loadMore')}
            </Button>
          )}
          {photos.canUpload && <PhotoUploader remaining={photos.remaining} onUpload={upload} />}
        </div>
      )}

      <ConfirmDialog
        open={toDelete !== null}
        onOpenChange={(open) => !open && setToDelete(null)}
        title={t('gallery.deleteTitle')}
        description={t('gallery.deleteDescription')}
        confirmText={t('gallery.delete')}
        cancelText={t('cancel')}
        variant="destructive"
        onConfirm={() => void confirmDelete()}
      />
    </MeetupSection>
  );
}
