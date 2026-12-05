import { useTranslations } from 'next-intl';
import { publicPath, type GroupSummary } from '@rutamigo/config';
import { GroupCard } from '@/components/groups/GroupCard';
import { publicGroupPath } from '@/lib/groups';
import { SectionHeader } from './UpcomingMeetups';

/**
 * Landing: public groups from ISR data, on the shared GroupCard. Hidden when the API failed or
 * there are none. Order = the API's (name) until it can sort by members (FEATURE_HOME.md).
 */
export function PopularGroups({ groups, locale }: { groups: GroupSummary[] | null; locale: string }) {
  const t = useTranslations('home.groups');
  if (!groups || groups.length === 0) return null;

  return (
    <section id="groups" aria-labelledby="landing-groups" className="scroll-mt-8 bg-muted py-20">
      <div className="container-page">
        <SectionHeader
          id="landing-groups"
          title={t('title')}
          subtitle={t('subtitle')}
          seeAll={{ href: publicPath(locale, 'groups'), label: t('seeAll') }}
        />
        <ul className="mt-10 grid gap-4 md:grid-cols-2 lg:grid-cols-3">
          {groups.map((group) => (
            <li key={group.id} className="min-w-0">
              <GroupCard group={group} href={publicGroupPath(locale, group.slug)} />
            </li>
          ))}
        </ul>
      </div>
    </section>
  );
}
