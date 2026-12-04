'use client';

import { useCallback, useEffect, useState } from 'react';
import Link from 'next/link';
import { CalendarPlus, ChevronLeft, ChevronRight, FileUp, MessageSquarePlus, Plus } from 'lucide-react';
import { imageUrl, type AdminGroup, type AdminGroupStatus, type GroupPayload, type PaginatedData } from '@rutamigo/config';
import { ConfirmDialog, SportBadge, toast } from '@rutamigo/ui';
import { adminApi } from '@/lib/api';
import {
  GROUPS_PAGE_SIZE,
  GROUP_STATUS_LABEL,
  GROUP_TYPE_LABEL,
  SPORT_LABEL,
  VISIBILITY_LABEL,
  emptyGroupForm,
  errorFromDetails,
  groupToForm,
  groupsQuery,
  type GroupFormError,
} from '@/lib/groups';
import { GroupForm } from '@/components/GroupForm';
import { GroupImagesPanel } from '@/components/GroupImagesPanel';
import { GroupMembersPanel } from '@/components/GroupMembersPanel';
import { UserPicker, type UserOption } from '@/components/SearchSelect';
import { Button, Field, PageTitle, Panel, Pill, TextInput, inputClass } from '@/components/ui';

type View =
  | { kind: 'create' }
  | { kind: 'edit'; group: AdminGroup }
  | { kind: 'members'; group: AdminGroup }
  | { kind: 'images'; group: AdminGroup }
  | null;

