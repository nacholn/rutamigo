'use client';

import { useEffect, useId, useLayoutEffect, useRef, useState, type KeyboardEvent } from 'react';
import { ImagePlus, Pencil, SendHorizontal, X } from 'lucide-react';
import { useTranslations } from 'next-intl';
import { MESSAGE_MAX_LENGTH, codePointLength, parseMessageBody, type ChatReplyPreview } from '@rutamigo/config';
import { cn } from '@rutamigo/ui';
import { PHOTO_ACCEPT, normalizeImageFile, photoCheckError } from '@/lib/images';
import { ReplyChip } from './ReplyChip';

/** The counter appears this close to MESSAGE_MAX_LENGTH. */
export const COUNTER_THRESHOLD = 200;

/** Phones and tablets: Enter inserts a new line (the on-screen keyboard has no Shift habit). */
const prefersNewlineOnEnter = () =>
  typeof window !== 'undefined' && typeof window.matchMedia === 'function' && window.matchMedia('(pointer: coarse)').matches;

export interface ComposerProps {
  replyTo: ChatReplyPreview | null;
  onCancelReply: () => void;
  /** The message being edited (its body fills the field). */
  editing: { id: string; body: string } | null;
  onCancelEdit: () => void;
  onSend: (body: string, file: File | null) => void;
  onSaveEdit: (id: string, body: string) => Promise<boolean>;
  onTyping: () => void;
  onStopTyping: () => void;
  /** Rate-limit / send notice shown above the field. */
  notice?: string | null;
}

/**
 * Message field: autosizing textarea, Enter sends and Shift+Enter breaks the line (desktop),
 * the counter near MESSAGE_MAX_LENGTH, Send disabled while empty or too long, reply-to chip,
 * one photo with an optional caption (checked locally before uploading) and an edit mode.
 */
