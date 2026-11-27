'use client';

import { useCallback, useState, type ReactNode } from 'react';
import Link from 'next/link';
import { usePathname, useSearchParams } from 'next/navigation';
import { ArrowDown, ArrowUp, Check, Crown, Inbox, Mail, MailPlus, Search, UserMinus, UsersRound, X } from 'lucide-react';
import { useFormatter, useLocale, useTranslations } from 'next-intl';
import {
  canManageMember,
  isGroupManager,
  type GroupInvitation,
  type GroupMember,
  type GroupMemberAction,
  type GroupOverview,
  type GroupRole,
  type UserSummary,
} from '@rutamigo/config';
import { ConfirmDialog, cn } from '@rutamigo/ui';
import { StatusPill } from '@/components/groups/GroupCard';
import { GroupNotFound, GroupPageSkeleton } from '@/components/groups/GroupStates';
import { NavBadge, NavBadgeLabel } from '@/components/layout/private-nav';
import { UserListCard } from '@/components/people/UserListCard';
import { DetailSubheader } from '@/components/ui/DetailSubheader';
import { ListCardAction } from '@/components/ui/ListCardShell';
import { ListEmptyState, ListErrorState, ListGrid, ListSkeleton } from '@/components/ui/ListGrid';
import { Button, Field, TextInput } from '@/components/ui/form';
import { useAuth } from '@/contexts/AuthContext';
import { useDebouncedValue } from '@/hooks/useDebouncedValue';
import { useGroupOverview } from '@/hooks/useGroupOverview';
import { usePagedList, type PagedList } from '@/hooks/usePagedList';
import type { ApiResult } from '@/lib/api';
import {
  GROUP_MEMBERS_TABS,
  groupErrorReason,
  privateGroupPath,
  readGroupMembersTab,
  type GroupMembersTab,
} from '@/lib/groups';
import { useGroupMemberActions } from './useGroupMemberActions';

const rowButton = 'h-11 flex-1 px-4 text-sm sm:flex-none';

/**
 * Members of a group: Active (everyone) · Requests and Invitations (owners and admins). Row
 * buttons follow canManageMember (approve, reject, promote, demote, transfer, remove); the
 * tab lives in the URL (`?tab=requests` is the join-request notification's target).
 */
export function GroupMembersView({ slug }: { slug: string }) {
  const t = useTranslations('groups');
  const locale = useLocale();
  const { state, reload, update } = useGroupOverview(slug);
  const groupHref = privateGroupPath(locale, slug);

  if (state.status === 'loading') return <GroupPageSkeleton />;
  if (state.status === 'notFound') {
    return (
      <div className="mx-auto max-w-5xl">
        <DetailSubheader title={t('members.title')} backFallbackHref={`/${locale}/private/groups`} />
        <GroupNotFound />
      </div>
    );
  }
  if (state.status === 'error') {
    return (
      <div className="mx-auto max-w-5xl">
        <DetailSubheader title={t('members.title')} backFallbackHref={groupHref} />
        <ListErrorState title={t('loadError')} onRetry={() => void reload()} />
      </div>
    );
  }
  return (
    <ReadyMembers
      overview={state.overview}
      groupHref={groupHref}
      onRoleChange={() => void reload({ silent: true })}
      onPendingChange={(delta) =>
        update((o) => ({
          ...o,
          counts: { ...o.counts, pendingRequests: Math.max(0, (o.counts.pendingRequests ?? 0) + delta) },
        }))
      }
    />
  );
}

