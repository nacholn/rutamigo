'use client';

import { useEffect, useState, type FormEvent, type ReactNode } from 'react';
import {
  GROUP_DESCRIPTION_MAX_LENGTH,
  GROUP_MAX_MEETUP_PARTICIPANTS_MAX,
  GROUP_MAX_MEETUP_PARTICIPANTS_MIN,
  GROUP_META_DESCRIPTION_MAX_LENGTH,
  GROUP_NAME_MAX_LENGTH,
  GROUP_TYPES,
  JOIN_POLICIES,
  LEVELS,
  SHOW_JOIN_CONFIRMATION,
  SPORT_DISCIPLINES,
  SPORT_SLUGS,
  VISIBILITIES,
  parseGroupPayload,
  type DisciplineSlug,
  type GroupPayload,
  type GroupSport,
  type GroupType,
  type Level,
  type Sport,
  type SportSlug,
} from '@rutamigo/config';
import { cn } from '@rutamigo/ui';
import { adminApi } from '@/lib/api';
import {
  GROUP_TYPE_LABEL,
  JOIN_POLICY_LABEL,
  LEVEL_LABEL,
  SHOW_JOIN_CONFIRMATION_LABEL,
  SPORT_LABEL,
  VISIBILITY_LABEL,
  fieldErrorMessage,
  formToBody,
  isFormField,
  toggleSport,
  type GroupFormError,
  type GroupFormValues,
} from '@/lib/groups';
import { Button, Field, TextInput, inputClass } from '@/components/ui';
import { MunicipalityPicker } from '@/components/SearchSelect';

const textareaClass = cn(inputClass, 'h-auto min-h-24 py-2');

function toggle<T>(list: T[], item: T): T[] {
  return list.includes(item) ? list.filter((x) => x !== item) : [...list, item];
}

/** Spanish discipline names from the catalogue (falls back to the slug). */
export function useDisciplineNames(): Partial<Record<string, string>> {
  const [names, setNames] = useState<Partial<Record<string, string>>>({});
  useEffect(() => {
    let cancelled = false;
    adminApi<Sport[]>('/api/webadmin/sports').then((res) => {
      if (cancelled || !res.ok || !Array.isArray(res.data)) return;
      const map: Record<string, string> = {};
      for (const sport of res.data) {
        for (const d of sport.disciplines ?? []) map[`${sport.slug}:${d.slug}`] = d.name.es;
      }
      setNames(map);
    });
    return () => {
      cancelled = true;
    };
  }, []);
  return names;
}

/**
 * The one group form of the panel (approve a suggestion, create, edit). Validates with
 * parseGroupPayload before calling `onSubmit`; whatever error `onSubmit` returns (e.g. the
 * backend's 400 `{ field, code }`) is shown under its field or at the bottom.
 */
