import { describe, expect, it } from 'vitest';
import {
  GROUP_MEMBER_ACTIONS,
  GROUP_NAME_MAX_LENGTH,
  NOTIFICATION_TYPES,
  canManageMember,
  parseGroupPayload,
  parseGroupSports,
  parseGroupSuggestionPayload,
  slugifyGroupName,
  type GroupMemberPermission,
  type GroupMemberRef,
  type GroupRole,
} from '@rutamigo/config';
import { uniqueGroupSlug, isGroupSlug } from '@/lib/groups';
import { fakeDb } from '../../helpers';

describe('canManageMember (role permission matrix)', () => {
  const pending: GroupMemberRef = { role: 'member', status: 'pending' };
  const member: GroupMemberRef = { role: 'member', status: 'active' };
  const admin: GroupMemberRef = { role: 'admin', status: 'active' };
  const owner: GroupMemberRef = { role: 'owner', status: 'active' };

  // [actor, target, action, allowed]
  const matrix: [GroupRole | null, GroupMemberRef, GroupMemberPermission, boolean][] = [
    // approve / reject: owner and admins, pending requests only
    ['owner', pending, 'approve', true],
    ['admin', pending, 'approve', true],
    ['member', pending, 'approve', false],
    [null, pending, 'approve', false],
    ['admin', pending, 'reject', true],
    ['member', pending, 'reject', false],
    ['owner', member, 'approve', false],
    // remove: admins remove members only, the owner admins too, nobody the owner
    ['admin', member, 'remove', true],
    ['admin', pending, 'remove', true],
    ['admin', admin, 'remove', false],
    ['admin', owner, 'remove', false],
    ['owner', admin, 'remove', true],
    ['owner', member, 'remove', true],
    ['member', member, 'remove', false],
    // promote / demote / transfer: owner only
    ['owner', member, 'promote', true],
    ['admin', member, 'promote', false],
    ['member', member, 'promote', false],
    ['owner', pending, 'promote', false],
    ['owner', admin, 'demote', true],
    ['admin', admin, 'demote', false],
    ['owner', member, 'demote', false],
    ['owner', admin, 'transfer_ownership', true],
    ['owner', member, 'transfer_ownership', true],
    ['owner', pending, 'transfer_ownership', false],
    ['admin', member, 'transfer_ownership', false],
    ['member', admin, 'transfer_ownership', false],
  ];

  it.each(matrix)('%s on %j → %s = %s', (actor, target, action, allowed) => {
    expect(canManageMember(actor, target, action)).toBe(allowed);
  });

  it('covers every member action', () => {
    const tested = new Set(matrix.map(([, , action]) => action));
    for (const action of GROUP_MEMBER_ACTIONS) expect(tested.has(action)).toBe(true);
  });
});

describe('group notification types', () => {
  it('includes the group block types', () => {
    for (const t of [
      'group_join_request',
      'group_join_approved',
      'group_role_changed',
      'group_invitation',
      'group_suggestion_approved',
      'group_suggestion_rejected',
    ]) {
      expect(NOTIFICATION_TYPES).toContain(t);
    }
  });
});

describe('parseGroupSuggestionPayload', () => {
  const base = { name: 'Trail Vigo', sports: ['trail'], type: 'local', municipalityId: '36057' };

  it('accepts a valid suggestion and normalises the name', () => {
    expect(parseGroupSuggestionPayload({ ...base, name: '  Trail   Vigo ' })).toEqual({
      ok: true,
      value: { name: 'Trail Vigo', description: null, sports: ['trail'], type: 'local', municipalityId: '36057' },
    });
  });

  it.each([
    [{ name: 'ab' }, 'name', 'too_short'],
    [{ name: 'x'.repeat(GROUP_NAME_MAX_LENGTH + 1) }, 'name', 'too_long'],
    [{ name: undefined }, 'name', 'required'],
    [{ sports: [] }, 'sports', 'required'],
    [{ sports: ['padel'] }, 'sports', 'invalid'],
    [{ sports: ['trail', 'trail'] }, 'sports', 'duplicate'],
    [{ type: 'company' }, 'type', 'invalid'],
    [{ municipalityId: undefined }, 'municipalityId', 'required'],
    [{ municipalityId: 'Vigo' }, 'municipalityId', 'invalid'],
    [{ description: 'x'.repeat(2001) }, 'description', 'too_long'],
  ])('rejects %j', (patch, field, code) => {
    expect(parseGroupSuggestionPayload({ ...base, ...patch })).toMatchObject({ ok: false, field, code });
  });

  it('defaults to a general group with an optional town', () => {
    const parsed = parseGroupSuggestionPayload({ name: 'Online runners', sports: ['running'] });
    expect(parsed).toMatchObject({ ok: true, value: { type: 'general', municipalityId: null } });
  });
});

