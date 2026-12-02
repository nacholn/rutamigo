import { render, screen, within } from '@testing-library/react';
import { NextIntlClientProvider } from 'next-intl';
import { describe, expect, it, vi } from 'vitest';
import type { ReactNode } from 'react';
import type { ChatMessage, ConversationDetail } from '@rutamigo/config';
import es from '@/messages/es.json';
import { isEmojiOnly, SENDER_NAME_CLASSES, senderNameClass } from '@/lib/chat';
import { MessageBubble } from '@/components/chat/MessageBubble';
import { MessageList, type MessageListProps } from '@/components/chat/MessageList';
import { ReactionBar } from '@/components/chat/ReactionBar';

const ANA = '11111111-1111-4111-8111-111111111111';
const ME = '22222222-2222-4222-8222-222222222222';
const NOW = '2026-12-02T10:00:00.000Z';

function msg(id: number, extra: Partial<ChatMessage> = {}): ChatMessage {
  return {
    id: String(id),
    conversationId: 'c1',
    kind: 'user',
    sender: { userId: ANA, name: 'Ana García', avatarPathBase: null },
    subject: null,
    body: `Hola ${id}`,
    imagePathBase: null,
    replyTo: null,
    systemCode: null,
    data: {},
    reactions: [],
    editedAt: null,
    deletedAt: null,
    createdAt: NOW,
    hidden: false,
    ...extra,
  };
}

const wrapper = ({ children }: { children: ReactNode }) => (
  <NextIntlClientProvider locale="es" messages={es} timeZone="Europe/Madrid">
    {children}
  </NextIntlClientProvider>
);

const bubble = (props: Partial<Parameters<typeof MessageBubble>[0]> = {}) =>
  render(<MessageBubble message={msg(1)} mine={false} grouped={false} showSender time="11:00" {...props} />, { wrapper });

describe('chat bubble helpers', () => {
  it('gives each person a stable name colour from the palette', () => {
    expect(senderNameClass(ANA)).toBe(senderNameClass(ANA));
    expect(SENDER_NAME_CLASSES).toContain(senderNameClass(ANA));
    expect(SENDER_NAME_CLASSES).toContain(senderNameClass(ME));
    expect(senderNameClass(null)).toBe('text-muted-foreground');
  });

  it('detects 1–3 emojis and nothing else', () => {
    expect(isEmojiOnly('🏃')).toBe(true);
    expect(isEmojiOnly(' 🏃‍♀️ 🔥 ')).toBe(true);
    expect(isEmojiOnly('👍🏽👍🏽👍🏽')).toBe(true);
    expect(isEmojiOnly('👍👍👍👍')).toBe(false);
    expect(isEmojiOnly('vamos 🔥')).toBe(false);
    expect(isEmojiOnly('123')).toBe(false);
    expect(isEmojiOnly('')).toBe(false);
    expect(isEmojiOnly(null)).toBe(false);
  });
});

describe('MessageBubble', () => {
  it('uses the chat tokens: tint for mine, card for others', () => {
    const { unmount } = bubble({ mine: true });
    expect(screen.getByTestId('message-bubble')).toHaveClass('bg-chat-mine', 'text-chat-mine-foreground');
    unmount();
    bubble();
    expect(screen.getByTestId('message-bubble')).toHaveClass('bg-chat-other');
  });

  it('is compact and flat: no tail, no shadow, 8px before a new group', () => {
    const { container } = bubble({ tail: true });
    const el = screen.getByTestId('message-bubble');
    expect(el).toHaveClass('rounded-2xl', 'px-2.5', 'py-1');
    expect(el).not.toHaveClass('shadow-card');
    expect(container.querySelector('[data-message-id]')).toHaveClass('pt-2');
  });

  it('joins a group on the sender side and puts the avatar on its last bubble', () => {
    const { unmount } = bubble({ tail: true });
    const lone = screen.getByTestId('message-bubble');
    expect(screen.getByText('AG')).toBeInTheDocument();
    expect(lone).toHaveAttribute('data-last', 'true');
    expect(lone).not.toHaveClass('rounded-tl-sm');
    expect(lone).not.toHaveClass('rounded-bl-sm');
    unmount();

    const { container } = bubble({ grouped: true, tail: false });
    expect(screen.queryByText('AG')).toBeNull();
    expect(screen.getByTestId('message-bubble')).toHaveClass('rounded-tl-sm', 'rounded-bl-sm');
    expect(container.querySelector('[data-message-id]')).toHaveClass('pt-0.5');
  });

  it('joins my bubbles on the right side', () => {
    bubble({ mine: true, grouped: true, tail: false, message: msg(1, { sender: { userId: ME, name: 'Yo', avatarPathBase: null } }) });
    expect(screen.getByTestId('message-bubble')).toHaveClass('rounded-tr-sm', 'rounded-br-sm');
  });

  it('shows the sender name in their colour inside the first bubble of a group chat', () => {
    const { unmount } = bubble();
    const name = within(screen.getByTestId('message-bubble')).getByText('Ana García');
    expect(name).toHaveClass(senderNameClass(ANA));
    unmount();

    bubble({ grouped: true });
    expect(screen.queryByText('Ana García')).toBeNull();
  });

  it('never shows my own name, and marks my message as sent', () => {
    bubble({ mine: true, message: msg(1, { sender: { userId: ME, name: 'Yo', avatarPathBase: null } }) });
    expect(screen.queryByText('Yo')).toBeNull();
    expect(screen.getByText(es.chat.message.sent)).toBeInTheDocument();
  });

  it('keeps time and "edited" inside the bubble', () => {
    bubble({ message: msg(1, { editedAt: NOW }) });
    const inside = within(screen.getByTestId('message-bubble'));
    expect(inside.getByText('11:00')).toBeInTheDocument();
    expect(inside.getByText(es.chat.message.edited)).toBeInTheDocument();
  });

  it('shows 1–3 emojis big and without a bubble', () => {
    bubble({ message: msg(1, { body: '🔥🔥' }) });
    const big = screen.getByTestId('message-bubble');
    expect(big).toHaveAttribute('data-emoji-only', 'true');
    expect(big).not.toHaveClass('bg-chat-other');
  });

  it('rises in only when it arrived live', () => {
    const { container, unmount } = bubble({ animate: true });
    expect(container.querySelector('[data-message-id]')).toHaveClass('ra-bubble-in');
    unmount();
    const still = bubble();
    expect(still.container.querySelector('[data-message-id]')).not.toHaveClass('ra-bubble-in');
  });
});

