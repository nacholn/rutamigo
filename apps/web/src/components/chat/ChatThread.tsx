'use client';

import { useCallback, useEffect, useMemo, useState } from 'react';
import Link from 'next/link';
import { MessageCircleOff } from 'lucide-react';
import { useLocale, useTranslations } from 'next-intl';
import { EDIT_WINDOW_MINUTES, type ChatMessage, type ConversationDetail } from '@rutamigo/config';
import { ConfirmDialog, toast } from '@rutamigo/ui';
import { Lightbox } from '@/components/images/Lightbox';
import { useImmersiveShell } from '@/components/layout/ShellSlots';
import { ListEmptyState } from '@/components/ui/ListGrid';
import { Spinner, buttonClass } from '@/components/ui/form';
import { useAuth } from '@/contexts/AuthContext';
import { useRefreshChatBadge } from '@/hooks/useChatBadge';
import { replyPreviewOf, useChatActions } from '@/hooks/useChatActions';
import { useConversationMessages } from '@/hooks/useConversationMessages';
import { useReadWatermark } from '@/hooks/useReadWatermark';
import { useTyping } from '@/hooks/useTyping';
import { chatErrorReason, chatListPath, lastMessageId, muteUntil, type MuteOption } from '@/lib/chat';
import { fetchConversation, setMute } from '@/lib/chat-api';
import { browserTimeZone } from '@/lib/meetups';
import { Composer } from './Composer';
import { MessageList } from './MessageList';
import { ReadOnlyBanner } from './ReadOnlyBanner';
import { useChatTwoPane } from './ChatPanes';
import { ThreadPin } from './PinnedMeetupCard';
import { ThreadHeader } from './ThreadHeader';
import { TypingIndicator, useTypingText } from './TypingIndicator';

type DetailState =
  | { status: 'loading'; detail: null }
  | { status: 'ready'; detail: ConversationDetail }
  | { status: 'notFound' | 'error'; detail: null };

/** The fixed panel under the app header: the thread owns the viewport (no tab bar, no page scroll). */
const PANEL = 'fixed inset-x-0 top-header bottom-0 z-subheader flex flex-col bg-background';
/** Inside the desktop right pane (ChatPanes): fills it. */
const PANE = 'flex min-h-0 flex-1 flex-col bg-background';

/**
 * /private/chat/{id}: header, messages, typing line and the composer (or the read-only banner).
 * Wires the hooks together: messages (keyset + realtime room + catch-up), optimistic sending,
 * typing, the read watermark, mute, edit / delete (ConfirmDialog) and reactions.
 */
