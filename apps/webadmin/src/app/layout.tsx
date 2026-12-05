import type { Metadata } from 'next';
import { Toaster } from '@rutamigo/ui';
import { AdminShell } from '@/components/AdminShell';
import { jakarta, unbounded } from '@/fonts';
import './globals.css';

export const metadata: Metadata = {
  title: { default: 'Rutamigo · Admin', template: '%s · Rutamigo Admin' },
  robots: { index: false, follow: false },
  icons: { icon: [{ url: '/icon.svg', type: 'image/svg+xml' }, { url: '/favicon.png' }] },
};

export default function RootLayout({ children }: { children: React.ReactNode }) {
  return (
    <html lang="es" className={`${jakarta.variable} ${unbounded.variable}`}>
      <body>
        <AdminShell>{children}</AdminShell>
        <Toaster position="top-right" richColors />
      </body>
    </html>
  );
}
