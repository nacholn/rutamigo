'use client';

import { useCallback, useEffect, useRef, useState } from 'react';
import { formSnapshot } from '@/lib/formSnapshot';
import type { MeetupDraft } from '@/lib/meetup-draft';
import { readStorage, writeStorage } from '@/lib/storage';
import { useUnsavedChanges } from './useUnsavedChanges';

/** sessionStorage key (lib/storage, `ra_` prefixed) of the create wizard's draft. */
export const MEETUP_DRAFT_KEY = 'meetup_draft';

interface StoredDraft {
  v: 1;
  /** The `?group=` the draft was started with ('' = none): another group starts afresh. */
  groupParam: string;
  step: number;
  draft: MeetupDraft;
}

export function readStoredDraft(groupParam: string): StoredDraft | null {
  const raw = readStorage(MEETUP_DRAFT_KEY, { session: true });
  if (!raw) return null;
  try {
    const stored = JSON.parse(raw) as StoredDraft;
    if (stored?.v !== 1 || typeof stored.draft !== 'object' || stored.groupParam !== groupParam) return null;
    return stored;
  } catch {
    return null;
  }
}

export interface MeetupDraftState {
  draft: MeetupDraft;
  set: (patch: Partial<MeetupDraft>) => void;
  step: number;
  setStep: (step: number) => void;
  /** A draft from this tab was recovered (after a reload). */
  restored: boolean;
  dirty: boolean;
  /** New pristine starting point (e.g. once the preselected group has loaded). Ignored after a restore. */
  reset: (draft: MeetupDraft) => void;
  /** Throws the draft away and starts again from the pristine one. */
  discard: () => void;
  /** After creating: forget the draft and stop guarding, so navigation does not ask. */
  finish: () => void;
}

/**
 * The create wizard's state: draft + step, kept in sessionStorage while it differs from the
 * pristine one (a reload or a crash does not lose it), and registered with the unsaved-changes
 * guard, so links, back and the router ask before leaving. Leaving for good (the guard's
 * "leave", unmount) discards it; `finish()` after a successful create.
 */
export function useMeetupDraft(groupParam: string, initial: () => MeetupDraft): MeetupDraftState {
  const [pristine, setPristine] = useState<MeetupDraft>(initial);
  const [draft, setDraft] = useState<MeetupDraft>(pristine);
  const [step, setStep] = useState(0);
  const [restored, setRestored] = useState(false);
  const [hydrated, setHydrated] = useState(false);
  const [finished, setFinished] = useState(false);
  const restoredRef = useRef(false);

  // Read sessionStorage after mount (never during SSR / hydration).
  useEffect(() => {
    const stored = readStoredDraft(groupParam);
    if (stored) {
      restoredRef.current = true;
      setDraft(stored.draft);
      setStep(Math.max(0, Math.min(3, stored.step | 0)));
      setRestored(true);
    }
    setHydrated(true);
  }, [groupParam]);

  const dirty = !finished && formSnapshot(draft) !== formSnapshot(pristine);
  useUnsavedChanges(dirty);

  useEffect(() => {
    if (!hydrated || finished) return;
    const value: StoredDraft = { v: 1, groupParam, step, draft };
    writeStorage(MEETUP_DRAFT_KEY, dirty ? JSON.stringify(value) : null, { session: true });
  }, [hydrated, finished, dirty, draft, step, groupParam]);

  // Leaving the page (after the guard's confirmation) discards the draft; a reload does not unmount.
  useEffect(() => () => void writeStorage(MEETUP_DRAFT_KEY, null, { session: true }), []);

  const set = useCallback((patch: Partial<MeetupDraft>) => setDraft((current) => ({ ...current, ...patch })), []);

  const reset = useCallback((next: MeetupDraft) => {
    if (restoredRef.current) return;
    setPristine(next);
    setDraft(next);
  }, []);

  const discard = useCallback(() => {
    writeStorage(MEETUP_DRAFT_KEY, null, { session: true });
    restoredRef.current = false;
    setRestored(false);
    setDraft(pristine);
    setStep(0);
  }, [pristine]);

  const finish = useCallback(() => {
    writeStorage(MEETUP_DRAFT_KEY, null, { session: true });
    setFinished(true);
  }, []);

  return { draft, set, step, setStep, restored, dirty, reset, discard, finish };
}
