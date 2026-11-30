import { readFileSync } from 'fs';
import { join } from 'path';
import { describe, expect, it } from 'vitest';
import { NOTIFICATION_TYPES, PUSH_TEXTS, SUPPORTED_LOCALES } from '@rutamigo/config';
import { PUSH_TITLE, pushUrl, renderPushText } from '@/lib/push-text';

/**
 * PUSH_TEXTS (packages/config/src/push-texts.ts) is generated from the web's messages because
 * the backend image cannot import apps/web. This keeps them identical: after editing
 * notifications texts in apps/web/src/messages/*.json run `npm run generate-push-texts`.
 */
const MESSAGES_DIR = join(__dirname, '../../../../../web/src/messages');

describe('PUSH_TEXTS stays in sync with apps/web/src/messages', () => {
  it.each(SUPPORTED_LOCALES)('%s', (locale) => {
    const messages = JSON.parse(readFileSync(join(MESSAGES_DIR, `${locale}.json`), 'utf8'));
    const source = messages.notifications;
    expect(PUSH_TEXTS[locale]).toEqual({
      someone: source.someone,
      untitled: source.untitled,
      fallback: source.fallback,
      changes: source.changes,
      types: source.types,
    });
    expect(Object.keys(PUSH_TEXTS[locale].types).sort()).toEqual([...NOTIFICATION_TYPES].sort());
  });
});

const render = (type: string, data: Record<string, unknown>, locale: string | null, actorName: string | null = 'Ana') =>
  renderPushText({ type, data, actorName, locale }).body;

describe('renderPushText()', () => {
  it('renders in the recipient locale with the brand as title', () => {
    expect(renderPushText({ type: 'friend_request', data: {}, actorName: 'Ana', locale: 'es' })).toEqual({
      title: PUSH_TITLE,
      body: 'Ana te ha enviado una solicitud de amistad',
    });
    expect(render('friend_request', {}, 'en')).toBe(PUSH_TEXTS.en.types.friend_request.replace('{actor}', 'Ana'));
    expect(render('friend_request', {}, 'fr')).toBe(PUSH_TEXTS.fr.types.friend_request.replace('{actor}', 'Ana'));
  });

  it('falls back to Spanish for a missing or unknown locale', () => {
    expect(render('friend_request', {}, null)).toBe('Ana te ha enviado una solicitud de amistad');
    expect(render('friend_request', {}, 'de')).toBe('Ana te ha enviado una solicitud de amistad');
  });

  it('uses "someone" when the actor is hidden and "untitled" without a title', () => {
    expect(render('friend_request', {}, 'es', null)).toBe('Alguien te ha enviado una solicitud de amistad');
    expect(render('meetup_reactivated', {}, 'es')).toBe('«sin título» vuelve a estar en pie');
  });

  it('pluralises collapsed rows like the web (data.count)', () => {
    expect(render('message', {}, 'es')).toBe('Ana te ha enviado un mensaje');
    expect(render('message', { count: 3 }, 'es')).toBe('Ana te ha enviado 3 mensajes');
    expect(render('group_message', { count: 4, groupName: 'Trail Vigo' }, 'es')).toBe(
      '4 mensajes nuevos en «Trail Vigo»'
    );
    expect(render('meetup_participant_joined', { title: 'Monte', count: 3, status: 'signed_up' }, 'es')).toBe(
      'Ana y 2 personas más se han apuntado a «Monte»'
    );
  });

  it('handles the selects (role, reasons, changes, reply)', () => {
    expect(render('group_role_changed', { groupName: 'G', role: 'admin' }, 'es')).toBe('Ahora eres admin de «G»');
    expect(render('meetup_cancelled', { title: 'T', reasonCode: 'series_ended' }, 'es')).toBe(
      '«T» se ha cancelado porque su serie ha terminado'
    );
    expect(render('meetup_cancelled', { title: 'T', reason: 'Lluvia' }, 'es')).toBe('«T» se ha cancelado: Lluvia');
    expect(render('meetup_updated', { title: 'T', changes: ['startsAt', 'meetingPoint'] }, 'es')).toBe(
      '«T» ha cambiado: fecha y hora y punto de encuentro'
    );
    expect(render('meetup_comment', { title: 'T', reply: true }, 'es')).toBe('Ana te ha respondido en «T»');
    expect(render('group_suggestion_rejected', { name: 'G', note: ' ' }, 'es')).toBe('Tu propuesta «G» no se ha aprobado');
  });

  it('renders reminders with the day and time in the meetup zone and locale', () => {
    const data = { title: 'Monte', startsAt: '2026-12-01T08:30:00.000Z', timezone: 'Europe/Madrid' };
    expect(render('meetup_reminder', { ...data, window: '2h' }, 'es')).toBe(
      '«Monte» empieza en menos de 2 horas, a las 09:30'
    );
    expect(render('meetup_reminder', { ...data, window: '24h' }, 'es')).toBe('Recordatorio: «Monte» es el martes a las 09:30');
    expect(render('meetup_reminder', { ...data, window: '24h' }, 'en')).toContain('Tuesday');
  });

  it('gives the generic line for an unknown type', () => {
    expect(render('something_new', {}, 'en')).toBe(PUSH_TEXTS.en.fallback);
  });

  it('every type renders in every locale without throwing on empty data', () => {
    for (const locale of SUPPORTED_LOCALES) {
      for (const type of NOTIFICATION_TYPES) {
        const body = render(type, {}, locale);
        expect(body).not.toBe(PUSH_TEXTS[locale].fallback);
        expect(body).not.toMatch(/[{}]/);
      }
    }
  });
});

describe('pushUrl()', () => {
  it('prefixes the recipient locale to the locale-less action URL', () => {
    expect(pushUrl('/private/meetups/1', 'fr')).toBe('/fr/private/meetups/1');
    expect(pushUrl('/private/contacts?tab=requests', 'en')).toBe('/en/private/contacts?tab=requests');
    expect(pushUrl('/private/meetups/1#comments', null)).toBe('/es/private/meetups/1#comments');
  });

  it('keeps a path that already has a locale and drops anything off-site', () => {
    expect(pushUrl('/en/private/chat/x', 'es')).toBe('/en/private/chat/x');
    expect(pushUrl('https://evil.example.com', 'es')).toBe('/es/private/notifications');
    expect(pushUrl('//evil.example.com/x', 'en')).toBe('/en/private/notifications');
    expect(pushUrl(null, 'fr')).toBe('/fr/private/notifications');
  });
});
