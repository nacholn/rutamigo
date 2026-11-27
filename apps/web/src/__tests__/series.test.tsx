import { fireEvent, render, screen, waitFor, within } from '@testing-library/react';
import { NextIntlClientProvider, createTranslator } from 'next-intl';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import type { CursorPage, MeetupDetail, MeetupSeriesDetail } from '@rutamigo/config';
import es from '@/messages/es.json';
import en from '@/messages/en.json';
import { privateApi, type ApiResult } from '@/lib/api';
import { emptyMeetupDraft, draftPayload, type MeetupDraft, type MeetupDraftGroup } from '@/lib/meetup-draft';
import {
  appliedSummary,
  asksEditScope,
  defaultRepeat,
  recurrenceOf,
  ruleSummary,
  seriesBody,
  seriesPatch,
  seriesToDraft,
  seriesToRepeat,
  splitSeriesError,
  validateSeriesBody,
} from '@/lib/meetup-series';
import { writeStorage } from '@/lib/storage';
import { MEETUP_DRAFT_KEY } from '@/hooks/useMeetupDraft';
import { NewMeetupWizard } from '@/app/[locale]/private/meetups/new/NewMeetupWizard';
import { ReadyMeetup } from '@/app/[locale]/private/meetups/[id]/MeetupView';
import { ReadySeries } from '@/app/[locale]/private/meetup-series/[id]/SeriesView';
import { EditSeriesForm } from '@/app/[locale]/private/meetup-series/[id]/edit/EditSeriesForm';

vi.mock('@/lib/api', () => ({ privateApi: vi.fn(), publicApi: vi.fn() }));
const toasts = vi.hoisted(() => ({ success: vi.fn(), error: vi.fn(), info: vi.fn(), warning: vi.fn() }));
vi.mock('@rutamigo/ui', async (importOriginal) => ({
  ...(await importOriginal<typeof import('@rutamigo/ui')>()),
  toast: toasts,
}));
const nav = vi.hoisted(() => ({ search: '', replace: vi.fn(), push: vi.fn() }));
vi.mock('next/navigation', () => ({
  usePathname: () => '/es/private/meetups/new',
  useSearchParams: () => new URLSearchParams(nav.search),
  useRouter: () => ({ push: nav.push, replace: nav.replace, back: vi.fn(), forward: vi.fn(), refresh: vi.fn(), prefetch: vi.fn() }),
}));
vi.mock('@/contexts/AuthContext', () => ({
  useAuth: () => ({
    status: 'ready',
    user: { id: 'viewer' },
    profile: {
      name: 'Vera Viewer',
      municipality: { id: '28079', name: 'Madrid', provinceCode: '28', provinceName: 'Madrid', latitude: 40.4, longitude: -3.7 },
      sports: [{ sport: 'running', level: 'intermediate', disciplines: [], paceSecPerKm: 330, attributes: {}, isPrimary: true }],
    },
  }),
}));

const api = vi.mocked(privateApi);
const ok = <T,>(data: T, status = 200): ApiResult<T> => ({ ok: true, data, status });
const page = <T,>(items: T[]): ApiResult<CursorPage<T>> => ok({ items, nextCursor: null });

let intlErrors: string[] = [];
const wrapper = ({ children }: { children: React.ReactNode }) => (
  <NextIntlClientProvider locale="es" messages={es} timeZone="Europe/Madrid" onError={(e) => intlErrors.push(e.message)}>
    {children}
  </NextIntlClientProvider>
);
const seriesT = createTranslator({ locale: 'es', messages: es, namespace: 'series' });
const t = (key: string, values?: Record<string, string | number>) => seriesT(key as never, values as never);
const enT = createTranslator({ locale: 'en', messages: en, namespace: 'series' });

