import type { Metadata } from 'next';
import { PrivateShell } from '@/components/layout/PrivateShell';

export const metadata: Metadata = { robots: { index: false, follow: false } };

export default function PrivateLayout({ children }: { children: React.ReactNode }) {
  return <PrivateShell>{children}</PrivateShell>;
}
