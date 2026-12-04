import type { JobDefinition } from '../scheduler';
import { jobRunsPruneJob } from './job-runs-prune';
import { meetupRemindersJob } from './meetup-reminders';
import { meetupSeriesGenerateJob } from './meetup-series-generate';
import { meetupsAutoCloseJob } from './meetups-auto-close';
import { notificationsPruneJob } from './notifications-prune';
import { pushOutboxPruneJob } from './push-outbox-prune';
import { purgeDeletedAccountsJob } from './purge-deleted-accounts';
import { pushSendJob } from './push-send';
import { rankingsRefreshJob } from './rankings-refresh';

/**
 * Every job the worker runs, in registration order (docs/features/FEATURE_WORKER.md).
 *
 * Adding a job: a file in this folder exporting a JobDefinition (unique name, schedule,
 * timeout; the run returns a small JSON summary stored in job_runs) and one line here.
 * Block 11 (rankings): rankings-refresh. Block 7b (push): push-send, push-outbox-prune.
 * Privacy: purge-deleted-accounts.
 */
export function defaultJobs(): JobDefinition[] {
  return [
    meetupSeriesGenerateJob,
    meetupsAutoCloseJob,
    meetupRemindersJob,
    notificationsPruneJob,
    jobRunsPruneJob,
    // Block 11
    rankingsRefreshJob,
    // Block 7b
    pushSendJob,
    pushOutboxPruneJob,
    // Privacy
    purgeDeletedAccountsJob,
  ];
}
