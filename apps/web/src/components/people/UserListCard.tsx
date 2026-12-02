'use client';

import type { ReactNode } from 'react';
import { MapPin } from 'lucide-react';
import { useLocale, useTranslations } from 'next-intl';
import type { UserSummary } from '@rutamigo/config';
import { SportBadge } from '@rutamigo/ui';
import { ListRow } from '@/components/ui/ListRow';
import { UserAvatar } from './UserAvatar';

export const userProfilePath = (locale: string, userId: string) => `/${locale}/private/users/${userId}`;

/**
 * The person row of every people list (friends, requests, blocked, search): round avatar,
 * name, main sport and town, linking to the profile. A dense ListRow (Strava athlete row);
 * lists add an `aside` (relationship pill), an `action` (icon button) or a `footer` (inline buttons).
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
    <ListRow
      href={userProfilePath(locale, user.userId)}
      title={user.name}
      leading={<UserAvatar name={user.name} sport={user.primarySport} pathBase={user.avatarPathBase} className="size-11 text-sm" />}
      meta={user.primarySport ? <SportBadge sport={user.primarySport}>{sportsT(`${user.primarySport}.name`)}</SportBadge> : undefined}
      aside={aside}
      subtitle={
        user.municipality ? (
          <span className="inline-flex min-w-0 items-center gap-1">
            <MapPin className="size-3.5 shrink-0" aria-hidden="true" />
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
