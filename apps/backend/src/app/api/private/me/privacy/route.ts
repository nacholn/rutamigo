import { parsePrivacySettingsPatch } from '@rutamigo/config';
import { fail, ok, readJson } from '@/lib/api-response';
import { withAuth } from '@/lib/middleware/withAuth';
import { getPrivacySettings, updatePrivacySettings } from '@/lib/privacy';
import { noProfile } from '@/lib/social-api';

export const dynamic = 'force-dynamic';

/**
 * GET /api/private/me/privacy — `{ profileVisibility, showInPeople, activityVisibility,
 * friendRequestsFrom }` (docs/features/FEATURE_PRIVACY.md). 403 no_profile before the onboarding.
 */
export const GET = withAuth(async (request) => {
  try {
    const settings = await getPrivacySettings(request.userId!);
    return settings ? ok(settings) : noProfile();
  } catch (error) {
    console.error('[MePrivacy] GET error:', error);
    return fail('Internal server error', 500);
  }
});

/**
 * PATCH /api/private/me/privacy — any of the four settings (partial). 400 `{ field, code }`:
 * invalid_body / empty (field body), unknown_field, invalid. Returns the full settings.
 */
export const PATCH = withAuth(async (request) => {
  try {
    const body = await readJson(request);
    if (!body) return fail('Invalid JSON body', 400);
    const parsed = parsePrivacySettingsPatch(body);
    if (!parsed.ok) return fail('Invalid privacy settings', 400, { field: parsed.field, code: parsed.code });

    const settings = await updatePrivacySettings(request.userId!, parsed.value);
    return settings ? ok(settings) : noProfile();
  } catch (error) {
    console.error('[MePrivacy] PATCH error:', error);
    return fail('Internal server error', 500);
  }
});
