import { setRequestLocale } from 'next-intl/server';
import { SuggestGroupForm } from './SuggestGroupForm';

/** /[locale]/private/groups/suggestions/new — suggest a group (docs/features/FEATURE_GROUPS.md, "Web"). */
export default async function SuggestGroupPage(props: { params: Promise<{ locale: string }> }) {
  const { locale } = await props.params;
  setRequestLocale(locale);
  return <SuggestGroupForm />;
}
