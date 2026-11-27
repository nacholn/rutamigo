'use client';

import type { ReactNode } from 'react';
import { PageSubheader } from '@/components/layout/ShellSlots';
import { BackButton } from '@/components/ui/BackButton';

/** Class for buttons and links in DetailSubheader `actions`: icon-only on mobile, 44px target. */
export const detailSubheaderAction =
  'inline-flex min-h-11 min-w-11 shrink-0 items-center justify-center gap-1.5 rounded-full bg-muted px-3 text-sm font-bold text-foreground transition-colors hover:bg-input [&_svg]:size-5';

/**
 * Sticky bar under the app header for detail and edit pages: back (through the unsaved-changes
 * guard), title and actions. Renders into the shell's subheader slot, so it stays put while
 * the page scrolls and sticky content below it (FilterPanel) knows its height.
 */
export function DetailSubheader({
  title,
  backFallbackHref,
  backLabel,
  actions,
}: {
  title: string;
  /** Where back goes when there is no history (deep links). */
  backFallbackHref?: string;
  backLabel?: string;
  actions?: ReactNode;
}) {
  return (
    <PageSubheader>
      <BackButton fallbackHref={backFallbackHref} label={backLabel} />
      <p className="min-w-0 flex-1 truncate text-center font-heading text-base font-bold">{title}</p>
      {/* Keeps the title centred when there are no actions. */}
      <div className="flex min-w-11 shrink-0 items-center justify-end gap-2">{actions}</div>
    </PageSubheader>
  );
}
