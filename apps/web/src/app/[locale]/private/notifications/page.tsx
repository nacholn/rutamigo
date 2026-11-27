import { setRequestLocale } from 'next-intl/server';
import { ComingSoon } from '@/components/layout/ComingSoon';

/** Placeholder until the notifications block lands (docs/features/FEATURE_APP_SHELL.md). */
export default async function NotificationsPage(props: { params: Promise<{ locale: string }> }) {
  const { locale } = await props.params;
  setRequestLocale(locale);
  return <ComingSoon section="notifications" />;
}