function ReadyMembers({
  overview,
  groupHref,
  onRoleChange,
  onPendingChange,
}: {
  overview: GroupOverview;
  groupHref: string;
  /** After a transfer the viewer's own role changes: refresh the overview. */
  onRoleChange: () => void;
  onPendingChange: (delta: number) => void;
}) {
  const t = useTranslations('groups');
  const searchParams = useSearchParams();
  const viewerRole = overview.membership?.status === 'active' ? overview.membership.role : null;
  const manager = isGroupManager(viewerRole);
  const tab = readGroupMembersTab(searchParams.get('tab'), manager);

  return (
    <div className="mx-auto max-w-5xl">
      <DetailSubheader title={overview.name} backFallbackHref={groupHref} />
      <h1 className="text-3xl font-black sm:text-4xl">{t('members.title')}</h1>
      <p className="mt-2 text-muted-foreground tabular">{t('memberCount', { count: overview.counts.members })}</p>

      {manager && <MembersTabs active={tab} pending={overview.counts.pendingRequests ?? 0} />}

      <div className="mt-6">
        {tab === 'active' && (
          <ActiveMembers groupId={overview.id} viewerRole={viewerRole} onRoleChange={onRoleChange} />
        )}
        {tab === 'requests' && (
          <PendingRequests groupId={overview.id} viewerRole={viewerRole} onPendingChange={onPendingChange} />
        )}
        {tab === 'invitations' && <Invitations groupId={overview.id} />}
      </div>
    </div>
  );
}

function MembersTabs({ active, pending }: { active: GroupMembersTab; pending: number }) {
  const t = useTranslations('groups.members');
  const pathname = usePathname();
  return (
    <nav aria-label={t('tabsLabel')} className="mt-6 overflow-x-auto">
      <ul className="flex min-w-max gap-1 rounded-full bg-muted p-1">
        {GROUP_MEMBERS_TABS.map((tab) => {
          const count = tab === 'requests' ? pending : 0;
          return (
            <li key={tab} className="flex-1">
              <Link
                href={tab === 'active' ? pathname : `${pathname}?tab=${tab}`}
                replace
                scroll={false}
                aria-current={tab === active ? 'page' : undefined}
                className={cn(
                  'flex min-h-11 items-center justify-center gap-2 rounded-full px-4 text-sm font-bold transition-colors',
                  tab === active ? 'bg-ink text-paper shadow-card' : 'text-muted-foreground hover:text-foreground'
                )}
              >
                {t(`tabs.${tab}`)}
                <NavBadge count={count} />
                <NavBadgeLabel count={count} />
              </Link>
            </li>
          );
        })}
      </ul>
    </nav>
  );
}

function PagedRows<T>({
  list,
  label,
  empty,
  children,
}: {
  list: PagedList<T>;
  label: string;
  empty: ReactNode;
  children: (items: T[]) => ReactNode;
}) {
  if (list.status === 'loading' || list.status === 'idle') return <ListSkeleton count={4} />;
  if (list.status === 'error') return <ListErrorState onRetry={list.retry} />;
  if (list.items.length === 0) return <>{empty}</>;
  return (
    <ListGrid
      label={label}
      hasMore={list.hasMore}
      loadingMore={list.loadingMore}
      onLoadMore={list.loadMore}
      loadMoreError={list.loadMoreError}
      onRetry={list.retry}
    >
      {children(list.items)}
    </ListGrid>
  );
}

/** Failures after which the row is wrong anyway (gone, answered elsewhere…): refresh. */
const isStale = (result: ApiResult<unknown>) => {
  const reason = groupErrorReason(result);
  return (
    reason === 'member_not_found' || reason === 'not_pending' || reason === 'not_active' || reason === 'is_owner'
  );
};

function RolePill({ role }: { role: GroupRole }) {
  const t = useTranslations('groups.roles');
  if (role === 'member') return null;
  return <StatusPill tone="manager">{t(role)}</StatusPill>;
}

type Confirm = { kind: 'transfer_ownership' | 'remove'; member: GroupMember } | null;

