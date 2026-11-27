'use client';

import {
  createContext,
  useCallback,
  useContext,
  useEffect,
  useMemo,
  useRef,
  useState,
  type ReactNode,
} from 'react';
import { usePathname, useRouter } from 'next/navigation';
import { useTranslations } from 'next-intl';
import { ConfirmDialog } from '@rutamigo/ui';

/** Marks the duplicate history entry pushed while a form is dirty (browser back trap). */
export const SENTINEL_KEY = 'raUnsavedGuard';

/** Links with this attribute never ask (e.g. a "discard" link that already confirmed). */
export const SKIP_GUARD_ATTRIBUTE = 'data-skip-unsaved-guard';

type NavigateOptions = { scroll?: boolean };

export interface UnsavedChangesValue {
  /** Whether any registered form has unsaved changes right now. */
  isDirty: () => boolean;
  /** Registers (or clears) a dirty source. Use the `useUnsavedChanges` hook instead. */
  setDirty: (id: string, dirty: boolean) => void;
  /** Runs `leave` right away when nothing is dirty; otherwise asks first. */
  confirmNavigation: (leave: () => void) => void;
  push: (href: string, options?: NavigateOptions) => void;
  replace: (href: string, options?: NavigateOptions) => void;
  back: () => void;
}

const UnsavedChangesContext = createContext<UnsavedChangesValue | null>(null);

function isSentinelState(state: unknown): boolean {
  return Boolean(state && typeof state === 'object' && SENTINEL_KEY in state);
}

/** Duplicates the current entry, keeping Next's own state (__NA, tree) so its router accepts it. */
function pushSentinelEntry() {
  const state: unknown = window.history.state;
  const base = state && typeof state === 'object' ? (state as Record<string, unknown>) : {};
  window.history.pushState({ ...base, [SENTINEL_KEY]: true }, '', window.location.href);
}

/** The anchor a click would follow inside the app, or null if the guard must not step in. */
export function guardedLinkTarget(event: MouseEvent, origin: string, current: string): URL | null {
  if (event.defaultPrevented || event.button !== 0) return null;
  if (event.metaKey || event.ctrlKey || event.shiftKey || event.altKey) return null;
  const start = event.target instanceof Element ? event.target : null;
  const anchor = start?.closest('a[href]');
  if (!(anchor instanceof HTMLAnchorElement)) return null;
  if (anchor.hasAttribute('download') || anchor.hasAttribute(SKIP_GUARD_ATTRIBUTE)) return null;
  const target = anchor.getAttribute('target');
  if (target && target !== '_self') return null;

  let url: URL;
  try {
    url = new URL(anchor.href, current);
  } catch {
    return null;
  }
  // Other sites and non-http links (mailto:, tel:) unload the page: beforeunload covers them.
  if (url.origin !== origin) return null;
  const here = new URL(current);
  // Same page, only the #hash changes: nothing is lost.
  if (url.pathname === here.pathname && url.search === here.search) return null;
  return url;
}

/**
 * Global unsaved-changes guard. While any `useUnsavedChanges(true)` is mounted it intercepts:
 * - in-app <a>/<Link> clicks (document listener, capture phase, before Next's Link handler),
 * - programmatic navigation through `useGuardedRouter()` (push / replace / back),
 * - the browser back button (a duplicate "sentinel" history entry is pushed while dirty;
 *   popping it shows the dialog, then goes back for real or re-pushes the sentinel),
 * - reloads and tab closes (beforeunload; the browser shows its own prompt).
 * Mounted by the private shell and the onboarding layout.
 */
