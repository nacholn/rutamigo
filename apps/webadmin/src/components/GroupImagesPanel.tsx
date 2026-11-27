'use client';

import { useCallback, useEffect, useRef, useState } from 'react';
import { ImagePlus, Trash2, Upload, X } from 'lucide-react';
import {
  IMAGE_LIMITS,
  imageSrcSetAttr,
  imageUrl,
  type AdminGroup,
  type GroupImage,
  type GroupImageList,
  type MainImageResult,
} from '@rutamigo/config';
import { ConfirmDialog, toast } from '@rutamigo/ui';
import { adminApi } from '@/lib/api';
import {
  IMAGE_ACCEPT,
  MAX_IMAGE_MB,
  gallerySlots,
  imageErrorMessage,
  imageFileError,
  imagesForm,
  pickGalleryFiles,
} from '@/lib/group-images';
import { Button, Panel } from '@/components/ui';

interface Preview {
  file: File;
  url: string;
}

/**
 * Local previews of selected files. Every object URL is revoked when its preview is removed,
 * after an upload and on unmount, so nothing leaks while the admin tries several files.
 */
function usePreviews() {
  const [items, setItems] = useState<Preview[]>([]);
  const live = useRef(new Set<string>());

  useEffect(() => {
    const urls = live.current;
    return () => {
      urls.forEach((url) => URL.revokeObjectURL(url));
      urls.clear();
    };
  }, []);

  const add = useCallback((files: File[]) => {
    const next = files.map((file) => {
      const url = URL.createObjectURL(file);
      live.current.add(url);
      return { file, url };
    });
    setItems((prev) => [...prev, ...next]);
  }, []);

  const remove = useCallback((url: string) => {
    URL.revokeObjectURL(url);
    live.current.delete(url);
    setItems((prev) => prev.filter((p) => p.url !== url));
  }, []);

  const clear = useCallback(() => {
    live.current.forEach((url) => URL.revokeObjectURL(url));
    live.current.clear();
    setItems([]);
  }, []);

  return { items, add, remove, clear };
}

type DeleteTarget = { kind: 'main' } | { kind: 'photo'; image: GroupImage; n: number } | null;

