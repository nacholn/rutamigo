import { GROUP_MEMBER_STATUSES, isGroupRole, type GroupMemberStatus } from '@rutamigo/config';
import { fail, ok, readJson } from '@/lib/api-response';
import { getAdminGroup, groupExists, listAdminGroupMembers, setMemberRole } from '@/lib/admin-groups';
import { groupNotFound, invalidGroupId, readId } from '@/lib/group-api';
import { withAdmin } from '@/lib/middleware/withAdmin';
import { notify } from '@/lib/notifications';
import { parsePagination } from '@/lib/pagination';
import { invalidUserId } from '@/lib/social-api';

export const dynamic = 'force-dynamic';

const isStatus = (v: string): v is GroupMemberStatus => (GROUP_MEMBER_STATUSES as readonly string[]).includes(v);

/**
 * GET /api/webadmin/groups/:id/members?status=active|pending&search=&limit=&offset=
 * PaginatedData<AdminGroupMember> (no block filter), owner and admins first.
 */
export const GET = withAdmin(async (request, { params }) => {
  try {
    const id = readId(params.id);
    if (!id) return invalidGroupId();
    const sp = request.nextUrl.searchParams;
    const status = sp.get('status') || null;
    if (status !== null && !isStatus(status)) return fail('Invalid status', 400, { field: 'status' });
    const search = (sp.get('search') ?? '').trim().slice(0, 100);
    const { limit, offset } = parsePagination(sp, { defaultLimit: 25, maxLimit: 100 });
    if (!(await groupExists(id))) return groupNotFound();
    return ok(await listAdminGroupMembers(id, { search, status, limit, offset }));
  } catch (error) {
    console.error('[WebAdmin] Group members GET error:', error);
    return fail('Internal server error', 500);
  }
});

/**
 * PATCH /api/webadmin/groups/:id/members { userId, role: 'owner' | 'admin' | 'member' } —
 * admin override: sets the role, adding the person as an active member if needed. `owner`
 * transfers ownership (the previous owner becomes admin) in one transaction.
 * 200 `{ groupId, userId, role, changed }` · 400 field userId / role · 404 group ·
 * 404 user_not_available · 409 owner_required (demoting the owner: set another owner instead).
 */
export const PATCH = withAdmin(async (request, { params }) => {
  try {
    const id = readId(params.id);
    if (!id) return invalidGroupId();
    const body = await readJson(request);
    const userId = readId(body?.userId);
    if (!userId) return invalidUserId();
    if (!isGroupRole(body?.role)) return fail('Invalid role', 400, { field: 'role' });
    const role = body.role;

    const outcome = await setMemberRole(id, userId, role, request.userId!);
    switch (outcome.kind) {
      case 'not_found':
        return groupNotFound();
      case 'user_unavailable':
        return fail('User not available', 404, { reason: 'user_not_available' });
      case 'owner_required':
        return fail('A group needs an owner: set another owner first', 409, { reason: 'owner_required' });
      case 'done': {
        if (outcome.changed) {
          const group = await getAdminGroup(id);
          if (group?.isActive) {
            await notify({
              userId,
              type: 'group_role_changed',
              actorId: null,
              relatedType: 'group',
              relatedId: id,
              actionUrl: `/private/groups/${group.slug}`,
              data: { groupId: id, groupSlug: group.slug, groupName: group.name, role },
            });
          }
        }
        return ok({ groupId: id, userId, role, changed: outcome.changed });
      }
    }
  } catch (error) {
    console.error('[WebAdmin] Group members PATCH error:', error);
    return fail('Internal server error', 500);
  }
});
