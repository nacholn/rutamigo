'use client';

import type { ReactNode } from 'react';
import { Globe, Instagram, Lock, MapPin, ShieldCheck, UsersRound } from 'lucide-react';
import { useTranslations } from 'next-intl';
import type { GroupDetail } from '@rutamigo/config';
import { primaryGroupSport } from '@/lib/groups';
import { NEUTRAL_AVATAR_TINT, SPORT_AVATAR_TINT } from '@/lib/social';
import { cn, initials } from '@/lib/utils';
import { ResponsiveImage } from '@/components/images/ResponsiveImage';
import { PhotoCredit } from '@/components/images/PhotoCredit';
import { PhotoGrid } from '@/components/images/PhotoGrid';
import { GroupSportBadges } from './GroupSportBadges';

/**
 * Top of a group page (private and public): initials on the primary sport's colour, name,
 * type, town, members, access, sports with levels and disciplines. `children` goes under it
 * (a notice such as "your request is pending").
 */
export function GroupHero({ group, children }: { group: GroupDetail; children?: ReactNode }) {
  const t = useTranslations('groups');
  const sport = primaryGroupSport(group.sports);

  const facts: { key: string; icon: ReactNode; text: string }[] = [
    { key: 'members', icon: <UsersRound />, text: t('memberCount', { count: group.memberCount }) },
    ...(group.municipality
      ? [{ key: 'town', icon: <MapPin />, text: `${group.municipality.name} · ${group.municipality.provinceName}` }]
      : []),
    ...(group.visibility === 'private' ? [{ key: 'private', icon: <Lock />, text: t('visibility.private') }] : []),
    ...(group.joinPolicy === 'approval' ? [{ key: 'approval', icon: <ShieldCheck />, text: t('joinPolicy.approval') }] : []),
  ];

  return (
    <section aria-labelledby="group-name" className="overflow-hidden -mx-4 border-y border-border bg-card sm:mx-0 sm:rounded-lg sm:border-x">
      {group.mainImagePathBase && (
        <ResponsiveImage
          pathBase={group.mainImagePathBase}
          alt=""
          size="large"
          sizes="(min-width: 768px) 768px, 100vw"
          loading="eager"
          className="aspect-[3/1] w-full"
        />
      )}
      {group.mainImagePathBase && <PhotoCredit credit={group.mainImageCredit} />}
      <div className="p-5 sm:p-6">
        <div className="flex flex-col gap-4 sm:flex-row sm:items-center">
          <span
            aria-hidden="true"
            className={cn(
              'inline-flex size-20 shrink-0 items-center justify-center rounded-2xl font-heading text-3xl font-black sm:size-24',
              sport ? SPORT_AVATAR_TINT[sport] : NEUTRAL_AVATAR_TINT
            )}
          >
            {initials(group.name) || '?'}
          </span>
          <div className="min-w-0 space-y-2">
            <p className="text-xs font-bold uppercase tracking-wide text-muted-foreground">{t(`types.${group.type}`)}</p>
            <h1 id="group-name" className="break-words text-3xl font-black sm:text-4xl">
              {group.name}
            </h1>
            <ul className="flex flex-wrap gap-x-4 gap-y-1 text-sm text-muted-foreground">
              {facts.map((fact) => (
                <li
                  key={fact.key}
                  className="inline-flex items-center gap-1.5 [&_svg]:size-4 [&_svg]:shrink-0 [&_svg]:text-primary"
                >
                  <span aria-hidden="true">{fact.icon}</span>
                  <span className="tabular">{fact.text}</span>
                </li>
              ))}
            </ul>
          </div>
        </div>

        {group.sports.length > 0 && (
          <div className="mt-5">
            <h2 className="sr-only">{t('sportsTitle')}</h2>
            <GroupSportBadges sports={group.sports} detailed />
          </div>
        )}

        {children && <div className="mt-5">{children}</div>}
      </div>
    </section>
  );
}

/** Description and links of a group, as a card. Nothing when it has neither. */
export function GroupAbout({ group }: { group: GroupDetail }) {
  const t = useTranslations('groups');
  if (!group.description && !group.websiteUrl && !group.instagramUrl) return null;
  const link =
    'inline-flex min-h-11 items-center gap-2 rounded-full border border-input bg-card px-4 text-sm font-bold text-foreground hover:bg-muted [&_svg]:size-4 [&_svg]:text-primary';
  return (
    <section className="-mx-4 border-y border-border bg-card sm:mx-0 sm:rounded-lg sm:border-x p-4 sm:p-5">
      <h2 className="text-lg font-extrabold">{t('about')}</h2>
      {group.description && <p className="mt-3 whitespace-pre-line break-words">{group.description}</p>}
      {(group.websiteUrl || group.instagramUrl) && (
        <div className="mt-4 flex flex-wrap gap-2">
          {group.websiteUrl && (
            <a href={group.websiteUrl} target="_blank" rel="noopener noreferrer nofollow" className={link}>
              <Globe aria-hidden="true" />
              {t('website')}
            </a>
          )}
          {group.instagramUrl && (
            <a href={group.instagramUrl} target="_blank" rel="noopener noreferrer nofollow" className={link}>
              <Instagram aria-hidden="true" />
              {t('instagram')}
            </a>
          )}
        </div>
      )}
    </section>
  );
}

/** The group's gallery (path bases in display order), read-only; uploads are admin-panel only. */
export function GroupGallery({ images }: { images?: string[] }) {
  const t = useTranslations('images.groupGallery');
  if (!images || images.length === 0) return null;
  return (
    <section aria-labelledby="group-gallery-title" className="-mx-4 border-y border-border bg-card sm:mx-0 sm:rounded-lg sm:border-x p-4 sm:p-5">
      <h2 id="group-gallery-title" className="text-lg font-extrabold">
        {t('title', { count: images.length })}
      </h2>
      <div className="mt-4">
        <PhotoGrid images={images} label={t('label')} />
      </div>
    </section>
  );
}
