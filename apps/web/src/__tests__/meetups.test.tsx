import { act, fireEvent, render, renderHook, screen, waitFor, within } from '@testing-library/react';
import { NextIntlClientProvider } from 'next-intl';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import type { CursorPage, MeetupDetail, MeetupSummary } from '@rutamigo/config';
import es from '@/messages/es.json';
import { privateApi, type ApiResult } from '@/lib/api';
import {
  addDaysToKey,
  countdownOf,
  dayKeyOf,
  groupMeetupsByDay,
  meetupErrorKey,
  meetupFilterParams,
  meetupManageActions,
  meetupPaceRange,
  meetupPrimaryAction,
  meetupsTabParams,
  readMyGroups,
  relativeDay,
  todayKey,
  MEETUP_FILTER_DEFAULTS,
} from '@/lib/meetups';
import {
  changedPayload,
  detailToDraft,
  draftPayload,
  draftStartsAt,
  emptyMeetupDraft,
  stepOfField,
  validateMeetupDraft,
  withGroup,
  withSport,
  type MeetupDraft,
  type MeetupDraftGroup,
} from '@/lib/meetup-draft';
import { readStorage, writeStorage } from '@/lib/storage';
import { MEETUP_DRAFT_KEY } from '@/hooks/useMeetupDraft';
import { useMeetupActions } from '@/hooks/useMeetupActions';
import { NewMeetupWizard } from '@/app/[locale]/private/meetups/new/NewMeetupWizard';
import { ReadyMeetup } from '@/app/[locale]/private/meetups/[id]/MeetupView';
import { RollCall, attendanceBlocker } from '@/app/[locale]/private/meetups/[id]/attendance/MeetupAttendanceView';
import { EditMeetupForm } from '@/app/[locale]/private/meetups/[id]/edit/EditMeetupForm';
import { MeetupDayGroups } from '@/components/meetups/MeetupDayGroups';
import { MeetupsView } from '@/app/[locale]/private/meetups/MeetupsView';

vi.mock('@/lib/api', () => ({ privateApi: vi.fn(), publicApi: vi.fn() }));

const toasts = vi.hoisted(() => ({ success: vi.fn(), error: vi.fn(), info: vi.fn(), warning: vi.fn() }));
vi.mock('@rutamigo/ui', async (importOriginal) => ({
  ...(await importOriginal<typeof import('@rutamigo/ui')>()),
  toast: toasts,
}));

const nav = vi.hoisted(() => ({ search: '', pathname: '/es/private/meetups', replace: vi.fn(), push: vi.fn() }));
vi.mock('next/navigation', () => ({
  usePathname: () => nav.pathname,
  useSearchParams: () => new URLSearchParams(nav.search),
  useRouter: () => ({ push: nav.push, replace: nav.replace, back: vi.fn(), forward: vi.fn(), refresh: vi.fn(), prefetch: vi.fn() }),
}));

const auth = vi.hoisted(() => ({ userId: 'viewer' }));
vi.mock('@/contexts/AuthContext', () => ({
  useAuth: () => ({
    status: 'ready',
    user: { id: auth.userId },
    profile: {
      name: 'Vera Viewer',
      municipality: { id: '28079', name: 'Madrid', provinceCode: '28', provinceName: 'Madrid', latitude: 40.4, longitude: -3.7 },
      sports: [{ sport: 'running', level: 'intermediate', disciplines: [], paceSecPerKm: 330, attributes: {}, isPrimary: true }],
    },
  }),
}));

const api = vi.mocked(privateApi);
const ok = <T,>(data: T, status = 200): ApiResult<T> => ({ ok: true, data, status });
const fail = (status: number, details?: unknown): ApiResult<never> => ({ ok: false, error: 'Error', status, details });
const page = <T,>(items: T[]): ApiResult<CursorPage<T>> => ok({ items, nextCursor: null });

/** Missing translations fail the test instead of rendering the key. */
let intlErrors: string[] = [];
const wrapper = ({ children }: { children: React.ReactNode }) => (
  <NextIntlClientProvider locale="es" messages={es} timeZone="Europe/Madrid" onError={(e) => intlErrors.push(e.message)}>
    {children}
  </NextIntlClientProvider>
);

const MADRID = 'Europe/Madrid';
const NOW = new Date('2026-12-01T10:00:00.000Z');
const MEETUP_ID = '7c0d5a8e-1f2b-4c3d-9e4f-5a6b7c8d9e0f';
const GROUP: MeetupDraftGroup = {
  id: '3a1b2c4d-5e6f-4a7b-8c9d-0e1f2a3b4c5d',
  slug: 'trail-sierra-norte',
  name: 'Trail Sierra Norte',
  sports: ['trail', 'running'],
  visibility: 'public',
  maxMeetupParticipants: 30,
};
const TOWN = { id: '28079', name: 'Madrid', provinceName: 'Madrid' };

