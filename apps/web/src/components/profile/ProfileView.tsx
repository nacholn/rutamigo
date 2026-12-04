'use client';

import Link from 'next/link';
import { usePathname, useSearchParams } from 'next/navigation';
import { Activity, BarChart3, MapPin, Route as RouteIcon, UsersRound, type LucideIcon } from 'lucide-react';
import { useLocale, useTranslations } from 'next-intl';
import type { UserOverview, UserStats } from '@rutamigo/config';
import { SportBadge, toast } from '@rutamigo/ui';
import { UserAvatar } from '@/components/people/UserAvatar';
import { RankingBadges } from '@/components/rankings/RankingBadges';
import { Tabs } from '@/components/ui/Tabs';
import { Alert, Button, buttonClass } from '@/components/ui/form';
import { useDisplayName } from '@/hooks/useDisplayName';
import { useUserStats } from '@/hooks/useUserStats';
import {
  OTHER_PROFILE_TABS,
  PROFILE_TABS,
  profileTabHref,
  readProfileTab,
  type ProfileTab,
} from '@/lib/profile-stats';
import { ProgressCard } from './ProgressCard';
import { RelationshipMenu, RelationshipPrimaryActions, useProfileRelationship, type ProfileRelationship } from './ProfileRelationship';
import { OtherActivity, PrivateNotice, SelfActivity, SelfGroups, SelfRoutes, UpcomingMeetups } from './ProfileSections';

const TAB_ICONS: Record<ProfileTab, LucideIcon> = {
  summary: BarChart3,
  activity: Activity,
  groups: UsersRound,
  routes: RouteIcon,
};

/** Absolute URL of a profile (what "Share profile" sends). */
export const profileShareUrl = (origin: string, locale: string, userId: string) =>
  `${origin}/${locale}/private/users/${encodeURIComponent(userId)}`;

/**
 * Share a profile: the Web Share API when there is one (mobile, Capacitor), otherwise copy the
 * link with a toast. Cancelling the share sheet is not an error.
 */
export async function shareProfile(
  url: string,
  title: string,
  messages: { copied: string; failed: string }
): Promise<'shared' | 'copied' | 'cancelled' | 'failed'> {
  const nav = typeof navigator === 'undefined' ? undefined : navigator;
  if (nav && typeof nav.share === 'function') {
    try {
      await nav.share({ title, url });
      return 'shared';
    } catch (error) {
      if (error instanceof Error && error.name === 'AbortError') return 'cancelled';
      // Fall through to copying (e.g. NotAllowedError on desktop browsers).
    }
  }
  try {
    if (!nav?.clipboard?.writeText) throw new Error('no clipboard');
    await nav.clipboard.writeText(url);
    toast.success(messages.copied);
    return 'copied';
  } catch {
    toast.error(messages.failed);
    return 'failed';
  }
}

/**
 * A person's profile, Strava style (docs/features/FEATURE_PROFILE.md, "Web"), shared by You
 * (`/private/profile`) and someone else's (`/private/users/:id`): a header with a big avatar,
 * name, town, sports and counters (friends · groups · meetups), then underline tabs
 * Summary · Activity · Groups · Routes (`?tab=`; Groups and Routes only on your own profile,
 * there is no endpoint for someone else's). Your own header has Edit profile + Share profile;
 * someone else's the relationship action and a "⋯" menu (remove friend, block). A restricted
 * profile keeps the header and shows a lock card with the friend action instead of the tabs.
 */
