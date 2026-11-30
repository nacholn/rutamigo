'use client';

import { useCallback, useEffect, useRef, useState, type ReactNode } from 'react';
import Link from 'next/link';
import { Ban, Check, MapPin, MessageCircle, Pencil, Search, UserMinus, UserPlus, UserX, UsersRound, X } from 'lucide-react';
import { useFormatter, useLocale, useTranslations } from 'next-intl';
import type { UserOverview } from '@rutamigo/config';
import { ConfirmDialog, SportBadge } from '@rutamigo/ui';
import { PageSubfooter } from '@/components/layout/ShellSlots';
import { UserAvatar } from '@/components/people/UserAvatar';
import { RankingBadges } from '@/components/rankings/RankingBadges';
import { DetailSubheader } from '@/components/ui/DetailSubheader';
import { ListEmptyState, ListErrorState } from '@/components/ui/ListGrid';
import { Alert, Button, buttonClass } from '@/components/ui/form';
import { useRelationshipActions } from '@/hooks/useRelationshipActions';
import { privateApi, type ApiResult } from '@/lib/api';
import { primaryRelationshipAction, secondaryRelationshipActions, socialErrorReason, sportMetric } from '@/lib/social';

type ViewState =
  | { status: 'loading' }
  | { status: 'notFound' }
  | { status: 'error' }
  | { status: 'ready'; overview: UserOverview };

const subfooterButton = 'flex-1 sm:flex-none';

/**
 * Another person's profile (GET /api/private/users/:userId/overview). The subfooter carries the
 * one action that moves the relationship forward; removing a friend and blocking sit at the
 * foot of the page behind a ConfirmDialog. Missing, inactive and "blocked me" all read as
 * "not available" (the API answers 404 for all three).
 */
export function UserProfileView({ userId }: { userId: string }) {
  const t = useTranslations('social');
  const nav = useTranslations('private.nav');
  const locale = useLocale();
  const [state, setState] = useState<ViewState>({ status: 'loading' });
  const requestId = useRef(0);

  const load = useCallback(async () => {
    const id = ++requestId.current;
    setState({ status: 'loading' });
    const res = await privateApi<UserOverview>(`/api/private/users/${encodeURIComponent(userId)}/overview`);
    if (id !== requestId.current) return;
    if (res.ok) setState({ status: 'ready', overview: res.data });
    // 400 = not a valid id: for the visitor that is the same as a missing person.
    else if (res.status === 404 || res.status === 400) setState({ status: 'notFound' });
    else setState({ status: 'error' });
  }, [userId]);

  useEffect(() => {
    void load();
  }, [load]);

  const peopleHref = `/${locale}/private/people`;

  if (state.status === 'loading') return <ProfileSkeleton />;

  if (state.status === 'notFound') {
    return (
      <div className="mx-auto max-w-2xl">
        <DetailSubheader title={nav('profile')} backFallbackHref={peopleHref} />
        <ListEmptyState
          icon={<UserX />}
          title={t('profile.notAvailableTitle')}
          body={t('profile.notAvailableBody')}
          action={
            <Link href={peopleHref} className={buttonClass('sun')}>
              <Search aria-hidden="true" />
              {t('profile.findPeople')}
            </Link>
          }
        />
      </div>
    );
  }

  if (state.status === 'error') {
    return (
      <div className="mx-auto max-w-2xl">
        <DetailSubheader title={nav('profile')} backFallbackHref={peopleHref} />
        <ListErrorState title={t('profile.errorTitle')} onRetry={() => void load()} />
      </div>
    );
  }

  return (
    <ReadyProfile
      overview={state.overview}
      onChange={(next) => setState({ status: 'ready', overview: next })}
      onReload={() => void load()}
      onGone={() => setState({ status: 'notFound' })}
    />
  );
}