function draftFor(patch: Partial<MeetupDraft> = {}): MeetupDraft {
  return {
    ...emptyMeetupDraft({ timeZone: MADRID, sport: 'running', municipality: TOWN, now: NOW }),
    title: 'Rodaje del sábado',
    distanceKm: '10',
    ...patch,
  };
}

function meetup(extra: Partial<MeetupDetail> = {}): MeetupDetail {
  return {
    id: MEETUP_ID,
    slug: 'rodaje-del-sabado-7c0d5a8e',
    sport: 'running',
    discipline: null,
    title: 'Rodaje del sábado',
    startsAt: '2026-12-05T08:30:00.000Z',
    timezone: MADRID,
    municipality: { id: '28079', name: 'Madrid', provinceCode: '28', provinceName: 'Madrid', latitude: 40.4, longitude: -3.7 },
    group: null,
    level: 'intermediate',
    paceMinSecPerKm: 300,
    paceMaxSecPerKm: 360,
    distanceKm: 10,
    elevationGainM: 50,
    estimatedMinutes: 60,
    visibility: 'public',
    status: 'scheduled',
    counts: { signedUp: 3, guests: 0, waitlisted: 0, capacity: 10, seatsLeft: 7 },
    mainImagePathBase: null,
    distanceFromKm: null,
    myStatus: null,
    isOrganizer: false,
    description: null,
    meetingPointName: 'Fuente',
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
    organizer: { userId: 'org', name: 'Olga Org', avatarPathBase: null, municipality: null, primarySport: 'running' },
    participants: [],
    guests: [],
    myAttendanceStatus: null,
    myWaitlistPosition: null,
    permissions: { canEdit: false, canCancel: false, canReactivate: false, canManageAttendance: false, canJoin: true, canComment: true },
    createdAt: '2026-11-20T10:00:00.000Z',
    updatedAt: '2026-11-20T10:00:00.000Z',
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
  auth.userId = 'viewer';
  intlErrors = [];
  writeStorage(MEETUP_DRAFT_KEY, null, { session: true });
  writeStorage('meetup_join_skip_confirm', null);
});

afterEach(() => {
  expect(intlErrors).toEqual([]);
});

describe('days in the viewer time zone', () => {
  // 23:30 UTC on 4 Dec is already 00:30 on 5 Dec in Madrid.
  const lateNight = new Date('2026-12-04T23:30:00.000Z');

  it('computes "today" in the zone, never in UTC', () => {
    expect(todayKey(MADRID, lateNight)).toBe('2026-12-05');
    expect(todayKey('UTC', lateNight)).toBe('2026-12-04');
    expect(addDaysToKey('2026-12-31', 1)).toBe('2027-01-01');
    expect(relativeDay('2026-12-05', MADRID, lateNight)).toBe('today');
    expect(relativeDay('2026-12-06', MADRID, lateNight)).toBe('tomorrow');
    expect(relativeDay('2026-12-04', MADRID, lateNight)).toBe('yesterday');
  });

  it('starts the wizard tomorrow in the zone and composes the instant with localDateTimeToInstant', () => {
    const draft = emptyMeetupDraft({ timeZone: MADRID, now: lateNight });
    expect(draft.date).toBe('2026-12-06');
    expect(draftStartsAt({ date: '2026-12-05', time: '09:30', timezone: MADRID })).toBe('2026-12-05T08:30:00.000Z');
    // Summer time: +02:00.
    expect(draftStartsAt({ date: '2027-07-01', time: '09:30', timezone: MADRID })).toBe('2027-07-01T07:30:00.000Z');
    expect(draftStartsAt({ date: '2026-12-05', time: '', timezone: MADRID })).toBe('invalid');
  });

  it('refuses a time that already passed today in the zone', () => {
    const draft = draftFor({ date: '2026-12-05', time: '00:10' });
    expect(validateMeetupDraft(draft, 0, { now: lateNight })).toEqual([{ field: 'startsAt', code: 'past' }]);
    expect(validateMeetupDraft({ ...draft, time: '07:00' }, 0, { now: lateNight })).toEqual([]);
  });

  it('groups meetups by wall-clock day of the zone', () => {
    const items = [
      { id: 'a', startsAt: '2026-12-04T22:30:00.000Z' },
      { id: 'b', startsAt: '2026-12-04T23:30:00.000Z' },
      { id: 'c', startsAt: '2026-12-05T10:00:00.000Z' },
    ];
    expect(groupMeetupsByDay(items, MADRID).map((g) => [g.day, g.items.map((i) => i.id)])).toEqual([
      ['2026-12-04', ['a']],
      ['2026-12-05', ['b', 'c']],
    ]);
    expect(groupMeetupsByDay(items, 'UTC').map((g) => g.day)).toEqual(['2026-12-04', '2026-12-05']);
    expect(groupMeetupsByDay(items, 'UTC')[0]!.items).toHaveLength(2);
    expect(dayKeyOf('2026-12-04T23:30:00.000Z', 'America/New_York')).toBe('2026-12-04');
  });

  it('renders one translated header per day', () => {
    const summary = (id: string, startsAt: string): MeetupSummary => ({ ...meetup({ id, startsAt }), group: null });
    render(
      <MeetupDayGroups
        items={[summary('a', '2026-12-04T22:30:00.000Z'), summary('b', '2026-12-04T23:30:00.000Z')]}
        hrefOf={(m) => `/es/private/meetups/${m.id}`}
        timeZone={MADRID}
        label="Citas"
        now={new Date('2026-12-04T12:00:00.000Z')}
      />,
      { wrapper }
    );
    const headings = screen.getAllByRole('heading', { level: 2 }).map((h) => h.textContent);
    expect(headings).toEqual(['Hoy · viernes, 4 de diciembre', 'Mañana · sábado, 5 de diciembre']);
  });

  it('counts down only while the start is ahead', () => {
    expect(countdownOf('2026-12-01T10:45:00.000Z', NOW)).toEqual({ unit: 'minutes', value: 45 });
    expect(countdownOf('2026-12-01T15:00:00.000Z', NOW)).toEqual({ unit: 'hours', value: 5 });
    expect(countdownOf('2026-12-04T10:00:00.000Z', NOW)).toEqual({ unit: 'days', value: 3 });
    expect(countdownOf('2026-12-01T09:00:00.000Z', NOW)).toBeNull();
  });
});

