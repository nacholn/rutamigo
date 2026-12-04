import { isFeedTab, type FeedTab } from '@rutamigo/config';

/** Home feed tabs (docs/features/FEATURE_FEED.md, "Web"). */

/** `?tab=` of the home feed (default following). */
export const readFeedTab = (value: string | null | undefined): FeedTab => (isFeedTab(value) ? value : 'following');

/** URL of a home feed tab; the default tab has no param. */
export const feedTabHref = (locale: string, tab: FeedTab) =>
  tab === 'following' ? `/${locale}/private` : `/${locale}/private?tab=${tab}`;
