import { beforeEach, describe, expect, it, vi } from 'vitest';
import { query } from '@/lib/db';
import {
  blockedEitherWaySql,
  blockUser,
  getBlockState,
  isBlockedEitherWay,
  unblockUser,
} from '@/lib/blocks';
import { OTHER_USER_ID, USER_ID } from '../../helpers';

vi.mock('@/lib/db', () => ({ query: vi.fn(), withTransaction: vi.fn() }));
const mockedQuery = vi.mocked(query);

beforeEach(() => vi.clearAllMocks());

describe('blockedEitherWaySql', () => {
  it('excludes blocks in both directions between the viewer param and the column', () => {
    const sql = blockedEitherWaySql('$1', 'p.user_id').replace(/\s+/g, ' ');
    expect(sql).toBe(
      'NOT EXISTS (SELECT 1 FROM blocked_users bu WHERE (bu.blocker_id = $1::uuid AND bu.blocked_id = p.user_id) OR (bu.blocker_id = p.user_id AND bu.blocked_id = $1::uuid))'
    );
  });

  it('refuses anything that is not a placeholder or a column name', () => {
    expect(() => blockedEitherWaySql("'x'", 'p.user_id')).toThrow();
    expect(() => blockedEitherWaySql('$1', 'p.user_id); DROP TABLE profiles;--')).toThrow();
    expect(() => blockedEitherWaySql('$1 OR 1=1', 'p.user_id')).toThrow();
  });
});

describe('isBlockedEitherWay / getBlockState', () => {
  it('checks both directions with parameters', async () => {
    mockedQuery.mockResolvedValueOnce({ rows: [{ '?column?': 1 }], rowCount: 1 } as never);
    expect(await isBlockedEitherWay(USER_ID, OTHER_USER_ID)).toBe(true);
    const [sql, params] = mockedQuery.mock.calls[0];
    expect(sql).toContain('(blocker_id = $1 AND blocked_id = $2) OR (blocker_id = $2 AND blocked_id = $1)');
    expect(params).toEqual([USER_ID, OTHER_USER_ID]);

    mockedQuery.mockResolvedValueOnce({ rows: [], rowCount: 0 } as never);
    expect(await isBlockedEitherWay(USER_ID, OTHER_USER_ID)).toBe(false);
  });

  it('reports who blocked whom; blocked_by_me wins when both did', async () => {
    const state = (by_me: boolean, me: boolean) => {
      mockedQuery.mockResolvedValueOnce({ rows: [{ by_me, me }] } as never);
      return getBlockState(USER_ID, OTHER_USER_ID);
    };
    expect(await state(false, false)).toBe('none');
    expect(await state(true, false)).toBe('blocked_by_me');
    expect(await state(false, true)).toBe('blocked_me');
    expect(await state(true, true)).toBe('blocked_by_me');
  });
});

describe('blockUser / unblockUser', () => {
  it('removes friendship, pending requests and their notifications, then blocks idempotently', async () => {
    const client = { query: vi.fn().mockResolvedValue({ rows: [], rowCount: 0 }) };
    await blockUser(client as never, USER_ID, OTHER_USER_ID);
    const sqls = client.query.mock.calls.map(([sql]) => String(sql));
    expect(sqls[0]).toContain('DELETE FROM friendships');
    expect(sqls[1]).toContain('DELETE FROM friend_requests');
    expect(sqls[1]).toContain("status = 'pending'");
    expect(sqls[2]).toContain('DELETE FROM notifications');
    expect(sqls[3]).toContain('INSERT INTO blocked_users');
    expect(sqls[3]).toContain('ON CONFLICT (blocker_id, blocked_id) DO NOTHING');
    for (const [, params] of client.query.mock.calls) expect(params).toEqual([USER_ID, OTHER_USER_ID]);
  });

  it('unblocks only my own block', async () => {
    mockedQuery.mockResolvedValueOnce({ rows: [], rowCount: 1 } as never);
    expect(await unblockUser(USER_ID, OTHER_USER_ID)).toBe(true);
    expect(mockedQuery.mock.calls[0]).toEqual([
      'DELETE FROM blocked_users WHERE blocker_id = $1 AND blocked_id = $2',
      [USER_ID, OTHER_USER_ID],
    ]);
  });
});
