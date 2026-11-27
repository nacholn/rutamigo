'use client';

import { useCallback, useEffect, useState } from 'react';
import Link from 'next/link';
import { ChevronLeft, ChevronRight } from 'lucide-react';
import {
  GROUP_ADMIN_NOTE_MAX_LENGTH,
  type AdminGroupSuggestion,
  type GroupPayload,
  type GroupSuggestionStatus,
  type PaginatedData,
} from '@rutamigo/config';
import { ConfirmDialog, SportBadge, cn, toast } from '@rutamigo/ui';
import { adminApi } from '@/lib/api';
import { formatDate } from '@/lib/dates';
import {
  GROUPS_PAGE_SIZE,
  GROUP_TYPE_LABEL,
  SPORT_LABEL,
  SUGGESTION_STATUS_LABEL,
  errorFromDetails,
  suggestionToForm,
  suggestionsQuery,
  type GroupFormError,
} from '@/lib/groups';
import { GroupForm } from '@/components/GroupForm';
import { UserPicker, type UserOption } from '@/components/SearchSelect';
import { Button, Field, PageTitle, Panel, Pill, inputClass } from '@/components/ui';

type StatusFilter = GroupSuggestionStatus | 'all';
const STATUS_TONE = { pending: 'accent', approved: 'success', rejected: 'danger' } as const;
const STATUS_SINGULAR: Record<GroupSuggestionStatus, string> = {
  pending: 'Pendiente',
  approved: 'Aprobada',
  rejected: 'Rechazada',
};

type ApproveResult = { suggestion: AdminGroupSuggestion; group: { id: string; slug: string; name: string } };