function ActiveMembers({
  groupId,
  viewerRole,
  onRoleChange,
}: {
  groupId: string;
  viewerRole: GroupRole | null;
  onRoleChange: () => void;
}) {
  const t = useTranslations('groups.members');
  const { user } = useAuth();
  const list = usePagedList<GroupMember>(`/api/private/groups/${encodeURIComponent(groupId)}/members`, { status: 'active' });
  const actions = useGroupMemberActions(groupId);
  const [confirm, setConfirm] = useState<Confirm>(null);

  const patchRow = (userId: string, patch: Partial<GroupMember>) =>
    list.setItems((items) => items.map((m) => (m.userId === userId ? { ...m, ...patch } : m)));

  const manage = async (member: GroupMember, action: GroupMemberAction) => {
    const res = await actions.manage(member.userId, action, member.name);
    if (!res.ok) {
      if (isStale(res)) list.reload();
      return;
    }
    if (action === 'transfer_ownership') {
      list.reload();
      onRoleChange();
    } else if (res.data.member) {
      patchRow(member.userId, { role: res.data.member.role });
    }
  };

  const remove = async (member: GroupMember) => {
    const res = await actions.remove(member.userId, member.name);
    if (res.ok || isStale(res)) list.setItems((items) => items.filter((m) => m.userId !== member.userId));
  };

  return (
    <>
      <PagedRows
        list={list}
        label={t('tabs.active')}
        empty={<ListEmptyState icon={<UsersRound />} title={t('activeEmpty')} />}
      >
        {(items) =>
          items.map((member) => {
            const self = member.userId === user?.id;
            const can = (action: GroupMemberAction | 'remove') => !self && canManageMember(viewerRole, member, action);
            const rowBusy = actions.busy?.key === member.userId;
            const buttons = [
              can('promote') && (
                <Button
                  key="promote"
                  variant="outline"
                  className={rowButton}
                  aria-label={t('promoteNamed', { name: member.name })}
                  loading={rowBusy && actions.busy?.action === 'promote'}
                  disabled={actions.busy !== null}
                  onClick={() => void manage(member, 'promote')}
                >
                  <ArrowUp aria-hidden="true" />
                  {t('promote')}
                </Button>
              ),
              can('demote') && (
                <Button
                  key="demote"
                  variant="outline"
                  className={rowButton}
                  aria-label={t('demoteNamed', { name: member.name })}
                  loading={rowBusy && actions.busy?.action === 'demote'}
                  disabled={actions.busy !== null}
                  onClick={() => void manage(member, 'demote')}
                >
                  <ArrowDown aria-hidden="true" />
                  {t('demote')}
                </Button>
              ),
              can('transfer_ownership') && (
                <Button
                  key="transfer"
                  variant="outline"
                  className={rowButton}
                  aria-label={t('transferNamed', { name: member.name })}
                  loading={rowBusy && actions.busy?.action === 'transfer_ownership'}
                  disabled={actions.busy !== null}
                  onClick={() => setConfirm({ kind: 'transfer_ownership', member })}
                >
                  <Crown aria-hidden="true" />
                  {t('transfer')}
                </Button>
              ),
              can('remove') && (
                <Button
                  key="remove"
                  variant="outline"
                  className={cn(rowButton, 'text-destructive')}
                  aria-label={t('removeNamed', { name: member.name })}
                  loading={rowBusy && actions.busy?.action === 'remove'}
                  disabled={actions.busy !== null}
                  onClick={() => setConfirm({ kind: 'remove', member })}
                >
                  <UserMinus aria-hidden="true" />
                  {t('remove')}
                </Button>
              ),
            ].filter(Boolean);
            return (
              <UserListCard
                key={member.userId}
                user={member}
                aside={<RolePill role={member.role} />}
                footer={buttons.length ? <div className="flex flex-wrap gap-2">{buttons}</div> : undefined}
              />
            );
          })
        }
      </PagedRows>

      <ConfirmDialog
        open={confirm?.kind === 'transfer_ownership'}
        onOpenChange={(open) => !open && setConfirm(null)}
        title={t('confirmTransfer.title', { name: confirm?.member.name ?? '' })}
        description={t('confirmTransfer.description')}
        confirmText={t('confirmTransfer.confirm')}
        cancelText={t('cancel')}
        onConfirm={() => confirm && void manage(confirm.member, 'transfer_ownership')}
      />
      <ConfirmDialog
        open={confirm?.kind === 'remove'}
        onOpenChange={(open) => !open && setConfirm(null)}
        title={t('confirmRemove.title', { name: confirm?.member.name ?? '' })}
        description={t('confirmRemove.description')}
        confirmText={t('confirmRemove.confirm')}
        cancelText={t('cancel')}
        variant="destructive"
        onConfirm={() => confirm && void remove(confirm.member)}
      />
    </>
  );
}

