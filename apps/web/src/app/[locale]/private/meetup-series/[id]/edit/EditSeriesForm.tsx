'use client';

import { useEffect, useMemo, useState, type FormEvent } from 'react';
import Link from 'next/link';
import { useRouter } from 'next/navigation';
import { Save } from 'lucide-react';
import { useLocale, useTranslations } from 'next-intl';
import type { MeetupSeriesDetail, MeetupSeriesUpdateResult } from '@rutamigo/config';
import { ConfirmDialog, toast } from '@rutamigo/ui';
import { MeetupBasicsStep } from '@/components/meetups/form/MeetupBasicsStep';
import { MeetupDetailsStep } from '@/components/meetups/form/MeetupDetailsStep';
import { MeetupPlanStep } from '@/components/meetups/form/MeetupPlanStep';
import { SeriesRepeatFields } from '@/components/meetups/form/SeriesRepeatFields';
import { loadMeetupGroup } from '@/components/meetups/form/group-context';
import { useFieldErrors } from '@/components/meetups/form/shared';
import { MeetupNotFound, MeetupPageSkeleton } from '@/components/meetups/MeetupStates';
import { PageSubfooter } from '@/components/layout/ShellSlots';
import { DetailSubheader } from '@/components/ui/DetailSubheader';
import { ListErrorState } from '@/components/ui/ListGrid';
import { Alert, Button, buttonClass } from '@/components/ui/form';
import { useSeriesDetail } from '@/hooks/useSeriesDetail';
import { useUnsavedChanges } from '@/hooks/useUnsavedChanges';
import { privateApi } from '@/lib/api';
import { formSnapshot } from '@/lib/formSnapshot';
import {
  draftPayload,
  startsAtChanged,
  validateMeetupDraft,
  type MeetupDraft,
  type MeetupDraftGroup,
  type MeetupFormError,
} from '@/lib/meetup-draft';
import {
  appliedSummary,
  isEmptyPatch,
  seriesErrorFromApi,
  seriesErrorKey,
  seriesPatch,
  seriesPath,
  seriesToDraft,
  seriesToRepeat,
  splitSeriesError,
  type RepeatDraft,
  type SeriesFormError,
  type SeriesPatch,
} from '@/lib/meetup-series';

const ID = 'edit-series';

/** Loads the series and its group (cap and visibility), then the form. */
export function EditSeriesView({ id }: { id: string }) {
  const t = useTranslations('series');
  const locale = useLocale();
  const { state, reload } = useSeriesDetail(id);
  const [group, setGroup] = useState<MeetupDraftGroup | null | undefined>(undefined);
  const groupId = state.status === 'ready' ? state.series.group.id : null;

  useEffect(() => {
    if (!groupId) return;
    let cancelled = false;
    void loadMeetupGroup(groupId).then((g) => !cancelled && setGroup(g));
    return () => {
      cancelled = true;
    };
  }, [groupId]);

  const back = seriesPath(locale, id);
  if (state.status === 'loading' || (state.status === 'ready' && group === undefined)) return <MeetupPageSkeleton />;
  if (state.status === 'notFound') {
    return (
      <div className="mx-auto max-w-2xl">
        <DetailSubheader title={t('edit.title')} backFallbackHref={`/${locale}/private/meetups`} />
        <MeetupNotFound />
      </div>
    );
  }
  if (state.status === 'error') {
    return (
      <div className="mx-auto max-w-2xl">
        <DetailSubheader title={t('edit.title')} backFallbackHref={back} />
        <ListErrorState title={t('loadError')} onRetry={() => void reload()} />
      </div>
    );
  }
  if (!state.series.permissions.canEdit) {
    return (
      <div className="mx-auto max-w-2xl space-y-4">
        <DetailSubheader title={t('edit.title')} backFallbackHref={back} />
        <Alert>{t('errors.notManager')}</Alert>
        <Link href={back} className={buttonClass('outline')}>
          {t('edit.back')}
        </Link>
      </div>
    );
  }
  return <EditSeriesForm series={state.series} group={group ?? null} />;
}

/**
 * "This and following": the wizard's steps for the template + the repeat inputs. PATCH
 * { scope: 'future', template?, recurrence? } with only what changed, after a confirmation
 * (occupied occurrences are updated and their people notified).
 */
