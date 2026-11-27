import { useState } from 'react';
import { act, fireEvent, render, screen, waitFor } from '@testing-library/react';
import { NextIntlClientProvider } from 'next-intl';
import { beforeEach, describe, expect, it, vi } from 'vitest';
import type { Municipality, ProfileSport } from '@rutamigo/config';
import es from '@/messages/es.json';
import { MunicipalityPicker } from '@/components/profile/MunicipalityPicker';
import { SportPreferencesEditor } from '@/components/profile/SportPreferencesEditor';
import { INVALID_PACE_DRAFT } from '@/lib/profile-form';

vi.mock('@/lib/supabase', () => ({ getSupabase: () => ({ auth: {} }) }));

const withIntl = (ui: React.ReactNode) => (
  <NextIntlClientProvider locale="es" messages={es}>
    {ui}
  </NextIntlClientProvider>
);

/** Keeps the value in state like a real form, and exposes every change. */
function SportsHarness({ initial = [], onChange }: { initial?: ProfileSport[]; onChange: (v: ProfileSport[]) => void }) {
  const [value, setValue] = useState<ProfileSport[]>(initial);
  return withIntl(
    <SportPreferencesEditor
      value={value}
      onChange={(next) => {
        setValue(next);
        onChange(next);
      }}
    />
  );
}

describe('SportPreferencesEditor', () => {
  it('adds a sport as primary with a default level and edits level, disciplines and pace', () => {
    const onChange = vi.fn();
    render(<SportsHarness onChange={onChange} />);

    fireEvent.click(screen.getByRole('button', { name: /Trail/ }));
    expect(onChange).toHaveBeenLastCalledWith([
      {
        sport: 'trail',
        level: 'intermediate',
        disciplines: [],
        paceSecPerKm: null,
        attributes: {},
        isPrimary: true,
      },
    ]);

    fireEvent.click(screen.getByRole('radio', { name: 'Avanzado' }));
    fireEvent.click(screen.getByRole('button', { name: 'Ultra trail' }));
    fireEvent.change(screen.getByLabelText('Ritmo habitual'), { target: { value: '6:15' } });

    expect(onChange).toHaveBeenLastCalledWith([
      {
        sport: 'trail',
        level: 'advanced',
        disciplines: ['ultra'],
        paceSecPerKm: 375,
        attributes: {},
        isPrimary: true,
      },
    ]);
  });

  it('flags an unreadable pace and clears an empty one', () => {
    const onChange = vi.fn();
    render(<SportsHarness onChange={onChange} />);
    fireEvent.click(screen.getByRole('button', { name: /Running/ }));
    const pace = screen.getByLabelText('Ritmo habitual');

    fireEvent.change(pace, { target: { value: '5:7' } });
    expect(onChange.mock.lastCall?.[0][0].paceSecPerKm).toBe(INVALID_PACE_DRAFT);
    fireEvent.change(pace, { target: { value: '' } });
    expect(onChange.mock.lastCall?.[0][0].paceSecPerKm).toBeNull();
  });

  it('asks cyclists for bike type (e-MTB included) and speed in km/h', () => {
    const onChange = vi.fn();
    render(<SportsHarness onChange={onChange} />);
    fireEvent.click(screen.getByRole('button', { name: /Ciclismo/ }));

    fireEvent.click(screen.getByRole('button', { name: 'E-MTB' }));
    fireEvent.change(screen.getByLabelText('Velocidad media habitual (km/h)'), { target: { value: '25' } });
    expect(screen.queryByRole('checkbox')).not.toBeInTheDocument();

    expect(onChange).toHaveBeenLastCalledWith([
      {
        sport: 'cycling',
        level: 'intermediate',
        disciplines: ['e_mtb'],
        paceSecPerKm: 144,
        attributes: {},
        isPrimary: true,
      },
    ]);

    fireEvent.change(screen.getByLabelText('Velocidad media habitual (km/h)'), { target: { value: '5:30' } });
    expect(onChange.mock.lastCall?.[0][0].paceSecPerKm).toBe(INVALID_PACE_DRAFT);
  });

  it('shows the stored cycling pace as km/h', () => {
    render(
      withIntl(
        <SportPreferencesEditor
          value={[
            { sport: 'cycling', level: 'advanced', disciplines: [], paceSecPerKm: 120, attributes: {}, isPrimary: true },
          ]}
          onChange={vi.fn()}
        />
      )
    );
    expect(screen.getByLabelText('Velocidad media habitual (km/h)')).toHaveValue('30');
  });

  it('does not ask for a pace in trekking', () => {
    render(<SportsHarness onChange={vi.fn()} />);
    fireEvent.click(screen.getByRole('button', { name: /Trekking/ }));
    expect(screen.queryByLabelText('Ritmo habitual')).not.toBeInTheDocument();
  });

  it('moves the primary star and hands it over when the primary sport is removed', () => {
    const onChange = vi.fn();
    render(<SportsHarness onChange={onChange} />);
    fireEvent.click(screen.getByRole('button', { name: /Running/ }));
    fireEvent.click(screen.getByRole('button', { name: /Trekking/ }));

    fireEvent.click(screen.getByRole('button', { name: 'Marcar como principal' }));
    expect(onChange.mock.lastCall?.[0].map((s: ProfileSport) => [s.sport, s.isPrimary])).toEqual([
      ['running', false],
      ['trekking', true],
    ]);

    fireEvent.click(screen.getByRole('button', { name: /Trekking/, pressed: true }));
    expect(onChange).toHaveBeenLastCalledWith([expect.objectContaining({ sport: 'running', isPrimary: true })]);
  });

  it('shows an error next to the sport it refers to', () => {
    render(
      withIntl(
        <SportPreferencesEditor
          value={[
            { sport: 'running', level: 'beginner', disciplines: [], paceSecPerKm: 0, attributes: {}, isPrimary: true },
          ]}
          onChange={vi.fn()}
          error={{ message: 'Ritmo raro', index: 0 }}
        />
      )
    );
    expect(screen.getByRole('alert')).toHaveTextContent('Ritmo raro');
  });
});

