'use client';

import type { ReactNode } from 'react';
import { MapPin, UsersRound } from 'lucide-react';
import { useFormatter, useTranslations } from 'next-intl';
import type { GroupSummary } from '@rutamigo/config';
import { cn } from '@rutamigo/ui';
import { ResponsiveImage } from '@/components/images/ResponsiveImage';
import { ListCardShell } from '@/components/ui/ListCardShell';
import { primaryGroupSport } from '@/lib/groups';
import { NEUTRAL_AVATAR_TINT, SPORT_AVATAR_TINT } from '@/lib/social';
import { initials } from '@/lib/utils';
import { GroupSportBadges } from './GroupSportBadges';

/** What a card needs: the full summary in lists, the short `group` of an invitation otherwise. */
export type GroupCardData = Pick<GroupSummary, 'slug' | 'name' | 'type' | 'memberCount'> &
  Partial<Pick<GroupSummary, 'sports' | 'municipality' | 'membership' | 'distanceKm' | 'joinPolicy' | 'mainImagePathBase'>>;

/**
 * The one group card (search, my groups, invitations, public list) on top of ListCardShell.
 * The thumbnail is the group's main photo when it has one, its initials otherwise.
 * `layout="compact"` drops the sports line (invitations, short lists). The status pill shows
 * the viewer's role in My groups (`showRole`) or "pending" / "joined" in search results.
 */
export function GroupCard({
  group,
  href,
  layout = 'default',
  showRole = false,
  action,
  footer,
  highlighted,
}: {
  group: GroupCardData;
  href: string;
  layout?: 'default' | 'compact';
  showRole?: boolean;
  action?: ReactNode;
  footer?: ReactNode;
  highlighted?: boolean;
}) {
  const t = useTranslations('groups');
  const format = useFormatter();
  const sport = primaryGroupSport(group.sports);
  const membership = group.membership ?? null;

  const pill =
    membership?.status === 'pending' ? (
      <StatusPill tone="pending">{t('status.pending')}</StatusPill>
    ) : membership && showRole ? (
      <StatusPill tone={membership.role === 'member' ? 'member' : 'manager'}>{t(`roles.${membership.role}`)}</StatusPill>
    ) : membership ? (
      <StatusPill tone="member">{t('status.member')}</StatusPill>
    ) : undefined;

  const facts = [
    group.municipality ? (
      <span key="town" className="inline-flex min-w-0 items-center gap-1">
        <MapPin className="size-4 shrink-0" aria-hidden="true" />
        <span className="truncate">{group.municipality.name}</span>
      </span>
    ) : null,
    <span key="members" className="tabular">
      {t('memberCount', { count: group.memberCount })}
    </span>,
    group.distanceKm !== null && group.distanceKm !== undefined ? (
      <span key="distance" className="tabular">
        {t('distance', { km: format.number(group.distanceKm, { maximumFractionDigits: 0 }) })}
      </span>
    ) : null,
  ].filter(Boolean);

  return (
    <ListCardShell
      href={href}
      title={group.name}
      thumbnail={
        group.mainImagePathBase ? (
          <ResponsiveImage pathBase={group.mainImagePathBase} alt="" size="small" sizes="96px" className="absolute inset-0 size-full" />
        ) : (
          <span className="font-heading text-2xl font-black">{initials(group.name) || <UsersRound />}</span>
        )
      }
      thumbnailClassName={sport ? SPORT_AVATAR_TINT[sport] : NEUTRAL_AVATAR_TINT}
      meta={
        layout === 'compact' || !group.sports?.length ? (
          <span className="text-xs font-bold uppercase tracking-wide text-muted-foreground">{t(`types.${group.type}`)}</span>
        ) : (
          <GroupSportBadges sports={group.sports} />
        )
      }
      aside={pill}
      subtitle={
        <span className="flex min-w-0 items-center gap-x-1.5">
          {facts.map((fact, i) => (
            <span key={i} className="inline-flex min-w-0 items-center gap-1.5">
              {i > 0 && <span aria-hidden="true">·</span>}
              {fact}
            </span>
          ))}
        </span>
      }
      action={action}
      footer={footer}
      highlighted={highlighted}
    />
  );
}

export function StatusPill({
  tone,
  children,
  className,
}: {
  tone: 'pending' | 'member' | 'manager' | 'approved' | 'rejected';
  children: ReactNode;
  className?: string;
}) {
  const tones = {
    pending: 'bg-warning-soft text-foreground',
    member: 'bg-success-soft text-success',
    manager: 'bg-secondary-soft text-secondary',
    approved: 'bg-success-soft text-success',
    rejected: 'bg-destructive-soft text-destructive',
  };
  return (
    <span className={cn('shrink-0 rounded-full px-2.5 py-0.5 text-xs font-bold', tones[tone], className)}>{children}</span>
  );
}
