import { describe, expect, it } from 'vitest';
import { formatBadgeCount } from '@/lib/badges';
import { formSnapshot } from '@/lib/formSnapshot';
import { isTextEntry, isVirtualKeyboardOpen } from '@/lib/keyboard';
import { buildListUrl } from '@/hooks/usePagedList';
import { readFilters, writeFilters } from '@/hooks/useUrlFilters';
import { isNavActive, navHref, PRIVATE_NAV } from '@/components/layout/private-nav';

describe('formSnapshot', () => {
  it('ignores key order and undefined members', () => {
    expect(formSnapshot({ a: 1, b: { c: 2, d: 3 } })).toBe(formSnapshot({ b: { d: 3, c: 2 }, a: 1 }));
    expect(formSnapshot({ a: 1, b: undefined })).toBe(formSnapshot({ a: 1 }));
  });

  it('tells changed values apart, array order included', () => {
    expect(formSnapshot({ name: 'Ana' })).not.toBe(formSnapshot({ name: 'Ana ' }));
    expect(formSnapshot({ sports: ['trail', 'running'] })).not.toBe(formSnapshot({ sports: ['running', 'trail'] }));
    expect(formSnapshot({ municipalityId: null })).not.toBe(formSnapshot({ municipalityId: '36019' }));
  });

  it('handles primitives and nested arrays of objects', () => {
    expect(formSnapshot('x')).toBe('"x"');
    expect(formSnapshot([{ b: 1, a: 2 }])).toBe('[{"a":2,"b":1}]');
  });
});

describe('formatBadgeCount', () => {
  it('hides 0, shows 1-9 and caps at 9+', () => {
    expect(formatBadgeCount(0)).toBeNull();
    expect(formatBadgeCount(-3)).toBeNull();
    expect(formatBadgeCount(Number.NaN)).toBeNull();
    expect(formatBadgeCount(1)).toBe('1');
    expect(formatBadgeCount(9)).toBe('9');
    expect(formatBadgeCount(10)).toBe('9+');
    expect(formatBadgeCount(250)).toBe('9+');
  });
});

describe('virtual keyboard heuristic', () => {
  const input = () => {
    const el = document.createElement('input');
    el.type = 'text';
    return el;
  };

  it('needs a focused text field and a much shorter viewport', () => {
    expect(isVirtualKeyboardOpen(800, 450, input())).toBe(true);
    expect(isVirtualKeyboardOpen(800, 760, input())).toBe(false);
    expect(isVirtualKeyboardOpen(800, 450, document.body)).toBe(false);
    expect(isVirtualKeyboardOpen(800, 450, null)).toBe(false);
  });

  it('does not count checkboxes or read-only fields as text entry', () => {
    const checkbox = document.createElement('input');
    checkbox.type = 'checkbox';
    const readOnly = input();
    readOnly.readOnly = true;
    expect(isTextEntry(checkbox)).toBe(false);
    expect(isTextEntry(readOnly)).toBe(false);
    expect(isTextEntry(document.createElement('textarea'))).toBe(true);
  });
});

describe('buildListUrl', () => {
  it('skips empty values and keeps an existing query', () => {
    expect(buildListUrl('/api/private/meetups', { sport: 'trail', level: '', cursor: null, limit: 20 })).toBe(
      '/api/private/meetups?sport=trail&limit=20'
    );
    expect(buildListUrl('/api/private/meetups?mine=1', { cursor: 'abc' })).toBe('/api/private/meetups?mine=1&cursor=abc');
    expect(buildListUrl('/api/public/sports', {})).toBe('/api/public/sports');
  });
});

describe('url filters', () => {
  const DEFAULTS = { sport: '', level: '', when: 'upcoming' };

  it('reads known filters over their defaults', () => {
    expect(readFilters('sport=trail&tab=map', DEFAULTS)).toEqual({ sport: 'trail', level: '', when: 'upcoming' });
  });

  it('writes non-default filters, keeps other params and drops the cursor', () => {
    expect(writeFilters('tab=map&cursor=xyz&level=pro', { sport: 'trail', level: '', when: 'upcoming' }, DEFAULTS)).toBe(
      'tab=map&sport=trail'
    );
  });
});

describe('private nav', () => {
  const item = (key: string) => PRIVATE_NAV.find((i) => i.key === key)!;

  it('is Home · Explore · Create · Groups · You', () => {
    expect(PRIVATE_NAV.map((i) => i.key)).toEqual(['home', 'explore', 'create', 'groups', 'me']);
  });

  it('activates Home only on /private and the rest on nested pages', () => {
    expect(isNavActive('/es/private', 'es', item('home'))).toBe(true);
    expect(isNavActive('/es/private/', 'es', item('home'))).toBe(true);
    expect(isNavActive('/es/private/groups', 'es', item('home'))).toBe(false);
    expect(isNavActive('/es/private/groups/1', 'es', item('groups'))).toBe(true);
    expect(isNavActive('/es/private/groupsx', 'es', item('groups'))).toBe(false);
  });

  it('activates Explore on explore and its sections (people, routes, rankings, meetups)', () => {
    for (const path of ['explore', 'people', 'routes/r1', 'rankings', 'meetups', 'meetups/123']) {
      expect(isNavActive(`/es/private/${path}`, 'es', item('explore'))).toBe(true);
    }
    expect(isNavActive('/es/private/chat', 'es', item('explore'))).toBe(false);
  });

  it('activates You on profile, contacts, settings and your own public profile only', () => {
    for (const path of ['profile', 'profile/notifications', 'contacts', 'settings', 'settings/privacy', 'settings/delete-account']) {
      expect(isNavActive(`/en/private/${path}`, 'en', item('me'))).toBe(true);
    }
    expect(isNavActive('/es/private/users/u1', 'es', item('me'), 'u1')).toBe(true);
    expect(isNavActive('/es/private/users/u2', 'es', item('me'), 'u1')).toBe(false);
    expect(isNavActive('/es/private/users/u1', 'es', item('me'))).toBe(false);
  });

  it('never activates Create (it opens a sheet)', () => {
    expect(isNavActive('/es/private', 'es', item('create'))).toBe(false);
    expect(navHref('es', item('create'))).toBeNull();
    expect(navHref('es', item('groups'))).toBe('/es/private/groups');
  });
});
