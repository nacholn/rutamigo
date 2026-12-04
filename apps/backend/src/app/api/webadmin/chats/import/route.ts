import { fail, ok, readJson } from '@/lib/api-response';
import { rejectUnknown } from '@/lib/article-api';
import { checkMessageBundle, importMessageBundle } from '@/lib/chat-import';
import { withAdmin } from '@/lib/middleware/withAdmin';

export const dynamic = 'force-dynamic';
export const maxDuration = 300;

/**
 * POST /api/webadmin/chats/import `{ version: 1, items: MessageThreadImportItem[], dryRun? }` —
 * writes the history of each group or meetup chat with its own dates, silently (no events, no
 * push). Senders must be members of the chat. 200 DemoImportResult (created / valid / skipped
 * `exists` / failed `invalid` | `ref` + field, `error`) · 400 { field } for the file itself.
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
    const check = checkMessageBundle(body);
    if (!check.ok) return fail(check.error, 400, { field: check.field });
    return ok(await importMessageBundle(check, { dryRun: body.dryRun === true }));
  } catch (error) {
    console.error('[WebAdmin] Chats import error:', error);
    return fail('Internal server error', 500);
  }
});