export function UnsavedChangesProvider({ children }: { children: ReactNode }) {
  const t = useTranslations('common.unsavedChanges');
  const router = useRouter();
  const pathname = usePathname();

  const dirtyIds = useRef(new Set<string>());
  const [anyDirty, setAnyDirty] = useState(false);
  /** The sentinel is the current history entry. */
  const sentinelActive = useRef(false);
  /** The user confirmed leaving: let the navigation (and its unload) through. */
  const leaving = useRef(false);
  /** Pop events we caused ourselves (history.go) and must not react to. */
  const ignoredPops = useRef(0);
  const pending = useRef<{ leave: () => void; stay?: () => void } | null>(null);
  const [open, setOpen] = useState(false);

  const isDirty = useCallback(() => dirtyIds.current.size > 0 && !leaving.current, []);

  const setDirty = useCallback((id: string, dirty: boolean) => {
    if (dirty) dirtyIds.current.add(id);
    else dirtyIds.current.delete(id);
    setAnyDirty(dirtyIds.current.size > 0);
  }, []);

  const ask = useCallback((leave: () => void, stay?: () => void) => {
    pending.current = { leave, stay };
    setOpen(true);
  }, []);

  const confirmNavigation = useCallback(
    (leave: () => void) => {
      if (!isDirty()) return leave();
      ask(() => {
        leaving.current = true;
        leave();
      });
    },
    [ask, isDirty]
  );

  // A forward navigation from the sentinel replaces it, so history keeps one entry of the form.
  const go = useCallback(
    (href: string, mode: 'push' | 'replace', options?: NavigateOptions) => {
      if (sentinelActive.current) {
        sentinelActive.current = false;
        router.replace(href, options);
      } else if (mode === 'push') router.push(href, options);
      else router.replace(href, options);
    },
    [router]
  );

  const goBack = useCallback(() => {
    if (sentinelActive.current) {
      // Skip the sentinel and the form's own entry in one step.
      sentinelActive.current = false;
      ignoredPops.current += 1;
      window.history.go(-2);
    } else router.back();
  }, [router]);

  const push = useCallback(
    (href: string, options?: NavigateOptions) => confirmNavigation(() => go(href, 'push', options)),
    [confirmNavigation, go]
  );
  const replace = useCallback(
    (href: string, options?: NavigateOptions) => confirmNavigation(() => go(href, 'replace', options)),
    [confirmNavigation, go]
  );
  const back = useCallback(() => confirmNavigation(goBack), [confirmNavigation, goBack]);

  // A new page starts with a clean slate. A clean (unguarded) navigation may have left the
  // sentinel behind: resync with the entry we are on now.
  useEffect(() => {
    leaving.current = false;
    sentinelActive.current = isSentinelState(window.history.state);
  }, [pathname]);

  // Link clicks, capture phase: runs before React's (and Next Link's) handlers.
  useEffect(() => {
    if (!anyDirty) return;
    const onClick = (event: MouseEvent) => {
      if (!isDirty()) return;
      const url = guardedLinkTarget(event, window.location.origin, window.location.href);
      if (!url) return;
      event.preventDefault();
      event.stopPropagation();
      const href = `${url.pathname}${url.search}${url.hash}`;
      ask(() => {
        leaving.current = true;
        go(href, 'push');
      });
    };
    document.addEventListener('click', onClick, true);
    return () => document.removeEventListener('click', onClick, true);
  }, [anyDirty, ask, go, isDirty]);

  // Reload / close tab / external link.
  useEffect(() => {
    if (!anyDirty) return;
    const onBeforeUnload = (event: BeforeUnloadEvent) => {
      if (!isDirty()) return;
      event.preventDefault();
      // Some browsers still need a return value to show the prompt.
      event.returnValue = '';
    };
    window.addEventListener('beforeunload', onBeforeUnload);
    return () => window.removeEventListener('beforeunload', onBeforeUnload);
  }, [anyDirty, isDirty]);

  // Browser back: push the sentinel once the form gets dirty.
  useEffect(() => {
    if (!anyDirty || sentinelActive.current) return;
    pushSentinelEntry();
    sentinelActive.current = true;
  }, [anyDirty]);

  useEffect(() => {
    const pushSentinel = () => {
      pushSentinelEntry();
      sentinelActive.current = true;
    };
    const onPopState = (event: PopStateEvent) => {
      if (ignoredPops.current > 0) {
        ignoredPops.current -= 1;
        return;
      }
      if (!sentinelActive.current || isSentinelState(event.state)) return;
      // We just left the sentinel: the user pressed back.
      sentinelActive.current = false;
      if (leaving.current) return;
      if (isDirty()) {
        ask(
          () => {
            leaving.current = true;
            router.back();
          },
          pushSentinel
        );
      } else {
        // Saved since: the sentinel is a stale duplicate, finish the back the user asked for.
        router.back();
      }
    };
    window.addEventListener('popstate', onPopState);
    return () => window.removeEventListener('popstate', onPopState);
  }, [ask, isDirty, router]);

  const value = useMemo(
    () => ({ isDirty, setDirty, confirmNavigation, push, replace, back }),
    [isDirty, setDirty, confirmNavigation, push, replace, back]
  );

  const settle = (choice: 'leave' | 'stay') => {
    const current = pending.current;
    pending.current = null;
    setOpen(false);
    if (!current) return;
    if (choice === 'leave') current.leave();
    else current.stay?.();
  };

  return (
    <UnsavedChangesContext.Provider value={value}>
      {children}
      <ConfirmDialog
        open={open}
        onOpenChange={(next) => {
          // Escape / overlay close = stay.
          if (!next) settle('stay');
        }}
        title={t('title')}
        description={t('description')}
        confirmText={t('leave')}
        cancelText={t('stay')}
        variant="destructive"
        onConfirm={() => settle('leave')}
        onCancel={() => settle('stay')}
      />
    </UnsavedChangesContext.Provider>
  );
}

/** The guard, or null outside an UnsavedChangesProvider. */
export function useUnsavedChangesGuard(): UnsavedChangesValue | null {
  return useContext(UnsavedChangesContext);
}
