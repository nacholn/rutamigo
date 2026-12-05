'use client';

import { useParams } from 'next/navigation';
import { ChatThread } from '@/components/chat/ChatThread';

/** /[locale]/private/chat/{conversationId}: one conversation, full height (docs/features/FEATURE_CHAT.md). */
export default function ChatThreadPage() {
  // useParams, not the params prop: in the native app the real conversationId comes back from ?conversationId=
  // (docs/deployment/FEATURE_NATIVE_APPS.md).
  const { conversationId } = useParams<{ conversationId: string }>();
  return <ChatThread key={conversationId} conversationId={conversationId} />;
}
