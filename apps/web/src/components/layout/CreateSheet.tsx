'use client';

import Link from 'next/link';
import { CalendarPlus, ChevronRight, Route as RouteIcon, UsersRound, type LucideIcon } from 'lucide-react';
import { useLocale, useTranslations } from 'next-intl';
import { Modal } from '@/components/ui/Modal';
import { newMeetupPath } from '@/lib/meetups';
import { newRoutePath } from '@/lib/routes';

type CreateAction = 'meetup' | 'route' | 'group';

const ACTIONS: readonly { key: CreateAction; icon: LucideIcon; tint: string; href: (locale: string) => string }[] = [
  { key: 'meetup', icon: CalendarPlus, tint: 'bg-primary-soft text-primary', href: (locale) => newMeetupPath(locale) },
  { key: 'route', icon: RouteIcon, tint: 'bg-secondary-soft text-secondary', href: newRoutePath },
  {
    key: 'group',
    icon: UsersRound,
    tint: 'bg-success-soft text-success',
    href: (locale) => `/${locale}/private/groups/suggestions/new`,
  },
];

/**
 * What the (+) of the tab bar and the desktop "Create" button open: new meetup, new route,
 * suggest a group. A bottom sheet on phones and a centred card from sm (Modal: Escape, scrim,
 * focus trapped and returned to the (+)). The entry animation is off with reduced motion.
 */
export function CreateSheet({ open, onClose }: { open: boolean; onClose: () => void }) {
  const t = useTranslations('create');
  const locale = useLocale();

  return (
    <Modal
      open={open}
      onClose={onClose}
      title={t('title')}
      closeLabel={t('close')}
      panelClassName="ra-sheet-in motion-reduce:animate-none sm:max-w-md"
    >
      <ul className="space-y-2 pb-safe" data-testid="create-sheet">
        {ACTIONS.map(({ key, icon: Icon, tint, href }) => (
          <li key={key}>
            <Link
              href={href(locale)}
              onClick={onClose}
              className="press flex min-h-16 items-center gap-3 rounded-lg border border-border bg-card px-3 py-3 shadow-card hover:bg-muted"
            >
              <span className={`flex size-11 shrink-0 items-center justify-center rounded-full ${tint}`} aria-hidden="true">
                <Icon className="size-5" />
              </span>
              <span className="min-w-0 flex-1">
                <span className="block font-bold">{t(`${key}.title`)}</span>
                <span className="block text-sm text-muted-foreground">{t(`${key}.description`)}</span>
              </span>
              <ChevronRight className="size-5 shrink-0 text-muted-foreground" aria-hidden="true" />
            </Link>
          </li>
        ))}
      </ul>
    </Modal>
  );
}
