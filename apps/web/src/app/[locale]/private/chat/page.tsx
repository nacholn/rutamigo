'use client';

import { Suspense } from 'react';
import { ListSkeleton } from '@/components/ui/ListGrid';
import { ChatView } from './ChatView';

/** /[locale]/private/chat?kind=dm|group|meetup (docs/features/FEATURE_CHAT.md, "Web"). */
export default function ChatPage() {
  return (
    <Suspense fallback={<ListSkeleton count={5} />}>
      <ChatView />
    </Suspense>
  );
}
