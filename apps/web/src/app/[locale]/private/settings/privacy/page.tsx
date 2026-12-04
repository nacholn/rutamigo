import { setRequestLocale } from 'next-intl/server';
import { PrivacySettingsForm } from './PrivacySettingsForm';

/** /[locale]/private/settings/privacy (docs/features/FEATURE_PRIVACY.md, "Web"). */
export default async function PrivacySettingsPage(props: { params: Promise<{ locale: string }> }) {
  const { locale } = await props.params;
  setRequestLocale(locale);
  return <PrivacySettingsForm />;
}
