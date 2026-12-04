import { render, screen, within } from '@testing-library/react';
import { NextIntlClientProvider } from 'next-intl';
import type { ReactNode } from 'react';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import type { MeetupSummary } from '@rutamigo/config';
import { ActivityCard } from '@/components/feed/ActivityCard';
import { FeedMeetupCard } from '@/components/feed/FeedMeetupCard';
import { friendsLine } from '@/components/feed/FeedParts';
import { ExternalLinks } from '@/components/meetups/ExternalLinks';
import { externalLinkKind, isSafeExternalUrl } from '@/lib/external-links';
import { FeedList, FeedPanel, FeedSkeleton } from '@/components/feed/FeedList';
import type { FeedCardMeetup } from '@/components/feed/FeedParts';
import { ListRow } from '@/components/ui/ListRow';
import es from '@/messages/es.json';

const withIntl = (ui: ReactNode) => (
  <NextIntlClientProvider locale="es" messages={es} timeZone="Europe/Madrid">
    {ui}
  </NextIntlClientProvider>
);

function meetup(extra: Partial<MeetupSummary> = {}): MeetupSummary {
  return {
    id: 'm1',
    slug: 'rodaje',
    sport: 'trail',
    discipline: null,
    title: 'Subida al Galiñeiro',
    startsAt: '2026-12-03T08:30:00.000Z',
    timezone: 'Europe/Madrid',
    municipality: {
      id: '36021',
      name: 'Gondomar',
      provinceName: 'Pontevedra',
    } as MeetupSummary['municipality'],
    group: { id: 'g1', slug: 'trail-vigo', name: 'Trail Vigo' },
    level: 'intermediate' as MeetupSummary['level'],
    paceMinSecPerKm: 390,
    paceMaxSecPerKm: 435,
    distanceKm: 14,
    elevationGainM: 820,
    estimatedMinutes: null,
    visibility: 'public',
    status: 'scheduled',
    counts: { signedUp: 4, guests: 0, waitlisted: 0, capacity: 10, seatsLeft: 6 },
    mainImagePathBase: null,
    distanceFromKm: null,
    myStatus: null,
    isOrganizer: false,
    ...extra,
  };
}

const card = (m: FeedCardMeetup) =>
  render(
    withIntl(<FeedMeetupCard meetup={m} href="/es/private/meetups/m1" timeZone="Europe/Madrid" />)
  );

