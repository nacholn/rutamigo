import type { Metadata } from 'next';
import { notFound } from 'next/navigation';
import { getTranslations, setRequestLocale } from 'next-intl/server';
import { PublicGroupsFrame } from '@/components/groups/PublicGroupsFrame';
import { publicAlternates, publicPath } from '@rutamigo/config';
import { detailMetadata, detailPath, largeImageUrl, meetupMeta } from '@/lib/seo-detail';
import { getPublicMeetupForSeo } from '@/lib/seo-api';
import { breadcrumbLd, jsonLdHtml, meetupEventLd } from '@/lib/structured-data';
import { PublicMeetupView } from './PublicMeetupView';

type Params = Promise<{ locale: string; idOrSlug: string }>;

/**
 * Title, description, canonical (always the slug, also when opened by id), Open Graph and a
 * SportsEvent JSON-LD, read on the server. A cancelled meetup stays reachable but noindex.
 */
export async function generateMetadata(props: { params: Params }): Promise<Metadata> {
  const { locale, idOrSlug } = await props.params;
  const found = await getPublicMeetupForSeo(decodeURIComponent(idOrSlug));
  if (found.kind === 'found') {
    const meetup = found.data;
    const t = await getTranslations({ locale });
    return detailMetadata({
      locale,
      section: 'meetups',
      slug: meetup.slug,
      ...meetupMeta(meetup, locale, t),
      image: largeImageUrl(meetup.mainImagePathBase),
      noindex: meetup.status === 'cancelled',
    });
  }
  const t = await getTranslations({ locale, namespace: 'meetups.public' });
  return {
    title: t('detailMetaTitle'),
    description: t('metaDescription'),
    alternates: {
      canonical: publicPath(locale, 'meetups', decodeURIComponent(idOrSlug)),
      languages: publicAlternates('meetups', decodeURIComponent(idOrSlug)),
    },
  };
}

/** /[locale]/meetups/[idOrSlug] — a public meetup (publicApi only) with a sign-in CTA. */
export default async function PublicMeetupPage(props: { params: Params }) {
  const { locale, idOrSlug } = await props.params;
  setRequestLocale(locale);
  const key = decodeURIComponent(idOrSlug);
  const found = await getPublicMeetupForSeo(key);
  // A real 404 for search engines; when the backend could not be asked, the client view decides.
  if (found.kind === 'missing') notFound();

  let jsonLd: string | undefined;
  if (found.kind === 'found') {
    const meetup = found.data;
    const t = await getTranslations({ locale });
    const path = detailPath(locale, 'meetups', meetup.slug);
    jsonLd = jsonLdHtml([
      meetupEventLd({
        name: meetup.title,
        description: meetupMeta(meetup, locale, t).description,
        path,
        startDate: meetup.startsAt,
        durationMinutes: meetup.estimatedMinutes,
        cancelled: meetup.status === 'cancelled',
        sport: t(`sports.${meetup.sport}.name`),
        town: meetup.municipality,
        meetingPoint: meetup.meetingPointName,
        latitude: meetup.meetingLatitude,
        longitude: meetup.meetingLongitude,
        organizer: meetup.group
          ? { name: meetup.group.name, path: detailPath(locale, 'groups', meetup.group.slug) }
          : meetup.organizerName
            ? { name: meetup.organizerName }
            : null,
        image: largeImageUrl(meetup.mainImagePathBase),
      }),
      breadcrumbLd([
        { name: t('articles.breadcrumbHome'), path: `/${locale}` },
        { name: t('meetups.public.breadcrumb'), path: publicPath(locale, 'meetups') },
        { name: meetup.title, path },
      ]),
    ]);
  }

  return (
    <PublicGroupsFrame locale={locale} section="meetups" jsonLd={jsonLd} alternates={publicAlternates('meetups', found.kind === 'found' ? found.data.slug : key)}>
      <PublicMeetupView key={idOrSlug} idOrSlug={key} />
    </PublicGroupsFrame>
  );
}
