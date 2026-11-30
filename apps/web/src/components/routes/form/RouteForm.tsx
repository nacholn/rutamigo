'use client';

import { useEffect, useMemo, useState, type FormEvent } from 'react';
import { useRouter } from 'next/navigation';
import { FileUp, PenLine, Save } from 'lucide-react';
import { useLocale, useTranslations } from 'next-intl';
import type { RouteDetail, RouteField, RouteStats, SportSlug } from '@rutamigo/config';
import { cn, toast } from '@rutamigo/ui';
import { PageSubfooter } from '@/components/layout/ShellSlots';
import { Alert, Button } from '@/components/ui/form';
import { useAuth } from '@/contexts/AuthContext';
import { useUnsavedChanges } from '@/hooks/useUnsavedChanges';
import { privateApi } from '@/lib/api';
import { formSnapshot } from '@/lib/formSnapshot';
import {
  changedRouteBody,
  emptyRouteDraft,
  privateRoutePath,
  routeApiError,
  routeCreatePayload,
  routeDetailToDraft,
  routeRequestInit,
  routeUpdatePayload,
  validateRouteDraft,
  type GpxErrorCode,
  type RouteFormDraft,
  type RouteFormError,
  type RouteSource,
} from '@/lib/routes';
import { GpxField } from './GpxField';
import { RouteDetailsFields } from './RouteDetailsFields';
import { RouteEstimatesFields, RouteStatsFields } from './RouteStatsFields';
import { RouteFormCard, useRouteFieldErrors } from './shared';

/**
 * Create (`route` absent) or edit a route. Create: GPX first (or "Manual route" with distance
 * and elevation), then the details and per-sport estimates; POST multipart with the file or
 * JSON. Edit: the same fields, PATCH with only what changed (a new GPX replaces the track; the
 * stats are read-only while there is one). Backend `{ field, code }` / GPX codes land on their
 * field. Leaving with changes asks first.
 */
