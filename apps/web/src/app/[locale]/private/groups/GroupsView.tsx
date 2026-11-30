'use client';

import { useCallback, type ReactNode } from 'react';
import Link from 'next/link';
import { usePathname, useSearchParams } from 'next/navigation';
import { ArrowDownAZ, Check, Compass, Mail, Search, UsersRound, X } from 'lucide-react';
import { useLocale, useTranslations } from 'next-intl';
import type { GroupInvitation, GroupSort, GroupSummary } from '@rutamigo/config';
import { cn } from '@rutamigo/ui';
import { GroupCard } from '@/components/groups/GroupCard';
import { GroupFilters } from '@/components/groups/GroupFilters';
import { SuggestGroupLink } from '@/components/groups/SuggestGroupLink';
import { ListEmptyState, ListErrorState, ListGrid, ListSkeleton } from '@/components/ui/ListGrid';
import { Button, buttonClass } from '@/components/ui/form';
import { useGroupMembership } from '@/hooks/useGroupMembership';
import { usePagedList, type PagedList } from '@/hooks/usePagedList';
import { useUrlFilters } from '@/hooks/useUrlFilters';
import { useUrlParam } from '@/hooks/useUrlParam';
import {
  GROUPS_TABS,
  GROUP_FILTER_DEFAULTS,
  GROUP_SORTS,
  GROUP_SORT_PARAM,
  groupErrorReason,
  groupListParams,
  privateGroupPath,
  readGroupSort,
  readGroupsTab,
  type GroupsTab,
} from '@/lib/groups';

const MINE_PARAMS = { mine: true };
const NO_PARAMS = {};

/**
 * Groups: "My groups" (received invitations on top, then the groups I belong to with my role)
 * and "Discover" (search with filters kept in the URL). `?tab=discover` picks the tab.
 */
export function GroupsView() {
  const t = useTranslations('groups');
  const locale = useLocale();
  const searchParams = useSearchParams();
  const tab = readGroupsTab(searchParams.get('tab'));

  return (
    <div className="mx-auto max-w-5xl">
      <div className="flex flex-wrap items-end justify-between gap-3">
        <div>
          <h1 className="text-3xl font-black sm:text-4xl">{t('title')}</h1>
          <p className="mt-2 text-muted-foreground">{t('subtitle')}</p>
        </div>
        <div className="flex flex-wrap items-center gap-2">
          <Link
            href={`/${locale}/private/groups/suggestions`}
            className="inline-flex min-h-11 items-center gap-2 rounded-full px-3 text-sm font-bold text-primary hover:bg-primary-soft"
          >
            {t('suggestions.link')}
          </Link>
          <SuggestGroupLink />
        </div>
      </div>

      <GroupsTabs active={tab} />

      <div className="mt-6">{tab === 'mine' ? <MyGroupsTab /> : <DiscoverTab />}</div>
    </div>
  );
}

function GroupsTabs({ active }: { active: GroupsTab }) {
  const t = useTranslations('groups');
  const pathname = usePathname();
  return (
    <nav aria-label={t('tabsLabel')} className="mt-6 overflow-x-auto">
      <ul className="flex min-w-max gap-1 rounded-full bg-muted p-1">
        {GROUPS_TABS.map((tab) => (
          <li key={tab} className="flex-1">
            <Link
              href={tab === 'mine' ? pathname : `${pathname}?tab=${tab}`}
              replace
              scroll={false}
              aria-current={tab === active ? 'page' : undefined}
              className={cn(
                'flex min-h-11 items-center justify-center gap-2 rounded-full px-4 text-sm font-bold transition-colors',
                tab === active ? 'bg-ink text-paper shadow-card' : 'text-muted-foreground hover:text-foreground'
              )}
            >
              {t(`tabs.${tab}`)}
            </Link>
          </li>
        ))}
      </ul>
    </nav>
  );
}

function GroupList({
  list,
  label,
  empty,
  showRole = false,
}: {
  list: PagedList<GroupSummary>;
  label: string;
  empty: ReactNode;
  showRole?: boolean;
}) {
  const locale = useLocale();
  if (list.status === 'loading' || list.status === 'idle') return <ListSkeleton />;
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
      {list.items.map((group) => (
        <GroupCard key={group.id} group={group} href={privateGroupPath(locale, group.slug)} showRole={showRole} />
      ))}
    </ListGrid>
  );
}

function MyGroupsTab() {
  const t = useTranslations('groups');
  const pathname = usePathname();
  const list = usePagedList<GroupSummary>('/api/private/groups', MINE_PARAMS);

  return (
    <div className="space-y-8">
      <ReceivedInvitations onJoined={list.reload} />
      <section aria-labelledby="my-groups-title" className="space-y-4">
        <h2 id="my-groups-title" className="text-xl font-extrabold">
          {t('mine.title')}
        </h2>
        <GroupList
          list={list}
          label={t('mine.title')}
          showRole
          empty={
            <ListEmptyState
              icon={<UsersRound />}
              title={t('mine.empty.title')}
              body={t('mine.empty.body')}
              action={
                <Link href={`${pathname}?tab=discover`} replace className={buttonClass('sun')}>
                  <Compass aria-hidden="true" />
                  {t('mine.empty.action')}
                </Link>
              }
            />
          }
        />
      </section>
    </div>
  );
}

