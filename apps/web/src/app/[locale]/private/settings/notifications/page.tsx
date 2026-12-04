import { setRequestLocale } from 'next-intl/server';
import { NotificationPreferencesForm } from './NotificationPreferencesForm';

/** /[locale]/private/settings/notifications (docs/features/FEATURE_NOTIFICATIONS.md, "Web"). */
export default async function NotificationPreferencesPage(props: { params: Promise<{ locale: string }> }) {
  const { locale } = await props.params;
  setRequestLocale(locale);
  return <NotificationPreferencesForm />;
}
