import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { query, withTransaction } from '@/lib/db';
import { GET as LIST } from '@/app/api/webadmin/meetups/route';
import { DELETE, GET as DETAIL, PATCH } from '@/app/api/webadmin/meetups/[id]/route';
import { POST as CANCEL } from '@/app/api/webadmin/meetups/[id]/cancel/route';
import { POST as REACTIVATE } from '@/app/api/webadmin/meetups/[id]/reactivate/route';
import {
  authHeaders,
  fakeDb,
  makeRequest,
  noParams,
  notificationInserts,
  OTHER_USER_ID,
  routeParams,
  THIRD_USER_ID,
  USER_ID,
} from '../../helpers';
import { addParticipant, baseGroup, detailRow, M_GROUP_ID, MEETUP_ID, meetupHandler, newMeetupWorld, NOW, type MWorld } from '../../meetup-fakes';

vi.mock('@/lib/db', () => ({ query: vi.fn(), withTransaction: vi.fn() }));
vi.mock('@/lib/local-images', () => ({ deleteLocalImagesQuietly: vi.fn() }));

const getUser = vi.fn();
vi.mock('@/lib/supabase-admin', () => ({
  getSupabaseAdmin: () => ({ auth: { getUser } }),
}));

const mockedQuery = vi.mocked(query);
const mockedTransaction = vi.mocked(withTransaction);
const client = { query: vi.fn() };

/** THIRD_USER_ID is the platform admin: not the organiser, not in the (private) group. */
const ADMIN = THIRD_USER_ID;
let world: MWorld;
let isAdmin: boolean;

const allCalls = () => [...mockedQuery.mock.calls, ...client.query.mock.calls] as [string, unknown[]][];
const callsWith = (fragment: string) => allCalls().filter(([sql]) => String(sql).includes(fragment));
const notifications = () => notificationInserts(allCalls()).map((p) => ({ userId: p[0], type: p[1], actorId: p[2] }));

const req = (url: string, method = 'GET', body?: unknown, auth = true) =>
  makeRequest(url, { method, body, headers: auth ? authHeaders : { 'content-type': 'application/json' } });
const mp = () => routeParams({ id: MEETUP_ID });
// `any` on purpose: test bodies are asserted loosely with toMatchObject.
const json = async (res: Response) => (await res.json()) as { success: boolean; data: any; details?: any };

beforeEach(() => {
  vi.clearAllMocks();
  vi.useFakeTimers({ toFake: ['Date'] });
  vi.setSystemTime(NOW);
  vi.spyOn(console, 'error').mockImplementation(() => {});
  getUser.mockResolvedValue({ data: { user: { id: ADMIN } }, error: null });
  isAdmin = true;
  world = newMeetupWorld();
  // A private meetup of a private group the admin does not belong to.
  world.group = baseGroup({ visibility: 'private' });
  Object.assign(world.meetup!, { group_id: M_GROUP_ID, visibility: 'private' });
  addParticipant(world, OTHER_USER_ID);
  const meetups = meetupHandler(world);
  const dispatch = (sql: string, params: unknown[]) => {
    if (sql.startsWith('SELECT is_admin')) return { rows: [{ is_admin: isAdmin, is_active: true }] };
    if (sql.includes('/* admin-meetup:list */')) return { rows: world.meetup ? [{ ...detailRow(world), total: '1' }] : [] };
    if (sql.includes('/* admin-meetup:detail */')) {
      return { rows: world.meetup && world.meetup.id === params[0] ? [detailRow(world)] : [] };
    }
    if (sql.includes('/* admin-meetup:images */')) return { rows: [{ image_path_base: 'meetups/a/1' }] };
    if (sql.includes('/* admin-meetup:delete */')) {
      world.meetup = null;
      return { rowCount: 1 };
    }
    return meetups(sql, params);
  };
  mockedQuery.mockImplementation(fakeDb(dispatch));
  client.query.mockImplementation(fakeDb(dispatch));
  mockedTransaction.mockImplementation(async (fn) => fn(client as never));
});

afterEach(() => {
  vi.useRealTimers();
});

describe('auth', () => {
  it('401 without a token and 403 for non-admins, without touching meetups', async () => {
    const anon = await Promise.all([
      LIST(req('/x', 'GET', undefined, false), noParams),
      DETAIL(req('/x', 'GET', undefined, false), mp()),
      PATCH(req('/x', 'PATCH', {}, false), mp()),
      DELETE(req('/x', 'DELETE', undefined, false), mp()),
      CANCEL(req('/x', 'POST', { reason: 'Lluvia' }, false), mp()),
      REACTIVATE(req('/x', 'POST', undefined, false), mp()),
    ]);
    expect(anon.map((r) => r.status)).toEqual(anon.map(() => 401));

    isAdmin = false;
    const denied = await Promise.all([LIST(req('/x'), noParams), PATCH(req('/x', 'PATCH', { title: 'Nuevo' }), mp())]);
    expect(denied.map((r) => r.status)).toEqual([403, 403]);
    expect(callsWith('admin-meetup:')).toHaveLength(0);
    expect(mockedTransaction).not.toHaveBeenCalled();
  });
});

