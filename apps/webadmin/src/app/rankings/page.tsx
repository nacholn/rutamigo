'use client';

import { Fragment, useCallback, useEffect, useMemo, useState } from 'react';
import { ChevronDown, ChevronLeft, ChevronRight, ChevronUp, RefreshCw, SlidersHorizontal } from 'lucide-react';
import {
  RANKING_ALL_SPORTS,
  RANKING_CATEGORIES,
  RANKING_SPORT_SIGNALS,
  type AdminRankingList,
  type AdminRankingRow,
  type RankingCategory,
  type RankingRefreshResult,
  type RankingSport,
  type Sport,
} from '@rutamigo/config';
import { ConfirmDialog, toast } from '@rutamigo/ui';
import { adminApi } from '@/lib/api';
import { formatDateTime, formatRelativeDate } from '@/lib/dates';
import {
  CATEGORY_LABEL,
  RANKINGS_PAGE_SIZE,
  REFRESH_STATUS_LABEL,
  SIGNALS_OF,
  SIGNAL_LABEL,
  formatRankingPeriod,
  rankingPeriodOptions,
  rankingsQuery,
} from '@/lib/rankings';
import { RankingConfigPanel } from '@/components/RankingConfigPanel';
import { Button, Field, PageTitle, Panel, Pill, inputClass } from '@/components/ui';

const PAGE_SIZE = RANKINGS_PAGE_SIZE;

