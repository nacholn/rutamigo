'use client';

import { useCallback, useEffect, useId, useRef, useState } from 'react';
import Link from 'next/link';
import {
  Ban,
  CalendarCheck,
  ClipboardCheck,
  Flag,
  LogOut,
  MessageCircle,
  Pencil,
  Play,
  RotateCcw,
  Settings,
  UserPlus,
  X,
} from 'lucide-react';
import { useLocale, useTranslations } from 'next-intl';
import {
  MEETUP_CANCEL_REASON_MAX_LENGTH,
  MEETUP_CANCEL_REASON_MIN_LENGTH,
  MEETUP_GUEST_NAME_MAX_LENGTH,
  MEETUP_MAX_GUESTS_PER_PARTICIPANT,
  parseCancellationReason,
  parseGuestName,
  type MeetupDetail,
} from '@rutamigo/config';
import { ConfirmDialog, cn } from '@rutamigo/ui';
import { PageSubfooter } from '@/components/layout/ShellSlots';
import { Button, TextArea, TextInput, buttonClass } from '@/components/ui/form';
import { useAuth } from '@/contexts/AuthContext';
import { useJoinConfirmation } from '@/hooks/useGroupMembership';
import { useMeetupActions } from '@/hooks/useMeetupActions';
import { entityChatPath } from '@/lib/chat';
import {
  guestsLeftFor,
  meetupManageActions,
  meetupPrimaryAction,
  privateMeetupPath,
  type MeetupManageAction,
} from '@/lib/meetups';

/** lib/storage key of "don't ask again" before joining a meetup (`ask` groups). */
export const MEETUP_JOIN_SKIP_KEY = 'meetup_join_skip_confirm';

const barButton = 'flex-1 px-4 text-sm sm:flex-none sm:px-6 sm:text-base';

/**
 * Whether the viewer is in the meetup's chat (FEATURE_CHAT.md): organiser, signed up or on the
 * waitlist, or owner / admin of its group.
 */
export function inMeetupChat(meetup: MeetupDetail): boolean {
  if (meetup.isOrganizer || meetup.myStatus !== null) return true;
  const membership = meetup.group?.membership;
  return membership?.status === 'active' && (membership.role === 'owner' || membership.role === 'admin');
}

/**
 * The meetup page's subfooter: the one sign-up action the state allows (join / join the
 * waitlist / leave / leave the waitlist), "Add guest" with a seat, and the organiser's Manage
 * menu (edit, start, finish, attendance, cancel with a reason, reactivate).
 */
