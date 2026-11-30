'use client';

import Link from 'next/link';
import { Contact, Search, UserRoundSearch } from 'lucide-react';
import { useLocale, useTranslations } from 'next-intl';
import { ExploreSection } from '@/components/explore/ExploreSection';
import { NavBadge, NavBadgeLabel } from '@/components/layout/private-nav';
import { buttonClass } from '@/components/ui/form';
import { useShellBadges } from '@/contexts/ShellBadgesContext';

/** Explore: find people + my contacts (with the friend-request badge). */
export function PeopleSection() {
  const t = useTranslations('social.explore');
  const locale = useLocale();
  const { badges } = useShellBadges();

  return (
    <ExploreSection id="people" icon={<UserRoundSearch />} title={t('peopleTitle')}>
      <p className="text-muted-foreground">{t('peopleText')}</p>
      <div className="mt-4 flex flex-wrap items-center gap-2">
        <Link href={`/${locale}/private/people`} className={buttonClass('sun')}>
          <Search aria-hidden="true" />
          {t('peopleCta')}
        </Link>
        <Link
          href={`/${locale}/private/contacts`}
          className="inline-flex min-h-11 items-center justify-center gap-2 rounded-full px-3 text-sm font-bold text-primary hover:bg-primary-soft"
        >
          <Contact className="size-4" aria-hidden="true" />
          {t('contactsCta')}
          <NavBadge count={badges.friendRequests} />
          <NavBadgeLabel count={badges.friendRequests} />
        </Link>
      </div>
    </ExploreSection>
  );
}
