'use client';

import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { useRouter, useSearchParams } from 'next/navigation';
import { ArrowLeft, ArrowRight, CalendarPlus, Trash2 } from 'lucide-react';
import { useLocale, useTranslations } from 'next-intl';
import type { GroupSummary, MeetupDetail } from '@rutamigo/config';
import { ConfirmDialog, cn, toast } from '@rutamigo/ui';
import { MeetupBasicsStep } from '@/components/meetups/form/MeetupBasicsStep';
import { MeetupDetailsStep } from '@/components/meetups/form/MeetupDetailsStep';
import { MeetupPlanStep } from '@/components/meetups/form/MeetupPlanStep';
import { MeetupSummaryStep } from '@/components/meetups/form/MeetupSummaryStep';
import { loadMeetupGroup } from '@/components/meetups/form/group-context';
import { useFieldErrors } from '@/components/meetups/form/shared';
import { PageSubfooter } from '@/components/layout/ShellSlots';
import { DetailSubheader } from '@/components/ui/DetailSubheader';
import { Alert, Button } from '@/components/ui/form';
import { useAuth } from '@/contexts/AuthContext';
import { useMeetupDraft } from '@/hooks/useMeetupDraft';
import { usePagedList } from '@/hooks/usePagedList';
import { privateApi } from '@/lib/api';
import {
  MEETUP_STEPS,
  draftPayload,
  emptyMeetupDraft,
  meetupFormErrorFromApi,
  stepOfField,
  validateMeetupDraft,
  withGroup,
  type MeetupDraft,
  type MeetupDraftGroup,
  type MeetupFormError,
} from '@/lib/meetup-draft';
import { browserTimeZone, meetupErrorKey, privateMeetupPath } from '@/lib/meetups';

const ID = 'new-meetup';
const MINE = { mine: true };

/**
 * Create a meetup in four steps (docs/features/FEATURE_MEETUPS.md, "Web"): basics, details,
 * plan, summary. `?group=<slug|id>` preselects a group. Each step is validated with
 * parseMeetupPayload; backend `{ field, code }` errors jump to their step. The draft survives
 * reloads (sessionStorage) and leaving asks first.
 */
