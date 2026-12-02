import type { ReactNode } from 'react';
import { SiteFooter } from '@/components/layout/SiteFooter';
import { SiteHeader } from '@/components/layout/SiteHeader';

/**
 * Frame of the public group pages: the landing header on an Ink band (it is transparent and
 * light-on-dark), the page, and the footer. `jsonLd`: a server-built
 * `<script type="application/ld+json">` body (jsonLdHtml).
 */
export function PublicGroupsFrame({ locale, children, jsonLd }: { locale: string; children: ReactNode; jsonLd?: string }) {
  return (
    <>
      {jsonLd && <script type="application/ld+json" dangerouslySetInnerHTML={{ __html: jsonLd }} />}
      <div className="relative bg-ink pt-header">
        <SiteHeader locale={locale} />
      </div>
      <main className="container-page py-8 sm:py-12">{children}</main>
      <SiteFooter />
    </>
  );
}
