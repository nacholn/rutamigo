'use client';

import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { useRouter, useSearchParams } from 'next/navigation';
import { ArrowLeft, ArrowRight, CalendarPlus, Trash2 } from 'lucide-react';
import { useLocale, useTranslations } from 'next-intl';
import type { GroupSummary, MeetupDetail, MeetupSeriesDetail } from '@rutamigo/config';
import { ConfirmDialog, cn, toast } from '@rutamigo/ui';
import { MeetupBasicsStep } from '@/components/meetups/form/MeetupBasicsStep';
import { MeetupDetailsStep } from '@/components/meetups/form/MeetupDetailsStep';
import { MeetupPlanStep } from '@/components/meetups/form/MeetupPlanStep';
import { MeetupSummaryStep } from '@/components/meetups/form/MeetupSummaryStep';
import { loadMeetupGroup } from '@/components/meetups/form/group-context';
import { loadMeetupRoute } from '@/components/meetups/form/MeetupRouteField';
import { SeriesRepeatFields } from '@/components/meetups/form/SeriesRepeatFields';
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
  withRoute,
  type MeetupDraft,
  type MeetupDraftGroup,
  type MeetupDraftRoute,
  type MeetupFormError,
} from '@/lib/meetup-draft';
import { browserTimeZone, meetupErrorKey, privateMeetupPath } from '@/lib/meetups';
import {
  canRepeat,
  defaultRepeat,
  ruleSummary,
  seriesBody,
  seriesErrorFromApi,
  seriesErrorKey,
  seriesPath,
  seriesStepOfField,
  splitSeriesError,
  validateSeriesBody,
  type RepeatDraft,
  type SeriesFormError,
} from '@/lib/meetup-series';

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
  const routeParam = searchParams.get('route') ?? '';
  const { profile } = useAuth();
  const timeZone = useMemo(browserTimeZone, []);

  const initial = useCallback((): MeetupDraft => {
    const primary = profile?.sports.find((s) => s.isPrimary)?.sport ?? profile?.sports[0]?.sport ?? '';
    const town = profile?.municipality;
    return emptyMeetupDraft({
      timeZone,
      sport: primary,
      municipality: town
        ? { id: town.id, name: town.name, provinceName: town.provinceName, latitude: town.latitude, longitude: town.longitude }
        : null,
      now,
    });
  }, [profile, timeZone, now]);

  const initialRef = useRef(initial);
  initialRef.current = initial;
  // A stored draft belongs to the links it was started from (group and route).
  const state = useMeetupDraft(routeParam ? `${groupParam}#route=${routeParam}` : groupParam, initial);
  const { draft, step, setStep, reset } = state;
  const [errors, setErrors] = useState<MeetupFormError[]>([]);
  const [groupMissing, setGroupMissing] = useState(false);
  const [routeMissing, setRouteMissing] = useState(false);
  const [loadingGroup, setLoadingGroup] = useState(Boolean(groupParam || routeParam));
  const [saving, setSaving] = useState(false);
  const [confirmDiscard, setConfirmDiscard] = useState(false);
  const [createdId, setCreatedId] = useState<string | null>(null);
  const [createdSeriesId, setCreatedSeriesId] = useState<string | null>(null);
  const [repeat, setRepeat] = useState<RepeatDraft>(() => defaultRepeat(''));
  const [repeatError, setRepeatError] = useState<SeriesFormError | null>(null);
  const seriesT = useTranslations('series');
  const routeT = useTranslations('routes.meetup');
  const preselected = useRef<MeetupDraftGroup | null>(null);
  const preselectedRoute = useRef<MeetupDraftRoute | null>(null);
  const error = useFieldErrors(errors);

  const myGroups = usePagedList<GroupSummary>('/api/private/groups', MINE, { pageSize: 50 });
  const groups = myGroups.items.filter((g) => g.membership?.status === 'active');

  /** The pristine draft with whatever the links preselected. */
  const preselectedDraft = useCallback((base: MeetupDraft) => {
    let next = preselected.current ? withGroup(base, preselected.current) : base;
    if (preselectedRoute.current) next = withRoute(next, preselectedRoute.current, { adopt: true });
    return next;
  }, []);

  // ?group= preselects the group (sports, cap and visibility come with it); ?route= the route
  // (a personal meetup also takes its sport and starting town).
  useEffect(() => {
    if (!groupParam && !routeParam) return;
    let cancelled = false;
    void Promise.all([
      groupParam ? loadMeetupGroup(groupParam) : Promise.resolve(undefined),
      routeParam ? loadMeetupRoute(routeParam) : Promise.resolve(undefined),
    ]).then(([group, route]) => {
      if (cancelled) return;
      setLoadingGroup(false);
      if (group === null) setGroupMissing(true);
      if (route === null) setRouteMissing(true);
      if (group) preselected.current = group;
      if (route) preselectedRoute.current = route;
      if (group || route) reset(preselectedDraft(initialRef.current()));
    });
    return () => {
      cancelled = true;
    };
  }, [groupParam, routeParam, reset, preselectedDraft]);

  // Navigate once the guard has seen the clean state.
  useEffect(() => {
    if (createdId) router.replace(privateMeetupPath(locale, createdId));
  }, [createdId, router, locale]);
  useEffect(() => {
    if (createdSeriesId) router.replace(seriesPath(locale, createdSeriesId));
  }, [createdSeriesId, router, locale]);

  // Repeating needs a group the viewer manages.
  const repeatAllowed = canRepeat(draft.group);
  const repeating = repeatAllowed && repeat.enabled;
  const changeRepeat = (next: RepeatDraft) => {
    // Turning it on starts on the meetup's weekday.
    if (next.enabled && !repeat.enabled && next.weekdays.length === 0) next = { ...next, weekdays: defaultRepeat(draft.date).weekdays };
    setRepeat(next);
    setRepeatError(null);
  };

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

  const showSeriesError = (error: SeriesFormError) => {
    const { repeat: onRepeat, form } = splitSeriesError(error);
    setRepeatError(onRepeat ?? null);
    setErrors(form ? [form] : []);
    goTo(seriesStepOfField(form?.field ?? error.field));
    if (form) focusFirst([form]);
    else setTimeout(() => document.getElementById(`${ID}-${error.field}`)?.focus(), 0);
  };

  const next = () => {
    const found = validateMeetupDraft(draft, step, { now });
    setErrors(found);
    if (found.length) return focusFirst(found);
    if (step === 0 && repeating && repeat.weekdays.length === 0) {
      return showSeriesError({ field: 'weekdays', code: 'required' });
    }
    goTo(step + 1);
  };

  const submitSeries = async (payload: NonNullable<ReturnType<typeof draftPayload>>) => {
    const body = seriesBody(draft, repeat, payload);
    const invalid = validateSeriesBody(body, now);
    if (invalid) return showSeriesError(invalid);
    setSaving(true);
    const res = await privateApi<MeetupSeriesDetail>('/api/private/meetup-series', { method: 'POST', json: body });
    setSaving(false);
    if (!res.ok) {
      const fieldError = res.status === 400 ? seriesErrorFromApi(res.details) : null;
      if (fieldError) return showSeriesError(fieldError);
      return void toast.error(seriesT(`errors.${seriesErrorKey(res)}`));
    }
    toast.success(seriesT('created'));
    state.finish();
    setCreatedSeriesId(res.data.id);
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
    if (repeating) return submitSeries(payload);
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
        {routeMissing && <Alert>{routeT('missing')}</Alert>}
        {stepName === 'basics' && (
          <>
            <MeetupBasicsStep {...props} groups={groups} groupsLoading={loadingGroup} onGroupChange={(id) => void changeGroup(id)} />
            {repeatAllowed && (
              <SeriesRepeatFields
                repeat={repeat}
                onChange={changeRepeat}
                time={draft.time}
                timezone={draft.timezone}
                minDate={draft.date || undefined}
                error={repeatError}
                idPrefix={ID}
              />
            )}
          </>
        )}
        {stepName === 'details' && <MeetupDetailsStep {...props} />}
        {stepName === 'plan' && <MeetupPlanStep {...props} />}
        {stepName === 'summary' && (
          <>
            <MeetupSummaryStep draft={draft} onEditStep={goTo} />
            {repeating && repeat.weekdays.length > 0 && (
              <Alert tone="info">
                {seriesT('summaryNote', {
                  rule: ruleSummary(
                    { weekdays: repeat.weekdays, intervalWeeks: repeat.intervalWeeks, localTime: draft.time, endsOn: repeat.endsOn || null },
                    locale,
                    (k, v) => seriesT(k, v)
                  ),
                })}
              </Alert>
            )}
            {repeatError && <Alert>{t('wizard.fixErrors')}</Alert>}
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
            {repeating ? seriesT('createSeries') : t('wizard.create')}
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
          if (preselected.current || preselectedRoute.current) reset(preselectedDraft(initial()));
        }}
      />
    </div>
  );
}
