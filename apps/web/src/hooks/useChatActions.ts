'use client';

import { useCallback, useEffect, useRef, useState } from 'react';
import type { ChatMessage, ChatReplyPreview } from '@rutamigo/config';
import type { ApiResult } from '@/lib/api';
import { chatErrorReason, retryAfterSeconds } from '@/lib/chat';
import { deleteMessage, editMessage, postImageMessage, postMessage, setReaction } from '@/lib/chat-api';
import { imageUploadError, type ImageError } from '@/lib/images';
import { requestPushPrompt } from '@/lib/push';

/** Why a send failed, as something the UI can translate. */
export type ChatSendError =
  | { key: 'rateLimited'; seconds: number }
  | { key: 'readOnly'; reason: string }
  | { key: 'tooLong' }
  | { key: 'replyGone' }
  | { key: 'image'; image: ImageError }
  | { key: 'network' }
  | { key: 'generic' };

/** A message on its way (or that failed): shown after the confirmed ones, with retry. */
export interface PendingMessage {
  localId: string;
  body: string;
  replyTo: ChatReplyPreview | null;
  file: File | null;
  /** Object URL of the picked photo (revoked when the pending entry goes away). */
  previewUrl: string | null;
  status: 'sending' | 'failed';
  error: ChatSendError | null;
  createdAt: string;
}

export function sendError(result: ApiResult<unknown>, withImage: boolean): ChatSendError {
  if (result.ok) return { key: 'generic' };
  const reason = chatErrorReason(result.details);
  if (result.status === 429 || reason === 'rate_limited') return { key: 'rateLimited', seconds: retryAfterSeconds(result.details) };
  if (result.status === 403 && reason) return { key: 'readOnly', reason };
  const details = (result.details ?? {}) as { field?: unknown; code?: unknown };
  if (details.field === 'replyToId') return { key: 'replyGone' };
  if (details.field === 'body' && details.code === 'too_long') return { key: 'tooLong' };
  if (withImage && (result.status === 413 || details.field === 'image')) return { key: 'image', image: imageUploadError(result) };
  if (result.status === 0 || result.error === 'network') return { key: 'network' };
  return { key: 'generic' };
}

/** A reply quote built locally from the message being answered (pending bubbles). */
export const replyPreviewOf = (message: ChatMessage): ChatReplyPreview => ({
  id: message.id,
  sender: message.sender,
  body: message.body,
  hasImage: Boolean(message.imagePathBase),
  deleted: Boolean(message.deletedAt),
  hidden: message.hidden,
});

let localCounter = 0;
const nextLocalId = () => `local-${Date.now().toString(36)}-${(localCounter += 1)}`;

/**
 * Sending (optimistic: a pending bubble right away, replaced by the server copy), retrying,
 * editing, deleting and reacting. `onSent` / `onUpdated` merge the server's answer into the
 * message list; `onReadOnly` lets the thread refetch its permissions after a 403.
 */
export function useChatActions(
  conversationId: string,
  {
    onSent,
    onReadOnly,
  }: {
    onSent: (message: ChatMessage) => void;
    onReadOnly?: () => void;
  }
) {
  const [pending, setPending] = useState<PendingMessage[]>([]);
  const pendingRef = useRef(pending);
  pendingRef.current = pending;
  const latest = useRef({ onSent, onReadOnly });
  latest.current = { onSent, onReadOnly };
  /** Last rate-limit answer, for the composer's notice. */
  const [rateLimit, setRateLimit] = useState<{ seconds: number; at: number } | null>(null);

  // Revoke object URLs of whatever is still pending when leaving the thread.
  useEffect(
    () => () => {
      for (const item of pendingRef.current) if (item.previewUrl) URL.revokeObjectURL(item.previewUrl);
    },
    []
  );

  const attempt = useCallback(
    async (item: PendingMessage) => {
      const res = item.file
        ? await postImageMessage(conversationId, item.file, item.body, item.replyTo?.id ?? null)
        : await postMessage(conversationId, item.body, item.replyTo?.id ?? null);
      if (res.ok) {
        setPending((list) => list.filter((p) => p.localId !== item.localId));
        if (item.previewUrl) URL.revokeObjectURL(item.previewUrl);
        latest.current.onSent(res.data);
        // Contextual Web Push offer after a message is sent (the shell shows it at most once).
        requestPushPrompt('first_message');
        return true;
      }
      const error = sendError(res, Boolean(item.file));
      if (error.key === 'rateLimited') setRateLimit({ seconds: error.seconds, at: Date.now() });
      if (error.key === 'readOnly') latest.current.onReadOnly?.();
      setPending((list) => list.map((p) => (p.localId === item.localId ? { ...p, status: 'failed', error } : p)));
      return false;
    },
    [conversationId]
  );

  const send = useCallback(
    (body: string, replyTo: ChatMessage | null, file: File | null = null) => {
      const item: PendingMessage = {
        localId: nextLocalId(),
        body,
        replyTo: replyTo ? replyPreviewOf(replyTo) : null,
        file,
        previewUrl: file && typeof URL.createObjectURL === 'function' ? URL.createObjectURL(file) : null,
        status: 'sending',
        error: null,
        createdAt: new Date().toISOString(),
      };
      setPending((list) => [...list, item]);
      return attempt(item);
    },
    [attempt]
  );

  const retry = useCallback(
    (localId: string) => {
      const item = pendingRef.current.find((p) => p.localId === localId);
      if (!item || item.status === 'sending') return Promise.resolve(false);
      const again: PendingMessage = { ...item, status: 'sending', error: null };
      setPending((list) => list.map((p) => (p.localId === localId ? again : p)));
      return attempt(again);
    },
    [attempt]
  );

  const discard = useCallback((localId: string) => {
    const item = pendingRef.current.find((p) => p.localId === localId);
    if (item?.previewUrl) URL.revokeObjectURL(item.previewUrl);
    setPending((list) => list.filter((p) => p.localId !== localId));
  }, []);

  const edit = useCallback(
    (messageId: string, body: string) => editMessage(conversationId, messageId, body),
    [conversationId]
  );
  const remove = useCallback((messageId: string) => deleteMessage(conversationId, messageId), [conversationId]);
  const react = useCallback(
    (messageId: string, emoji: string, add: boolean) => setReaction(conversationId, messageId, emoji, add),
    [conversationId]
  );

  return { pending, send, retry, discard, edit, remove, react, rateLimit, clearRateLimit: () => setRateLimit(null) };
}
