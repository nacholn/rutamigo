'use client';

import { useCallback, useEffect, useMemo, useState, type FormEvent } from 'react';
import { Download, X } from 'lucide-react';
import {
  LEVELS,
  MEETUP_MAX_ESTIMATED_MINUTES,
  ROUTE_LIMITS,
  ROUTE_TERRAINS,
  ROUTE_TYPES,
  SPORT_SLUGS,
  formatRouteMinutes,
  imageUrl,
  parseRoutePayload,
  type AdminRouteDetail,
  type RouteField,
} from '@rutamigo/config';
import { ConfirmDialog, SportBadge, cn, toast } from '@rutamigo/ui';
import { adminApi } from '@/lib/api';
import { formatDateTime } from '@/lib/dates';
import { LEVEL_LABEL, SPORT_LABEL } from '@/lib/groups';
import {
  ROUTE_TERRAIN_LABEL,
  ROUTE_TYPE_LABEL,
  formatKm,
  formatMeters,
  routeErrorFromDetails,
  routeFormChanges,
  routeInUse,
  routeInUseMessage,
  routeStatusOf,
  routeToForm,
  sortRouteSports,
  type RouteFormError,
  type RouteFormValues,
  type RouteManualStat,
} from '@/lib/routes';
import { Button, Field, Panel, Pill, TextInput, inputClass } from '@/components/ui';

const textareaClass = cn(inputClass, 'h-auto min-h-24 py-2');

const STAT_INPUTS: { key: RouteManualStat; label: string; step: string }[] = [
  { key: 'distanceKm', label: 'Distancia (km)', step: '0.01' },
  { key: 'elevationGainM', label: 'Desnivel positivo (m)', step: '1' },
  { key: 'elevationLossM', label: 'Desnivel negativo (m)', step: '1' },
  { key: 'maxAltitudeM', label: 'Altitud máxima (m)', step: '1' },
];

function toggle<T>(list: T[], item: T): T[] {
  return list.includes(item) ? list.filter((x) => x !== item) : [...list, item];
}

/**
 * One route in the admin panel: read-only stats, edit (only changed fields are PATCHed),
 * publish / unpublish and hard delete (409 route_in_use → offer to unpublish instead).
 * `onDirtyChange` lets the page confirm before discarding unsaved edits.
 */