describe('list params', () => {
  it('maps tabs and filters to the API', () => {
    expect(meetupsTabParams('going', MEETUP_FILTER_DEFAULTS, MADRID)).toEqual({ going: 'true' });
    expect(meetupsTabParams('organised', MEETUP_FILTER_DEFAULTS, MADRID)).toEqual({ organized: 'true', includeCancelled: 'true' });
    expect(meetupsTabParams('past', { ...MEETUP_FILTER_DEFAULTS, from: '2026-12-01' }, MADRID)).toEqual({ past: 'true' });
    expect(
      meetupFilterParams(
        { ...MEETUP_FILTER_DEFAULTS, sport: 'trail', discipline: 'ultra', municipality: '28079', area: 'near', radius: '50', from: '2026-12-05', to: '2026-12-01' },
        MADRID
      )
    ).toEqual({ sport: 'trail', discipline: 'ultra', near: '28079', radiusKm: '50', from: '2026-12-05', timezone: MADRID });
    expect(meetupFilterParams({ ...MEETUP_FILTER_DEFAULTS, municipality: '28079', area: 'province' }, MADRID)).toEqual({ provinceCode: '28' });
  });

  it('adds myGroups to Upcoming only', () => {
    expect(meetupsTabParams('upcoming', { ...MEETUP_FILTER_DEFAULTS, sport: 'trail' }, MADRID, true)).toEqual({ sport: 'trail', myGroups: 'true' });
    expect(meetupsTabParams('upcoming', MEETUP_FILTER_DEFAULTS, MADRID)).toEqual({});
    expect(meetupsTabParams('past', MEETUP_FILTER_DEFAULTS, MADRID, true)).toEqual({ past: 'true' });
    expect(readMyGroups('mine')).toBe(true);
    expect(readMyGroups('all')).toBe(false);
  });

  it('Upcoming: the "My groups" chip reads ?groups=mine, asks myGroups=true and toggles the URL', async () => {
    nav.search = 'groups=mine';
    render(<MeetupsView />, { wrapper });
    expect(await screen.findByText(es.meetups.empty.myGroups.title)).toBeInTheDocument();
    expect(api.mock.calls.map(([url]) => url)).toContain('/api/private/meetups?myGroups=true&limit=20');
    const chip = screen.getByRole('button', { name: es.meetups.filters.myGroups });
    expect(chip).toHaveAttribute('aria-pressed', 'true');
    fireEvent.click(chip);
    expect(nav.replace).toHaveBeenCalledWith('/es/private/meetups', { scroll: false });
  });

  it('Upcoming without the chip: no myGroups; pressing it adds ?groups=mine', async () => {
    render(<MeetupsView />, { wrapper });
    expect(await screen.findByText(es.meetups.empty.upcoming.title)).toBeInTheDocument();
    expect(api.mock.calls.map(([url]) => url)).toContain('/api/private/meetups?limit=20');
    const chip = screen.getByRole('button', { name: es.meetups.filters.myGroups });
    expect(chip).toHaveAttribute('aria-pressed', 'false');
    fireEvent.click(chip);
    expect(nav.replace).toHaveBeenCalledWith('/es/private/meetups?groups=mine', { scroll: false });
  });

  it('shows pace for pace sports and km/h (slow to fast) for cycling', () => {
    expect(meetupPaceRange('running', 300, 360, 'es')).toEqual({ kind: 'pace', value: '5:00–6:00' });
    expect(meetupPaceRange('cycling', 120, 144, 'es')).toEqual({ kind: 'speed', value: '25–30' });
    expect(meetupPaceRange('trekking', 600, 700, 'es')).toBeNull();
  });
});

