'use client';

import { useCallback, useEffect, useState } from 'react';
import { ChevronLeft, ChevronRight } from 'lucide-react';
import {
  GROUP_ROLES,
  type AdminGroup,
  type AdminGroupMember,
  type GroupMemberStatus,
  type GroupRole,
  type PaginatedData,
} from '@rutamigo/config';
import { ConfirmDialog, toast } from '@rutamigo/ui';
import { adminApi } from '@/lib/api';
import { formatDate } from '@/lib/dates';
import {
  GROUPS_PAGE_SIZE,
  MEMBER_STATUS_LABEL,
  OWNER_REQUIRED_MESSAGE,
  ROLE_LABEL,
  errorReason,
  membersQuery,
} from '@/lib/groups';
import { UserPicker, type UserOption } from '@/components/SearchSelect';
import { Button, Field, Panel, Pill, TextInput, inputClass } from '@/components/ui';

type StatusFilter = GroupMemberStatus | 'all';
type RoleChange = { userId: string; name: string; role: GroupRole };

const STATUS_FILTER_LABEL: Record<StatusFilter, string> = { all: 'Todos', active: 'Activos', pending: 'Pendientes' };

/** Members of one group: search, filter and change roles (owner = transfer, after confirming). */
export function GroupMembersPanel({
  group,
  onClose,
  onChanged,
}: {
  group: AdminGroup;
  onClose: () => void;
  /** Called after a role change (member count / owner may have changed). */
  onChanged: () => void;
}) {
  const [search, setSearch] = useState('');
  const [status, setStatus] = useState<StatusFilter>('all');
  const [offset, setOffset] = useState(0);
  const [page, setPage] = useState<PaginatedData<AdminGroupMember> | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [actionError, setActionError] = useState<string | null>(null);
  const [pendingOwner, setPendingOwner] = useState<RoleChange | null>(null);
  const [saving, setSaving] = useState(false);
  const [newMember, setNewMember] = useState<UserOption | null>(null);
  const [newRole, setNewRole] = useState<GroupRole>('member');

  const load = useCallback(async () => {
    const res = await adminApi<PaginatedData<AdminGroupMember>>(
      `/api/webadmin/groups/${group.id}/members?${membersQuery({ search, status, offset })}`
    );
    if (res.ok) {
      setPage(res.data);
      setError(null);
    } else {
      setError(res.error);
    }
  }, [group.id, search, status, offset]);

  useEffect(() => {
    const timer = setTimeout(load, 250);
    return () => clearTimeout(timer);
  }, [load]);

  const applyRole = async ({ userId, name, role }: RoleChange) => {
    setSaving(true);
    const res = await adminApi<{ changed: boolean }>(`/api/webadmin/groups/${group.id}/members`, {
      method: 'PATCH',
      json: { userId, role },
    });
    setSaving(false);
    setPendingOwner(null);
    if (!res.ok) {
      const reason = errorReason(res.details);
      const message =
        reason === 'owner_required'
          ? OWNER_REQUIRED_MESSAGE
          : reason === 'user_not_available'
            ? 'Esa persona no está disponible (cuenta inexistente o bloqueada).'
            : res.error;
      setActionError(message);
      toast.error(message);
      void load();
      return;
    }
    setActionError(null);
    toast.success(res.data.changed ? `${name}: ${ROLE_LABEL[role].toLowerCase()}` : 'Sin cambios');
    setNewMember(null);
    void load();
    onChanged();
  };

  const requestRole = (change: RoleChange) => {
    if (change.role === 'owner') setPendingOwner(change);
    else void applyRole(change);
  };

  const total = page?.total ?? 0;

  return (
    <Panel className="mb-6 p-5">
      <div className="mb-4 flex flex-wrap items-start justify-between gap-3">
        <div>
          <h2 className="text-xl font-extrabold">Miembros de {group.name}</h2>
          <p className="text-sm text-muted-foreground">
            {group.memberCount} activos · propietario: {group.owner ? `${group.owner.name} (${group.owner.email})` : 'ninguno'}
          </p>
        </div>
        <Button variant="ghost" onClick={onClose}>
          Cerrar
        </Button>
      </div>

      <div className="grid gap-4 sm:grid-cols-[1fr_12rem]">
        <Field id="member-search" label="Buscar miembro">
          {(aria) => (
            <TextInput
              {...aria}
              type="search"
              placeholder="Nombre o email"
              value={search}
              onChange={(e) => {
                setSearch(e.target.value);
                setOffset(0);
              }}
            />
          )}
        </Field>
        <Field id="member-status" label="Estado">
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
              {Object.entries(STATUS_FILTER_LABEL).map(([value, label]) => (
                <option key={value} value={value}>
                  {label}
                </option>
              ))}
            </select>
          )}
        </Field>
      </div>

      {(actionError ?? error) && (
        <p role="alert" className="mt-4 rounded-lg bg-destructive-soft p-3 text-sm text-destructive">
          {actionError ?? error}
        </p>
      )}

      {page && page.items.length === 0 && <p className="mt-6 text-sm text-muted-foreground">Ningún miembro coincide.</p>}

      {page && page.items.length > 0 && (
        <div className="mt-5 overflow-x-auto">
          <table className="w-full min-w-[40rem] text-left text-sm">
            <thead className="text-xs uppercase tracking-wide text-muted-foreground">
              <tr>
                <th className="py-2">Persona</th>
                <th className="py-2">Estado</th>
                <th className="py-2">Desde</th>
                <th className="py-2">Rol</th>
              </tr>
            </thead>
            <tbody>
              {page.items.map((m) => (
                <tr key={m.userId} className="border-t border-border align-top">
                  <td className="py-3">
                    <p className="font-semibold">
                      {m.name} {!m.isActive && <Pill tone="danger">bloqueado</Pill>}
                    </p>
                    <p className="text-xs text-muted-foreground">{m.email}</p>
                  </td>
                  <td className="py-3">
                    <Pill tone={m.status === 'active' ? 'success' : 'accent'}>{MEMBER_STATUS_LABEL[m.status]}</Pill>
                  </td>
                  <td className="py-3 tabular">{formatDate(m.joinedAt)}</td>
                  <td className="py-3">
                    <select
                      aria-label={`Rol de ${m.name}`}
                      className={inputClass}
                      value={m.role}
                      disabled={saving}
                      onChange={(e) => requestRole({ userId: m.userId, name: m.name, role: e.target.value as GroupRole })}
                    >
                      {GROUP_ROLES.map((role) => (
                        <option key={role} value={role}>
                          {ROLE_LABEL[role]}
                        </option>
                      ))}
                    </select>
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

      <div className="mt-6 border-t border-border pt-5">
        <p className="mb-2 text-sm font-semibold">Añadir o asignar a otra persona</p>
        <div className="grid gap-3 sm:grid-cols-[1fr_10rem_auto] sm:items-end">
          <div>
            <label htmlFor="member-add" className="sr-only">
              Buscar persona
            </label>
            <UserPicker id="member-add" value={newMember} onChange={setNewMember} />
          </div>
          <select
            aria-label="Rol de la nueva persona"
            className={inputClass}
            value={newRole}
            onChange={(e) => setNewRole(e.target.value as GroupRole)}
          >
            {GROUP_ROLES.map((role) => (
              <option key={role} value={role}>
                {ROLE_LABEL[role]}
              </option>
            ))}
          </select>
          <Button
            disabled={!newMember || saving}
            onClick={() => newMember && requestRole({ userId: newMember.userId, name: newMember.name, role: newRole })}
          >
            Asignar
          </Button>
        </div>
      </div>

      <ConfirmDialog
        open={pendingOwner !== null}
        onOpenChange={(open) => !open && !saving && setPendingOwner(null)}
        title={`¿Hacer propietario a ${pendingOwner?.name}?`}
        description={
          group.owner
            ? `${group.owner.name} dejará de ser propietario y pasará a admin. Solo puede haber un propietario por grupo.`
            : 'El grupo no tiene propietario ahora mismo; esta persona pasará a serlo.'
        }
        confirmText="Transferir propiedad"
        cancelText="Cancelar"
        confirmDisabled={saving}
        onConfirm={() => pendingOwner && void applyRole(pendingOwner)}
      />
    </Panel>
  );
}
