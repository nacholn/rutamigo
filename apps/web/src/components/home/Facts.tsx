import { getLocale, getTranslations } from 'next-intl/server';
import { LEVELS, SPORT_DISCIPLINES, SPORT_SLUGS } from '@rutamigo/config';

/** Rows in apps/backend/data/municipalities.csv (INE). A test keeps both in sync. */
export const MUNICIPALITY_COUNT = 8132;

const DISCIPLINE_COUNT = Object.values(SPORT_DISCIPLINES).reduce((n, list) => n + list.length, 0);

/** Three real numbers of the platform, on a Sun strip. */
export async function Facts() {
  const t = await getTranslations('facts');
  const locale = await getLocale();
  const nf = new Intl.NumberFormat(locale, { useGrouping: 'always' });

  const facts = [
    { value: SPORT_SLUGS.length, label: t('sports', { disciplines: DISCIPLINE_COUNT }) },
    { value: MUNICIPALITY_COUNT, label: t('municipalities') },
    { value: LEVELS.length, label: t('levels') },
  ];

  return (
    <section className="bg-sun text-ink">
      <dl className="container-page grid gap-6 py-10 sm:grid-cols-3">
        {facts.map((f) => (
          <div key={f.label} className="flex items-baseline gap-3">
            <dt className="order-2 text-sm font-bold leading-snug">{f.label}</dt>
            <dd className="order-1 font-heading text-4xl font-black tabular sm:text-5xl">
              {nf.format(f.value)}
            </dd>
          </div>
        ))}
      </dl>
    </section>
  );
}
