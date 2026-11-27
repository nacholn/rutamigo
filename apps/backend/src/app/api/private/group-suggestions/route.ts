import { MAX_PENDING_GROUP_SUGGESTIONS, parseGroupSuggestionPayload } from '@rutamigo/config';
import { fail, ok, readJson } from '@/lib/api-response';
import { invalidGroupField } from '@/lib/group-api';
import { createGroupSuggestion, listMySuggestions } from '@/lib/group-suggestions';
import { withAuth } from '@/lib/middleware/withAuth';
import { getMunicipality } from '@/lib/municipalities';
import { parseCursorParams } from '@/lib/pagination';
import { invalidCursor, noProfile } from '@/lib/social-api';

export const dynamic = 'force-dynamic';

/** GET /api/private/group-suggestions?cursor=&limit= — my suggestions, newest first. */
export const GET = withAuth(async (request) => {
  try {
    const page = parseCursorParams(request.nextUrl.searchParams);
    if (!page) return invalidCursor();
    return ok(await listMySuggestions(request.userId!, page));
  } catch (error) {
    console.error('[GroupSuggestions] GET error:', error);
    return fail('Internal server error', 500);
  }
});

/**
 * POST /api/private/group-suggestions { name, description?, sports: SportSlug[], type?,
 * municipalityId? } — suggests a group to the platform admins (people never create groups).
 * 201 GroupSuggestion · 400 { field, code } · 403 no_profile ·
 * 429 too_many_pending_suggestions (max MAX_PENDING_GROUP_SUGGESTIONS pending).
 */
export const POST = withAuth(async (request) => {
  try {
    const body = await readJson(request);
    if (!body) return fail('Invalid JSON body', 400);
    const parsed = parseGroupSuggestionPayload(body);
    if (!parsed.ok) return invalidGroupField(parsed);
    if (parsed.value.municipalityId && !(await getMunicipality(parsed.value.municipalityId))) {
      return invalidGroupField({ field: 'municipalityId', code: 'invalid' });
    }

    const outcome = await createGroupSuggestion(request.userId!, parsed.value);
    switch (outcome.kind) {
      case 'no_profile':
        return noProfile();
      case 'too_many_pending':
        return fail('Too many pending suggestions', 429, {
          reason: 'too_many_pending_suggestions',
          max: MAX_PENDING_GROUP_SUGGESTIONS,
        });
      case 'created':
        return ok(outcome.suggestion, 201);
    }
  } catch (error) {
    console.error('[GroupSuggestions] POST error:', error);
    return fail('Internal server error', 500);
  }
});
