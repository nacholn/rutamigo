import { beforeEach, describe, expect, it, vi } from 'vitest';
import { PRIVACY_DEFAULTS, parsePrivacySettingsPatch, deletedUserEmail } from '@rutamigo/config';
import { query } from '@/lib/db';
import {
  acceptsFriendRequestFrom,
  canSeeActivity,
  canSeeActivityOf,
  canSeeActivitySql,
  canSeeFullProfile,
  canSeeProfile,
  canSeeProfileSql,
  listedInPeopleSql,
} from '@/lib/privacy';
import { fakeDb, OTHER_USER_ID, USER_ID } from '../../helpers';

vi.mock('@/lib/db', () => ({ query: vi.fn() }));
const mockedQuery = vi.mocked(query);

beforeEach(() => vi.clearAllMocks());

describe('pure rules', () => {
  const stranger = { isSelf: false, isFriend: false };
  const friend = { isSelf: false, isFriend: true };
  const self = { isSelf: true, isFriend: false };

  it('full profile: public for everyone, friends-only for friends and self', () => {
    expect(canSeeFullProfile('public', stranger)).toBe(true);
    expect(canSeeFullProfile('friends', stranger)).toBe(false);
    expect(canSeeFullProfile('friends', friend)).toBe(true);
    expect(canSeeFullProfile('friends', self)).toBe(true);
  });

  it.each([
    // profile, activity, viewer, expected
    ['public', 'public', stranger, true],
    ['public', 'friends', stranger, false],
    ['public', 'private', stranger, false],
    ['friends', 'public', stranger, false], // a restricted profile never shows activity
    ['public', 'friends', friend, true],
    ['friends', 'public', friend, true],
    ['public', 'private', friend, false],
    ['friends', 'private', self, true],
  ] as const)('activity: profile %s + activity %s seen by %o → %s', (profileVisibility, activityVisibility, who, expected) => {
    expect(canSeeActivityOf({ profileVisibility, activityVisibility }, who)).toBe(expected);
  });
});

describe('SQL fragments', () => {
  it('build conditions on the given alias and placeholder, with blocks and deleted accounts', () => {
    const profile = canSeeProfileSql('$1', 'p');
    expect(profile).toContain("p.profile_visibility = 'public'");
    expect(profile).toContain('p.deleted_at IS NULL');
    expect(profile).toContain('FROM blocked_users bu');
    expect(profile).toContain('pf.user_id = $1::uuid AND pf.friend_id = p.user_id');

    const activity = canSeeActivitySql('$2', 'op');
    expect(activity).toContain("op.activity_visibility = 'public' AND op.profile_visibility = 'public'");
    expect(activity).toContain("op.activity_visibility IN ('public', 'friends')");
    expect(activity).toContain('op.user_id = $2::uuid');

    expect(listedInPeopleSql('p')).toBe('(p.is_active AND p.deleted_at IS NULL AND p.show_in_people)');
  });

  it('refuse anything that is not a placeholder or a plain alias', () => {
    expect(() => canSeeProfileSql('1 OR 1=1', 'p')).toThrow(/placeholder/);
    expect(() => canSeeActivitySql('$1', 'p; DROP TABLE profiles')).toThrow(/alias/);
    expect(() => listedInPeopleSql('p.x')).toThrow(/alias/);
  });
});

describe('checks by id', () => {
  it('canSeeProfile / canSeeActivity run the condition with both ids as parameters', async () => {
    mockedQuery.mockImplementation(fakeDb(() => ({ rows: [{ allowed: true }] })));
    await expect(canSeeProfile(USER_ID, OTHER_USER_ID)).resolves.toBe(true);
    await expect(canSeeActivity(USER_ID, OTHER_USER_ID)).resolves.toBe(true);
    const [[profileSql, p1], [activitySql, p2]] = mockedQuery.mock.calls as [string, unknown[]][];
    expect(profileSql).toContain('profile_visibility');
    expect(activitySql).toContain('activity_visibility');
    expect(p1).toEqual([USER_ID, OTHER_USER_ID]);
    expect(p2).toEqual([USER_ID, OTHER_USER_ID]);

    mockedQuery.mockImplementation(fakeDb(() => ({ rows: [] })));
    await expect(canSeeProfile(USER_ID, OTHER_USER_ID)).resolves.toBe(false);
    mockedQuery.mockImplementation(fakeDb(() => ({ rows: [{ allowed: false }] })));
    await expect(canSeeActivity(USER_ID, OTHER_USER_ID)).resolves.toBe(false);
  });

  it.each([
    [{ policy: 'everyone', shares_group: false }, true],
    [{ policy: 'shared_groups', shares_group: true }, true],
    [{ policy: 'shared_groups', shares_group: false }, false],
    [{ policy: 'nobody', shares_group: true }, false],
    [null, false],
  ])('acceptsFriendRequestFrom %o → %s', async (row, expected) => {
    mockedQuery.mockImplementation(fakeDb(() => ({ rows: row ? [row] : [] })));
    await expect(acceptsFriendRequestFrom(USER_ID, OTHER_USER_ID)).resolves.toBe(expected);
    expect(mockedQuery.mock.calls[0][1]).toEqual([USER_ID, OTHER_USER_ID]);
  });
});

describe('parsePrivacySettingsPatch', () => {
  it('accepts a partial patch and keeps only known settings', () => {
    expect(parsePrivacySettingsPatch({ showInPeople: false })).toEqual({ ok: true, value: { showInPeople: false } });
    expect(parsePrivacySettingsPatch({ ...PRIVACY_DEFAULTS })).toEqual({ ok: true, value: PRIVACY_DEFAULTS });
  });

  it('rejects bodies, unknown keys and bad values', () => {
    expect(parsePrivacySettingsPatch(null)).toMatchObject({ ok: false, field: 'body', code: 'invalid_body' });
    expect(parsePrivacySettingsPatch([])).toMatchObject({ ok: false, field: 'body', code: 'invalid_body' });
    expect(parsePrivacySettingsPatch({})).toMatchObject({ ok: false, field: 'body', code: 'empty' });
    expect(parsePrivacySettingsPatch({ email: 'x' })).toMatchObject({ ok: false, field: 'email', code: 'unknown_field' });
    expect(parsePrivacySettingsPatch({ showInPeople: 1 })).toMatchObject({ ok: false, field: 'showInPeople', code: 'invalid' });
  });

  it('builds the placeholder email of a deleted profile', () => {
    expect(deletedUserEmail(USER_ID)).toBe(`deleted+${USER_ID}@rutamigo.invalid`);
  });
});
