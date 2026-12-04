'use client';

import { useCallback, useEffect, useState } from 'react';
import Link from 'next/link';
import { ChevronLeft, ChevronRight, FileUp } from 'lucide-react';
import type { AdminUser, AdminUserStatus, PaginatedData, SportSlug } from '@rutamigo/config';
import { ConfirmDialog, SportBadge, toast } from '@rutamigo/ui';
import { adminApi } from '@/lib/api';
import { getSession } from '@/lib/auth';
import { USERS_PAGE_SIZE, usersQuery } from '@/lib/users';
import { Button, Field, PageTitle, Panel, Pill, TextInput, inputClass } from '@/components/ui';

const PAGE_SIZE = USERS_PAGE_SIZE;
const SPORT_LABEL: Record<SportSlug, string> = { running: 'Running', trail: 'Trail', trekking: 'Trekking', cycling: 'Ciclismo' };
const STATUS_LABEL: Record<AdminUserStatus, string> = { all: 'Todos', active: 'Activos', blocked: 'Bloqueados' };

const dateFormat = new Intl.DateTimeFormat('es-ES', { day: 'numeric', month: 'short', year: 'numeric' });
const formatDate = (iso: string | null) => (iso ? dateFormat.format(new Date(iso)) : '—');

/** Registered users: search, filter by status and block / unblock accounts. */
export default function UsersPage() {
  const [search, setSearch] = useState('');
  const [status, setStatus] = useState<AdminUserStatus>('all');
  const [offset, setOffset] = useState(0);
  const [page, setPage] = useState<PaginatedData<AdminUser> | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [target, setTarget] = useState<AdminUser | null>(null);
  const [saving, setSaving] = useState(false);
  const myId = getSession()?.user?.id;

  const load = useCallback(async () => {
    const res = await adminApi<PaginatedData<AdminUser>>(`/api/webadmin/users?${usersQuery({ search, status, offset })}`);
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

  const toggleBlock = async () => {
    if (!target) return;
    setSaving(true);
    const res = await adminApi<{ isActive: boolean }>(`/api/webadmin/users/${target.userId}`, {
      method: 'PATCH',
      json: { isActive: !target.isActive },
    });
    setSaving(false);
    setTarget(null);
    if (!res.ok) return toast.error(res.error);
    toast.success(res.data.isActive ? `${target.name} desbloqueado` : `${target.name} bloqueado`);
    void load();
  };

  const total = page?.total ?? 0;

  return (
    <>
      <PageTitle title="Usuarios" subtitle={page ? `${total.toLocaleString('es-ES')} con perfil` : undefined}>
        <Link
          href="/users/import"
          className="inline-flex h-10 items-center gap-2 rounded-lg border border-border px-4 text-sm font-semibold hover:bg-secondary [&_svg]:size-4"
        >
          <FileUp aria-hidden="true" />
          Importar
        </Link>
      </PageTitle>

      <Panel className="p-5">
        <div className="grid gap-4 sm:grid-cols-[1fr_12rem]">
          <Field id="search" label="Buscar">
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
          <Field id="status" label="Estado">
            {(aria) => (
              <select
                {...aria}
                className={inputClass}
                value={status}
                onChange={(e) => {
                  setStatus(e.target.value as AdminUserStatus);
                  setOffset(0);
                }}
              >
                {Object.entries(STATUS_LABEL).map(([value, label]) => (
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

        {page && page.items.length === 0 && <p className="mt-6 text-sm text-muted-foreground">Ningún usuario coincide.</p>}

        {page && page.items.length > 0 && (
          <div className="mt-5 overflow-x-auto">
            <table className="w-full min-w-[48rem] text-left text-sm">
              <thead className="text-xs uppercase tracking-wide text-muted-foreground">
                <tr>
                  <th className="py-2">Usuario</th>
                  <th className="py-2">Municipio</th>
                  <th className="py-2">Deportes</th>
                  <th className="py-2">Alta</th>
                  <th className="py-2">Último acceso</th>
                  <th className="py-2">Estado</th>
                  <th className="py-2" />
                </tr>
              </thead>
              <tbody>
                {page.items.map((u) => (
                  <tr key={u.userId} className="border-t border-border align-top">
                    <td className="py-3">
                      <p className="font-semibold">
                        {u.name} {u.isAdmin && <Pill tone="primary">admin</Pill>}
                      </p>
                      <p className="text-xs text-muted-foreground">{u.email}</p>
                    </td>
                    <td className="py-3">
                      {u.municipality ? (
                        <>
                          {u.municipality.name}
                          <span className="block text-xs text-muted-foreground">{u.municipality.provinceName}</span>
                        </>
                      ) : (
                        '—'
                      )}
                    </td>
                    <td className="py-3">
                      <div className="flex flex-wrap gap-1">
                        {u.sports.map((s) => (
                          <SportBadge key={s} sport={s}>
                            {SPORT_LABEL[s]}
                          </SportBadge>
                        ))}
                      </div>
                    </td>
                    <td className="py-3 tabular">{formatDate(u.createdAt)}</td>
                    <td className="py-3 tabular">{formatDate(u.lastLoginAt)}</td>
                    <td className="py-3">
                      <Pill tone={u.isActive ? 'success' : 'danger'}>{u.isActive ? 'Activo' : 'Bloqueado'}</Pill>
                    </td>
                    <td className="py-3 text-right">
                      {u.userId !== myId && (
                        <Button variant={u.isActive ? 'outline' : 'primary'} onClick={() => setTarget(u)}>
                          {u.isActive ? 'Bloquear' : 'Desbloquear'}
                        </Button>
                      )}
                    </td>
                  </tr>
                ))}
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
        title={target?.isActive ? `¿Bloquear a ${target?.name}?` : `¿Desbloquear a ${target?.name}?`}
        description={
          target?.isActive
            ? 'No podrá usar Rutamigo hasta que lo desbloquees: cualquier petición con su sesión recibirá un 403.'
            : 'Podrá volver a entrar y usar Rutamigo con normalidad.'
        }
        confirmText={target?.isActive ? 'Bloquear' : 'Desbloquear'}
        cancelText="Cancelar"
        variant={target?.isActive ? 'destructive' : 'default'}
        confirmDisabled={saving}
        onConfirm={toggleBlock}
      />
    </>
  );
}
