import type { ReactNode } from 'react';
import type { WebLocale } from '@rutamigo/config';
import { SiteFooter } from '@/components/layout/SiteFooter';
import { SITE_HEADER_BAND, SiteHeader } from '@/components/layout/SiteHeader';

/**
 * Frame of the public news pages: the landing header on an Ink band, the page and the footer.
 * `alternates` makes the language switch land on the same article in the other language.
 */
export function PublicNewsFrame({
  locale,
  alternates,
  jsonLd,
  children,
}: {
  locale: string;
  alternates: Partial<Record<WebLocale, string>>;
  /** Server-built `<script type="application/ld+json">` body (jsonLdHtml). */
  jsonLd?: string;
  children: ReactNode;
}) {
  return (
    <>
      {jsonLd && <script type="application/ld+json" dangerouslySetInnerHTML={{ __html: jsonLd }} />}
      <div className={SITE_HEADER_BAND}>
        <SiteHeader locale={locale} alternates={alternates} section="news" />
      </div>
      <main>{children}</main>
      <SiteFooter />
    </>
  );
}