export function EditSeriesForm({ series, group, now }: { series: MeetupSeriesDetail; group: MeetupDraftGroup | null; now?: Date }) {
  const t = useTranslations('series');
  const meetupsT = useTranslations('meetups');
  const locale = useLocale();
  const router = useRouter();
  const original = useMemo(() => ({ draft: seriesToDraft(series, group), repeat: seriesToRepeat(series) }), [series, group]);
  const [draft, setDraft] = useState<MeetupDraft>(original.draft);
  const [repeat, setRepeat] = useState<RepeatDraft>(original.repeat);
  const [errors, setErrors] = useState<MeetupFormError[]>([]);
  const [repeatError, setRepeatError] = useState<SeriesFormError | null>(null);
  const [pending, setPending] = useState<SeriesPatch | null>(null);
  const [saving, setSaving] = useState(false);
  const [saved, setSaved] = useState(false);
  const error = useFieldErrors(errors);
  const href = seriesPath(locale, series.id);

  const dirty = !saved && formSnapshot({ draft, repeat }) !== formSnapshot(original);
  useUnsavedChanges(dirty);

  useEffect(() => {
    if (saved) router.replace(href);
  }, [saved, router, href]);

  const set = (patch: Partial<MeetupDraft>) => {
    setDraft((current) => ({ ...current, ...patch }));
    setErrors([]);
  };

  const show = (e: SeriesFormError) => {
    const { repeat: onRepeat, form } = splitSeriesError(e);
    setRepeatError(onRepeat ?? null);
    setErrors(form ? [form] : []);
    const field = form?.field ?? e.field;
    setTimeout(() => document.getElementById(`${ID}-${field}`)?.focus(), 0);
  };

  const submit = (event: FormEvent) => {
    event.preventDefault();
    if (!dirty) return void toast.info(meetupsT('edit.noChanges'));
    if (repeat.weekdays.length === 0) return show({ field: 'weekdays', code: 'required' });
    const requireFuture = startsAtChanged(original.draft, draft);
    const found = validateMeetupDraft(draft, 2, { now, requireFuture });
    if (found.length) {
      setErrors(found);
      return setTimeout(() => document.getElementById(`${ID}-${found[0]!.field}`)?.focus(), 0);
    }
    const payload = draftPayload(draft, { now, requireFuture });
    if (!payload) return;
    const patch = seriesPatch(original, { draft, repeat }, payload);
    if (isEmptyPatch(patch)) return void toast.info(meetupsT('edit.noChanges'));
    setPending(patch);
  };

  const save = async (patch: SeriesPatch) => {
    setSaving(true);
    const res = await privateApi<MeetupSeriesUpdateResult>(`/api/private/meetup-series/${encodeURIComponent(series.id)}`, {
      method: 'PATCH',
      json: patch,
    });
    setSaving(false);
    if (!res.ok) {
      const fieldError = res.status === 400 ? seriesErrorFromApi(res.details) : null;
      if (fieldError) return show(fieldError);
      return void toast.error(t(`errors.${seriesErrorKey(res)}`));
    }
    toast.success(appliedSummary(res.data.applied, (k, v) => t(k, v)));
    setSaved(true);
  };

  const props = { draft, set, error, mode: 'edit' as const, idPrefix: ID };

  return (
    <div className="mx-auto max-w-2xl">
      <DetailSubheader title={t('edit.title')} backFallbackHref={href} />
      <h1 className="text-3xl font-black sm:text-4xl">{t('edit.title')}</h1>
      <p className="mt-1 text-muted-foreground">{series.title}</p>

      <form id={ID} onSubmit={submit} noValidate className="mt-6 space-y-4">
        <Alert tone="info">{t('edit.hint')}</Alert>
        {(errors.length > 0 || repeatError) && <Alert>{meetupsT('wizard.fixErrors')}</Alert>}
        <MeetupBasicsStep {...props} />
        <SeriesRepeatFields
          repeat={repeat}
          onChange={(next) => {
            setRepeat(next);
            setRepeatError(null);
          }}
          time={draft.time}
          timezone={draft.timezone}
          minDate={draft.date || undefined}
          error={repeatError}
          idPrefix={ID}
          toggle={false}
        />
        <MeetupDetailsStep {...props} />
        <MeetupPlanStep {...props} />
      </form>

      <PageSubfooter>
        <Button type="submit" form={ID} variant="sun" loading={saving} disabled={!dirty}>
          <Save aria-hidden="true" />
          {t('edit.save')}
        </Button>
      </PageSubfooter>

      <ConfirmDialog
        open={pending !== null}
        onOpenChange={(open) => !open && setPending(null)}
        title={t('edit.confirmTitle')}
        description={t('edit.confirmDescription')}
        confirmText={t('edit.confirm')}
        cancelText={t('cancel')}
        onConfirm={() => {
          const patch = pending;
          setPending(null);
          if (patch) void save(patch);
        }}
      />
    </div>
  );
}
