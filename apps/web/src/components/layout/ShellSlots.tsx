'use client';

import {
  createContext,
  useCallback,
  useContext,
  useEffect,
  useMemo,
  useState,
  type ReactNode,
} from 'react';
import { createPortal } from 'react-dom';
import { cn } from '@rutamigo/ui';

type SlotName = 'subheader' | 'subfooter';

interface ShellSlotsValue {
  targets: Record<SlotName, HTMLElement | null>;
  setTarget: (slot: SlotName, element: HTMLElement | null) => void;
  /** How many pages currently fill each slot (normally 0 or 1). */
  counts: Record<SlotName, number>;
  register: (slot: SlotName) => () => void;
  /** Pages that take the whole viewport (a chat thread): no tab bar on mobile. */
  immersive: number;
  registerImmersive: () => () => void;
}

const ShellSlotsContext = createContext<ShellSlotsValue | null>(null);

/**
 * Lets a page put content in the shell's subheader (sticky bar under the header) and
 * subfooter (fixed bar above the mobile tab bar) without re-rendering the layout:
 * the shell renders <SubheaderOutlet>/<SubfooterOutlet>, pages render
 * <PageSubheader>/<PageSubfooter>, which portal into them.
 */
export function ShellSlotsProvider({ children }: { children: ReactNode }) {
  const [targets, setTargets] = useState<Record<SlotName, HTMLElement | null>>({
    subheader: null,
    subfooter: null,
  });
  const [counts, setCounts] = useState<Record<SlotName, number>>({ subheader: 0, subfooter: 0 });
  const [immersive, setImmersive] = useState(0);

  const setTarget = useCallback((slot: SlotName, element: HTMLElement | null) => {
    setTargets((current) => (current[slot] === element ? current : { ...current, [slot]: element }));
  }, []);

  const register = useCallback((slot: SlotName) => {
    setCounts((current) => ({ ...current, [slot]: current[slot] + 1 }));
    return () => setCounts((current) => ({ ...current, [slot]: Math.max(0, current[slot] - 1) }));
  }, []);

  const registerImmersive = useCallback(() => {
    setImmersive((current) => current + 1);
    return () => setImmersive((current) => Math.max(0, current - 1));
  }, []);

  const value = useMemo(
    () => ({ targets, setTarget, counts, register, immersive, registerImmersive }),
    [targets, setTarget, counts, register, immersive, registerImmersive]
  );
  return <ShellSlotsContext.Provider value={value}>{children}</ShellSlotsContext.Provider>;
}

/** Which slots are filled, for the shell root's data attributes (layout offsets). */
export function useShellSlotState(): { subheader: boolean; subfooter: boolean; immersive: boolean } {
  const context = useContext(ShellSlotsContext);
  return {
    subheader: (context?.counts.subheader ?? 0) > 0,
    subfooter: (context?.counts.subfooter ?? 0) > 0,
    immersive: (context?.immersive ?? 0) > 0,
  };
}

/**
 * While mounted, the page owns the whole viewport under the header (a chat thread, like
 * Bicicita's conversation screen): the mobile tab bar is not rendered and the nav offset is 0.
 */
export function useImmersiveShell(): void {
  const register = useContext(ShellSlotsContext)?.registerImmersive;
  useEffect(() => register?.(), [register]);
}

function useOutlet(slot: SlotName) {
  const context = useContext(ShellSlotsContext);
  const setTarget = context?.setTarget;
  const ref = useCallback((element: HTMLElement | null) => setTarget?.(slot, element), [setTarget, slot]);
  return { ref, filled: (context?.counts[slot] ?? 0) > 0 };
}

/** Sticky bar under the header; empty (and hidden) unless a page renders <PageSubheader>. */
export function SubheaderOutlet({ className }: { className?: string }) {
  const { ref, filled } = useOutlet('subheader');
  return (
    <div
      ref={ref}
      data-ra-slot="subheader"
      hidden={!filled}
      className={cn(
        'sticky top-header z-subheader border-b border-border bg-background/95 backdrop-blur',
        className
      )}
    />
  );
}

/**
 * Fixed bar for the page's main action: above the tab bar on mobile (its height already
 * includes the safe area), at the bottom edge on desktop and while the keyboard is open.
 */
export function SubfooterOutlet({ className }: { className?: string }) {
  const { ref, filled } = useOutlet('subfooter');
  return (
    <div
      ref={ref}
      data-ra-slot="subfooter"
      hidden={!filled}
      className={cn(
        'fixed inset-x-0 bottom-nav-offset z-subfooter border-t border-border bg-background/95 backdrop-blur',
        className
      )}
    />
  );
}

function SlotPortal({ slot, children }: { slot: SlotName; children: ReactNode }) {
  const context = useContext(ShellSlotsContext);
  const register = context?.register;
  useEffect(() => register?.(slot), [register, slot]);

  // Outside a shell (e.g. onboarding) the content simply renders in place.
  if (!context) return <>{children}</>;
  const target = context.targets[slot];
  return target ? createPortal(children, target) : null;
}

/** Content for the shell's sticky subheader (back button, title, actions). */
export function PageSubheader({ children }: { children: ReactNode }) {
  return (
    <SlotPortal slot="subheader">
      <div className="container-page flex h-subheader items-center gap-2">{children}</div>
    </SlotPortal>
  );
}

/** Content for the shell's subfooter: the page's contextual primary action(s). */
export function PageSubfooter({ children }: { children: ReactNode }) {
  return (
    <SlotPortal slot="subfooter">
      <div className="container-page flex min-h-subfooter items-center justify-end gap-3 py-3">{children}</div>
    </SlotPortal>
  );
}
