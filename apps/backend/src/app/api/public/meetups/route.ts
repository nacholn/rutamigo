import { fail, ok } from '@/lib/api-response';
import { parseMeetupFilters } from '@/lib/meetup-api';
import { searchMeetups } from '@/lib/meetups';
import { parseCursorParams } from '@/lib/pagination';
import { invalidCursor } from '@/lib/social-api';
import type { NextRequest } from 'next/server';

export const dynamic = 'force-dynamic';

/**
 * GET /api/public/meetups — `CursorPage<PublicMeetupSummary>`: public meetups (no group or an
 * active public group), never cancelled, same filters as the private list except going /
 * organized / includeCancelled (400). Only the organiser's display name, no other personal data.
 */
export async function GET(request: NextRequest) {
  try {
    const searchParams = request.nextUrl.searchParams;
    const page = parseCursorParams(searchParams);
    if (!page) return invalidCursor();
    const parsed = await parseMeetupFilters(searchParams, { tier: 'public' });
    if (!parsed.ok) return fail('Invalid filter', 400, { field: parsed.field });
    return ok(await searchMeetups(null, parsed.filters, page));
  } catch (error) {
    console.error('[PublicMeetups] GET error:', error);
    return fail('Internal server error', 500);
  }
}
