'use client';

import { useState } from 'react';
import Link from 'next/link';
import { Ban, Check, Ellipsis, MessageCircle, UserCheck, UserMinus, UserPlus, X } from 'lucide-react';
import { useLocale, useTranslations } from 'next-intl';
import type { UserOverview } from '@rutamigo/config';
import { ConfirmDialog, cn } from '@rutamigo/ui';
import { ActionMenu, type ActionMenuItem } from '@/components/ui/ActionMenu';
import { Button, buttonClass } from '@/components/ui/form';
import { useRelationshipActions, type RelationshipActions } from '@/hooks/useRelationshipActions';
import type { ApiResult } from '@/lib/api';
import { primaryRelationshipAction, secondaryRelationshipActions, socialErrorReason } from '@/lib/social';

export interface ProfileRelationship {
  overview: UserOverview;
  name: string;
  actions: RelationshipActions;
  add: () => Promise<void>;
  cancel: () => Promise<void>;
  respond: (action: 'accept' | 'reject') => Promise<void>;
  remove: () => Promise<void>;
  block: () => Promise<void>;
  unblock: () => Promise<void>;
  confirm: 'remove' | 'block' | null;
  setConfirm: (value: 'remove' | 'block' | null) => void;
  menuOpen: boolean;
  setMenuOpen: (open: boolean) => void;
}

/**
 * Friend request, friendship and blocking from someone's profile: wraps useRelationshipActions
 * and turns each result into the new overview (optimistic remove, minimal profile after a
 * block). Errors meaning our picture is stale reload the profile; "not available" closes it.
 */
export function useProfileRelationship({
  overview,
  name,
  onChange,
  onReload,
  onGone,
}: {
  overview: UserOverview;
  /** Display name (deleted users already translated). */
  name: string;
  onChange: (next: UserOverview) => void;
  onReload: () => void;
  onGone: () => void;
}): ProfileRelationship {
  const actions = useRelationshipActions(overview.userId);
  const [confirm, setConfirm] = useState<'remove' | 'block' | null>(null);
  const [menuOpen, setMenuOpen] = useState(false);

  const withFriends = (delta: number) =>
    overview.counts ? { friends: Math.max(0, overview.counts.friends + delta) } : overview.counts;

  const handleFailure = (result: ApiResult<unknown>) => {
    if (result.ok || result.error === 'busy') return;
    const reason = socialErrorReason(result);
    if (reason === 'user_not_available') onGone();
    else if (reason === 'already_friends' || reason === 'not_pending') onReload();
  };

  return {
    overview,
    name,
    actions,
    confirm,
    setConfirm,
    menuOpen,
    setMenuOpen,
    add: async () => {
      const res = await actions.send();
      if (!res.ok) return handleFailure(res);
      if (res.data.status === 'accepted') {
        // Friends now: a restricted profile opens up, so fetch it again.
        if (overview.restricted) return onReload();
        onChange({ ...overview, relationship: 'friends', requestId: null, counts: withFriends(1) });
      } else {
        onChange({ ...overview, relationship: 'pending_outgoing', requestId: res.data.id });
      }
    },
    cancel: async () => {
      if (!overview.requestId) return onReload();
      const res = await actions.cancel(overview.requestId);
      if (!res.ok) return handleFailure(res);
      onChange({ ...overview, relationship: 'none', requestId: null });
    },
    respond: async (action) => {
      if (!overview.requestId) return onReload();
      const res = await (action === 'accept' ? actions.accept(overview.requestId) : actions.reject(overview.requestId));
      if (!res.ok) return handleFailure(res);
      if (action === 'accept' && overview.restricted) return onReload();
      onChange(
        action === 'accept'
          ? { ...overview, relationship: 'friends', requestId: null, counts: withFriends(1) }
          : { ...overview, relationship: 'none', requestId: null }
      );
    },
    // Optimistic: the friend disappears at once and comes back if the call fails.
    remove: async () => {
      const before = overview;
      onChange({ ...overview, relationship: 'none', counts: withFriends(-1) });
      const res = await actions.remove();
      if (!res.ok) {
        onChange(before);
        handleFailure(res);
      }
    },
    block: async () => {
      const res = await actions.block();
      if (!res.ok) return handleFailure(res);
      // Same minimal profile the API returns for blocked_by_me.
      onChange({ ...overview, relationship: 'blocked_by_me', requestId: null, bio: null, sports: [], counts: null, activity: null });
    },
    unblock: async () => {
      const res = await actions.unblock();
      if (!res.ok) return handleFailure(res);
      onReload();
    },
  };
}

const wide = 'flex-1';

/**
 * The action that moves the relationship forward, in the profile header: Add · Cancel request ·
 * Reject + Accept · Unblock. Friends get "Friends ✓" (opens the menu: remove, block) next to
 * "Message".
 */
