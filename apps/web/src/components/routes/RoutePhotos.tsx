'use client';

import { useCallback, useEffect, useState } from 'react';
import { ImageOff, Trash2 } from 'lucide-react';
import { useTranslations } from 'next-intl';
import type { RouteImage, RouteImageDeleted, RouteImageList, RouteImagesAdded } from '@rutamigo/config';
import { ConfirmDialog, toast } from '@rutamigo/ui';
import { PhotoGrid } from '@/components/images/PhotoGrid';
import { PhotoUploader } from '@/components/images/PhotoUploader';
import { MeetupSection } from '@/components/meetups/MeetupStates';
import { Button } from '@/components/ui/form';
import { ListErrorState } from '@/components/ui/ListGrid';
import { privateApi, type ApiResult } from '@/lib/api';
import { imageUploadError, photoForm } from '@/lib/images';
import { routeApiError } from '@/lib/routes';

/**
 * A route's photos (max ROUTE_LIMITS.photosMax): gallery → Lightbox, uploader for the owner and
 * managers of a group that lists it (with what is left), delete per photo (`canDelete`).
 * `onCover` gets the route's new main image when an upload or delete moved it.
 */
export function RoutePhotos({
  routeId,
  initial,
  onCover,
}: {
  routeId: string;
  initial: RouteImage[];
  onCover?: (pathBase: string | null) => void;
}) {
  const t = useTranslations('routes.photos');
  const imagesT = useTranslations('images');
  const routesT = useTranslations('routes');
  const base = `/api/private/routes/${encodeURIComponent(routeId)}/images` as const;
  const [items, setItems] = useState<RouteImage[]>(initial);
  const [meta, setMeta] = useState<{ canUpload: boolean; remaining: number } | null>(null);
  const [failed, setFailed] = useState(false);
  const [viewer, setViewer] = useState<number | null>(null);
  const [toDelete, setToDelete] = useState<string | null>(null);

  const load = useCallback(async () => {
    setFailed(false);
    const res = await privateApi<RouteImageList>(base);
    if (!res.ok || !Array.isArray(res.data?.items)) return setFailed(true);
    setItems(res.data.items);
    setMeta({ canUpload: res.data.canUpload, remaining: res.data.remaining });
  }, [base]);

  useEffect(() => {
    void load();
  }, [load]);

  const errorText = (res: ApiResult<unknown>) => {
    const route = routeApiError(res);
    if (route.kind === 'general' && route.key === 'imageLimit') return routesT('errors.imageLimit', { max: route.max ?? 0 });
    const error = imageUploadError(res);
    return imagesT(`errors.${error.key}`, error.values);
  };

  const upload = async (files: File[]) => {
    const res = await privateApi<RouteImagesAdded>(base, { method: 'POST', body: photoForm('photos', files) });
    if (!res.ok) {
      toast.error(errorText(res));
      void load();
      return false;
    }
    setItems((current) => [...current, ...res.data.items]);
    onCover?.(res.data.mainImagePathBase);
    toast.success(t('uploaded', { count: res.data.items.length }));
    void load();
    return true;
  };

  const confirmDelete = async () => {
    const id = toDelete;
    setToDelete(null);
    if (!id) return;
    const res = await privateApi<RouteImageDeleted>(`${base}/${encodeURIComponent(id)}`, { method: 'DELETE' });
    if (res.ok || res.status === 404) setItems((current) => current.filter((i) => i.id !== id));
    if (!res.ok) return void toast.error(errorText(res));
    onCover?.(res.data.mainImagePathBase);
    toast.success(t('deleted'));
    void load();
  };

  return (
    <MeetupSection title={items.length ? t('titleCount', { count: items.length }) : t('title')} id="route-photos">
      {failed && items.length === 0 ? (
        <ListErrorState title={t('loadError')} onRetry={() => void load()} />
      ) : (
        <div className="space-y-4">
          {items.length === 0 ? (
            <p className="flex items-center gap-2 text-muted-foreground">
              <ImageOff className="size-5" aria-hidden="true" />
              {t('empty')}
            </p>
          ) : (
            <PhotoGrid
              images={items.map((i) => i.pathBase)}
              label={t('label')}
              open={viewer}
              onOpenChange={setViewer}
              actionsFor={(index, close) => {
                const image = items[index];
                if (!image?.canDelete) return null;
                return (
                  <Button
                    variant="outline"
                    className="h-11 px-4 text-sm"
                    onClick={() => {
                      close();
                      setToDelete(image.id);
                    }}
                  >
                    <Trash2 aria-hidden="true" />
                    {t('delete')}
                  </Button>
                );
              }}
            />
          )}
          {meta?.canUpload && <PhotoUploader remaining={meta.remaining} onUpload={upload} />}
        </div>
      )}
      <ConfirmDialog
        open={toDelete !== null}
        onOpenChange={(open) => !open && setToDelete(null)}
        title={t('deleteTitle')}
        description={t('deleteDescription')}
        confirmText={t('delete')}
        cancelText={t('cancel')}
        variant="destructive"
        onConfirm={() => void confirmDelete()}
      />
    </MeetupSection>
  );
}
