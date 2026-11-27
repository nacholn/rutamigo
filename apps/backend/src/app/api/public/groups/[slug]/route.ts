import { NextRequest } from 'next/server';
import { fail, ok } from '@/lib/api-response';
import { groupNotFound } from '@/lib/group-api';
import { getPublicGroup, isGroupSlug } from '@/lib/groups';

export const dynamic = 'force-dynamic';

/**
 * GET /api/public/groups/:slug — public detail of a public, active group (no member list,
 * only `counts.members`). Private or inactive groups → 404.
 */
export async function GET(_request: NextRequest, context: { params: Promise<{ slug: string }> }) {
  try {
    const { slug } = await context.params;
    if (!isGroupSlug(slug)) return fail('Invalid slug', 400, { field: 'slug' });
    const group = await getPublicGroup(slug);
    return group ? ok(group) : groupNotFound();
  } catch (error) {
    console.error('[PublicGroups] detail GET error:', error);
    return fail('Internal server error', 500);
  }
}
