'use client';

import { useTranslations } from 'next-intl';
import { DEFAULT_MAX_MEETUP_PARTICIPANTS, SPORT_DISCIPLINES, SPORT_SLUGS, isSportSlug, type GroupSummary } from '@rutamigo/config';
import { MunicipalityPicker } from '@/components/profile/MunicipalityPicker';
import { Field, TextInput, inputClass } from '@/components/ui/form';
import { withSport } from '@/lib/meetup-draft';
import { todayKey } from '@/lib/meetups';
import { OptionalLabel, ReadOnlyValue, StepCard, type MeetupStepProps } from './shared';

/**
 * Step 1: group (or a personal meetup), sport (the group's only), discipline, date + time in
 * the viewer's zone (shown) and town. In edit mode group and sport are read-only.
 */
export function MeetupBasicsStep({
  draft,
  set,
  error,
  mode,
  idPrefix,
  groups = [],
  groupsLoading = false,
  onGroupChange,
}: MeetupStepProps & {
  /** Groups the viewer is an active member of (create mode). */
  groups?: readonly Pick<GroupSummary, 'id' | 'name'>[];
  groupsLoading?: boolean;
  /** Picks a group (null = personal); the wizard loads its sports and cap. */
  onGroupChange?: (groupId: string | null) => void;
}) {
  const t = useTranslations('meetups.form');
  const sportsT = useTranslations('sports');
  const sport = isSportSlug(draft.sport) ? draft.sport : null;
  const sportOptions = draft.group ? draft.group.sports : SPORT_SLUGS;
  const groupOptions = draft.group && !groups.some((g) => g.id === draft.group!.id) ? [draft.group, ...groups] : groups;

  return (
    <StepCard title={t('steps.basics')}>
      <Field
        id={`${idPrefix}-groupId`}
        label={t('group')}
        error={error('groupId')}
        hint={mode === 'create' ? (draft.group ? t('groupHint') : t('personalHint', { max: DEFAULT_MAX_MEETUP_PARTICIPANTS })) : undefined}
      >
        {(aria) =>
          mode === 'edit' ? (
            <ReadOnlyValue id={aria.id}>{draft.group?.name ?? t('personal')}</ReadOnlyValue>
          ) : (
            <select
              {...aria}
              className={inputClass}
              value={draft.group?.id ?? ''}
              disabled={groupsLoading}
              onChange={(e) => onGroupChange?.(e.target.value || null)}
            >
              <option value="">{t('personal')}</option>
              {groupOptions.map((g) => (
                <option key={g.id} value={g.id}>
                  {g.name}
                </option>
              ))}
            </select>
          )
        }
      </Field>

      <div className="grid gap-4 sm:grid-cols-2">
        <Field id={`${idPrefix}-sport`} label={t('sport')} error={error('sport')} hint={mode === 'create' && draft.group ? t('sportFromGroup') : undefined}>
          {(aria) =>
            mode === 'edit' && sport ? (
              <ReadOnlyValue id={aria.id}>{sportsT(`${sport}.name`)}</ReadOnlyValue>
            ) : (
              <select
                {...aria}
                className={inputClass}
                value={draft.sport}
                onChange={(e) => {
                  const next = isSportSlug(e.target.value) ? e.target.value : '';
                  set(withSport(draft, next));
                }}
              >
                <option value="">{t('chooseSport')}</option>
                {sportOptions.map((slug) => (
                  <option key={slug} value={slug}>
                    {sportsT(`${slug}.name`)}
                  </option>
                ))}
              </select>
            )
          }
        </Field>

        <Field id={`${idPrefix}-discipline`} label={<OptionalLabel>{t('discipline')}</OptionalLabel>} error={error('discipline')}>
          {(aria) => (
            <select
              {...aria}
              className={inputClass}
              value={sport ? draft.discipline : ''}
              disabled={!sport}
              onChange={(e) => set({ discipline: e.target.value })}
            >
              <option value="">{t('disciplineAny')}</option>
              {sport &&
                SPORT_DISCIPLINES[sport].map((d) => (
                  <option key={d} value={d}>
                    {sportsT(`disciplines.${sport}.${d}`)}
                  </option>
                ))}
            </select>
          )}
        </Field>
      </div>

      <div className="grid gap-4 sm:grid-cols-2">
        <Field id={`${idPrefix}-startsAt`} label={t('date')} error={error('startsAt')}>
          {(aria) => (
            <TextInput {...aria} type="date" min={todayKey(draft.timezone)} value={draft.date} onChange={(e) => set({ date: e.target.value })} />
          )}
        </Field>
        <Field id={`${idPrefix}-time`} label={t('time')} error={error('timezone')} hint={t('timezone', { zone: draft.timezone })}>
          {(aria) => <TextInput {...aria} type="time" step={300} value={draft.time} onChange={(e) => set({ time: e.target.value })} />}
        </Field>
      </div>

      <Field id={`${idPrefix}-municipalityId`} label={t('municipality')} error={error('municipalityId')}>
        {(aria) => <MunicipalityPicker aria={aria} value={draft.municipality} onChange={(m) => set({ municipality: m })} />}
      </Field>
    </StepCard>
  );
}
