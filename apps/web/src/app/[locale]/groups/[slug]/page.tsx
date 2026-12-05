import type { Metadata } from 'next';
import { notFound } from 'next/navigation';
import { getTranslations, setRequestLocale } from 'next-intl/server';
import { PublicGroupsFrame } from '@/components/groups/PublicGroupsFrame';
import { publicAlternates, publicPath } from '@rutamigo/config';
import { detailMetadata, detailPath, groupMeta, largeImageUrl, sportNames } from '@/lib/seo-detail';
import { getPublicGroupForSeo } from '@/lib/seo-api';
import { breadcrumbLd, groupLd, jsonLdHtml } from '@/lib/structured-data';
import { PublicGroupView } from './PublicGroupView';

type Params = Promise<{ locale: string; slug: string }>;

/** Own title and description, canonical, Open Graph and a SportsOrganization JSON-LD. */
export async function generateMetadata(props: { params: Params }): Promise<Metadata> {
  const { locale, slug } = await props.params;
  const found = await getPublicGroupForSeo(decodeURIComponent(slug));
  if (found.kind === 'found') {
    const group = found.data;
    const t = await getTranslations({ locale });
    return detailMetadata({
      locale,
      section: 'groups',
      slug: group.slug,
      ...groupMeta(group, locale, t),
      image: largeImageUrl(group.mainImagePathBase),
    });
  }
  const t = await getTranslations({ locale, namespace: 'groups.public' });
  return {
    title: t('detailMetaTitle'),
    description: t('metaDescription'),
    alternates: {
      canonical: publicPath(locale, 'groups', decodeURIComponent(slug)),
      languages: publicAlternates('groups', decodeURIComponent(slug)),
    },
  };
}

/** /[locale]/groups/[slug] — a public group (publicApi only; docs/features/FEATURE_GROUPS.md, "Web"). */
export default async function PublicGroupPage(props: { params: Params }) {
  const { locale, slug } = await props.params;
  setRequestLocale(locale);
  const key = decodeURIComponent(slug);
  const found = await getPublicGroupForSeo(key);
  // A real 404 for search engines; when the backend could not be asked, the client view decides.
  if (found.kind === 'missing') notFound();

  let jsonLd: string | undefined;
  if (found.kind === 'found') {
    const group = found.data;
    const t = await getTranslations({ locale });
    const path = detailPath(locale, 'groups', group.slug);
    jsonLd = jsonLdHtml([
      groupLd({
        name: group.name,
        description: group.description,
        path,
        sports: group.sports.map((s) => sportNames(t, [s.sport], locale)),
        town: group.municipality,
        image: largeImageUrl(group.mainImagePathBase),
        sameAs: [group.websiteUrl, group.instagramUrl],
      }),
      breadcrumbLd([
        { name: t('articles.breadcrumbHome'), path: `/${locale}` },
        { name: t('groups.public.breadcrumb'), path: publicPath(locale, 'groups') },
        { name: group.name, path },
      ]),
    ]);
  }

  return (
    <PublicGroupsFrame locale={locale} section="groups" jsonLd={jsonLd} alternates={publicAlternates('groups', key)}>
      <PublicGroupView key={slug} slug={key} />
    </PublicGroupsFrame>
  );
}
