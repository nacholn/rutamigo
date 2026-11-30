import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { deliverPendingPushes, prunePushOutbox } from '@/lib/push-delivery';
import { createLogger } from '@/worker/logger';
import { pushOutboxPruneJob } from '@/worker/jobs/push-outbox-prune';
import { pushSendJob, resetPushSendWarning } from '@/worker/jobs/push-send';

vi.mock('@/lib/db', () => ({ query: vi.fn() }));
vi.mock('@/lib/push-delivery', () => ({ deliverPendingPushes: vi.fn(), prunePushOutbox: vi.fn() }));

const NOW = new Date('2026-12-01T10:00:00Z');
const lines: string[] = [];
const ctx = () => ({
  now: NOW,
  signal: new AbortController().signal,
  workerId: 'w1',
  logger: createLogger({}, { stdout: (l) => lines.push(l), stderr: (l) => lines.push(l) }),
});

const saved = { ...process.env };

beforeEach(() => {
  vi.clearAllMocks();
  lines.length = 0;
  resetPushSendWarning();
});

afterEach(() => {
  process.env = { ...saved };
});

describe('push-send job', () => {
  it('skips entirely and logs once when VAPID is not configured', async () => {
    delete process.env.VAPID_PUBLIC_KEY;
    delete process.env.VAPID_PRIVATE_KEY;
    await expect(pushSendJob.run(ctx())).resolves.toEqual({ skipped: 'not_configured' });
    await expect(pushSendJob.run(ctx())).resolves.toEqual({ skipped: 'not_configured' });
    expect(deliverPendingPushes).not.toHaveBeenCalled();
    expect(lines).toHaveLength(1);
    expect(JSON.parse(lines[0])).toMatchObject({ level: 'warn' });
  });

  it('delivers with the run time, its signal and a budget below the timeout', async () => {
    process.env.VAPID_PUBLIC_KEY = 'pub';
    process.env.VAPID_PRIVATE_KEY = 'priv';
    const summary = { claimed: 2, sent: 2, skipped: 0, retrying: 0, failed: 0, devicesRemoved: 0, batches: 1 };
    vi.mocked(deliverPendingPushes).mockResolvedValue(summary);
    await expect(pushSendJob.run(ctx())).resolves.toEqual(summary);
    const [now, options] = vi.mocked(deliverPendingPushes).mock.calls[0];
    expect(now).toBe(NOW);
    expect(options?.signal).toBeInstanceOf(AbortSignal);
    expect(options?.budgetMs).toBeLessThan(pushSendJob.timeoutMs);
  });

  it('runs every 20 s with a timeout shorter than the interval', () => {
    expect(pushSendJob.schedule).toEqual({ kind: 'interval', everyMs: 20_000, offsetMs: 5_000 });
    expect(pushSendJob.timeoutMs).toBeLessThan(20_000);
  });
});

describe('push-outbox-prune job', () => {
  it('prunes daily and reports how many rows went', async () => {
    vi.mocked(prunePushOutbox).mockResolvedValue(7);
    await expect(pushOutboxPruneJob.run(ctx())).resolves.toEqual({ deleted: 7 });
    expect(prunePushOutbox).toHaveBeenCalledWith(NOW);
    expect(pushOutboxPruneJob.schedule).toEqual({ kind: 'daily', at: '03:50', timeZone: 'Europe/Madrid' });
  });
});