export function Composer({
  replyTo,
  onCancelReply,
  editing,
  onCancelEdit,
  onSend,
  onSaveEdit,
  onTyping,
  onStopTyping,
  notice,
}: ComposerProps) {
  const t = useTranslations('chat');
  const images = useTranslations('images.errors');
  const id = useId();
  const textRef = useRef<HTMLTextAreaElement>(null);
  const fileRef = useRef<HTMLInputElement>(null);
  const [text, setText] = useState('');
  const [file, setFile] = useState<{ file: File; url: string | null } | null>(null);
  const [fileError, setFileError] = useState<string | null>(null);
  const [saving, setSaving] = useState(false);
  const draftBeforeEdit = useRef('');

  const length = codePointLength(text);
  const tooLong = length > MESSAGE_MAX_LENGTH;
  const parsed = parseMessageBody(text, { allowEmpty: Boolean(file) });
  const canSend = !tooLong && parsed.ok && (Boolean(file) || parsed.value.length > 0) && !saving;

  // Edit mode: the message's text replaces the draft (restored when cancelled or saved).
  useEffect(() => {
    if (editing) {
      draftBeforeEdit.current = textRef.current?.value ?? '';
      setText(editing.body);
      textRef.current?.focus();
    } else {
      setText(draftBeforeEdit.current);
      draftBeforeEdit.current = '';
    }
  }, [editing]);

  useEffect(() => {
    if (replyTo) textRef.current?.focus();
  }, [replyTo]);

  useEffect(
    () => () => {
      if (file?.url) URL.revokeObjectURL(file.url);
    },
    [file]
  );

  // Autosize: grow with the content up to max-h-40, then scroll.
  useLayoutEffect(() => {
    const el = textRef.current;
    if (!el) return;
    el.style.height = 'auto';
    el.style.height = `${el.scrollHeight}px`;
  }, [text]);

  const clearFile = () => {
    setFile(null);
    setFileError(null);
    if (fileRef.current) fileRef.current.value = '';
  };

  const submit = async () => {
    if (!canSend) return;
    const body = parsed.ok ? parsed.value : '';
    if (editing) {
      setSaving(true);
      const saved = await onSaveEdit(editing.id, body);
      setSaving(false);
      if (saved) onCancelEdit();
      return;
    }
    onSend(body, file?.file ?? null);
    onStopTyping();
    setText('');
    // The pending bubble shows its own copy of the photo.
    setFile(null);
    if (fileRef.current) fileRef.current.value = '';
    textRef.current?.focus();
  };

  const onKeyDown = (e: KeyboardEvent<HTMLTextAreaElement>) => {
    if (e.key === 'Escape' && editing) {
      e.preventDefault();
      onCancelEdit();
      return;
    }
    if (e.key !== 'Enter' || e.shiftKey || e.nativeEvent.isComposing || prefersNewlineOnEnter()) return;
    e.preventDefault();
    void submit();
  };

  const pickFile = async (picked: File | undefined) => {
    setFileError(null);
    if (!picked) return;
    const result = await normalizeImageFile(picked);
    if (!result.ok) {
      const error = photoCheckError(result.error);
      setFileError(images(error.key, error.values));
      if (fileRef.current) fileRef.current.value = '';
      return;
    }
    const url = typeof URL.createObjectURL === 'function' ? URL.createObjectURL(result.file) : null;
    setFile({ file: result.file, url });
    textRef.current?.focus();
  };

  const hintId = `${id}-hint`;
  const counterId = `${id}-counter`;
  const showCounter = length >= MESSAGE_MAX_LENGTH - COUNTER_THRESHOLD;

  return (
    <div className="border-t border-border bg-card pb-safe" data-testid="composer">
      {editing ? (
        <div className="flex items-center gap-2 border-l-4 border-sun bg-muted px-3 py-1.5">
          <Pencil className="size-4 shrink-0" aria-hidden="true" />
          <p className="min-w-0 flex-1 text-sm font-bold">{t('edit.editing')}</p>
          <button
            type="button"
            onClick={onCancelEdit}
            aria-label={t('edit.cancel')}
            className="inline-flex size-11 shrink-0 items-center justify-center rounded-full hover:bg-card"
          >
            <X className="size-5" aria-hidden="true" />
          </button>
        </div>
      ) : (
        replyTo && <ReplyChip reply={replyTo} onCancel={onCancelReply} />
      )}
      {(notice || fileError) && (
        <p role="alert" className="px-4 pt-2 text-sm font-semibold text-destructive">
          {fileError ?? notice}
        </p>
      )}
      {file && (
        <div className="flex items-center gap-3 px-3 pt-2">
          {file.url && (
            // eslint-disable-next-line @next/next/no-img-element -- local object URL of the picked photo
            <img src={file.url} alt={t('composer.photoPreview')} className="size-16 rounded-xl object-cover" />
          )}
          <p className="min-w-0 flex-1 truncate text-sm text-muted-foreground">{file.file.name}</p>
          <button
            type="button"
            onClick={clearFile}
            aria-label={t('composer.removePhoto')}
            className="inline-flex size-11 shrink-0 items-center justify-center rounded-full hover:bg-muted"
          >
            <X className="size-5" aria-hidden="true" />
          </button>
        </div>
      )}
      <form
        className="mx-auto flex max-w-3xl items-end gap-2 px-2 py-2"
        onSubmit={(e) => {
          e.preventDefault();
          void submit();
        }}
      >
        {!editing && (
          <>
            <input
              ref={fileRef}
              type="file"
              accept={PHOTO_ACCEPT}
              className="sr-only"
              tabIndex={-1}
              aria-hidden="true"
              onChange={(e) => void pickFile(e.target.files?.[0])}
              data-testid="composer-file"
            />
            <button
              type="button"
              onClick={() => fileRef.current?.click()}
              aria-label={t('composer.attach')}
              className="inline-flex size-11 shrink-0 items-center justify-center rounded-full text-foreground hover:bg-muted"
            >
              <ImagePlus className="size-5" aria-hidden="true" />
            </button>
          </>
        )}
        <div className="min-w-0 flex-1">
          <label htmlFor={id} className="sr-only">
            {t('composer.label')}
          </label>
          <textarea
            ref={textRef}
            id={id}
            rows={1}
            value={text}
            placeholder={file ? t('composer.captionPlaceholder') : t('composer.placeholder')}
            aria-describedby={showCounter ? `${hintId} ${counterId}` : hintId}
            aria-invalid={tooLong || undefined}
            onChange={(e) => {
              setText(e.target.value);
              if (!editing && e.target.value) onTyping();
            }}
            onKeyDown={onKeyDown}
            onBlur={onStopTyping}
            className={cn(
              'block max-h-40 min-h-11 w-full resize-none rounded-2xl border border-input bg-background px-4 py-2.5 text-base text-foreground placeholder:text-muted-foreground focus-visible:border-ring focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring/30',
              tooLong && 'border-destructive'
            )}
          />
          <span id={hintId} className="sr-only">
            {t('composer.hint')}
          </span>
          {showCounter && (
            <p id={counterId} className={cn('px-2 pt-1 text-right text-xs tabular', tooLong ? 'font-bold text-destructive' : 'text-muted-foreground')} aria-live="polite">
              {t('composer.counter', { count: length, max: MESSAGE_MAX_LENGTH })}
            </p>
          )}
        </div>
        <button
          type="submit"
          disabled={!canSend}
          aria-label={editing ? t('edit.save') : t('composer.send')}
          className="inline-flex size-11 shrink-0 items-center justify-center rounded-full bg-sun text-ink transition-opacity hover:brightness-95 disabled:opacity-40"
        >
          <SendHorizontal className="size-5" aria-hidden="true" />
        </button>
      </form>
    </div>
  );
}
