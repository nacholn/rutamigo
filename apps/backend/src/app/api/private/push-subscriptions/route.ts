import { fail, ok, readJson } from '@/lib/api-response';
import { withAuth } from '@/lib/middleware/withAuth';
import {
  deletePushSubscription,
  isForeignKeyViolation,
  listPushDevices,
  parseEndpoint,
  parsePushSubscription,
  savePushSubscription,
} from '@/lib/push-subscriptions';
import { noProfile } from '@/lib/social-api';

export const dynamic = 'force-dynamic';

/**
 * GET /api/private/push-subscriptions[?endpoint=] — my devices (no keys, no endpoints), most
 * recent first. With `endpoint` (this browser's), that device comes with `current: true`.
 */
export const GET = withAuth(async (request) => {
  try {
    const raw = request.nextUrl.searchParams.get('endpoint');
    let current: string | null = null;
    if (raw !== null) {
      const parsed = parseEndpoint(raw);
      if (!parsed.ok) return fail('Invalid endpoint', 400, { field: parsed.field, code: parsed.code });
      current = parsed.value;
    }
    return ok(await listPushDevices(request.userId!, current));
  } catch (error) {
    console.error('[PushSubscriptions] GET error:', error);
    return fail('Internal server error', 500);
  }
});

/**
 * PUT /api/private/push-subscriptions { endpoint, keys: { p256dh, auth }, userAgent? } —
 * subscribe this browser (upsert by endpoint; an endpoint of another account moves here).
 * 201 when new, 200 when refreshed. 400 `{ field, code }`: `required | invalid | not_allowed |
 * too_long` (`not_allowed` = not an allowlisted push service). 403 `no_profile`.
 */
export const PUT = withAuth(async (request) => {
  try {
    const body = await readJson(request);
    if (!body) return fail('Invalid JSON body', 400);
    const parsed = parsePushSubscription(body, request.headers.get('user-agent'));
    if (!parsed.ok) return fail('Invalid push subscription', 400, { field: parsed.field, code: parsed.code });
    const saved = await savePushSubscription(request.userId!, parsed.value);
    return ok(saved, saved.created ? 201 : 200);
  } catch (error) {
    if (isForeignKeyViolation(error)) return noProfile();
    console.error('[PushSubscriptions] PUT error:', error);
    return fail('Internal server error', 500);
  }
});

/** DELETE /api/private/push-subscriptions { endpoint } — unsubscribe this browser. Idempotent. */
export const DELETE = withAuth(async (request) => {
  try {
    const body = await readJson(request);
    if (!body) return fail('Invalid JSON body', 400);
    const parsed = parseEndpoint(body.endpoint);
    if (!parsed.ok) return fail('Invalid endpoint', 400, { field: parsed.field, code: parsed.code });
    return ok({ deleted: await deletePushSubscription(request.userId!, parsed.value) });
  } catch (error) {
    console.error('[PushSubscriptions] DELETE error:', error);
    return fail('Internal server error', 500);
  }
});
