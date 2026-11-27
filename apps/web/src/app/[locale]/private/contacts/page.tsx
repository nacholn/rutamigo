'use client';

import { Suspense } from 'react';
import { ListSkeleton } from '@/components/ui/ListGrid';
import { ContactsView } from './ContactsView';

/** /[locale]/private/contacts?tab=friends|requests|blocked (docs/features/FEATURE_SOCIAL.md). */
export default function ContactsPage() {
  return (
    <Suspense fallback={<ListSkeleton count={4} />}>
      <ContactsView />
    </Suspense>
  );
}
