'use client';

import { useId, useRef, useState } from 'react';
import { FileUp, X } from 'lucide-react';
import { useTranslations } from 'next-intl';
import { buttonClass } from '@/components/ui/form';
import {
  GPX_ACCEPT,
  GPX_ERROR_VALUES,
  checkGpxFile,
  gpxCheckError,
  normalizeGpxFile,
  type GpxErrorCode,
} from '@/lib/routes';

/** Translated message of a GPX error code (local check or backend `{ field: 'gpx', code }`). */
export function useGpxErrorText() {
  const t = useTranslations('routes.gpxErrors');
  return (code: GpxErrorCode) => t(code, GPX_ERROR_VALUES);
}

/**
 * The GPX picker: checks the file before anything is uploaded (extension, size, looks like XML),
 * normalises Android files without type or extension, and shows the chosen file with "remove".
 * `error` is the backend's answer for the last upload (cleared when another file is picked).
 */
export function GpxField({
  id,
  file,
  onChange,
  error,
  onError,
  currentName,
}: {
  id: string;
  file: File | null;
  onChange: (file: File | null) => void;
  error: GpxErrorCode | null;
  onError: (code: GpxErrorCode | null) => void;
  /** Name of the stored GPX (edit): the picker then replaces it. */
  currentName?: string | null;
}) {
  const t = useTranslations('routes.form');
  const errorText = useGpxErrorText();
  const hintId = useId();
  const inputRef = useRef<HTMLInputElement>(null);
  const [checking, setChecking] = useState(false);

  const pick = async (list: FileList | null) => {
    const picked = list?.[0];
    if (inputRef.current) inputRef.current.value = '';
    if (!picked) return;
    setChecking(true);
    const check = await checkGpxFile(picked);
    setChecking(false);
    if (check !== 'ok') {
      onError(gpxCheckError(check));
      return;
    }
    onError(null);
    onChange(normalizeGpxFile(picked));
  };

  const errorId = `${id}-error`;
  return (
    <div className="space-y-2">
      <span className="block text-sm font-bold" id={`${id}-label`}>
        {t('gpx')}
      </span>
      {currentName && !file && <p className="text-sm text-muted-foreground">{t('gpxCurrent', { name: currentName })}</p>}
      <div className="flex flex-wrap items-center gap-3">
        <input
          ref={inputRef}
          id={id}
          type="file"
          accept={GPX_ACCEPT}
          className="peer sr-only"
          aria-labelledby={`${id}-label ${id}-button`}
          aria-describedby={error ? errorId : hintId}
          aria-invalid={error ? true : undefined}
          disabled={checking}
          onChange={(e) => void pick(e.target.files)}
        />
        <label
          htmlFor={id}
          id={`${id}-button`}
          className={buttonClass(
            'outline',
            'cursor-pointer px-4 text-sm peer-disabled:pointer-events-none peer-disabled:opacity-50 peer-focus-visible:ring-2 peer-focus-visible:ring-ring'
          )}
        >
          <FileUp aria-hidden="true" />
          {file || currentName ? t('gpxReplace') : t('gpxPick')}
        </label>
        {file && (
          <span className="inline-flex min-w-0 items-center gap-1 rounded-full bg-success-soft py-1 pl-3 pr-1 text-sm font-bold text-success">
            <span className="truncate">{t('gpxSelected', { name: file.name })}</span>
            <button
              type="button"
              onClick={() => {
                onChange(null);
                onError(null);
              }}
              aria-label={t('gpxRemove')}
              className="inline-flex size-11 shrink-0 items-center justify-center rounded-full hover:bg-card"
            >
              <X className="size-4" aria-hidden="true" />
            </button>
          </span>
        )}
      </div>
      {error ? (
        <p id={errorId} role="alert" className="text-sm font-semibold text-destructive">
          {errorText(error)}
        </p>
      ) : (
        <p id={hintId} className="text-sm text-muted-foreground">
          {currentName ? t('gpxReplaceHint') : t('gpxHint', { mb: GPX_ERROR_VALUES.mb })}
        </p>
      )}
    </div>
  );
}
