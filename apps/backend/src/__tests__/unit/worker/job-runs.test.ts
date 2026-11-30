import { beforeEach, describe, expect, it, vi } from 'vitest';
import {
  beatHeartbeat,
  isHeartbeatFresh,
  JOB_RUN_ERROR_MAX,
  JOB_RUNS_KEEP_PER_JOB,
  pruneJobRuns,
  pruneStaleHeartbeats,
  recordJobRun,
  removeHeartbeat,
  STALE_HEARTBEAT_HOURS,
} from '@/worker/job-runs';
import { fakeDb } from '../../helpers';

const db = { query: vi.fn() };
const STARTED = new Date('2026-12-01T10:00:00Z');
const FINISHED = new Date('2026-12-01T10:00:02Z');

beforeEach(() => {
  db.query.mockReset();
  db.query.mockImplementation(fakeDb(() => ({ rows: [], rowCount: 7 })));
});

describe('job_runs', () => {
  it('records a run with every value as a parameter', async () => {
    await recordJobRun(db, {
      jobName: 'meetup-reminders',
      workerId: 'w1',
      startedAt: STARTED,
      finishedAt: FINISHED,
      status: 'ok',
      summary: { sent: 2 },
      error: 'ignored for ok',
    });
    const [sql, params] = db.query.mock.calls[0];
    expect(sql).toContain('INSERT INTO job_runs (job_name, worker_id, started_at, finished_at, status, summary, error)');
    expect(sql).toContain('VALUES ($1, $2, $3::timestamptz, $4::timestamptz, $5, $6::jsonb, $7)');
    expect(params).toEqual(['meetup-reminders', 'w1', STARTED.toISOString(), FINISHED.toISOString(), 'ok', '{"sent":2}', null]);
  });

  it('stores a truncated error only for error runs', async () => {
    await recordJobRun(db, {
      jobName: 'x',
      workerId: 'w1',
      startedAt: STARTED,
      finishedAt: FINISHED,
      status: 'error',
      summary: {},
      error: 'e'.repeat(JOB_RUN_ERROR_MAX + 50),
    });
    expect((db.query.mock.calls[0][1][6] as string).length).toBe(JOB_RUN_ERROR_MAX);
  });

  it('prunes all but the newest N runs per job', async () => {
    await expect(pruneJobRuns(db)).resolves.toBe(7);
    const [sql, params] = db.query.mock.calls[0];
    expect(sql).toContain('row_number() OVER (PARTITION BY job_name ORDER BY started_at DESC, id DESC)');
    expect(sql).toContain('WHERE rn > $1');
    expect(params).toEqual([JOB_RUNS_KEEP_PER_JOB]);
    await pruneJobRuns(db, 5);
    expect(db.query.mock.calls[1][1]).toEqual([5]);
  });
});

describe('worker_heartbeats', () => {
  it('upserts the heartbeat of this worker', async () => {
    await beatHeartbeat(db, { workerId: 'w1', startedAt: STARTED, now: FINISHED, version: 'abc' });
    const [sql, params] = db.query.mock.calls[0];
    expect(sql).toContain('ON CONFLICT (worker_id) DO UPDATE');
    expect(params).toEqual(['w1', STARTED.toISOString(), FINISHED.toISOString(), 'abc']);
  });

  it('is fresh only with a recent row of this worker', async () => {
    db.query.mockImplementation(fakeDb(() => ({ rows: [{ fresh: true }] })));
    await expect(isHeartbeatFresh(db, 'w1', 90_000)).resolves.toBe(true);
    expect(db.query.mock.calls[0][1]).toEqual(['w1', 90]);
    db.query.mockImplementation(fakeDb(() => ({ rows: [{ fresh: false }] })));
    await expect(isHeartbeatFresh(db, 'w1', 90_000)).resolves.toBe(false);
    db.query.mockImplementation(fakeDb(() => ({ rows: [] })));
    await expect(isHeartbeatFresh(db, 'w1', 90_000)).resolves.toBe(false);
  });

  it('removes its own row and prunes stale ones', async () => {
    await removeHeartbeat(db, 'w1');
    expect(db.query.mock.calls[0][1]).toEqual(['w1']);
    await expect(pruneStaleHeartbeats(db, FINISHED)).resolves.toBe(7);
    expect(db.query.mock.calls[1][1]).toEqual([FINISHED.toISOString(), STALE_HEARTBEAT_HOURS]);
  });
});
