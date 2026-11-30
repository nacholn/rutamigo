import { describe, expect, it } from 'vitest';
import { RANKING_DEFAULT_CONFIG } from '@rutamigo/config';
import { formatRelativeDate } from '@/lib/dates';
import {
  CONFIG_FIELDS,
  SIGNAL_LABEL,
  buildConfigPatch,
  configToDraft,
  isConfigDirty,
  rankingPeriodOptions,
  rankingsQuery,
} from '@/lib/rankings';

describe('rankings helpers', () => {
  it('builds the period list from the current Madrid month backwards', () => {
    // 31 Dec 23:30 UTC is already January in Madrid.
    const options = rankingPeriodOptions(new Date('2026-12-31T23:30:00Z'), 3);
    expect(options.map((o) => o.value)).toEqual(['2027-01', '2026-12', '2026-11']);
    expect(options[0].label).toMatch(/enero.*2027/);
  });

  it('builds the list query', () => {
    expect(rankingsQuery({ period: '2026-11', category: 'organizers', sport: 'trail', offset: 50 })).toBe(
      'period=2026-11&category=organizers&sport=trail&limit=50&offset=50'
    );
  });

  it('labels every signal', () => {
    for (const field of CONFIG_FIELDS.filter((f) => f.section !== 'eligibility')) {
      expect(SIGNAL_LABEL[field.key as keyof typeof SIGNAL_LABEL]).toBeTruthy();
    }
  });

  it('formats relative dates in Spanish', () => {
    const now = new Date('2026-11-28T12:00:00Z');
    expect(formatRelativeDate('2026-11-28T11:59:30Z', now)).toBe('hace un momento');
    expect(formatRelativeDate('2026-11-28T11:55:00Z', now)).toBe('hace 5 minutos');
    expect(formatRelativeDate('2026-11-28T09:00:00Z', now)).toBe('hace 3 horas');
    expect(formatRelativeDate(null, now)).toBe('—');
  });
});

describe('buildConfigPatch', () => {
  const draft = () => configToDraft(RANKING_DEFAULT_CONFIG);

  it('returns no patch when nothing changed', () => {
    expect(buildConfigPatch(draft(), RANKING_DEFAULT_CONFIG)).toEqual({ patch: null, errors: {} });
    expect(isConfigDirty(draft(), RANKING_DEFAULT_CONFIG)).toBe(false);
  });

  it('only includes changed fields; an empty cap is null', () => {
    const d = { ...draft(), 'general.noShow.weight': '-4', 'organizers.meetupHeld.cap': '', 'eligibility.minActiveDays': '0' };
    expect(isConfigDirty(d, RANKING_DEFAULT_CONFIG)).toBe(true);
    expect(buildConfigPatch(d, RANKING_DEFAULT_CONFIG)).toEqual({
      patch: {
        general: { noShow: { weight: -4 } },
        organizers: { meetupHeld: { cap: null } },
        eligibility: { minActiveDays: 0 },
      },
      errors: {},
    });
  });

  it('reports every invalid field', () => {
    const d = {
      ...draft(),
      'organizers.lateCancellation.weight': '1',
      'general.comment.weight': '',
      'general.photo.cap': '0',
      'general.friendship.weight': '2.5',
      'eligibility.minMeetups': '0',
    };
    const { patch, errors } = buildConfigPatch(d, RANKING_DEFAULT_CONFIG);
    expect(patch).toBeNull();
    expect(errors).toEqual({
      'organizers.lateCancellation.weight': expect.stringMatching(/penalización/),
      'general.comment.weight': 'Introduce un número.',
      'general.photo.cap': expect.stringMatching(/^Entre 1 y 1000/),
      'general.friendship.weight': 'Debe ser un número entero.',
      'eligibility.minMeetups': 'Entre 1 y 31.',
    });
  });
});
