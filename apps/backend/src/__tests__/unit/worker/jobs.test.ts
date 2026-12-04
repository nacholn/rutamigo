import { beforeEach, describe, expect, it, vi } from 'vitest';
import { closeOverdueMeetups } from '@/lib/meetup-auto-close';
import { sendMeetupReminders } from '@/lib/meetup-reminders';
import { generateSeriesOccurrences } from '@/lib/meetup-series';
import { pruneOldNotifications } from '@/lib/notifications';
import { refreshRankings } from '@/lib/rankings-refresh';
import { readWorkerConfig, selectJobs, heartbeatMaxAgeMs } from '@/worker/config';
import { defaultJobs } from '@/worker/jobs';
import { createLogger } from '@/worker/logger';
import { fakeDb } from '../../helpers';

vi.mock('@/lib/db', () => ({ query: vi.fn() }));
vi.mock('@/lib/meetup-series', () => ({ generateSeriesOccurrences: vi.fn() }));
vi.mock('@/lib/meetup-auto-close', () => ({ closeOverdueMeetups: vi.fn() }));
vi.mock('@/lib/meetup-reminders', () => ({ sendMeetupReminders: vi.fn() }));
vi.mock('@/lib/notifications', () => ({ pruneOldNotifications: vi.fn() }));
vi.mock('@/lib/rankings-refresh', () => ({ refreshRankings: vi.fn() }));

const MIN = 60_000;
const NOW = new Date('2026-12-01T10:00:00Z');
const ctx = () => ({
  now: NOW,
  signal: new AbortController().signal,
  workerId: 'w1',
  logger: createLogger({}, { stdout: () => {}, stderr: () => {} }),
});
const byName = (name: string) => {
  const job = defaultJobs().find((j) => j.name === name);
  if (!job) throw new Error(name);
  return job;
};

beforeEach(() => vi.clearAllMocks());

describe('job registration', () => {
  it('registers every job once with its schedule and a timeout shorter than its interval', () => {
    const jobs = defaultJobs();
    expect(jobs.map((j) => [j.name, j.schedule])).toEqual([
      ['meetup-series-generate', { kind: 'interval', everyMs: 15 * MIN, offsetMs: MIN }],
      ['meetups-auto-close', { kind: 'interval', everyMs: 10 * MIN, offsetMs: 2 * MIN }],
      ['meetup-reminders', { kind: 'interval', everyMs: 5 * MIN }],
      ['notifications-prune', { kind: 'daily', at: '03:30', timeZone: 'Europe/Madrid' }],
      ['job-runs-prune', { kind: 'daily', at: '03:45', timeZone: 'Europe/Madrid' }],
      ['rankings-refresh', { kind: 'interval', everyMs: 60 * MIN, offsetMs: 7 * MIN }],
      ['push-send', { kind: 'interval', everyMs: 20_000, offsetMs: 5_000 }],
      ['push-outbox-prune', { kind: 'daily', at: '03:50', timeZone: 'Europe/Madrid' }],
      ['purge-deleted-accounts', { kind: 'daily', at: '04:10', timeZone: 'Europe/Madrid' }],
    ]);
    for (const job of jobs) {
      if (job.schedule.kind === 'interval') expect(job.timeoutMs).toBeLessThan(job.schedule.everyMs);
      expect(job.name).toMatch(/^[a-z][a-z0-9-]*$/);
    }
  });

  it('each job calls its library with the run time and returns a small summary', async () => {
    vi.mocked(generateSeriesOccurrences).mockResolvedValue({ series: 2, skipped: 1, created: 4, meetupIds: ['a', 'b'] });
    await expect(byName('meetup-series-generate').run(ctx())).resolves.toEqual({ series: 2, skipped: 1, created: 4 });
    expect(generateSeriesOccurrences).toHaveBeenCalledWith(NOW);

    vi.mocked(closeOverdueMeetups).mockResolvedValue({ closed: 3, meetupIds: ['a', 'b', 'c'] });
    await expect(byName('meetups-auto-close').run(ctx())).resolves.toEqual({ closed: 3 });
    expect(closeOverdueMeetups).toHaveBeenCalledWith(NOW);

    const reminders = { '24h': { marked: 1, meetups: 1, delivered: 1 }, '2h': { marked: 0, meetups: 0, delivered: 0 } };
    vi.mocked(sendMeetupReminders).mockResolvedValue(reminders);
    await expect(byName('meetup-reminders').run(ctx())).resolves.toEqual(reminders);
    expect(sendMeetupReminders).toHaveBeenCalledWith(NOW, { signal: expect.any(AbortSignal) });

    vi.mocked(pruneOldNotifications).mockResolvedValue(12);
    await expect(byName('notifications-prune').run(ctx())).resolves.toEqual({ deleted: 12 });
    expect(pruneOldNotifications).toHaveBeenCalledWith(NOW);
  });

  it('rankings-refresh refreshes the open months with the run signal and summarises the results', async () => {
    const result = { period: '2026-12', category: 'general' as const, status: 'refreshed' as const, rows: 4, ranked: 3, removed: 1 };
    vi.mocked(refreshRankings).mockResolvedValue({ results: [result] });
    await expect(byName('rankings-refresh').run(ctx())).resolves.toEqual({ results: [result] });
    expect(refreshRankings).toHaveBeenCalledWith(NOW, { signal: expect.any(AbortSignal) });
  });

  it('job-runs-prune prunes runs and stale heartbeats', async () => {
    const { query } = await import('@/lib/db');
    vi.mocked(query).mockImplementation(fakeDb((sql) => ({ rows: [], rowCount: sql.includes('job_runs') ? 5 : 1 })));
    await expect(byName('job-runs-prune').run(ctx())).resolves.toEqual({ deleted: 5, heartbeats: 1 });
  });
});

