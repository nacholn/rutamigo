'use client';

import { useTranslations } from 'next-intl';
import type { GroupSport } from '@rutamigo/config';
import { SportBadge, cn } from '@rutamigo/ui';
import { sortGroupSports } from '@/lib/groups';

/**
 * The sports of a group as SportBadges (primary first). `detailed` adds, per sport, its levels
 * and disciplines ("all levels" when the group did not narrow them).
 */
export function GroupSportBadges({
  sports,
  detailed = false,
  className,
}: {
  sports: readonly GroupSport[];
  detailed?: boolean;
  className?: string;
}) {
  const t = useTranslations('groups');
  const sportsT = useTranslations('sports');
  const levelsT = useTranslations('levels');
  const sorted = sortGroupSports(sports);

  if (!detailed) {
    return (
      <span className={cn('inline-flex flex-wrap items-center gap-1.5', className)}>
        {sorted.map((s) => (
          <SportBadge key={s.sport} sport={s.sport}>
            {sportsT(`${s.sport}.name`)}
          </SportBadge>
        ))}
      </span>
    );
  }

  return (
    <ul className={cn('flex flex-wrap gap-3', className)}>
      {sorted.map((s) => (
        <li key={s.sport} className="space-y-1.5 rounded-xl bg-muted px-4 py-3">
          <SportBadge sport={s.sport}>{sportsT(`${s.sport}.name`)}</SportBadge>
          <p className="text-sm font-bold">
            {s.levels.length ? s.levels.map((l) => levelsT(l)).join(' · ') : t('allLevels')}
          </p>
          {s.disciplines.length > 0 && (
            <p className="text-sm text-muted-foreground">
              {s.disciplines.map((d) => sportsT(`disciplines.${s.sport}.${d}`)).join(' · ')}
            </p>
          )}
        </li>
      ))}
    </ul>
  );
}