describe('FeedMeetupCard', () => {
  beforeEach(() => {
    vi.useFakeTimers({ toFake: ['Date'] });
    vi.setSystemTime(new Date('2026-12-02T10:00:00.000Z'));
  });
  afterEach(() => vi.useRealTimers());

  it('reads like an activity: who, when, where, title, level and the stats row', () => {
    card(meetup());
    const article = screen.getByTestId('feed-meetup');
    expect(within(article).getByText('Trail Vigo')).toBeInTheDocument();
    expect(within(article).getByText('Mañana · 09:30')).toBeInTheDocument();
    expect(within(article).getByText('Gondomar')).toBeInTheDocument();
    expect(within(article).getByRole('heading', { level: 3, name: 'Subida al Galiñeiro' })).toBeInTheDocument();
    expect(within(article).getByTestId('feed-level')).toHaveTextContent('Intermedio');

    const stats = within(screen.getByTestId('feed-stats'));
    expect(stats.getByText('Distancia')).toBeInTheDocument();
    expect(stats.getByText('14 km')).toBeInTheDocument();
    expect(stats.getByText('Desnivel')).toBeInTheDocument();
    expect(stats.getByText('+820 m')).toBeInTheDocument();
    expect(stats.getByText('Ritmo')).toBeInTheDocument();
    expect(stats.getByText('6:30–7:15 /km')).toBeInTheDocument();
  });

  it('links the title and "I\'m in" to the meetup, with the seats', () => {
    card(meetup());
    expect(screen.getByRole('link', { name: 'Subida al Galiñeiro' })).toHaveAttribute('href', '/es/private/meetups/m1');
    expect(screen.getByRole('link', { name: 'Me apunto' })).toHaveAttribute('href', '/es/private/meetups/m1');
    expect(screen.getByTestId('feed-capacity')).toHaveTextContent('4/10');
  });

  it('shows only the stats that are set, and the sport strip without photo', () => {
    card(meetup({ distanceKm: null, elevationGainM: 0, paceMinSecPerKm: null, paceMaxSecPerKm: null, level: null }));
    expect(screen.queryByTestId('feed-stats')).toBeNull();
    expect(screen.queryByTestId('feed-level')).toBeNull();
    expect(screen.getByTestId('feed-sport-strip')).toHaveClass('bg-sport-trail');
  });

  it('marks the ones I am going to ("Vas", See meetup) and falls back to "personal" without a group', () => {
    card(meetup({ myStatus: 'signed_up', group: null }));
    expect(screen.getByTestId('feed-meetup')).toHaveClass('border-l-primary');
    expect(screen.getByText(es.feed.meetup.personal)).toBeInTheDocument();
    expect(screen.getByText('Vas')).toBeInTheDocument();
    expect(screen.queryByRole('link', { name: 'Me apunto' })).toBeNull();
    expect(screen.getByRole('link', { name: 'Ver cita' })).toHaveAttribute('href', '/es/private/meetups/m1');
  });

  it('shows a far date in short form', () => {
    card(meetup({ startsAt: '2026-12-12T08:30:00.000Z' }));
    expect(screen.getAllByRole('time')[0]).not.toHaveTextContent('Mañana');
  });

  it('with feed data: friends going, capacity, waitlist and route links', () => {
    card({
      ...meetup({ myStatus: 'waitlisted' }),
      route: { id: 'r', slug: 'r', title: 'R', distanceKm: 14, elevationGainM: 820, url: 'https://www.wikiloc.com/x' },
      stravaUrl: null,
      goingCount: 10,
      capacity: 10,
      viewerStatus: 'waitlist',
      friendsGoing: [{ userId: 'a', name: 'Ana', avatarPathBase: null }],
      friendsGoingCount: 1,
    });
    expect(screen.getByTestId('friends-going')).toHaveTextContent('Ana va');
    expect(screen.getByTestId('feed-capacity')).toHaveTextContent('10/10');
    expect(screen.getByText('En lista de espera')).toBeInTheDocument();
    expect(screen.getByRole('link', { name: /^Wikiloc/ })).toHaveAttribute('data-link-kind', 'wikiloc');
  });

  it('without a cap shows how many go', () => {
    card({ ...meetup({ counts: { signedUp: 3, guests: 1, waitlisted: 0, capacity: null, seatsLeft: null } }) });
    expect(screen.getByTestId('feed-capacity')).toHaveTextContent('4 van');
  });
});

describe('friendsLine', () => {
  const p = (name: string) => ({ userId: name, name, avatarPathBase: null });
  it('names up to three, otherwise two and "N more"', () => {
    expect(friendsLine([p('Ana')], 1)).toEqual({ names: ['Ana'], more: 0 });
    expect(friendsLine([p('Ana'), p('Luis'), p('Eva')], 3)).toEqual({ names: ['Ana', 'Luis', 'Eva'], more: 0 });
    expect(friendsLine([p('Ana'), p('Luis'), p('Eva')], 5)).toEqual({ names: ['Ana', 'Luis'], more: 3 });
  });
});

describe('ActivityCard', () => {
  it('shows the past meetup with distance, elevation, time, people, photos and links', () => {
    render(
      withIntl(
        <ActivityCard
          meetup={{ ...meetup({ status: 'finished', estimatedMinutes: 135 }), stravaUrl: 'https://strava.com/activities/1' }}
          href="/es/private/meetups/m1"
          timeZone="Europe/Madrid"
          photos={[1, 2, 3, 4].map((n) => ({ id: `p${n}`, pathBase: `m/p${n}`, authorId: null, authorName: null }))}
          photoCount={6}
        />
      )
    );
    const article = screen.getByTestId('activity-card');
    expect(within(article).getByRole('heading', { name: 'Subida al Galiñeiro' })).toBeInTheDocument();
    expect(within(article).getByText('2 h 15 min')).toBeInTheDocument();
    expect(within(article).getByText('Tiempo')).toBeInTheDocument();
    expect(within(article).getByTestId('activity-people')).toHaveTextContent('4 personas');
    expect(within(article).getByText('+2')).toBeInTheDocument();
    expect(within(article).getByRole('link', { name: /^Strava/ })).toHaveAttribute('href', 'https://strava.com/activities/1');
  });
});

