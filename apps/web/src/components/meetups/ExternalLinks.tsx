'use client';

import { ExternalLink, Facebook, Instagram, Map as MapIcon, Activity } from 'lucide-react';
import type { LucideIcon } from 'lucide-react';
import { useTranslations } from 'next-intl';
import { cn } from '@rutamigo/ui';
import { externalLinkKind, isSafeExternalUrl, type ExternalLinkKind } from '@/lib/external-links';

/** Which field a link comes from: decides the fallback label when the domain is unknown. */
export type ExternalLinkField = 'strava' | 'route' | 'instagram' | 'facebook';

export interface ExternalLinkInput {
  field: ExternalLinkField;
  url: string | null | undefined;
}

const ICONS: Record<ExternalLinkKind, LucideIcon> = {
  strava: Activity,
  wikiloc: MapIcon,
  instagram: Instagram,
  facebook: Facebook,
  other: ExternalLink,
};

/**
 * Strava / Wikiloc / social links of a meetup or its route as small chips (feed cards, activity
 * cards, meetup detail). The label comes from the domain (strava.com → "Strava", wikiloc.com →
 * "Wikiloc"); an unknown domain reads "External route" (route link) or "External link". Only
 * http(s) URLs are rendered; nothing at all when there are none. Opens in a new tab.
 */
export function ExternalLinks({
  links,
  size = 'sm',
  className,
}: {
  links: readonly ExternalLinkInput[];
  /** `sm`: compact chips in cards (still a 44px target). `md`: outline buttons in the detail. */
  size?: 'sm' | 'md';
  className?: string;
}) {
  const t = useTranslations('meetups.links');
  const items = links.filter((link): link is { field: ExternalLinkField; url: string } => isSafeExternalUrl(link.url));
  if (items.length === 0) return null;

  return (
    <ul className={cn('flex flex-wrap gap-2', className)} aria-label={t('label')}>
      {items.map(({ field, url }) => {
        const kind = externalLinkKind(url);
        const Icon = ICONS[kind];
        const label = kind === 'other' ? t(field === 'route' ? 'externalRoute' : 'external') : t(`kinds.${kind}`);
        return (
          <li key={`${field}-${url}`}>
            <a
              href={url}
              target="_blank"
              rel="noopener noreferrer"
              data-link-kind={kind}
              aria-label={t('open', { label })}
              className={cn(
                'press relative inline-flex items-center gap-1.5 rounded-full border border-border bg-card font-bold text-foreground transition-colors hover:bg-muted',
                size === 'sm'
                  ? 'h-8 px-3 text-xs before:absolute before:-inset-y-1.5 before:inset-x-0 [&_svg]:size-3.5'
                  : 'h-11 px-4 text-sm [&_svg]:size-4'
              )}
            >
              <Icon aria-hidden="true" className="shrink-0 text-primary" />
              {label}
            </a>
          </li>
        );
      })}
    </ul>
  );
}