/** Group suggestions sent by people: review, approve (creates the group) or reject. */
export default function GroupSuggestionsPage() {
  const [status, setStatus] = useState<StatusFilter>('pending');
  const [offset, setOffset] = useState(0);
  const [page, setPage] = useState<PaginatedData<AdminGroupSuggestion> | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [selected, setSelected] = useState<AdminGroupSuggestion | null>(null);
  const [created, setCreated] = useState<ApproveResult['group'] | null>(null);

  const load = useCallback(async () => {
    const res = await adminApi<PaginatedData<AdminGroupSuggestion>>(
      `/api/webadmin/group-suggestions?${suggestionsQuery({ status, offset })}`
    );
    if (res.ok) {
      setPage(res.data);
      setError(null);
    } else {
      setError(res.error);
    }
  }, [status, offset]);

  useEffect(() => {
    void load();
  }, [load]);

  const select = (s: AdminGroupSuggestion) => {
    setSelected(s);
    setCreated(null);
  };

  const onReviewed = (suggestion: AdminGroupSuggestion, group: ApproveResult['group'] | null) => {
    setSelected(suggestion);
    setCreated(group);
    void load();
  };

  const total = page?.total ?? 0;

  return (
    <>
      <PageTitle title="Sugerencias de grupos" subtitle={page ? `${total.toLocaleString('es-ES')} en esta vista` : undefined} />

      <Panel className="p-5">
        <Field id="status" label="Estado" className="max-w-xs">
          {(aria) => (
            <select
              {...aria}
              className={inputClass}
              value={status}
              onChange={(e) => {
                setStatus(e.target.value as StatusFilter);
                setOffset(0);
              }}
            >
              {(['pending', 'approved', 'rejected', 'all'] as const).map((value) => (
                <option key={value} value={value}>
                  {SUGGESTION_STATUS_LABEL[value]}
                </option>
              ))}
            </select>
          )}
        </Field>

        {error && (
          <p role="alert" className="mt-4 text-sm text-destructive">
            {error}
          </p>
        )}

        {page && page.items.length === 0 && <p className="mt-6 text-sm text-muted-foreground">No hay sugerencias.</p>}

        {page && page.items.length > 0 && (
          <div className="mt-5 overflow-x-auto">
            <table className="w-full min-w-[52rem] text-left text-sm">
              <thead className="text-xs uppercase tracking-wide text-muted-foreground">
                <tr>
                  <th className="py-2">Grupo</th>
                  <th className="py-2">Propuesto por</th>
                  <th className="py-2">Deportes</th>
                  <th className="py-2">Tipo</th>
                  <th className="py-2">Municipio</th>
                  <th className="py-2">Fecha</th>
                  <th className="py-2">Estado</th>
                  <th className="py-2" />
                </tr>
              </thead>
              <tbody>
                {page.items.map((s) => (
                  <tr key={s.id} className={cn('border-t border-border align-top', selected?.id === s.id && 'bg-secondary')}>
                    <td className="py-3 font-semibold">{s.name}</td>
                    <td className="py-3">
                      {s.user ? (
                        <>
                          {s.user.name}
                          <span className="block text-xs text-muted-foreground">{s.user.email}</span>
                        </>
                      ) : (
                        '—'
                      )}
                    </td>
                    <td className="py-3">
                      <div className="flex flex-wrap gap-1">
                        {s.sports.map((sport) => (
                          <SportBadge key={sport} sport={sport}>
                            {SPORT_LABEL[sport]}
                          </SportBadge>
                        ))}
                      </div>
                    </td>
                    <td className="py-3">{GROUP_TYPE_LABEL[s.type]}</td>
                    <td className="py-3">
                      {s.municipality ? (
                        <>
                          {s.municipality.name}
                          <span className="block text-xs text-muted-foreground">{s.municipality.provinceName}</span>
                        </>
                      ) : (
                        '—'
                      )}
                    </td>
                    <td className="py-3 tabular">{formatDate(s.createdAt)}</td>
                    <td className="py-3">
                      <Pill tone={STATUS_TONE[s.status]}>{STATUS_SINGULAR[s.status]}</Pill>
                    </td>
                    <td className="py-3 text-right">
                      <Button variant={s.status === 'pending' ? 'primary' : 'outline'} onClick={() => select(s)}>
                        {s.status === 'pending' ? 'Revisar' : 'Ver'}
                      </Button>
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        )}

        {total > GROUPS_PAGE_SIZE && (
          <div className="mt-5 flex items-center justify-between gap-3 text-sm">
            <span className="text-muted-foreground tabular">
              {offset + 1}–{Math.min(offset + GROUPS_PAGE_SIZE, total)} de {total}
            </span>
            <div className="flex gap-2">
              <Button
                variant="outline"
                aria-label="Página anterior"
                disabled={offset === 0}
                onClick={() => setOffset(Math.max(0, offset - GROUPS_PAGE_SIZE))}
              >
                <ChevronLeft />
              </Button>
              <Button
                variant="outline"
                aria-label="Página siguiente"
                disabled={offset + GROUPS_PAGE_SIZE >= total}
                onClick={() => setOffset(offset + GROUPS_PAGE_SIZE)}
              >
                <ChevronRight />
              </Button>
            </div>
          </div>
        )}
      </Panel>

      {selected && (
        <SuggestionReview
          key={selected.id + selected.status}
          suggestion={selected}
          created={created}
          onClose={() => setSelected(null)}
          onReviewed={onReviewed}
        />
      )}
    </>
  );
}

function SuggestionReview({
  suggestion,
  created,
  onClose,
  onReviewed,
}: {
  suggestion: AdminGroupSuggestion;
  created: ApproveResult['group'] | null;
  onClose: () => void;
  onReviewed: (suggestion: AdminGroupSuggestion, group: ApproveResult['group'] | null) => void;
}) {
  const [ownerMode, setOwnerMode] = useState<'suggester' | 'other'>(suggestion.user ? 'suggester' : 'other');
  const [owner, setOwner] = useState<UserOption | null>(null);
  const [rejectOpen, setRejectOpen] = useState(false);
  const [note, setNote] = useState('');
  const [rejecting, setRejecting] = useState(false);
  const pending = suggestion.status === 'pending';
  const groupLink = created ?? suggestion.createdGroup;

  const approve = async (group: GroupPayload): Promise<GroupFormError | null> => {
    if (ownerMode === 'other' && !owner) return { field: 'ownerUserId', message: 'Elige quién será el propietario.' };
    const res = await adminApi<ApproveResult>(`/api/webadmin/group-suggestions/${suggestion.id}`, {
      method: 'PATCH',
      json: { action: 'approve', group, ...(ownerMode === 'other' && owner ? { ownerUserId: owner.userId } : {}) },
    });
    if (!res.ok) return errorFromDetails(res.details, res.error);
    toast.success(`Grupo «${res.data.group.name}» creado`);
    onReviewed(res.data.suggestion, res.data.group);
    return null;
  };

  const reject = async () => {
    setRejecting(true);
    const res = await adminApi<{ suggestion: AdminGroupSuggestion }>(`/api/webadmin/group-suggestions/${suggestion.id}`, {
      method: 'PATCH',
      json: { action: 'reject', ...(note.trim() ? { note: note.trim() } : {}) },
    });
    setRejecting(false);
    setRejectOpen(false);
    if (!res.ok) return toast.error(errorFromDetails(res.details, res.error).message);
    toast.success('Sugerencia rechazada');
    onReviewed(res.data.suggestion, null);
  };

  return (
    <Panel className="mt-6 p-5">
      <div className="mb-5 flex flex-wrap items-start justify-between gap-3">
        <div>
          <h2 className="text-xl font-extrabold">{suggestion.name}</h2>
          <p className="text-sm text-muted-foreground">
            {suggestion.user ? `${suggestion.user.name} · ${suggestion.user.email}` : 'Cuenta eliminada'} ·{' '}
            {formatDate(suggestion.createdAt)}
          </p>
        </div>
        <div className="flex gap-2">
          {pending && (
            <Button variant="danger" onClick={() => setRejectOpen(true)}>
              Rechazar
            </Button>
          )}
          <Button variant="ghost" onClick={onClose}>
            Cerrar
          </Button>
        </div>
      </div>

      {groupLink && (
        <div role="status" className="mb-5 rounded-lg bg-success-soft p-3 text-sm text-success">
          Grupo creado:{' '}
          <Link href={`/groups?id=${groupLink.id}`} className="font-semibold underline">
            {created?.name ?? suggestion.name}
          </Link>{' '}
          <span className="font-mono text-xs">/private/groups/{groupLink.slug}</span>
        </div>
      )}

      {!pending && (
        <dl className="grid gap-2 text-sm sm:grid-cols-[10rem_1fr]">
          <dt className="text-muted-foreground">Estado</dt>
          <dd>
            <Pill tone={STATUS_TONE[suggestion.status]}>{STATUS_SINGULAR[suggestion.status]}</Pill>
          </dd>
          <dt className="text-muted-foreground">Revisada</dt>
          <dd>{formatDate(suggestion.reviewedAt)}</dd>
          <dt className="text-muted-foreground">Descripción</dt>
          <dd className="whitespace-pre-line">{suggestion.description ?? '—'}</dd>
          <dt className="text-muted-foreground">Nota</dt>
          <dd className="whitespace-pre-line">{suggestion.adminNote ?? '—'}</dd>
        </dl>
      )}

      {pending && (
        <GroupForm initial={suggestionToForm(suggestion)} mode="create" submitLabel="Aprobar y crear grupo"
          onSubmit={approve}
          idPrefix="approve"
        >
          <fieldset className="space-y-2">
            <legend className="text-sm font-semibold">Propietario</legend>
            {suggestion.user && (
              <label className="flex items-center gap-2 text-sm">
                <input
                  type="radio"
                  name="owner-mode"
                  className="size-4 accent-primary"
                  checked={ownerMode === 'suggester'}
                  onChange={() => setOwnerMode('suggester')}
                />
                Quien lo sugirió ({suggestion.user.name})
              </label>
            )}
            <label className="flex items-center gap-2 text-sm">
              <input
                type="radio"
                name="owner-mode"
                className="size-4 accent-primary"
                checked={ownerMode === 'other'}
                onChange={() => setOwnerMode('other')}
              />
              Otra persona
            </label>
            {ownerMode === 'other' && (
              <div className="max-w-md">
                <label htmlFor="approve-owner" className="sr-only">
                  Buscar propietario
                </label>
                <UserPicker id="approve-owner" value={owner} onChange={setOwner} />
              </div>
            )}
          </fieldset>
        </GroupForm>
      )}

      <ConfirmDialog
        open={rejectOpen}
        onOpenChange={(open) => !open && !rejecting && setRejectOpen(false)}
        title={`¿Rechazar «${suggestion.name}»?`}
        description="Se avisará a quien la envió. La nota es opcional y la verá esa persona."
        confirmText="Rechazar"
        cancelText="Cancelar"
        variant="destructive"
        confirmDisabled={rejecting}
        onConfirm={reject}
      >
        <Field id="reject-note" label="Nota (opcional)">
          {(aria) => (
            <textarea
              {...aria}
              className={cn(inputClass, 'h-auto min-h-24 py-2')}
              maxLength={GROUP_ADMIN_NOTE_MAX_LENGTH}
              value={note}
              onChange={(e) => setNote(e.target.value)}
            />
          )}
        </Field>
      </ConfirmDialog>
    </Panel>
  );
}