export function MeetupActionsBar({
  meetup,
  onChanged,
  now,
  onEditRequest,
}: {
  meetup: MeetupDetail;
  /** Refetch the detail after any change (permissions and counts move together). */
  onChanged: () => void;
  now?: Date;
  /** Replaces the Edit link (occurrences of a series ask "only this / this and following"). */
  onEditRequest?: () => void;
}) {
  const t = useTranslations('meetups');
  const locale = useLocale();
  const { user } = useAuth();
  const actions = useMeetupActions(meetup.id);
  const primary = meetupPrimaryAction(meetup);
  const manage = meetupManageActions(meetup, now);
  const guestsLeft = guestsLeftFor(meetup, user?.id ?? null, MEETUP_MAX_GUESTS_PER_PARTICIPANT);
  const href = privateMeetupPath(locale, meetup.id);
  const chatHref = entityChatPath(locale, meetup.conversationId, { kind: 'meetup', meetupId: meetup.id }, inMeetupChat(meetup));

  const [dialog, setDialog] = useState<'leave' | 'guest' | 'cancel' | 'reactivate' | null>(null);
  const [guestName, setGuestName] = useState('');
  const [reason, setReason] = useState('');
  const [menuOpen, setMenuOpen] = useState(false);
  const guestId = useId();
  const reasonId = useId();

  const join = useCallback(async () => {
    const res = await actions.join();
    if (res.ok) onChanged();
  }, [actions, onChanged]);
  const confirmation = useJoinConfirmation(meetup.group?.showJoinConfirmation ?? 'none', join, MEETUP_JOIN_SKIP_KEY);

  const after = async (result: Promise<{ ok: boolean }>) => {
    if ((await result).ok) onChanged();
  };

  const runManage = (action: MeetupManageAction) => {
    setMenuOpen(false);
    if (action === 'cancel') {
      setReason('');
      setDialog('cancel');
    } else if (action === 'reactivate') setDialog('reactivate');
    else if (action === 'start') void after(actions.start());
    else if (action === 'finish') void after(actions.finish());
    else if (action === 'edit') onEditRequest?.();
  };

  const reasonOk = parseCancellationReason(reason).ok;
  const guestOk = parseGuestName(guestName).ok;
  const waitlisted = primary === 'leave_waitlist';

  return (
    <>
      <PageSubfooter>
        {chatHref && (
          <Link
            href={chatHref}
            aria-label={t('actions.chat')}
            className={buttonClass('outline', 'w-12 shrink-0 px-0 sm:w-auto sm:px-6')}
          >
            <MessageCircle aria-hidden="true" />
            <span className="hidden sm:inline">{t('actions.chat')}</span>
          </Link>
        )}
        {waitlisted && meetup.myWaitlistPosition !== null && (
          <p className="mr-auto text-sm font-bold tabular">{t('actions.waitlistPosition', { position: meetup.myWaitlistPosition })}</p>
        )}
        {primary === 'none' && manage.length === 0 && guestsLeft === 0 && (
          <p className="mr-auto text-sm font-bold text-muted-foreground">{t(`actions.state.${stateNote(meetup)}`)}</p>
        )}
        {manage.length > 0 && <ManageMenu actions={manage} href={href} open={menuOpen} setOpen={setMenuOpen} onAction={runManage} busy={actions.busy !== null} editAsButton={Boolean(onEditRequest)} />}
        {guestsLeft > 0 && (
          <Button variant="outline" className={barButton} onClick={() => { setGuestName(''); setDialog('guest'); }} disabled={actions.busy !== null}>
            <UserPlus aria-hidden="true" />
            {t('actions.addGuest')}
          </Button>
        )}
        {(primary === 'leave' || primary === 'leave_waitlist') && (
          <Button variant="outline" className={barButton} onClick={() => setDialog('leave')} loading={actions.busy === 'leave'}>
            <LogOut aria-hidden="true" />
            {t(primary === 'leave' ? 'actions.leave' : 'actions.leaveWaitlist')}
          </Button>
        )}
        {(primary === 'join' || primary === 'join_waitlist') && (
          <Button variant="sun" className={barButton} onClick={confirmation.start} loading={actions.busy === 'join'}>
            <CalendarCheck aria-hidden="true" />
            {t(primary === 'join' ? 'actions.join' : 'actions.joinWaitlist')}
          </Button>
        )}
      </PageSubfooter>

      <ConfirmDialog
        open={confirmation.open}
        onOpenChange={confirmation.setOpen}
        title={t(primary === 'join_waitlist' ? 'joinDialog.waitlistTitle' : 'joinDialog.title', { title: meetup.title })}
        description={t(primary === 'join_waitlist' ? 'joinDialog.waitlistDescription' : 'joinDialog.description')}
        confirmText={t(primary === 'join_waitlist' ? 'actions.joinWaitlist' : 'actions.join')}
        cancelText={t('dialogs.cancel')}
        onConfirm={confirmation.confirm}
      >
        {confirmation.canSkip && (
          <label className="flex min-h-11 cursor-pointer items-center gap-3 text-sm font-semibold">
            <input
              type="checkbox"
              className="size-5 accent-primary"
              checked={confirmation.dontAskAgain}
              onChange={(e) => confirmation.setDontAskAgain(e.target.checked)}
            />
            {t('joinDialog.dontAskAgain')}
          </label>
        )}
      </ConfirmDialog>

      <ConfirmDialog
        open={dialog === 'leave'}
        onOpenChange={(open) => !open && setDialog(null)}
        title={t(waitlisted ? 'leaveDialog.waitlistTitle' : 'leaveDialog.title')}
        description={t(waitlisted ? 'leaveDialog.waitlistDescription' : 'leaveDialog.description')}
        confirmText={t(waitlisted ? 'actions.leaveWaitlist' : 'actions.leave')}
        cancelText={t('dialogs.cancel')}
        variant="destructive"
        onConfirm={() => void after(actions.leave(waitlisted))}
      />

      <ConfirmDialog
        open={dialog === 'guest'}
        onOpenChange={(open) => !open && setDialog(null)}
        title={t('guestDialog.title')}
        description={t('guestDialog.description', { max: MEETUP_MAX_GUESTS_PER_PARTICIPANT })}
        confirmText={t('guestDialog.confirm')}
        cancelText={t('dialogs.cancel')}
        confirmDisabled={!guestOk}
        onConfirm={() => {
          const parsed = parseGuestName(guestName);
          if (parsed.ok) void after(actions.addGuest(parsed.value));
        }}
      >
        <div className="space-y-1.5">
          <label htmlFor={guestId} className="block text-sm font-bold">
            {t('guestDialog.name')}
          </label>
          <TextInput
            id={guestId}
            autoComplete="off"
            maxLength={MEETUP_GUEST_NAME_MAX_LENGTH}
            value={guestName}
            onChange={(e) => setGuestName(e.target.value)}
          />
        </div>
      </ConfirmDialog>

      <ConfirmDialog
        open={dialog === 'cancel'}
        onOpenChange={(open) => !open && setDialog(null)}
        title={t('cancelDialog.title')}
        description={t('cancelDialog.description')}
        confirmText={t('cancelDialog.confirm')}
        cancelText={t('cancelDialog.keep')}
        variant="destructive"
        confirmDisabled={!reasonOk}
        onConfirm={() => {
          const parsed = parseCancellationReason(reason);
          if (parsed.ok) void after(actions.cancel(parsed.value));
        }}
      >
        <div className="space-y-1.5">
          <label htmlFor={reasonId} className="block text-sm font-bold">
            {t('cancelDialog.reason')}
          </label>
          <TextArea
            id={reasonId}
            value={reason}
            maxLength={MEETUP_CANCEL_REASON_MAX_LENGTH}
            aria-describedby={`${reasonId}-hint`}
            onChange={(e) => setReason(e.target.value)}
            className="min-h-20"
          />
          <p id={`${reasonId}-hint`} className="text-sm text-muted-foreground">
            {t('cancelDialog.reasonHint', { min: MEETUP_CANCEL_REASON_MIN_LENGTH })}
          </p>
        </div>
      </ConfirmDialog>

      <ConfirmDialog
        open={dialog === 'reactivate'}
        onOpenChange={(open) => !open && setDialog(null)}
        title={t('reactivateDialog.title')}
        description={t('reactivateDialog.description')}
        confirmText={t('actions.reactivate')}
        cancelText={t('dialogs.cancel')}
        onConfirm={() => void after(actions.reactivate())}
      />
    </>
  );
}

