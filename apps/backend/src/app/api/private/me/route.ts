import {
  DELETE_ACCOUNT_CONFIRMATION,
  parseProfilePayload,
  type ProfileFieldError,
  type ProfilePayload,
} from '@rutamigo/config';
import { deleteAccount } from '@/lib/account-deletion';
import { fail, ok, readJson } from '@/lib/api-response';
import { withAuth } from '@/lib/middleware/withAuth';
import { getMunicipality } from '@/lib/municipalities';
import { createProfile, getProfileByUserId, updateProfile } from '@/lib/profile';
import { activeSportSlugs } from '@/lib/sports';

export const dynamic = 'force-dynamic';

/** `{ field, code, index? }` in `details`: the web translates it next to the right field. */
const invalidField = ({ field, code, index }: ProfileFieldError) =>
  fail('Invalid profile data', 400, index === undefined ? { field, code } : { field, code, index });

/**
 * Checks against the database what the shared parser cannot: the town exists and every sport
 * is still active. Returns an error response, or null when everything is fine.
 */
async function checkReferences(input: ProfilePayload) {
  if (input.municipalityId && !(await getMunicipality(input.municipalityId))) {
    return invalidField({ field: 'municipalityId', code: 'invalid' });
  }
  if (input.sports) {
    const active = await activeSportSlugs(input.sports.map((s) => s.sport));
    const index = input.sports.findIndex((s) => !active.has(s.sport));
    if (index !== -1) return invalidField({ field: 'sports', code: 'invalid', index });
  }
  return null;
}

/**
 * GET /api/private/me — the signed-in user's profile with town and sports.
 * 404 (reason: no_profile) while the onboarding has not created the profile yet.
 */
export const GET = withAuth(async (request) => {
  try {
    const profile = await getProfileByUserId(request.userId!);
    if (!profile) return fail('Profile not found', 404, { reason: 'no_profile' });
    return ok(profile);
  } catch (error) {
    console.error('[Me] GET error:', error);
    return fail('Internal server error', 500);
  }
});

/**
 * POST /api/private/me — onboarding: creates the profile (name, town, sports with level,
 * disciplines and pace, accepted terms). 409 (reason: profile_exists) if it already exists.
 */
export const POST = withAuth(async (request) => {
  try {
    const body = await readJson(request);
    if (!body) return fail('Invalid JSON body', 400);

    const parsed = parseProfilePayload(body, 'create');
    if (!parsed.ok) return invalidField(parsed);
    const input = parsed.value;

    if (!request.userEmail) return fail('The account has no email', 400, { reason: 'no_email' });

    const referenceError = await checkReferences(input);
    if (referenceError) return referenceError;

    const created = await createProfile(request.userId!, request.userEmail.toLowerCase(), {
      name: input.name!,
      bio: input.bio,
      municipalityId: input.municipalityId!,
      locale: input.locale,
      sports: input.sports!,
    });
    if (!created) return fail('Profile already exists', 409, { reason: 'profile_exists' });

    return ok(await getProfileByUserId(request.userId!), 201);
  } catch (error) {
    console.error('[Me] POST error:', error);
    return fail('Internal server error', 500);
  }
});

/**
 * PATCH /api/private/me — profile settings. Any of name, bio, municipalityId, locale, sports
 * (sports replace the whole list). 404 (reason: no_profile) before the onboarding.
 */
export const PATCH = withAuth(async (request) => {
  try {
    const body = await readJson(request);
    if (!body) return fail('Invalid JSON body', 400);

    const parsed = parseProfilePayload(body, 'update');
    if (!parsed.ok) return invalidField(parsed);
    const input = parsed.value;
    if (Object.keys(input).length === 0) return fail('Nothing to update', 400);

    const referenceError = await checkReferences(input);
    if (referenceError) return referenceError;

    if (!(await updateProfile(request.userId!, input))) {
      return fail('Profile not found', 404, { reason: 'no_profile' });
    }
    return ok(await getProfileByUserId(request.userId!));
  } catch (error) {
    console.error('[Me] PATCH error:', error);
    return fail('Internal server error', 500);
  }
});

/**
 * DELETE /api/private/me { confirm: DELETE_ACCOUNT_CONFIRMATION ('DELETE', exact) } — deletes
 * the account (docs/features/FEATURE_PRIVACY.md): anonymised now, purged by the worker 30 days
 * later. 200 { deleted: true, deletedAt, purgeAfter } · 400 { field: 'confirm', code:
 * 'confirmation_mismatch' } · 404 no_profile. Afterwards withAuth answers 403 account_deleted.
 */
export const DELETE = withAuth(async (request) => {
  try {
    const body = await readJson(request);
    if (!body) return fail('Invalid JSON body', 400);
    if (body.confirm !== DELETE_ACCOUNT_CONFIRMATION) {
      return fail('Confirmation does not match', 400, { field: 'confirm', code: 'confirmation_mismatch' });
    }

    const result = await deleteAccount(request.userId!);
    switch (result.kind) {
      case 'no_profile':
        return fail('Profile not found', 404, { reason: 'no_profile' });
      case 'already_deleted':
        return fail('Account deleted', 403, { reason: 'account_deleted' });
      case 'deleted':
        return ok({ deleted: true, deletedAt: result.deletedAt, purgeAfter: result.purgeAfter });
    }
  } catch (error) {
    console.error('[Me] DELETE error:', error);
    return fail('Internal server error', 500);
  }
});