const MADRID = 'Europe/Madrid';
const NOW = new Date('2026-12-01T10:00:00.000Z');
const GROUP_ID = '3a1b2c4d-5e6f-4a7b-8c9d-0e1f2a3b4c5d';
const SERIES_ID = '5b2c3d4e-6f70-4a8b-9c0d-1e2f3a4b5c6d';
const MEETUP_ID = '7c0d5a8e-1f2b-4c3d-9e4f-5a6b7c8d9e0f';
const GROUP: MeetupDraftGroup = {
  id: GROUP_ID,
  slug: 'trail-sierra-norte',
  name: 'Trail Sierra Norte',
  sports: ['running'],
  visibility: 'public',
  maxMeetupParticipants: 30,
  canManage: true,
};
const TOWN = { id: '28079', name: 'Madrid', provinceName: 'Madrid' };

const draftFor = (patch: Partial<MeetupDraft> = {}): MeetupDraft => ({
  ...emptyMeetupDraft({ timeZone: MADRID, group: GROUP, sport: 'running', municipality: TOWN, now: NOW }),
  title: 'Rodaje del martes',
  distanceKm: '10',
  date: '2026-12-08',
  time: '19:30',
  ...patch,
});

const overview = (role: 'owner' | 'admin' | 'member') => ({
  id: GROUP_ID,
  slug: GROUP.slug,
  name: GROUP.name,
  sports: [{ sport: 'running', isPrimary: true, levels: [], disciplines: [] }],
  visibility: 'public',
  maxMeetupParticipants: 30,
  membership: { status: 'active', role },
});

function series(extra: Partial<MeetupSeriesDetail> = {}): MeetupSeriesDetail {
  return {
    id: SERIES_ID,
    group: { id: GROUP_ID, slug: GROUP.slug, name: GROUP.name },
    sport: 'running',
    discipline: null,
    title: 'Rodaje del martes',
    municipality: TOWN,
    level: null,
    rule: {
      frequency: 'weekly',
      intervalWeeks: 1,
      everyWeek: true,
      weekdays: [2, 4],
      localTime: '19:30',
      timezone: MADRID,
      startsOn: '2026-12-01',
      endsOn: null,
    },
    horizonDays: 14,
    isActive: true,
    pausedAt: null,
    nextOccurrence: null,
    createdAt: '2026-11-20T10:00:00.000Z',
    updatedAt: '2026-11-20T10:00:00.000Z',
    template: {
      sport: 'running',
      discipline: null,
      routeId: null,
      title: 'Rodaje del martes',
      description: null,
      municipalityId: '28079',
      meetingPointName: null,
      meetingLatitude: null,
      meetingLongitude: null,
      distanceKm: 10,
      elevationGainM: null,
      estimatedMinutes: null,
      level: null,
      paceMinSecPerKm: null,
      paceMaxSecPerKm: null,
      attributes: {},
      maxParticipants: 20,
      visibility: 'public',
      instagramUrl: null,
      facebookUrl: null,
      stravaUrl: null,
    },
    route: null,
    organizer: { userId: 'org', name: 'Olga Org', avatarPathBase: null, municipality: null, primarySport: 'running' },
    occurrences: [
      {
        id: MEETUP_ID,
        slug: 'rodaje-del-martes-7c0d5a8e',
        occurrenceDate: '2026-12-03',
        startsAt: '2026-12-03T18:30:00.000Z',
        status: 'scheduled',
        detached: false,
        counts: { signedUp: 4, guests: 0, waitlisted: 0, capacity: 20, seatsLeft: 16 },
      },
    ],
    permissions: { canEdit: true, canPause: true, canResume: false, canEnd: true },
    ...extra,
  };
}

const writes = () => api.mock.calls.filter(([, init]) => init?.method);

beforeEach(() => {
  api.mockReset();
  api.mockImplementation(async () => page([]) as never);
  Object.values(toasts).forEach((fn) => fn.mockReset());
  nav.search = '';
  nav.replace.mockReset();
  nav.push.mockReset();
  intlErrors = [];
  writeStorage(MEETUP_DRAFT_KEY, null, { session: true });
});
afterEach(() => {
  expect(intlErrors).toEqual([]);
});