describe('ReactionBar', () => {
  it('overlaps the bubble edge when asked to', () => {
    render(<ReactionBar reactions={[{ emoji: '🔥', count: 2, reactedByMe: true }]} align="start" overlap onToggle={vi.fn()} />, { wrapper });
    expect(screen.getByTestId('reaction-bar')).toHaveClass('-mt-1.5');
    expect(screen.getByRole('button', { pressed: true })).toHaveClass('border-primary');
  });
});

describe('MessageList grouping', () => {
  const permissions = { canWrite: true, canModerate: false };
  const detail = { kind: 'group', meetup: null, permissions } as unknown as ConversationDetail;
  const noop = vi.fn();
  const props = (items: ChatMessage[]): MessageListProps => ({
    items,
    pending: [],
    myId: ME,
    detail,
    timeZone: 'Europe/Madrid',
    status: 'ready',
    hasOlder: false,
    loadingOlder: false,
    olderError: false,
    onLoadOlder: noop,
    onRetryInitial: noop,
    onAtBottomChange: noop,
    onReply: noop,
    onEdit: noop,
    onDelete: noop,
    onReact: noop,
    onOpenImage: noop,
    onRetryPending: noop,
    onDiscardPending: noop,
  });

  it('marks only the last bubble of each group', () => {
    const items = [
      msg(1),
      msg(2),
      msg(3),
      msg(4, { sender: { userId: ME, name: 'Yo', avatarPathBase: null } }),
    ];
    render(<MessageList {...props(items)} />, { wrapper });
    const bubbles = screen.getAllByTestId('message-bubble');
    const last = bubbles.map((b) => b.getAttribute('data-last') === 'true');
    expect(last).toEqual([false, false, true, true]);
    expect(bubbles[0]).toHaveClass('rounded-bl-sm');
    expect(bubbles[1]).toHaveClass('rounded-tl-sm', 'rounded-bl-sm');
    expect(bubbles[2]).toHaveClass('rounded-tl-sm');
    expect(bubbles[2]).not.toHaveClass('rounded-bl-sm');
  });

  it('joins my pending bubbles to my last sent one', () => {
    const mineSender = { userId: ME, name: 'Yo', avatarPathBase: null };
    const pending = (localId: string) => ({
      localId,
      body: localId,
      replyTo: null,
      file: null,
      previewUrl: null,
      status: 'sending' as const,
      error: null,
      createdAt: NOW,
    });
    render(<MessageList {...props([msg(1, { sender: mineSender })])} pending={[pending('p1'), pending('p2')]} />, { wrapper });
    const sent = screen.getByTestId('message-bubble');
    expect(sent).toHaveClass('rounded-br-sm');
    const rows = screen.getAllByTestId('pending-message');
    expect(rows[0]).toHaveClass('pt-0.5');
    expect(rows[1]).toHaveClass('pt-0.5');
    const shapes = rows.map((row) => row.querySelector('.rounded-2xl'));
    expect(shapes[0]).toHaveClass('rounded-tr-sm', 'rounded-br-sm');
    expect(shapes[1]).toHaveClass('rounded-tr-sm');
    expect(shapes[1]).not.toHaveClass('rounded-br-sm');
  });

  it('paints the wallpaper, in the sport colour for meetups', () => {
    const meetup = { kind: 'meetup', meetup: { sport: 'trail' }, permissions } as unknown as ConversationDetail;
    render(<MessageList {...props([msg(1)])} detail={meetup} />, { wrapper });
    const wall = screen.getByTestId('chat-wallpaper');
    expect(wall).toHaveClass('ra-chat-wallpaper');
    expect(wall.style.getPropertyValue('--ra-pattern-color')).toBe('var(--sport-trail)');
  });
});
