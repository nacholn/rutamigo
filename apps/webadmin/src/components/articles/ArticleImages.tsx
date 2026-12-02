'use client';

import { useRef, useState } from 'react';
import { ImagePlus, Star, Trash2 } from 'lucide-react';
import { imageUrl } from '@rutamigo/config';
import { cn, toast } from '@rutamigo/ui';
import { Button, Panel } from '@/components/ui';
import { adminApi } from '@/lib/api';
import { IMAGE_ACCEPT, TOO_LARGE_MESSAGE, imageFileError } from '@/lib/group-images';

/** Markdown of an uploaded image, at the 768 px size (the body column is narrower). */
export const imageMarkdown = (pathBase: string, alt = '') => `![${alt}](${imageUrl(pathBase, 'medium')})`;

/** Uploads one photo for the article (field `image`); `cover` also makes it the cover. Returns its path base. */
export async function uploadArticleImage(articleId: string, file: File, cover: boolean): Promise<string | null> {
  const invalid = imageFileError(file);
  if (invalid) {
    toast.error(invalid);
    return null;
  }
  const form = new FormData();
  form.append('image', file);
  if (cover) form.append('cover', 'true');
  const result = await adminApi<{ pathBase: string }>(`/api/webadmin/articles/${articleId}/images`, {
    method: 'POST',
    body: form,
  });
  if (!result.ok) {
    toast.error(result.status === 413 ? TOO_LARGE_MESSAGE : result.error);
    return null;
  }
  return result.data.pathBase;
}

/** Cover and every image uploaded for the article: upload, set as cover, copy, delete. */
export function ArticleImages({
  articleId,
  images,
  cover,
  onChanged,
}: {
  articleId: string;
  images: string[];
  cover: string | null;
  onChanged: () => void;
}) {
  const input = useRef<HTMLInputElement>(null);
  const [busy, setBusy] = useState(false);

  const upload = async (file: File | undefined) => {
    if (!file) return;
    setBusy(true);
    const pathBase = await uploadArticleImage(articleId, file, !cover);
    setBusy(false);
    if (pathBase) {
      toast.success(cover ? 'Imagen subida' : 'Imagen subida y puesta de portada');
      onChanged();
    }
  };

  const setCover = async (pathBase: string | null) => {
    const result = await adminApi(`/api/webadmin/articles/${articleId}/images`, { method: 'PATCH', json: { cover: pathBase } });
    if (!result.ok) return toast.error(result.error);
    onChanged();
  };

  const remove = async (pathBase: string) => {
    const result = await adminApi(`/api/webadmin/articles/${articleId}/images?path=${encodeURIComponent(pathBase)}`, {
      method: 'DELETE',
    });
    if (!result.ok) return toast.error(result.error);
    toast.success('Imagen borrada');
    onChanged();
  };

  const copy = async (pathBase: string) => {
    try {
      await navigator.clipboard.writeText(imageMarkdown(pathBase, 'Descripción de la imagen'));
      toast.success('Copiado: pégalo en el texto');
    } catch {
      toast.error('No se ha podido copiar');
    }
  };

  return (
    <Panel className="space-y-3 p-5 text-sm">
      <div className="flex items-center justify-between gap-3">
        <h2 className="text-lg font-bold">Imágenes</h2>
        <Button variant="outline" loading={busy} onClick={() => input.current?.click()}>
          <ImagePlus aria-hidden="true" />
          Subir
        </Button>
        <input
          ref={input}
          type="file"
          accept={IMAGE_ACCEPT}
          className="sr-only"
          aria-label="Subir imagen"
          onChange={(e) => {
            void upload(e.target.files?.[0]);
            e.target.value = '';
          }}
        />
      </div>
      <p className="text-muted-foreground">
        La primera que subas es la portada (también la imagen al compartir en redes). Horizontal, al menos 1440 px de
        ancho.
      </p>
      {images.length === 0 ? (
        <p className="text-muted-foreground">Todavía no hay imágenes.</p>
      ) : (
        <ul className="grid grid-cols-2 gap-3">
          {images.map((pathBase) => {
            const isCover = pathBase === cover;
            return (
              <li key={pathBase} className="space-y-1">
                {/* eslint-disable-next-line @next/next/no-img-element -- pre-resized upload */}
                <img
                  src={imageUrl(pathBase, 'small')}
                  alt=""
                  className={cn('aspect-video w-full rounded-lg bg-muted object-cover', isCover && 'ring-2 ring-primary')}
                />
                <div className="flex flex-wrap gap-1">
                  {isCover ? (
                    <span className="inline-flex h-8 items-center gap-1 text-xs font-semibold text-primary">
                      <Star className="size-3.5" aria-hidden="true" /> Portada
                    </span>
                  ) : (
                    <button
                      type="button"
                      onClick={() => void setCover(pathBase)}
                      className="h-8 rounded px-2 text-xs font-semibold hover:bg-secondary"
                    >
                      Portada
                    </button>
                  )}
                  <button
                    type="button"
                    onClick={() => void copy(pathBase)}
                    className="h-8 rounded px-2 text-xs font-semibold hover:bg-secondary"
                  >
                    Copiar
                  </button>
                  <button
                    type="button"
                    onClick={() => void remove(pathBase)}
                    aria-label="Borrar imagen"
                    className="h-8 rounded px-2 text-destructive hover:bg-destructive-soft"
                  >
                    <Trash2 className="size-3.5" aria-hidden="true" />
                  </button>
                </div>
              </li>
            );
          })}
        </ul>
      )}
      {cover && (
        <button
          type="button"
          onClick={() => void setCover(null)}
          className="text-xs font-semibold text-muted-foreground underline hover:text-foreground"
        >
          Quitar portada
        </button>
      )}
    </Panel>
  );
}