export function RouteForm({ route, idPrefix = route ? 'edit-route' : 'new-route' }: { route?: RouteDetail; idPrefix?: string }) {
  const t = useTranslations('routes');
  const locale = useLocale();
  const router = useRouter();
  const { profile } = useAuth();
  const editing = Boolean(route);

  const original = useMemo<RouteFormDraft>(() => {
    if (route) return routeDetailToDraft(route);
    const sports = (profile?.sports ?? []).slice().sort((a, b) => Number(b.isPrimary) - Number(a.isPrimary)).map((s) => s.sport as SportSlug);
    return emptyRouteDraft({ sports: sports.slice(0, 1) });
  }, [route, profile]);

  const [draft, setDraft] = useState<RouteFormDraft>(original);
  const [gpxFile, setGpxFile] = useState<File | null>(null);
  const [gpxError, setGpxError] = useState<GpxErrorCode | null>(null);
  const [errors, setErrors] = useState<RouteFormError[]>([]);
  const [saving, setSaving] = useState(false);
  const [doneSlug, setDoneSlug] = useState<string | null>(null);

  // The profile arrives after the first render: follow it while nothing was typed.
  useEffect(() => {
    setDraft((current) => (formSnapshot({ ...current, sports: [] }) === formSnapshot({ ...original, sports: [] }) ? original : current));
  }, [original]);

  const hadGpx = Boolean(route?.hasGpx);
  const fromGpx = hadGpx || Boolean(gpxFile) || (!editing && draft.source === 'gpx');
  const dirty = !doneSlug && (formSnapshot(draft) !== formSnapshot(original) || gpxFile !== null);
  useUnsavedChanges(dirty);

  useEffect(() => {
    if (doneSlug) router.replace(privateRoutePath(locale, doneSlug));
  }, [doneSlug, router, locale]);

  const error = useRouteFieldErrors(errors, { gpx: fromGpx });
  const set = (patch: Partial<RouteFormDraft>) => {
    setDraft((current) => ({ ...current, ...patch }));
    setErrors([]);
  };
  const setSource = (source: RouteSource) => {
    set({ source });
    setGpxError(null);
    if (source === 'manual') setGpxFile(null);
  };

  const focus = (field: RouteField | 'gpx') =>
    setTimeout(() => document.getElementById(`${idPrefix}-${field}`)?.focus(), 0);

  const show = (list: RouteFormError[]) => {
    const gpx = list.find((e) => e.field === 'gpx');
    if (gpx) setGpxError(gpx.code as GpxErrorCode);
    setErrors(list.filter((e) => e.field !== 'gpx'));
    const first = list[0];
    if (first) focus(first.field);
  };

  const handleFailure = (res: Parameters<typeof routeApiError>[0]) => {
    const failure = routeApiError(res);
    if (failure.kind === 'gpx') {
      setGpxError(failure.code);
      return focus('gpx');
    }
    if (failure.kind === 'field') return show([failure.error]);
    toast.error(t(`errors.${failure.key}`, { max: failure.max ?? 0 }));
  };

  const create = async () => {
    const found = validateRouteDraft(draft, { gpxFile });
    if (found.length) return show(found);
    const payload = routeCreatePayload(draft, gpxFile);
    if (!payload) return;
    setSaving(true);
    const res = await privateApi<RouteDetail>('/api/private/routes', routeRequestInit(payload, draft.source === 'gpx' ? gpxFile : null, 'POST'));
    setSaving(false);
    if (!res.ok) return handleFailure(res);
    toast.success(t('form.created'));
    setDoneSlug(res.data.slug);
  };

  const update = async (current: RouteDetail) => {
    if (!dirty) return void toast.info(t('form.noChanges'));
    const hasGpx = hadGpx || Boolean(gpxFile);
    const body = changedRouteBody(original, draft, { hasGpx });
    if (Object.keys(body).length === 0 && !gpxFile) return void toast.info(t('form.noChanges'));
    const parsed = routeUpdatePayload(body, { hasGpx });
    if (!parsed.ok) return show(parsed.errors);
    setSaving(true);
    const res = await privateApi<RouteDetail>(`/api/private/routes/${encodeURIComponent(current.id)}`, routeRequestInit(parsed.value, gpxFile, 'PATCH'));
    setSaving(false);
    if (!res.ok) return handleFailure(res);
    toast.success(t('form.saved'));
    setDoneSlug(res.data.slug);
  };

  const submit = (event: FormEvent) => {
    event.preventDefault();
    if (saving) return;
    void (route ? update(route) : create());
  };

  const stored: RouteStats | null = route && !gpxFile ? route : null;
  const props = { draft, set, error, idPrefix };
  const showGpx = editing || draft.source === 'gpx';

  return (
    <form id={idPrefix} onSubmit={submit} noValidate className="space-y-4">
      {(errors.length > 0 || gpxError) && <Alert>{t('form.fixErrors')}</Alert>}

      <RouteFormCard title={t('form.trackTitle')}>
        {!editing && (
          <div role="radiogroup" aria-label={t('form.sourceLabel')} className="grid grid-cols-2 gap-2">
            {(
              [
                ['gpx', FileUp, t('form.sourceGpx')],
                ['manual', PenLine, t('form.sourceManual')],
              ] as const
            ).map(([source, Icon, label]) => (
              <button
                key={source}
                type="button"
                role="radio"
                aria-checked={draft.source === source}
                onClick={() => setSource(source)}
                className={cn(
                  'flex min-h-12 items-center justify-center gap-2 rounded-xl border px-3 text-sm font-bold transition-colors [&_svg]:size-5',
                  draft.source === source ? 'border-primary bg-primary-soft text-foreground' : 'border-input bg-card text-muted-foreground hover:bg-muted'
                )}
              >
                <Icon aria-hidden="true" />
                {label}
              </button>
            ))}
          </div>
        )}
        {showGpx ? (
          <GpxField
            id={`${idPrefix}-gpx`}
            file={gpxFile}
            onChange={(file) => {
              setGpxFile(file);
              setErrors([]);
            }}
            error={gpxError}
            onError={setGpxError}
            currentName={route?.hasGpx ? (route.gpxOriginalName ?? t('form.gpxUnnamed')) : null}
          />
        ) : (
          <p className="text-sm text-muted-foreground">{t('form.sourceManualHint')}</p>
        )}
      </RouteFormCard>

      <RouteStatsFields {...props} fromGpx={fromGpx} stored={stored} />
      <RouteDetailsFields {...props} townOptional={fromGpx} />
      <RouteEstimatesFields {...props} stored={stored} pendingGpx={Boolean(gpxFile) || (!editing && draft.source === 'gpx')} />

      {saving && gpxFile && (
        <p role="status" className="text-sm font-semibold text-muted-foreground">
          {t('form.uploading')}
        </p>
      )}

      <PageSubfooter>
        <Button type="submit" form={idPrefix} variant="sun" loading={saving} className="w-full sm:w-auto">
          <Save aria-hidden="true" />
          {editing ? t('form.save') : t('form.create')}
        </Button>
      </PageSubfooter>
    </form>
  );
}
