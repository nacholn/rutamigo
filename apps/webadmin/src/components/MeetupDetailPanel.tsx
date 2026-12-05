'use client';

import { useCallback, useEffect, useMemo, useState, type FormEvent } from 'react';
import { ExternalLink, X } from 'lucide-react';
import {
  LEVELS,
  MEETUP_CANCEL_REASON_MAX_LENGTH,
  MEETUP_DESCRIPTION_MAX_LENGTH,
  MEETUP_MEETING_POINT_MAX_LENGTH,
  MEETUP_TITLE_MAX_LENGTH,
  MEETUP_URL_MAX_LENGTH,
  SPORT_DISCIPLINES,
  VISIBILITIES,
  hasPace,
  parseCancellationReason,
  publicPath,
  type AdminMeetupDetail,
  type DisciplineSlug,
  type Level,
  type Visibility,
} from '@rutamigo/config';
import { ConfirmDialog, SportBadge, cn, toast } from '@rutamigo/ui';
import { adminApi } from '@/lib/api';
import { webUrl } from '@/lib/articles';
import { formatDateTime } from '@/lib/dates';
import { LEVEL_LABEL, SPORT_LABEL, VISIBILITY_LABEL } from '@/lib/groups';
import {
  formatMeetupDate,
  meetupErrorFromDetails,
  meetupFormChanges,
  meetupStatusOf,
  meetupToForm,
  seatsLabel,
  usesSpeed,
  type MeetupFormError,
  type MeetupFormValues,
} from '@/lib/meetups';
import { MunicipalityPicker } from '@/components/SearchSelect';
import { useDisciplineNames } from '@/components/GroupForm';
import { Button, Field, Panel, Pill, TextInput, inputClass } from '@/components/ui';

const textareaClass = cn(inputClass, 'h-auto min-h-24 py-2');

type Confirm = 'cancel' | 'reactivate' | 'delete' | null;

/**
 * One meetup in the admin panel: edit (only changed fields are PATCHed, only while scheduled),
 * cancel with a reason, reactivate and hard delete. `onDirtyChange` lets the page confirm
 * before discarding unsaved edits.
 */