describe('wizard validation', () => {
  it('checks only the fields of the current step', () => {
    const draft = draftFor({ title: '', distanceKm: '', municipality: null });
    expect(validateMeetupDraft(draft, 0, { now: NOW })).toEqual([{ field: 'municipalityId', code: 'required' }]);
    const ready = { ...draft, municipality: TOWN };
    expect(validateMeetupDraft(ready, 0, { now: NOW })).toEqual([]);
    expect(validateMeetupDraft(ready, 1, { now: NOW })).toEqual([{ field: 'title', code: 'required' }]);
    expect(validateMeetupDraft({ ...ready, title: 'ab' }, 1, { now: NOW })).toEqual([{ field: 'title', code: 'too_short' }]);
    expect(validateMeetupDraft({ ...ready, title: 'Rodaje' }, 2, { now: NOW })).toEqual([{ field: 'distanceKm', code: 'required' }]);
  });

  it('requires per sport what MEETUP_REQUIRED_FIELDS says', () => {
    const base = draftFor({ distanceKm: '12' });
    expect(validateMeetupDraft(withSport(base, 'trail'), 2, { now: NOW })).toEqual([{ field: 'elevationGainM', code: 'required' }]);
    expect(validateMeetupDraft(withSport(base, 'trekking'), 2, { now: NOW })).toEqual([{ field: 'estimatedMinutes', code: 'required' }]);
    expect(validateMeetupDraft({ ...withSport(base, 'trekking'), durationHours: '3', durationMinutes: '30' }, 2, { now: NOW })).toEqual([]);
    expect(draftPayload({ ...withSport(base, 'trekking'), durationHours: '3', durationMinutes: '30' }, { now: NOW })?.estimatedMinutes).toBe(210);
  });

  it('reads pace as m:ss per km and reports every pace error', () => {
    const payload = draftPayload(draftFor({ paceMin: '5:00', paceMax: "6'15" }), { now: NOW });
    expect(payload).toMatchObject({ paceMinSecPerKm: 300, paceMaxSecPerKm: 375 });
    expect(validateMeetupDraft(draftFor({ paceMin: 'rápido', paceMax: '1:00' }), 2, { now: NOW })).toEqual([
      { field: 'paceMinSecPerKm', code: 'invalid' },
      { field: 'paceMaxSecPerKm', code: 'out_of_range' },
    ]);
    expect(validateMeetupDraft(draftFor({ paceMin: '6:00', paceMax: '5:00' }), 2, { now: NOW })).toEqual([
      { field: 'paceMaxSecPerKm', code: 'range' },
    ]);
  });

  it('takes km/h for cycling and converts it with speedKmhToPace (fastest speed = minimum pace)', () => {
    const cycling = { ...withSport(draftFor(), 'cycling'), speedMin: '20', speedMax: '30' };
    expect(draftPayload(cycling, { now: NOW })).toMatchObject({ sport: 'cycling', paceMinSecPerKm: 120, paceMaxSecPerKm: 180 });
    // A running pace typed into a cycling draft is ignored: only km/h counts there.
    expect(draftPayload({ ...cycling, paceMin: '5:00' }, { now: NOW })?.paceMinSecPerKm).toBe(120);
    expect(validateMeetupDraft({ ...cycling, speedMax: '90' }, 2, { now: NOW })).toEqual([{ field: 'paceMinSecPerKm', code: 'out_of_range' }]);
  });

  it('keeps only the attributes of the chosen sport', () => {
    const trekking = { ...withSport(draftFor(), 'trekking'), durationHours: '2', attributes: { dog_friendly: true, circular: false } };
    expect(draftPayload(trekking, { now: NOW })?.attributes).toEqual({ dog_friendly: true });
    const switched = withSport(trekking, 'cycling');
    expect(switched.attributes).toEqual({});
    expect(draftPayload({ ...switched, attributes: { no_drop: true, dog_friendly: true } }, { now: NOW })?.attributes).toEqual({ no_drop: true });
  });

  it('applies the group rules: its sports, its cap, private groups → private', () => {
    const inGroup = withGroup(draftFor(), GROUP);
    expect(inGroup.sport).toBe('running');
    expect(inGroup.maxParticipants).toBe('30');
    expect(withGroup(draftFor({ sport: 'cycling' }), GROUP).sport).toBe('trail');
    expect(validateMeetupDraft({ ...inGroup, maxParticipants: '31' }, 2, { now: NOW })).toEqual([
      { field: 'maxParticipants', code: 'too_many', values: { max: 30 } },
    ]);
    expect(withGroup(draftFor(), { ...GROUP, visibility: 'private' }).visibility).toBe('private');
    // Personal meetups: public, at most 49 seats.
    expect(validateMeetupDraft({ ...draftFor(), maxParticipants: '50' }, 2, { now: NOW })).toEqual([
      { field: 'maxParticipants', code: 'too_many', values: { max: 49 } },
    ]);
    expect(validateMeetupDraft({ ...draftFor(), visibility: 'private' }, 2, { now: NOW })).toEqual([
      { field: 'visibility', code: 'group_required' },
    ]);
    expect(stepOfField('maxParticipants')).toBe(2);
    expect(stepOfField('municipalityId')).toBe(0);
  });

  it('sends only what changed when editing, without pace drift from km/h', () => {
    const stored = meetup({ sport: 'cycling', paceMinSecPerKm: 131, paceMaxSecPerKm: 167 });
    const original = detailToDraft(stored);
    expect(original.speedMax).toBe('27.5');
    const edited = { ...original, title: 'Salida larga' };
    const payload = draftPayload(edited, { now: NOW, requireFuture: false })!;
    expect(changedPayload(original, edited, payload)).toEqual({ title: 'Salida larga' });
    const moved = { ...original, time: '10:00' };
    expect(Object.keys(changedPayload(original, moved, draftPayload(moved, { now: NOW })!)).sort()).toEqual(['startsAt', 'timezone']);
  });
});

