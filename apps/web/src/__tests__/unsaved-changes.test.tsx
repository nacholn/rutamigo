import { useState } from 'react';
import Link from 'next/link';
import { act, fireEvent, render, screen, waitFor } from '@testing-library/react';
import { NextIntlClientProvider } from 'next-intl';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import es from '@/messages/es.json';
import { SENTINEL_KEY, UnsavedChangesProvider, guardedLinkTarget } from '@/contexts/UnsavedChangesContext';
import { useGuardedRouter } from '@/hooks/useGuardedRouter';
import { useUnsavedChanges } from '@/hooks/useUnsavedChanges';
import { formSnapshot } from '@/lib/formSnapshot';

const router = vi.hoisted(() => ({
  push: vi.fn(),
  replace: vi.fn(),
  back: vi.fn(),
  forward: vi.fn(),
  refresh: vi.fn(),
  prefetch: vi.fn(),
}));

vi.mock('next/navigation', () => ({
  usePathname: () => '/es/private/profile',
  useRouter: () => router,
}));

const LEAVE = 'Salir sin guardar';
const STAY = 'Seguir editando';
const TITLE = '¿Salir sin guardar?';

/** A form that is dirty when the name differs from the saved one. */
function Form() {
  const [name, setName] = useState('Ana');
  useUnsavedChanges(formSnapshot({ name }) !== formSnapshot({ name: 'Ana' }));
  const guarded = useGuardedRouter();
  return (
    <div>
      <label htmlFor="name">Nombre</label>
      <input id="name" value={name} onChange={(e) => setName(e.target.value)} />
      <Link href="/es/private/groups">Grupos</Link>
      <a href="/es/private/groups" target="_blank">Nueva pestaña</a>
      <button type="button" onClick={() => guarded.push('/es/private/chat')}>
        Ir al chat
      </button>
    </div>
  );
}

function renderForm() {
  return render(
    <NextIntlClientProvider locale="es" messages={es}>
      <UnsavedChangesProvider>
        <Form />
      </UnsavedChangesProvider>
    </NextIntlClientProvider>
  );
}

/** Records clicks that reached the document unguarded (and stops happy-dom from navigating). */
let followed: string[] = [];
const recordFollowed = (event: MouseEvent) => {
  const anchor = (event.target as Element | null)?.closest('a');
  if (!anchor) return;
  if (!event.defaultPrevented) followed.push(anchor.getAttribute('href') ?? '');
  event.preventDefault();
};

const makeDirty = () => fireEvent.change(screen.getByLabelText('Nombre'), { target: { value: 'Ana María' } });

beforeEach(() => {
  followed = [];
  // Every test starts on a plain entry (earlier tests leave a sentinel as the current one).
  window.history.replaceState(null, '', '/es/private/profile');
  Object.values(router).forEach((fn) => fn.mockReset());
  document.addEventListener('click', recordFollowed);
});

afterEach(() => {
  document.removeEventListener('click', recordFollowed);
});