describe('recurrence payload', () => {
  it('builds the template without date/zone/group and the rule from the date, time and zone', () => {
    const draft = draftFor({ timezone: 'Atlantic/Canary' });
    const payload = draftPayload(draft, { now: NOW })!;
    const repeat = { ...defaultRepeat(draft.date), enabled: true, weekdays: [4, 2] as (2 | 4)[], intervalWeeks: 2, endsOn: '2027-06-30' };
    expect(defaultRepeat('2026-12-08').weekdays).toEqual([2]);
    const body = seriesBody(draft, repeat, payload);
    expect(body.groupId).toBe(GROUP_ID);
    expect(body.template).not.toHaveProperty('startsAt');
    expect(body.template).not.toHaveProperty('timezone');
    expect(body.template).not.toHaveProperty('groupId');
    expect(body.template).toMatchObject({ sport: 'running', title: 'Rodaje del martes', distanceKm: 10 });
    expect(body.recurrence).toEqual({
      frequency: 'weekly',
      intervalWeeks: 2,
      weekdays: [2, 4],
      localTime: '19:30',
      timezone: 'Atlantic/Canary',
      startsOn: '2026-12-08',
      endsOn: '2027-06-30',
    });
    expect(validateSeriesBody(body, NOW)).toBeNull();
  });

  it('validates with parseSeriesPayload and routes errors to the repeat inputs or the date', () => {
    const draft = draftFor();
    const payload = draftPayload(draft, { now: NOW })!;
    const noDays = seriesBody(draft, { enabled: true, weekdays: [], intervalWeeks: 1, endsOn: '' }, payload);
    const error = validateSeriesBody(noDays, NOW)!;
    expect(error).toEqual({ field: 'weekdays', code: 'required' });
    expect(splitSeriesError(error)).toEqual({ repeat: error });
    expect(splitSeriesError({ field: 'startsOn', code: 'past' })).toEqual({ form: { field: 'startsAt', code: 'past' } });
    expect(splitSeriesError({ field: 'distanceKm', code: 'required' })).toEqual({ form: { field: 'distanceKm', code: 'required' } });
    const before = seriesBody(draft, { enabled: true, weekdays: [2], intervalWeeks: 1, endsOn: '2026-12-07' }, payload);
    expect(validateSeriesBody(before, NOW)).toEqual({ field: 'endsOn', code: 'range' });
  });
});

describe('rule summary', () => {
  it('reads the rule with Intl names, list and time', () => {
    const rule = series().rule;
    expect(ruleSummary(rule, 'es', t, NOW)).toBe('cada martes y jueves a las 19:30');
    expect(ruleSummary({ ...rule, weekdays: [6], intervalWeeks: 2, endsOn: '2027-06-30' }, 'es', t, NOW)).toBe(
      'cada sábado a las 19:30 · cada 2 semanas · hasta el 30 jun 2027'
    );
    expect(ruleSummary({ ...rule, endsOn: '2026-12-30' }, 'en', (k, v) => enT(k as never, v as never), NOW)).toBe('every Tuesday and Thursday at 07:30 PM · until Dec 30');
  });

  it('summarises what an edit did', () => {
    expect(appliedSummary({ updated: 2, replaced: 1, cancelled: 1, created: 0 }, t)).toBe('Cambios guardados. 2 citas actualizadas · 1 cita cancelada');
    expect(appliedSummary({ updated: 0, replaced: 0, cancelled: 0, created: 0 }, t)).toBe(es.series.applied.saved);
  });
});