describe('ExternalLinks', () => {
  it('labels links by domain and falls back by field', () => {
    expect(externalLinkKind('https://www.strava.com/activities/1')).toBe('strava');
    expect(externalLinkKind('https://es.wikiloc.com/rutas/1')).toBe('wikiloc');
    expect(externalLinkKind('https://komoot.com/tour/1')).toBe('other');
    expect(externalLinkKind('not a url')).toBe('other');
    expect(isSafeExternalUrl('javascript:alert(1)')).toBe(false);

    render(
      withIntl(
        <ExternalLinks
          links={[
            { field: 'strava', url: 'https://www.strava.com/activities/1' },
            { field: 'route', url: 'https://es.wikiloc.com/rutas/1' },
            { field: 'route', url: 'https://komoot.com/tour/1' },
            { field: 'strava', url: 'https://example.com/x' },
            { field: 'facebook', url: null },
            { field: 'instagram', url: 'javascript:alert(1)' },
          ]}
        />
      )
    );
    const links = within(screen.getByRole('list', { name: 'Enlaces' })).getAllByRole('link');
    expect(links.map((l) => l.textContent)).toEqual(['Strava', 'Wikiloc', 'Ruta externa', 'Enlace externo']);
    expect(links[0]).toHaveAttribute('rel', 'noopener noreferrer');
    expect(links[0]).toHaveAccessibleName('Strava (se abre en una pestaña nueva)');
  });

  it('renders nothing without links', () => {
    const { container } = render(withIntl(<ExternalLinks links={[{ field: 'strava', url: null }]} />));
    expect(container).toBeEmptyDOMElement();
  });
});

describe('FeedList / FeedPanel / FeedSkeleton', () => {
  it('lists children as items, skipping empty ones', () => {
    render(
      withIntl(
        <FeedList label="Citas">
          <span>a</span>
          {null}
          <span>b</span>
        </FeedList>
      )
    );
    expect(
      within(screen.getByRole('list', { name: 'Citas' })).getAllByRole('listitem')
    ).toHaveLength(2);
  });

  it('panel and skeleton are full-bleed on mobile', () => {
    const { container } = render(withIntl(<FeedPanel>Nada</FeedPanel>));
    expect(container.firstChild).toHaveClass('-mx-4', 'sm:mx-0');
    render(withIntl(<FeedSkeleton count={3} />));
    expect(screen.getByRole('status')).toHaveAttribute('aria-busy', 'true');
  });
});

describe('ListRow', () => {
  it('is one link with a round leading slot, title, meta and subtitle', () => {
    render(
      <ListRow
        href="/es/private/users/u1"
        title="Ana"
        leading={<span>AN</span>}
        meta={<b>Trail</b>}
        subtitle="Vigo"
      />
    );
    const link = screen.getByRole('link');
    expect(link).toHaveAttribute('href', '/es/private/users/u1');
    expect(within(link).getByRole('heading', { level: 3, name: 'Ana' })).toBeInTheDocument();
    expect(within(link).getByText('Trail')).toBeInTheDocument();
    expect(within(link).getByText('Vigo')).toBeInTheDocument();
    expect(link.querySelector('article')).toHaveClass('min-h-16', 'rounded-lg');
  });

  it('keeps the action and the footer outside the link (no nested interactives)', () => {
    render(
      <ListRow
        href="/es/private/users/u1"
        title="Ana"
        leading={<span />}
        action={<button type="button">Añadir</button>}
        footer={<button type="button">Aceptar</button>}
      />
    );
    const link = screen.getByRole('link', { name: 'Ana' });
    expect(link).toBeEmptyDOMElement();
    expect(link.contains(screen.getByRole('button', { name: 'Añadir' }))).toBe(false);
    expect(link.contains(screen.getByRole('button', { name: 'Aceptar' }))).toBe(false);
  });

  it('tints a highlighted row', () => {
    render(<ListRow href="/x" title="Ana" leading={<span />} highlighted />);
    expect(screen.getByRole('link').querySelector('article')).toHaveClass('bg-primary-soft');
  });
});
