import { fail, ok } from '@/lib/api-response';
import { failureResponse, meetupFailures } from '@/lib/meetup-errors';
import { readUuid } from '@/lib/meetup-api';
import { getPublicMeetup, isMeetupSlug } from '@/lib/meetups';
import type { NextRequest } from 'next/server';

export const dynamic = 'force-dynamic';

/**
 * GET /api/public/meetups/:idOrSlug — `PublicMeetupDetail` (no participants). 404 for private
 * meetups, meetups of private or inactive groups, and unknown ids.
 */
export async function GET(_request: NextRequest, { params }: { params: Promise<{ idOrSlug: string }> }) {
  try {
    const { idOrSlug } = await params;
    const id = readUuid(idOrSlug);
    if (!id && !isMeetupSlug(idOrSlug)) return failureResponse(meetupFailures.notFound());
    const meetup = await getPublicMeetup(id ?? idOrSlug, id !== null);
    return meetup ? ok(meetup) : failureResponse(meetupFailures.notFound());
  } catch (error) {
    console.error('[PublicMeetups] GET detail error:', error);
    return fail('Internal server error', 500);
  }
}
