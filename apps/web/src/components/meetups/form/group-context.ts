import { isGroupManager, type GroupOverview } from '@rutamigo/config';
import { privateApi } from '@/lib/api';
import type { MeetupDraftGroup } from '@/lib/meetup-draft';

/** The group context of the form, from GET /api/private/groups/:idOrSlug/overview (null = not available). */
export async function loadMeetupGroup(idOrSlug: string): Promise<MeetupDraftGroup | null> {
  const res = await privateApi<GroupOverview>(`/api/private/groups/${encodeURIComponent(idOrSlug)}/overview`);
  if (!res.ok || res.data.membership?.status !== 'active') return null;
  const g = res.data;
  const sports = [...g.sports].sort((a, b) => Number(b.isPrimary) - Number(a.isPrimary)).map((s) => s.sport);
  return {
    id: g.id,
    slug: g.slug,
    name: g.name,
    sports,
    visibility: g.visibility,
    maxMeetupParticipants: g.maxMeetupParticipants,
    canManage: isGroupManager(g.membership?.role ?? null),
  };
}
