import { beforeEach, describe, expect, it, vi } from 'vitest';
import { withTransaction } from '@/lib/db';
import { closeOverdueMeetups } from '@/lib/meetup-auto-close';
import { MEETUP_AUTO_CLOSE_DEFAULT_MINUTES, MEETUP_AUTO_CLOSE_GRACE_MINUTES } from '@rutamigo/config';
import { fakeDb } from '../../helpers';
import { MEETUP_ID, OTHER_MEETUP_ID } from '../../meetup-fakes';

vi.mock('@/lib/db', () => ({ query: vi.fn(), withTransaction: vi.fn() }));

const client = { query: vi.fn() };
const NOW = new Date('2026-12-05T20:00:00Z');
let closed: string[];

beforeEach(() => {
  vi.clearAllMocks();
  closed = [];
  client.query.mockImplementation(
    fakeDb((sql) => (sql.includes('meetup:auto-close */') ? { rows: closed.map((id) => ({ id })) } : undefined))
  );
  vi.mocked(withTransaction).mockImplementation(async (fn) => fn(client as never));
});

describe('closeOverdueMeetups', () => {
  it('finishes overdue scheduled / in-progress meetups in one transaction, with the time as a parameter', async () => {
    closed = [MEETUP_ID, OTHER_MEETUP_ID];
    const result = await closeOverdueMeetups(NOW);
    expect(result).toEqual({ closed: 2, meetupIds: [MEETUP_ID, OTHER_MEETUP_ID] });
    expect(withTransaction).toHaveBeenCalledTimes(1);

    const [sql, params] = client.query.mock.calls[0];
    expect(sql).toContain("m.status IN ('scheduled', 'in_progress')");
    expect(sql).toContain('FOR UPDATE OF m SKIP LOCKED');
    expect(sql).toContain("SET status = 'finished'");
    expect(sql).toContain('auto_closed_at = $1::timestamptz');
    expect(sql).toContain('LEAST(o.start_at + make_interval(mins => o.minutes), $1::timestamptz)');
    expect(params).toEqual([NOW.toISOString(), MEETUP_AUTO_CLOSE_DEFAULT_MINUTES, MEETUP_AUTO_CLOSE_GRACE_MINUTES]);

    // Present → completed for seats and guests; unmarked and waitlisted are left alone.
    const [participantsSql, participantsParams] = client.query.mock.calls[1];
    expect(participantsSql).toContain("status = 'signed_up' AND attendance_status = 'present'");
    expect(participantsParams).toEqual([[MEETUP_ID, OTHER_MEETUP_ID], NOW.toISOString()]);
    expect(client.query.mock.calls[2][0]).toContain('UPDATE meetup_guests');
  });

  it('does nothing else when nothing is overdue (cancelled / finished are never selected)', async () => {
    const result = await closeOverdueMeetups(NOW);
    expect(result).toEqual({ closed: 0, meetupIds: [] });
    expect(client.query).toHaveBeenCalledTimes(1);
    expect(client.query.mock.calls[0][0]).not.toContain("'cancelled'");
  });
});
