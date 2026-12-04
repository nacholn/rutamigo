import { beforeEach, describe, expect, it, vi } from 'vitest';
import { POST as importChats } from '@/app/api/webadmin/chats/import/route';
import { POST as importMeetups } from '@/app/api/webadmin/meetups/import/route';
import { syncMeetupChatMembers } from '@/lib/chat-membership';
import { query } from '@/lib/db';
import { createMeetupInTx } from '@/lib/meetup-lifecycle';
import { makeRequest, noParams, USER_ID } from '../../helpers';

const { passThrough } = vi.hoisted(() => ({
  passThrough:
    (handler: (req: unknown, ctx: { params: Record<string, string> }) => unknown) =>
    async (req: unknown, ctx?: { params?: Promise<Record<string, string>> }) =>
      handler(req, { params: (await ctx?.params) ?? {} }),
}));
vi.mock('@/lib/db', () => {
  const query = vi.fn();
  return { query, withTransaction: vi.fn((fn: (client: unknown) => unknown) => fn({ query })) };
});
vi.mock('@/lib/middleware/withAdmin', () => ({ withAdmin: passThrough }));
vi.mock('@/lib/chat-membership', () => ({ syncMeetupChatMembers: vi.fn().mockResolvedValue([]) }));
vi.mock('@/lib/meetup-lifecycle', () => ({ createMeetupInTx: vi.fn() }));

const mockedQuery = vi.mocked(query);
const MEETUP_ID = 'dddddddd-dddd-4ddd-8ddd-dddddddddddd';
const GROUP_ID = 'cccccccc-cccc-4ccc-8ccc-cccccccccccc';
const ROUTE_ID = 'ffffffff-ffff-4fff-8fff-ffffffffffff';
const CONV_ID = '99999999-9999-4999-8999-999999999999';
const ID = (n: number) => `0000000${n}-0000-4000-8000-000000000000`;
const rows = (r: unknown[]) => ({ rows: r, rowCount: r.length }) as never;

let sqls: { sql: string; params: unknown[] }[] = [];
let people: Record<string, string> = {};
let state: {
  takenMeetups: string[];
  groups: string[];
  routes: string[];
  cap: number;
  visibility: 'public' | 'private';
  groupMembers: string[];
  closes: boolean;
  conversation: string | null;
  chatMembers: string[];
  imported: boolean;
  newer: boolean;
};
let nextMessageId = 100;

function db() {
  mockedQuery.mockImplementation((async (sql: string, params: unknown[] = []) => {
    sqls.push({ sql, params });
    if (sql.includes('import:users-by-email')) {
      return rows((params[0] as string[]).filter((e) => people[e]).map((e) => ({ email: e, user_id: people[e] })));
    }
    if (sql.includes('import:groups-by-slug')) {
      return rows((params[0] as string[]).filter((s) => state.groups.includes(s)).map((slug) => ({ id: GROUP_ID, slug })));
    }
    if (sql.includes('import:meetup-exists')) return rows(state.takenMeetups.includes(params[0] as string) ? [{}] : []);
    if (sql.includes('import:meetup-route')) return rows(state.routes.includes(params[1] as string) ? [{ id: ROUTE_ID }] : []);
    if (sql.includes('import:meetup-visibility')) return rows([{ visibility: state.visibility }]);
    if (sql.includes('import:meetup-group-members')) {
      return rows((params[1] as string[]).filter((id) => state.groupMembers.includes(id)).map((user_id) => ({ user_id })));
    }
    if (sql.includes('import:meetup-cap')) return rows([{ max_participants: state.cap }]);
    if (sql.includes('import:meetup-close')) return rows(state.closes ? [{}] : []);
    if (sql.includes('import:chat-group') || sql.includes('import:chat-meetup')) {
      return rows(state.conversation ? [{ id: state.conversation }] : []);
    }
    if (sql.includes('import:chat-members')) return rows(state.chatMembers.map((user_id) => ({ user_id })));
    if (sql.includes('import:chat-exists')) return rows(state.imported ? [{}] : []);
    if (sql.includes('import:chat-newer')) return rows(state.newer ? [{}] : []);
    if (sql.includes('import:chat-message')) return rows([{ id: String(nextMessageId++) }]);
    return rows([]);
  }) as never);
}

