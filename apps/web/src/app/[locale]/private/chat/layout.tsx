import type { ReactNode } from 'react';
import { ChatPanes } from '@/components/chat/ChatPanes';

/** /[locale]/private/chat/*: one screen per page on phones, list + thread side by side from lg. */
export default function ChatLayout({ children }: { children: ReactNode }) {
  return <ChatPanes>{children}</ChatPanes>;
}
