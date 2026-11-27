'use client';

import { useEffect, useMemo, useState, type FormEvent } from 'react';
import Link from 'next/link';
import { useRouter } from 'next/navigation';
import { Compass, Save } from 'lucide-react';
import { useLocale, useTranslations } from 'next-intl';
import type { MeetupDetail } from '@rutamigo/config';
import { toast } from '@rutamigo/ui';
import { MeetupBasicsStep } from '@/components/meetups/form/MeetupBasicsStep';
import { MeetupDetailsStep } from '@/components/meetups/form/MeetupDetailsStep';
import { MeetupPlanStep } from '@/components/meetups/form/MeetupPlanStep';
import { useFieldErrors } from '@/components/meetups/form/shared';
import { MeetupNotFound, MeetupPageSkeleton } from '@/components/meetups/MeetupStates';
import { PageSubfooter } from '@/components/layout/ShellSlots';
import { DetailSubheader } from '@/components/ui/DetailSubheader';
import { ListErrorState } from '@/components/ui/ListGrid';
import { Alert, Button, buttonClass } from '@/components/ui/form';
import { useMeetupDetail } from '@/hooks/useMeetupDetail';
import { useUnsavedChanges } from '@/hooks/useUnsavedChanges';
import { privateApi } from '@/lib/api';
import { formSnapshot } from '@/lib/formSnapshot';
import {
  changedPayload,
  detailToDraft,
  draftPayload,
  meetupFormErrorFromApi,
  startsAtChanged,
  validateMeetupDraft,
  type MeetupDraft,
  type MeetupFormError,
} from '@/lib/meetup-draft';
import { meetupErrorKey, privateMeetupPath } from '@/lib/meetups';

const ID = 'edit-meetup';

/** /private/meetups/[id]/edit — the wizard's steps on one page; PATCH with only what changed. */
export function EditMeetupView({ id }: { id: string }) {
  const t = useTranslations('meetups');
  const locale = useLocale();
  const { state, reload } = useMeetupDetail(id);
  const back = privateMeetupPath(locale, id);

  if (state.status === 'loading') return <MeetupPageSkeleton />;
  if (state.status === 'notFound') {
    return (
      <div className="mx-auto max-w-2xl">
        <DetailSubheader title={t('edit.title')} backFallbackHref={`/${locale}/private/meetups`} />
        <MeetupNotFound
          action={
            <Link href={`/${locale}/private/meetups`} className={buttonClass('sun')}>
              <Compass aria-hidden="true" />
              {t('notFound.action')}
            </Link>
          }
        />
      </div>
    );
  }
  if (state.status === 'error') {
    return (
      <div className="mx-auto max-w-2xl">
        <DetailSubheader title={t('edit.title')} backFallbackHref={back} />
        <ListErrorState title={t('detail.loadError')} onRetry={() => void reload()} />
      </div>
    );
  }
  if (!state.meetup.permissions.canEdit) {
    return (
      <div className="mx-auto max-w-2xl space-y-4">
        <DetailSubheader title={t('edit.title')} backFallbackHref={back} />
        <Alert>{t('edit.notEditable')}</Alert>
        <Link href={back} className={buttonClass('outline')}>
          {t('edit.backToMeetup')}
        </Link>
      </div>
    );
  }
  return <EditMeetupForm meetup={state.meetup} />;
}

export function EditMeetupForm({ meetup, now }: { meetup: MeetupDetail; now?: Date }) {
  const t = useTranslations('meetups');
  const errorsT = useTranslations('meetups.errors');
  const locale = useLocale();
  const router = useRouter();
  const original = useMemo(() => detailToDraft(meetup), [meetup]);
  const [draft, setDraft] = useState<MeetupDraft>(original);
  const [errors, setErrors] = useState<MeetupFormError[]>([]);
  const [saving, setSaving] = useState(false);
  const [saved, setSaved] = useState(false);
  const error = useFieldErrors(errors);
  const href = privateMeetupPath(locale, meetup.id);

  const dirty = !saved && formSnapshot(draft) !== formSnapshot(original);
  useUnsavedChanges(dirty);

  useEffect(() => {
    if (saved) router.replace(href);
  }, [saved, router, href]);

  const set = (patch: Partial<MeetupDraft>) => {
    setDraft((current) => ({ ...current, ...patch }));
    setErrors([]);
  };

  const showErrors = (list: MeetupFormError[]) => {
    setErrors(list);
    const first = list[0];
    if (first) setTimeout(() => document.getElementById(`${ID}-${first.field}`)?.focus(), 0);
  };

  const submit = async (event: FormEvent) => {
    event.preventDefault();
    if (!dirty) return void toast.info(t('edit.noChanges'));
    const requireFuture = startsAtChanged(original, draft);
    const found = validateMeetupDraft(draft, 2, { now, requireFuture });
    if (found.length) return showErrors(found);
    const payload = draftPayload(draft, { now, requireFuture });
    if (!payload) return;
    const patch = changedPayload(original, draft, payload);
    if (Object.keys(patch).length === 0) return void toast.info(t('edit.noChanges'));

    setSaving(true);
    const res = await privateApi<MeetupDetail>(`/api/private/meetups/${encodeURIComponent(meetup.id)}`, { method: 'PATCH', json: patch });
    setSaving(false);
    if (!res.ok) {
      const fieldError = res.status === 400 ? meetupFormErrorFromApi(res.details) : null;
      if (fieldError) return showErrors([fieldError]);
      return void toast.error(errorsT(meetupErrorKey(res)));
    }
    toast.success(t('edit.saved'));
    setSaved(true);
  };

  const props = { draft, set, error, mode: 'edit' as const, idPrefix: ID };
  const hasParticipants = meetup.counts.signedUp + meetup.counts.waitlisted > 1;

  return (
    <div className="mx-auto max-w-2xl">
      <DetailSubheader title={t('edit.title')} backFallbackHref={href} />
      <h1 className="text-3xl font-black sm:text-4xl">{t('edit.title')}</h1>
      <p className="mt-1 text-muted-foreground">{meetup.title}</p>

      <form id={ID} onSubmit={submit} noValidate className="mt-6 space-y-4">
        {hasParticipants && <Alert tone="info">{t('edit.notifyHint')}</Alert>}
        {errors.length > 0 && <Alert>{t('wizard.fixErrors')}</Alert>}
        <MeetupBasicsStep {...props} />
        <MeetupDetailsStep {...props} />
        <MeetupPlanStep {...props} />
      </form>

      <PageSubfooter>
        <Button type="submit" form={ID} variant="sun" loading={saving} disabled={!dirty}>
          <Save aria-hidden="true" />
          {t('edit.save')}
        </Button>
      </PageSubfooter>
    </div>
  );
}
