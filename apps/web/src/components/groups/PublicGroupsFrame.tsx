import type { ReactNode } from 'react';
import type { WebLocale } from '@rutamigo/config';
import { SiteFooter } from '@/components/layout/SiteFooter';
import { SITE_HEADER_BAND, SiteHeader, type SiteSection } from '@/components/layout/SiteHeader';

/**
 * Frame of the public group pages: the landing header on an Ink band (it is transparent and
 * light-on-dark), the page, and the footer. `jsonLd`: a server-built
 * `<script type="application/ld+json">` body (jsonLdHtml).
 */
export function PublicGroupsFrame({
  locale,
  children,
  jsonLd,
  alternates,
  section,
}: {
  locale: string;
  children: ReactNode;
  jsonLd?: string;
  /** The same page in each language (translated paths), for the language switch. */
  alternates?: Partial<Record<WebLocale, string>>;
  /** Highlighted link of the header (none on route pages). */
  section?: SiteSection;
}) {
  return (
    <>
      {jsonLd && <script type="application/ld+json" dangerouslySetInnerHTML={{ __html: jsonLd }} />}
      <div className={SITE_HEADER_BAND}>
        <SiteHeader locale={locale} alternates={alternates} section={section} />
      </div>
      <main className="container-page py-8 sm:py-12">{children}</main>
      <SiteFooter />
    </>
  );
}
