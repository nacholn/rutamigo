import { setRequestLocale } from 'next-intl/server';
import { ComingSoon } from '@/components/layout/ComingSoon';

/** Placeholder until the chat block lands (docs/features/FEATURE_APP_SHELL.md). */
export default async function ChatPage(props: { params: Promise<{ locale: string }> }) {
  const { locale } = await props.params;
  setRequestLocale(locale);
  return <ComingSoon section="chat" />;
}
