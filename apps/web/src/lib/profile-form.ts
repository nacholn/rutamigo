import type { ProfileErrorCode, ProfileField, ProfileFieldError } from '@rutamigo/config';

/**
 * Bridges the shared profile rules (@rutamigo/config parseProfile*) and the forms: the same
 * `{ field, code, index }` comes from the client-side check or from the API (`details`).
 */

/** Pace typed but not readable ("5:7", "abc"): fails parseProfileSports like any bad pace. */
export const INVALID_PACE_DRAFT = 0;

const FIELDS: readonly ProfileField[] = ['name', 'bio', 'municipalityId', 'locale', 'sports', 'acceptTerms'];

/** The field error inside an API 400 `details`, if it is one. */
export function profileErrorFromApi(details: unknown): ProfileFieldError | null {
  if (!details || typeof details !== 'object') return null;
  const { field, code, index } = details as Record<string, unknown>;
  if (typeof field !== 'string' || !FIELDS.includes(field as ProfileField) || typeof code !== 'string') {
    return null;
  }
  return {
    field: field as ProfileField,
    code: code as ProfileErrorCode,
    ...(typeof index === 'number' ? { index } : {}),
  };
}

/** Translation key (inside the `profile` namespace) for a field error. */
export function profileErrorKey({ field, code }: ProfileFieldError): string {
  if (field === 'sports' && code === 'required') return 'errors.sportsRequired';
  if (field === 'municipalityId') return 'errors.municipalityRequired';
  if (field === 'acceptTerms') return 'errors.termsRequired';
  return `errors.${code}`;
}