describe('wizard repeat toggle', () => {
  const overviewApi = (role: 'owner' | 'member') =>
    api.mockImplementation(async (url: string, init?: { method?: string; json?: unknown }) => {
      if (url.includes('/overview')) return ok(overview(role)) as never;
      if (init?.method === 'POST') return ok({ ...series(), id: SERIES_ID }, 201) as never;
      return page([]) as never;
    });

  it('is hidden for a plain member of the group', async () => {
    nav.search = 'group=trail-sierra-norte';
    overviewApi('member');
    render(<NewMeetupWizard now={NOW} />, { wrapper });
    await waitFor(() => expect(api).toHaveBeenCalledWith('/api/private/groups/trail-sierra-norte/overview'));
    await screen.findByText(es.meetups.form.groupHint);
    expect(screen.queryByRole('switch', { name: es.series.repeat.toggle })).toBeNull();
  });

  it('is hidden without a group', async () => {
    render(<NewMeetupWizard now={NOW} />, { wrapper });
    await screen.findByLabelText(es.meetups.form.time);
    expect(screen.queryByRole('switch')).toBeNull();
  });

  it('managers repeat the meetup: POST /meetup-series and go to the series page', async () => {
    nav.search = 'group=trail-sierra-norte';
    overviewApi('owner');
    render(<NewMeetupWizard now={NOW} />, { wrapper });
    const toggle = await screen.findByRole('switch', { name: es.series.repeat.toggle });
    fireEvent.change(screen.getByLabelText(es.meetups.form.date), { target: { value: '2026-12-08' } });
    fireEvent.change(screen.getByLabelText(es.meetups.form.time), { target: { value: '19:30' } });
    fireEvent.click(toggle);
    // Starts on the meetup's weekday (Tuesday); add Thursday.
    expect(screen.getByRole('button', { name: 'martes' })).toHaveAttribute('aria-pressed', 'true');
    fireEvent.click(screen.getByRole('button', { name: 'jueves' }));
    fireEvent.click(screen.getByRole('button', { name: es.meetups.wizard.next }));
    fireEvent.change(screen.getByLabelText(es.meetups.form.title), { target: { value: 'Rodaje del martes' } });
    fireEvent.click(screen.getByRole('button', { name: es.meetups.wizard.next }));
    fireEvent.change(screen.getByLabelText(es.meetups.form.distance), { target: { value: '8' } });
    fireEvent.click(screen.getByRole('button', { name: es.meetups.wizard.next }));
    fireEvent.click(await screen.findByRole('button', { name: es.series.createSeries }));

    await waitFor(() => expect(writes()).toHaveLength(1));
    const [url, init] = writes()[0]!;
    expect(url).toBe('/api/private/meetup-series');
    const body = init?.json as { groupId: string; template: Record<string, unknown>; recurrence: Record<string, unknown> };
    expect(body.groupId).toBe(GROUP_ID);
    expect(body.template).toMatchObject({ title: 'Rodaje del martes', distanceKm: 8 });
    expect(body.template).not.toHaveProperty('startsAt');
    expect(body.recurrence).toMatchObject({ weekdays: [2, 4], localTime: '19:30', startsOn: '2026-12-08', intervalWeeks: 1, endsOn: null, timezone: expect.any(String) });
    await waitFor(() => expect(nav.replace).toHaveBeenCalledWith(`/es/private/meetup-series/${SERIES_ID}`));
    expect(toasts.success).toHaveBeenCalledWith(es.series.created);
  });
});