describe('create wizard', () => {
  const stored = () => readStorage(MEETUP_DRAFT_KEY, { session: true });

  it('keeps the draft in sessionStorage and asks before discarding it', async () => {
    render(<NewMeetupWizard now={NOW} />, { wrapper });
    const time = await screen.findByLabelText(es.meetups.form.time);
    fireEvent.change(time, { target: { value: '18:30' } });
    await waitFor(() => expect(stored()).toContain('"time":"18:30"'));

    fireEvent.click(screen.getByRole('button', { name: es.meetups.wizard.discard }));
    const dialog = await screen.findByRole('alertdialog');
    expect(within(dialog).getByText(es.meetups.wizard.discardTitle)).toBeInTheDocument();
    fireEvent.click(within(dialog).getByRole('button', { name: es.meetups.wizard.discardConfirm }));
    await waitFor(() => expect(stored()).toBeNull());
    expect(screen.getByLabelText(es.meetups.form.time)).toHaveValue('09:00');
  });

  it('restores a draft after a reload', async () => {
    const draft = draftFor({ time: '19:15', title: 'Series' });
    writeStorage(MEETUP_DRAFT_KEY, JSON.stringify({ v: 1, groupParam: '', step: 1, draft }), { session: true });
    render(<NewMeetupWizard now={NOW} />, { wrapper });
    expect(await screen.findByText(es.meetups.wizard.restored)).toBeInTheDocument();
    expect(screen.getByLabelText(es.meetups.form.title)).toHaveValue('Series');
  });

  it('blocks Next with the field errors and moves to a backend error step', async () => {
    api.mockImplementation(async (url: string, init?: { method?: string }) => {
      if (init?.method === 'POST') return fail(400, { field: 'municipalityId', code: 'not_found' }) as never;
      return page([]) as never;
    });
    render(<NewMeetupWizard now={NOW} />, { wrapper });
    await screen.findByLabelText(es.meetups.form.time);
    fireEvent.click(screen.getByRole('button', { name: es.meetups.wizard.next }));
    fireEvent.click(screen.getByRole('button', { name: es.meetups.wizard.next }));
    expect(await screen.findByText(es.meetups.fieldErrors.required)).toBeInTheDocument();
    fireEvent.change(screen.getByLabelText(es.meetups.form.title), { target: { value: 'Rodaje suave' } });
    fireEvent.click(screen.getByRole('button', { name: es.meetups.wizard.next }));
    fireEvent.change(screen.getByLabelText(es.meetups.form.distance), { target: { value: '8' } });
    fireEvent.click(screen.getByRole('button', { name: es.meetups.wizard.next }));
    fireEvent.click(await screen.findByRole('button', { name: es.meetups.wizard.create }));
    await waitFor(() => expect(writes()).toHaveLength(1));
    const [url, init] = writes()[0]!;
    expect(url).toBe('/api/private/meetups');
    expect(init?.json).toMatchObject({ sport: 'running', title: 'Rodaje suave', distanceKm: 8, municipalityId: '28079', timezone: expect.any(String) });
    // Back on step 1 with the town's error.
    expect(await screen.findByText(es.meetups.fieldErrors.not_found)).toBeInTheDocument();
    expect(screen.getByLabelText(es.meetups.form.time)).toBeInTheDocument();
  });
});

