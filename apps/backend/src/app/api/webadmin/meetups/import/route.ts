import { fail, ok, readJson } from '@/lib/api-response';
import { rejectUnknown } from '@/lib/article-api';
import { checkMeetupBundle, importMeetupBundle } from '@/lib/meetup-import';
import { withAdmin } from '@/lib/middleware/withAdmin';

export const dynamic = 'force-dynamic';
/** Up to 100 meetups, each with its participants and chat. */
export const maxDuration = 300;

/**
 * POST /api/webadmin/meetups/import `{ version: 1, items: MeetupImportItem[], dryRun? }` — creates
 * each meetup with the app's checks (organiser = an active member of its group), signs the
 * participants up (waitlisted past the cap) and closes the ones already over as finished.
 * 200 DemoImportResult (created / valid / skipped `exists` / failed `invalid` | `ref` + field,
 * `error`) · 400 { field } for the file itself.
 */
export const POST = withAdmin(async (request) => {
  try {
    const body = await readJson(request);
    if (!body) return fail('Invalid JSON body', 400);
    const unknown = rejectUnknown(body, ['version', 'items', 'dryRun']);
    if (unknown) return unknown;
    if (body.dryRun !== undefined && typeof body.dryRun !== 'boolean') {
      return fail('Must be true or false', 400, { field: 'dryRun' });
    }
    const now = new Date();
    const check = checkMeetupBundle(body, now);
    if (!check.ok) return fail(check.error, 400, { field: check.field });
    return ok(await importMeetupBundle(check, { dryRun: body.dryRun === true, now }));
  } catch (error) {
    console.error('[WebAdmin] Meetups import error:', error);
    return fail('Internal server error', 500);
  }
});
