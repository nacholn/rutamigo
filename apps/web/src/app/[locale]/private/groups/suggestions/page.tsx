import { setRequestLocale } from 'next-intl/server';
import { SuggestionsView } from './SuggestionsView';

/** /[locale]/private/groups/suggestions — my group suggestions (docs/features/FEATURE_GROUPS.md, "Web"). */
export default async function GroupSuggestionsPage(props: { params: Promise<{ locale: string }> }) {
  const { locale } = await props.params;
  setRequestLocale(locale);
  return <SuggestionsView />;
}