describe('meetup page subfooter', () => {
  const renderMeetup = (m: MeetupDetail, now = NOW) =>
    render(<ReadyMeetup meetup={m} onChanged={() => undefined} now={now} />, { wrapper });

  it('decides the primary action from the state', () => {
    expect(meetupPrimaryAction(meetup())).toBe('join');
    expect(meetupPrimaryAction(meetup({ counts: { signedUp: 10, guests: 0, waitlisted: 2, capacity: 10, seatsLeft: 0 } }))).toBe('join_waitlist');
    expect(meetupPrimaryAction(meetup({ myStatus: 'signed_up', permissions: { ...meetup().permissions, canJoin: false } }))).toBe('leave');
    expect(meetupPrimaryAction(meetup({ myStatus: 'waitlisted' }))).toBe('leave_waitlist');
    expect(meetupPrimaryAction(meetup({ isOrganizer: true, myStatus: 'signed_up' }))).toBe('none');
    expect(meetupPrimaryAction(meetup({ status: 'cancelled' }))).toBe('none');
    expect(meetupPrimaryAction(meetup({ status: 'finished', myStatus: 'signed_up' }))).toBe('none');
  });

  it('Chat: straight to the conversation with conversationId, ChatResolver without it, hidden when not in the chat', () => {
    const chatName = es.meetups.actions.chat;
    const first = renderMeetup(meetup({ myStatus: 'signed_up', conversationId: 'conv-9' }));
    expect(screen.getByRole('link', { name: chatName })).toHaveAttribute('href', '/es/private/chat/conv-9');
    first.unmount();
    const older = renderMeetup(meetup({ myStatus: 'signed_up' }));
    expect(screen.getByRole('link', { name: chatName })).toHaveAttribute('href', `/es/private/chat?meetup=${MEETUP_ID}`);
    older.unmount();
    renderMeetup(meetup({ conversationId: null }));
    expect(screen.queryByRole('link', { name: chatName })).not.toBeInTheDocument();
  });

  it('joins with PUT /rsvp (no confirmation for personal meetups)', async () => {
    api.mockImplementation(async (_url: string, init?: { method?: string }) =>
      (init?.method === 'PUT'
        ? ok({ meetupId: MEETUP_ID, status: 'signed_up', waitlistPosition: null, changed: true, counts: meetup().counts })
        : page([])) as never
    );
    renderMeetup(meetup());
    fireEvent.click(screen.getByRole('button', { name: es.meetups.actions.join }));
    await waitFor(() => expect(writes()[0]).toEqual([`/api/private/meetups/${MEETUP_ID}/rsvp`, { method: 'PUT' }]));
    expect(toasts.success).toHaveBeenCalledWith(es.meetups.toast.joined);
  });

  it('offers the waitlist when full and confirms first in "always" groups', async () => {
    renderMeetup(
      meetup({
        counts: { signedUp: 10, guests: 0, waitlisted: 1, capacity: 10, seatsLeft: 0 },
        group: {
          id: GROUP.id,
          slug: GROUP.slug,
          name: GROUP.name,
          visibility: 'public',
          showJoinConfirmation: 'always',
          attendanceEnabled: true,
          maxMeetupParticipants: 30,
          membership: { status: 'active', role: 'member' },
        },
      })
    );
    fireEvent.click(screen.getByRole('button', { name: es.meetups.actions.joinWaitlist }));
    const dialog = await screen.findByRole('alertdialog');
    expect(writes()).toHaveLength(0);
    fireEvent.click(within(dialog).getByRole('button', { name: es.meetups.actions.joinWaitlist }));
    await waitFor(() => expect(writes()[0]?.[1]).toEqual({ method: 'PUT' }));
  });

  it('lets a participant leave (DELETE /rsvp, after confirming) and add guests', async () => {
    renderMeetup(meetup({ myStatus: 'signed_up', permissions: { ...meetup().permissions, canJoin: false } }));
    expect(screen.getByRole('button', { name: es.meetups.actions.addGuest })).toBeInTheDocument();
    fireEvent.click(screen.getByRole('button', { name: es.meetups.actions.leave }));
    const dialog = await screen.findByRole('alertdialog');
    fireEvent.click(within(dialog).getByRole('button', { name: es.meetups.actions.leave }));
    await waitFor(() => expect(writes()[0]).toEqual([`/api/private/meetups/${MEETUP_ID}/rsvp`, { method: 'DELETE' }]));
  });

  it('adds a guest with a valid name only', async () => {
    renderMeetup(meetup({ myStatus: 'signed_up' }));
    fireEvent.click(screen.getByRole('button', { name: es.meetups.actions.addGuest }));
    const dialog = await screen.findByRole('alertdialog');
    const confirm = within(dialog).getByRole('button', { name: es.meetups.guestDialog.confirm });
    expect(confirm).toBeDisabled();
    fireEvent.change(within(dialog).getByLabelText(es.meetups.guestDialog.name), { target: { value: '  Lucía   Pérez ' } });
    fireEvent.click(confirm);
    await waitFor(() => expect(writes()[0]).toEqual([`/api/private/meetups/${MEETUP_ID}/guests`, { method: 'POST', json: { name: 'Lucía Pérez' } }]));
  });

  it('shows the waitlist position and "leave the waitlist"', () => {
    renderMeetup(meetup({ myStatus: 'waitlisted', myWaitlistPosition: 2 }));
    expect(screen.getAllByText('Eres el número 2 de la lista de espera').length).toBeGreaterThan(0);
    expect(screen.getByRole('button', { name: es.meetups.actions.leaveWaitlist })).toBeInTheDocument();
    expect(screen.queryByRole('button', { name: es.meetups.actions.addGuest })).not.toBeInTheDocument();
  });

  it('gives the organiser the Manage menu; cancelling needs a reason', async () => {
    const organiser = meetup({
      isOrganizer: true,
      myStatus: 'signed_up',
      permissions: { canEdit: true, canCancel: true, canReactivate: false, canManageAttendance: false, canJoin: false, canComment: true },
    });
    expect(meetupManageActions(organiser, NOW)).toEqual(['edit', 'cancel']);
    expect(meetupManageActions(organiser, new Date('2026-12-05T07:00:00.000Z'))).toEqual(['edit', 'start', 'finish', 'attendance', 'cancel']);

    renderMeetup(organiser);
    expect(screen.queryByRole('button', { name: es.meetups.actions.leave })).not.toBeInTheDocument();
    fireEvent.click(screen.getByRole('button', { name: es.meetups.actions.manage }));
    fireEvent.click(screen.getByRole('button', { name: es.meetups.actions.cancel }));
    const dialog = await screen.findByRole('alertdialog');
    const confirm = within(dialog).getByRole('button', { name: es.meetups.cancelDialog.confirm });
    expect(confirm).toBeDisabled();
    fireEvent.change(within(dialog).getByLabelText(es.meetups.cancelDialog.reason), { target: { value: 'ok' } });
    expect(confirm).toBeDisabled();
    fireEvent.change(within(dialog).getByLabelText(es.meetups.cancelDialog.reason), { target: { value: ' Alerta por tormenta ' } });
    fireEvent.click(confirm);
    await waitFor(() =>
      expect(writes()[0]).toEqual([`/api/private/meetups/${MEETUP_ID}/cancel`, { method: 'POST', json: { reason: 'Alerta por tormenta' } }])
    );
  });

  it('shows the reason of a cancelled meetup and Reactivate to managers', () => {
    renderMeetup(
      meetup({
        status: 'cancelled',
        isOrganizer: true,
        cancellationReason: 'Lluvia fuerte',
        permissions: { canEdit: false, canCancel: false, canReactivate: true, canManageAttendance: false, canJoin: false, canComment: true },
      })
    );
    expect(screen.getByText('Motivo: Lluvia fuerte')).toBeInTheDocument();
    fireEvent.click(screen.getByRole('button', { name: es.meetups.actions.manage }));
    expect(screen.getByRole('button', { name: es.meetups.actions.reactivate })).toBeInTheDocument();
  });

  it('explains why there is nothing to do on a finished meetup', () => {
    renderMeetup(meetup({ status: 'finished', permissions: { ...meetup().permissions, canJoin: false } }), new Date('2026-12-08T10:00:00.000Z'));
    expect(screen.getByText(es.meetups.actions.state.finished)).toBeInTheDocument();
    expect(screen.queryByRole('button', { name: es.meetups.actions.join })).not.toBeInTheDocument();
  });
});

