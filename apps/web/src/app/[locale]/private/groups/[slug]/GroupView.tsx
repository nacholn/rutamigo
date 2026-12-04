'use client';

import { useCallback, useEffect, useState } from 'react';
import Link from 'next/link';
import { useSearchParams } from 'next/navigation';
import {
  CalendarPlus,
  Check,
  ChevronRight,
  Compass,
  LogOut,
  MessageCircle,
  Repeat,
  Settings,
  UserPlus,
  X,
} from 'lucide-react';
import { useLocale, useTranslations } from 'next-intl';
import { isGroupManager, type GroupOverview } from '@rutamigo/config';
import { ConfirmDialog } from '@rutamigo/ui';
import { GroupAbout, GroupGallery, GroupHero } from '@/components/groups/GroupHero';
import { GroupMainImageEditor } from '@/components/groups/GroupMainImageEditor';
import { groupSeriesPath } from '@/lib/meetup-series';
import { GroupNotFound, GroupPageSkeleton, GroupSection } from '@/components/groups/GroupStates';
import { GroupMeetupsSection } from '@/components/meetups/GroupMeetupsSection';
import { GroupRoutesSection } from '@/components/routes/GroupRoutesSection';
import { JoinConfirmDialog } from '@/components/groups/JoinConfirmDialog';
import { PageSubfooter } from '@/components/layout/ShellSlots';
import { UserAvatar } from '@/components/people/UserAvatar';
import { userProfilePath } from '@/components/people/UserListCard';
import { DetailSubheader, detailSubheaderAction } from '@/components/ui/DetailSubheader';
import { ListErrorState } from '@/components/ui/ListGrid';
import { Alert, Button, buttonClass } from '@/components/ui/form';
import { useGroupMembership, useJoinConfirmation } from '@/hooks/useGroupMembership';
import { useGroupOverview } from '@/hooks/useGroupOverview';
import { useGuardedRouter } from '@/hooks/useGuardedRouter';
import { groupErrorKey, groupErrorReason, groupPrimaryAction, privateGroupPath } from '@/lib/groups';
import { entityChatPath } from '@/lib/chat';
import { newMeetupPath } from '@/lib/meetups';

const subfooterButton = 'flex-1 sm:flex-none';
/** Three actions share the bar at 360px: a smaller label there. */
const memberButton = `${subfooterButton} px-4 text-sm sm:px-6 sm:text-base`;

/**
 * A group (GET /api/private/groups/:slug/overview): hero, about, members, next meetup + meetups
 * and, in the subfooter, the one action the viewer's membership allows (join, request, cancel
 * the request, answer an invitation; members get Chat + Create meetup, managers also Manage).
 * `?tab=requests` (join-request notifications) goes on to the members page.
 */
export function GroupView({ slug }: { slug: string }) {
  const locale = useLocale();
  const t = useTranslations('groups');
  const searchParams = useSearchParams();
  const router = useGuardedRouter();
  const { state, reload, update } = useGroupOverview(slug);
  const listHref = `/${locale}/private/groups`;

  const wantsRequests = searchParams.get('tab') === 'requests';
  useEffect(() => {
    if (wantsRequests) router.replace(`${privateGroupPath(locale, slug)}/members?tab=requests`);
  }, [wantsRequests, router, locale, slug]);

  if (state.status === 'loading' || wantsRequests) return <GroupPageSkeleton />;

  if (state.status === 'notFound') {
    return (
      <div className="mx-auto max-w-3xl">
        <DetailSubheader title={t('title')} backFallbackHref={listHref} />
        <GroupNotFound
          action={
            <Link href={`${listHref}?tab=discover`} className={buttonClass('sun')}>
              <Compass aria-hidden="true" />
              {t('notFound.action')}
            </Link>
          }
        />
      </div>
    );
  }

  if (state.status === 'error') {
    return (
      <div className="mx-auto max-w-3xl">
        <DetailSubheader title={t('title')} backFallbackHref={listHref} />
        <ListErrorState title={t('loadError')} onRetry={() => void reload()} />
      </div>
    );
  }

  return (
    <ReadyGroup
      overview={state.overview}
      onUpdate={update}
      onReload={() => void reload({ silent: true })}
      onGone={() => router.push(listHref)}
    />
  );
}

