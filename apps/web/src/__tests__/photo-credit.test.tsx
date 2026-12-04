import { render, screen } from '@testing-library/react';
import { NextIntlClientProvider } from 'next-intl';
import { describe, expect, it } from 'vitest';
import en from '@/messages/en.json';
import es from '@/messages/es.json';
import { PhotoCredit } from '@/components/images/PhotoCredit';
import { RouteHero } from '@/components/routes/RouteInfo';

const CREDIT = 'Carlos Delgado · CC BY-SA 3.0 · Wikimedia Commons';

const renderIn = (locale: 'es' | 'en', ui: React.ReactElement) =>
  render(
    <NextIntlClientProvider locale={locale} messages={locale === 'es' ? es : en} timeZone="Europe/Madrid">
      {ui}
    </NextIntlClientProvider>
  );

describe('PhotoCredit', () => {
  it('shows the author and licence of an imported photo, translated', () => {
    renderIn('es', <PhotoCredit credit={CREDIT} />);
    expect(screen.getByTestId('photo-credit')).toHaveTextContent(`Foto: ${CREDIT}`);
  });

  it('says Photo in English', () => {
    renderIn('en', <PhotoCredit credit={CREDIT} />);
    expect(screen.getByTestId('photo-credit')).toHaveTextContent(`Photo: ${CREDIT}`);
  });

  it('renders nothing without a credit (a photo uploaded by a person)', () => {
    renderIn('es', <PhotoCredit credit={null} />);
    expect(screen.queryByTestId('photo-credit')).not.toBeInTheDocument();
  });

  it('goes under the route cover', () => {
    renderIn(
      'es',
      <RouteHero
        route={{
          title: 'Vuelta al Retiro',
          municipality: { id: '28079', name: 'Madrid', provinceName: 'Madrid' },
          sports: [{ sport: 'running', estimatedMinutes: 30, estimateIsManual: false }],
          routeType: 'circular',
          terrain: [],
          mainImagePathBase: 'routes/eeeeeeee-eeee-4eee-8eee-eeeeeeeeeeee/img-0123456789abcdef',
          isPublished: true,
          mainImageCredit: CREDIT,
        }}
      />
    );
    expect(screen.getByTestId('photo-credit')).toHaveTextContent(CREDIT);
  });
});
