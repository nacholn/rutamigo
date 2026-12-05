'use client';

import type { ReactNode } from 'react';
import { useTranslations } from 'next-intl';
import { AccountError } from '@/components/auth/AccountError';
import { PushPromptHost } from '@/components/push/PushPromptHost';
import { PushServiceWorker } from '@/components/push/PushServiceWorker';
import { Spinner } from '@/components/ui/form';
import { useAuth } from '@/contexts/AuthContext';
import { RealtimeProvider } from '@/contexts/RealtimeContext';
import { ShellBadgesProvider } from '@/contexts/ShellBadgesContext';
import { UnsavedChangesProvider } from '@/contexts/UnsavedChangesContext';
import { useAccountRedirect } from '@/hooks/useAccountRedirect';
import { ChatBadgeSync } from '@/hooks/useChatBadge';
import { FriendRequestBadgeSync } from '@/hooks/useFriendRequestBadge';
import { NotificationBadgeSync } from '@/hooks/useNotificationBadge';
import { useVirtualKeyboard } from '@/hooks/useVirtualKeyboard';
import { isNativeBuild } from '@/lib/native/native-path';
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
      <ChatBadgeSync />
      {/* Web Push (Block 7b): registers /sw.js; the prompt only opens on requestPushPrompt(). */}
      {/* No Web Push inside the native app (no service worker there; native push is not built). */}
      {!isNativeBuild && <PushServiceWorker />}
      <RealtimeProvider>
        <ShellSlotsProvider>
          <UnsavedChangesProvider>
            <ShellFrame>
              {subheader && <PageSubheader>{subheader}</PageSubheader>}
              {subfooter && <PageSubfooter>{subfooter}</PageSubfooter>}
              {children}
            </ShellFrame>
            {!isNativeBuild && <PushPromptHost />}
          </UnsavedChangesProvider>
        </ShellSlotsProvider>
      </RealtimeProvider>
    </ShellBadgesProvider>
  );
}

/**
 * The layout itself, without the account guard (also used by tests). `data-ra-subheader` /
 * `data-ra-subfooter` switch the layout variables (sticky top, bottom padding); `data-ra-immersive`
 * (useImmersiveShell, chat threads) drops the tab bar and its offset.
 */
export function ShellFrame({ children }: { children: ReactNode }) {
  const slots = useShellSlotState();
  useVirtualKeyboard();

  return (
    <div
      data-ra-shell=""
      data-ra-subheader={slots.subheader ? '' : undefined}
      data-ra-subfooter={slots.subfooter ? '' : undefined}
      data-ra-immersive={slots.immersive ? '' : undefined}
      className="min-h-dvh bg-surface-page"
    >
      <PrivateHeader />
      <SubheaderOutlet />
      <main className="container-page pb-shell-bottom pt-3 sm:pt-4">{children}</main>
      <SubfooterOutlet />
      {!slots.immersive && <BottomTabBar />}
    </div>
  );
}