/** Main image and gallery of one group: upload, replace and delete (files are removed too). */
export function GroupImagesPanel({
  group,
  onClose,
  onChanged,
}: {
  group: AdminGroup;
  onClose: () => void;
  /** Called after any change (the list shows the main image thumbnail). */
  onChanged: () => void;
}) {
  const [mainPath, setMainPath] = useState<string | null>(group.mainImagePathBase);
  const [gallery, setGallery] = useState<GroupImageList | null>(null);
  const [loadError, setLoadError] = useState<string | null>(null);
  const [mainError, setMainError] = useState<string | null>(null);
  const [galleryErrors, setGalleryErrors] = useState<string[]>([]);
  const [busy, setBusy] = useState<'main' | 'gallery' | 'delete' | null>(null);
  const [target, setTarget] = useState<DeleteTarget>(null);
  const mainPreview = usePreviews();
  const galleryPreview = usePreviews();
  const mainInput = useRef<HTMLInputElement>(null);
  const galleryInput = useRef<HTMLInputElement>(null);

  useEffect(() => {
    let cancelled = false;
    adminApi<GroupImageList>(`/api/webadmin/groups/${group.id}/images`).then((res) => {
      if (cancelled) return;
      if (res.ok) setGallery(res.data);
      else setLoadError(imageErrorMessage(res.status, res.details, res.error));
    });
    return () => {
      cancelled = true;
    };
  }, [group.id]);

  const count = gallery?.items.length ?? 0;
  const max = gallery?.max ?? IMAGE_LIMITS.groupGalleryMax;
  const slots = gallerySlots(count, max) - galleryPreview.items.length;
  const pendingMain = mainPreview.items[0] ?? null;

  // ── Main image ──────────────────────────────────────────────────────────────

  const chooseMain = (file: File | undefined) => {
    if (!file) return;
    const error = imageFileError(file);
    mainPreview.clear();
    if (error) return setMainError(`«${file.name}»: ${error}`);
    setMainError(null);
    mainPreview.add([file]);
  };

  const uploadMain = async () => {
    if (!pendingMain) return;
    setBusy('main');
    const res = await adminApi<MainImageResult>(`/api/webadmin/groups/${group.id}/main-image`, {
      method: 'PUT',
      body: imagesForm('image', [pendingMain.file]),
    });
    setBusy(null);
    if (!res.ok) return setMainError(imageErrorMessage(res.status, res.details, res.error));
    mainPreview.clear();
    setMainError(null);
    setMainPath(res.data.mainImagePathBase);
    toast.success('Imagen principal actualizada');
    onChanged();
  };

  // ── Gallery ─────────────────────────────────────────────────────────────────

  const chooseGallery = (files: File[]) => {
    if (files.length === 0) return;
    const { accepted, errors } = pickGalleryFiles(files, slots);
    setGalleryErrors(errors);
    galleryPreview.add(accepted);
  };

  const uploadGallery = async () => {
    if (galleryPreview.items.length === 0) return;
    setBusy('gallery');
    const res = await adminApi<GroupImageList>(`/api/webadmin/groups/${group.id}/images`, {
      method: 'POST',
      body: imagesForm(
        'photos',
        galleryPreview.items.map((p) => p.file)
      ),
    });
    setBusy(null);
    if (!res.ok) return setGalleryErrors([imageErrorMessage(res.status, res.details, res.error)]);
    const added = galleryPreview.items.length;
    galleryPreview.clear();
    setGalleryErrors([]);
    setGallery(res.data);
    toast.success(added === 1 ? 'Foto subida' : `${added} fotos subidas`);
    onChanged();
  };

  // ── Deletes ─────────────────────────────────────────────────────────────────

  const confirmDelete = async () => {
    if (!target) return;
    setBusy('delete');
    if (target.kind === 'main') {
      const res = await adminApi<MainImageResult>(`/api/webadmin/groups/${group.id}/main-image`, { method: 'DELETE' });
      setBusy(null);
      setTarget(null);
      if (!res.ok) return toast.error(imageErrorMessage(res.status, res.details, res.error));
      setMainPath(null);
      toast.success('Imagen principal quitada');
    } else {
      const { image } = target;
      const res = await adminApi<{ id: string; deleted: true }>(`/api/webadmin/groups/${group.id}/images/${image.id}`, {
        method: 'DELETE',
      });
      setBusy(null);
      setTarget(null);
      if (!res.ok && res.status !== 404) return toast.error(imageErrorMessage(res.status, res.details, res.error));
      // 404 image_not_found: it was already gone, drop it from the list anyway.
      setGallery((g) => (g ? { ...g, items: g.items.filter((i) => i.id !== image.id) } : g));
      toast.success('Foto borrada');
    }
    onChanged();
  };

  return (
    <Panel className="mb-6 p-5">
      <div className="mb-4 flex flex-wrap items-start justify-between gap-3">
        <div>
          <h2 className="text-xl font-extrabold">Imágenes de {group.name}</h2>
          <p className="text-sm text-muted-foreground">
            Se guardan en WebP en varios tamaños; máximo {MAX_IMAGE_MB} MB por archivo.
            {!group.isActive && ' Grupo inactivo: las imágenes no se ven fuera del panel.'}
          </p>
        </div>
        <Button variant="ghost" onClick={onClose}>
          Cerrar
        </Button>
      </div>

      {/* Main image */}
      <section aria-labelledby="group-main-image" className="space-y-3">
        <h3 id="group-main-image" className="text-lg font-bold">
          Imagen principal
        </h3>
        <div className="flex flex-wrap items-start gap-5">
          <div className="w-full max-w-sm">
            {pendingMain ? (
              /* eslint-disable-next-line @next/next/no-img-element -- local preview (object URL) */
              <img
                src={pendingMain.url}
                alt="Vista previa de la nueva imagen principal"
                className="aspect-video w-full rounded-lg bg-muted object-cover ring-2 ring-primary"
              />
            ) : mainPath ? (
              /* eslint-disable-next-line @next/next/no-img-element -- pre-resized upload */
              <img
                src={imageUrl(mainPath, 'medium')}
                srcSet={imageSrcSetAttr(mainPath)}
                sizes="24rem"
                alt={`Imagen principal de ${group.name}`}
                className="aspect-video w-full rounded-lg bg-muted object-cover"
              />
            ) : (
              <div className="flex aspect-video w-full items-center justify-center rounded-lg border border-dashed border-border bg-muted text-sm text-muted-foreground">
                Sin imagen principal
              </div>
            )}
          </div>

          <div className="flex flex-col gap-2">
            <input
              ref={mainInput}
              id="group-main-image-file"
              type="file"
              accept={IMAGE_ACCEPT}
              className="sr-only"
              aria-label="Elegir imagen principal"
              onChange={(e) => {
                chooseMain(e.target.files?.[0]);
                e.target.value = '';
              }}
            />
            {pendingMain ? (
              <>
                <Button loading={busy === 'main'} onClick={() => void uploadMain()}>
                  <Upload aria-hidden="true" />
                  {mainPath ? 'Sustituir imagen' : 'Subir imagen'}
                </Button>
                <Button variant="ghost" disabled={busy === 'main'} onClick={mainPreview.clear}>
                  Descartar
                </Button>
              </>
            ) : (
              <>
                <Button variant="outline" disabled={busy !== null} onClick={() => mainInput.current?.click()}>
                  <ImagePlus aria-hidden="true" />
                  {mainPath ? 'Cambiar imagen' : 'Elegir imagen'}
                </Button>
                {mainPath && (
                  <Button variant="ghost" disabled={busy !== null} onClick={() => setTarget({ kind: 'main' })}>
                    <Trash2 aria-hidden="true" />
                    Quitar imagen principal
                  </Button>
                )}
              </>
            )}
          </div>
        </div>
        {mainError && (
          <p role="alert" className="rounded-lg bg-destructive-soft p-3 text-sm text-destructive">
            {mainError}
          </p>
        )}
      </section>

      {/* Gallery */}
      <section aria-labelledby="group-gallery" className="mt-6 space-y-3 border-t border-border pt-5">
        <div className="flex flex-wrap items-center justify-between gap-3">
          <h3 id="group-gallery" className="text-lg font-bold">
            Galería{' '}
            {gallery && (
              <span className="text-sm font-semibold text-muted-foreground tabular">
                {count} / {max}
              </span>
            )}
          </h3>
          <input
            ref={galleryInput}
            type="file"
            multiple
            accept={IMAGE_ACCEPT}
            className="sr-only"
            aria-label="Elegir fotos de la galería"
            onChange={(e) => {
              chooseGallery(Array.from(e.target.files ?? []));
              e.target.value = '';
            }}
          />
          <Button
            variant="outline"
            disabled={!gallery || slots <= 0 || busy !== null}
            onClick={() => galleryInput.current?.click()}
          >
            <ImagePlus aria-hidden="true" />
            Añadir fotos
          </Button>
        </div>
        <p className="text-xs text-muted-foreground">
          Hasta {IMAGE_LIMITS.perRequestMax} fotos por subida
          {gallery && (count >= max ? ' · la galería está llena' : ` · caben ${max - count} más`)}.
        </p>

        {loadError && (
          <p role="alert" className="rounded-lg bg-destructive-soft p-3 text-sm text-destructive">
            {loadError}
          </p>
        )}

        {galleryPreview.items.length > 0 && (
          <div className="space-y-3 rounded-lg border border-dashed border-primary p-3">
            <ul className="grid grid-cols-2 gap-3 sm:grid-cols-5">
              {galleryPreview.items.map((p) => (
                <li key={p.url} className="relative">
                  {/* eslint-disable-next-line @next/next/no-img-element -- local preview (object URL) */}
                  <img src={p.url} alt={`Vista previa de ${p.file.name}`} className="aspect-square w-full rounded-lg bg-muted object-cover" />
                  <button
                    type="button"
                    aria-label={`Quitar ${p.file.name} de la selección`}
                    disabled={busy === 'gallery'}
                    onClick={() => galleryPreview.remove(p.url)}
                    className="absolute right-1 top-1 inline-flex size-7 items-center justify-center rounded-full bg-card text-foreground shadow-card hover:bg-secondary"
                  >
                    <X className="size-4" aria-hidden="true" />
                  </button>
                </li>
              ))}
            </ul>
            <div className="flex flex-wrap gap-2">
              <Button loading={busy === 'gallery'} onClick={() => void uploadGallery()}>
                <Upload aria-hidden="true" />
                {galleryPreview.items.length === 1 ? 'Subir 1 foto' : `Subir ${galleryPreview.items.length} fotos`}
              </Button>
              <Button variant="ghost" disabled={busy === 'gallery'} onClick={galleryPreview.clear}>
                Descartar selección
              </Button>
            </div>
          </div>
        )}

        {galleryErrors.length > 0 && (
          <ul role="alert" className="space-y-1 rounded-lg bg-destructive-soft p-3 text-sm text-destructive">
            {galleryErrors.map((message) => (
              <li key={message}>{message}</li>
            ))}
          </ul>
        )}

        {gallery && gallery.items.length === 0 && <p className="text-sm text-muted-foreground">La galería está vacía.</p>}

        {gallery && gallery.items.length > 0 && (
          <ul className="grid grid-cols-2 gap-3 sm:grid-cols-4 lg:grid-cols-6">
            {gallery.items.map((image, index) => (
              <li key={image.id} className="space-y-2">
                {/* eslint-disable-next-line @next/next/no-img-element -- pre-resized upload */}
                <img
                  src={imageUrl(image.pathBase, 'small')}
                  srcSet={imageSrcSetAttr(image.pathBase)}
                  sizes="12rem"
                  alt={`Foto ${index + 1} de la galería`}
                  className="aspect-square w-full rounded-lg bg-muted object-cover"
                />
                <Button
                  variant="outline"
                  className="w-full"
                  aria-label={`Borrar foto ${index + 1}`}
                  disabled={busy !== null}
                  onClick={() => setTarget({ kind: 'photo', image, n: index + 1 })}
                >
                  <Trash2 aria-hidden="true" />
                  Borrar
                </Button>
              </li>
            ))}
          </ul>
        )}
      </section>

      <ConfirmDialog
        open={target !== null}
        onOpenChange={(open) => !open && busy !== 'delete' && setTarget(null)}
        title={target?.kind === 'main' ? '¿Quitar la imagen principal?' : `¿Borrar la foto ${target?.kind === 'photo' ? target.n : ''}?`}
        description="Se borran también los archivos. No se puede deshacer."
        confirmText={target?.kind === 'main' ? 'Quitar' : 'Borrar'}
        cancelText="Cancelar"
        variant="destructive"
        confirmDisabled={busy === 'delete'}
        onConfirm={() => void confirmDelete()}
      />
    </Panel>
  );
}