describe('worker config', () => {
  it('has defaults and reads the overrides', () => {
    const base = readWorkerConfig({ WORKER_ID: 'w1' });
    expect(base).toEqual({
      workerId: 'w1',
      heartbeatMs: 30_000,
      shutdownGraceMs: 25_000,
      enabledJobs: null,
      intervalOverrideMs: null,
      version: null,
    });
    expect(heartbeatMaxAgeMs(base)).toBe(90_000);
    expect(readWorkerConfig({}).workerId.length).toBeGreaterThan(0);

    const custom = readWorkerConfig({
      WORKER_ID: 'w2',
      WORKER_HEARTBEAT_MS: '5000',
      WORKER_JOBS: 'meetup-reminders, job-runs-prune',
      WORKER_INTERVAL_OVERRIDE_MS: '15000',
      GIT_SHA: 'abc123',
    });
    expect(custom).toMatchObject({ heartbeatMs: 5000, enabledJobs: ['meetup-reminders', 'job-runs-prune'], intervalOverrideMs: 15000, version: 'abc123' });
    expect(() => readWorkerConfig({ WORKER_HEARTBEAT_MS: '-1' })).toThrow(/WORKER_HEARTBEAT_MS/);
  });

  it('selects jobs and applies the interval override', () => {
    const config = readWorkerConfig({ WORKER_ID: 'w', WORKER_JOBS: 'notifications-prune', WORKER_INTERVAL_OVERRIDE_MS: '20000' });
    const jobs = selectJobs(defaultJobs(), config);
    expect(jobs.map((j) => [j.name, j.schedule])).toEqual([['notifications-prune', { kind: 'interval', everyMs: 20000 }]]);
    expect(selectJobs(defaultJobs(), readWorkerConfig({ WORKER_ID: 'w' }))).toHaveLength(9);
    expect(() => selectJobs(defaultJobs(), readWorkerConfig({ WORKER_JOBS: 'nope' }))).toThrow(/Unknown job/);
  });
});
