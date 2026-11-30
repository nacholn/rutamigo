import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { randomUUID } from 'crypto';

/**
 * refreshRankings against a real PostgreSQL with the migrations applied. Skipped unless
 * RANKINGS_DB_URL is set, e.g. (PowerShell):
 *   $env:RANKINGS_DB_URL='postgres://postgres:postgres@localhost:5434/rutamigo_db'; npx vitest run src/__tests__/integration
 *
 * Every seeded row lives in March 2001 (nothing real is there) and is deleted afterwards.
 */
const DB_URL = process.env.RANKINGS_DB_URL;

const PERIOD = '2001-03';
const A: string = randomUUID();
const B: string = randomUUID();
const C: string = randomUUID();
const D: string = randomUUID();
const USERS: string[] = [A, B, C, D];
const M1 = randomUUID();
const M2 = randomUUID();
const M3 = randomUUID();
const MEETUPS = [M1, M2, M3];

type Db = typeof import('@/lib/db');
let db: Db;

const rows = async (category: string, sport = 'all') =>
  (
    await db.query<{ user_id: string; score: string; rank: number | null; is_final: boolean }>(
      `SELECT user_id, score, rank, is_final FROM monthly_rankings
       WHERE period = $1 AND category = $2 AND sport = $3 AND user_id = ANY($4::uuid[]) ORDER BY user_id`,
      [PERIOD, category, sport, USERS]
    )
  ).rows;

const scoreOf = async (category: string, sport: string, userId: string) => {
  const row = (await rows(category, sport)).find((r) => r.user_id === userId);
  return row ? { score: Number(row.score), rank: row.rank, isFinal: row.is_final } : null;
};

async function cleanup() {
  await db.query('DELETE FROM ranking_periods WHERE period = $1', [PERIOD]);
  await db.query('DELETE FROM meetups WHERE id = ANY($1::uuid[])', [MEETUPS]);
  await db.query('DELETE FROM profiles WHERE user_id = ANY($1::uuid[])', [USERS]);
}