/** Groups: search, create (with owner), edit, deactivate / reactivate, manage roles and images. */
export default function GroupsPage() {
  const [search, setSearch] = useState('');
  const [status, setStatus] = useState<AdminGroupStatus>('all');
  const [offset, setOffset] = useState(0);
  const [page, setPage] = useState<PaginatedData<AdminGroup> | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [view, setView] = useState<View>(null);
  const [toggleTarget, setToggleTarget] = useState<AdminGroup | null>(null);
  const [saving, setSaving] = useState(false);

  const load = useCallback(async () => {
    const res = await adminApi<PaginatedData<AdminGroup>>(`/api/webadmin/groups?${groupsQuery({ search, status, offset })}`);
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

  // /groups?id=… (link shown after approving a suggestion) opens that group for editing.
  useEffect(() => {
    const id = new URLSearchParams(window.location.search).get('id');
    if (!id) return;
    adminApi<AdminGroup>(`/api/webadmin/groups/${encodeURIComponent(id)}`).then((res) => {
      if (res.ok) setView({ kind: 'edit', group: res.data });
    });
  }, []);

  /** Refreshes the open group (owner / member count) after a change. */
  const refreshView = async (id: string, kind: 'edit' | 'members' | 'images') => {
    const res = await adminApi<AdminGroup>(`/api/webadmin/groups/${id}`);
    if (res.ok) setView((v) => (v && v.kind === kind && v.group.id === id ? { kind, group: res.data } : v));
  };

  const toggleActive = async () => {
    if (!toggleTarget) return;
    const target = toggleTarget;
    setSaving(true);
    const res = target.isActive
      ? await adminApi<{ id: string; isActive: boolean }>(`/api/webadmin/groups/${target.id}`, { method: 'DELETE' })
      : await adminApi<AdminGroup>(`/api/webadmin/groups/${target.id}`, { method: 'PATCH', json: { isActive: true } });
    setSaving(false);
    setToggleTarget(null);
    if (!res.ok) return toast.error(res.error);
    toast.success(target.isActive ? `${target.name} desactivado` : `${target.name} reactivado`);
    void load();
  };

  const total = page?.total ?? 0;

  return (
    <>
      <PageTitle title="Grupos" subtitle={page ? `${total.toLocaleString('es-ES')} grupos` : undefined}>
        <div className="flex flex-wrap gap-2">
          <Link
            href="/groups/import"
            className="inline-flex h-10 items-center gap-2 rounded-lg border border-border px-4 text-sm font-semibold hover:bg-secondary [&_svg]:size-4"
          >
            <FileUp aria-hidden="true" />
            Importar
          </Link>
          <Link
            href="/groups/import-meetups"
            className="inline-flex h-10 items-center gap-2 rounded-lg border border-border px-4 text-sm font-semibold hover:bg-secondary [&_svg]:size-4"
          >
            <CalendarPlus aria-hidden="true" />
            Importar citas
          </Link>
          <Link
            href="/groups/import-messages"
            className="inline-flex h-10 items-center gap-2 rounded-lg border border-border px-4 text-sm font-semibold hover:bg-secondary [&_svg]:size-4"
          >
            <MessageSquarePlus aria-hidden="true" />
            Importar mensajes
          </Link>
          <Button onClick={() => setView({ kind: 'create' })}>
            <Plus aria-hidden="true" />
            Nuevo grupo
          </Button>
        </div>
      </PageTitle>

      {view?.kind === 'create' && (
        <CreateGroupPanel
          onClose={() => setView(null)}
          onCreated={(group) => {
            setView({ kind: 'edit', group });
            void load();
          }}
        />
      )}
      {view?.kind === 'edit' && (
        <EditGroupPanel
          key={view.group.id + view.group.updatedAt}
          group={view.group}
          onClose={() => setView(null)}
          onImages={() => setView({ kind: 'images', group: view.group })}
          onSaved={(group) => {
            setView({ kind: 'edit', group });
            void load();
          }}
        />
      )}
      {view?.kind === 'members' && (
        <GroupMembersPanel
          key={view.group.id}
          group={view.group}
          onClose={() => setView(null)}
          onChanged={() => {
            void refreshView(view.group.id, 'members');
            void load();
          }}
        />
      )}
      {view?.kind === 'images' && (
        <GroupImagesPanel
          key={view.group.id}
          group={view.group}
          onClose={() => setView(null)}
          onChanged={() => {
            void refreshView(view.group.id, 'images');
            void load();
          }}
        />
      )}

      <Panel className="p-5">
        <div className="grid gap-4 sm:grid-cols-[1fr_12rem]">
          <Field id="search" label="Buscar">
            {(aria) => (
              <TextInput
                {...aria}
                type="search"
                placeholder="Nombre o slug"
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
                  setStatus(e.target.value as AdminGroupStatus);
                  setOffset(0);
                }}
              >
                {Object.entries(GROUP_STATUS_LABEL).map(([value, label]) => (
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

        {page && page.items.length === 0 && <p className="mt-6 text-sm text-muted-foreground">Ningún grupo coincide.</p>}

        {page && page.items.length > 0 && (
          <div className="mt-5 overflow-x-auto">
            <table className="w-full min-w-[62rem] text-left text-sm">
              <thead className="text-xs uppercase tracking-wide text-muted-foreground">
                <tr>
                  <th className="py-2">Grupo</th>
                  <th className="py-2">Deportes</th>
                  <th className="py-2">Tipo</th>
                  <th className="py-2">Municipio</th>
                  <th className="py-2 text-right">Miembros</th>
                  <th className="py-2">Propietario</th>
                  <th className="py-2">Estado</th>
                  <th className="py-2" />
                </tr>
              </thead>
              <tbody>
                {page.items.map((g) => (
                  <tr key={g.id} className="border-t border-border align-top">
                    <td className="py-3">
                      <div className="flex items-start gap-3">
                        {g.mainImagePathBase ? (
                          /* eslint-disable-next-line @next/next/no-img-element -- pre-resized upload */
                          <img
                            src={imageUrl(g.mainImagePathBase, 'thumb')}
                            alt=""
                            loading="lazy"
                            className="size-10 shrink-0 rounded-lg bg-muted object-cover"
                          />
                        ) : (
                          <span aria-hidden="true" className="size-10 shrink-0 rounded-lg bg-muted" />
                        )}
                        <div>
                          <p className="font-semibold">{g.name}</p>
                          <p className="font-mono text-xs text-muted-foreground">{g.slug}</p>
                        </div>
                      </div>
                    </td>
                    <td className="py-3">
                      <div className="flex flex-wrap gap-1">
                        {g.sports.map((s) => (
                          <SportBadge key={s.sport} sport={s.sport}>
                            {SPORT_LABEL[s.sport]}
                          </SportBadge>
                        ))}
                      </div>
                    </td>
                    <td className="py-3">
                      {GROUP_TYPE_LABEL[g.type]}
                      <span className="block text-xs text-muted-foreground">{VISIBILITY_LABEL[g.visibility]}</span>
                    </td>
                    <td className="py-3">
                      {g.municipality ? (
                        <>
                          {g.municipality.name}
                          <span className="block text-xs text-muted-foreground">{g.municipality.provinceName}</span>
                        </>
                      ) : (
                        '—'
                      )}
                    </td>
                    <td className="py-3 text-right tabular">{g.memberCount}</td>
                    <td className="py-3">
                      {g.owner ? (
                        <>
                          {g.owner.name}
                          <span className="block text-xs text-muted-foreground">{g.owner.email}</span>
                        </>
                      ) : (
                        <Pill tone="danger">Sin propietario</Pill>
                      )}
                    </td>
                    <td className="py-3">
                      <Pill tone={g.isActive ? 'success' : 'neutral'}>{g.isActive ? 'Activo' : 'Inactivo'}</Pill>
                    </td>
                    <td className="py-3">
                      <div className="flex justify-end gap-2">
                        <Button variant="outline" aria-label={`Editar ${g.name}`} onClick={() => setView({ kind: 'edit', group: g })}>
                          Editar
                        </Button>
                        <Button
                          variant="outline"
                          aria-label={`Miembros de ${g.name}`}
                          onClick={() => setView({ kind: 'members', group: g })}
                        >
                          Miembros
                        </Button>
                        <Button
                          variant="outline"
                          aria-label={`Imágenes de ${g.name}`}
                          onClick={() => setView({ kind: 'images', group: g })}
                        >
                          Imágenes
                        </Button>
                        <Button variant={g.isActive ? 'ghost' : 'primary'} onClick={() => setToggleTarget(g)}>
                          {g.isActive ? 'Desactivar' : 'Reactivar'}
                        </Button>
                      </div>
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

      <ConfirmDialog
        open={toggleTarget !== null}
        onOpenChange={(open) => !open && !saving && setToggleTarget(null)}
        title={toggleTarget?.isActive ? `¿Desactivar ${toggleTarget?.name}?` : `¿Reactivar ${toggleTarget?.name}?`}
        description={
          toggleTarget?.isActive
            ? 'Dejará de existir para todo el mundo fuera del panel (búsquedas, miembros, enlaces). Podrás reactivarlo.'
            : 'Volverá a ser visible según su visibilidad y sus miembros recuperarán el acceso.'
        }
        confirmText={toggleTarget?.isActive ? 'Desactivar' : 'Reactivar'}
        cancelText="Cancelar"
        variant={toggleTarget?.isActive ? 'destructive' : 'default'}
        confirmDisabled={saving}
        onConfirm={toggleActive}
      />
    </>
  );
}

function CreateGroupPanel({ onClose, onCreated }: { onClose: () => void; onCreated: (group: AdminGroup) => void }) {
  const [owner, setOwner] = useState<UserOption | null>(null);

  const create = async (payload: GroupPayload): Promise<GroupFormError | null> => {
    if (!owner) return { field: 'ownerUserId', message: 'Elige quién será el propietario del grupo.' };
    const res = await adminApi<AdminGroup>('/api/webadmin/groups', {
      method: 'POST',
      json: { ...payload, ownerUserId: owner.userId },
    });
    if (!res.ok) return errorFromDetails(res.details, res.error);
    toast.success(`Grupo «${res.data.name}» creado`);
    onCreated(res.data);
    return null;
  };

  return (
    <Panel className="mb-6 p-5">
      <h2 className="mb-4 text-xl font-extrabold">Nuevo grupo</h2>
      <GroupForm initial={emptyGroupForm()} mode="create" submitLabel="Crear grupo" onSubmit={create} onCancel={onClose} idPrefix="create">
        <Field id="create-owner" label="Propietario" hint="Obligatorio: la persona que gestionará el grupo" className="max-w-md">
          {(aria) => (
            <UserPicker id={aria.id} ariaDescribedBy={aria['aria-describedby']} value={owner} onChange={setOwner} />
          )}
        </Field>
      </GroupForm>
    </Panel>
  );
}

function EditGroupPanel({
  group,
  onClose,
  onImages,
  onSaved,
}: {
  group: AdminGroup;
  onClose: () => void;
  onImages: () => void;
  onSaved: (group: AdminGroup) => void;
}) {
  const save = async (payload: GroupPayload): Promise<GroupFormError | null> => {
    const res = await adminApi<AdminGroup>(`/api/webadmin/groups/${group.id}`, { method: 'PATCH', json: payload });
    if (!res.ok) return errorFromDetails(res.details, res.error);
    toast.success('Cambios guardados');
    onSaved(res.data);
    return null;
  };

  return (
    <Panel className="mb-6 p-5">
      <div className="mb-4 flex flex-wrap items-start justify-between gap-3">
        <div>
          <h2 className="text-xl font-extrabold">Editar {group.name}</h2>
          <p className="text-sm text-muted-foreground">
            <span className="font-mono">/private/groups/{group.slug}</span> · propietario:{' '}
            {group.owner ? `${group.owner.name} (${group.owner.email})` : 'ninguno'}
            {!group.isActive && ' · inactivo'}
          </p>
        </div>
        <Button variant="outline" onClick={onImages}>
          Imágenes
        </Button>
      </div>
      <GroupForm
        initial={groupToForm(group)}
        mode="update"
        currentType={group.type}
        submitLabel="Guardar cambios"
        onSubmit={save}
        onCancel={onClose}
        idPrefix="edit"
      />
    </Panel>
  );
}
