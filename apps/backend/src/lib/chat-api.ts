import {
  CHAT_MESSAGES_DEFAULT_LIMIT,
  CHAT_MESSAGES_MAX_LIMIT,
  parseMessageId,
} from '@rutamigo/config';
import { fail } from './api-response';
import type { ChatFailure } from './chat';
import { isUuid } from './validation';

/** Responses and parameter parsing shared by the chat routes. */

export const chatFailureResponse = (f: ChatFailure) => fail(f.error, f.status, f.details);

export const invalidConversationId = () => fail('Invalid conversation id', 400, { field: 'id' });
export const invalidMessageId = (field = 'messageId') => fail('Invalid message id', 400, { field, code: 'invalid' });

export const readConversationId = (value: unknown): string | null => (isUuid(value) ? value.toLowerCase() : null);

/** `limit` (1..50, default 30), `before` / `after` (message ids, not both). */
export function parseMessagePageParams(
  searchParams: URLSearchParams
): { ok: true; limit: number; before: string | null; after: string | null } | { ok: false; field: string } {
  const rawLimit = parseInt(searchParams.get('limit') ?? '', 10);
  const limit =
    Number.isFinite(rawLimit) && rawLimit > 0 ? Math.min(rawLimit, CHAT_MESSAGES_MAX_LIMIT) : CHAT_MESSAGES_DEFAULT_LIMIT;
  const rawBefore = searchParams.get('before');
  const rawAfter = searchParams.get('after');
  if (rawBefore && rawAfter) return { ok: false, field: 'after' };
  const before = rawBefore ? parseMessageId(rawBefore) : null;
  if (rawBefore && !before) return { ok: false, field: 'before' };
  const after = rawAfter ? parseMessageId(rawAfter) : null;
  if (rawAfter && !after) return { ok: false, field: 'after' };
  return { ok: true, limit, before, after };
}
