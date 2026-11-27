import { isGroupType, parseGroupPayload } from '@rutamigo/config';
import { fail, ok, readJson } from '@/lib/api-response';
import { deactivateGroup, getAdminGroup, updateAdminGroup } from '@/lib/admin-groups';
import { groupNotFound, invalidGroupField, invalidGroupId, readId } from '@/lib/group-api';
import { withAdmin } from '@/lib/middleware/withAdmin';
import { getMunicipality } from '@/lib/municipalities';

export const dynamic = 'force-dynamic';

/** GET /api/webadmin/groups/:id — AdminGroup (also inactive ones). */
export const GET = withAdmin(async (_request, { params }) => {
  try {
    const id = readId(params.id);
    if (!id) return invalidGroupId();
    const group = await getAdminGroup(id);
    return group ? ok(group) : groupNotFound();
  } catch (error) {
    console.error('[WebAdmin] Group GET error:', error);
    return fail('Internal server error', 500);
  }
});

/**
 * PATCH /api/webadmin/groups/:id { ...GroupPayload (any subset), isActive? } — edits fields;
 * `sports` replaces all of them. The slug never changes. 200 AdminGroup · 400 { field, code }
 * (municipalityId required when the result is a local group) · 404.
 */
export const PATCH = withAdmin(async (request, { params }) => {
  try {
    const id = readId(params.id);
    if (!id) return invalidGroupId();
    const body = await readJson(request);
    if (!body) return fail('Invalid JSON body', 400);
    if (body.isActive !== undefined && typeof body.isActive !== 'boolean') {
      return invalidGroupField({ field: 'isActive', code: 'invalid' });
    }

    const current = await getAdminGroup(id);
    if (!current) return groupNotFound();
    const parsed = parseGroupPayload(body, 'update', isGroupType(current.type) ? current.type : undefined);
    if (!parsed.ok) return invalidGroupField(parsed);
    if (parsed.value.municipalityId && !(await getMunicipality(parsed.value.municipalityId))) {
      return invalidGroupField({ field: 'municipalityId', code: 'invalid' });
    }

    const outcome = await updateAdminGroup(id, parsed.value, body.isActive as boolean | undefined);
    if (outcome.kind === 'not_found') return groupNotFound();
    if (outcome.kind === 'municipality_required') {
      return invalidGroupField({ field: 'municipalityId', code: 'required' });
    }
    return ok(await getAdminGroup(id));
  } catch (error) {
    console.error('[WebAdmin] Group PATCH error:', error);
    return fail('Internal server error', 500);
  }
});

/** DELETE /api/webadmin/groups/:id — soft delete (is_active = false). 200 `{ id, isActive: false }`. */
export const DELETE = withAdmin(async (_request, { params }) => {
  try {
    const id = readId(params.id);
    if (!id) return invalidGroupId();
    if (!(await deactivateGroup(id))) return groupNotFound();
    return ok({ id, isActive: false });
  } catch (error) {
    console.error('[WebAdmin] Group DELETE error:', error);
    return fail('Internal server error', 500);
  }
});
