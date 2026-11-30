'use client';

import { use } from 'react';
import { ChatThread } from '@/components/chat/ChatThread';

/** /[locale]/private/chat/{conversationId}: one conversation, full height (docs/features/FEATURE_CHAT.md). */
export default function ChatThreadPage(props: { params: Promise<{ locale: string; conversationId: string }> }) {
  const { conversationId } = use(props.params);
  return <ChatThread key={conversationId} conversationId={conversationId} />;
}