function ReadyGroup({
  overview,
  onUpdate,
  onReload,
  onGone,
}: {
  overview: GroupOverview;
  onUpdate: (patch: (o: GroupOverview) => GroupOverview) => void;
  onReload: () => void;
  /** After leaving a private group (or declining its invitation) it is no longer visible. */
  onGone: () => void;
}) {
  const t = useTranslations('groups');
  const seriesT = useTranslations('series');
  const locale = useLocale();
  const actions = useGroupMembership(overview.id);
  const [confirmLeave, setConfirmLeave] = useState(false);
  const [leaveError, setLeaveError] = useState<'ownerMustTransfer' | 'ownerCannotLeave' | null>(null);

  const primary = groupPrimaryAction(overview);
  const role = overview.membership?.status === 'active' ? overview.membership.role : null;
  const manager = isGroupManager(role);
  const groupHref = privateGroupPath(locale, overview.slug);
  const chatHref = entityChatPath(locale, overview.conversationId, { kind: 'group', groupId: overview.id }, primary === 'member');
  const membersHref = `${groupHref}/members`;
  const isPrivate = overview.visibility === 'private';

  const join = useCallback(async () => {
    const res = await actions.join();
    if (!res.ok) {
      if (groupErrorReason(res) === 'group_not_found') onGone();
      return;
    }
    onUpdate((o) => ({ ...o, membership: res.data.membership, pendingInvitationId: null }));
    if (res.data.membership.status === 'active') onReload();
  }, [actions, onUpdate, onReload, onGone]);

  const confirmation = useJoinConfirmation(overview.showJoinConfirmation, join);

  const cancelRequest = async () => {
    const res = await actions.cancelRequest();
    if (!res.ok) return;
    if (isPrivate) return onGone();
    onUpdate((o) => ({ ...o, membership: null }));
  };

  const respond = async (accept: boolean) => {
    if (!overview.pendingInvitationId) return onReload();
    const id = overview.pendingInvitationId;
    const res = accept ? await actions.acceptInvitation(id) : await actions.declineInvitation(id);
    if (!res.ok) {
      const reason = groupErrorReason(res);
      if (reason === 'not_pending' || reason === 'invitation_not_found') onReload();
      return;
    }
    if (accept) return onReload();
    if (isPrivate && overview.membership?.status !== 'pending') return onGone();
    onUpdate((o) => ({ ...o, pendingInvitationId: null }));
  };

  const leave = async () => {
    setLeaveError(null);
    const res = await actions.leave();
    if (!res.ok) {
      const key = groupErrorKey(res);
      if (key === 'ownerMustTransfer' || key === 'ownerCannotLeave') setLeaveError(key);
      return;
    }
    if (isPrivate) return onGone();
    onUpdate((o) => ({ ...o, membership: null, memberCount: Math.max(0, o.memberCount - 1) }));
    onReload();
  };

  const notice =
    primary === 'respond_invitation'
      ? t('notice.invited')
      : primary === 'cancel_request'
        ? t('notice.pending')
        : role
          ? t('notice.member', { role: t(`roles.${role}`) })
          : null;

  return (
    <div className="mx-auto max-w-3xl space-y-2 sm:space-y-3">
      <DetailSubheader
        title={overview.name}
        backFallbackHref={`/${locale}/private/groups`}
        actions={
          manager ? (
            <Link href={membersHref} aria-label={t('manage')} className={detailSubheaderAction}>
              <Settings aria-hidden="true" />
              <span className="hidden md:inline">{t('manage')}</span>
            </Link>
          ) : undefined
        }
      />

      <GroupHero group={overview}>{notice && <Alert tone="info">{notice}</Alert>}</GroupHero>

      <GroupAbout group={overview} />

      <MembersCard overview={overview} membersHref={membersHref} manager={manager} />

      <GroupMeetupsSection groupId={overview.id} groupSlug={overview.slug} isMember={primary === 'member'} />

      <GroupRoutesSection groupId={overview.id} groupSlug={overview.slug} limit={4} />

      {role && (
        <Link
          href={groupSeriesPath(locale, overview.slug)}
          className="flex min-h-14 items-center gap-3 rounded-lg border border-border bg-card px-4 py-3 font-bold shadow-card transition-colors hover:bg-muted"
        >
          <Repeat className="size-5 shrink-0 text-secondary" aria-hidden="true" />
          <span className="min-w-0 flex-1">
            <span className="block">{seriesT('groupLink')}</span>
            <span className="block truncate text-sm font-normal text-muted-foreground">{seriesT('groupLinkHint')}</span>
          </span>
          <ChevronRight className="size-5 shrink-0 text-muted-foreground" aria-hidden="true" />
        </Link>
      )}

      <GroupGallery images={overview.images} />

      {manager && (
        <GroupMainImageEditor
          groupId={overview.id}
          groupName={overview.name}
          pathBase={overview.mainImagePathBase}
          onChange={(mainImagePathBase) => onUpdate((o) => ({ ...o, mainImagePathBase, mainImageCredit: null }))}
        />
      )}

      {role && (
        <div className="space-y-3 border-t border-border pt-6">
          {leaveError && (
            <Alert>
              {t(`errors.${leaveError}`)}{' '}
              {leaveError === 'ownerMustTransfer' && (
                <Link href={membersHref} className="underline">
                  {t('leave.goToMembers')}
                </Link>
              )}
            </Alert>
          )}
          <div className="flex justify-center">
            <Button
              variant="ghost"
              className="text-destructive"
              onClick={() => setConfirmLeave(true)}
              loading={actions.busy === 'leave'}
              disabled={actions.busy !== null}
            >
              <LogOut aria-hidden="true" />
              {t('leave.button')}
            </Button>
          </div>
          {role === 'owner' && <p className="text-center text-sm text-muted-foreground">{t('leave.ownerHint')}</p>}
        </div>
      )}

      <ConfirmDialog
        open={confirmLeave}
        onOpenChange={setConfirmLeave}
        title={t('leave.title', { name: overview.name })}
        description={t(isPrivate ? 'leave.descriptionPrivate' : 'leave.description')}
        confirmText={t('leave.confirm')}
        cancelText={t('leave.cancel')}
        variant="destructive"
        onConfirm={() => void leave()}
      />
      <JoinConfirmDialog
        confirmation={confirmation}
        groupName={overview.name}
        approval={overview.joinPolicy === 'approval'}
      />

      <PageSubfooter>
        {primary === 'join' && (
          <Button variant="sun" className={subfooterButton} onClick={confirmation.start} loading={actions.busy === 'join'}>
            <UserPlus aria-hidden="true" />
            {t('actions.join')}
          </Button>
        )}
        {primary === 'request' && (
          <Button variant="sun" className={subfooterButton} onClick={confirmation.start} loading={actions.busy === 'join'}>
            <UserPlus aria-hidden="true" />
            {t('actions.request')}
          </Button>
        )}
        {primary === 'cancel_request' && (
          <Button
            variant="outline"
            className={subfooterButton}
            onClick={() => void cancelRequest()}
            loading={actions.busy === 'cancel'}
          >
            <X aria-hidden="true" />
            {t('actions.cancelRequest')}
          </Button>
        )}
        {primary === 'respond_invitation' && (
          <>
            <Button
              variant="outline"
              className={subfooterButton}
              onClick={() => void respond(false)}
              loading={actions.busy === 'decline'}
              disabled={actions.busy !== null}
            >
              <X aria-hidden="true" />
              {t('actions.declineInvitation')}
            </Button>
            <Button
              variant="sun"
              className={subfooterButton}
              onClick={() => void respond(true)}
              loading={actions.busy === 'accept'}
              disabled={actions.busy !== null}
            >
              <Check aria-hidden="true" />
              {t('actions.acceptInvitation')}
            </Button>
          </>
        )}
        {primary === 'member' && (
          <>
            {manager && (
              <Link href={membersHref} aria-label={t('manage')} className={buttonClass('outline', 'w-12 shrink-0 px-0 sm:w-auto sm:px-6')}>
                <Settings aria-hidden="true" />
                <span className="hidden sm:inline">{t('manage')}</span>
              </Link>
            )}
            <Link
              href={newMeetupPath(locale, overview.slug)}
              className={buttonClass('outline', memberButton)}
            >
              <CalendarPlus aria-hidden="true" />
              {t('actions.createMeetup')}
            </Link>
            {chatHref && (
              <Link href={chatHref} className={buttonClass('sun', memberButton)}>
                <MessageCircle aria-hidden="true" />
                {t('actions.chat')}
              </Link>
            )}
          </>
        )}
      </PageSubfooter>
    </div>
  );
}

