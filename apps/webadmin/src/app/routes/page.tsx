'use client';

import { useCallback, useEffect, useState } from 'react';
import Link from 'next/link';
import { ChevronLeft, ChevronRight, FileUp } from 'lucide-react';
import { imageUrl, type AdminRoute, type AdminRouteStatus, type PaginatedData } from '@rutamigo/config';
import { ConfirmDialog, SportBadge } from '@rutamigo/ui';
import { adminApi } from '@/lib/api';
import { formatRelativeDate } from '@/lib/dates';
import { SPORT_LABEL } from '@/lib/groups';
import { ROUTES_PAGE_SIZE, ROUTE_STATUS_LABEL, formatKm, formatMeters, routeStatusOf, routesQuery } from '@/lib/routes';
import { RouteDetailPanel } from '@/components/RouteDetailPanel';
import { Button, Field, PageTitle, Panel, Pill, TextInput, inputClass } from '@/components/ui';

/** Routes moderation: search, filter by state, edit, publish / unpublish, delete. */
export default function RoutesPage() {
  const [search, setSearch] = useState('');
  const [status, setStatus] = useState<AdminRouteStatus>('all');
  const [offset, setOffset] = useState(0);
  const [page, setPage] = useState<PaginatedData<AdminRoute> | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [openId, setOpenId] = useState<string | null>(null);
  const [dirty, setDirty] = useState(false);
  /** Where to go once the admin confirms discarding unsaved edits (null = close the panel). */
  const [pending, setPending] = useState<{ next: string | null } | null>(null);

  const load = useCallback(async () => {
    const res = await adminApi<PaginatedData<AdminRoute>>(`/api/webadmin/routes?${routesQuery({ search, status, offset })}`);
    if (res.ok) {
      setPage(res.data);
      setError(null);
    } else {
      setError(res.error);
    }
  }, [search, status, offset]);

  useEffect(() => {
    const timer = setTimeout(load, 250);
    return () => clearTimeout(timer);
  }, [load]);

  /** Opens another route or closes the panel, asking first when there are unsaved edits. */
  const requestOpen = (next: string | null) => {
    if (next === openId) return;
    if (dirty) setPending({ next });
    else setOpenId(next);
  };

  const total = page?.total ?? 0;

  return (
    <>
      <PageTitle title="Rutas" subtitle={page ? `${total.toLocaleString('es-ES')} rutas` : undefined}>
        <Link
          href="/routes/import"
          className="inline-flex h-10 items-center gap-2 rounded-lg border border-border px-4 text-sm font-semibold hover:bg-secondary [&_svg]:size-4"
        >
          <FileUp aria-hidden="true" />
          Importar
        </Link>
      </PageTitle>

      {openId && (
        <RouteDetailPanel
          key={openId}
          routeId={openId}
          onClose={() => requestOpen(null)}
          onChanged={() => void load()}
          onDeleted={() => {
            setDirty(false);
            setOpenId(null);
            void load();
          }}
          onDirtyChange={setDirty}
        />
      )}

      <Panel className="p-5">
        <div className="grid gap-4 sm:grid-cols-[1fr_12rem]">
          <Field id="search" label="Buscar">
            {(aria) => (
              <TextInput
                {...aria}
                type="search"
                placeholder="Título o slug"
                value={search}
                onChange={(e) => {
                  setSearch(e.target.value);
                  setOffset(0);
                }}
              />
            )}
          </Field>
          <Field id="status" label="Estado">
            {(aria) => (
              <select
                {...aria}
                className={inputClass}
                value={status}
                onChange={(e) => {
                  setStatus(e.target.value as AdminRouteStatus);
                  setOffset(0);
                }}
              >
                {Object.entries(ROUTE_STATUS_LABEL).map(([value, label]) => (
                  <option key={value} value={value}>
                    {label}
                  </option>
                ))}
              </select>
            )}
          </Field>
        </div>

        {error && (
          <p role="alert" className="mt-4 text-sm text-destructive">
            {error}
          </p>
        )}

        {page && page.items.length === 0 && <p className="mt-6 text-sm text-muted-foreground">Ninguna ruta coincide.</p>}

        {page && page.items.length > 0 && (
          <div className="mt-5 overflow-x-auto">
            <table className="w-full min-w-[68rem] text-left text-sm">
              <thead className="text-xs uppercase tracking-wide text-muted-foreground">
                <tr>
                  <th className="py-2">Ruta</th>
                  <th className="py-2">Municipio</th>
                  <th className="py-2 text-right">Distancia</th>
                  <th className="py-2 text-right">Desnivel +</th>
                  <th className="py-2">Deportes</th>
                  <th className="py-2">Autor</th>
                  <th className="py-2 text-right">Citas / grupos</th>
                  <th className="py-2">Estado</th>
                  <th className="py-2">Actualizada</th>
                  <th className="py-2" />
                </tr>
              </thead>
              <tbody>
                {page.items.map((r) => {
                  const state = routeStatusOf(r);
                  return (
                    <tr key={r.id} className="border-t border-border align-top">
                      <td className="py-3">
                        <div className="flex items-start gap-3">
                          {r.mainImagePathBase ? (
                            /* eslint-disable-next-line @next/next/no-img-element -- pre-resized upload */
                            <img
                              src={imageUrl(r.mainImagePathBase, 'thumb')}
                              alt=""
                              loading="lazy"
                              className="h-10 w-16 shrink-0 rounded-lg bg-muted object-cover"
                            />
                          ) : (
                            <span aria-hidden="true" className="h-10 w-16 shrink-0 rounded-lg bg-muted" />
                          )}
                          <div>
                            <p className="font-semibold">{r.title}</p>
                            <p className="font-mono text-xs text-muted-foreground">{r.slug}</p>
                          </div>
                        </div>
                      </td>
                      <td className="py-3">
                        {r.municipality.name}
                        <span className="block text-xs text-muted-foreground">{r.municipality.provinceName}</span>
                      </td>
                      <td className="py-3 text-right tabular">{formatKm(r.distanceKm)}</td>
                      <td className="py-3 text-right tabular">{formatMeters(r.elevationGainM)}</td>
                      <td className="py-3">
                        <div className="flex flex-wrap gap-1">
                          {r.sports.map((s) => (
                            <SportBadge key={s.sport} sport={s.sport}>
                              {SPORT_LABEL[s.sport]}
                            </SportBadge>
                          ))}
                        </div>
                      </td>
                      <td className="py-3">{r.createdBy?.name ?? '—'}</td>
                      <td className="py-3 text-right tabular">
                        {r.meetupsCount} / {r.groupsCount}
                      </td>
                      <td className="py-3">
                        <div className="flex flex-wrap gap-1">
                          <Pill tone={state.tone}>{state.label}</Pill>
                          {r.hasGpx && <Pill tone="primary">GPX</Pill>}
                        </div>
                      </td>
                      <td className="py-3 text-xs text-muted-foreground">{formatRelativeDate(r.updatedAt)}</td>
                      <td className="py-3">
                        <div className="flex justify-end">
                          <Button variant="outline" aria-label={`Abrir ${r.title}`} onClick={() => requestOpen(r.id)}>
                            Abrir
                          </Button>
                        </div>
                      </td>
                    </tr>
                  );
                })}
              </tbody>
            </table>
          </div>
        )}

        {total > ROUTES_PAGE_SIZE && (
          <div className="mt-5 flex items-center justify-between gap-3 text-sm">
            <span className="text-muted-foreground tabular">
              {offset + 1}–{Math.min(offset + ROUTES_PAGE_SIZE, total)} de {total}
            </span>
            <div className="flex gap-2">
              <Button
                variant="outline"
                aria-label="Página anterior"
                disabled={offset === 0}
                onClick={() => setOffset(Math.max(0, offset - ROUTES_PAGE_SIZE))}
              >
                <ChevronLeft />
              </Button>
              <Button
                variant="outline"
                aria-label="Página siguiente"
                disabled={offset + ROUTES_PAGE_SIZE >= total}
                onClick={() => setOffset(offset + ROUTES_PAGE_SIZE)}
              >
                <ChevronRight />
              </Button>
            </div>
          </div>
        )}
      </Panel>

      <ConfirmDialog
        open={pending !== null}
        onOpenChange={(open) => !open && setPending(null)}
        title="¿Descartar los cambios?"
        description="Hay cambios sin guardar en esta ruta. Si sigues, se perderán."
        confirmText="Descartar"
        cancelText="Seguir editando"
        variant="destructive"
        onConfirm={() => {
          const next = pending?.next ?? null;
          setPending(null);
          setDirty(false);
          setOpenId(next);
        }}
      />
    </>
  );
}
