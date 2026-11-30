'use client';

import { useEffect, useMemo, useState } from 'react';
import { RotateCcw, X } from 'lucide-react';
import type { RankingConfig, RankingConfigError, RankingSignal } from '@rutamigo/config';
import { ConfirmDialog, cn, toast } from '@rutamigo/ui';
import { adminApi } from '@/lib/api';
import { formatDateTime } from '@/lib/dates';
import {
  CATEGORY_LABEL,
  CONFIG_FIELDS,
  ELIGIBILITY_LABEL,
  SIGNALS_OF,
  SIGNAL_LABEL,
  buildConfigPatch,
  configToDraft,
  configValue,
  isConfigDirty,
  rankingConfigErrorMessage,
  valueToText,
  type ConfigDraft,
  type ConfigField,
} from '@/lib/rankings';
import { Button, Panel, inputClass } from '@/components/ui';

interface ConfigState {
  config: RankingConfig;
  defaults: RankingConfig;
  updatedAt: string | null;
}

const fieldOf = (path: string) => CONFIG_FIELDS.find((field) => field.path === path)!;
const inputId = (path: string) => `cfg-${path.replace(/\./g, '-')}`;

/** Scoring config of the rankings (GET/PATCH /api/webadmin/rankings/config). */
export function RankingConfigPanel({ onClose }: { onClose: () => void }) {
  const [state, setState] = useState<ConfigState | null>(null);
  const [draft, setDraft] = useState<ConfigDraft>({});
  const [errors, setErrors] = useState<Record<string, string>>({});
  const [formError, setFormError] = useState<string | null>(null);
  const [loadError, setLoadError] = useState<string | null>(null);
  const [saving, setSaving] = useState(false);
  const [confirmClose, setConfirmClose] = useState(false);

  useEffect(() => {
    adminApi<ConfigState>('/api/webadmin/rankings/config').then((res) => {
      if (!res.ok) return setLoadError(res.error);
      setState(res.data);
      setDraft(configToDraft(res.data.config));
    });
  }, []);

  const dirty = useMemo(() => (state ? isConfigDirty(draft, state.config) : false), [draft, state]);

  useEffect(() => {
    if (!dirty) return;
    const warn = (event: BeforeUnloadEvent) => {
      event.preventDefault();
      event.returnValue = '';
    };
    window.addEventListener('beforeunload', warn);
    return () => window.removeEventListener('beforeunload', warn);
  }, [dirty]);

  const setValue = (path: string, value: string) => {
    setDraft((current) => ({ ...current, [path]: value }));
    setErrors((current) => {
      if (!(path in current)) return current;
      const next = { ...current };
      delete next[path];
      return next;
    });
  };

  const close = () => (dirty ? setConfirmClose(true) : onClose());

  const save = async () => {
    if (!state) return;
    setFormError(null);
    const { patch, errors: found } = buildConfigPatch(draft, state.config);
    setErrors(found);
    if (Object.keys(found).length > 0) return;
    if (!patch) return toast.info('No hay cambios que guardar');
    setSaving(true);
    const res = await adminApi<ConfigState>('/api/webadmin/rankings/config', { method: 'PATCH', json: patch });
    setSaving(false);
    if (!res.ok) {
      const details = res.details as { field?: string; code?: RankingConfigError['code'] } | undefined;
      if (details?.field && details.code && CONFIG_FIELDS.some((f) => f.path === details.field)) {
        setErrors({ [details.field]: rankingConfigErrorMessage(details.field, details.code) });
      } else {
        setFormError(res.error);
      }
      return;
    }
    setState(res.data);
    setDraft(configToDraft(res.data.config));
    toast.success('Configuración guardada: se aplicará en el siguiente recálculo');
  };

  const input = (field: ConfigField, label: string) => {
    if (!state) return null;
    const error = errors[field.path];
    const def = configValue(state.defaults, field);
    const isDefault = (draft[field.path] ?? '').trim() === valueToText(def);
    const id = inputId(field.path);
    return (
      <div className="space-y-1">
        <div className="flex items-center gap-1">
          <input
            id={id}
            aria-label={label}
            inputMode="numeric"
            placeholder={field.prop === 'cap' ? 'Sin tope' : undefined}
            className={cn(inputClass, 'w-24 tabular')}
            value={draft[field.path] ?? ''}
            aria-invalid={error ? true : undefined}
            aria-describedby={error ? `${id}-error` : `${id}-default`}
            onChange={(e) => setValue(field.path, e.target.value)}
          />
          <Button
            variant="ghost"
            className="h-8 px-2"
            aria-label={`Restablecer ${label}`}
            title="Restablecer al valor por defecto"
            disabled={isDefault}
            onClick={() => setValue(field.path, valueToText(def))}
          >
            <RotateCcw />
          </Button>
        </div>
        <p id={`${id}-default`} className="text-xs text-muted-foreground">
          Por defecto: {def === null ? 'sin tope' : def}
        </p>
        {error && (
          <p id={`${id}-error`} role="alert" className="text-xs font-medium text-destructive">
            {error}
          </p>
        )}
      </div>
    );
  };

  return (
    <Panel className="mb-6 p-5">
      <div className="mb-2 flex flex-wrap items-start justify-between gap-3">
        <div>
          <h2 className="text-xl font-extrabold">Configuración de puntuación</h2>
          <p className="text-sm text-muted-foreground">
            Puntos de una señal = mín(cantidad, tope) × peso. Los cambios se aplican en el siguiente recálculo (cada
            hora o con «Recalcular ahora») y nunca a los meses cerrados.
          </p>
          {state?.updatedAt && (
            <p className="text-xs text-muted-foreground">Última modificación: {formatDateTime(state.updatedAt)}</p>
          )}
        </div>
        <Button variant="ghost" aria-label="Cerrar configuración" onClick={close}>
          <X />
        </Button>
      </div>

      {loadError && (
        <p role="alert" className="text-sm text-destructive">
          {loadError}
        </p>
      )}
      {!state && !loadError && <p className="text-sm text-muted-foreground">Cargando…</p>}

      {state && (
        <>
          {(['general', 'organizers'] as const).map((section) => (
            <section key={section} className="mt-5">
              <h3 className="mb-2 font-bold">{CATEGORY_LABEL[section]}</h3>
              <div className="overflow-x-auto">
                <table className="w-full min-w-[36rem] text-left text-sm">
                  <thead className="text-xs uppercase tracking-wide text-muted-foreground">
                    <tr>
                      <th className="py-2">Señal</th>
                      <th className="py-2">Peso (puntos)</th>
                      <th className="py-2">Tope (al mes)</th>
                    </tr>
                  </thead>
                  <tbody>
                    {SIGNALS_OF[section].map((signal: RankingSignal) => (
                      <tr key={signal} className="border-t border-border align-top">
                        <td className="py-3 font-semibold">{SIGNAL_LABEL[signal]}</td>
                        <td className="py-3">{input(fieldOf(`${section}.${signal}.weight`), `Peso · ${SIGNAL_LABEL[signal]}`)}</td>
                        <td className="py-3">{input(fieldOf(`${section}.${signal}.cap`), `Tope · ${SIGNAL_LABEL[signal]}`)}</td>
                      </tr>
                    ))}
                  </tbody>
                </table>
              </div>
            </section>
          ))}

          <section className="mt-5">
            <h3 className="mb-2 font-bold">Requisitos para tener posición</h3>
            <div className="flex flex-wrap gap-6">
              {(['minMeetups', 'minActiveDays'] as const).map((key) => (
                <div key={key}>
                  <p className="mb-1 text-sm font-semibold">{ELIGIBILITY_LABEL[key]}</p>
                  {input(fieldOf(`eligibility.${key}`), ELIGIBILITY_LABEL[key])}
                </div>
              ))}
            </div>
          </section>

          {formError && (
            <p role="alert" className="mt-4 text-sm text-destructive">
              {formError}
            </p>
          )}

          <div className="mt-5 flex flex-wrap items-center gap-3">
            <Button onClick={save} loading={saving} disabled={!dirty}>
              Guardar configuración
            </Button>
            <Button variant="outline" onClick={close}>
              Cerrar
            </Button>
            {dirty && <span className="text-sm text-muted-foreground">Hay cambios sin guardar</span>}
          </div>
        </>
      )}

      <ConfirmDialog
        open={confirmClose}
        onOpenChange={setConfirmClose}
        title="¿Descartar los cambios?"
        description="Hay cambios en la configuración de puntuación que no se han guardado."
        confirmText="Descartar"
        cancelText="Seguir editando"
        variant="destructive"
        onConfirm={() => {
          setConfirmClose(false);
          onClose();
        }}
      />
    </Panel>
  );
}
