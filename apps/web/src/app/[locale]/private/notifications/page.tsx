'use client';

import { Suspense } from 'react';
import { ListSkeleton } from '@/components/ui/ListGrid';
import { NotificationsView } from './NotificationsView';

/** /[locale]/private/notifications?filter=unread (docs/features/FEATURE_NOTIFICATIONS.md, "Web"). */
export default function NotificationsPage() {
  return (
    <Suspense fallback={<ListSkeleton count={5} />}>
      <NotificationsView />
    </Suspense>
  );
}
