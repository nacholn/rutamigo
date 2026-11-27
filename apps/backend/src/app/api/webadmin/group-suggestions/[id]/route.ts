import { isGroupSuggestionAction, parseAdminNote, parseGroupPayload } from '@rutamigo/config';
import { fail, ok, readJson } from '@/lib/api-response';
import type { NewGroup } from '@/lib/admin-groups';
import { invalidGroupField, readId } from '@/lib/group-api';
import {
  approveSuggestion,
  getAdminGroupSuggestion,
  getSuggestionForReview,
  rejectSuggestion,
} from '@/lib/group-suggestions';
import { withAdmin } from '@/lib/middleware/withAdmin';
import { getMunicipality } from '@/lib/municipalities';
import { notify } from '@/lib/notifications';

export const dynamic = 'force-dynamic';

const invalidId = () => fail('Invalid suggestion id', 400, { field: 'id' });
const notFound = () => fail('Suggestion not found', 404);

/** GET /api/webadmin/group-suggestions/:id — one suggestion (AdminGroupSuggestion). */
export const GET = withAdmin(async (_request, { params }) => {
  try {
    const id = readId(params.id);
    if (!id) return invalidId();
    const suggestion = await getAdminGroupSuggestion(id);
    return suggestion ? ok(suggestion) : notFound();
  } catch (error) {
    console.error('[WebAdmin] GroupSuggestion GET error:', error);
    return fail('Internal server error', 500);
  }
});

/**
 * PATCH /api/webadmin/group-suggestions/:id
 * - `{ action: 'approve', group?: {...GroupPayload}, ownerUserId? }` → creates the group (the
 *   suggestion's name, description, type, town and sports, overridden by `group`), its sports
 *   and the owner (default: the person who suggested it) and marks the suggestion approved, in
 *   ONE transaction. 200 `{ suggestion, group: { id, slug, name } }`; notifies
 *   `group_suggestion_approved`.
 * - `{ action: 'reject', note? }` → 200 `{ suggestion }`; notifies `group_suggestion_rejected`.
 * 400 field action / group fields / ownerUserId · 404 · 409 not_pending ·
 * 400 owner_unavailable (owner missing or blocked account).
 */
export const PATCH = withAdmin(async (request, { params }) => {
  try {
    const id = readId(params.id);
    if (!id) return invalidId();
    const body = await readJson(request);
    if (!body || !isGroupSuggestionAction(body.action)) return fail('Invalid action', 400, { field: 'action' });
    const admin = request.userId!;

    if (body.action === 'reject') {
      const note = parseAdminNote(body.note);
      if (!note.ok) return invalidGroupField(note);
      const outcome = await rejectSuggestion(admin, id, note.value);
      if (outcome.kind === 'not_found') return notFound();
      if (outcome.kind === 'not_pending') {
        return fail('Suggestion already reviewed', 409, { reason: 'not_pending', status: outcome.status });
      }
      if (outcome.kind !== 'rejected') return fail('Internal server error', 500);
      await notify({
        userId: outcome.suggester,
        type: 'group_suggestion_rejected',
        actorId: null,
        relatedType: 'group_suggestion',
        relatedId: id,
        actionUrl: '/private/groups/suggestions',
        data: { suggestionId: id, name: outcome.suggestion.name, note: note.value },
      });
      return ok({ suggestion: outcome.suggestion });
    }

    // approve
    if (body.group !== undefined && (body.group === null || typeof body.group !== 'object' || Array.isArray(body.group))) {
      return fail('Invalid group', 400, { field: 'group' });
    }
    if (body.ownerUserId !== undefined && !readId(body.ownerUserId)) {
      return fail('Invalid owner', 400, { field: 'ownerUserId' });
    }
    const review = await getSuggestionForReview(id);
    if (!review) return notFound();
    if (review.status !== 'pending') {
      return fail('Suggestion already reviewed', 409, { reason: 'not_pending', status: review.status });
    }
    const merged = { ...review.defaults, ...((body.group as Record<string, unknown> | undefined) ?? {}) };
    const parsed = parseGroupPayload(merged, 'create');
    if (!parsed.ok) return invalidGroupField(parsed);
    if (parsed.value.municipalityId && !(await getMunicipality(parsed.value.municipalityId))) {
      return invalidGroupField({ field: 'municipalityId', code: 'invalid' });
    }
    const ownerUserId = readId(body.ownerUserId) ?? review.userId;

    const outcome = await approveSuggestion(admin, id, parsed.value as NewGroup, ownerUserId);
    switch (outcome.kind) {
      case 'not_found':
        return notFound();
      case 'not_pending':
        return fail('Suggestion already reviewed', 409, { reason: 'not_pending', status: outcome.status });
      case 'owner_unavailable':
        return fail('Owner not available', 400, { field: 'ownerUserId', reason: 'owner_unavailable' });
      case 'approved': {
        const { group } = outcome;
        await notify({
          userId: outcome.suggester,
          type: 'group_suggestion_approved',
          actorId: null,
          relatedType: 'group',
          relatedId: group.id,
          actionUrl: `/private/groups/${group.slug}`,
          data: { suggestionId: id, groupId: group.id, groupSlug: group.slug, groupName: group.name },
        });
        return ok({ suggestion: outcome.suggestion, group });
      }
      default:
        return fail('Internal server error', 500);
    }
  } catch (error) {
    console.error('[WebAdmin] GroupSuggestion PATCH error:', error);
    return fail('Internal server error', 500);
  }
});
