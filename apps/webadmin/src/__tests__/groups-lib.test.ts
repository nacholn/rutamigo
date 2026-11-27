import { beforeEach, describe, expect, it, vi } from 'vitest';
import { parseGroupPayload } from '@rutamigo/config';
import { adminApi } from '@/lib/api';
import {
  OWNER_UNAVAILABLE_MESSAGE,
  emptyGroupForm,
  errorFromDetails,
  errorReason,
  formToBody,
  groupsQuery,
  membersQuery,
  suggestionsQuery,
  toggleSport,
} from '@/lib/groups';
import { mockFetch, ok, signIn } from './group-fixtures';

describe('group queries', () => {
  it('only sends the filters that are set', () => {
    expect(groupsQuery({ search: ' ', status: 'all', offset: 0 })).toBe('limit=25&offset=0');
    expect(groupsQuery({ search: 'vigo', status: 'active', offset: 25 })).toBe('limit=25&offset=25&search=vigo&status=active');
    expect(suggestionsQuery({ status: 'pending', offset: 0 })).toBe('status=pending&limit=25&offset=0');
    expect(membersQuery({ search: 'ana', status: 'all', offset: 0 })).toBe('limit=25&offset=0&search=ana');
    expect(membersQuery({ search: '', status: 'pending', offset: 0 })).toBe('limit=25&offset=0&status=pending');
  });
});

describe('group form helpers', () => {
  it('keeps exactly one primary sport when toggling', () => {
    let sports = toggleSport([], 'trail');
    sports = toggleSport(sports, 'running');
    expect(sports.map((s) => [s.sport, s.isPrimary])).toEqual([
      ['running', false],
      ['trail', true],
    ]);
    sports = toggleSport(sports, 'trail');
    expect(sports).toEqual([{ sport: 'running', levels: [], disciplines: [], isPrimary: true }]);
  });

  it('builds a body parseGroupPayload accepts or rejects with a field', () => {
    const values = { ...emptyGroupForm(), name: 'Trail Vigo', sports: toggleSport([], 'trail') };
    expect(parseGroupPayload(formToBody(values), 'create').ok).toBe(true);
    expect(parseGroupPayload(formToBody({ ...values, maxMeetupParticipants: 'x' }), 'create')).toMatchObject({
      ok: false,
      field: 'maxMeetupParticipants',
    });
    expect(parseGroupPayload(formToBody({ ...values, type: 'local' }), 'create')).toMatchObject({
      ok: false,
      field: 'municipalityId',
      code: 'required',
    });
  });

  it('maps backend error details', () => {
    expect(errorFromDetails({ field: 'name', code: 'too_long' }, 'x')).toMatchObject({ field: 'name' });
    expect(errorFromDetails({ field: 'ownerUserId', reason: 'owner_unavailable' }, 'x')).toEqual({
      field: 'ownerUserId',
      message: OWNER_UNAVAILABLE_MESSAGE,
    });
    expect(errorFromDetails(undefined, 'Boom')).toEqual({ message: 'Boom' });
    expect(errorReason({ reason: 'owner_required' })).toBe('owner_required');
    expect(errorReason(null)).toBeNull();
  });
});

describe('adminApi', () => {
  beforeEach(() => {
    vi.restoreAllMocks();
    signIn();
  });

  it('calls the given /api/webadmin path with the bearer token', async () => {
    const fetchMock = mockFetch(() => ok({ id: 'g1' }));
    const res = await adminApi<{ id: string }>('/api/webadmin/groups/g1', { method: 'PATCH', json: { isActive: true } });
    expect(res).toEqual({ ok: true, data: { id: 'g1' }, message: undefined });
    const [url, init] = fetchMock.mock.calls[0];
    expect(url).toBe('/api/webadmin/groups/g1');
    expect(new Headers(init?.headers).get('Authorization')).toBe('Bearer a');
  });

  it('only accepts /api/webadmin paths (type-level guard)', () => {
    // Never called: the point is that tsc (next build) rejects the other tiers.
    const typeCheckOnly = () => {
      // @ts-expect-error private API is off-limits for the admin panel
      void adminApi('/api/private/groups');
      // @ts-expect-error public API is off-limits for the admin panel
      void adminApi('/api/public/groups');
    };
    expect(typeof typeCheckOnly).toBe('function');
  });
});
