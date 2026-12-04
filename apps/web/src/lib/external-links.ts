/**
 * External links of meetups and routes (Strava, Wikiloc, Instagram…): the chip label comes from
 * the domain (components/meetups/ExternalLinks.tsx).
 */

/** Where an external link points: the label of its chip comes from the domain. */
export type ExternalLinkKind = 'strava' | 'wikiloc' | 'instagram' | 'facebook' | 'other';

const KIND_DOMAINS: [ExternalLinkKind, string][] = [
  ['strava', 'strava.com'],
  ['strava', 'strava.app.link'],
  ['wikiloc', 'wikiloc.com'],
  ['instagram', 'instagram.com'],
  ['facebook', 'facebook.com'],
  ['facebook', 'fb.com'],
];

export function externalLinkKind(url: string): ExternalLinkKind {
  let host: string;
  try {
    host = new URL(url).hostname.toLowerCase();
  } catch {
    return 'other';
  }
  for (const [kind, domain] of KIND_DOMAINS) {
    if (host === domain || host.endsWith(`.${domain}`)) return kind;
  }
  return 'other';
}

/** Only http(s) links are rendered (a stored `javascript:` URL never becomes a link). */
export function isSafeExternalUrl(url: string | null | undefined): url is string {
  if (!url) return false;
  try {
    const { protocol } = new URL(url);
    return protocol === 'https:' || protocol === 'http:';
  } catch {
    return false;
  }
}