export function ProfileView({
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
  const t = useTranslations('profile.page');
  const social = useTranslations('social');
  const nameOf = useDisplayName();
  const pathname = usePathname();
  const searchParams = useSearchParams();
  const self = overview.relationship === 'self';
  const blocked = overview.relationship === 'blocked_by_me';
  const name = nameOf(overview.name);
  const userKey = self ? 'me' : overview.userId;
  const stats = useUserStats(blocked ? null : userKey, null);
  const restricted = overview.restricted || stats.stats?.restricted === true;
  const rel = useProfileRelationship({ overview, name, onChange, onReload, onGone });
  const tab = readProfileTab(searchParams.get('tab'), self);
  const tabs: readonly ProfileTab[] = self ? PROFILE_TABS : OTHER_PROFILE_TABS;

  const notice =
    overview.relationship === 'pending_incoming'
      ? social('profile.incoming', { name })
      : overview.relationship === 'pending_outgoing'
        ? social('profile.outgoing')
        : blocked
          ? social('profile.blocked', { name })
          : null;

  return (
    <div className="mx-auto max-w-2xl space-y-4">
      <ProfileHeader
        overview={overview}
        name={name}
        self={self}
        stats={stats.stats}
        rel={rel}
        showPrimary={!restricted || blocked}
      />

      {notice && <Alert tone="info">{notice}</Alert>}

      {blocked ? null : restricted ? (
        <PrivateNotice title={t('restricted.title')} body={t('restricted.body', { name })}>
          <RelationshipPrimaryActions rel={rel} />
        </PrivateNotice>
      ) : (
        <>
          <Tabs
            aria-label={t('tabsLabel')}
            active={tab}
            items={tabs.map((id) => ({ id, label: t(`tabs.${id}`), icon: TAB_ICONS[id] }))}
            hrefFor={(id) => profileTabHref(pathname, id)}
          />
          <div data-testid={`profile-tab-${tab}`} className="space-y-4">
            {tab === 'summary' && <SummaryTab overview={overview} self={self} userKey={userKey} stats={stats} />}
            {tab === 'activity' && (self ? <SelfActivity /> : <OtherActivity overview={overview} name={name} />)}
            {tab === 'groups' && self && <SelfGroups />}
            {tab === 'routes' && self && <SelfRoutes />}
          </div>
        </>
      )}
    </div>
  );
}

function ProfileHeader({
  overview,
  name,
  self,
  stats,
  rel,
  showPrimary,
}: {
  overview: UserOverview;
  name: string;
  self: boolean;
  stats: UserStats | null;
  rel: ProfileRelationship;
  showPrimary: boolean;
}) {
  const t = useTranslations('profile.page');
  const sportsT = useTranslations('sports');
  const locale = useLocale();
  const town = overview.municipality;

  const share = () =>
    void shareProfile(profileShareUrl(window.location.origin, locale, overview.userId), t('shareTitle', { name }), {
      copied: t('linkCopied'),
      failed: t('shareError'),
    });

  return (
    <section aria-labelledby="profile-name" className="-mx-4 border-b border-border bg-card px-4 pb-4 pt-4 sm:mx-0 sm:rounded-lg sm:border">
      <div className="flex items-start gap-4">
        <UserAvatar name={name} sport={overview.primarySport} pathBase={overview.avatarPathBase} size="lg" className="size-22 text-3xl sm:size-22" />
        <div className="min-w-0 flex-1 space-y-1 pt-1">
          <h1 id="profile-name" className="break-words font-heading text-2xl font-bold leading-tight">
            {name}
          </h1>
          <p className="flex items-center gap-1 text-sm text-muted-foreground">
            <MapPin className="size-4 shrink-0" aria-hidden="true" />
            <span className="truncate">{town ? `${town.name} · ${town.provinceName}` : t('noTown')}</span>
          </p>
          {overview.sports.length > 0 && (
            <ul className="flex flex-wrap gap-1.5 pt-1" aria-label={t('sports')}>
              {overview.sports.map((s) => (
                <li key={s.sport}>
                  <SportBadge sport={s.sport}>{sportsT(`${s.sport}.name`)}</SportBadge>
                </li>
              ))}
            </ul>
          )}
        </div>
        {!self && <RelationshipMenu rel={rel} />}
      </div>

      <Counters overview={overview} stats={stats} self={self} />

      {overview.bio && <p className="mt-3 line-clamp-4 whitespace-pre-line break-words text-sm">{overview.bio}</p>}

      {self ? (
        <div className="mt-4 grid grid-cols-2 gap-2">
          {/* Text only, like Strava: with icons the labels wrap at 360–390px (and in French). */}
          <Link
            href={`/${locale}/private/settings/profile`}
            className={buttonClass('outline', 'w-full whitespace-nowrap px-3 text-sm')}
          >
            {t('editProfile')}
          </Link>
          <Button variant="outline" className="w-full whitespace-nowrap px-3 text-sm" onClick={share}>
            {t('share')}
          </Button>
        </div>
      ) : (
        showPrimary && <RelationshipPrimaryActions rel={rel} className="mt-4" />
      )}
    </section>
  );
}

/** "12 amigos · 3 grupos · 40 citas" (friends links to Contacts on your own profile). */
function Counters({ overview, stats, self }: { overview: UserOverview; stats: UserStats | null; self: boolean }) {
  const t = useTranslations('profile.page');
  const locale = useLocale();
  const lifetime = stats?.lifetime ?? null;
  const friends = lifetime?.friends ?? overview.counts?.friends ?? null;
  if (friends === null) return null;

  const items = [
    { key: 'friends', text: t('counters.friends', { count: friends }), href: self ? `/${locale}/private/contacts` : null },
    ...(lifetime
      ? [
          { key: 'groups', text: t('counters.groups', { count: lifetime.groups }), href: null },
          { key: 'meetups', text: t('counters.meetups', { count: lifetime.meetups }), href: null },
        ]
      : []),
  ];

  return (
    <ul className="mt-3 flex flex-wrap items-center gap-x-1 text-sm font-bold tabular" aria-label={t('countersLabel')} data-testid="profile-counters">
      {items.map((item, index) => (
        <li key={item.key} className="flex items-center gap-1">
          {index > 0 && (
            <span aria-hidden="true" className="text-muted-foreground">
              ·
            </span>
          )}
          {item.href ? (
            <Link href={item.href} className="inline-flex min-h-11 items-center rounded-md px-1 hover:bg-muted">
              {item.text}
            </Link>
          ) : (
            <span className="inline-flex min-h-11 items-center px-1">{item.text}</span>
          )}
        </li>
      ))}
    </ul>
  );
}

function SummaryTab({
  overview,
  self,
  userKey,
  stats,
}: {
  overview: UserOverview;
  self: boolean;
  userKey: string;
  stats: ReturnType<typeof useUserStats>;
}) {
  const t = useTranslations('profile.progress');
  const common = useTranslations('common');
  return (
    <>
      {stats.status === 'ready' ? (
        <ProgressCard userKey={userKey} base={stats.stats} />
      ) : stats.status === 'error' ? (
        <div role="alert" className="flex flex-col items-start gap-3 rounded-lg border border-border bg-card p-4">
          <p className="text-sm font-semibold text-destructive">{t('error')}</p>
          <Button variant="outline" onClick={() => void stats.retry()}>
            {common('retry')}
          </Button>
        </div>
      ) : (
        <div role="status" aria-busy="true" className="h-72 animate-pulse rounded-lg border border-border bg-card">
          <span className="sr-only">{t('loading')}</span>
        </div>
      )}
      <RankingBadges userId={self ? undefined : overview.userId} />
      {overview.activity && <UpcomingMeetups meetups={overview.activity.upcoming} self={self} />}
    </>
  );
}

/** The profile's shape while the overview loads. */
export function ProfileSkeleton() {
  const common = useTranslations('common');
  return (
    <div role="status" aria-busy="true" className="mx-auto max-w-2xl space-y-4">
      <span className="sr-only">{common('loading')}</span>
      <div className="-mx-4 flex items-start gap-4 border-b border-border bg-card p-4 sm:mx-0 sm:rounded-lg sm:border" aria-hidden="true">
        <div className="size-22 shrink-0 animate-pulse rounded-full bg-muted" />
        <div className="flex-1 space-y-3 pt-2">
          <div className="h-7 w-2/3 animate-pulse rounded-md bg-muted" />
          <div className="h-4 w-1/2 animate-pulse rounded-md bg-muted" />
          <div className="h-6 w-1/3 animate-pulse rounded-full bg-muted" />
        </div>
      </div>
      <div className="h-11 animate-pulse rounded-md bg-muted" aria-hidden="true" />
      <div className="h-72 animate-pulse rounded-lg border border-border bg-card" aria-hidden="true" />
    </div>
  );
}
