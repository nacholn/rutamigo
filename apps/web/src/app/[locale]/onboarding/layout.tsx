import type { Metadata } from 'next';
import { UnsavedChangesProvider } from '@/contexts/UnsavedChangesContext';

export const metadata: Metadata = { robots: { index: false, follow: false } };

/** Onboarding sits outside the private shell: it brings its own unsaved-changes guard. */
export default function OnboardingLayout({ children }: { children: React.ReactNode }) {
  return <UnsavedChangesProvider>{children}</UnsavedChangesProvider>;
}
