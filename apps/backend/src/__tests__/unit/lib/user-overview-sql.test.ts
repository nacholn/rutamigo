import { beforeEach, describe, expect, it, vi } from 'vitest';
import { query } from '@/lib/db';
import { getUserActivity } from '@/lib/user-overview';
import { OTHER_USER_ID, USER_ID } from '../../helpers';

vi.mock('@/lib/db', () => ({ query: vi.fn() }));
const mockedQuery = vi.mocked(query);

beforeEach(() => {
  vi.clearAllMocks();
  mockedQuery.mockResolvedValue({ rows: [], rowCount: 0 } as never);
});

/** Table aliases declared in FROM / JOIN clauses (`FROM meetups m`, `LEFT JOIN profiles op ON`). */
function aliases(sql: string): string[] {
  const out: string[] = [];
  const re = /\b(?:FROM|JOIN)\s+([a-z_][a-z0-9_.]*)\s+(?:AS\s+)?([a-z_][a-z0-9_]*)\b/gi;
  for (const m of sql.matchAll(re)) {
    const alias = m[2].toLowerCase();
    if (!['on', 'where', 'left', 'join', 'inner', 'order', 'group', 'limit', 'lateral'].includes(alias)) out.push(alias);
  }
  return out;
}

describe('getUserActivity SQL', () => {
  // Regression: the participants alias `op` clashed with MEETUP_JOIN's organiser profile `op`
  // ("table name op specified more than once") and made the profile overview answer 500.
  it('declares every table alias once in the outer query', async () => {
    await getUserActivity(USER_ID, OTHER_USER_ID);
    expect(mockedQuery).toHaveBeenCalledTimes(2);
    for (const [sql] of mockedQuery.mock.calls) {
      // Only the outer query: subqueries in parentheses may legitimately reuse names.
      const outer = String(sql).replace(/\((?:[^()]|\([^()]*\))*\)/g, '()');
      const list = aliases(outer);
      expect(list.length).toBeGreaterThan(1);
      expect(new Set(list).size).toBe(list.length);
    }
  });
});
