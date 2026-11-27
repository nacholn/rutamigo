'use client';

import type { ReactNode } from 'react';
import { MapPin } from 'lucide-react';
import { useLocale, useTranslations } from 'next-intl';
import type { UserSummary } from '@rutamigo/config';
import { SportBadge } from '@rutamigo/ui';
import { ListCardShell } from '@/components/ui/ListCardShell';
import { UserAvatar } from './UserAvatar';

export const userProfilePath = (locale: string, userId: string) => `/${locale}/private/users/${userId}`;

/**
 * The person row of every people list (friends, requests, blocked, search): avatar, main
 * sport, name and town, linking to the profile. One variant on top of ListCardShell; lists
 * add an `aside` (relationship pill), an `action` (icon button) or a `footer` (inline buttons).
 */
export function UserListCard({
  user,
  aside,
  action,
  footer,
  highlighted,
}: {
  user: UserSummary;
  aside?: ReactNode;
  action?: ReactNode;
  footer?: ReactNode;
  highlighted?: boolean;
}) {
  const locale = useLocale();
  const sportsT = useTranslations('sports');

  return (
    <ListCardShell
      href={userProfilePath(locale, user.userId)}
      title={user.name}
      thumbnail={<UserAvatar name={user.name} sport={user.primarySport} pathBase={user.avatarPathBase} />}
      thumbnailClassName="bg-muted"
      meta={user.primarySport ? <SportBadge sport={user.primarySport}>{sportsT(`${user.primarySport}.name`)}</SportBadge> : undefined}
      aside={aside}
      subtitle={
        user.municipality ? (
          <span className="inline-flex items-center gap-1">
            <MapPin className="size-4 shrink-0" aria-hidden="true" />
            {user.municipality.name}
            <span className="sr-only">,</span>
            <span aria-hidden="true">·</span>
            {user.municipality.provinceName}
          </span>
        ) : undefined
      }
      action={action}
      footer={footer}
      highlighted={highlighted}
    />
  );
}