describe('list', () => {
  it('returns every meetup with the filters as parameters', async () => {
    const res = await LIST(req('/api/webadmin/meetups?search=trail&sport=trail&status=scheduled&when=past'), noParams);
    expect(res.status).toBe(200);
    const body = await json(res);
    expect(body.data).toMatchObject({ total: 1, limit: 25, offset: 0 });
    expect(body.data.items[0]).toMatchObject({ id: MEETUP_ID, visibility: 'private', createdBy: { userId: USER_ID, name: 'Ana' } });
    const [sql, params] = callsWith('admin-meetup:list')[0]!;
    expect(params).toEqual(['%trail%', 'trail', 'scheduled', 25, 0]);
    expect(sql).toContain('m.starts_at < NOW()');
  });

  it('rejects unknown filters', async () => {
    for (const q of ['sport=golf', 'status=nope', 'when=tomorrow']) {
      const res = await LIST(req(`/api/webadmin/meetups?${q}`), noParams);
      expect(res.status).toBe(400);
    }
  });
});

describe('detail', () => {
  it('reads any meetup and 404s a missing one', async () => {
    const res = await DETAIL(req('/x'), mp());
    expect(res.status).toBe(200);
    expect((await json(res)).data).toMatchObject({ id: MEETUP_ID, meetingPointName: 'Praza de España', maxParticipants: 10 });

    world.meetup = null;
    expect((await DETAIL(req('/x'), mp())).status).toBe(404);
    expect((await DETAIL(req('/x'), routeParams({ id: 'nope' }))).status).toBe(400);
  });
});

describe('edit', () => {
  it('edits a meetup the admin does not manage and notifies on a date change', async () => {
    const res = await PATCH(req('/x', 'PATCH', { title: 'Trail del domingo', startsAt: '2026-12-06T08:30:00Z' }), mp());
    expect(res.status).toBe(200);
    expect(world.meetup!.title).toBe('Trail del domingo');
    const sent = notifications().filter((n) => n.type === 'meetup_updated');
    expect(sent.map((n) => n.userId).sort()).toEqual([USER_ID, OTHER_USER_ID].sort());
    expect(sent[0]!.actorId).toBe(ADMIN);
  });

  it('keeps the organiser rules: validation and only while scheduled', async () => {
    const bad = await PATCH(req('/x', 'PATCH', { title: 'x' }), mp());
    expect(bad.status).toBe(400);
    expect((await json(bad)).details).toMatchObject({ field: 'title' });

    world.meetup!.status = 'finished';
    const locked = await PATCH(req('/x', 'PATCH', { title: 'Otro título' }), mp());
    expect(locked.status).toBe(409);
  });
});

describe('cancel and reactivate', () => {
  it('cancels with a reason, notifying everyone in it, then puts it back on', async () => {
    const res = await CANCEL(req('/x', 'POST', { reason: 'Alerta por temporal' }), mp());
    expect(res.status).toBe(200);
    expect(world.meetup).toMatchObject({ status: 'cancelled', cancelled_by: ADMIN, cancellation_reason: 'Alerta por temporal' });
    expect(notifications().filter((n) => n.type === 'meetup_cancelled')).toHaveLength(2);

    const back = await REACTIVATE(req('/x', 'POST'), mp());
    expect(back.status).toBe(200);
    expect(world.meetup!.status).toBe('scheduled');
    expect(notifications().filter((n) => n.type === 'meetup_reactivated')).toHaveLength(2);
  });

  it('requires a reason', async () => {
    const res = await CANCEL(req('/x', 'POST', { reason: '' }), mp());
    expect(res.status).toBe(400);
    expect((await json(res)).details).toMatchObject({ field: 'reason', code: 'required' });
  });
});

describe('delete', () => {
  it('hard deletes, removes the photos and tells the people of an upcoming meetup', async () => {
    const { deleteLocalImagesQuietly } = await import('@/lib/local-images');
    const res = await DELETE(req('/x', 'DELETE'), mp());
    expect(res.status).toBe(200);
    expect((await json(res)).data).toEqual({ id: MEETUP_ID, deleted: true });
    expect(world.meetup).toBeNull();
    expect(deleteLocalImagesQuietly).toHaveBeenCalledWith(['meetups/a/1']);
    expect(notifications().filter((n) => n.type === 'meetup_cancelled')).toHaveLength(2);
  });

  it('notifies nobody for a finished meetup and 404s a missing one', async () => {
    world.meetup!.status = 'finished';
    expect((await DELETE(req('/x', 'DELETE'), mp())).status).toBe(200);
    expect(notifications()).toHaveLength(0);
    expect((await DELETE(req('/x', 'DELETE'), mp())).status).toBe(404);
  });
});