const vigo: Municipality = {
  id: '36057',
  name: 'Vigo',
  provinceCode: '36',
  provinceName: 'Pontevedra',
  latitude: 42.23,
  longitude: -8.71,
};

describe('MunicipalityPicker', () => {
  beforeEach(() => {
    vi.restoreAllMocks();
    vi.useRealTimers();
  });

  function PickerHarness({ onChange }: { onChange: (m: Municipality | null) => void }) {
    const [value, setValue] = useState<Municipality | null>(null);
    return withIntl(
      <MunicipalityPicker
        aria={{ id: 'town' }}
        value={value}
        onChange={(m) => {
          setValue(m);
          onChange(m);
        }}
      />
    );
  }

  it('searches the public API and selects a town with the keyboard', async () => {
    const fetchMock = vi
      .spyOn(globalThis, 'fetch')
      .mockResolvedValue(new Response(JSON.stringify({ success: true, data: [vigo] }), { status: 200 }));
    const onChange = vi.fn();
    render(<PickerHarness onChange={onChange} />);

    const input = screen.getByRole('combobox');
    fireEvent.change(input, { target: { value: 'vig' } });
    const option = await screen.findByRole('option', { name: /Vigo/ });
    expect(option).toHaveAttribute('aria-selected', 'true');
    expect(String(fetchMock.mock.calls[0][0])).toBe('/api/public/municipalities?search=vig&limit=8');

    fireEvent.keyDown(input, { key: 'Enter' });
    expect(onChange).toHaveBeenCalledWith(vigo);
    expect(screen.getByText('Vigo')).toBeInTheDocument();
    expect(screen.queryByRole('combobox')).not.toBeInTheDocument();

    fireEvent.click(screen.getByRole('button', { name: 'Cambiar' }));
    expect(onChange).toHaveBeenLastCalledWith(null);
    await waitFor(() => expect(screen.getByRole('combobox')).toBeInTheDocument());
  });

  it('does not search with a single letter and says when nothing matches', async () => {
    const fetchMock = vi
      .spyOn(globalThis, 'fetch')
      .mockResolvedValue(new Response(JSON.stringify({ success: true, data: [] }), { status: 200 }));
    render(<PickerHarness onChange={vi.fn()} />);
    const input = screen.getByRole('combobox');

    fireEvent.change(input, { target: { value: 'v' } });
    expect(screen.getByText('Escribe al menos 2 letras')).toBeInTheDocument();
    await act(() => new Promise((r) => setTimeout(r, 300)));
    expect(fetchMock).not.toHaveBeenCalled();

    fireEvent.change(input, { target: { value: 'zzz' } });
    expect(await screen.findByText('No encontramos ese municipio')).toBeInTheDocument();
  });
});
