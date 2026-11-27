import { parseNotificationPreferencesPatch } from '@rutamigo/config';
import { fail, ok, readJson } from '@/lib/api-response';
import { withAuth } from '@/lib/middleware/withAuth';
import { getNotificationPreferences, updateNotificationPreferences } from '@/lib/notification-preferences';
import { noProfile } from '@/lib/social-api';

export const dynamic = 'force-dynamic';

/** GET /api/private/notification-preferences — every type × { inApp, push, email }, merged with the defaults. */
export const GET = withAuth(async (request) => {
  try {
    const preferences = await getNotificationPreferences(request.userId!);
    return preferences ? ok(preferences) : noProfile();
  } catch (error) {
    console.error('[NotificationPreferences] GET error:', error);
    return fail('Internal server error', 500);
  }
});

/**
 * PATCH /api/private/notification-preferences { [type]: { inApp?, push?, email? } } — partial.
 * 400 `{ field, code }` for an unknown type or channel or a non-boolean. Returns the full set.
 */
export const PATCH = withAuth(async (request) => {
  try {
    const body = await readJson(request);
    if (!body) return fail('Invalid JSON body', 400);
    const parsed = parseNotificationPreferencesPatch(body);
    if (!parsed.ok) {
      return fail('Invalid notification preferences', 400, { field: parsed.field, code: parsed.code });
    }
    const preferences = await updateNotificationPreferences(request.userId!, parsed.value);
    return preferences ? ok(preferences) : noProfile();
  } catch (error) {
    console.error('[NotificationPreferences] PATCH error:', error);
    return fail('Internal server error', 500);
  }
});