const req = (path: string, body: unknown) => makeRequest(path, { method: 'POST', body, userId: USER_ID });
const postMeetups = (body: unknown) => importMeetups(req('/api/webadmin/meetups/import', body), noParams);
const postChats = (body: unknown) => importChats(req('/api/webadmin/chats/import', body), noParams);
const bundle = (items: unknown[], dryRun?: boolean) => ({ version: 1, items, ...(dryRun === undefined ? {} : { dryRun }) });
const items = async (res: Response) => ((await res.json()) as { data: { items: Record<string, unknown>[] } }).data.items;
const sqlOf = (tag: string) => sqls.filter((s) => s.sql.includes(tag));

const JOSE = 'rutaamigojose@yopmail.com';
const ANA = 'rutaamigoana@yopmail.com';
const RAUL = 'rutaamigoraul@yopmail.com';
const SARA = 'rutaamigosara@yopmail.com';

beforeEach(() => {
  vi.clearAllMocks();
  sqls = [];
  nextMessageId = 100;
  people = { [JOSE]: ID(1), [ANA]: ID(2), [RAUL]: ID(3), [SARA]: ID(4) };
  state = {
    takenMeetups: [],
    groups: ['runners-madrid-rio'],
    routes: ['Vuelta al Retiro'],
    cap: 49,
    visibility: 'public',
    groupMembers: [ID(1), ID(2), ID(3), ID(4)],
    closes: false,
    conversation: CONV_ID,
    chatMembers: [ID(1), ID(2), ID(3)],
    imported: false,
    newer: false,
  };
  db();
  vi.spyOn(console, 'error').mockImplementation(() => undefined);
  vi.mocked(createMeetupInTx).mockResolvedValue({ ok: true, id: MEETUP_ID, slug: 'rodaje-retiro' });
});

// ── Meetups ────────────────────────────────────────────────────────────────────

const meetup = (overrides: Record<string, unknown> = {}) => ({
  slug: 'rodaje-retiro',
  sport: 'running',
  title: 'Rodaje por el Retiro',
  startsAt: '2027-01-10T09:00:00+01:00',
  municipalityId: '28079',
  distanceKm: 8,
  creatorEmail: JOSE,
  group: 'runners-madrid-rio',
  route: { creatorEmail: ANA, title: 'Vuelta al Retiro' },
  participants: [ANA, RAUL],
  ...overrides,
});