describe('parseGroupSports', () => {
  it('accepts slugs and objects, filters levels in order and sets the first as primary', () => {
    expect(parseGroupSports(['trail', { sport: 'running', levels: ['advanced', 'beginner'], disciplines: ['road'] }])).toEqual({
      ok: true,
      value: [
        { sport: 'trail', levels: [], disciplines: [], isPrimary: true },
        { sport: 'running', levels: ['beginner', 'advanced'], disciplines: ['road'], isPrimary: false },
      ],
    });
  });

  it.each([
    [[{ sport: 'running', disciplines: ['ultra'] }], 'invalid'],
    [[{ sport: 'running', levels: ['pro'] }], 'invalid'],
    [[{ sport: 'trail', isPrimary: true }, { sport: 'running', isPrimary: true }], 'primary'],
  ])('rejects %j', (value, code) => {
    expect(parseGroupSports(value)).toMatchObject({ ok: false, field: 'sports', code });
  });
});

describe('parseGroupPayload', () => {
  it('requires name and sports on create', () => {
    expect(parseGroupPayload({ sports: ['trail'] }, 'create')).toMatchObject({ ok: false, field: 'name' });
    expect(parseGroupPayload({ name: 'Trail Vigo' }, 'create')).toMatchObject({ ok: false, field: 'sports' });
  });

  it('only checks present fields on update', () => {
    expect(parseGroupPayload({ joinPolicy: 'approval' }, 'update')).toEqual({ ok: true, value: { joinPolicy: 'approval' } });
  });

  it.each([
    [{ visibility: 'hidden' }, 'visibility'],
    [{ joinPolicy: 'invite' }, 'joinPolicy'],
    [{ maxMeetupParticipants: 0 }, 'maxMeetupParticipants'],
    [{ maxMeetupParticipants: 1.5 }, 'maxMeetupParticipants'],
    [{ attendanceEnabled: 'yes' }, 'attendanceEnabled'],
    [{ sexes: [] }, 'sexes'],
    [{ sexes: ['robot'] }, 'sexes'],
    [{ websiteUrl: 'javascript:alert(1)' }, 'websiteUrl'],
    [{ instagramUrl: 'not a url' }, 'instagramUrl'],
    [{ showJoinConfirmation: 'never' }, 'showJoinConfirmation'],
  ])('rejects %j', (patch, field) => {
    expect(parseGroupPayload(patch, 'update')).toMatchObject({ ok: false, field });
  });

  it('cannot clear the town of a local group', () => {
    expect(parseGroupPayload({ municipalityId: null }, 'update', 'local')).toMatchObject({
      ok: false,
      field: 'municipalityId',
      code: 'required',
    });
  });
});

describe('slugs', () => {
  it('strips accents and joins words with dashes', () => {
    expect(slugifyGroupName('Corredores de A Coruña & Ferrol!')).toBe('corredores-de-a-coruna-ferrol');
    expect(slugifyGroupName('Çà va Trail')).toBe('ca-va-trail');
    expect(slugifyGroupName('¡¡¡')).toBe('group');
    expect(slugifyGroupName('x'.repeat(200)).length).toBe(120);
  });

  it('validates slug syntax', () => {
    expect(isGroupSlug('trail-vigo-2')).toBe(true);
    expect(isGroupSlug('Trail Vigo')).toBe(false);
    expect(isGroupSlug("x' OR 1=1")).toBe(false);
  });

  it('adds -2, -3… on conflict and passes the base as parameters', async () => {
    const calls: unknown[][] = [];
    const db = {
      query: fakeDb((_sql, params) => {
        calls.push(params);
        return { rows: [{ slug: 'trail-vigo' }, { slug: 'trail-vigo-2' }, { slug: 'trail-vigo-4' }] };
      }),
    };
    expect(await uniqueGroupSlug(db, 'Trail Vigo')).toBe('trail-vigo-3');
    expect(calls[0]).toEqual(['trail-vigo', 'trail-vigo-%']);
    const free = { query: fakeDb(() => ({ rows: [] })) };
    expect(await uniqueGroupSlug(free, 'Trail Vigo')).toBe('trail-vigo');
  });

  it('never hands out slugs reserved by fixed web routes', async () => {
    const free = { query: fakeDb(() => ({ rows: [] })) };
    expect(await uniqueGroupSlug(free, 'Suggestions')).toBe('suggestions-2');
    expect(await uniqueGroupSlug(free, 'New')).toBe('new-2');
  });
});
