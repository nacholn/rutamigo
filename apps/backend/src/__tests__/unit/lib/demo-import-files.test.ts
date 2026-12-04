import { readdirSync, readFileSync } from 'fs';
import { join } from 'path';
import { describe, expect, it } from 'vitest';
import {
  normalizeDemoEmail,
  type GroupImportItem,
  type MeetupImportItem,
  type MessageThreadImportItem,
  type RouteImportItem,
  type UserImportItem,
} from '@rutamigo/config';
import { checkMessageBundle } from '@/lib/chat-import';
import { checkGroupBundle } from '@/lib/group-import';
import { isAllowedImageUrl, isReportRow } from '@/lib/import-common';
import { checkMeetupBundle } from '@/lib/meetup-import';
import { checkRouteBundle } from '@/lib/route-import';
import { checkUserBundle } from '@/lib/user-import';

/**
 * The demo files in the repo (data/demo-import/*.json) are imported from the webadmin in PRE:
 * they must pass the endpoints' checks, and every email / group slug they reference must be
 * defined in the users / groups files, so a bad file fails here and not in front of an admin.
 */
const DIR = join(__dirname, '../../../../../../data/demo-import');
const files = readdirSync(DIR).filter((name) => name.endsWith('.json'));
const load = <T>(prefix: string): T[] =>
  files
    .filter((name) => name.startsWith(prefix))
    .flatMap((name) => (JSON.parse(readFileSync(join(DIR, name), 'utf8')) as { items: T[] }).items);
const bundleOf = (name: string) => JSON.parse(readFileSync(join(DIR, name), 'utf8')) as Record<string, unknown>;

const users = load<UserImportItem>('users-');
const groups = load<GroupImportItem>('groups-');
const routes = load<RouteImportItem>('routes-');
const meetups = load<MeetupImportItem>('meetups-');
const threads = load<MessageThreadImportItem>('messages-');
const emails = new Set(users.map((u) => u.email));
const slugs = new Set(groups.map((g) => g.slug));
const groupBySlug = new Map(groups.map((g) => [g.slug, g]));
const membersOf = (slug: string) => {
  const g = groupBySlug.get(slug)!;
  return new Set([g.ownerEmail, ...(g.members ?? []).map((m) => m.email)]);
};
const adminsOf = (slug: string) => {
  const g = groupBySlug.get(slug)!;
  return new Set([g.ownerEmail, ...(g.members ?? []).filter((m) => m.role === 'admin').map((m) => m.email)]);
};
/** The data files are dated: check them against the day they were written. */
const WRITTEN = new Date('2026-12-04T00:00:00Z');

describe('demo import files', () => {
  it('has users, groups and routes files', () => {
    expect(users.length).toBeGreaterThan(0);
    expect(groups.length).toBeGreaterThan(0);
    expect(routes.length).toBeGreaterThan(0);
    expect(meetups.length).toBeGreaterThan(0);
    expect(threads.length).toBeGreaterThan(0);
  });

  it.each(files)('%s passes the import validation, item by item', (name) => {
    const check = name.startsWith('users-')
      ? checkUserBundle(bundleOf(name))
      : name.startsWith('groups-')
        ? checkGroupBundle(bundleOf(name))
        : name.startsWith('routes-')
          ? checkRouteBundle(bundleOf(name))
          : name.startsWith('meetups-')
            ? checkMeetupBundle(bundleOf(name), WRITTEN)
            : checkMessageBundle(bundleOf(name), WRITTEN);
    expect(check.ok).toBe(true);
    if (!check.ok) return;
    const rejected = (check.items as unknown[]).filter((item) => isReportRow(item as never));
    expect(rejected).toEqual([]);
  });

  it('uses only demo mailboxes, each once', () => {
    for (const u of users) expect(normalizeDemoEmail(u.email)).toBe(u.email);
    expect(emails.size).toBe(users.length);
  });

  it('references only people and groups defined in the files', () => {
    for (const g of groups) {
      expect(emails, g.slug).toContain(g.ownerEmail);
      for (const m of g.members ?? []) expect(emails, `${g.slug} member`).toContain(m.email);
    }
    for (const r of routes) {
      expect(emails, r.title).toContain(r.creatorEmail);
      for (const slug of r.groups ?? []) expect(slugs, r.title).toContain(slug);
    }
  });

  it('downloads photos only from Wikimedia Commons, always with a credit', () => {
    const photos = [...groups.map((g) => g.cover), ...routes.map((r) => r.photo)].filter((p) => p != null);
    expect(photos.length).toBeGreaterThan(0);
    for (const p of photos) {
      expect(isAllowedImageUrl(p.url), p.url).toBe(true);
      expect(p.credit).toMatch(/Wikimedia Commons$/);
    }
  });

  it('has tracks that analyse to real distances', () => {
    const check = checkRouteBundle({ version: 1, items: routes });
    expect(check.ok).toBe(true);
    if (!check.ok) return;
    for (const item of check.items) {
      if (isReportRow(item)) continue;
      expect(item.analysis.distanceKm, item.title).toBeGreaterThan(0.5);
      expect(item.analysis.distanceKm, item.title).toBeLessThan(60);
    }
  });

  it('has meetups organised and joined by members of their group, on routes of the files', () => {
    const titles = new Set(routes.map((r) => `${r.creatorEmail}:${r.title}`));
    for (const m of meetups) {
      expect(emails, m.slug).toContain(m.creatorEmail);
      for (const p of m.participants ?? []) expect(emails, m.slug).toContain(p);
      if (m.group) {
        expect(slugs, m.slug).toContain(m.group);
        const members = membersOf(m.group);
        expect(members, m.slug).toContain(m.creatorEmail);
        for (const p of m.participants ?? []) expect(members, `${m.slug} ${p}`).toContain(p);
      }
      if (m.route) expect(titles, m.slug).toContain(`${m.route.creatorEmail}:${m.route.title}`);
    }
  });

  it('has chat histories written by members of each chat, in date order', () => {
    const meetupBySlug = new Map(meetups.map((m) => [m.slug, m]));
    for (const t of threads) {
      let allowed: Set<string>;
      if (t.group) {
        expect(slugs).toContain(t.group);
        allowed = membersOf(t.group);
      } else {
        const m = meetupBySlug.get(t.meetup!);
        expect(m, t.meetup).toBeDefined();
        allowed = new Set([m!.creatorEmail, ...(m!.participants ?? []), ...(m!.group ? adminsOf(m!.group) : [])]);
      }
      for (const msg of t.messages) expect(allowed, `${t.group ?? t.meetup} ${msg.from}`).toContain(msg.from);
      const dates = t.messages.map((msg) => Date.parse(msg.sentAt));
      expect(dates).toEqual([...dates].sort((a, b) => a - b));
    }
  });
});