describe('errors', () => {
  it('maps backend reasons to translated keys', () => {
    expect(meetupErrorKey(fail(409, { reason: 'organizer_cannot_leave' }))).toBe('organizerCannotLeave');
    expect(meetupErrorKey(fail(409, { reason: 'meetup_full' }))).toBe('full');
    expect(meetupErrorKey(fail(409, { reason: 'guest_limit' }))).toBe('guestLimit');
    expect(meetupErrorKey(fail(409, { reason: 'too_early' }))).toBe('tooEarly');
    expect(meetupErrorKey(fail(409, { reason: 'meetup_in_past' }))).toBe('inPast');
    expect(meetupErrorKey(fail(404))).toBe('notFound');
    expect(meetupErrorKey({ ok: false, error: 'network', status: 0 })).toBe('network');
  });

  it('toasts the translated error of a failed action', async () => {
    api.mockResolvedValue(fail(409, { reason: 'organizer_cannot_leave' }) as never);
    const { result } = renderHook(() => useMeetupActions(MEETUP_ID), { wrapper });
    await act(async () => {
      await result.current.leave();
    });
    expect(toasts.error).toHaveBeenCalledWith(es.meetups.errors.organizerCannotLeave);
    api.mockResolvedValue(fail(409, { reason: 'guest_limit' }) as never);
    await act(async () => {
      await result.current.addGuest('Ana');
    });
    expect(toasts.error).toHaveBeenLastCalledWith(es.meetups.errors.guestLimit);
  });
});