export function RouteDetailPanel({
  routeId,
  onClose,
  onChanged,
  onDeleted,
  onDirtyChange,
}: {
  routeId: string;
  onClose: () => void;
  onChanged: () => void;
  onDeleted: () => void;
  onDirtyChange: (dirty: boolean) => void;
}) {
  const [route, setRoute] = useState<AdminRouteDetail | null>(null);
  const [loadError, setLoadError] = useState<string | null>(null);
  const [initial, setInitial] = useState<RouteFormValues | null>(null);
  const [values, setValues] = useState<RouteFormValues | null>(null);
  const [formError, setFormError] = useState<RouteFormError | null>(null);
  const [saving, setSaving] = useState(false);
  const [confirm, setConfirm] = useState<'publish' | 'delete' | null>(null);
  const [inUse, setInUse] = useState<{ meetups: number; series: number } | null>(null);

  const reset = useCallback((r: AdminRouteDetail) => {
    const form = routeToForm(r);
    setRoute(r);
    setInitial(form);
    setValues(form);
    setFormError(null);
  }, []);

  useEffect(() => {
    let cancelled = false;
    adminApi<AdminRouteDetail>(`/api/webadmin/routes/${encodeURIComponent(routeId)}`).then((res) => {
      if (cancelled) return;
      if (res.ok) reset(res.data);
      else setLoadError(res.error);
    });
    return () => {
      cancelled = true;
    };
  }, [routeId, reset]);

  const hasGpx = route?.hasGpx ?? false;
  const changes = useMemo(
    () => (initial && values ? routeFormChanges(initial, values, hasGpx) : {}),
    [initial, values, hasGpx]
  );
  const dirty = Object.keys(changes).length > 0;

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
  if (!route || !values || !initial) {
    return (
      <Panel className="mb-6 p-5">
        <p className="text-sm text-muted-foreground">Cargando ruta…</p>
      </Panel>
    );
  }

  const deleted = route.deletedAt !== null;
  const status = routeStatusOf(route);
  const set = <K extends keyof RouteFormValues>(key: K, value: RouteFormValues[K]) => {
    setValues((v) => (v ? { ...v, [key]: value } : v));
    if (formError?.field === key) setFormError(null);
  };
  const errorFor = (field: RouteField) => (formError?.field === field ? formError.message : undefined);
  const autoMinutes = (sport: (typeof SPORT_SLUGS)[number]) => {
    const s = route.sports.find((x) => x.sport === sport);
    return s && !s.estimateIsManual && s.estimatedMinutes ? formatRouteMinutes(s.estimatedMinutes) : null;
  };

  const save = async (e: FormEvent) => {
    e.preventDefault();
    if (!dirty) return;
    const parsed = parseRoutePayload(changes, { mode: 'update', hasGpx });
    if (!parsed.ok) return setFormError(routeErrorFromDetails(parsed, 'Revisa los datos.'));
    setSaving(true);
    const res = await adminApi<AdminRouteDetail>(`/api/webadmin/routes/${route.id}`, { method: 'PATCH', json: changes });
    setSaving(false);
    if (!res.ok) return setFormError(routeErrorFromDetails(res.details, res.error));
    reset(res.data);
    toast.success('Cambios guardados');
    onChanged();
  };

  const setPublished = async (isPublished: boolean) => {
    setSaving(true);
    const res = await adminApi<AdminRouteDetail>(`/api/webadmin/routes/${route.id}`, {
      method: 'PATCH',
      json: { isPublished },
    });
    setSaving(false);
    if (!res.ok) return toast.error(res.error);
    // Keep any unsaved edits: only the route (status, dates) is refreshed.
    setRoute(res.data);
    setInUse(null);
    toast.success(isPublished ? 'Ruta publicada' : 'Ruta despublicada');
    onChanged();
  };

  const remove = async () => {
    setSaving(true);
    const res = await adminApi<{ id: string; deleted: true }>(`/api/webadmin/routes/${route.id}`, { method: 'DELETE' });
    setSaving(false);
    if (res.ok) {
      toast.success(`Ruta «${route.title}» borrada`);
      onDeleted();
      return;
    }
    const refs = res.status === 409 ? routeInUse(res.details) : null;
    if (refs) setInUse(refs);
    else toast.error(res.error);
  };

  const preview = route.mapImagePathBase ?? route.mainImagePathBase;
  const stats: [string, string][] = [
    ['Distancia', formatKm(route.distanceKm)],
    ['Desnivel +', formatMeters(route.elevationGainM)],
    ['Desnivel −', formatMeters(route.elevationLossM)],
    ['Altitud máx.', formatMeters(route.maxAltitudeM)],
    ['Altitud mín.', formatMeters(route.minAltitudeM)],
    ['Circular', route.routeType === 'circular' ? 'Sí' : 'No'],
    ['Puntos del GPX', route.pointsCount != null ? String(route.pointsCount) : '—'],
  ];

  return (
    <Panel className="mb-6 p-5">
      <div className="mb-4 flex flex-wrap items-start justify-between gap-3">
        <div className="min-w-0">
          <h2 className="text-xl font-extrabold">{route.title}</h2>
          <p className="text-sm text-muted-foreground">
            <span className="font-mono">{route.slug}</span> · {route.municipality.name} ({route.municipality.provinceName}) ·
            autor: {route.createdBy?.name ?? 'cuenta borrada'} · actualizada {formatDateTime(route.updatedAt)}
          </p>
          <div className="mt-2 flex flex-wrap items-center gap-2">
            <Pill tone={status.tone}>{status.label}</Pill>
            <span className="text-xs text-muted-foreground">
              {route.meetupsCount} citas · {route.groupsCount} grupos
            </span>
          </div>
        </div>
        <div className="flex flex-wrap gap-2">
          {!deleted && (
            <Button variant={route.isPublished ? 'outline' : 'primary'} disabled={saving} onClick={() => setConfirm('publish')}>
              {route.isPublished ? 'Despublicar' : 'Publicar'}
            </Button>
          )}
          <Button variant="danger" disabled={saving} onClick={() => setConfirm('delete')}>
            Borrar
          </Button>
          <Button variant="ghost" aria-label="Cerrar ruta" onClick={onClose}>
            <X aria-hidden="true" />
          </Button>
        </div>
      </div>

      {inUse && (
        <div role="alert" className="mb-4 flex flex-wrap items-center justify-between gap-3 rounded-lg bg-accent-soft p-3 text-sm">
          <p>{routeInUseMessage(inUse)}</p>
          {route.isPublished && !deleted && (
            <Button loading={saving} onClick={() => setPublished(false)}>
              Despublicar
            </Button>
          )}
        </div>
      )}

      <div className="grid gap-5 lg:grid-cols-[18rem_1fr]">
        <div className="space-y-3">
          {preview ? (
            /* eslint-disable-next-line @next/next/no-img-element -- pre-resized upload */
            <img src={imageUrl(preview, 'small')} alt="Mapa de la ruta" className="aspect-[1200/630] w-full rounded-lg bg-muted object-cover" />
          ) : (
            <div aria-hidden="true" className="aspect-[1200/630] w-full rounded-lg bg-muted" />
          )}
          <dl className="grid grid-cols-2 gap-x-3 gap-y-1 text-sm">
            {stats.map(([label, value]) => (
              <div key={label} className="contents">
                <dt className="text-muted-foreground">{label}</dt>
                <dd className="tabular">{value}</dd>
              </div>
            ))}
            <dt className="text-muted-foreground">GPX</dt>
            <dd>
              {route.gpxUrl ? (
                <a
                  href={route.gpxUrl}
                  download={route.gpxOriginalName ?? true}
                  className="inline-flex items-center gap-1 font-semibold text-primary hover:underline"
                >
                  <Download className="size-4" aria-hidden="true" />
                  Sí, descargar
                </a>
              ) : (
                'No'
              )}
            </dd>
          </dl>
          <div className="flex flex-wrap gap-1">
            {route.sports.map((s) => (
              <SportBadge key={s.sport} sport={s.sport}>
                {SPORT_LABEL[s.sport]}
                {s.estimatedMinutes ? ` · ${formatRouteMinutes(s.estimatedMinutes)}` : ''}
              </SportBadge>
            ))}
          </div>
        </div>

        {deleted ? (
          <p className="text-sm text-muted-foreground">
            Ruta borrada el {formatDateTime(route.deletedAt)}: ya no se puede editar ni publicar.
          </p>
        ) : (
          <form onSubmit={save} noValidate className="space-y-4">
            <Field id="route-title" label="Título" error={errorFor('title')}>
              {(aria) => (
                <TextInput {...aria} maxLength={ROUTE_LIMITS.titleMax} value={values.title} onChange={(e) => set('title', e.target.value)} />
              )}
            </Field>
            <Field id="route-description" label="Descripción" error={errorFor('description')}>
              {(aria) => (
                <textarea
                  {...aria}
                  className={textareaClass}
                  maxLength={ROUTE_LIMITS.descriptionMax}
                  value={values.description}
                  onChange={(e) => set('description', e.target.value)}
                />
              )}
            </Field>
            <div className="grid gap-4 sm:grid-cols-3">
              <Field id="route-difficulty" label="Dificultad" error={errorFor('difficulty')}>
                {(aria) => (
                  <select
                    {...aria}
                    className={inputClass}
                    value={values.difficulty}
                    onChange={(e) => set('difficulty', e.target.value as RouteFormValues['difficulty'])}
                  >
                    <option value="">Sin indicar</option>
                    {LEVELS.map((l) => (
                      <option key={l} value={l}>
                        {LEVEL_LABEL[l]}
                      </option>
                    ))}
                  </select>
                )}
              </Field>
              <Field id="route-type" label="Tipo de ruta" error={errorFor('routeType')}>
                {(aria) => (
                  <select
                    {...aria}
                    className={inputClass}
                    value={values.routeType}
                    onChange={(e) => set('routeType', e.target.value as RouteFormValues['routeType'])}
                  >
                    <option value="">Sin indicar</option>
                    {ROUTE_TYPES.map((t) => (
                      <option key={t} value={t}>
                        {ROUTE_TYPE_LABEL[t]}
                      </option>
                    ))}
                  </select>
                )}
              </Field>
              <Field id="route-url" label="Enlace externo" error={errorFor('url')}>
                {(aria) => (
                  <TextInput
                    {...aria}
                    type="url"
                    placeholder="https://…"
                    maxLength={ROUTE_LIMITS.urlMax}
                    value={values.url}
                    onChange={(e) => set('url', e.target.value)}
                  />
                )}
              </Field>
            </div>

            <fieldset className="space-y-2">
              <legend className="text-sm font-semibold">Terreno</legend>
              <div className="flex flex-wrap gap-3">
                {ROUTE_TERRAINS.map((t) => (
                  <label key={t} className="flex items-center gap-2 text-sm">
                    <input
                      type="checkbox"
                      className="size-4 accent-primary"
                      checked={values.terrain.includes(t)}
                      onChange={() => set('terrain', toggle(values.terrain, t))}
                    />
                    {ROUTE_TERRAIN_LABEL[t]}
                  </label>
                ))}
              </div>
              {errorFor('terrain') && (
                <p role="alert" className="text-xs font-medium text-destructive">
                  {errorFor('terrain')}
                </p>
              )}
            </fieldset>

            <fieldset className="space-y-3" aria-describedby={errorFor('sports') ? 'route-sports-error' : undefined}>
              <legend className="text-sm font-semibold">Deportes y tiempo estimado</legend>
              <div className="flex flex-wrap gap-3">
                {SPORT_SLUGS.map((sport) => (
                  <label key={sport} className="flex items-center gap-2 text-sm">
                    <input
                      type="checkbox"
                      className="size-4 accent-primary"
                      checked={values.sports.includes(sport)}
                      onChange={() => set('sports', sortRouteSports(toggle(values.sports, sport)))}
                    />
                    {SPORT_LABEL[sport]}
                  </label>
                ))}
              </div>
              {errorFor('sports') && (
                <p id="route-sports-error" role="alert" className="text-xs font-medium text-destructive">
                  {errorFor('sports')}
                </p>
              )}
              {values.sports.length > 0 && (
                <div className="grid gap-3 sm:grid-cols-2">
                  {values.sports.map((sport) => {
                    const auto = autoMinutes(sport);
                    return (
                      <Field
                        key={sport}
                        id={`route-minutes-${sport}`}
                        label={`Minutos (${SPORT_LABEL[sport]})`}
                        hint={auto ? `Vacío = automático (${auto})` : 'Vacío = automático'}
                      >
                        {(aria) => (
                          <TextInput
                            {...aria}
                            type="number"
                            inputMode="numeric"
                            min={1}
                            max={MEETUP_MAX_ESTIMATED_MINUTES}
                            value={values.estimatedMinutes[sport] ?? ''}
                            onChange={(e) => set('estimatedMinutes', { ...values.estimatedMinutes, [sport]: e.target.value })}
                          />
                        )}
                      </Field>
                    );
                  })}
                </div>
              )}
              {errorFor('estimatedMinutes') && (
                <p role="alert" className="text-xs font-medium text-destructive">
                  {errorFor('estimatedMinutes')}
                </p>
              )}
            </fieldset>

            {hasGpx ? (
              <p className="text-sm text-muted-foreground">
                Esta ruta tiene GPX: la distancia, el desnivel y las altitudes salen del archivo y no se editan.
              </p>
            ) : (
              <fieldset className="space-y-2">
                <legend className="text-sm font-semibold">Estadísticas (ruta manual)</legend>
                <div className="grid gap-4 sm:grid-cols-4">
                  {STAT_INPUTS.map(({ key, label, step }) => (
                    <Field key={key} id={`route-${key}`} label={label} error={errorFor(key)}>
                      {(aria) => (
                        <TextInput
                          {...aria}
                          type="number"
                          step={step}
                          value={values[key]}
                          onChange={(e) => set(key, e.target.value)}
                        />
                      )}
                    </Field>
                  ))}
                </div>
              </fieldset>
            )}

            {formError && !formError.field && (
              <p role="alert" className="text-sm text-destructive">
                {formError.message}
              </p>
            )}
            <div className="flex flex-wrap gap-2">
              <Button type="submit" loading={saving} disabled={!dirty}>
                Guardar cambios
              </Button>
              <Button type="button" variant="outline" disabled={!dirty || saving} onClick={() => reset(route)}>
                Deshacer cambios
              </Button>
            </div>
          </form>
        )}
      </div>

      <ConfirmDialog
        open={confirm === 'publish'}
        onOpenChange={(open) => !open && setConfirm(null)}
        title={route.isPublished ? `¿Despublicar «${route.title}»?` : `¿Publicar «${route.title}»?`}
        description={
          route.isPublished
            ? 'Dejará de verse en búsquedas y fichas públicas y no se podrá elegir para nuevas citas. Su autor y los gestores de sus grupos la siguen viendo.'
            : 'Volverá a ser visible para todo el mundo y se podrá elegir en las citas.'
        }
        confirmText={route.isPublished ? 'Despublicar' : 'Publicar'}
        cancelText="Cancelar"
        confirmDisabled={saving}
        onConfirm={() => void setPublished(!route.isPublished)}
      />
      <ConfirmDialog
        open={confirm === 'delete'}
        onOpenChange={(open) => !open && setConfirm(null)}
        title={`¿Borrar «${route.title}»?`}
        description="Se borran la ruta, su GPX, su mapa y sus fotos. No se puede deshacer. Si alguna cita o serie la usa, no se borrará."
        confirmText="Borrar"
        cancelText="Cancelar"
        variant="destructive"
        confirmDisabled={saving}
        onConfirm={() => void remove()}
      />
    </Panel>
  );
}
