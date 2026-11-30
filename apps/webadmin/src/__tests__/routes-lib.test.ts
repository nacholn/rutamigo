import { describe, expect, it } from 'vitest';
import type { AdminRouteDetail } from '@rutamigo/config';
import {
  formatKm,
  routeErrorFromDetails,
  routeFormChanges,
  routeInUse,
  routeInUseMessage,
  routeStatusOf,
  routeToForm,
  routesQuery,
} from '@/lib/routes';

const base = {
  title: 'Monte Alba',
  description: null,
  url: null,
  difficulty: null,
  routeType: null,
  terrain: [],
  sports: [{ sport: 'trail', estimatedMinutes: 90, estimateIsManual: false }],
  distanceKm: 10,
  elevationGainM: null,
  elevationLossM: null,
  maxAltitudeM: null,
} as unknown as AdminRouteDetail;

describe('routes lib', () => {
  it('builds the list query', () => {
    expect(routesQuery({ search: '', status: 'all', offset: 0 })).toBe('limit=25&offset=0');
    expect(routesQuery({ search: ' a ', status: 'unpublished', offset: 25 })).toBe('limit=25&offset=25&search=a&status=unpublished');
  });

  it('diffs the form: nothing changed → empty body', () => {
    const form = routeToForm(base);
    expect(routeFormChanges(form, form, false)).toEqual({});
  });

  it('never sends stats for a GPX route', () => {
    const form = routeToForm(base);
    expect(routeFormChanges(form, { ...form, distanceKm: '12' }, true)).toEqual({});
    expect(routeFormChanges(form, { ...form, distanceKm: '12' }, false)).toEqual({ distanceKm: 12 });
  });

  it('sends sports in catalogue order and estimates only for kept sports', () => {
    const form = routeToForm(base);
    const next = { ...form, sports: ['trekking' as const, 'running' as const], estimatedMinutes: { trail: '50', running: '40' } };
    expect(routeFormChanges(form, next, true)).toEqual({ sports: ['running', 'trekking'], estimatedMinutes: { running: 40 } });
  });

  it('maps backend errors and route_in_use', () => {
    expect(routeErrorFromDetails({ field: 'url', code: 'invalid' }, 'x')).toEqual({ field: 'url', message: 'Debe ser una URL http:// o https://.' });
    expect(routeErrorFromDetails({ field: 'gpx', code: 'invalid' }, 'Fallo')).toEqual({ message: 'Fallo' });
    expect(routeInUse({ reason: 'route_in_use', meetups: 1, series: 0 })).toEqual({ meetups: 1, series: 0 });
    expect(routeInUse({ reason: 'other' })).toBeNull();
    expect(routeInUseMessage({ meetups: 1, series: 2 })).toBe('Usada en 1 cita y 2 series: despublícala en lugar de borrarla.');
  });

  it('status chip and formatting', () => {
    expect(routeStatusOf({ deletedAt: 'x', isPublished: true }).label).toBe('Borrada');
    expect(routeStatusOf({ deletedAt: null, isPublished: false }).label).toBe('No publicada');
    expect(formatKm(null)).toBe('—');
  });
});