function ReadyProfile({
  overview,
  onChange,
  onReload,
  onGone,
}: {
  overview: UserOverview;
  onChange: (next: UserOverview) => void;
  onReload: () => void;
  onGone: () => void;
}) {
  const t = useTranslations('social');
  const sportsT = useTranslations('sports');
  const levelsT = useTranslations('levels');
  const format = useFormatter();
  const locale = useLocale();
  const actions = useRelationshipActions(overview.userId);
  const [confirm, setConfirm] = useState<'remove' | 'block' | null>(null);

  const { name, relationship } = overview;
  const primary = primaryRelationshipAction(relationship);
  const secondary = secondaryRelationshipActions(relationship);
  const friendsCount = overview.counts?.friends ?? null;
  const withFriends = (delta: number) =>
    overview.counts ? { friends: Math.max(0, overview.counts.friends + delta) } : overview.counts;

  /** Errors that mean our picture of the relationship is stale. */
  const handleFailure = (result: ApiResult<unknown>) => {
    if (result.ok || result.error === 'busy') return;
    const reason = socialErrorReason(result);
    if (reason === 'user_not_available') onGone();
    else if (reason === 'already_friends' || reason === 'not_pending') onReload();
  };

  const add = async () => {
    const res = await actions.send();
    if (!res.ok) return handleFailure(res);
    onChange(
      res.data.status === 'accepted'
        ? { ...overview, relationship: 'friends', requestId: null, counts: withFriends(1) }
        : { ...overview, relationship: 'pending_outgoing', requestId: res.data.id }
    );
  };

  const cancel = async () => {
    if (!overview.requestId) return onReload();
    const res = await actions.cancel(overview.requestId);
    if (!res.ok) return handleFailure(res);
    onChange({ ...overview, relationship: 'none', requestId: null });
  };

  const respond = async (action: 'accept' | 'reject') => {
    if (!overview.requestId) return onReload();
    const res = await (action === 'accept' ? actions.accept(overview.requestId) : actions.reject(overview.requestId));
    if (!res.ok) return handleFailure(res);
    onChange(
      action === 'accept'
        ? { ...overview, relationship: 'friends', requestId: null, counts: withFriends(1) }
        : { ...overview, relationship: 'none', requestId: null }
    );
  };

  // Optimistic: the friend disappears at once and comes back if the call fails.
  const remove = async () => {
    const before = overview;
    onChange({ ...overview, relationship: 'none', counts: withFriends(-1) });
    const res = await actions.remove();
    if (!res.ok) {
      onChange(before);
      handleFailure(res);
    }
  };

  const block = async () => {
    const res = await actions.block();
    if (!res.ok) return handleFailure(res);
    // Same minimal profile the API returns for blocked_by_me.
    onChange({ ...overview, relationship: 'blocked_by_me', requestId: null, bio: null, sports: [], counts: null });
  };

  const unblock = async () => {
    const res = await actions.unblock();
    if (!res.ok) return handleFailure(res);
    onReload();
  };

  const notice =
    relationship === 'self'
      ? t('profile.you')
      : relationship === 'pending_incoming'
        ? t('profile.incoming', { name })
        : relationship === 'pending_outgoing'
          ? t('profile.outgoing')
          : relationship === 'blocked_by_me'
            ? t('profile.blocked', { name })
            : null;

  return (
    <div className="mx-auto max-w-2xl space-y-6">
      <DetailSubheader title={name} backFallbackHref={`/${locale}/private/people`} />

      <section
        aria-labelledby="user-profile-name"
        className="rounded-2xl border border-border bg-card p-5 shadow-card sm:p-6"
      >
        <div className="flex flex-col items-center gap-4 text-center sm:flex-row sm:items-center sm:text-left">
          <UserAvatar name={name} sport={overview.primarySport} pathBase={overview.avatarPathBase} size="lg" />
          <div className="min-w-0 space-y-1.5">
            <h1 id="user-profile-name" className="break-words text-3xl font-black sm:text-4xl">
              {name}
            </h1>
            {overview.municipality && (
              <p className="flex items-center justify-center gap-1.5 text-muted-foreground sm:justify-start">
                <MapPin className="size-4 shrink-0 text-primary" aria-hidden="true" />
                {overview.municipality.name} · {overview.municipality.provinceName}
              </p>
            )}
            <p className="text-sm text-muted-foreground">
              {t('profile.memberSince', {
                date: format.dateTime(new Date(overview.memberSince), { month: 'long', year: 'numeric' }),
              })}
            </p>
            {friendsCount !== null && (
              <p className="flex items-center justify-center gap-1.5 text-sm font-bold sm:justify-start">
                <UsersRound className="size-4 text-secondary" aria-hidden="true" />
                <span className="tabular">{t('profile.friends', { count: friendsCount })}</span>
              </p>
            )}
          </div>
        </div>
        {notice && (
          <div className="mt-5">
            <Alert tone="info">{notice}</Alert>
          </div>
        )}
      </section>

      {relationship !== 'blocked_by_me' && (
        <Section title={t('profile.sports')}>
          {overview.sports.length === 0 ? (
            <p className="text-muted-foreground">{t('profile.noSports')}</p>
          ) : (
            <ul className="grid gap-3 sm:grid-cols-2">
              {overview.sports.map((s) => {
                const metric = sportMetric(s.sport, s.paceSecPerKm);
                return (
                  <li key={s.sport} className="space-y-2 rounded-xl bg-muted p-4">
                    <div className="flex flex-wrap items-center gap-2">
                      <SportBadge sport={s.sport}>{sportsT(`${s.sport}.name`)}</SportBadge>
                      {s.isPrimary && (
                        <span className="rounded-full bg-sun px-2.5 py-0.5 text-xs font-bold text-ink">
                          {t('profile.primary')}
                        </span>
                      )}
                    </div>
                    <p className="font-bold">{levelsT(s.level)}</p>
                    {metric && (
                      <p className="text-sm text-muted-foreground tabular">
                        {metric.kind === 'pace'
                          ? t('profile.paceValue', { pace: metric.value })
                          : t('profile.speedValue', { speed: format.number(Number(metric.value)) })}
                      </p>
                    )}
                    {s.disciplines.length > 0 && (
                      <p className="text-sm text-muted-foreground">
                        {s.disciplines.map((d) => sportsT(`disciplines.${s.sport}.${d}`)).join(' · ')}
                      </p>
                    )}
                  </li>
                );
              })}
            </ul>
          )}
        </Section>
      )}

      {relationship !== 'blocked_by_me' && <RankingBadges userId={overview.userId} />}

      {overview.bio && (
        <Section title={t('profile.about')}>
          <p className="whitespace-pre-line break-words">{overview.bio}</p>
        </Section>
      )}

      {secondary.length > 0 && (
        <Section title={t('profile.options')}>
          <div className="flex flex-col gap-3 sm:flex-row sm:flex-wrap">
            {secondary.includes('remove') && (
              <Button
                variant="outline"
                onClick={() => setConfirm('remove')}
                loading={actions.busy === 'remove'}
                disabled={actions.busy !== null}
              >
                <UserMinus aria-hidden="true" />
                {t('actions.remove')}
              </Button>
            )}
            {secondary.includes('block') && (
              <Button
                variant="outline"
                className="text-destructive"
                onClick={() => setConfirm('block')}
                loading={actions.busy === 'block'}
                disabled={actions.busy !== null}
              >
                <Ban aria-hidden="true" />
                {t('actions.block')}
              </Button>
            )}
          </div>
          {secondary.includes('block') && <p className="text-sm text-muted-foreground">{t('profile.blockHint')}</p>}
        </Section>
      )}

      <ConfirmDialog
        open={confirm === 'remove'}
        onOpenChange={(open) => !open && setConfirm(null)}
        title={t('profile.confirmRemove.title', { name })}
        description={t('profile.confirmRemove.description')}
        confirmText={t('profile.confirmRemove.confirm')}
        cancelText={t('profile.cancel')}
        variant="destructive"
        onConfirm={() => void remove()}
      />
      <ConfirmDialog
        open={confirm === 'block'}
        onOpenChange={(open) => !open && setConfirm(null)}
        title={t('profile.confirmBlock.title', { name })}
        description={t('profile.confirmBlock.description')}
        confirmText={t('profile.confirmBlock.confirm')}
        cancelText={t('profile.cancel')}
        variant="destructive"
        onConfirm={() => void block()}
      />

      {primary && (
        <PageSubfooter>
          {primary === 'edit' && (
            <Link href={`/${locale}/private/profile`} className={buttonClass('sun', subfooterButton)}>
              <Pencil aria-hidden="true" />
              {t('actions.edit')}
            </Link>
          )}
          {primary === 'add' && (
            <Button variant="sun" className={subfooterButton} onClick={() => void add()} loading={actions.busy === 'send'}>
              <UserPlus aria-hidden="true" />
              {t('actions.add')}
            </Button>
          )}
          {primary === 'cancel' && (
            <Button
              variant="outline"
              className={subfooterButton}
              onClick={() => void cancel()}
              loading={actions.busy === 'cancel'}
            >
              <X aria-hidden="true" />
              {t('actions.cancel')}
            </Button>
          )}
          {primary === 'respond' && (
            <>
              <Button
                variant="outline"
                className={subfooterButton}
                onClick={() => void respond('reject')}
                loading={actions.busy === 'reject'}
                disabled={actions.busy !== null}
              >
                <X aria-hidden="true" />
                {t('actions.reject')}
              </Button>
              <Button
                variant="sun"
                className={subfooterButton}
                onClick={() => void respond('accept')}
                loading={actions.busy === 'accept'}
                disabled={actions.busy !== null}
              >
                <Check aria-hidden="true" />
                {t('actions.accept')}
              </Button>
            </>
          )}
          {primary === 'message' && (
            <Link
              href={`/${locale}/private/chat?user=${encodeURIComponent(overview.userId)}`}
              className={buttonClass('sun', subfooterButton)}
            >
              <MessageCircle aria-hidden="true" />
              {t('actions.message')}
            </Link>
          )}
          {primary === 'unblock' && (
            <Button
              variant="sun"
              className={subfooterButton}
              onClick={() => void unblock()}
              loading={actions.busy === 'unblock'}
            >
              {t('actions.unblock')}
            </Button>
          )}
        </PageSubfooter>
      )}
    </div>
  );
}

function Section({ title, children }: { title: string; children: ReactNode }) {
  return (
    <section className="rounded-2xl border border-border bg-card p-5 shadow-card sm:p-6">
      <h2 className="text-lg font-extrabold">{title}</h2>
      <div className="mt-4 space-y-4">{children}</div>
    </section>
  );
}

function ProfileSkeleton() {
  const common = useTranslations('common');
  return (
    <div role="status" aria-busy="true" className="mx-auto max-w-2xl space-y-6">
      <span className="sr-only">{common('loading')}</span>
      <div className="flex items-center gap-4 rounded-2xl border border-border bg-card p-6" aria-hidden="true">
        <div className="size-24 animate-pulse rounded-full bg-muted" />
        <div className="flex-1 space-y-3">
          <div className="h-8 w-2/3 animate-pulse rounded-lg bg-muted" />
          <div className="h-4 w-1/2 animate-pulse rounded-lg bg-muted" />
        </div>
      </div>
      <div className="h-40 animate-pulse rounded-2xl border border-border bg-card" aria-hidden="true" />
    </div>
  );
}