function PendingRequests({
  groupId,
  viewerRole,
  onPendingChange,
}: {
  groupId: string;
  viewerRole: GroupRole | null;
  onPendingChange: (delta: number) => void;
}) {
  const t = useTranslations('groups.members');
  const format = useFormatter();
  const list = usePagedList<GroupMember>(`/api/private/groups/${encodeURIComponent(groupId)}/members`, { status: 'pending' });
  const actions = useGroupMemberActions(groupId);

  const respond = async (member: GroupMember, action: 'approve' | 'reject') => {
    const res = await actions.manage(member.userId, action, member.name);
    if (res.ok || isStale(res)) {
      list.setItems((items) => items.filter((m) => m.userId !== member.userId));
      onPendingChange(-1);
    }
  };

  return (
    <PagedRows
      list={list}
      label={t('tabs.requests')}
      empty={<ListEmptyState icon={<Inbox />} title={t('requestsEmpty.title')} body={t('requestsEmpty.body')} />}
    >
      {(items) =>
        items.map((member) => {
          const rowBusy = actions.busy?.key === member.userId;
          return (
            <UserListCard
              key={member.userId}
              user={member}
              footer={
                <div className="flex flex-wrap items-center gap-2">
                  <p className="mr-auto w-full text-xs text-muted-foreground sm:w-auto">
                    {t('requestedOn', {
                      date: format.dateTime(new Date(member.requestedAt ?? member.joinedAt), { day: 'numeric', month: 'short' }),
                    })}
                  </p>
                  {canManageMember(viewerRole, member, 'reject') && (
                    <Button
                      variant="outline"
                      className={rowButton}
                      aria-label={t('rejectNamed', { name: member.name })}
                      loading={rowBusy && actions.busy?.action === 'reject'}
                      disabled={actions.busy !== null}
                      onClick={() => void respond(member, 'reject')}
                    >
                      <X aria-hidden="true" />
                      {t('reject')}
                    </Button>
                  )}
                  {canManageMember(viewerRole, member, 'approve') && (
                    <Button
                      className={rowButton}
                      aria-label={t('approveNamed', { name: member.name })}
                      loading={rowBusy && actions.busy?.action === 'approve'}
                      disabled={actions.busy !== null}
                      onClick={() => void respond(member, 'approve')}
                    >
                      <Check aria-hidden="true" />
                      {t('approve')}
                    </Button>
                  )}
                </div>
              }
            />
          );
        })
      }
    </PagedRows>
  );
}

