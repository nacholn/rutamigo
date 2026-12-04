import { NextResponse } from 'next/server';
import { fail } from '@/lib/api-response';
import { buildAccountExport, exportFileName } from '@/lib/account-export';
import { withAuth } from '@/lib/middleware/withAuth';
import { noProfile } from '@/lib/social-api';

export const dynamic = 'force-dynamic';

/**
 * GET /api/private/me/export — the signed-in person's data as a JSON file download
 * (AccountExport, docs/features/FEATURE_PRIVACY.md). A file, so NOT wrapped in ok():
 * `Content-Disposition: attachment; filename="rutamigo-export-YYYY-MM-DD.json"`, never cached.
 * Errors keep the usual envelope: 403 no_profile · 500.
 */
export const GET = withAuth(async (request) => {
  try {
    const now = new Date();
    const data = await buildAccountExport(request.userId!, now);
    if (!data) return noProfile();
    return new NextResponse(JSON.stringify(data, null, 2), {
      status: 200,
      headers: {
        'Content-Type': 'application/json; charset=utf-8',
        'Content-Disposition': `attachment; filename="${exportFileName(now)}"`,
        'Cache-Control': 'no-store',
        // Cross-origin callers (direct api. calls) can read the file name too.
        'Access-Control-Expose-Headers': 'Content-Disposition',
      },
    });
  } catch (error) {
    console.error('[MeExport] GET error:', error);
    return fail('Internal server error', 500);
  }
});
