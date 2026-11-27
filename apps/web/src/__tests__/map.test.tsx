import { act, fireEvent, render, screen, waitFor } from '@testing-library/react';
import { NextIntlClientProvider } from 'next-intl';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import es from '@/messages/es.json';

const leaflet = vi.hoisted(() => {
  const map = {
    on: vi.fn(),
    remove: vi.fn(),
    setView: vi.fn(),
    getCenter: vi.fn(() => ({ lat: 40.41, lng: -3.7 })),
    getContainer: vi.fn(() => document.createElement('div')),
  };
  const layer = () => ({ addTo: vi.fn(function (this: unknown) { return this; }), remove: vi.fn() });
  return {
    map,
    L: {
      map: vi.fn(() => map),
      tileLayer: vi.fn(() => layer()),
      marker: vi.fn(() => layer()),
      circle: vi.fn(() => layer()),
      divIcon: vi.fn(() => ({})),
    },
  };
});
vi.mock('leaflet', () => ({ default: leaflet.L }));

import { LeafletMap, AREA_ZOOM, OSM_ATTRIBUTION, OSM_TILES, POINT_ZOOM } from '@/components/map/LeafletMap';
import { MeetupMap } from '@/components/map/MeetupMap';

const wrapper = ({ children }: { children: React.ReactNode }) => (
  <NextIntlClientProvider locale="es" messages={es} timeZone="Europe/Madrid">
    {children}
  </NextIntlClientProvider>
);

const CENTRE = { lat: 40.4168, lng: -3.7038 };

/** IntersectionObserver whose callbacks the test fires. */
let observers: { cb: IntersectionObserverCallback; el?: Element }[] = [];
class FakeObserver {
  constructor(public cb: IntersectionObserverCallback) {
    observers.push(this as unknown as { cb: IntersectionObserverCallback });
  }
  observe(el: Element) {
    (this as unknown as { el: Element }).el = el;
  }
  disconnect() {}
  unobserve() {}
  takeRecords() {
    return [];
  }
}

beforeEach(() => {
  Object.values(leaflet.L).forEach((fn) => fn.mockClear());
  leaflet.map.setView.mockClear();
  leaflet.map.on.mockClear();
  observers = [];
  vi.stubGlobal('IntersectionObserver', FakeObserver);
});
afterEach(() => {
  vi.unstubAllGlobals();
});

describe('LeafletMap', () => {
  it('without a point shows the town centroid with a coarse circle and no marker', () => {
    render(<LeafletMap center={CENTRE} point={null} label="Mapa" />, { wrapper });
    expect(leaflet.L.map).toHaveBeenCalledWith(expect.any(HTMLElement), expect.objectContaining({ center: [CENTRE.lat, CENTRE.lng], zoom: AREA_ZOOM, scrollWheelZoom: false }));
    expect(leaflet.L.tileLayer).toHaveBeenCalledWith(OSM_TILES, expect.objectContaining({ attribution: OSM_ATTRIBUTION }));
    expect(leaflet.L.circle).toHaveBeenCalledWith([CENTRE.lat, CENTRE.lng], expect.objectContaining({ className: 'stroke-primary fill-primary' }));
    expect(leaflet.L.marker).not.toHaveBeenCalled();
  });

  it('with a point puts the marker there at street zoom', () => {
    render(<LeafletMap center={CENTRE} point={{ lat: 40.5, lng: -3.6 }} label="Mapa" />, { wrapper });
    expect(leaflet.L.marker).toHaveBeenCalledWith([40.5, -3.6], expect.anything());
    expect(leaflet.map.setView).toHaveBeenCalledWith([40.5, -3.6], POINT_ZOOM, { animate: false });
    expect(leaflet.L.circle).not.toHaveBeenCalled();
  });

  it('turns animations off with prefers-reduced-motion', () => {
    vi.stubGlobal('matchMedia', (q: string) => ({ matches: q.includes('reduce'), addEventListener() {}, removeEventListener() {} }));
    render(<LeafletMap center={CENTRE} point={null} label="Mapa" />, { wrapper });
    expect(leaflet.L.map).toHaveBeenCalledWith(expect.anything(), expect.objectContaining({ zoomAnimation: false, fadeAnimation: false }));
  });

  it('picks by click or with the map centre (keyboard)', () => {
    const onPick = vi.fn();
    render(<LeafletMap center={CENTRE} point={null} onPick={onPick} label="Mapa" />, { wrapper });
    const click = leaflet.map.on.mock.calls.find(([event]) => event === 'click')![1] as (e: unknown) => void;
    click({ latlng: { lat: 40.123456789, lng: -3.987654321 } });
    expect(onPick).toHaveBeenCalledWith({ lat: 40.123457, lng: -3.987654 });
    fireEvent.click(screen.getByRole('button', { name: es.map.useCentre }));
    expect(onPick).toHaveBeenLastCalledWith({ lat: 40.41, lng: -3.7 });
  });
});

describe('MeetupMap', () => {
  it('keeps a placeholder until it scrolls into view, then loads Leaflet', async () => {
    render(<MeetupMap point={null} centroid={CENTRE} label="Mapa: Madrid" />, { wrapper });
    expect(screen.getByRole('region', { name: 'Mapa: Madrid' })).toBeInTheDocument();
    expect(screen.getByTestId('map-placeholder')).toBeInTheDocument();
    expect(leaflet.L.map).not.toHaveBeenCalled();

    await waitFor(() => expect(observers.length).toBeGreaterThan(0));
    act(() => {
      for (const o of observers) o.cb([{ isIntersecting: true } as IntersectionObserverEntry], {} as IntersectionObserver);
    });
    await waitFor(() => expect(leaflet.L.map).toHaveBeenCalled());
    expect(leaflet.L.circle).toHaveBeenCalledWith([CENTRE.lat, CENTRE.lng], expect.anything());
  });

  it('"Show map" loads it without IntersectionObserver', async () => {
    vi.stubGlobal('IntersectionObserver', undefined);
    render(<MeetupMap point={{ lat: 40.5, lng: -3.6 }} centroid={CENTRE} label="Mapa" />, { wrapper });
    fireEvent.click(screen.getByRole('button', { name: es.map.show }));
    await waitFor(() => expect(leaflet.L.marker).toHaveBeenCalledWith([40.5, -3.6], expect.anything()));
  });
});