export function GroupForm({
  initial,
  mode,
  currentType,
  submitLabel,
  onSubmit,
  onCancel,
  children,
  idPrefix = 'group',
}: {
  initial: GroupFormValues;
  mode: 'create' | 'update';
  currentType?: GroupType;
  submitLabel: string;
  onSubmit: (payload: GroupPayload) => Promise<GroupFormError | null>;
  onCancel?: () => void;
  /** Extra controls above the buttons (owner picker). */
  children?: ReactNode;
  idPrefix?: string;
}) {
  const [values, setValues] = useState<GroupFormValues>(initial);
  const [error, setError] = useState<GroupFormError | null>(null);
  const [saving, setSaving] = useState(false);
  const disciplineNames = useDisciplineNames();

  const set = <K extends keyof GroupFormValues>(key: K, value: GroupFormValues[K]) =>
    setValues((v) => ({ ...v, [key]: value }));
  const updateSport = (sport: SportSlug, patch: Partial<GroupSport>) =>
    set(
      'sports',
      values.sports.map((s) => (s.sport === sport ? { ...s, ...patch } : s))
    );
  const setPrimary = (sport: SportSlug) =>
    set(
      'sports',
      values.sports.map((s) => ({ ...s, isPrimary: s.sport === sport }))
    );

  const id = (field: string) => `${idPrefix}-${field}`;
  const errorFor = (field: string) => (error?.field === field ? error.message : undefined);

  const handleSubmit = async (event: FormEvent) => {
    event.preventDefault();
    const parsed = parseGroupPayload(formToBody(values), mode, currentType);
    if (!parsed.ok) {
      setError({ field: parsed.field, message: fieldErrorMessage(parsed.field, parsed.code) });
      return;
    }
    setError(null);
    setSaving(true);
    const result = await onSubmit(parsed.value);
    setSaving(false);
    setError(result);
  };

  const generalError = error && !isFormField(error.field) ? error.message : null;

  return (
    <form onSubmit={handleSubmit} noValidate className="space-y-5">
      <div className="grid gap-4 sm:grid-cols-2">
        <Field id={id('name')} label="Nombre" error={errorFor('name')} className="sm:col-span-2">
          {(aria) => (
            <TextInput {...aria} value={values.name} maxLength={GROUP_NAME_MAX_LENGTH} onChange={(e) => set('name', e.target.value)} />
          )}
        </Field>
        <Field id={id('description')} label="Descripción" error={errorFor('description')} className="sm:col-span-2">
          {(aria) => (
            <textarea
              {...aria}
              className={textareaClass}
              value={values.description}
              maxLength={GROUP_DESCRIPTION_MAX_LENGTH}
              onChange={(e) => set('description', e.target.value)}
            />
          )}
        </Field>
        <Field id={id('type')} label="Tipo" error={errorFor('type')}>
          {(aria) => (
            <select {...aria} className={inputClass} value={values.type} onChange={(e) => set('type', e.target.value as GroupType)}>
              {GROUP_TYPES.map((t) => (
                <option key={t} value={t}>
                  {GROUP_TYPE_LABEL[t]}
                </option>
              ))}
            </select>
          )}
        </Field>
        <Field
          id={id('municipalityId')}
          label="Municipio"
          hint={values.type === 'local' ? 'Obligatorio en grupos locales' : 'Opcional'}
          error={errorFor('municipalityId')}
        >
          {(aria) => (
            <MunicipalityPicker
              id={aria.id}
              ariaInvalid={aria['aria-invalid']}
              ariaDescribedBy={aria['aria-describedby']}
              value={values.municipality}
              onChange={(m) => set('municipality', m)}
            />
          )}
        </Field>
        <Field id={id('visibility')} label="Visibilidad" error={errorFor('visibility')}>
          {(aria) => (
            <select
              {...aria}
              className={inputClass}
              value={values.visibility}
              onChange={(e) => set('visibility', e.target.value as GroupFormValues['visibility'])}
            >
              {VISIBILITIES.map((v) => (
                <option key={v} value={v}>
                  {VISIBILITY_LABEL[v]}
                </option>
              ))}
            </select>
          )}
        </Field>
        <Field id={id('joinPolicy')} label="Entrada" error={errorFor('joinPolicy')}>
          {(aria) => (
            <select
              {...aria}
              className={inputClass}
              value={values.joinPolicy}
              onChange={(e) => set('joinPolicy', e.target.value as GroupFormValues['joinPolicy'])}
            >
              {JOIN_POLICIES.map((p) => (
                <option key={p} value={p}>
                  {JOIN_POLICY_LABEL[p]}
                </option>
              ))}
            </select>
          )}
        </Field>
        <Field
          id={id('showJoinConfirmation')}
          label="Confirmación al unirse"
          hint="Si la web pide confirmar antes de unirse"
          error={errorFor('showJoinConfirmation')}
        >
          {(aria) => (
            <select
              {...aria}
              className={inputClass}
              value={values.showJoinConfirmation}
              onChange={(e) => set('showJoinConfirmation', e.target.value as GroupFormValues['showJoinConfirmation'])}
            >
              {SHOW_JOIN_CONFIRMATION.map((s) => (
                <option key={s} value={s}>
                  {SHOW_JOIN_CONFIRMATION_LABEL[s]}
                </option>
              ))}
            </select>
          )}
        </Field>
        <Field
          id={id('maxMeetupParticipants')}
          label="Máx. participantes por cita"
          hint={`Entre ${GROUP_MAX_MEETUP_PARTICIPANTS_MIN} y ${GROUP_MAX_MEETUP_PARTICIPANTS_MAX}`}
          error={errorFor('maxMeetupParticipants')}
        >
          {(aria) => (
            <TextInput
              {...aria}
              type="number"
              inputMode="numeric"
              min={GROUP_MAX_MEETUP_PARTICIPANTS_MIN}
              max={GROUP_MAX_MEETUP_PARTICIPANTS_MAX}
              value={values.maxMeetupParticipants}
              onChange={(e) => set('maxMeetupParticipants', e.target.value)}
            />
          )}
        </Field>
        <label className="flex items-center gap-2 self-end pb-2 text-sm font-semibold">
          <input
            type="checkbox"
            className="size-4 accent-primary"
            checked={values.attendanceEnabled}
            onChange={(e) => set('attendanceEnabled', e.target.checked)}
          />
          Control de asistencia
        </label>
      </div>

      <fieldset className="space-y-3" aria-describedby={errorFor('sports') ? id('sports-error') : undefined}>
        <legend className="text-sm font-semibold">Deportes</legend>
        <div className="flex flex-wrap gap-3">
          {SPORT_SLUGS.map((sport) => (
            <label key={sport} className="flex items-center gap-2 text-sm">
              <input
                type="checkbox"
                className="size-4 accent-primary"
                checked={values.sports.some((s) => s.sport === sport)}
                onChange={() => set('sports', toggleSport(values.sports, sport))}
              />
              {SPORT_LABEL[sport]}
            </label>
          ))}
        </div>
        {values.sports.map((s) => (
          <div key={s.sport} className="space-y-2 rounded-lg border border-border p-3">
            <div className="flex flex-wrap items-center justify-between gap-2">
              <p className="font-semibold">{SPORT_LABEL[s.sport]}</p>
              <label className="flex items-center gap-2 text-sm">
                <input
                  type="radio"
                  name={id('primary')}
                  className="size-4 accent-primary"
                  checked={s.isPrimary}
                  onChange={() => setPrimary(s.sport)}
                />
                Principal
              </label>
            </div>
            <div className="text-sm">
              <p className="text-xs text-muted-foreground">Niveles (ninguno = todos)</p>
              <div className="mt-1 flex flex-wrap gap-3">
                {LEVELS.map((level) => (
                  <label key={level} className="flex items-center gap-1.5">
                    <input
                      type="checkbox"
                      className="size-4 accent-primary"
                      aria-label={`${SPORT_LABEL[s.sport]}: ${LEVEL_LABEL[level]}`}
                      checked={s.levels.includes(level)}
                      onChange={() => updateSport(s.sport, { levels: toggle<Level>(s.levels, level) })}
                    />
                    {LEVEL_LABEL[level]}
                  </label>
                ))}
              </div>
            </div>
            <div className="text-sm">
              <p className="text-xs text-muted-foreground">Modalidades (ninguna = todas)</p>
              <div className="mt-1 flex flex-wrap gap-3">
                {(SPORT_DISCIPLINES[s.sport] as readonly DisciplineSlug[]).map((d) => {
                  const label = disciplineNames[`${s.sport}:${d}`] ?? d.replace(/_/g, ' ');
                  return (
                    <label key={d} className="flex items-center gap-1.5">
                      <input
                        type="checkbox"
                        className="size-4 accent-primary"
                        aria-label={`${SPORT_LABEL[s.sport]}: ${label}`}
                        checked={s.disciplines.includes(d)}
                        onChange={() => updateSport(s.sport, { disciplines: toggle<DisciplineSlug>(s.disciplines, d) })}
                      />
                      {label}
                    </label>
                  );
                })}
              </div>
            </div>
          </div>
        ))}
        {errorFor('sports') && (
          <p id={id('sports-error')} role="alert" className="text-xs font-medium text-destructive">
            {errorFor('sports')}
          </p>
        )}
      </fieldset>

      <div className="grid gap-4 sm:grid-cols-2">
        <Field id={id('websiteUrl')} label="Web" error={errorFor('websiteUrl')}>
          {(aria) => (
            <TextInput {...aria} type="url" placeholder="https://" value={values.websiteUrl} onChange={(e) => set('websiteUrl', e.target.value)} />
          )}
        </Field>
        <Field id={id('instagramUrl')} label="Instagram" error={errorFor('instagramUrl')}>
          {(aria) => (
            <TextInput
              {...aria}
              type="url"
              placeholder="https://instagram.com/…"
              value={values.instagramUrl}
              onChange={(e) => set('instagramUrl', e.target.value)}
            />
          )}
        </Field>
        <Field
          id={id('metaDescription')}
          label="Meta descripción (SEO)"
          hint="Opcional"
          error={errorFor('metaDescription')}
          className="sm:col-span-2"
        >
          {(aria) => (
            <TextInput
              {...aria}
              value={values.metaDescription}
              maxLength={GROUP_META_DESCRIPTION_MAX_LENGTH}
              onChange={(e) => set('metaDescription', e.target.value)}
            />
          )}
        </Field>
      </div>

      {children}

      {generalError && (
        <p role="alert" className="rounded-lg bg-destructive-soft p-3 text-sm text-destructive">
          {generalError}
        </p>
      )}

      <div className="flex flex-wrap justify-end gap-2">
        {onCancel && (
          <Button type="button" variant="ghost" onClick={onCancel}>
            Cancelar
          </Button>
        )}
        <Button type="submit" loading={saving}>
          {submitLabel}
        </Button>
      </div>
    </form>
  );
}
