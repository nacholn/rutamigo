/** Tabs of /private/explore (`?tab=`, default meetups). */
export const EXPLORE_TABS = ['meetups', 'routes', 'groups', 'people'] as const;
export type ExploreTab = (typeof EXPLORE_TABS)[number];

export const readExploreTab = (value: string | null | undefined): ExploreTab =>
  (EXPLORE_TABS as readonly string[]).includes(value ?? '') ? (value as ExploreTab) : 'meetups';

/** URL of an Explore tab; switching tabs drops the previous tab's filters. */
export const exploreTabPath = (locale: string, tab: ExploreTab) =>
  tab === 'meetups' ? `/${locale}/private/explore` : `/${locale}/private/explore?tab=${tab}`;