/** Invite people (friends first, anyone by name) and the group's pending invitations. */
function Invitations({ groupId }: { groupId: string }) {
  const t = useTranslations('groups.members');
  const format = useFormatter();
  const pending = usePagedList<GroupInvitation>(`/api/private/groups/${encodeURIComponent(groupId)}/invitations`, {});
  const actions = useGroupMemberActions(groupId);
  const [query, setQuery] = useState('');
  const q = useDebouncedValue(query.trim(), 300);
  const friends = usePagedList<UserSummary>('/api/private/friends', q ? null : {}, { pageSize: 12 });
  const people = usePagedList<UserSummary>('/api/private/users', q ? { q } : null, { pageSize: 12 });
  const results = q ? people : friends;
  const invitedIds = new Set(pending.items.map((i) => i.invitee?.userId).filter(Boolean));

  const invite = async (person: UserSummary) => {
    const res = await actions.invite(person.userId, person.name);
    if (!res.ok) return;
    pending.setItems((items) => (items.some((i) => i.id === res.data.id) ? items : [res.data, ...items]));
  };

  const cancel = useCallback(
    async (invitation: GroupInvitation) => {
      const res = await actions.cancelInvitation(invitation.id, invitation.invitee?.name ?? '');
      const reason = groupErrorReason(res);
      if (res.ok || reason === 'not_pending' || res.status === 404) {
        pending.setItems((items) => items.filter((i) => i.id !== invitation.id));
      }
    },
    [actions, pending]
  );

  return (
    <div className="space-y-8">
      <section aria-labelledby="invite-title" className="space-y-4">
        <h2 id="invite-title" className="flex items-center gap-2 text-xl font-extrabold">
          <MailPlus className="size-5 text-primary" aria-hidden="true" />
          {t('inviteTitle')}
        </h2>
        <form role="search" onSubmit={(e) => e.preventDefault()} className="max-w-md">
          <Field id="invite-search" label={t('inviteSearch')} hint={t('inviteHint')}>
            {(aria) => (
              <TextInput
                {...aria}
                type="search"
                autoComplete="off"
                enterKeyHint="search"
                maxLength={100}
                placeholder={t('invitePlaceholder')}
                value={query}
                onChange={(e) => setQuery(e.target.value)}
              />
            )}
          </Field>
        </form>
        <PagedRows
          list={results}
          label={q ? t('inviteResults') : t('inviteFriends')}
          empty={
            <ListEmptyState
              headingLevel={3}
              icon={<Search />}
              title={q ? t('inviteNoResults') : t('inviteNoFriends')}
            />
          }
        >
          {(items) =>
            items.map((person) => {
              const invited = invitedIds.has(person.userId);
              return (
                <UserListCard
                  key={person.userId}
                  user={person}
                  action={
                    <ListCardAction
                      label={invited ? t('invited', { name: person.name }) : t('inviteNamed', { name: person.name })}
                      icon={invited ? <Check /> : <MailPlus />}
                      done={invited}
                      disabled={invited || actions.busy !== null}
                      onClick={() => void invite(person)}
                    />
                  }
                />
              );
            })
          }
        </PagedRows>
      </section>

      <section aria-labelledby="pending-invitations-title" className="space-y-4">
        <h2 id="pending-invitations-title" className="flex items-center gap-2 text-xl font-extrabold">
          <Mail className="size-5 text-primary" aria-hidden="true" />
          {t('pendingTitle')}
        </h2>
        <PagedRows
          list={pending}
          label={t('pendingTitle')}
          empty={<ListEmptyState headingLevel={3} icon={<Mail />} title={t('pendingEmpty')} />}
        >
          {(items) =>
            items
              .filter((invitation) => invitation.invitee)
              .map((invitation) => {
                const invitee = invitation.invitee as UserSummary;
                return (
                  <UserListCard
                    key={invitation.id}
                    user={invitee}
                    footer={
                      <div className="flex flex-wrap items-center gap-2">
                        <p className="mr-auto w-full truncate text-xs text-muted-foreground sm:w-auto">
                          {t('invitedOn', {
                            date: format.dateTime(new Date(invitation.createdAt), { day: 'numeric', month: 'short' }),
                          })}
                          {invitation.inviter ? ` · ${t('invitedByName', { name: invitation.inviter.name })}` : ''}
                        </p>
                        <Button
                          variant="outline"
                          className={rowButton}
                          aria-label={t('cancelInvitationNamed', { name: invitee.name })}
                          loading={actions.busy?.key === invitation.id}
                          disabled={actions.busy !== null}
                          onClick={() => void cancel(invitation)}
                        >
                          <X aria-hidden="true" />
                          {t('cancelInvitation')}
                        </Button>
                      </div>
                    }
                  />
                );
              })
          }
        </PagedRows>
      </section>
    </div>
  );
}