export function RelationshipPrimaryActions({ rel, className }: { rel: ProfileRelationship; className?: string }) {
  const t = useTranslations('social');
  const p = useTranslations('profile.page');
  const locale = useLocale();
  const { overview, actions } = rel;
  const primary = primaryRelationshipAction(overview.relationship);
  if (!primary || primary === 'edit') return null;

  return (
    <div className={cn('flex gap-2', className)} data-testid="relationship-actions">
      {primary === 'add' && (
        <Button variant="sun" className={wide} onClick={() => void rel.add()} loading={actions.busy === 'send'}>
          <UserPlus aria-hidden="true" />
          {t('actions.add')}
        </Button>
      )}
      {primary === 'cancel' && (
        <Button variant="outline" className={wide} onClick={() => void rel.cancel()} loading={actions.busy === 'cancel'}>
          <X aria-hidden="true" />
          {t('actions.cancel')}
        </Button>
      )}
      {primary === 'respond' && (
        <>
          <Button
            variant="outline"
            className={wide}
            onClick={() => void rel.respond('reject')}
            loading={actions.busy === 'reject'}
            disabled={actions.busy !== null}
          >
            <X aria-hidden="true" />
            {t('actions.reject')}
          </Button>
          <Button
            variant="sun"
            className={wide}
            onClick={() => void rel.respond('accept')}
            loading={actions.busy === 'accept'}
            disabled={actions.busy !== null}
          >
            <Check aria-hidden="true" />
            {t('actions.accept')}
          </Button>
        </>
      )}
      {primary === 'message' && (
        <>
          <Button variant="outline" className={wide} onClick={() => rel.setMenuOpen(true)} aria-haspopup="menu">
            <UserCheck aria-hidden="true" />
            {p('friends')}
          </Button>
          <Link
            href={`/${locale}/private/chat?user=${encodeURIComponent(overview.userId)}`}
            aria-label={t('actions.message')}
            className={buttonClass('sun', wide)}
          >
            <MessageCircle aria-hidden="true" />
            {p('message')}
          </Link>
        </>
      )}
      {primary === 'unblock' && (
        <Button variant="sun" className={wide} onClick={() => void rel.unblock()} loading={actions.busy === 'unblock'}>
          {t('actions.unblock')}
        </Button>
      )}
    </div>
  );
}

/** The "⋯" of someone's profile (remove friend, block), each behind a ConfirmDialog. */
export function RelationshipMenu({ rel }: { rel: ProfileRelationship }) {
  const t = useTranslations('social');
  const p = useTranslations('profile.page');
  const secondary = secondaryRelationshipActions(rel.overview.relationship);

  const items: ActionMenuItem[] = [
    ...(secondary.includes('remove')
      ? [{ key: 'remove', label: t('actions.remove'), icon: <UserMinus />, onSelect: () => rel.setConfirm('remove') }]
      : []),
    ...(secondary.includes('block')
      ? [{ key: 'block', label: t('actions.block'), icon: <Ban />, destructive: true, onSelect: () => rel.setConfirm('block') }]
      : []),
  ];

  return (
    <>
      {items.length > 0 && (
        <ActionMenu
          open={rel.menuOpen}
          onOpenChange={rel.setMenuOpen}
          title={p('more')}
          items={items}
          closeLabel={t('profile.cancel')}
          data-testid="profile-menu"
          trigger={
            <button
              type="button"
              aria-label={p('more')}
              aria-haspopup="menu"
              aria-expanded={rel.menuOpen}
              onClick={() => rel.setMenuOpen(!rel.menuOpen)}
              className="press inline-flex size-11 shrink-0 items-center justify-center rounded-full text-muted-foreground hover:bg-muted hover:text-foreground"
            >
              <Ellipsis className="size-5" aria-hidden="true" />
            </button>
          }
        />
      )}
      <ConfirmDialog
        open={rel.confirm === 'remove'}
        onOpenChange={(open) => !open && rel.setConfirm(null)}
        title={t('profile.confirmRemove.title', { name: rel.name })}
        description={t('profile.confirmRemove.description')}
        confirmText={t('profile.confirmRemove.confirm')}
        cancelText={t('profile.cancel')}
        variant="destructive"
        onConfirm={() => void rel.remove()}
      />
      <ConfirmDialog
        open={rel.confirm === 'block'}
        onOpenChange={(open) => !open && rel.setConfirm(null)}
        title={t('profile.confirmBlock.title', { name: rel.name })}
        description={`${t('profile.confirmBlock.description')} ${t('profile.blockHint')}`}
        confirmText={t('profile.confirmBlock.confirm')}
        cancelText={t('profile.cancel')}
        variant="destructive"
        onConfirm={() => void rel.block()}
      />
    </>
  );
}