describe('series page', () => {
  it('shows the rule and the next occurrences', () => {
    render(<ReadySeries series={series()} onChanged={vi.fn()} now={NOW} />, { wrapper });
    expect(screen.getByText('cada martes y jueves a las 19:30')).toBeInTheDocument();
    expect(screen.getByRole('link', { name: /Rodaje del martes/ })).toHaveAttribute('href', `/es/private/meetups/${MEETUP_ID}`);
    expect(screen.queryByText(es.series.paused)).toBeNull();
  });

  it('pauses, resumes and ends behind confirmations', async () => {
    api.mockImplementation(async (url: string) => {
      if (url.endsWith('/end')) return ok({ seriesId: SERIES_ID, endsOn: '2026-12-20', deleted: 1, cancelled: 0 }) as never;
      if (url.endsWith('/resume')) return ok({ seriesId: SERIES_ID, isActive: true, changed: true, created: 2 }) as never;
      return ok({ seriesId: SERIES_ID, isActive: false, changed: true }) as never;
    });
    const onChanged = vi.fn();
    const { rerender } = render(<ReadySeries series={series()} onChanged={onChanged} now={NOW} />, { wrapper });

    fireEvent.click(screen.getByRole('button', { name: es.series.actions.pause }));
    fireEvent.click(within(await screen.findByRole('alertdialog')).getByRole('button', { name: es.series.actions.pause }));
    await waitFor(() => expect(writes()[0]).toEqual([`/api/private/meetup-series/${SERIES_ID}/pause`, { method: 'POST' }]));
    await waitFor(() => expect(onChanged).toHaveBeenCalledTimes(1));

    rerender(
      <ReadySeries
        series={series({ isActive: false, pausedAt: NOW.toISOString(), permissions: { canEdit: true, canPause: false, canResume: true, canEnd: true } })}
        onChanged={onChanged}
        now={NOW}
      />
    );
    expect(screen.getAllByText(es.series.paused).length).toBeGreaterThan(0);
    fireEvent.click(screen.getByRole('button', { name: es.series.actions.resume }));
    fireEvent.click(within(await screen.findByRole('alertdialog')).getByRole('button', { name: es.series.actions.resume }));
    await waitFor(() => expect(writes()[1]).toEqual([`/api/private/meetup-series/${SERIES_ID}/resume`, { method: 'POST' }]));

    fireEvent.click(screen.getByRole('button', { name: es.series.actions.end }));
    const dialog = await screen.findByRole('alertdialog');
    fireEvent.change(within(dialog).getByLabelText(es.series.endDialog.date), { target: { value: '2026-12-20' } });
    fireEvent.click(within(dialog).getByRole('button', { name: es.series.actions.end }));
    await waitFor(() =>
      expect(writes()[2]).toEqual([`/api/private/meetup-series/${SERIES_ID}/end`, { method: 'POST', json: { endsOn: '2026-12-20' } }])
    );
    await waitFor(() => expect(onChanged).toHaveBeenCalledTimes(3));
  });

  it('hides the actions without permissions', () => {
    render(
      <ReadySeries series={series({ permissions: { canEdit: false, canPause: false, canResume: false, canEnd: false } })} onChanged={vi.fn()} now={NOW} />,
      { wrapper }
    );
    expect(screen.queryByRole('button', { name: es.series.actions.pause })).toBeNull();
    expect(screen.queryByRole('link', { name: es.series.actions.edit })).toBeNull();
  });
});

describe('series edit', () => {
  it('seriesPatch sends only the changed template keys and recurrence keys', () => {
    const s = series();
    const original = { draft: seriesToDraft(s, GROUP), repeat: seriesToRepeat(s) };
    const draft = { ...original.draft, title: 'Rodaje nuevo' };
    const repeat = { ...original.repeat, weekdays: [2, 5] as (2 | 5)[] };
    const payload = draftPayload(draft, { now: NOW, requireFuture: false })!;
    expect(seriesPatch(original, { draft, repeat }, payload)).toEqual({
      scope: 'future',
      template: { title: 'Rodaje nuevo' },
      recurrence: { weekdays: [2, 5] },
    });
    expect(seriesPatch(original, { draft: original.draft, repeat: { ...original.repeat, endsOn: '2027-01-31' } }, payload)).toEqual({
      scope: 'future',
      recurrence: { endsOn: '2027-01-31' },
    });
    expect(recurrenceOf(original.draft, original.repeat).localTime).toBe('19:30');
  });

  it('confirms and PATCHes only what changed, then toasts what happened', async () => {
    api.mockImplementation(async () => ok({ series: series(), applied: { updated: 2, replaced: 0, cancelled: 1, created: 1 } }) as never);
    render(<EditSeriesForm series={series()} group={GROUP} now={NOW} />, { wrapper });
    fireEvent.click(screen.getByRole('button', { name: 'viernes' }));
    fireEvent.click(screen.getByRole('button', { name: es.series.edit.save }));
    const dialog = await screen.findByRole('alertdialog');
    expect(within(dialog).getByText(es.series.edit.confirmDescription)).toBeInTheDocument();
    fireEvent.click(within(dialog).getByRole('button', { name: es.series.edit.confirm }));
    await waitFor(() => expect(writes()).toHaveLength(1));
    expect(writes()[0]).toEqual([
      `/api/private/meetup-series/${SERIES_ID}`,
      { method: 'PATCH', json: { scope: 'future', recurrence: { weekdays: [2, 4, 5] } } },
    ]);
    await waitFor(() =>
      expect(toasts.success).toHaveBeenCalledWith('Cambios guardados. 2 citas actualizadas · 1 cita creada · 1 cita cancelada')
    );
    await waitFor(() => expect(nav.replace).toHaveBeenCalledWith(`/es/private/meetup-series/${SERIES_ID}`));
  });
});

