'use client';

import {
  Bell,
  Download,
  Mail,
  Pencil,
  ShieldCheck,
  ShieldOff,
  LogOut,
  Trash2,
  UsersRound,
} from 'lucide-react';
import { useLocale, useTranslations } from 'next-intl';
import { NavBadge, NavBadgeLabel } from '@/components/layout/private-nav';
import { SettingsButtonRow, SettingsItem, SettingsLinkRow, SettingsSection, SettingsValueRow } from '@/components/settings/SettingsList';
import { ThemeSelector } from '@/components/settings/ThemeSelector';
import { DetailSubheader } from '@/components/ui/DetailSubheader';
import { useAuth } from '@/contexts/AuthContext';
import { useShellBadges } from '@/contexts/ShellBadgesContext';
import { useUnsavedChangesGuard } from '@/contexts/UnsavedChangesContext';
import { useAccountExport } from '@/hooks/useAccountExport';
import { LanguageSelect } from './LanguageSelect';

/** Set by next.config.js from apps/web/package.json (one product version). */
const APP_VERSION = process.env.NEXT_PUBLIC_APP_VERSION;

/**
 * /[locale]/private/settings — the cog of the You tab, an iOS / Strava style grouped list:
 * Account (edit profile, email, language), Appearance, Notifications, Privacy, Contacts and
 * Data and account (download my data, delete account, sign out). docs/features/FEATURE_APP_SHELL.md.
 */
export default function SettingsPage() {
  const t = useTranslations('settings');
  const common = useTranslations('common');
  const locale = useLocale();
  const { profile, signOut } = useAuth();
  const { badges } = useShellBadges();
  const guard = useUnsavedChangesGuard();
  const { downloading, download } = useAccountExport();
  const base = `/${locale}/private`;

  const handleSignOut = () => {
    const leave = () => void signOut(`/${locale}`);
    if (guard) guard.confirmNavigation(leave);
    else leave();
  };

  return (
    <div className="mx-auto max-w-2xl space-y-6">
      <DetailSubheader title={t('title')} backFallbackHref={`${base}/profile`} backLabel={common('back')} />
      <h1 className="sr-only">{t('title')}</h1>

      <SettingsSection id="settings-account" title={t('sections.account')}>
        <SettingsLinkRow
          href={`${base}/settings/profile`}
          icon={Pencil}
          label={t('editProfile.title')}
          hint={t('editProfile.hint')}
        />
        {profile && <SettingsValueRow icon={Mail} label={t('email')} value={profile.email} />}
        {profile && (
          <SettingsItem>
            <LanguageSelect profile={profile} />
          </SettingsItem>
        )}
      </SettingsSection>

      <SettingsSection id="settings-appearance" title={t('sections.appearance')}>
        <SettingsItem>
          <ThemeSelector />
        </SettingsItem>
      </SettingsSection>

      <SettingsSection id="settings-notifications" title={t('sections.notifications')}>
        <SettingsLinkRow
          href={`${base}/settings/notifications`}
          icon={Bell}
          label={t('notifications.title')}
          hint={t('notifications.hint')}
        />
      </SettingsSection>

      <SettingsSection id="settings-privacy" title={t('sections.privacy')}>
        <SettingsLinkRow
          href={`${base}/settings/privacy`}
          icon={ShieldCheck}
          label={t('privacy.title')}
          hint={t('privacy.hint')}
        />
      </SettingsSection>

      <SettingsSection id="settings-contacts" title={t('sections.contacts')}>
        <SettingsLinkRow
          href={`${base}/contacts`}
          icon={UsersRound}
          label={t('friends.title')}
          hint={t('friends.hint')}
          trailing={
            <>
              <NavBadge count={badges.friendRequests} />
              <NavBadgeLabel count={badges.friendRequests} />
            </>
          }
        />
        <SettingsLinkRow
          href={`${base}/contacts?tab=blocked`}
          icon={ShieldOff}
          label={t('blocked.title')}
          hint={t('blocked.hint')}
        />
      </SettingsSection>

      <SettingsSection id="settings-data" title={t('sections.data')}>
        <SettingsButtonRow
          onClick={() => void download()}
          disabled={downloading}
          busy={downloading}
          icon={Download}
          label={t('download.title')}
          hint={downloading ? t('download.loading') : t('download.hint')}
        />
        <SettingsLinkRow
          href={`${base}/settings/delete-account`}
          icon={Trash2}
          label={t('deleteAccount.title')}
          hint={t('deleteAccount.hint')}
          destructive
        />
        <SettingsButtonRow onClick={handleSignOut} icon={LogOut} label={common('signOut')} destructive />
      </SettingsSection>

      {APP_VERSION && (
        <p className="pb-2 text-center text-xs text-muted-foreground tabular">{t('version', { version: APP_VERSION })}</p>
      )}
    </div>
  );
}