/** Monthly rankings: positions, breakdown, exclusion, manual refresh and scoring config. */
export default function RankingsPage() {
  const periods = useMemo(() => rankingPeriodOptions(new Date()), []);
  const [period, setPeriod] = useState(periods[0].value);
  const [category, setCategory] = useState<RankingCategory>('general');
  const [sport, setSport] = useState<RankingSport>(RANKING_ALL_SPORTS);
  const [offset, setOffset] = useState(0);
  const [sports, setSports] = useState<Sport[]>([]);
  const [list, setList] = useState<AdminRankingList | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [expanded, setExpanded] = useState<string | null>(null);
  const [target, setTarget] = useState<AdminRankingRow | null>(null);
  const [saving, setSaving] = useState(false);
  const [onlySelected, setOnlySelected] = useState(false);
  const [refreshing, setRefreshing] = useState(false);
  const [refreshResult, setRefreshResult] = useState<RankingRefreshResult | null>(null);
  const [showConfig, setShowConfig] = useState(false);

  useEffect(() => {
    adminApi<Sport[]>('/api/webadmin/sports').then((res) => res.ok && Array.isArray(res.data) && setSports(res.data));
  }, []);

  const load = useCallback(async () => {
    const res = await adminApi<AdminRankingList>(
      `/api/webadmin/rankings?${rankingsQuery({ period, category, sport, offset })}`
    );
    if (res.ok) {
      setList(res.data);
      setError(null);
    } else {
      setError(res.error);
    }
  }, [period, category, sport, offset]);

  useEffect(() => {
    void load();
  }, [load]);

  const changeFilter = <T,>(setter: (value: T) => void) => (value: T) => {
    setter(value);
    setOffset(0);
    setExpanded(null);
  };

  const toggleExclusion = async () => {
    if (!target) return;
    setSaving(true);
    const res = await adminApi<{ userId: string; exclude: boolean }>(`/api/webadmin/users/${target.userId}/ranking`, {
      method: 'PATCH',
      json: { exclude: !target.excluded },
    });
    setSaving(false);
    setTarget(null);
    if (!res.ok) return toast.error(res.error);
    toast.success(res.data.exclude ? `${target.name} excluido del ranking` : `${target.name} vuelve al ranking`);
    void load();
  };

  const refresh = async () => {
    setRefreshing(true);
    const res = await adminApi<RankingRefreshResult>('/api/webadmin/rankings/refresh', {
      method: 'POST',
      ...(onlySelected ? { json: { period } } : {}),
    });
    setRefreshing(false);
    if (!res.ok) return toast.error(res.error);
    setRefreshResult(res.data);
    toast.success('Rankings recalculados');
    void load();
  };

  const total = list?.total ?? 0;
  const signals = SIGNALS_OF[category];
  const sportLabel = (slug: RankingSport) =>
    slug === RANKING_ALL_SPORTS ? 'Todos' : (sports.find((s) => s.slug === slug)?.name.es ?? slug);

  return (
    <>
      <PageTitle title="Rankings" subtitle="Clasificaciones mensuales de interacción y de organización">
        <div className="flex flex-wrap items-center gap-3">
          <label className="flex items-center gap-2 text-sm">
            <input type="checkbox" checked={onlySelected} onChange={(e) => setOnlySelected(e.target.checked)} />
            Solo {formatRankingPeriod(period)}
          </label>
          <Button onClick={refresh} loading={refreshing}>
            {!refreshing && <RefreshCw aria-hidden="true" />}
            Recalcular ahora
          </Button>
          <Button variant="outline" onClick={() => setShowConfig(true)} disabled={showConfig}>
            <SlidersHorizontal aria-hidden="true" />
            Configuración de puntuación
          </Button>
        </div>
      </PageTitle>

      {refreshResult && (
        <Panel className="mb-6 p-5" role="status">
          <div className="flex items-start justify-between gap-3">
            <h2 className="font-bold">Resultado del recálculo</h2>
            <Button variant="ghost" className="h-8" onClick={() => setRefreshResult(null)}>
              Ocultar
            </Button>
          </div>
          {refreshResult.results.length === 0 ? (
            <p className="text-sm text-muted-foreground">No había meses que recalcular.</p>
          ) : (
            <ul className="mt-2 space-y-1 text-sm">
              {refreshResult.results.map((r) => (
                <li key={`${r.period}-${r.category}`}>
                  <span className="font-semibold capitalize">{formatRankingPeriod(r.period)}</span> ·{' '}
                  {CATEGORY_LABEL[r.category]} · {REFRESH_STATUS_LABEL[r.status]}
                  {r.status !== 'final' && (
                    <span className="text-muted-foreground tabular">
                      {' '}
                      · {r.rows} filas, {r.ranked} con posición, {r.removed} eliminadas
                    </span>
                  )}
                </li>
              ))}
            </ul>
          )}
        </Panel>
      )}

      {showConfig && <RankingConfigPanel onClose={() => setShowConfig(false)} />}

      <Panel className="p-5">
        <div className="grid gap-4 sm:grid-cols-3">
          <Field id="period" label="Mes">
            {(aria) => (
              <select {...aria} className={inputClass} value={period} onChange={(e) => changeFilter(setPeriod)(e.target.value)}>
                {periods.map((p) => (
                  <option key={p.value} value={p.value}>
                    {p.label}
                  </option>
                ))}
              </select>
            )}
          </Field>
          <Field id="category" label="Categoría">
            {(aria) => (
              <select
                {...aria}
                className={inputClass}
                value={category}
                onChange={(e) => changeFilter(setCategory)(e.target.value as RankingCategory)}
              >
                {RANKING_CATEGORIES.map((c) => (
                  <option key={c} value={c}>
                    {CATEGORY_LABEL[c]}
                  </option>
                ))}
              </select>
            )}
          </Field>
          <Field id="sport" label="Deporte">
            {(aria) => (
              <select
                {...aria}
                className={inputClass}
                value={sport}
                onChange={(e) => changeFilter(setSport)(e.target.value as RankingSport)}
              >
                <option value={RANKING_ALL_SPORTS}>Todos</option>
                {sports.map((s) => (
                  <option key={s.slug} value={s.slug}>
                    {s.name.es}
                  </option>
                ))}
              </select>
            )}
          </Field>
        </div>

        {list && (
          <p className="mt-4 flex flex-wrap items-center gap-2 text-sm">
            <span className="font-semibold capitalize">{formatRankingPeriod(list.period)}</span>·
            <span>
              {CATEGORY_LABEL[list.category]} · {sportLabel(list.sport)}
            </span>
            {list.isFinal ? (
              <Pill tone="neutral">Mes cerrado</Pill>
            ) : (
              <Pill tone="success">
                {list.refreshedAt
                  ? `Abierto · actualizado ${formatRelativeDate(list.refreshedAt)}`
                  : 'Abierto · sin calcular todavía'}
              </Pill>
            )}
            <span className="text-muted-foreground tabular">{total.toLocaleString('es-ES')} personas</span>
          </p>
        )}

        {error && (
          <p role="alert" className="mt-4 text-sm text-destructive">
            {error}
          </p>
        )}

        {list && list.items.length === 0 && (
          <p className="mt-6 text-sm text-muted-foreground">Nadie tiene puntos en este ranking.</p>
        )}

        {list && list.items.length > 0 && (
          <div className="mt-5 overflow-x-auto">
            <table className="w-full min-w-[48rem] text-left text-sm">
              <thead className="text-xs uppercase tracking-wide text-muted-foreground">
                <tr>
                  <th className="py-2">Pos.</th>
                  <th className="py-2">Usuario</th>
                  <th className="py-2 text-right">Puntos</th>
                  <th className="py-2">Requisitos</th>
                  <th className="py-2">Actualizado</th>
                  <th className="py-2" />
                </tr>
              </thead>
              <tbody>
                {list.items.map((row) => {
                  const open = expanded === row.userId;
                  return (
                    <Fragment key={row.userId}>
                      <tr className="border-t border-border align-top">
                        <td className="py-3 font-bold tabular">{row.rank ?? '—'}</td>
                        <td className="py-3">
                          <p className="flex flex-wrap items-center gap-1 font-semibold">
                            {row.name}
                            {row.excluded && <Pill tone="danger">Excluido</Pill>}
                            {!row.isActive && <Pill tone="neutral">Inactivo</Pill>}
                          </p>
                          <p className="text-xs text-muted-foreground">{row.email}</p>
                        </td>
                        <td className="py-3 text-right font-semibold tabular">{row.score}</td>
                        <td className="py-3">
                          <Pill tone={row.breakdown.eligible ? 'success' : 'neutral'}>
                            {row.breakdown.eligible ? 'Cumple' : 'No cumple'}
                          </Pill>
                        </td>
                        <td className="py-3 tabular">{formatDateTime(row.updatedAt)}</td>
                        <td className="py-3">
                          <div className="flex justify-end gap-2">
                            <Button
                              variant="ghost"
                              aria-expanded={open}
                              aria-controls={`breakdown-${row.userId}`}
                              aria-label={`Desglose de ${row.name}`}
                              onClick={() => setExpanded(open ? null : row.userId)}
                            >
                              {open ? <ChevronUp /> : <ChevronDown />}
                              Desglose
                            </Button>
                            <Button variant={row.excluded ? 'primary' : 'outline'} onClick={() => setTarget(row)}>
                              {row.excluded ? 'Incluir' : 'Excluir del ranking'}
                            </Button>
                          </div>
                        </td>
                      </tr>
                      {open && (
                        <tr id={`breakdown-${row.userId}`}>
                          <td />
                          <td colSpan={5} className="pb-4">
                            <table className="w-full max-w-xl text-left text-sm" aria-label={`Desglose de puntos de ${row.name}`}>
                              <thead className="text-xs uppercase tracking-wide text-muted-foreground">
                                <tr>
                                  <th className="py-1">Señal</th>
                                  <th className="py-1 text-right">Cantidad</th>
                                  <th className="py-1 text-right">Puntos</th>
                                </tr>
                              </thead>
                              <tbody>
                                {signals.map((signal) => {
                                  const onlyAll = sport !== RANKING_ALL_SPORTS && !RANKING_SPORT_SIGNALS.includes(signal);
                                  return (
                                    <tr key={signal} className="border-t border-border">
                                      <td className="py-1">
                                        {SIGNAL_LABEL[signal]}
                                        {onlyAll && <span className="text-xs text-muted-foreground"> (solo en Todos)</span>}
                                      </td>
                                      <td className="py-1 text-right tabular">{row.breakdown.counts[signal] ?? 0}</td>
                                      <td className="py-1 text-right tabular">{row.breakdown.points[signal] ?? 0}</td>
                                    </tr>
                                  );
                                })}
                                <tr className="border-t border-border font-bold">
                                  <td className="py-1">Total</td>
                                  <td />
                                  <td className="py-1 text-right tabular">{row.score}</td>
                                </tr>
                              </tbody>
                            </table>
                          </td>
                        </tr>
                      )}
                    </Fragment>
                  );
                })}
              </tbody>
            </table>
          </div>
        )}

        {total > PAGE_SIZE && (
          <div className="mt-5 flex items-center justify-between gap-3 text-sm">
            <span className="text-muted-foreground tabular">
              {offset + 1}–{Math.min(offset + PAGE_SIZE, total)} de {total}
            </span>
            <div className="flex gap-2">
              <Button
                variant="outline"
                aria-label="Página anterior"
                disabled={offset === 0}
                onClick={() => setOffset(Math.max(0, offset - PAGE_SIZE))}
              >
                <ChevronLeft />
              </Button>
              <Button
                variant="outline"
                aria-label="Página siguiente"
                disabled={offset + PAGE_SIZE >= total}
                onClick={() => setOffset(offset + PAGE_SIZE)}
              >
                <ChevronRight />
              </Button>
            </div>
          </div>
        )}
      </Panel>

      <ConfirmDialog
        open={target !== null}
        onOpenChange={(open) => !open && !saving && setTarget(null)}
        title={target?.excluded ? `¿Incluir a ${target?.name} en los rankings?` : `¿Excluir a ${target?.name} de los rankings?`}
        description={
          target?.excluded
            ? 'Volverá a tener posición desde el siguiente recálculo.'
            : 'Deja de aparecer al momento en los meses abiertos y pierde su posición en el siguiente recálculo. Los meses cerrados no cambian, pero sus insignias no se mostrarán mientras siga excluido.'
        }
        confirmText={target?.excluded ? 'Incluir' : 'Excluir'}
        cancelText="Cancelar"
        variant={target?.excluded ? 'default' : 'destructive'}
        confirmDisabled={saving}
        onConfirm={toggleExclusion}
      />
    </>
  );
}