describe('POST /api/webadmin/meetups/import', () => {
  it('rejects a file that is not an import and unknown keys', async () => {
    expect((await postMeetups({ version: 2, items: [meetup()] })).status).toBe(400);
    expect((await postMeetups({ ...bundle([meetup()]), extra: 1 })).status).toBe(400);
    expect((await postMeetups({ ...bundle([meetup()]), dryRun: 'yes' })).status).toBe(400);
  });

  it('dry run: valid, existing slug, missing group / route / person and invalid rows, creating nothing', async () => {
    state.takenMeetups = ['ya-existe'];
    const res = await postMeetups(
      bundle(
        [
          meetup(),
          meetup({ slug: 'ya-existe' }),
          meetup({ slug: 'sin-grupo', group: 'no-existe' }),
          meetup({ slug: 'sin-ruta', route: { creatorEmail: ANA, title: 'Otra' } }),
          meetup({ slug: 'sin-persona', participants: ['rutaamigonadie@yopmail.com'] }),
          meetup({ slug: 'Mal Slug' }),
          meetup({ slug: 'otro', creatorEmail: 'jose@gmail.com' }),
          meetup({ slug: 'repite', participants: [JOSE] }),
          meetup({ slug: 'sin-distancia', distanceKm: undefined }),
          meetup({ slug: 'clave', color: 'rojo' }),
        ],
        true
      )
    );
    expect(res.status).toBe(200);
    expect(await items(res)).toEqual([
      expect.objectContaining({ index: 0, key: 'rodaje-retiro', status: 'valid' }),
      expect.objectContaining({ status: 'skipped', reason: 'exists' }),
      expect.objectContaining({ status: 'failed', reason: 'ref', field: 'group' }),
      expect.objectContaining({ status: 'failed', reason: 'ref', field: 'route' }),
      expect.objectContaining({ status: 'failed', reason: 'ref', field: 'participants.0' }),
      expect.objectContaining({ status: 'failed', reason: 'invalid', field: 'slug' }),
      expect.objectContaining({ status: 'failed', reason: 'invalid', field: 'creatorEmail' }),
      expect.objectContaining({ status: 'failed', reason: 'invalid', field: 'participants.0' }),
      expect.objectContaining({ status: 'failed', reason: 'invalid', field: 'distanceKm' }),
      expect.objectContaining({ status: 'failed', reason: 'invalid', field: 'color' }),
    ]);
    expect(createMeetupInTx).not.toHaveBeenCalled();
  });

  it('accepts a past date (imported finished) but not one beyond a year ahead', async () => {
    const res = await postMeetups(
      bundle([meetup({ startsAt: '2020-01-10T09:00:00+01:00' }), meetup({ slug: 'lejos', startsAt: '2099-01-10T09:00:00+01:00' })], true)
    );
    expect(await items(res)).toEqual([
      expect.objectContaining({ status: 'valid' }),
      expect.objectContaining({ status: 'failed', reason: 'invalid', field: 'startsAt' }),
    ]);
  });

  it('creates it with the fixed slug, group and route, and signs people up in order (waitlist past the cap)', async () => {
    state.cap = 2;
    const res = await postMeetups(bundle([meetup()]));
    expect(await items(res)).toEqual([expect.objectContaining({ status: 'created', id: MEETUP_ID })]);
    const [, creator, payload, options] = vi.mocked(createMeetupInTx).mock.calls[0];
    expect(creator).toBe(ID(1));
    expect(payload).toMatchObject({ groupId: GROUP_ID, routeId: ROUTE_ID, title: 'Rodaje por el Retiro', sport: 'running' });
    expect(options).toEqual({ slug: 'rodaje-retiro' });
    expect(sqlOf('import:meetup-participant').map((s) => s.params)).toEqual([
      [MEETUP_ID, ID(2), 'signed_up'],
      [MEETUP_ID, ID(3), 'waitlisted'],
    ]);
    expect(syncMeetupChatMembers).toHaveBeenCalledWith(expect.anything(), [MEETUP_ID], [ID(2), ID(3)]);
    expect(sqlOf('import:meetup-close')).toHaveLength(1);
    expect(sqlOf('import:meetup-attended')).toHaveLength(0);
  });

  it('closes a meetup that is already over and marks who was signed up as attended', async () => {
    state.closes = true;
    await postMeetups(bundle([meetup({ startsAt: '2026-11-08T09:30:00+01:00' })]));
    expect(sqlOf('import:meetup-close')[0].sql).toContain("status = 'finished'");
    expect(sqlOf('import:meetup-attended')[0].sql).toContain("attendance_status = 'completed'");
  });

  it('turns the create checks into rows: a field, or an organiser who is not a member', async () => {
    vi.mocked(createMeetupInTx)
      .mockResolvedValueOnce({ ok: false, status: 400, error: 'Invalid meetup data', details: { field: 'sport', code: 'not_in_group' } })
      .mockResolvedValueOnce({ ok: false, status: 403, error: 'Not allowed', details: { reason: 'group_membership_required' } });
    const res = await postMeetups(bundle([meetup(), meetup({ slug: 'otra' })]));
    expect(await items(res)).toEqual([
      expect.objectContaining({ status: 'failed', reason: 'invalid', field: 'sport' }),
      expect.objectContaining({ status: 'failed', reason: 'ref', field: 'creatorEmail' }),
    ]);
  });

  it('refuses people outside a private group', async () => {
    state.visibility = 'private';
    state.groupMembers = [ID(1), ID(2)];
    const res = await postMeetups(bundle([meetup()]));
    expect(await items(res)).toEqual([expect.objectContaining({ status: 'failed', reason: 'ref', field: 'participants.1' })]);
    expect(sqlOf('import:meetup-participant')).toHaveLength(0);
  });

  it('a slug created meanwhile is skipped', async () => {
    vi.mocked(createMeetupInTx).mockRejectedValueOnce(Object.assign(new Error('dup'), { code: '23505' }));
    expect(await items(await postMeetups(bundle([meetup()])))).toEqual([expect.objectContaining({ status: 'skipped', reason: 'exists' })]);
  });
});

// ── Chats ──────────────────────────────────────────────────────────────────────

const thread = (overrides: Record<string, unknown> = {}) => ({
  group: 'runners-madrid-rio',
  messages: [
    { from: JOSE, sentAt: '2026-11-02T08:15:00+01:00', body: '¡Bienvenidos!' },
    { from: ANA, sentAt: '2026-11-02T08:40:00+01:00', body: 'Gracias, José.', replyTo: 0 },
    { from: RAUL, sentAt: '2026-11-03T10:00:00+01:00', body: '¿Domingo?' },
  ],
  ...overrides,
});

