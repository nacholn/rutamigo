'use client';

import { useEffect, useId, useRef, useState } from 'react';
import { ImagePlus, Upload, X } from 'lucide-react';
import { useTranslations } from 'next-intl';
import { IMAGE_LIMITS } from '@rutamigo/config';
import { Button, buttonClass } from '@/components/ui/form';
import { normalizeImageFile, photoCheckError, PHOTO_ACCEPT, type ImageError } from '@/lib/images';

interface Picked {
  file: File;
  preview: string;
}

/**
 * Several photos at once (meetup photos): pick up to `min(remaining, perRequestMax)`, see the
 * previews (object URLs, revoked on remove, after uploading and on unmount), per-file errors
 * (HEIC, format, size) and one "Upload" button. `onUpload` resolves true when they were stored.
 */
export function PhotoUploader({
  remaining,
  onUpload,
  perRequest = IMAGE_LIMITS.perRequestMax,
}: {
  /** Photos the viewer may still add (GET …/images `remaining`). */
  remaining: number;
  onUpload: (files: File[]) => Promise<boolean>;
  perRequest?: number;
}) {
  const t = useTranslations('images');
  const inputId = useId();
  const hintId = useId();
  const inputRef = useRef<HTMLInputElement>(null);
  const [picked, setPicked] = useState<Picked[]>([]);
  const [problems, setProblems] = useState<string[]>([]);
  const [busy, setBusy] = useState(false);
  const limit = Math.max(0, Math.min(remaining, perRequest));

  // Free the previews' memory when the uploader goes away.
  const previews = useRef<string[]>([]);
  previews.current = picked.map((p) => p.preview);
  useEffect(() => () => previews.current.forEach((url) => URL.revokeObjectURL(url)), []);

  const message = (error: ImageError) => t(`errors.${error.key}`, error.values);

  const add = async (list: FileList | null) => {
    if (!list || list.length === 0) return;
    const files = Array.from(list);
    const found: string[] = [];
    const accepted: Picked[] = [];
    let room = limit - picked.length;
    for (const file of files) {
      const normalized = await normalizeImageFile(file);
      if (!normalized.ok) {
        found.push(t('fileError', { name: file.name || t('unnamed'), error: message(photoCheckError(normalized.error)) }));
      } else if (room <= 0) {
        found.push(t('errors.tooManySelected', { max: limit }));
        break;
      } else {
        accepted.push({ file: normalized.file, preview: URL.createObjectURL(normalized.file) });
        room--;
      }
    }
    setPicked((current) => [...current, ...accepted]);
    setProblems(found);
    if (inputRef.current) inputRef.current.value = '';
  };

  const remove = (index: number) => {
    setPicked((current) => {
      const gone = current[index];
      if (gone) URL.revokeObjectURL(gone.preview);
      return current.filter((_, i) => i !== index);
    });
    setProblems([]);
  };

  const upload = async () => {
    if (picked.length === 0) return;
    setBusy(true);
    const stored = await onUpload(picked.map((p) => p.file));
    setBusy(false);
    if (stored) {
      picked.forEach((p) => URL.revokeObjectURL(p.preview));
      setPicked([]);
      setProblems([]);
    }
  };

  if (limit === 0 && picked.length === 0) {
    return <p className="text-sm text-muted-foreground">{t('uploader.limitReached')}</p>;
  }

  return (
    <div className="space-y-3">
      <div className="flex flex-wrap items-center gap-3">
        <input
          ref={inputRef}
          id={inputId}
          type="file"
          accept={PHOTO_ACCEPT}
          multiple
          className="peer sr-only"
          aria-describedby={hintId}
          disabled={busy || picked.length >= limit}
          onChange={(e) => void add(e.target.files)}
        />
        <label
          htmlFor={inputId}
          className={buttonClass(
            'outline',
            'cursor-pointer px-4 text-sm peer-disabled:pointer-events-none peer-disabled:opacity-50 peer-focus-visible:ring-2 peer-focus-visible:ring-ring'
          )}
        >
          <ImagePlus aria-hidden="true" />
          {t('uploader.pick')}
        </label>
        <p id={hintId} className="text-sm text-muted-foreground tabular">
          {t('uploader.remaining', { count: remaining, max: perRequest })}
        </p>
      </div>

      {problems.length > 0 && (
        <ul role="alert" className="space-y-1 rounded-xl bg-destructive-soft px-4 py-3 text-sm font-semibold text-destructive">
          {problems.map((p, i) => (
            <li key={i}>{p}</li>
          ))}
        </ul>
      )}

      {picked.length > 0 && (
        <>
          <ul className="grid grid-cols-3 gap-2 sm:grid-cols-5" aria-label={t('uploader.selected', { count: picked.length })}>
            {picked.map((p, i) => (
              <li key={p.preview} className="relative">
                {/* eslint-disable-next-line @next/next/no-img-element -- local object URL preview */}
                <img src={p.preview} alt={t('uploader.previewAlt', { name: p.file.name })} className="aspect-square w-full rounded-xl bg-muted object-cover" />
                <button
                  type="button"
                  onClick={() => remove(i)}
                  disabled={busy}
                  aria-label={t('uploader.remove', { name: p.file.name })}
                  className="absolute right-1 top-1 inline-flex size-11 items-center justify-center rounded-full bg-card text-foreground shadow-card hover:bg-muted"
                >
                  <X className="size-5" aria-hidden="true" />
                </button>
              </li>
            ))}
          </ul>
          <Button variant="sun" onClick={() => void upload()} loading={busy}>
            <Upload aria-hidden="true" />
            {t('uploader.upload', { count: picked.length })}
          </Button>
        </>
      )}
    </div>
  );
}
