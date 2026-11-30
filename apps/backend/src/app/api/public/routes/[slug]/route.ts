import { NextRequest } from 'next/server';
import { isRouteSlug } from '@rutamigo/config';
import { fail, ok } from '@/lib/api-response';
import { routeNotFound } from '@/lib/route-api';
import { getPublicRoute } from '@/lib/routes';

export const dynamic = 'force-dynamic';

/**
 * GET /api/public/routes/:slug — PublicRouteDetail of a published, live route (the creator is
 * only `creatorName`; photos as path bases). Unpublished or deleted → 404.
 */
export async function GET(_request: NextRequest, context: { params: Promise<{ slug: string }> }) {
  try {
    const { slug } = await context.params;
    if (!isRouteSlug(slug)) return fail('Invalid slug', 400, { field: 'slug' });
    const route = await getPublicRoute(slug);
    return route ? ok(route) : routeNotFound();
  } catch (error) {
    console.error('[PublicRoutes] detail GET error:', error);
    return fail('Internal server error', 500);
  }
}
