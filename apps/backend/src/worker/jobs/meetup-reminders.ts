import { sendMeetupReminders } from '@/lib/meetup-reminders';
import type { JobDefinition } from '../scheduler';

const MINUTE = 60_000;

/** 24 h and 2 h reminders to the participants with a seat (marks first, then notifies). */
export const meetupRemindersJob: JobDefinition = {
  name: 'meetup-reminders',
  schedule: { kind: 'interval', everyMs: 5 * MINUTE },
  timeoutMs: 4 * MINUTE,
  run: async ({ now, signal }) => ({ ...(await sendMeetupReminders(now, { signal })) }),
};
