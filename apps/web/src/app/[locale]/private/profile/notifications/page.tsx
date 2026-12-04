import { redirect } from 'next/navigation';

/** Old address of the notification preferences: they live in Settings now. */
export default async function OldNotificationPreferencesPage(props: { params: Promise<{ locale: string }> }) {
  const { locale } = await props.params;
  redirect(`/${locale}/private/settings/notifications`);
}