describe('unsaved changes guard', () => {
  it('lets links through when nothing is dirty', () => {
    renderForm();
    fireEvent.click(screen.getByRole('link', { name: 'Grupos' }));
    expect(followed).toEqual(['/es/private/groups']);
    expect(screen.queryByText(TITLE)).not.toBeInTheDocument();
  });

  it('blocks an in-app link while dirty and navigates on "leave"', async () => {
    renderForm();
    makeDirty();
    fireEvent.click(screen.getByRole('link', { name: 'Grupos' }));

    expect(followed).toEqual([]);
    expect(await screen.findByText(TITLE)).toBeInTheDocument();
    fireEvent.click(screen.getByRole('button', { name: LEAVE }));

    // The sentinel entry is current, so the navigation replaces it (one history entry per page).
    expect(router.replace).toHaveBeenCalledWith('/es/private/groups', undefined);
    await waitFor(() => expect(screen.queryByText(TITLE)).not.toBeInTheDocument());
  });

  it('stays on the page on "stay"', async () => {
    renderForm();
    makeDirty();
    fireEvent.click(screen.getByRole('link', { name: 'Grupos' }));
    fireEvent.click(await screen.findByRole('button', { name: STAY }));

    expect(router.push).not.toHaveBeenCalled();
    expect(router.replace).not.toHaveBeenCalled();
    await waitFor(() => expect(screen.queryByText(TITLE)).not.toBeInTheDocument());
    expect(screen.getByLabelText('Nombre')).toHaveValue('Ana María');
  });

  it('does not step in for new-tab links', () => {
    renderForm();
    makeDirty();
    fireEvent.click(screen.getByRole('link', { name: 'Nueva pestaña' }));
    expect(screen.queryByText(TITLE)).not.toBeInTheDocument();
  });

  it('guards programmatic navigation through useGuardedRouter', async () => {
    renderForm();
    fireEvent.click(screen.getByRole('button', { name: 'Ir al chat' }));
    expect(router.push).toHaveBeenCalledWith('/es/private/chat', undefined);

    router.push.mockReset();
    makeDirty();
    fireEvent.click(screen.getByRole('button', { name: 'Ir al chat' }));
    expect(router.push).not.toHaveBeenCalled();
    fireEvent.click(await screen.findByRole('button', { name: LEAVE }));
    expect(router.replace).toHaveBeenCalledWith('/es/private/chat', undefined);
  });

  it('traps the browser back button with a sentinel entry', async () => {
    const pushState = vi.spyOn(window.history, 'pushState');
    renderForm();
    makeDirty();
    expect(pushState).toHaveBeenCalledTimes(1);
    expect(pushState.mock.calls[0]?.[0]).toMatchObject({ [SENTINEL_KEY]: true });

    // Back: the sentinel is popped.
    act(() => {
      window.dispatchEvent(new PopStateEvent('popstate', { state: null }));
    });
    fireEvent.click(await screen.findByRole('button', { name: STAY }));
    // Staying puts the sentinel back.
    expect(pushState).toHaveBeenCalledTimes(2);
    expect(router.back).not.toHaveBeenCalled();

    act(() => {
      window.dispatchEvent(new PopStateEvent('popstate', { state: null }));
    });
    fireEvent.click(await screen.findByRole('button', { name: LEAVE }));
    expect(router.back).toHaveBeenCalledTimes(1);
    pushState.mockRestore();
  });

  it('does not stack sentinels when the current entry already is one (reload)', () => {
    window.history.replaceState({ [SENTINEL_KEY]: true }, '', '/es/private/profile');
    const pushState = vi.spyOn(window.history, 'pushState');
    renderForm();
    makeDirty();
    expect(pushState).not.toHaveBeenCalled();
    pushState.mockRestore();
  });

  it('asks the browser before unloading while dirty', () => {
    renderForm();
    const clean = new Event('beforeunload', { cancelable: true });
    window.dispatchEvent(clean);
    expect(clean.defaultPrevented).toBe(false);

    makeDirty();
    const dirty = new Event('beforeunload', { cancelable: true });
    window.dispatchEvent(dirty);
    expect(dirty.defaultPrevented).toBe(true);
  });
});

describe('guardedLinkTarget', () => {
  const origin = 'https://rutamigo.com';
  const here = 'https://rutamigo.com/es/private/profile';

  function clickOn(html: string, init: MouseEventInit = {}) {
    document.body.innerHTML = html;
    const anchor = document.body.querySelector('a') as HTMLAnchorElement;
    const event = new MouseEvent('click', { bubbles: true, cancelable: true, button: 0, ...init });
    Object.defineProperty(event, 'target', { value: anchor });
    return guardedLinkTarget(event, origin, here);
  }

  it('returns same-origin page changes only', () => {
    expect(clickOn('<a href="https://rutamigo.com/es/private/groups">x</a>')?.pathname).toBe('/es/private/groups');
    expect(clickOn('<a href="https://evil.com/">x</a>')).toBeNull();
    expect(clickOn('<a href="https://rutamigo.com/es/private/profile#sports">x</a>')).toBeNull();
    expect(clickOn('<a href="https://rutamigo.com/file.gpx" download>x</a>')).toBeNull();
    expect(clickOn('<a href="https://rutamigo.com/es" data-skip-unsaved-guard>x</a>')).toBeNull();
    expect(clickOn('<a href="https://rutamigo.com/es">x</a>', { metaKey: true })).toBeNull();
    expect(clickOn('<a href="https://rutamigo.com/es">x</a>', { ctrlKey: true })).toBeNull();
    expect(clickOn('<a href="https://rutamigo.com/es">x</a>', { button: 1 })).toBeNull();
  });
});