describe('occurrence page', () => {
  function occurrence(role: 'owner' | 'member'): MeetupDetail {
    return {
      id: MEETUP_ID,
      slug: 'rodaje-del-martes-7c0d5a8e',
      sport: 'running',
      discipline: null,
      title: 'Rodaje del martes',
      startsAt: '2026-12-03T18:30:00.000Z',
      timezone: MADRID,
      municipality: { id: '28079', name: 'Madrid', provinceCode: '28', provinceName: 'Madrid', latitude: 40.4, longitude: -3.7 },
      group: {
        id: GROUP_ID,
        slug: GROUP.slug,
        name: GROUP.name,
        visibility: 'public',
        showJoinConfirmation: 'none',
        attendanceEnabled: true,
        maxMeetupParticipants: 30,
        membership: { status: 'active', role } as never,
      },
      level: null,
      paceMinSecPerKm: null,
      paceMaxSecPerKm: null,
      distanceKm: 10,
      elevationGainM: null,
      estimatedMinutes: null,
      visibility: 'public',
      status: 'scheduled',
      counts: { signedUp: 3, guests: 0, waitlisted: 0, capacity: 20, seatsLeft: 17 },
      mainImagePathBase: null,
      distanceFromKm: null,
      myStatus: 'signed_up',
      isOrganizer: role === 'owner',
      series: { id: SERIES_ID, detached: false },
      description: null,
      meetingPointName: null,
      meetingLatitude: null,
      meetingLongitude: null,
      route: null,
      attributes: {},
      instagramUrl: null,
      facebookUrl: null,
      stravaUrl: null,
      startedAt: null,
      finishedAt: null,
      autoClosedAt: null,
      cancelledAt: null,
      cancellationReason: null,
      organizer: null,
      participants: [],
      guests: [],
      myAttendanceStatus: null,
      myWaitlistPosition: null,
      permissions: { canEdit: role === 'owner', canCancel: false, canReactivate: false, canManageAttendance: false, canJoin: false, canComment: true },
      createdAt: '2026-11-20T10:00:00.000Z',
      updatedAt: '2026-11-20T10:00:00.000Z',
    };
  }

  it('links the Recurring chip to the series', () => {
    render(<ReadyMeetup meetup={occurrence('member')} onChanged={vi.fn()} now={NOW} />, { wrapper });
    expect(screen.getByRole('link', { name: es.meetups.card.recurring })).toHaveAttribute('href', `/es/private/meetup-series/${SERIES_ID}`);
    expect(asksEditScope(occurrence('member'))).toBe(false);
  });

  it('asks "only this" or "this and following" before editing', async () => {
    const m = occurrence('owner');
    expect(asksEditScope(m)).toBe(true);
    render(<ReadyMeetup meetup={m} onChanged={vi.fn()} now={NOW} />, { wrapper });
    const edit = screen.getAllByRole('button', { name: es.meetups.actions.edit })[0]!;
    fireEvent.click(edit);
    let dialog = await screen.findByRole('alertdialog');
    fireEvent.click(within(dialog).getByRole('button', { name: es.series.editScope.continue }));
    await waitFor(() => expect(nav.push).toHaveBeenLastCalledWith(`/es/private/meetups/${MEETUP_ID}/edit`));

    fireEvent.click(edit);
    dialog = await screen.findByRole('alertdialog');
    fireEvent.click(within(dialog).getByLabelText(new RegExp(es.series.editScope.future.label)));
    fireEvent.click(within(dialog).getByRole('button', { name: es.series.editScope.continue }));
    await waitFor(() => expect(nav.push).toHaveBeenLastCalledWith(`/es/private/meetup-series/${SERIES_ID}/edit`));
  });

  it('translates a cancellation by the series', () => {
    render(
      <ReadyMeetup meetup={{ ...occurrence('member'), status: 'cancelled', cancellationReason: 'series_ended' }} onChanged={vi.fn()} now={NOW} />,
      { wrapper }
    );
    expect(screen.getByText(new RegExp(es.series.cancelReason.series_ended))).toBeInTheDocument();
    expect(screen.queryByText(/series_ended/)).toBeNull();
  });
});