/** Why there is no button (shown alone in the subfooter). */
function stateNote(meetup: MeetupDetail): 'cancelled' | 'finished' | 'inProgress' | 'closed' {
  if (meetup.status === 'cancelled') return 'cancelled';
  if (meetup.status === 'finished') return 'finished';
  if (meetup.status === 'in_progress') return 'inProgress';
  return 'closed';
}

const MANAGE_ICONS: Record<MeetupManageAction, typeof Pencil> = {
  edit: Pencil,
  start: Play,
  finish: Flag,
  attendance: ClipboardCheck,
  cancel: Ban,
  reactivate: RotateCcw,
};

/** "Manage" button with a small menu above the subfooter (links for edit / attendance). */
function ManageMenu({
  actions,
  href,
  open,
  setOpen,
  onAction,
  busy,
  editAsButton = false,
}: {
  actions: MeetupManageAction[];
  href: string;
  open: boolean;
  setOpen: (open: boolean) => void;
  onAction: (action: MeetupManageAction) => void;
  busy: boolean;
  editAsButton?: boolean;
}) {
  const t = useTranslations('meetups.actions');
  const menuId = useId();
  const ref = useRef<HTMLDivElement>(null);

  useEffect(() => {
    if (!open) return;
    const onKey = (e: KeyboardEvent) => e.key === 'Escape' && setOpen(false);
    const onClick = (e: MouseEvent) => {
      if (ref.current && !ref.current.contains(e.target as Node)) setOpen(false);
    };
    document.addEventListener('keydown', onKey);
    document.addEventListener('mousedown', onClick);
    return () => {
      document.removeEventListener('keydown', onKey);
      document.removeEventListener('mousedown', onClick);
    };
  }, [open, setOpen]);

  const item =
    'flex min-h-12 w-full items-center gap-3 rounded-xl px-4 text-left text-base font-bold hover:bg-muted [&_svg]:size-5';

  return (
    <div ref={ref} className="relative mr-auto">
      <Button variant="outline" className="px-4" aria-expanded={open} aria-controls={menuId} onClick={() => setOpen(!open)} loading={busy}>
        {open ? <X aria-hidden="true" /> : <Settings aria-hidden="true" />}
        {t('manage')}
      </Button>
      {open && (
        <ul id={menuId} aria-label={t('manage')} className="absolute bottom-full left-0 mb-2 w-64 rounded-2xl border border-border bg-popover p-1 text-popover-foreground shadow-raised">
          {actions.map((action) => {
            const Icon = MANAGE_ICONS[action];
            const danger = action === 'cancel';
            const content = (
              <>
                <Icon aria-hidden="true" className={cn(danger && 'text-destructive')} />
                <span className={cn(danger && 'text-destructive')}>{t(action)}</span>
              </>
            );
            return (
              <li key={action}>
                {(action === 'edit' && !editAsButton) || action === 'attendance' ? (
                  <Link href={`${href}/${action}`} className={item}>
                    {content}
                  </Link>
                ) : (
                  <button type="button" className={item} onClick={() => onAction(action)}>
                    {content}
                  </button>
                )}
              </li>
            );
          })}
        </ul>
      )}
    </div>
  );
}

