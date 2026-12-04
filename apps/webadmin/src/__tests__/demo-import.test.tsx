import { fireEvent, render, screen, waitFor } from '@testing-library/react';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import type { DemoImportResult } from '@rutamigo/config';
import ImportGroupsPage from '@/app/groups/import/page';
import ImportMeetupsPage from '@/app/groups/import-meetups/page';
import ImportMessagesPage from '@/app/groups/import-messages/page';
import ImportRoutesPage from '@/app/routes/import/page';
import ImportUsersPage from '@/app/users/import/page';
import { demoImportErrorMessage, demoImportReason, parseDemoImportFile } from '@/lib/demo-import';
import { calls, expectOnlyWebadminCalls, fail, mockFetch, ok, route, signIn } from './group-fixtures';

vi.mock('next/navigation', () => ({
  useRouter: () => ({ push: vi.fn(), replace: vi.fn(), back: vi.fn(), refresh: vi.fn(), prefetch: vi.fn() }),
  usePathname: () => '/users/import',
}));

const users = {
  version: 1,
  items: [
    { email: 'rutaamigojose@yopmail.com', name: 'José Martín', municipalityId: '28079', sports: [{ sport: 'running', level: 'intermediate', disciplines: [] }] },
    { email: 'rutaamigoana@yopmail.com', name: 'Ana Sánchez', municipalityId: '28079', sports: [{ sport: 'trail', level: 'beginner', disciplines: [] }] },
  ],
};

const report = (dryRun: boolean): DemoImportResult => ({
  dryRun,
  items: [
    { index: 0, key: 'rutaamigojose@yopmail.com', title: 'José Martín', status: dryRun ? 'valid' : 'created' },
    { index: 1, key: 'rutaamigoana@yopmail.com', title: 'Ana Sánchez', status: 'skipped', reason: 'exists' },
  ],
});

const choose = (content: string, name = 'users-madrid.json') =>
  fireEvent.change(screen.getByTestId('import-file'), { target: { files: [new File([content], name, { type: 'application/json' })] } });

beforeEach(() => {
  vi.restoreAllMocks();
  signIn();
});

afterEach(() => {
  expectOnlyWebadminCalls();
});

describe('demo import helpers', () => {
  it('reads only files with the import format', () => {
    expect(parseDemoImportFile(JSON.stringify(users))).toMatchObject({ ok: true, bundle: { version: 1 } });
    expect(parseDemoImportFile('{nope')).toEqual({ ok: false, error: 'El fichero no es un JSON válido.' });
    expect(parseDemoImportFile(JSON.stringify({ version: 2, items: [{}] }))).toMatchObject({ ok: false });
    expect(parseDemoImportFile(JSON.stringify({ version: 1, items: [] }))).toMatchObject({ ok: false });
    expect(parseDemoImportFile(JSON.stringify({ version: 1, items: Array(101).fill({}) }))).toMatchObject({ ok: false });
  });

  it('explains every row and the disabled environment', () => {
    expect(demoImportReason({ index: 0, key: 'a', title: 'A', status: 'failed', reason: 'ref', field: 'ownerEmail' })).toMatch(/ownerEmail/);
    expect(demoImportReason({ index: 0, key: 'a', title: 'A', status: 'created', reason: 'image' })).toMatch(/sin foto/);
    expect(demoImportReason({ index: 0, key: 'a', title: 'A', status: 'created' })).toBeNull();
    expect(demoImportErrorMessage({ error: 'x', status: 403, details: { reason: 'disabled' } })).toMatch(/DEMO_IMPORT_ENABLED/);
  });
});

