import { setRequestLocale } from 'next-intl/server';
import { DeleteAccountView } from './DeleteAccountView';

/** /[locale]/private/settings/delete-account (docs/features/FEATURE_PRIVACY.md, "Web"). */
export default async function DeleteAccountPage(props: { params: Promise<{ locale: string }> }) {
  const { locale } = await props.params;
  setRequestLocale(locale);
  return <DeleteAccountView />;
}
