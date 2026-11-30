import { MESSAGE_PREVIEW_LENGTH, type ChatMessage, type ChatMessagePreview, type ReactionSummary } from '@rutamigo/config';
import type { StoredMessage } from './store';

/**
 * Per-viewer views of a stored message, with the same rules as the backend's GET …/messages
 * (apps/backend/src/lib/chat-messages.ts: toChatMessage): a message whose sender (or the subject
 * of a system message) is blocked either way with the viewer is `hidden` (no sender, body,
 * image, reply or reactions); a reply to someone blocked is a hidden quote.
 */

/** "a|b" for each block, in both orders, so a lookup is one Set.has. */
export function blockIndex(pairs: [string, string][]): Set<string> {
  const index = new Set<string>();
  for (const [a, b] of pairs) {
    index.add(`${a}|${b}`);
    index.add(`${b}|${a}`);
  }
  return index;
}

const blocked = (index: Set<string>, viewer: string, other: string | null) => !!other && index.has(`${viewer}|${other}`);

const preview = (text: string | null) => (text === null ? null : Array.from(text).slice(0, MESSAGE_PREVIEW_LENGTH).join(''));

export function reactionSummaries(message: StoredMessage, viewer: string | null): ReactionSummary[] {
  const byEmoji = new Map<string, ReactionSummary>();
  for (const r of message.reactions) {
    const entry = byEmoji.get(r.emoji) ?? { emoji: r.emoji, count: 0, reactedByMe: false };
    entry.count += 1;
    if (viewer && r.userId === viewer) entry.reactedByMe = true;
    byEmoji.set(r.emoji, entry);
  }
  return [...byEmoji.values()];
}

export function isHiddenFor(message: StoredMessage, viewer: string, index: Set<string>): boolean {
  return blocked(index, viewer, message.senderId) || blocked(index, viewer, message.subjectId);
}

export function viewMessage(message: StoredMessage, viewer: string, index: Set<string>): ChatMessage {
  const hidden = isHiddenFor(message, viewer, index);
  const deleted = message.deletedAt !== null;
  const reply = message.reply;
  const replyHidden = !!reply && blocked(index, viewer, reply.senderId);
  return {
    id: message.id,
    conversationId: message.conversationId,
    kind: message.kind,
    sender: hidden ? null : message.sender,
    subject: hidden ? null : message.subject,
    body: hidden || deleted ? null : message.body,
    imagePathBase: hidden || deleted ? null : message.imagePathBase,
    replyTo:
      reply && !hidden && !deleted
        ? {
            id: reply.id,
            sender: replyHidden ? null : reply.sender,
            body: replyHidden ? null : reply.body,
            hasImage: !replyHidden && reply.hasImage,
            deleted: reply.deleted,
            hidden: replyHidden,
          }
        : null,
    systemCode: message.systemCode,
    data: hidden ? {} : message.data,
    reactions: hidden || deleted ? [] : reactionSummaries(message, viewer),
    editedAt: message.editedAt,
    deletedAt: message.deletedAt,
    createdAt: message.createdAt,
    hidden,
  };
}

/** The list preview of the message for `viewer`, or null when it is hidden from them. */
export function viewPreview(message: StoredMessage, viewer: string, index: Set<string>): ChatMessagePreview | null {
  if (isHiddenFor(message, viewer, index)) return null;
  const deleted = message.deletedAt !== null;
  return {
    id: message.id,
    kind: message.kind,
    senderId: message.sender?.userId ?? null,
    senderName: message.sender?.name ?? null,
    body: deleted ? null : preview(message.body),
    hasImage: !deleted && message.imagePathBase !== null,
    systemCode: message.systemCode,
    subjectName: message.subject?.name ?? null,
    deleted,
    hidden: false,
    createdAt: message.createdAt,
  };
}
