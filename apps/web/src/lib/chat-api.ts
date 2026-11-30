import type {
  ChatMessage,
  ChatMessageDeleted,
  ChatMessagePage,
  ChatReactionResult,
  ChatReadResult,
  ConversationDetail,
  ConversationMuteResult,
  ConversationSummary,
  CursorPage,
} from '@rutamigo/config';
import { privateApi, type ApiResult } from './api';

/** Calls of the chat endpoints (`/api/private/conversations/*`, FEATURE_CHAT.md). */

const base = (conversationId: string) => `/api/private/conversations/${encodeURIComponent(conversationId)}` as const;
const messagePath = (conversationId: string, messageId: string) =>
  `${base(conversationId)}/messages/${encodeURIComponent(messageId)}` as const;

export const fetchConversation = (conversationId: string) =>
  privateApi<ConversationDetail>(base(conversationId));

/** Newest page without a cursor; `before` = older (scroll up); `after` = newer (catch-up). */
export function fetchMessages(
  conversationId: string,
  cursor: { before?: string; after?: string } = {},
  limit?: number
): Promise<ApiResult<ChatMessagePage>> {
  const search = new URLSearchParams();
  if (cursor.before) search.set('before', cursor.before);
  if (cursor.after) search.set('after', cursor.after);
  if (limit) search.set('limit', String(limit));
  const query = search.toString();
  return privateApi<ChatMessagePage>(`${base(conversationId)}/messages${query ? `?${query}` : ''}`);
}

export const postMessage = (conversationId: string, body: string, replyToId: string | null) =>
  privateApi<ChatMessage>(`${base(conversationId)}/messages`, {
    method: 'POST',
    json: replyToId ? { body, replyToId } : { body },
  });

/** Multipart `image` + optional caption and reply (the browser sets the boundary). */
export function postImageMessage(conversationId: string, file: File, caption: string, replyToId: string | null) {
  const form = new FormData();
  form.append('image', file, file.name);
  if (caption) form.append('body', caption);
  if (replyToId) form.append('replyToId', replyToId);
  return privateApi<ChatMessage>(`${base(conversationId)}/images`, { method: 'POST', body: form });
}

export const editMessage = (conversationId: string, messageId: string, body: string) =>
  privateApi<ChatMessage>(messagePath(conversationId, messageId), { method: 'PATCH', json: { body } });

export const deleteMessage = (conversationId: string, messageId: string) =>
  privateApi<ChatMessageDeleted>(messagePath(conversationId, messageId), { method: 'DELETE' });

export const setReaction = (conversationId: string, messageId: string, emoji: string, add: boolean) =>
  privateApi<ChatReactionResult>(`${messagePath(conversationId, messageId)}/reactions`, {
    method: add ? 'PUT' : 'DELETE',
    json: { emoji },
  });

export const markRead = (conversationId: string, messageId: string) =>
  privateApi<ChatReadResult>(`${base(conversationId)}/read`, { method: 'POST', json: { messageId } });

export const setMute = (conversationId: string, mutedUntil: string | null) =>
  privateApi<ConversationMuteResult>(base(conversationId), { method: 'PATCH', json: { mutedUntil } });

export const openDm = (userId: string) =>
  privateApi<ConversationDetail>('/api/private/conversations/dm', { method: 'POST', json: { userId } });

/** Pages scanned when resolving a group / meetup chat from the list (50 each). */
export const RESOLVE_MAX_PAGES = 10;

export type ResolvedConversation = { ok: true; conversationId: string } | { ok: false; reason: string };

/**
 * The conversation of a group or a meetup. The group / meetup endpoints do not expose its id,
 * so this walks GET /conversations?kind=group|meetup (keyset, 50 per page) until it finds it.
 * Not a member → `conversation_not_found`.
 */
export async function findConversationOf(kind: 'group' | 'meetup', id: string): Promise<ResolvedConversation> {
  let cursor: string | null = null;
  for (let page = 0; page < RESOLVE_MAX_PAGES; page += 1) {
    const search = new URLSearchParams({ kind, limit: '50' });
    if (cursor) search.set('cursor', cursor);
    const res = await privateApi<CursorPage<ConversationSummary>>(`/api/private/conversations?${search.toString()}`);
    if (!res.ok) return { ok: false, reason: res.error === 'network' ? 'network' : 'generic' };
    if (!Array.isArray(res.data?.items)) return { ok: false, reason: 'generic' };
    const found = res.data.items.find((c) => (kind === 'group' ? c.group?.id === id : c.meetup?.id === id));
    if (found) return { ok: true, conversationId: found.id };
    if (!res.data.nextCursor) break;
    cursor = res.data.nextCursor;
  }
  return { ok: false, reason: 'conversation_not_found' };
}

/** A DM with a friend: POST /conversations/dm (creates it the first time). */
export async function resolveDm(userId: string): Promise<ResolvedConversation> {
  const res = await openDm(userId);
  if (res.ok && res.data?.id) return { ok: true, conversationId: res.data.id };
  if (res.ok) return { ok: false, reason: 'generic' };
  const reason = (res.details as { reason?: unknown } | undefined)?.reason;
  if (typeof reason === 'string') return { ok: false, reason };
  return { ok: false, reason: res.error === 'network' ? 'network' : 'generic' };
}
