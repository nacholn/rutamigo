import { readdirSync, readFileSync } from 'fs';
import path from 'path';
import { pathToFileURL } from 'url';
import { describe, expect, it } from 'vitest';
import {
  COLLAPSIBLE_NOTIFICATION_TYPES,
  isNotificationType,
  mergeNotificationPreferences,
  NOTIFICATION_CATEGORIES,
  NOTIFICATION_CHANNELS,
  NOTIFICATION_DEFAULTS,
  NOTIFICATION_TYPES,
  notificationCategoryOf,
  parseNotificationPreferencesPatch,
} from '@rutamigo/config';

const MIGRATIONS_DIR = path.resolve(__dirname, '../../../../migrations');

describe('notifications_type_check stays in sync with NOTIFICATION_TYPES', () => {
  it('the latest migration exporting NOTIFICATION_TYPES has exactly the config list', async () => {
    const files = readdirSync(MIGRATIONS_DIR)
      .filter((f) => f.endsWith('.mjs'))
      .sort()
      .filter((f) => readFileSync(path.join(MIGRATIONS_DIR, f), 'utf8').includes('export const NOTIFICATION_TYPES'));
    expect(files.length).toBeGreaterThan(0);
    const latest = files[files.length - 1];
    const source = readFileSync(path.join(MIGRATIONS_DIR, latest), 'utf8');
    expect(source).toContain('notifications_type_check');

    const migration = (await import(pathToFileURL(path.join(MIGRATIONS_DIR, latest)).href)) as {
      NOTIFICATION_TYPES: string[];
    };
    expect([...migration.NOTIFICATION_TYPES].sort()).toEqual([...NOTIFICATION_TYPES].sort());
  });
});

describe('notification config', () => {
  it('every type has defaults for every channel and in-app on', () => {
    expect(Object.keys(NOTIFICATION_DEFAULTS).sort()).toEqual([...NOTIFICATION_TYPES].sort());
    for (const type of NOTIFICATION_TYPES) {
      expect(Object.keys(NOTIFICATION_DEFAULTS[type]).sort()).toEqual([...NOTIFICATION_CHANNELS].sort());
      expect(NOTIFICATION_DEFAULTS[type].inApp).toBe(true);
    }
  });

  it('every type is in exactly one category', () => {
    const listed = NOTIFICATION_CATEGORIES.flatMap((c) => c.types);
    expect([...listed].sort()).toEqual([...NOTIFICATION_TYPES].sort());
    expect(new Set(listed).size).toBe(listed.length);
    expect(NOTIFICATION_CATEGORIES.map((c) => c.id)).toEqual(['social', 'groups', 'meetups', 'messages']);
    expect(notificationCategoryOf('meetup_comment')).toBe('meetups');
    expect(notificationCategoryOf('group_invitation')).toBe('groups');
  });

  it('collapsible types are real types', () => {
    for (const t of COLLAPSIBLE_NOTIFICATION_TYPES) expect(isNotificationType(t)).toBe(true);
    expect(isNotificationType('system')).toBe(false);
  });

  it('mergeNotificationPreferences tolerates garbage', () => {
    expect(mergeNotificationPreferences(null)).toEqual(NOTIFICATION_DEFAULTS);
    expect(mergeNotificationPreferences([1])).toEqual(NOTIFICATION_DEFAULTS);
    const merged = mergeNotificationPreferences({ friend_request: { push: false, email: 'yes' }, x: {} });
    expect(merged.friend_request).toEqual({ inApp: true, push: false, email: false });
    expect(merged).not.toHaveProperty('x');
  });

  it('parseNotificationPreferencesPatch accepts partial patches', () => {
    expect(parseNotificationPreferencesPatch({})).toEqual({ ok: true, value: {} });
    expect(parseNotificationPreferencesPatch({ meetup_comment: { email: true } })).toEqual({
      ok: true,
      value: { meetup_comment: { email: true } },
    });
    expect(parseNotificationPreferencesPatch(null)).toMatchObject({ ok: false, code: 'invalid_body' });
  });
});