/** Pending invitations I received, with Accept / Decline right on the card. Hidden when none. */
function ReceivedInvitations({ onJoined }: { onJoined: () => void }) {
  const t = useTranslations('groups.invitations');
  const list = usePagedList<GroupInvitation>('/api/private/group-invitations', NO_PARAMS);
  const remove = useCallback(
    (id: string) => list.setItems((items) => items.filter((item) => item.id !== id)),
    [list]
  );

  if (list.status !== 'ready' || list.items.length === 0) return null;
  return (
    <section aria-labelledby="received-invitations-title" className="space-y-4">
      <h2 id="received-invitations-title" className="flex items-center gap-2 text-xl font-extrabold">
        <Mail className="size-5 text-primary" aria-hidden="true" />
        {t('receivedTitle')}
      </h2>
      <ListGrid
        label={t('receivedTitle')}
        hasMore={list.hasMore}
        loadingMore={list.loadingMore}
        onLoadMore={list.loadMore}
        loadMoreError={list.loadMoreError}
        onRetry={list.retry}
      >
        {list.items.map((invitation) => (
          <InvitationCard
            key={invitation.id}
            invitation={invitation}
            onDone={(accepted) => {
              remove(invitation.id);
              if (accepted) onJoined();
            }}
          />
        ))}
      </ListGrid>
    </section>
  );
}

const rowButton = 'h-11 flex-1 px-4 text-sm sm:flex-none';

function InvitationCard({ invitation, onDone }: { invitation: GroupInvitation; onDone: (accepted: boolean) => void }) {
  const t = useTranslations('groups.invitations');
  const locale = useLocale();
  const actions = useGroupMembership(invitation.group.id);
  const name = invitation.group.name;

  const respond = async (accept: boolean) => {
    const res = accept ? await actions.acceptInvitation(invitation.id) : await actions.declineInvitation(invitation.id);
    if (res.ok) return onDone(accept);
    // Answered elsewhere or withdrawn: the card is stale either way.
    const reason = groupErrorReason(res);
    if (reason === 'not_pending' || reason === 'invitation_not_found') onDone(false);
  };

  return (
    <GroupCard
      group={invitation.group}
      href={privateGroupPath(locale, invitation.group.slug)}
      layout="compact"
      highlighted
      footer={
        <div className="flex flex-wrap items-center gap-2">
          <p className="mr-auto w-full truncate text-xs text-muted-foreground sm:w-auto">
            {invitation.inviter ? t('invitedBy', { name: invitation.inviter.name }) : t('invited')}
          </p>
          <Button
            variant="outline"
            className={rowButton}
            aria-label={t('declineNamed', { name })}
            disabled={actions.busy !== null}
            loading={actions.busy === 'decline'}
            onClick={() => void respond(false)}
          >
            <X aria-hidden="true" />
            {t('decline')}
          </Button>
          <Button
            className={rowButton}
            aria-label={t('acceptNamed', { name })}
            disabled={actions.busy !== null}
            loading={actions.busy === 'accept'}
            onClick={() => void respond(true)}
          >
            <Check aria-hidden="true" />
            {t('accept')}
          </Button>
        </div>
      }
    />
  );
}

function DiscoverTab() {
  const t = useTranslations('groups');
  const filters = useUrlFilters(GROUP_FILTER_DEFAULTS);
  const [sortParam, setSortParam] = useUrlParam(GROUP_SORT_PARAM);
  const sort = readGroupSort(sortParam);
  const list = usePagedList<GroupSummary>('/api/private/groups', groupListParams(filters.applied, sort));

  return (
    <div className="space-y-6">
      <GroupFilters filters={filters} idPrefix="groups-filter" />
      <SortToggle value={sort} onChange={(next) => setSortParam(next === 'name' ? null : next)} />
      <GroupList
        list={list}
        label={t('discover.resultsLabel')}
        empty={
          filters.hasApplied ? (
            <ListEmptyState
              icon={<Search />}
              title={t('discover.noResults.title')}
              body={t('discover.noResults.body')}
              action={<SuggestGroupLink variant="outline" />}
            />
          ) : (
            <ListEmptyState
              icon={<Compass />}
              title={t('discover.empty.title')}
              body={t('discover.empty.body')}
              action={<SuggestGroupLink />}
            />
          )
        }
      />
    </div>
  );
}

/** Name / Most members, as pressed buttons (`?sort=members` in the URL). */
function SortToggle({ value, onChange }: { value: GroupSort; onChange: (sort: GroupSort) => void }) {
  const t = useTranslations('groups.discover.sort');
  return (
    <div role="group" aria-labelledby="groups-sort-label" className="flex flex-wrap items-center gap-2">
      <span id="groups-sort-label" className="text-sm font-bold text-muted-foreground">
        {t('label')}
      </span>
      <div className="flex gap-1 rounded-full bg-muted p-1">
        {GROUP_SORTS.map((sort) => (
          <button
            key={sort}
            type="button"
            aria-pressed={sort === value}
            onClick={() => sort !== value && onChange(sort)}
            className={cn(
              'inline-flex min-h-11 items-center gap-2 rounded-full px-4 text-sm font-bold transition-colors',
              sort === value ? 'bg-ink text-paper shadow-card' : 'text-muted-foreground hover:text-foreground'
            )}
          >
            {sort === 'members' ? <UsersRound className="size-4" aria-hidden="true" /> : <ArrowDownAZ className="size-4" aria-hidden="true" />}
            {t(sort)}
          </button>
        ))}
      </div>
    </div>
  );
}
