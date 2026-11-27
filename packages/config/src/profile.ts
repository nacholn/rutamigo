import { isSupportedLocale, type SupportedLocale } from './constants';
import { isMunicipalityId } from './municipalities';
import { parseSportAttributes } from './sport-attributes';
import {
  SPORT_SLUGS,
  hasPace,
  isLevel,
  isSportSlug,
  isValidPaceFor,
  parseDisciplines,
  type SportSlug,
} from './sports';
import type { ProfileSport } from './types';

/**
 * Profile input rules, shared by the web forms (onboarding, settings) and the backend
 * (POST / PATCH /api/private/me), so both reject exactly the same things. Errors are stable
 * codes the web translates (`profile.errors.<code>`), never human text.
 */

export const PROFILE_NAME_MIN_LENGTH = 2;
export const PROFILE_NAME_MAX_LENGTH = 80;
export const PROFILE_BIO_MAX_LENGTH = 500;

export type ProfileField = 'name' | 'bio' | 'municipalityId' | 'locale' | 'sports' | 'acceptTerms';

export type ProfileErrorCode =
  | 'required'
  | 'invalid'
  | 'too_short'
  | 'too_long'
  | 'too_many'
  | 'duplicate'
  | 'pace'
  | 'attributes'
  | 'primary';

export interface ProfileFieldError {
  field: ProfileField;
  code: ProfileErrorCode;
  /** Position in `sports` when the error is about one of them. */
  index?: number;
}

export type ProfileParseResult<T> = ({ ok: true; value: T }) | ({ ok: false } & ProfileFieldError);

/** Body of POST /api/private/me (onboarding) and PATCH /api/private/me (settings). */
export interface ProfilePayload {
  name?: string;
  bio?: string | null;
  municipalityId?: string;
  locale?: SupportedLocale;
  sports?: ProfileSport[];
  /** Onboarding only: must be true. */
  acceptTerms?: boolean;
}

const invalid = (field: ProfileField, code: ProfileErrorCode, index?: number) =>
  ({ ok: false, field, code, ...(index === undefined ? {} : { index }) }) as const;

/** Trimmed, inner whitespace collapsed, 2–80 characters. */
export function parseProfileName(value: unknown): ProfileParseResult<string> {
  if (typeof value !== 'string') return invalid('name', 'required');
  const name = value.trim().replace(/\s+/g, ' ');
  if (!name) return invalid('name', 'required');
  if (name.length < PROFILE_NAME_MIN_LENGTH) return invalid('name', 'too_short');
  if (name.length > PROFILE_NAME_MAX_LENGTH) return invalid('name', 'too_long');
  return { ok: true, value: name };
}

/** Empty or missing → null; otherwise trimmed and at most 500 characters. */
export function parseProfileBio(value: unknown): ProfileParseResult<string | null> {
  if (value === null || value === undefined) return { ok: true, value: null };
  if (typeof value !== 'string') return invalid('bio', 'invalid');
  const bio = value.trim();
  if (bio.length > PROFILE_BIO_MAX_LENGTH) return invalid('bio', 'too_long');
  return { ok: true, value: bio || null };
}

/**
 * The sports a person practises: 1 to all of them, no repeats, a valid level, disciplines of
 * that sport, for pace and speed sports (running, trail, cycling) an optional pace in s/km inside
 * that sport's range, and the answers to its profile questions. Duration sports (trekking) never
 * store a pace. Exactly one is primary: none marked → the first one; two marked → error.
 */
export function parseProfileSports(value: unknown): ProfileParseResult<ProfileSport[]> {
  if (!Array.isArray(value) || value.length === 0) return invalid('sports', 'required');
  if (value.length > SPORT_SLUGS.length) return invalid('sports', 'too_many');

  const seen = new Set<SportSlug>();
  const sports: ProfileSport[] = [];

  for (const [index, raw] of value.entries()) {
    if (!raw || typeof raw !== 'object') return invalid('sports', 'invalid', index);
    const item = raw as Record<string, unknown>;

    if (!isSportSlug(item.sport)) return invalid('sports', 'invalid', index);
    const sport = item.sport;
    if (seen.has(sport)) return invalid('sports', 'duplicate', index);
    seen.add(sport);

    if (!isLevel(item.level)) return invalid('sports', 'invalid', index);

    const disciplines = parseDisciplines(sport, item.disciplines ?? []);
    if (!disciplines) return invalid('sports', 'invalid', index);

    let paceSecPerKm: number | null = null;
    if (hasPace(sport) && item.paceSecPerKm !== null && item.paceSecPerKm !== undefined) {
      if (!isValidPaceFor(sport, item.paceSecPerKm)) return invalid('sports', 'pace', index);
      paceSecPerKm = item.paceSecPerKm;
    }

    const attributes = parseSportAttributes(sport, 'profile', item.attributes);
    if (!attributes) return invalid('sports', 'attributes', index);

    sports.push({
      sport,
      level: item.level,
      disciplines,
      paceSecPerKm,
      attributes,
      isPrimary: item.isPrimary === true,
    });
  }

  const primaries = sports.filter((s) => s.isPrimary).length;
  if (primaries > 1) return invalid('sports', 'primary');
  if (primaries === 0) sports[0].isPrimary = true;

  return { ok: true, value: sports };
}

/**
 * Validates a whole payload. `create` (onboarding) requires name, municipality, sports and
 * accepted terms; `update` (settings) only checks the fields that are present.
 */
export function parseProfilePayload(
  body: Record<string, unknown>,
  mode: 'create' | 'update'
): ProfileParseResult<ProfilePayload> {
  const value: ProfilePayload = {};
  const creating = mode === 'create';

  if (creating || body.name !== undefined) {
    const name = parseProfileName(body.name);
    if (!name.ok) return name;
    value.name = name.value;
  }

  if (body.bio !== undefined) {
    const bio = parseProfileBio(body.bio);
    if (!bio.ok) return bio;
    value.bio = bio.value;
  }

  if (creating || body.municipalityId !== undefined) {
    if (body.municipalityId === undefined || body.municipalityId === null || body.municipalityId === '') {
      return invalid('municipalityId', 'required');
    }
    if (!isMunicipalityId(body.municipalityId)) return invalid('municipalityId', 'invalid');
    value.municipalityId = body.municipalityId;
  }

  if (body.locale !== undefined) {
    if (!isSupportedLocale(body.locale)) return invalid('locale', 'invalid');
    value.locale = body.locale;
  }

  if (creating || body.sports !== undefined) {
    const sports = parseProfileSports(body.sports);
    if (!sports.ok) return sports;
    value.sports = sports.value;
  }

  if (creating) {
    if (body.acceptTerms !== true) return invalid('acceptTerms', 'required');
    value.acceptTerms = true;
  }

  return { ok: true, value };
}