export function ChatThread({ conversationId }: { conversationId: string }) {
  useImmersiveShell();
  const twoPane = useChatTwoPane();
  const panel = twoPane ? PANE : `${PANEL} ra-slide-in`;
  const t = useTranslations('chat');
  const locale = useLocale();
  const { user } = useAuth();
  const myId = user?.id ?? null;
  const timeZone = useMemo(browserTimeZone, []);
  const refreshChatBadge = useRefreshChatBadge();

  const [state, setState] = useState<DetailState>({ status: 'loading', detail: null });
  const loadDetail = useCallback(async () => {
    const res = await fetchConversation(conversationId);
    if (res.ok && res.data?.id) setState({ status: 'ready', detail: res.data });
    else if (!res.ok && (res.status === 404 || res.status === 400)) setState({ status: 'notFound', detail: null });
    else setState((current) => (current.status === 'ready' ? current : { status: 'error', detail: null }));
  }, [conversationId]);
  useEffect(() => {
    void loadDetail();
  }, [loadDetail]);

  const messages = useConversationMessages(conversationId, myId);
  const { upsert, markDeleted, setReactions } = messages;
  const actions = useChatActions(conversationId, {
    onSent: (message) => upsert([message]),
    onReadOnly: () => void loadDetail(),
  });
  const typing = useTyping(conversationId, myId);

  const [replyTo, setReplyTo] = useState<ChatMessage | null>(null);
  const [editing, setEditing] = useState<ChatMessage | null>(null);
  const [toDelete, setToDelete] = useState<ChatMessage | null>(null);
  const [photoIndex, setPhotoIndex] = useState<number | null>(null);
  const [atBottom, setAtBottom] = useState(true);
  const [notice, setNotice] = useState<string | null>(null);

  const detail = state.detail;
  // Stable objects: the composer reacts to them changing (fills the edit text, focuses).
  const replyPreview = useMemo(() => (replyTo ? replyPreviewOf(replyTo) : null), [replyTo]);
  const editingDraft = useMemo(() => (editing ? { id: editing.id, body: editing.body ?? '' } : null), [editing]);
  const lastId = lastMessageId(messages.items);

  useReadWatermark({
    conversationId,
    lastId,
    initialReadId: detail?.membership.lastReadMessageId ?? null,
    active: atBottom && state.status === 'ready' && messages.status === 'ready',
  });

  // A message from someone ends their "typing…" right away.
  const lastSender = messages.items[messages.items.length - 1]?.sender?.userId;
  const { clearUser } = typing;
  useEffect(() => {
    if (lastSender) clearUser(lastSender);
  }, [lastId, lastSender, clearUser]);

  // 429: say how long to wait, then clear the notice.
  const { rateLimit, clearRateLimit } = actions;
  useEffect(() => {
    if (!rateLimit) return;
    setNotice(t('errors.rateLimited', { seconds: rateLimit.seconds }));
    const timer = setTimeout(() => {
      setNotice(null);
      clearRateLimit();
    }, rateLimit.seconds * 1000);
    return () => clearTimeout(timer);
  }, [rateLimit, clearRateLimit, t]);

  const photos = useMemo(
    () => messages.items.filter((m) => m.imagePathBase && !m.deletedAt && !m.hidden).map((m) => m.imagePathBase!),
    [messages.items]
  );

  const typingNames = typing.typingUserIds.map((id) => {
    if (detail?.kind === 'dm') return detail.otherUser?.userId === id ? detail.otherUser.name : null;
    for (let i = messages.items.length - 1; i >= 0; i -= 1) {
      const sender = messages.items[i]!.sender;
      if (sender?.userId === id) return sender.name;
    }
    return null;
  });
  const typingText = useTypingText(typingNames);

  const onMute = async (option: MuteOption | null) => {
    const res = await setMute(conversationId, option ? muteUntil(option) : null);
    if (!res.ok) {
      toast.error(t('mute.error'));
      return;
    }
    setState((current) =>
      current.status === 'ready'
        ? { status: 'ready', detail: { ...current.detail, mutedUntil: res.data.mutedUntil, isMuted: res.data.isMuted } }
        : current
    );
    toast.success(option ? t('mute.saved') : t('mute.unmuted'));
    void refreshChatBadge();
  };

  const onSaveEdit = async (id: string, body: string) => {
    const res = await actions.edit(id, body);
    if (res.ok) {
      upsert([res.data]);
      return true;
    }
    const reason = chatErrorReason(res.details);
    if (reason === 'edit_window_closed') {
      const minutes = (res.details as { minutes?: unknown }).minutes;
      toast.error(t('edit.windowClosed', { minutes: typeof minutes === 'number' ? minutes : EDIT_WINDOW_MINUTES }));
      return true;
    }
    if (res.status === 403) void loadDetail();
    toast.error(t('edit.error'));
    return false;
  };

  const onConfirmDelete = async () => {
    const message = toDelete;
    if (!message) return;
    const res = await actions.remove(message.id);
    if (res.ok) markDeleted(message.id);
    else toast.error(t('deleteDialog.error'));
  };

  const onReact = async (message: ChatMessage, emoji: string, add: boolean) => {
    const res = await actions.react(message.id, emoji, add);
    if (res.ok && Array.isArray(res.data?.reactions)) setReactions(message.id, res.data.reactions);
    else if (!res.ok) toast.error(t('reactions.error'));
  };

  if (state.status === 'loading') {
    return (
      <div className={panel}>
        <Spinner label={t('open.opening')} />
      </div>
    );
  }

  if (state.status !== 'ready' || !detail) {
    return (
      <div className="mx-auto max-w-2xl" role="alert">
        <ListEmptyState
          icon={<MessageCircleOff />}
          title={state.status === 'notFound' ? t('thread.notFound.title') : t('thread.error')}
          body={state.status === 'notFound' ? t('thread.notFound.body') : undefined}
          action={
            <Link href={chatListPath(locale)} className={buttonClass('sun')}>
              {t('open.backToList')}
            </Link>
          }
        />
      </div>
    );
  }

  const canWrite = detail.permissions.canWrite;

  return (
    <div className={panel} data-testid="chat-thread">
      <ThreadHeader detail={detail} timeZone={timeZone} onMute={(option) => void onMute(option)} typingText={typingText} showBack={!twoPane} />
      <ThreadPin detail={detail} timeZone={timeZone} />
      <MessageList
        items={messages.items}
        pending={actions.pending}
        myId={myId}
        detail={detail}
        timeZone={timeZone}
        status={messages.status}
        hasOlder={messages.hasOlder}
        loadingOlder={messages.loadingOlder}
        olderError={messages.olderError}
        onLoadOlder={messages.loadOlder}
        onRetryInitial={messages.reload}
        onAtBottomChange={setAtBottom}
        onReply={(message) => {
          setEditing(null);
          setReplyTo(message);
        }}
        onEdit={(message) => {
          setReplyTo(null);
          setEditing(message);
        }}
        onDelete={setToDelete}
        onReact={(message, emoji, add) => void onReact(message, emoji, add)}
        onOpenImage={(message) => {
          const index = message.imagePathBase ? photos.indexOf(message.imagePathBase) : -1;
          if (index >= 0) setPhotoIndex(index);
        }}
        onRetryPending={(localId) => void actions.retry(localId)}
        onDiscardPending={actions.discard}
      />
      <TypingIndicator names={typingNames} bubble={detail.kind !== 'dm'} />
      {canWrite ? (
        <Composer
          replyTo={replyPreview}
          onCancelReply={() => setReplyTo(null)}
          editing={editingDraft}
          onCancelEdit={() => setEditing(null)}
          onSend={(body, file) => {
            void actions.send(body, replyTo, file);
            setReplyTo(null);
          }}
          onSaveEdit={onSaveEdit}
          onTyping={typing.notifyTyping}
          onStopTyping={typing.stop}
          notice={notice}
        />
      ) : (
        <ReadOnlyBanner reason={detail.permissions.reason} />
      )}

      <ConfirmDialog
        open={toDelete !== null}
        onOpenChange={(open) => !open && setToDelete(null)}
        title={t('deleteDialog.title')}
        description={
          toDelete && toDelete.sender?.userId !== myId ? t('deleteDialog.moderatorDescription') : t('deleteDialog.description')
        }
        confirmText={t('deleteDialog.confirm')}
        cancelText={t('deleteDialog.cancel')}
        variant="destructive"
        onConfirm={() => void onConfirmDelete()}
      />
      <Lightbox
        images={photos}
        index={photoIndex}
        onIndexChange={setPhotoIndex}
        onClose={() => setPhotoIndex(null)}
        label={t('message.photos')}
      />
    </div>
  );
}