export function MeetupDetailPanel({
  meetupId,
  onClose,
  onChanged,
  onDeleted,
  onDirtyChange,
}: {
  meetupId: string;
  onClose: () => void;
  onChanged: () => void;
  onDeleted: () => void;
  onDirtyChange: (dirty: boolean) => void;
}) {
  const [meetup, setMeetup] = useState<AdminMeetupDetail | null>(null);
  const [loadError, setLoadError] = useState<string | null>(null);
  const [initial, setInitial] = useState<MeetupFormValues | null>(null);
  const [values, setValues] = useState<MeetupFormValues | null>(null);
  const [formError, setFormError] = useState<MeetupFormError | null>(null);
  const [saving, setSaving] = useState(false);
  const [confirm, setConfirm] = useState<Confirm>(null);
  const [reason, setReason] = useState('');
  const disciplineNames = useDisciplineNames();

  const reset = useCallback((m: AdminMeetupDetail) => {
    const form = meetupToForm(m);
    setMeetup(m);
    setInitial(form);
    setValues(form);
    setFormError(null);
  }, []);

  useEffect(() => {
    let cancelled = false;
    adminApi<AdminMeetupDetail>(`/api/webadmin/meetups/${encodeURIComponent(meetupId)}`).then((res) => {
      if (cancelled) return;
      if (res.ok) reset(res.data);
      else setLoadError(res.error);
    });
    return () => {
      cancelled = true;
    };
  }, [meetupId, reset]);

  const diff = useMemo(
    () => (initial && values && meetup ? meetupFormChanges(initial, values, meetup) : null),
    [initial, values, meetup]
  );
  const dirty = diff !== null && (!diff.ok || Object.keys(diff.body).length > 0);

  useEffect(() => {
    onDirtyChange(dirty);
  }, [dirty, onDirtyChange]);
  useEffect(() => () => onDirtyChange(false), [onDirtyChange]);

  if (loadError) {
    return (
      <Panel className="mb-6 p-5">
        <p role="alert" className="text-sm text-destructive">
          {loadError}
        </p>
        <Button variant="outline" className="mt-3" onClick={onClose}>
          Cerrar
        </Button>
      </Panel>
    );
  }
  if (!meetup || !values || !initial) {
    return (
      <Panel className="mb-6 p-5">
        <p className="text-sm text-muted-foreground">Cargando cita…</p>
      </Panel>
    );
  }

  const status = meetupStatusOf(meetup.status);
  const editable = meetup.status === 'scheduled';
  const canReactivate = meetup.status === 'cancelled' && Date.parse(meetup.startsAt) > Date.now();
  const speed = usesSpeed(meetup.sport);
  const disciplines = SPORT_DISCIPLINES[meetup.sport] as readonly DisciplineSlug[];
  const set = <K extends keyof MeetupFormValues>(key: K, value: MeetupFormValues[K]) => {
    setValues((v) => (v ? { ...v, [key]: value } : v));
    setFormError(null);
  };
  const errorFor = (...fields: string[]) =>
    formError?.field && fields.includes(formError.field) ? formError.message : undefined;

  const save = async (e: FormEvent) => {
    e.preventDefault();
    if (!diff) return;
    if (!diff.ok) return setFormError(diff);
    if (Object.keys(diff.body).length === 0) return;
    setSaving(true);
    const res = await adminApi<AdminMeetupDetail>(`/api/webadmin/meetups/${meetup.id}`, { method: 'PATCH', json: diff.body });
    setSaving(false);
    if (!res.ok) return setFormError(meetupErrorFromDetails(res.details, res.error));
    reset(res.data);
    toast.success('Cambios guardados');
    onChanged();
  };

  const cancelMeetup = async () => {
    const parsed = parseCancellationReason(reason);
    if (!parsed.ok) return toast.error(meetupErrorFromDetails(parsed, 'Escribe el motivo.').message);
    setSaving(true);
    const res = await adminApi<AdminMeetupDetail>(`/api/webadmin/meetups/${meetup.id}/cancel`, {
      method: 'POST',
      json: { reason: parsed.value },
    });
    setSaving(false);
    if (!res.ok) return toast.error(meetupErrorFromDetails(res.details, res.error).message);
    setReason('');
    reset(res.data);
    toast.success('Cita cancelada');
    onChanged();
  };

  const reactivate = async () => {
    setSaving(true);
    const res = await adminApi<AdminMeetupDetail>(`/api/webadmin/meetups/${meetup.id}/reactivate`, { method: 'POST' });
    setSaving(false);
    setConfirm(null);
    if (!res.ok) return toast.error(meetupErrorFromDetails(res.details, res.error).message);
    reset(res.data);
    toast.success('Cita reactivada');
    onChanged();
  };

  const remove = async () => {
    setSaving(true);
    const res = await adminApi<{ id: string; deleted: true }>(`/api/webadmin/meetups/${meetup.id}`, { method: 'DELETE' });
    setSaving(false);
    setConfirm(null);
    if (!res.ok) return toast.error(meetupErrorFromDetails(res.details, res.error).message);
    toast.success('Cita borrada');
    onDeleted();
  };

  const publicUrl =
    meetup.visibility === 'public' && typeof window !== 'undefined'
      ? `${webUrl(window.location)}${publicPath('es', 'meetups', meetup.slug)}`
      : null;

  return (
    <Panel className="mb-6 p-5">
      <div className="mb-4 flex flex-wrap items-start justify-between gap-3">
        <div className="min-w-0 flex-1">
          <h2 className="text-xl font-extrabold">{meetup.title}</h2>
          <p className="text-sm text-muted-foreground">
            {formatMeetupDate(meetup.startsAt, meetup.timezone)} · {meetup.municipality.name} (
            {meetup.municipality.provinceName}) · organiza: {meetup.createdBy?.name ?? 'cuenta borrada'}
            {meetup.group && <> · grupo: {meetup.group.name}</>}
            {meetup.groupInactive && <> · grupo desactivado</>}
          </p>
          <div className="mt-2 flex flex-wrap items-center gap-2">
            <SportBadge sport={meetup.sport}>{SPORT_LABEL[meetup.sport]}</SportBadge>
            <Pill tone={status.tone}>{status.label}</Pill>
            <Pill tone={meetup.visibility === 'public' ? 'success' : 'neutral'}>{VISIBILITY_LABEL[meetup.visibility]}</Pill>
            <span className="text-xs text-muted-foreground tabular">{seatsLabel(meetup.counts)}</span>
            {publicUrl && (
              <a
                href={publicUrl}
                target="_blank"
                rel="noreferrer"
                className="inline-flex items-center gap-1 text-xs font-semibold text-primary hover:underline"
              >
                <ExternalLink className="size-3.5" aria-hidden="true" />
                Ver en la web
              </a>
            )}
          </div>
          {meetup.status === 'cancelled' && (
            <p className="mt-2 text-sm">
              <span className="font-semibold">Cancelada</span> el {formatDateTime(meetup.cancelledAt)}
              {meetup.cancellationReason && <>: «{meetup.cancellationReason}»</>}
            </p>
          )}
        </div>
        <div className="flex flex-wrap gap-2">
          {editable && (
            <Button variant="outline" disabled={saving} onClick={() => setConfirm('cancel')}>
              Cancelar cita
            </Button>
          )}
          {canReactivate && (
            <Button disabled={saving} onClick={() => setConfirm('reactivate')}>
              Reactivar
            </Button>
          )}
          <Button variant="danger" disabled={saving} onClick={() => setConfirm('delete')}>
            Borrar
          </Button>
          <Button variant="ghost" aria-label="Cerrar cita" onClick={onClose}>
            <X aria-hidden="true" />
          </Button>
        </div>
      </div>

      {!editable && (
        <p className="mb-4 rounded-lg bg-muted p-3 text-sm text-muted-foreground">
          Solo se pueden editar las citas programadas.
        </p>
      )}

      <form onSubmit={save} noValidate>
        <fieldset disabled={!editable || saving} className="space-y-4">
          <div className="grid gap-4 sm:grid-cols-[1fr_14rem]">
            <Field id="meetup-title" label="Título" error={errorFor('title')}>
              {(aria) => (
                <TextInput {...aria} maxLength={MEETUP_TITLE_MAX_LENGTH} value={values.title} onChange={(e) => set('title', e.target.value)} />
              )}
            </Field>
            <Field id="meetup-discipline" label="Modalidad" error={errorFor('discipline')}>
              {(aria) => (
                <select
                  {...aria}
                  className={inputClass}
                  value={values.discipline}
                  onChange={(e) => set('discipline', e.target.value as MeetupFormValues['discipline'])}
                >
                  <option value="">Sin indicar</option>
                  {disciplines.map((d) => (
                    <option key={d} value={d}>
                      {disciplineNames[`${meetup.sport}:${d}`] ?? d}
                    </option>
                  ))}
                </select>
              )}
            </Field>
          </div>

          <Field id="meetup-description" label="Descripción" error={errorFor('description')}>
            {(aria) => (
              <textarea
                {...aria}
                className={textareaClass}
                maxLength={MEETUP_DESCRIPTION_MAX_LENGTH}
                value={values.description}
                onChange={(e) => set('description', e.target.value)}
              />
            )}
          </Field>

          <div className="grid gap-4 sm:grid-cols-3">
            <Field id="meetup-date" label="Fecha" hint={`Hora de ${meetup.timezone}`} error={errorFor('startsAt')}>
              {(aria) => <TextInput {...aria} type="date" value={values.date} onChange={(e) => set('date', e.target.value)} />}
            </Field>
            <Field id="meetup-time" label="Hora">
              {(aria) => <TextInput {...aria} type="time" value={values.time} onChange={(e) => set('time', e.target.value)} />}
            </Field>
            <Field id="meetup-municipality" label="Municipio" error={errorFor('municipalityId')}>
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
          </div>

          <Field id="meetup-meeting-point" label="Punto de encuentro" error={errorFor('meetingPointName')}>
            {(aria) => (
              <TextInput
                {...aria}
                maxLength={MEETUP_MEETING_POINT_MAX_LENGTH}
                value={values.meetingPointName}
                onChange={(e) => set('meetingPointName', e.target.value)}
              />
            )}
          </Field>

          <div className="grid gap-4 sm:grid-cols-4">
            <Field id="meetup-distance" label="Distancia (km)" error={errorFor('distanceKm')}>
              {(aria) => (
                <TextInput {...aria} inputMode="decimal" value={values.distanceKm} onChange={(e) => set('distanceKm', e.target.value)} />
              )}
            </Field>
            <Field id="meetup-elevation" label="Desnivel + (m)" error={errorFor('elevationGainM')}>
              {(aria) => (
                <TextInput {...aria} inputMode="numeric" value={values.elevationGainM} onChange={(e) => set('elevationGainM', e.target.value)} />
              )}
            </Field>
            <Field id="meetup-minutes" label="Duración (min)" error={errorFor('estimatedMinutes')}>
              {(aria) => (
                <TextInput {...aria} inputMode="numeric" value={values.estimatedMinutes} onChange={(e) => set('estimatedMinutes', e.target.value)} />
              )}
            </Field>
            <Field id="meetup-level" label="Nivel" error={errorFor('level')}>
              {(aria) => (
                <select {...aria} className={inputClass} value={values.level} onChange={(e) => set('level', e.target.value as Level | '')}>
                  <option value="">Sin indicar</option>
                  {LEVELS.map((l) => (
                    <option key={l} value={l}>
                      {LEVEL_LABEL[l]}
                    </option>
                  ))}
                </select>
              )}
            </Field>
          </div>

          <div className="grid gap-4 sm:grid-cols-4">
            {hasPace(meetup.sport) && (
              <>
                <Field
                  id="meetup-pace-fast"
                  label={speed ? 'Velocidad máx. (km/h)' : 'Ritmo rápido (min/km)'}
                  hint={speed ? undefined : 'Ej. 4:30'}
                  error={errorFor('paceMinSecPerKm')}
                >
                  {(aria) => <TextInput {...aria} value={values.paceFast} onChange={(e) => set('paceFast', e.target.value)} />}
                </Field>
                <Field
                  id="meetup-pace-slow"
                  label={speed ? 'Velocidad mín. (km/h)' : 'Ritmo lento (min/km)'}
                  hint={speed ? undefined : 'Ej. 6:00'}
                  error={errorFor('paceMaxSecPerKm')}
                >
                  {(aria) => <TextInput {...aria} value={values.paceSlow} onChange={(e) => set('paceSlow', e.target.value)} />}
                </Field>
              </>
            )}
            <Field id="meetup-capacity" label="Plazas" error={errorFor('maxParticipants')}>
              {(aria) => (
                <TextInput {...aria} inputMode="numeric" value={values.maxParticipants} onChange={(e) => set('maxParticipants', e.target.value)} />
              )}
            </Field>
            <Field id="meetup-visibility" label="Visibilidad" error={errorFor('visibility')}>
              {(aria) => (
                <select
                  {...aria}
                  className={inputClass}
                  value={values.visibility}
                  onChange={(e) => set('visibility', e.target.value as Visibility)}
                >
                  {VISIBILITIES.map((v) => (
                    <option key={v} value={v}>
                      {VISIBILITY_LABEL[v]}
                    </option>
                  ))}
                </select>
              )}
            </Field>
          </div>

          <div className="grid gap-4 sm:grid-cols-3">
            {(
              [
                ['instagramUrl', 'Instagram'],
                ['facebookUrl', 'Facebook'],
                ['stravaUrl', 'Strava'],
              ] as const
            ).map(([key, label]) => (
              <Field key={key} id={`meetup-${key}`} label={label} error={errorFor(key)}>
                {(aria) => (
                  <TextInput
                    {...aria}
                    type="url"
                    placeholder="https://…"
                    maxLength={MEETUP_URL_MAX_LENGTH}
                    value={values[key]}
                    onChange={(e) => set(key, e.target.value)}
                  />
                )}
              </Field>
            ))}
          </div>

          {formError && !formError.field && (
            <p role="alert" className="text-sm font-medium text-destructive">
              {formError.message}
            </p>
          )}

          {editable && (
            <div className="flex flex-wrap justify-end gap-2">
              <Button type="button" variant="outline" disabled={!dirty} onClick={() => reset(meetup)}>
                Descartar
              </Button>
              <Button type="submit" loading={saving} disabled={!dirty}>
                Guardar
              </Button>
            </div>
          )}
        </fieldset>
      </form>

      <ConfirmDialog
        open={confirm === 'cancel'}
        onOpenChange={(open) => !open && setConfirm(null)}
        title="¿Cancelar la cita?"
        description="Se avisará a todas las personas apuntadas con el motivo."
        confirmText="Cancelar cita"
        cancelText="Volver"
        variant="destructive"
        confirmDisabled={!parseCancellationReason(reason).ok}
        onConfirm={() => void cancelMeetup()}
      >
        <Field id="meetup-cancel-reason" label="Motivo" hint="Entre 3 y 500 caracteres.">
          {(aria) => (
            <textarea
              {...aria}
              className={textareaClass}
              maxLength={MEETUP_CANCEL_REASON_MAX_LENGTH}
              value={reason}
              onChange={(e) => setReason(e.target.value)}
            />
          )}
        </Field>
      </ConfirmDialog>

      <ConfirmDialog
        open={confirm === 'reactivate'}
        onOpenChange={(open) => !open && setConfirm(null)}
        title="¿Reactivar la cita?"
        description="Vuelve a estar en pie y se avisa a las personas apuntadas."
        confirmText="Reactivar"
        cancelText="Volver"
        onConfirm={() => void reactivate()}
      />

      <ConfirmDialog
        open={confirm === 'delete'}
        onOpenChange={(open) => !open && setConfirm(null)}
        title="¿Borrar la cita?"
        description="Se borran también sus apuntados, comentarios, fotos y chat. No se puede deshacer."
        confirmText="Borrar"
        cancelText="Volver"
        variant="destructive"
        onConfirm={() => void remove()}
      />
    </Panel>
  );
}