describe('POST /api/webadmin/chats/import', () => {
  it('validates each thread: one target, sender, date order, body and replies', async () => {
    const msg = (o: Record<string, unknown>) => ({ from: JOSE, sentAt: '2026-11-02T08:15:00+01:00', body: 'Hola', ...o });
    const res = await postChats(
      bundle(
        [
          thread({ meetup: 'una-cita' }),
          { meetup: 'una-cita', messages: [msg({ from: 'jose@gmail.com' })] },
          { meetup: 'otra', messages: [msg({}), msg({ sentAt: '2026-11-01T08:00:00+01:00' })] },
          { meetup: 'tercera', messages: [msg({ sentAt: '2026-11-02 08:15' })] },
          { meetup: 'cuarta', messages: [msg({ body: '   ' })] },
          { meetup: 'quinta', messages: [msg({ replyTo: 0 })] },
          { meetup: 'sexta', messages: [] },
          { meetup: 'septima', messages: [msg({ sentAt: '2099-01-01T08:00:00+01:00' })] },
        ],
        true
      )
    );
    expect(await items(res)).toEqual([
      expect.objectContaining({ status: 'failed', reason: 'invalid', field: 'group' }),
      expect.objectContaining({ status: 'failed', reason: 'invalid', field: 'messages.0.from' }),
      expect.objectContaining({ status: 'failed', reason: 'invalid', field: 'messages.1.sentAt' }),
      expect.objectContaining({ status: 'failed', reason: 'invalid', field: 'messages.0.sentAt' }),
      expect.objectContaining({ status: 'failed', reason: 'invalid', field: 'messages.0.body' }),
      expect.objectContaining({ status: 'failed', reason: 'invalid', field: 'messages.0.replyTo' }),
      expect.objectContaining({ status: 'failed', reason: 'invalid', field: 'messages' }),
      expect.objectContaining({ status: 'failed', reason: 'invalid', field: 'messages.0.sentAt' }),
    ]);
  });

  it('dry run: valid, missing chat, sender outside the chat, already imported and newer history', async () => {
    const res = await postChats(bundle([thread()], true));
    expect(await items(res)).toEqual([expect.objectContaining({ key: 'group:runners-madrid-rio', status: 'valid' })]);

    state.chatMembers = [ID(1), ID(2)];
    expect(await items(await postChats(bundle([thread()], true)))).toEqual([
      expect.objectContaining({ status: 'failed', reason: 'ref', field: 'messages.2.from' }),
    ]);
    state.conversation = null;
    expect(await items(await postChats(bundle([thread()], true)))).toEqual([
      expect.objectContaining({ status: 'failed', reason: 'ref', field: 'group' }),
    ]);
    state.conversation = CONV_ID;
    state.chatMembers = [ID(1), ID(2), ID(3)];
    state.newer = true;
    expect(await items(await postChats(bundle([thread()], true)))).toEqual([
      expect.objectContaining({ status: 'failed', reason: 'invalid', field: 'messages.0.sentAt' }),
    ]);
    state.imported = true;
    expect(await items(await postChats(bundle([thread()], true)))).toEqual([
      expect.objectContaining({ status: 'skipped', reason: 'exists' }),
    ]);
    expect(sqlOf('import:chat-message')).toHaveLength(0);
  });

  it('writes the history in order with its dates and replies, then moves the last message and the read marks', async () => {
    const res = await postChats(bundle([thread()]));
    expect(await items(res)).toEqual([expect.objectContaining({ status: 'created', id: CONV_ID })]);
    expect(sqlOf('import:chat-lock')).toHaveLength(1);
    expect(sqlOf('import:chat-system-redate')[0].params).toEqual([CONV_ID, '2026-11-02T07:15:00.000Z']);
    expect(sqlOf('import:chat-message').map((s) => s.params)).toEqual([
      [CONV_ID, ID(1), '¡Bienvenidos!', null, '2026-11-02T07:15:00.000Z'],
      [CONV_ID, ID(2), 'Gracias, José.', '100', '2026-11-02T07:40:00.000Z'],
      [CONV_ID, ID(3), '¿Domingo?', null, '2026-11-03T09:00:00.000Z'],
    ]);
    expect(sqlOf('import:chat-last')[0].params).toEqual([CONV_ID, '102', '2026-11-03T09:00:00.000Z']);
    expect(sqlOf('import:chat-read')[0].params).toEqual([CONV_ID, '102', '2026-11-03T09:00:00.000Z']);
  });

  it('finds a meetup chat by the meetup slug', async () => {
    await postChats(bundle([thread({ group: undefined, meetup: 'rodaje-retiro' })]));
    expect(sqlOf('import:chat-meetup')[0].params).toEqual(['rodaje-retiro']);
    expect(sqlOf('import:chat-group')).toHaveLength(0);
  });
});