export function NewMeetupWizard({ now }: { now?: Date } = {}) {
  const t = useTranslations('meetups');
  const errorsT = useTranslations('meetups.errors');
  const locale = useLocale();
  const router = useRouter();
  const searchParams = useSearchParams();
  const groupParam = searchParams.get('group') ?? '';
  const { profile } = useAuth();
  const timeZone = useMemo(browserTimeZone, []);

  const initial = useCallback((): MeetupDraft => {
    const primary = profile?.sports.find((s) => s.isPrimary)?.sport ?? profile?.sports[0]?.sport ?? '';
    const town = profile?.municipality;
    return emptyMeetupDraft({
      timeZone,
      sport: primary,
      municipality: town ? { id: town.id, name: town.name, provinceName: town.provinceName } : null,
      now,
    });
  }, [profile, timeZone, now]);

  const initialRef = useRef(initial);
  initialRef.current = initial;
  const state = useMeetupDraft(groupParam, initial);
  const { draft, step, setStep, reset } = state;
  const [errors, setErrors] = useState<MeetupFormError[]>([]);
  const [groupMissing, setGroupMissing] = useState(false);
  const [loadingGroup, setLoadingGroup] = useState(Boolean(groupParam));
  const [saving, setSaving] = useState(false);
  const [confirmDiscard, setConfirmDiscard] = useState(false);
  const [createdId, setCreatedId] = useState<string | null>(null);
  const preselected = useRef<MeetupDraftGroup | null>(null);
  const error = useFieldErrors(errors);

  const myGroups = usePagedList<GroupSummary>('/api/private/groups', MINE, { pageSize: 50 });
  const groups = myGroups.items.filter((g) => g.membership?.status === 'active');

  // ?group= preselects the group (sports, cap and visibility come with it).
  useEffect(() => {
    if (!groupParam) return;
    let cancelled = false;
    void loadMeetupGroup(groupParam).then((group) => {
      if (cancelled) return;
      setLoadingGroup(false);
      if (!group) return setGroupMissing(true);
      preselected.current = group;
      reset(withGroup(initialRef.current(), group));
    });
    return () => {
      cancelled = true;
    };
  }, [groupParam, reset]);

  // Navigate once the guard has seen the clean state.
  useEffect(() => {
    if (createdId) router.replace(privateMeetupPath(locale, createdId));
  }, [createdId, router, locale]);

  const set = (patch: Partial<MeetupDraft>) => {
    state.set(patch);
    setErrors([]);
  };

  const changeGroup = async (groupId: string | null) => {
    setErrors([]);
    if (!groupId) return state.set(withGroup(draft, null));
    setLoadingGroup(true);
    const group = await loadMeetupGroup(groupId);
    setLoadingGroup(false);
    if (!group) return void toast.error(errorsT('groupUnavailable'));
    state.set(withGroup(draft, group));
  };

  const focusFirst = (list: MeetupFormError[]) => {
    const first = list[0];
    if (first) setTimeout(() => document.getElementById(`${ID}-${first.field}`)?.focus(), 0);
  };

  const goTo = (next: number) => {
    setStep(next);
    if (typeof window !== 'undefined') window.scrollTo?.({ top: 0 });
  };

  const next = () => {
    const found = validateMeetupDraft(draft, step, { now });
    setErrors(found);
    if (found.length) return focusFirst(found);
    goTo(step + 1);
  };

  const submit = async () => {
    const found = validateMeetupDraft(draft, 2, { now });
    if (found.length) {
      setErrors(found);
      goTo(stepOfField(found[0]!.field));
      return focusFirst(found);
    }
    const payload = draftPayload(draft, { now });
    if (!payload) return;
    setSaving(true);
    const res = await privateApi<MeetupDetail>('/api/private/meetups', { method: 'POST', json: payload });
    setSaving(false);
    if (!res.ok) {
      const fieldError = res.status === 400 ? meetupFormErrorFromApi(res.details) : null;
      if (fieldError) {
        setErrors([fieldError]);
        goTo(stepOfField(fieldError.field));
        return focusFirst([fieldError]);
      }
      return void toast.error(errorsT(meetupErrorKey(res)));
    }
    toast.success(t('wizard.created'));
    state.finish();
    setCreatedId(res.data.id);
  };

  const stepName = MEETUP_STEPS[step]!;
  const props = { draft, set, error, mode: 'create' as const, idPrefix: ID };

  return (
    <div className="mx-auto max-w-2xl">
      <DetailSubheader title={t('wizard.title')} backFallbackHref={`/${locale}/private/meetups`} />

      <div className="flex flex-wrap items-start justify-between gap-3">
        <div>
          <h1 className="text-3xl font-black sm:text-4xl">{t('wizard.title')}</h1>
          <p className="mt-1 text-sm font-bold text-muted-foreground tabular" aria-live="polite">
            {t('wizard.stepOf', { current: step + 1, total: MEETUP_STEPS.length, name: t(`form.steps.${stepName}`) })}
          </p>
        </div>
        {state.dirty && (
          <Button variant="ghost" className="h-11 px-3 text-sm text-destructive" onClick={() => setConfirmDiscard(true)}>
            <Trash2 aria-hidden="true" />
            {t('wizard.discard')}
          </Button>
        )}
      </div>

      <ol className="mt-4 grid grid-cols-4 gap-1.5" aria-hidden="true">
        {MEETUP_STEPS.map((s, i) => (
          <li key={s} className={cn('h-1.5 rounded-full', i <= step ? 'bg-primary' : 'bg-muted')} />
        ))}
      </ol>

      <div className="mt-6 space-y-4">
        {state.restored && <Alert tone="info">{t('wizard.restored')}</Alert>}
        {groupMissing && <Alert>{t('wizard.groupMissing')}</Alert>}
        {stepName === 'basics' && (
          <MeetupBasicsStep {...props} groups={groups} groupsLoading={loadingGroup} onGroupChange={(id) => void changeGroup(id)} />
        )}
        {stepName === 'details' && <MeetupDetailsStep {...props} />}
        {stepName === 'plan' && <MeetupPlanStep {...props} />}
        {stepName === 'summary' && (
          <>
            <MeetupSummaryStep draft={draft} onEditStep={goTo} />
            {errors.length > 0 && <Alert>{t('wizard.fixErrors')}</Alert>}
          </>
        )}
      </div>

      <PageSubfooter>
        {step > 0 && (
          <Button variant="outline" className="mr-auto px-4" onClick={() => goTo(step - 1)} disabled={saving}>
            <ArrowLeft aria-hidden="true" />
            {t('wizard.back')}
          </Button>
        )}
        {stepName === 'summary' ? (
          <Button variant="sun" onClick={() => void submit()} loading={saving}>
            <CalendarPlus aria-hidden="true" />
            {t('wizard.create')}
          </Button>
        ) : (
          <Button variant="sun" onClick={next} disabled={loadingGroup}>
            {t('wizard.next')}
            <ArrowRight aria-hidden="true" />
          </Button>
        )}
      </PageSubfooter>

      <ConfirmDialog
        open={confirmDiscard}
        onOpenChange={setConfirmDiscard}
        title={t('wizard.discardTitle')}
        description={t('wizard.discardDescription')}
        confirmText={t('wizard.discardConfirm')}
        cancelText={t('wizard.discardCancel')}
        variant="destructive"
        onConfirm={() => {
          state.discard();
          setErrors([]);
          if (preselected.current) reset(withGroup(initial(), preselected.current));
        }}
      />
    </div>
  );
}
