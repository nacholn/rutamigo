import type { Metadata } from 'next';
import { Plus_Jakarta_Sans, Unbounded } from 'next/font/google';
import { Toaster } from '@rutamigo/ui';
import { AdminShell } from '@/components/AdminShell';
import './globals.css';

const jakarta = Plus_Jakarta_Sans({
  subsets: ['latin'],
  weight: ['400', '500', '600', '700', '800'],
  display: 'swap',
  variable: '--font-jakarta',
});
const unbounded = Unbounded({
  subsets: ['latin'],
  weight: ['700', '800'],
  display: 'swap',
  variable: '--font-unbounded',
});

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
