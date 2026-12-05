import type { Metadata, Viewport } from 'next';
import { notFound } from 'next/navigation';
import { NextIntlClientProvider } from 'next-intl';
import { getMessages, getTranslations, setRequestLocale } from 'next-intl/server';
import { Plus_Jakarta_Sans, Unbounded } from 'next/font/google';
import { NativeBridge } from '@/components/native/NativeBridge';
import { Providers } from '@/components/providers/Providers';
import { isLocale, locales } from '@/i18n';
import { isNativeBuild } from '@/lib/native/native-path';
import { APP_URL, THEME_COLORS } from '@/lib/seo';
import { THEME_INIT_SCRIPT } from '@/lib/theme';
import '../globals.css';

const jakarta = Plus_Jakarta_Sans({
  subsets: ['latin'],
  weight: ['400', '500', '600', '700', '800'],
  display: 'swap',
  variable: '--font-jakarta',
});

const unbounded = Unbounded({
  subsets: ['latin'],
  weight: ['500', '700', '800', '900'],
  display: 'swap',
  variable: '--font-unbounded',
});

const OG_LOCALES: Record<string, string> = { es: 'es_ES', en: 'en_GB' };

export function generateStaticParams() {
  return locales.map((locale) => ({ locale }));
}

export const viewport: Viewport = {
  width: 'device-width',
  initialScale: 1,
  // Not in the native app: without cover, Capacitor and the iOS SceneDelegate keep the WebView
  // below the system bars (docs/deployment/FEATURE_NATIVE_APPS.md).
  ...(isNativeBuild ? {} : { viewportFit: 'cover' as const }),
  // Paper on light devices, Ink on dark ones; ThemeContext follows a forced choice.
  themeColor: THEME_COLORS,
};

export async function generateMetadata(props: {
  params: Promise<{ locale: string }>;
}): Promise<Metadata> {
  const { locale } = await props.params;
  const t = await getTranslations({ locale, namespace: 'meta' });
  return {
    title: { default: t('title'), template: '%s · Rutamigo' },
    description: t('description'),
    metadataBase: new URL(APP_URL),
    applicationName: 'Rutamigo',
    manifest: '/manifest.json',
    icons: {
      icon: [
        { url: '/icons/icon.svg', type: 'image/svg+xml' },
        { url: '/icons/favicon-32x32.png', sizes: '32x32', type: 'image/png' },
      ],
      apple: '/icons/apple-touch-icon.png',
    },
    alternates: {
      canonical: `/${locale}`,
      languages: Object.fromEntries(locales.map((l) => [l, `/${l}`])),
    },
    openGraph: {
      type: 'website',
      siteName: 'Rutamigo',
      title: t('title'),
      description: t('description'),
      locale: OG_LOCALES[locale] ?? 'es_ES',
      alternateLocale: Object.entries(OG_LOCALES)
        .filter(([l]) => l !== locale)
        .map(([, og]) => og),
    },
  };
}

export default async function LocaleLayout(props: {
  children: React.ReactNode;
  params: Promise<{ locale: string }>;
}) {
  const { locale } = await props.params;
  if (!isLocale(locale)) notFound();
  setRequestLocale(locale);
  const messages = await getMessages();

  return (
    // The theme script adds `.dark` / color-scheme to <html> before hydration (FEATURE_THEME.md).
    <html lang={locale} className={`${jakarta.variable} ${unbounded.variable}`} suppressHydrationWarning>
      <head>
        {/* Before the first paint: cookie / localStorage / device preference → `.dark`. */}
        <script dangerouslySetInnerHTML={{ __html: THEME_INIT_SCRIPT }} />
      </head>
      {/* Browser extensions add attributes to <body> before hydration. */}
      <body suppressHydrationWarning>
        <NextIntlClientProvider locale={locale} messages={messages}>
          <Providers>
            {props.children}
            {isNativeBuild && <NativeBridge />}
          </Providers>
        </NextIntlClientProvider>
      </body>
    </html>
  );
}
