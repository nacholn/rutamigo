'use client';

import { useEffect, useId, useRef, useState, type ReactNode } from 'react';
import { Camera, Trash2 } from 'lucide-react';
import { useTranslations } from 'next-intl';
import { ConfirmDialog, cn } from '@rutamigo/ui';
import { Button, buttonClass } from '@/components/ui/form';
import { normalizeImageFile, photoCheckError, PHOTO_ACCEPT } from '@/lib/images';
import { ResponsiveImage } from './ResponsiveImage';

/**
 * One image (avatar, group main image): the current one or a placeholder, "Change" (uploads
 * right after picking, with the local preview while it goes up) and "Remove" behind a
 * confirmation. The preview object URL is revoked once the upload ends and on unmount.
 * `onUpload` / `onRemove` resolve true when the server stored the change (they toast errors).
 */
export function ImagePicker({
  pathBase,
  onUpload,
  onRemove,
  shape = 'circle',
  placeholder,
  alt,
  texts,
}: {
  pathBase: string | null;
  onUpload: (file: File) => Promise<boolean>;
  onRemove: () => Promise<boolean>;
  shape?: 'circle' | 'wide';
  /** Shown when there is no image (initials…). */
  placeholder?: ReactNode;
  alt: string;
  texts: { add: string; change: string; remove: string; removeTitle: string; removeDescription: string; cancel: string };
}) {
  const t = useTranslations('images');
  const inputId = useId();
  const statusId = useId();
  const inputRef = useRef<HTMLInputElement>(null);
  const [preview, setPreview] = useState<string | null>(null);
  const [busy, setBusy] = useState<'upload' | 'remove' | null>(null);
  const [problem, setProblem] = useState<string | null>(null);
  const [confirm, setConfirm] = useState(false);
  const [broken, setBroken] = useState(false);

  const previewRef = useRef<string | null>(null);
  previewRef.current = preview;
  useEffect(() => () => void (previewRef.current && URL.revokeObjectURL(previewRef.current)), []);
  useEffect(() => setBroken(false), [pathBase]);

  const pick = async (file: File | undefined) => {
    if (inputRef.current) inputRef.current.value = '';
    if (!file) return;
    setProblem(null);
    const normalized = await normalizeImageFile(file);
    if (!normalized.ok) {
      const error = photoCheckError(normalized.error);
      return setProblem(t(`errors.${error.key}`, error.values));
    }
    const url = URL.createObjectURL(normalized.file);
    setPreview(url);
    setBusy('upload');
    await onUpload(normalized.file);
    setBusy(null);
    URL.revokeObjectURL(url);
    setPreview(null);
  };

  const remove = async () => {
    setBusy('remove');
    await onRemove();
    setBusy(null);
  };

  const frame = shape === 'circle' ? 'size-24 rounded-full sm:size-28' : 'aspect-[3/1] w-full rounded-2xl';

  return (
    <div className={cn('flex gap-4', shape === 'circle' ? 'flex-wrap items-center' : 'flex-col')}>
      <div className={cn('relative shrink-0 overflow-hidden bg-muted', frame)} aria-busy={busy === 'upload' || undefined}>
        {preview ? (
          // eslint-disable-next-line @next/next/no-img-element -- local object URL preview
          <img src={preview} alt={alt} className="size-full object-cover opacity-70" />
        ) : pathBase && !broken ? (
          <ResponsiveImage
            pathBase={pathBase}
            alt={alt}
            size={shape === 'circle' ? 'small' : 'large'}
            sizes={shape === 'circle' ? '112px' : '(min-width: 768px) 768px, 100vw'}
            className="size-full"
            onError={() => setBroken(true)}
          />
        ) : (
          <div className="flex size-full items-center justify-center">{placeholder}</div>
        )}
      </div>

      <div className="flex flex-wrap items-center gap-2">
        <input
          ref={inputRef}
          id={inputId}
          type="file"
          accept={PHOTO_ACCEPT}
          className="peer sr-only"
          aria-describedby={problem ? statusId : undefined}
          disabled={busy !== null}
          onChange={(e) => void pick(e.target.files?.[0])}
        />
        <label
          htmlFor={inputId}
          className={buttonClass(
            'outline',
            'cursor-pointer px-4 text-sm peer-disabled:pointer-events-none peer-disabled:opacity-50 peer-focus-visible:ring-2 peer-focus-visible:ring-ring'
          )}
        >
          <Camera aria-hidden="true" />
          {busy === 'upload' ? t('picker.uploading') : pathBase ? texts.change : texts.add}
        </label>
        {pathBase && (
          <Button variant="ghost" className="h-11 px-3 text-sm text-destructive" onClick={() => setConfirm(true)} loading={busy === 'remove'} disabled={busy !== null}>
            <Trash2 aria-hidden="true" />
            {texts.remove}
          </Button>
        )}
      </div>
      {problem && (
        <p id={statusId} role="alert" className="w-full text-sm font-semibold text-destructive">
          {problem}
        </p>
      )}

      <ConfirmDialog
        open={confirm}
        onOpenChange={setConfirm}
        title={texts.removeTitle}
        description={texts.removeDescription}
        confirmText={texts.remove}
        cancelText={texts.cancel}
        variant="destructive"
        onConfirm={() => void remove()}
      />
    </div>
  );
}