describe.skipIf(!DB_URL)('refreshRankings on PostgreSQL', () => {
  beforeAll(async () => {
    process.env.DATABASE_URL = DB_URL;
    db = await import('@/lib/db');
    await cleanup();
    for (const [i, id] of USERS.entries()) {
      await db.query(
        `INSERT INTO profiles (user_id, email, name, exclude_from_ranking) VALUES ($1, $2, $3, $4)`,
        [id, `rankings-test-${id}@example.invalid`, `Rankings test ${i}`, id === D]
      );
      await db.query(`INSERT INTO user_activity_days (user_id, day) VALUES ($1, '2001-03-10')`, [id]);
    }
    const meetup = (id: string, sport: string, by: string, status: string) =>
      db.query(
        `INSERT INTO meetups (id, sport, created_by, title, slug, starts_at, municipality_id, status, cancelled_at, cancelled_by)
         VALUES ($1, $2, $3, 'Rankings test', $4, '2001-03-10T10:00:00Z', '36057', $5,
                 ${status === 'cancelled' ? "'2001-03-10T08:00:00Z', $3" : 'NULL, NULL'})`,
        [id, sport, by, `rankings-test-${id}`, status]
      );
    await meetup(M1, 'trail', A, 'finished');
    await meetup(M2, 'running', A, 'cancelled');
    await meetup(M3, 'trail', B, 'finished');
    const seat = (meetupId: string, userId: string, attendance: string) =>
      db.query(
        `INSERT INTO meetup_participants (meetup_id, user_id, attendance_status) VALUES ($1, $2, $3)`,
        [meetupId, userId, attendance]
      );
    await seat(M1, A, 'present');
    await seat(M1, B, 'present');
    await seat(M1, C, 'no_show');
    await seat(M2, A, 'signed_up');
    await seat(M2, B, 'signed_up');
    await seat(M3, B, 'present');
    await seat(M3, A, 'present');
    await seat(M3, D, 'present');
    const comment = (meetupId: string) =>
      db.query(
        `INSERT INTO meetup_comments (meetup_id, user_id, content, created_at) VALUES ($1, $2, 'hi', '2001-03-10T12:00:00Z')`,
        [meetupId, B]
      );
    await comment(M1);
    await comment(M2); // cancelled meetup: never counts
  });

  afterAll(async () => {
    if (!db) return;
    await cleanup();
    await db.closeDbPool();
  });

  it('scores, ranks, splits per sport and ignores cancelled meetups', async () => {
    const { refreshRankings } = await import('@/lib/rankings-refresh');
    const open = await refreshRankings(new Date('2001-03-20T12:00:00Z'), { period: PERIOD });
    expect(open.results.map((r) => [r.category, r.status])).toEqual([
      ['general', 'refreshed'],
      ['organizers', 'refreshed'],
    ]);

    // B: 2 attended (20) + 1 signup to A's M1 (3, M2 cancelled) + 1 comment (M2's ignored) + 1 day (2)
    expect(await scoreOf('general', 'all', B)).toEqual({ score: 26, rank: 1, isFinal: false });
    // A: 2 attended (20) + signup to M3 (3) + 1 day (2); own meetups are not signups
    expect(await scoreOf('general', 'all', A)).toEqual({ score: 25, rank: 2, isFinal: false });
    // C: no-show (-8) + signup (3) + day (2) → 0 and not eligible
    expect(await scoreOf('general', 'all', C)).toEqual({ score: 0, rank: null, isFinal: false });
    // D: excluded from webadmin keeps the row without a rank
    expect(await scoreOf('general', 'all', D)).toEqual({ score: 15, rank: null, isFinal: false });

    // Per sport: no active-day points; running has only B's cancelled signup → no row.
    expect(await scoreOf('general', 'trail', B)).toEqual({ score: 24, rank: 1, isFinal: false });
    expect(await scoreOf('general', 'trail', A)).toEqual({ score: 23, rank: 2, isFinal: false });
    expect(await scoreOf('general', 'running', B)).toBeNull();

    // Organizers: B held M3 with A and D (15 + 6); A held M1 with B (C no-show) 15 + 3, late cancel -10.
    expect(await scoreOf('organizers', 'all', B)).toEqual({ score: 21, rank: 1, isFinal: false });
    expect(await scoreOf('organizers', 'all', A)).toEqual({ score: 8, rank: 2, isFinal: false });
    expect(await scoreOf('organizers', 'running', A)).toEqual({ score: 0, rank: null, isFinal: false });
  });

  it('finalizes the previous month after the 3rd and never touches it again', async () => {
    const { refreshRankings } = await import('@/lib/rankings-refresh');
    const before = await db.query('SELECT updated_at FROM monthly_rankings WHERE period = $1 AND user_id = $2 AND category = $3 AND sport = $4', [PERIOD, B, 'general', 'all']);

    const closing = await refreshRankings(new Date('2001-04-05T12:00:00Z'), { period: PERIOD });
    expect(closing.results.map((r) => r.status)).toEqual(['finalized', 'finalized']);
    expect(await scoreOf('general', 'all', B)).toEqual({ score: 26, rank: 1, isFinal: true });
    const after = await db.query('SELECT updated_at FROM monthly_rankings WHERE period = $1 AND user_id = $2 AND category = $3 AND sport = $4', [PERIOD, B, 'general', 'all']);
    expect(after.rows[0].updated_at).not.toEqual(before.rows[0].updated_at);

    // New activity after finalization changes nothing.
    await db.query(`UPDATE meetup_participants SET attendance_status = 'no_show' WHERE meetup_id = $1 AND user_id = $2`, [M3, B]);
    const again = await refreshRankings(new Date('2001-04-06T12:00:00Z'), { period: PERIOD });
    expect(again.results.map((r) => r.status)).toEqual(['final', 'final']);
    expect(await scoreOf('general', 'all', B)).toEqual({ score: 26, rank: 1, isFinal: true });

    const periods = await db.query('SELECT category, is_final, finalized_at FROM ranking_periods WHERE period = $1 ORDER BY category', [PERIOD]);
    expect(periods.rows.map((r) => [r.category, r.is_final, r.finalized_at !== null])).toEqual([
      ['general', true, true],
      ['organizers', true, true],
    ]);
  });

  it('reads lists, me, badges, periods and the admin view with real SQL', async () => {
    const rankings = await import('@/lib/rankings');
    const q = { period: PERIOD, category: 'general' as const, sport: 'all' as const, limit: 100 };

    const list = await rankings.listRankings(A, q);
    expect(list.isFinal).toBe(true);
    const ours = list.items.filter((i) => USERS.includes(i.user.userId));
    expect(ours.map((i) => [i.user.userId, i.rank, i.score])).toEqual([
      [B, 1, 26],
      [A, 2, 25],
    ]);
    expect(list.me).toMatchObject({ rank: 2, score: 25, toNext: 1, podiumGap: 0, excluded: false });

    // A blocks B: B disappears from A's list, A keeps rank 2.
    await db.query('INSERT INTO blocked_users (blocker_id, blocked_id) VALUES ($1, $2)', [A, B]);
    const blocked = await rankings.listRankings(A, q);
    expect(blocked.items.filter((i) => USERS.includes(i.user.userId)).map((i) => i.rank)).toEqual([2]);
    expect(await rankings.isRankingUserVisible(A, B)).toBe(false);
    await db.query('DELETE FROM blocked_users WHERE blocker_id = $1', [A]);

    expect(await rankings.listRankingBadges(B)).toEqual(
      expect.arrayContaining([
        { period: PERIOD, category: 'general', sport: 'all', rank: 1 },
        { period: PERIOD, category: 'organizers', sport: 'trail', rank: 1 },
      ])
    );
    expect(await rankings.listRankingBadges(D)).toEqual([]);
    expect((await rankings.listRankingPeriods()).find((p) => p.period === PERIOD)).toMatchObject({ isFinal: true });

    const admin = await rankings.listAdminRankings({ ...q, offset: 0 });
    const adminOurs = admin.items.filter((i) => USERS.includes(i.userId));
    expect(adminOurs.map((i) => [i.rank, i.excluded])).toEqual([
      [1, false],
      [2, false],
      [null, true],
      [null, false],
    ]);

    const { ACTIVITY_UPDATE_SQL } = await import('@/lib/middleware/withAuth');
    await db.query('UPDATE profiles SET last_seen_at = NULL WHERE user_id = $1', [C]);
    await db.query(ACTIVITY_UPDATE_SQL, [C]);
    await db.query(ACTIVITY_UPDATE_SQL, [C]); // throttled: no second write
    const days = await db.query('SELECT day FROM user_activity_days WHERE user_id = $1 ORDER BY day', [C]);
    expect(days.rows).toHaveLength(2);
    await db.query("DELETE FROM user_activity_days WHERE user_id = $1 AND day > '2001-12-31'", [C]);
  });
});
