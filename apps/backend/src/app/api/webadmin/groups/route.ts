import { ADMIN_GROUP_STATUSES, parseGroupPayload, type AdminGroupStatus } from '@rutamigo/config';
import { fail, ok, readJson } from '@/lib/api-response';
import { createGroup, getAdminGroup, listAdminGroups, type NewGroup } from '@/lib/admin-groups';
import { invalidGroupField, readId } from '@/lib/group-api';
import { withAdmin } from '@/lib/middleware/withAdmin';
import { getMunicipality } from '@/lib/municipalities';
import { parsePagination } from '@/lib/pagination';

export const dynamic = 'force-dynamic';

const isStatus = (v: string): v is AdminGroupStatus => (ADMIN_GROUP_STATUSES as readonly string[]).includes(v);

/**
 * GET /api/webadmin/groups?search=&status=all|active|inactive&limit=&offset=
 * PaginatedData<AdminGroup>, newest first; search matches name or slug.
 */
export const GET = withAdmin(async (request) => {
  try {
    const params = request.nextUrl.searchParams;
    const search = (params.get('search') ?? '').trim().slice(0, 100);
    const status = params.get('status') || 'all';
    if (!isStatus(status)) return fail('Invalid status', 400, { field: 'status' });
    const { limit, offset } = parsePagination(params, { defaultLimit: 25, maxLimit: 100 });
    return ok(await listAdminGroups({ search, status, limit, offset }));
  } catch (error) {
    console.error('[WebAdmin] Groups GET error:', error);
    return fail('Internal server error', 500);
  }
});

/**
 * POST /api/webadmin/groups { ...GroupPayload (name and sports required), ownerUserId } —
 * creates the group, its sports and the owner membership in one transaction, with a unique
 * slug from the name. 201 AdminGroup · 400 { field, code } · 400 owner_unavailable.
 */
export const POST = withAdmin(async (request) => {
  try {
    const body = await readJson(request);
    if (!body) return fail('Invalid JSON body', 400);
    const ownerUserId = readId(body.ownerUserId);
    if (!ownerUserId) return fail('Invalid owner', 400, { field: 'ownerUserId' });
    const parsed = parseGroupPayload(body, 'create');
    if (!parsed.ok) return invalidGroupField(parsed);
    if (parsed.value.municipalityId && !(await getMunicipality(parsed.value.municipalityId))) {
      return invalidGroupField({ field: 'municipalityId', code: 'invalid' });
    }

    const outcome = await createGroup(parsed.value as NewGroup, ownerUserId, request.userId!);
    if (outcome.kind === 'owner_unavailable') {
      return fail('Owner not available', 400, { field: 'ownerUserId', reason: 'owner_unavailable' });
    }
    return ok(await getAdminGroup(outcome.id), 201);
  } catch (error) {
    console.error('[WebAdmin] Groups POST error:', error);
    return fail('Internal server error', 500);
  }
});
