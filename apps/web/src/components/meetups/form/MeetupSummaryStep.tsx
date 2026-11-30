'use client';

import { Pencil } from 'lucide-react';
import { useLocale, useTranslations } from 'next-intl';
import { getSportAttributes, isLevel, isSportSlug, parseMeetupPayload } from '@rutamigo/config';
import { draftToBody, draftStartsAt, type MeetupDraft } from '@/lib/meetup-draft';
import { formatDayKey, formatMeetupTime, meetupPaceRange } from '@/lib/meetups';
import { StepCard } from './shared';

/** Step 4: everything at a glance, each block with "Edit" back to its step. */
export function MeetupSummaryStep({ draft, onEditStep }: { draft: MeetupDraft; onEditStep: (step: number) => void }) {
  const t = useTranslations('meetups.form');
  const routeT = useTranslations('routes.meetup');
  const sportsT = useTranslations('sports');
  const levelsT = useTranslations('levels');
  const locale = useLocale();
  const sport = isSportSlug(draft.sport) ? draft.sport : null;
  const parsed = parseMeetupPayload(draftToBody(draft), { requireFuture: false });
  const payload = parsed.ok ? parsed.value : null;
  const startsAt = draftStartsAt(draft);
  const pace = sport && payload ? meetupPaceRange(sport, payload.paceMinSecPerKm, payload.paceMaxSecPerKm, locale) : null;
  const attributes = sport ? getSportAttributes(sport, 'meetup').filter((a) => draft.attributes[a.key]) : [];

  const rows: { step: number; label: string; value: string }[] = [
    { step: 0, label: t('group'), value: draft.group?.name ?? t('personal') },
    {
      step: 0,
      label: t('sport'),
      value: sport ? [sportsT(`${sport}.name`), draft.discipline ? sportsT(`disciplines.${sport}.${draft.discipline}`) : null].filter(Boolean).join(' · ') : '—',
    },
    {
      step: 0,
      label: t('when'),
      value:
        startsAt && startsAt !== 'invalid'
          ? `${formatDayKey(draft.date, locale)} · ${formatMeetupTime(startsAt, locale, draft.timezone)} (${draft.timezone})`
          : '—',
    },
    { step: 0, label: t('municipality'), value: draft.municipality ? `${draft.municipality.name} · ${draft.municipality.provinceName}` : '—' },
    { step: 1, label: t('title'), value: draft.title.trim() || '—' },
    { step: 1, label: t('meetingPoint'), value: draft.meetingPointName.trim() || t('townCentre') },
    ...(draft.route ? [{ step: 2, label: routeT('title'), value: draft.route.title }] : []),
    {
      step: 2,
      label: t('plan'),
      value:
        [
          payload?.distanceKm != null ? t('summaryDistance', { km: payload.distanceKm }) : null,
          payload?.elevationGainM != null ? t('summaryElevation', { m: payload.elevationGainM }) : null,
          payload?.estimatedMinutes != null
            ? t('summaryDuration', { hours: Math.floor(payload.estimatedMinutes / 60), minutes: payload.estimatedMinutes % 60 })
            : null,
          pace ? t(pace.kind === 'pace' ? 'summaryPace' : 'summarySpeed', { value: pace.value }) : null,
          isLevel(draft.level) ? levelsT(draft.level) : null,
        ]
          .filter(Boolean)
          .join(' · ') || '—',
    },
    ...(attributes.length && sport
      ? [{ step: 2, label: t('attributes'), value: attributes.map((a) => sportsT(`attributes.${sport}.${a.key}`)).join(' · ') }]
      : []),
    {
      step: 2,
      label: t('maxParticipants'),
      value: `${draft.maxParticipants} · ${draft.visibility === 'private' ? t('visibilityPrivate') : t('visibilityPublic')}`,
    },
  ];

  return (
    <StepCard title={t('steps.summary')}>
      <dl className="divide-y divide-border">
        {rows.map((row) => (
          <div key={row.label} className="flex items-start gap-3 py-3">
            <div className="min-w-0 flex-1">
              <dt className="text-xs font-bold uppercase tracking-wide text-muted-foreground">{row.label}</dt>
              <dd className="mt-0.5 break-words font-semibold first-letter:uppercase">{row.value}</dd>
            </div>
            <button
              type="button"
              onClick={() => onEditStep(row.step)}
              aria-label={t('editField', { field: row.label })}
              className="inline-flex size-11 shrink-0 items-center justify-center rounded-full text-primary hover:bg-primary-soft"
            >
              <Pencil className="size-4" aria-hidden="true" />
            </button>
          </div>
        ))}
      </dl>
    </StepCard>
  );
}