function MembersCard({
  overview,
  membersHref,
  manager,
}: {
  overview: GroupOverview;
  membersHref: string;
  manager: boolean;
}) {
  const t = useTranslations('groups.membersCard');
  const locale = useLocale();
  const pending = overview.counts.pendingRequests ?? 0;

  return (
    <GroupSection
      title={t('title', { count: overview.counts.members })}
      action={
        <Link
          href={membersHref}
          className="inline-flex min-h-11 items-center gap-1 rounded-full px-3 text-sm font-bold text-primary hover:bg-primary-soft"
        >
          {t('seeAll')}
          <ChevronRight className="size-4" aria-hidden="true" />
        </Link>
      }
    >
      {overview.counts.admins > 0 && (
        <p className="mb-3 text-sm text-muted-foreground tabular">{t('admins', { count: overview.counts.admins })}</p>
      )}
      {overview.members.length === 0 ? (
        <p className="text-muted-foreground">{t('empty')}</p>
      ) : (
        <ul className="flex flex-wrap gap-2" aria-label={t('listLabel')}>
          {overview.members.map((member) => (
            <li key={member.userId}>
              <Link
                href={userProfilePath(locale, member.userId)}
                title={member.name}
                className="block rounded-full"
              >
                <UserAvatar name={member.name} sport={member.primarySport} pathBase={member.avatarPathBase} />
                <span className="sr-only">{member.name}</span>
              </Link>
            </li>
          ))}
        </ul>
      )}
      {manager && pending > 0 && (
        <Link
          href={`${membersHref}?tab=requests`}
          className="mt-4 flex min-h-11 items-center justify-between gap-2 rounded-xl bg-warning-soft px-4 py-2 text-sm font-bold text-foreground"
        >
          <span className="tabular">{t('pending', { count: pending })}</span>
          <ChevronRight className="size-4" aria-hidden="true" />
        </Link>
      )}
    </GroupSection>
  );
}
