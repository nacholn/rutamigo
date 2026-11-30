import {
  isNotificationType,
  MEMBERSHIP_ACTIONS,
  MEMBERSHIP_SCOPES,
  MESSAGE_ACTIONS,
  type DbEvent,
  type MembershipAction,
  type MembershipScope,
  type MessageAction,
} from '@rutamigo/config';

const isId = (value: unknown): value is string =>
  typeof value === 'string' && value.length > 0 && value.length <= 128;

const isRecord = (value: unknown): value is Record<string, unknown> =>
  typeof value === 'object' && value !== null && !Array.isArray(value);

const oneOf = <T extends string>(list: readonly T[], value: unknown): value is T =>
  typeof value === 'string' && (list as readonly string[]).includes(value);

/**
 * Parses one `ra_events` payload. Anything malformed or of an unknown kind is null (ignored):
 * the database is the source of truth and the web catches up on reconnect.
 */
export function parseDbEvent(raw: string | undefined): DbEvent | null {
  if (!raw || raw.length > 8000) return null;
  let value: unknown;
  try {
    value = JSON.parse(raw);
  } catch {
    return null;
  }
  if (!isRecord(value)) return null;

  switch (value.kind) {
    case 'notification':
      if (!isId(value.userId) || !isId(value.id) || !isNotificationType(value.type)) return null;
      return { kind: 'notification', userId: value.userId, id: value.id, type: value.type };
    case 'message':
      if (!isId(value.conversationId) || !isId(value.messageId)) return null;
      if (!oneOf<MessageAction>(MESSAGE_ACTIONS, value.action)) return null;
      if (value.action === 'reaction') {
        if (!isId(value.actorId) || typeof value.emoji !== 'string' || value.emoji.length > 16) return null;
        if (typeof value.added !== 'boolean') return null;
        return {
          kind: 'message',
          conversationId: value.conversationId,
          messageId: value.messageId,
          action: value.action,
          actorId: value.actorId,
          emoji: value.emoji,
          added: value.added,
        };
      }
      return {
        kind: 'message',
        conversationId: value.conversationId,
        messageId: value.messageId,
        action: value.action,
      };
    case 'membership':
      if (!isId(value.userId) || !isId(value.id)) return null;
      if (!oneOf<MembershipScope>(MEMBERSHIP_SCOPES, value.scope)) return null;
      if (!oneOf<MembershipAction>(MEMBERSHIP_ACTIONS, value.action)) return null;
      return { kind: 'membership', userId: value.userId, scope: value.scope, id: value.id, action: value.action };
    default:
      return null;
  }
}