describe('ImportUsersPage', () => {
  it('warns it is PRE only, checks the file first and then imports it', async () => {
    const fetchMock = mockFetch(
      route('POST', /users\/import$/, (_url, init) => ok(report((JSON.parse(String(init?.body)) as { dryRun: boolean }).dryRun)))
    );
    render(<ImportUsersPage />);
    expect(screen.getByRole('note')).toHaveTextContent(/Solo PRE/);
    choose(JSON.stringify(users));

    expect(await screen.findByText('Comprobado: 1 de 2 se crearán.')).toBeInTheDocument();
    expect(screen.getAllByTestId('import-row')).toHaveLength(2);
    expect(screen.getByText('Ya existe')).toBeInTheDocument();

    fireEvent.click(screen.getByRole('button', { name: 'Importar 1 usuario' }));
    expect(await screen.findByText('Importado: 1 creados de 2.')).toBeInTheDocument();

    const sent = calls(fetchMock);
    expect(sent.map((c) => (c.body as { dryRun: boolean }).dryRun)).toEqual([true, false]);
    expect(sent[0]).toMatchObject({ url: '/api/webadmin/users/import', body: { version: 1, items: users.items } });
  });

  it('does not call the backend with a file that is not an import', async () => {
    const fetchMock = mockFetch();
    render(<ImportUsersPage />);
    choose('[1,2]', 'otra.json');
    await waitFor(() => expect(screen.getByText('otra.json')).toBeInTheDocument());
    expect(fetchMock).not.toHaveBeenCalled();
  });

  it('shows no report when the environment refuses the import', async () => {
    mockFetch(route('POST', /users\/import$/, () => fail('Demo import is disabled in this environment', 403, { reason: 'disabled' })));
    render(<ImportUsersPage />);
    choose(JSON.stringify(users));
    await waitFor(() => expect(screen.queryByTestId('import-row')).not.toBeInTheDocument());
  });
});

describe('ImportGroupsPage / ImportRoutesPage', () => {
  it('post to their own endpoints', async () => {
    const fetchMock = mockFetch(route('POST', /(groups|routes)\/import$/, () => ok({ dryRun: true, items: [] })));
    const { unmount } = render(<ImportGroupsPage />);
    choose(JSON.stringify({ version: 1, items: [{ slug: 'a', name: 'A' }] }), 'groups.json');
    await waitFor(() => expect(fetchMock).toHaveBeenCalledTimes(1));
    unmount();
    render(<ImportRoutesPage />);
    choose(JSON.stringify({ version: 1, items: [{ title: 'Ruta' }] }), 'routes.json');
    await waitFor(() => expect(fetchMock).toHaveBeenCalledTimes(2));
    expect(calls(fetchMock).map((c) => c.url)).toEqual(['/api/webadmin/groups/import', '/api/webadmin/routes/import']);
  });
});

describe('ImportMeetupsPage / ImportMessagesPage', () => {
  it('check meetups and chats against their own endpoints and show one row each', async () => {
    const fetchMock = mockFetch(
      route('POST', /meetups\/import$/, () =>
        ok({ dryRun: true, items: [{ index: 0, key: 'rodaje-retiro', title: 'Rodaje por el Retiro', status: 'valid' }] })
      ),
      route('POST', /chats\/import$/, () =>
        ok({ dryRun: true, items: [{ index: 0, key: 'group:runners', title: 'runners', status: 'failed', reason: 'ref', field: 'messages.2.from' }] })
      )
    );
    const meetups = {
      version: 1,
      items: [{ slug: 'rodaje-retiro', sport: 'running', title: 'Rodaje por el Retiro', startsAt: '2027-01-10T09:00:00+01:00', municipalityId: '28079', creatorEmail: 'rutaamigojose@yopmail.com', group: 'runners', participants: ['rutaamigoana@yopmail.com'] }],
    };
    const { unmount } = render(<ImportMeetupsPage />);
    choose(JSON.stringify(meetups), 'meetups.json');
    expect(await screen.findByText('Rodaje por el Retiro')).toBeInTheDocument();
    expect(screen.getByText('runners')).toBeInTheDocument();
    expect(screen.getByText('2')).toBeInTheDocument();
    unmount();

    const chats = { version: 1, items: [{ group: 'runners', messages: [{ from: 'rutaamigojose@yopmail.com', sentAt: '2026-11-02T08:15:00+01:00', body: 'Hola' }] }] };
    render(<ImportMessagesPage />);
    choose(JSON.stringify(chats), 'messages.json');
    expect(await screen.findByText(/messages\.2\.from/)).toBeInTheDocument();
    expect(screen.getByText('Grupo')).toBeInTheDocument();
    expect(calls(fetchMock).map((c) => c.url)).toEqual(['/api/webadmin/meetups/import', '/api/webadmin/chats/import']);
  });
});