describe('roll call', () => {
  const managed = meetup({ isOrganizer: true, myStatus: 'signed_up' });
  const participant = {
    userId: 'p1',
    name: 'Pablo Pace',
    avatarPathBase: null,
    municipality: null,
    primarySport: 'running' as const,
    status: 'signed_up' as const,
    attendanceStatus: 'signed_up' as const,
    joinedAt: '2026-11-21T10:00:00.000Z',
    waitlistedAt: null,
    waitlistPosition: null,
    isOrganizer: false,
  };

  it('is disabled outside the window, with the explanation', async () => {
    expect(attendanceBlocker(managed, NOW)).toBe('window');
    expect(attendanceBlocker(meetup(), NOW)).toBe('notManager');
    api.mockResolvedValue(page([participant]) as never);
    render(<RollCall meetup={managed} now={NOW} />, { wrapper });
    expect(await screen.findByText('Pablo Pace')).toBeInTheDocument();
    expect(screen.getByText(/El pase de lista se abre 2 h antes/)).toBeInTheDocument();
    expect(screen.getAllByRole('button', { name: es.meetups.attendance.statuses.present })[0]).toBeDisabled();
  });

  it('marks attendance with PATCH inside the window', async () => {
    api.mockImplementation(async (_url: string, init?: { method?: string }) =>
      (init?.method === 'PATCH' ? ok({ userId: 'p1', guestId: null, attendanceStatus: 'present' }) : page([participant])) as never
    );
    const during = new Date('2026-12-05T08:40:00.000Z');
    render(<RollCall meetup={{ ...managed, guests: [{ id: 'g1', name: 'Gina', attendanceStatus: 'signed_up', addedBy: 'p1', createdAt: NOW.toISOString() }] }} now={during} />, {
      wrapper,
    });
    await screen.findByText('Pablo Pace');
    const [present] = screen.getAllByRole('button', { name: es.meetups.attendance.statuses.present });
    fireEvent.click(present!);
    await waitFor(() =>
      expect(writes()[0]).toEqual([`/api/private/meetups/${MEETUP_ID}/attendance`, { method: 'PATCH', json: { userId: 'p1', status: 'present' } }])
    );
    expect(present).toHaveAttribute('aria-pressed', 'true');
    expect(screen.getByText('Gina')).toBeInTheDocument();
  });
});

describe('edit form', () => {
  it('shows group and sport read-only and PATCHes only the changed fields', async () => {
    const editable = meetup({
      isOrganizer: true,
      permissions: { canEdit: true, canCancel: true, canReactivate: false, canManageAttendance: false, canJoin: false, canComment: true },
    });
    api.mockImplementation(async (_url: string, init?: { method?: string }) => (init?.method === 'PATCH' ? ok(editable) : page([])) as never);
    render(<EditMeetupForm meetup={editable} now={NOW} />, { wrapper });
    expect(screen.getAllByText(es.meetups.form.readOnly).length).toBe(2);
    fireEvent.change(screen.getByLabelText(es.meetups.form.title), { target: { value: 'Rodaje largo' } });
    fireEvent.click(screen.getByRole('button', { name: es.meetups.edit.save }));
    await waitFor(() =>
      expect(writes()[0]).toEqual([`/api/private/meetups/${MEETUP_ID}`, { method: 'PATCH', json: { title: 'Rodaje largo' } }])
    );
    await waitFor(() => expect(nav.replace).toHaveBeenCalledWith(`/es/private/meetups/${MEETUP_ID}`));
  });
});
