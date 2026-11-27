'use client';

import type { ReactNode } from 'react';
import { useTranslations } from 'next-intl';
import { AccountError } from '@/components/auth/AccountError';
import { Spinner } from '@/components/ui/form';
import { useAuth } from '@/contexts/AuthContext';
import { ShellBadgesProvider } from '@/contexts/ShellBadgesContext';
import { UnsavedChangesProvider } from '@/contexts/UnsavedChangesContext';
import { useAccountRedirect } from '@/hooks/useAccountRedirect';
import { FriendRequestBadgeSync } from '@/hooks/useFriendRequestBadge';
import { NotificationBadgeSync } from '@/hooks/useNotificationBadge';
import { useVirtualKeyboard } from '@/hooks/useVirtualKeyboard';
import { BottomTabBar } from './BottomTabBar';
import { PrivateHeader } from './PrivateHeader';
import {
  PageSubfooter,
  PageSubheader,
  ShellSlotsProvider,
  SubfooterOutlet,
  SubheaderOutlet,
  useShellSlotState,
} from './ShellSlots';

export interface PrivateShellProps {
  children: ReactNode;
  /** Static subheader for every page under this shell; pages normally use <PageSubheader>. */
  subheader?: ReactNode;
  /** Static subfooter; pages normally use <PageSubfooter>. */
  subfooter?: ReactNode;
}

/**
 * Guard + chrome of every /[locale]/private page: only signed-in users with a profile.
 * Header (desktop nav, bell), optional sticky subheader, page, optional subfooter above the
 * mobile tab bar. Pages fill the slots with <PageSubheader>/<PageSubfooter> (or
 * <DetailSubheader>); offsets come from the theme.css layout variables.
 */
export function PrivateShell({ children, subheader, subfooter }: PrivateShellProps) {
  const common = useTranslations('common');
  const { profile } = useAuth();
  const status = useAccountRedirect('private');

  if (status === 'error') return <AccountError />;
  if (status !== 'ready' || !profile) return <Spinner label={common('loading')} />;

  return (
    <ShellBadgesProvider>
      <FriendRequestBadgeSync />
      <NotificationBadgeSync />
      <ShellSlotsProvider>
        <UnsavedChangesProvider>
          <ShellFrame>
            {subheader && <PageSubheader>{subheader}</PageSubheader>}
            {subfooter && <PageSubfooter>{subfooter}</PageSubfooter>}
            {children}
          </ShellFrame>
        </UnsavedChangesProvider>
      </ShellSlotsProvider>
    </ShellBadgesProvider>
  );
}

/**
 * The layout itself, without the account guard (also used by tests). `data-ra-subheader` /
 * `data-ra-subfooter` switch the layout variables (sticky top, bottom padding).
 */
export function ShellFrame({ children }: { children: ReactNode }) {
  const slots = useShellSlotState();
  useVirtualKeyboard();

  return (
    <div
      data-ra-shell=""
      data-ra-subheader={slots.subheader ? '' : undefined}
      data-ra-subfooter={slots.subfooter ? '' : undefined}
      className="min-h-dvh bg-background"
    >
      <PrivateHeader />
      <SubheaderOutlet />
      <main className="container-page pb-shell-bottom pt-6 sm:pt-8">{children}</main>
      <SubfooterOutlet />
      <BottomTabBar />
    </div>
  );
}
