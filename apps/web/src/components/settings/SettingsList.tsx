'use client';

import type { ReactNode } from 'react';
import Link from 'next/link';
import { ChevronRight, type LucideIcon } from 'lucide-react';
import { cn } from '@rutamigo/ui';

/**
 * iOS / Strava style grouped list for Settings: a heading over a rounded card of 48px+ rows.
 * Rows are links (chevron), buttons, or static (value only).
 */
export function SettingsSection({ id, title, children }: { id: string; title: string; children: ReactNode }) {
  return (
    <section aria-labelledby={id}>
      <h2 id={id} className="px-4 pb-2 text-xs font-extrabold uppercase tracking-wide text-muted-foreground">
        {title}
      </h2>
      <ul className="divide-y divide-border overflow-hidden rounded-lg border border-border bg-card shadow-card">
        {children}
      </ul>
    </section>
  );
}

const rowClass = 'flex min-h-12 w-full items-center gap-3 px-4 py-3 text-left';
const interactiveRow = cn(rowClass, 'press transition-colors hover:bg-muted');

interface RowContentProps {
  icon: LucideIcon;
  label: string;
  /** Second line under the label. */
  hint?: string;
  /** Current value, right-aligned before the chevron. */
  value?: string;
  /** Extra content before the chevron (a badge). */
  trailing?: ReactNode;
  destructive?: boolean;
  chevron?: boolean;
}

function RowContent({ icon: Icon, label, hint, value, trailing, destructive, chevron }: RowContentProps) {
  return (
    <>
      <Icon className={cn('size-5 shrink-0', destructive ? 'text-destructive' : 'text-primary')} aria-hidden="true" />
      <span className="min-w-0 flex-1">
        <span className={cn('block font-bold', destructive && 'text-destructive')}>{label}</span>
        {hint && <span className="block truncate text-sm text-muted-foreground">{hint}</span>}
      </span>
      {value && <span className="max-w-[45%] shrink-0 truncate text-sm text-muted-foreground">{value}</span>}
      {trailing}
      {chevron && <ChevronRight className="size-5 shrink-0 text-muted-foreground" aria-hidden="true" />}
    </>
  );
}

export function SettingsLinkRow({ href, ...content }: RowContentProps & { href: string }) {
  return (
    <li>
      <Link href={href} className={interactiveRow}>
        <RowContent chevron {...content} />
      </Link>
    </li>
  );
}

export function SettingsButtonRow({
  onClick,
  disabled,
  busy,
  ...content
}: RowContentProps & { onClick: () => void; disabled?: boolean; busy?: boolean }) {
  return (
    <li>
      <button
        type="button"
        onClick={onClick}
        disabled={disabled}
        aria-busy={busy || undefined}
        className={cn(interactiveRow, 'disabled:cursor-not-allowed disabled:opacity-60')}
      >
        <RowContent {...content} />
      </button>
    </li>
  );
}

/** A read-only row: icon, label and its value (the email). */
export function SettingsValueRow(content: Omit<RowContentProps, 'chevron' | 'destructive'>) {
  return (
    <li className={rowClass}>
      <RowContent {...content} />
    </li>
  );
}

/** A row with custom content (the language select, the theme selector). */
export function SettingsItem({ children }: { children: ReactNode }) {
  return <li className="px-4 py-3">{children}</li>;
}
