'use client';

import { useCallback, useEffect, useState } from 'react';
import { ChevronLeft, ChevronRight } from 'lucide-react';
import {
  ADMIN_MEETUP_WHEN,
  MEETUP_STATUSES,
  SPORT_SLUGS,
  type AdminMeetup,
  type AdminMeetupWhen,
  type MeetupStatus,
  type PaginatedData,
  type SportSlug,
} from '@rutamigo/config';
import { ConfirmDialog, SportBadge } from '@rutamigo/ui';
import { adminApi } from '@/lib/api';
import { SPORT_LABEL } from '@/lib/groups';
import {
  ADMIN_MEETUPS_PAGE_SIZE,
  MEETUP_STATUS_LABEL,
  MEETUP_WHEN_LABEL,
  formatMeetupDate,
  meetupStatusOf,
  meetupsQuery,
  seatsLabel,
} from '@/lib/meetups';
import { MeetupDetailPanel } from '@/components/MeetupDetailPanel';
import { Button, Field, PageTitle, Panel, Pill, TextInput, inputClass } from '@/components/ui';

/** Meetups moderation: search, filter, edit, cancel / reactivate, delete. */
export default function MeetupsPage() {
  const [search, setSearch] = useState('');
  const [sport, setSport] = useState<SportSlug | ''>('');
  const [status, setStatus] = useState<MeetupStatus | ''>('');
  const [when, setWhen] = useState<AdminMeetupWhen>('upcoming');
  const [offset, setOffset] = useState(0);
  const [page, setPage] = useState<PaginatedData<AdminMeetup> | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [openId, setOpenId] = useState<string | null>(null);
  const [dirty, setDirty] = useState(false);
  /** Where to go once the admin confirms discarding unsaved edits (null = close the panel). */
  const [pending, setPending] = useState<{ next: string | null } | null>(null);

  const load = useCallback(async () => {
    const res = await adminApi<PaginatedData<AdminMeetup>>(
      `/api/webadmin/meetups?${meetupsQuery({ search, sport, status, when, offset })}`
    );
    if (res.ok) {
      setPage(res.data);
      setError(null);
    } else {
      setError(res.error);
    }
  }, [search, sport, status, when, offset]);

  useEffect(() => {
    const timer = setTimeout(load, 250);
    return () => clearTimeout(timer);
  }, [load]);

  const requestOpen = (next: string | null) => {
    if (next === openId) return;
    if (dirty) setPending({ next });
    else setOpenId(next);
  };

  /** Any filter change goes back to the first page. */
  const filter =
    <T,>(setter: (value: T) => void) =>
    (value: T) => {
      setter(value);
      setOffset(0);
    };

  const total = page?.total ?? 0;

  return (
    <>
      <PageTitle title="Citas" subtitle={page ? `${total.toLocaleString('es-ES')} citas` : undefined} />

      {openId && (
        <MeetupDetailPanel
          key={openId}
          meetupId={openId}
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
        <div className="grid gap-4 sm:grid-cols-2 lg:grid-cols-[1fr_10rem_10rem_10rem]">
          <Field id="search" label="Buscar">
            {(aria) => (
              <TextInput
                {...aria}
                type="search"
                placeholder="Título, slug o grupo"
                value={search}
                onChange={(e) => filter(setSearch)(e.target.value)}
              />
            )}
          </Field>
          <Field id="when" label="Fecha">
            {(aria) => (
              <select {...aria} className={inputClass} value={when} onChange={(e) => filter(setWhen)(e.target.value as AdminMeetupWhen)}>
                {ADMIN_MEETUP_WHEN.map((w) => (
                  <option key={w} value={w}>
                    {MEETUP_WHEN_LABEL[w]}
                  </option>
                ))}
              </select>
            )}
          </Field>
          <Field id="sport" label="Deporte">
            {(aria) => (
              <select {...aria} className={inputClass} value={sport} onChange={(e) => filter(setSport)(e.target.value as SportSlug | '')}>
                <option value="">Todos</option>
                {SPORT_SLUGS.map((s) => (
                  <option key={s} value={s}>
                    {SPORT_LABEL[s]}
                  </option>
                ))}
              </select>
            )}
          </Field>
          <Field id="status" label="Estado">
            {(aria) => (
              <select
                {...aria}
                className={inputClass}
                value={status}
                onChange={(e) => filter(setStatus)(e.target.value as MeetupStatus | '')}
              >
                <option value="">Todos</option>
                {MEETUP_STATUSES.map((s) => (
                  <option key={s} value={s}>
                    {MEETUP_STATUS_LABEL[s]}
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

        {page && page.items.length === 0 && <p className="mt-6 text-sm text-muted-foreground">Ninguna cita coincide.</p>}

        {page && page.items.length > 0 && (
          <div className="mt-5 overflow-x-auto">
            <table className="w-full min-w-[52rem] text-left text-sm [&_td]:pr-3 [&_th]:pr-3">
              <thead className="text-xs uppercase tracking-wide text-muted-foreground">
                <tr>
                  <th className="py-2">Cita</th>
                  <th className="py-2">Fecha</th>
                  <th className="py-2">Grupo</th>
                  <th className="py-2 text-right">Plazas</th>
                  <th className="py-2">Estado</th>
                  <th className="w-px py-2 !pr-0">
                    <span className="sr-only">Acciones</span>
                  </th>
                </tr>
              </thead>
              <tbody>
                {page.items.map((m) => {
                  const state = meetupStatusOf(m.status);
                  return (
                    <tr key={m.id} className="border-t border-border align-top">
                      <td className="py-3">
                        <p className="font-semibold">{m.title}</p>
                        <div className="mt-1 flex flex-wrap items-center gap-1.5 text-xs text-muted-foreground">
                          <SportBadge sport={m.sport}>{SPORT_LABEL[m.sport]}</SportBadge>
                          <span>
                            {m.municipality.name} · {m.createdBy?.name ?? 'cuenta borrada'}
                          </span>
                        </div>
                      </td>
                      <td className="whitespace-nowrap py-3 tabular">{formatMeetupDate(m.startsAt, m.timezone)}</td>
                      <td className="py-3">
                        {m.group?.name ?? (m.groupInactive ? <span className="text-muted-foreground">Grupo desactivado</span> : '—')}
                      </td>
                      <td className="whitespace-nowrap py-3 text-right tabular">{seatsLabel(m.counts)}</td>
                      <td className="py-3">
                        <div className="flex flex-wrap gap-1">
                          <Pill tone={state.tone}>{state.label}</Pill>
                          {m.visibility === 'private' && <Pill tone="neutral">Privada</Pill>}
                        </div>
                      </td>
                      <td className="w-px whitespace-nowrap py-3 !pr-0">
                        <div className="flex justify-end">
                          <Button variant="outline" aria-label={`Abrir ${m.title}`} onClick={() => requestOpen(m.id)}>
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

        {total > ADMIN_MEETUPS_PAGE_SIZE && (
          <div className="mt-5 flex items-center justify-between gap-3 text-sm">
            <span className="text-muted-foreground tabular">
              {offset + 1}–{Math.min(offset + ADMIN_MEETUPS_PAGE_SIZE, total)} de {total}
            </span>
            <div className="flex gap-2">
              <Button
                variant="outline"
                aria-label="Página anterior"
                disabled={offset === 0}
                onClick={() => setOffset(Math.max(0, offset - ADMIN_MEETUPS_PAGE_SIZE))}
              >
                <ChevronLeft />
              </Button>
              <Button
                variant="outline"
                aria-label="Página siguiente"
                disabled={offset + ADMIN_MEETUPS_PAGE_SIZE >= total}
                onClick={() => setOffset(offset + ADMIN_MEETUPS_PAGE_SIZE)}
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
        description="Hay cambios sin guardar en esta cita. Si sigues, se perderán."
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
