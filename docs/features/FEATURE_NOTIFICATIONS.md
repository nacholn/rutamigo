# Notificaciones (bloque 7)

Bandeja in-app de cada persona, preferencias por tipo y canal, y el contrato `pg_notify` del
servicio de tiempo real. El **push** (bloque 7b, hecho) se encola en la misma sentencia de
`notify()` y lo envía el worker: ver [FEATURE_PUSH.md](FEATURE_PUSH.md).

Corrige los defectos de Bicicita: el contador sale de un endpoint propio (no de los 20 primeros),
la lista tiene tope (50), cada evento tiene su tipo (nada de `system`), no se guarda texto
traducido, las preferencias cubren todos los tipos y hay una única entrada (`notify()`) con una
sola sentencia por evento.

## Modelo

Tabla `notifications` (ver [DATABASE.md](../architecture/DATABASE.md)):

| Columna | Qué |
|---|---|
| `user_id` | Destinatario (CASCADE) |
| `type` | Uno de `NOTIFICATION_TYPES` (CHECK `notifications_type_check` desde `1800800000000`) |
| `actor_id` | Quien lo causó; NULL en eventos del sistema o del panel |
| `related_type` / `related_id` | Entidad: `friend_request`, `group`, `group_invitation`, `group_suggestion`, `meetup` |
| `action_url` | Ruta de la web sin locale |
| `data jsonb` | Valores para pintar el texto (objeto) |
| `is_read` / `read_at` | Siempre coherentes (CHECK `notifications_read_state`) |
| `created_at` | Orden de la bandeja; se actualiza al agrupar |
| `title` / `message` | Heredadas, siempre NULL: la web pinta el texto con `notifications.types.<type>` |

Índices: `(user_id, created_at DESC, id DESC)` (bandeja, keyset) y el mismo parcial
`WHERE NOT is_read` (contador, `unreadOnly`, agrupación). `notifications_related_idx` sigue
sirviendo a los borrados por entidad.

## Tipos

Todos llevan `related_*` y `action_url`; `data` según la tabla. Las de citas llevan siempre
`meetupId, meetupSlug, title, startsAt` además de lo indicado.

| Tipo | Categoría | Para | Cuándo | `related_*` | `action_url` | `data` |
|---|---|---|---|---|---|---|
| `friend_request` | social | destinatario | nueva solicitud | `friend_request` / id | `/private/contacts?tab=requests` | — |
| `friend_accepted` | social | quien la envió | aceptada (a mano o cruzada) | `friend_request` / id | `/private/users/{actorId}` | — |
| `group_join_request` | groups | owner y admins | solicitud en grupo `approval` | `group` / id | `/private/groups/{slug}?tab=requests` | `groupId, groupSlug, groupName` |
| `group_join_approved` | groups | quien pidió | aprobada | `group` / id | `/private/groups/{slug}` | ídem |
| `group_role_changed` | groups | la persona | promote, demote, transfer o panel (actor NULL) | `group` / id | `/private/groups/{slug}` | ídem + `role` |
| `group_invitation` | groups | invitado | nueva invitación | `group_invitation` / id | `/private/groups/{slug}` | ídem + `invitationId` |
| `group_suggestion_approved` | groups | quien sugirió | aprobada (actor NULL) | `group` / id | `/private/groups/{slug}` | `suggestionId, groupId, groupSlug, groupName` |
| `group_suggestion_rejected` | groups | quien sugirió | rechazada (actor NULL) | `group_suggestion` / id | `/private/groups/suggestions` | `suggestionId, name, note` |
| `meetup_participant_joined` | meetups | organizador | alguien se apunta o entra en la cola | `meetup` / id | `/private/meetups/{id}` | `status`; `count` si se agrupó |
| `meetup_waitlist_promoted` | meetups | quien consigue plaza | promoción de la cola (también por una serie) | `meetup` / id | `/private/meetups/{id}` | — |
| `meetup_updated` | meetups | apuntados y en cola | cambia fecha, municipio o punto | `meetup` / id | `/private/meetups/{id}` | `changes[]`; `seriesId` si viene de una serie |
| `meetup_cancelled` | meetups | apuntados y en cola | cancelación | `meetup` / id | `/private/meetups/{id}` | `reason`; series: `reasonCode` (`series_changed \| series_ended`), `seriesId` |
| `meetup_reactivated` | meetups | apuntados y en cola | reactivación | `meetup` / id | `/private/meetups/{id}` | — |
| `meetup_comment` | meetups | organizador y autor respondido | comentario nuevo | `meetup` / id | `/private/meetups/{id}#comments` | `commentId, reply` |
| `meetup_reminder` | meetups | apuntados con plaza (no la cola) | worker, 24 h y 2 h antes ([FEATURE_WORKER.md](FEATURE_WORKER.md)); sin actor | `meetup` / id | `/private/meetups/{id}` | `window` (`24h \| 2h`), `timezone` |
| `message` | messages | el otro participante (no silenciado) | mensaje en un DM ([FEATURE_CHAT.md](FEATURE_CHAT.md)) | `conversation` / id | `/private/chat/{conversationId}` | `conversationId`; `count` si se agrupó |
| `group_message` | messages | miembros activos del chat del grupo (no silenciados) | mensaje en el chat de un grupo | `conversation` / id | ídem | `conversationId, groupId, groupSlug, groupName`; `count` |
| `meetup_message` | messages | miembros del chat de la cita: organizador, apuntados, cola y gestores del grupo (no silenciados) | mensaje en el chat de una cita | `conversation` / id | ídem | `conversationId, meetupId, meetupSlug, title, startsAt`; `count` |

Los cuatro últimos se añadieron en el bloque 6 (migración `1801000000000`) para que el chat no
necesite otra migración. **Cómo los usa el chat** (bloque 9, hecho): **una** llamada a `notify()`
por mensaje con todos los destinatarios (miembros activos salvo quien escribe, los silenciados y
quien ya leyó hasta ese mensaje), con
`relatedType: 'conversation'` y `relatedId` = el uuid de la conversación (DM, grupo o cita), y
nunca borrar estas notificaciones por mensaje (una agrupada representa varios). Los tres tipos de
mensaje son agrupables, así que los no leídos de la misma conversación se juntan en una fila
(`data.count` = mensajes; la web pinta "Ana te ha enviado 3 mensajes" / "4 mensajes nuevos en
«Grupo»") con el último remitente como actor. Leer la conversación hasta el último mensaje
(`POST /conversations/:id/read`) marca leídas sus notificaciones. Borrados que limpian
notificaciones: cancelar una solicitud de amistad, bloquear (`friend_*` entre los dos), cancelar o
rechazar una solicitud de grupo, cancelar una invitación y borrar un comentario.

**Añadir un tipo**: añadirlo a `NOTIFICATION_TYPES` (`packages/config/src/social.ts`), a
`NOTIFICATION_DEFAULTS` y a una categoría (`notifications.ts`), a los mensajes de la web y crear
una migración nueva que haga `DROP CONSTRAINT notifications_type_check` y lo vuelva a crear con
la lista completa, **exportando `NOTIFICATION_TYPES`**. El test
`unit/lib/notification-config.test.ts` importa la última migración que exporta esa lista y falla
si no coincide con el config. (La migración no puede importar el TypeScript del config y una
migración aplicada no puede cambiar, así que cada una guarda su copia congelada.)

## `notify()` — única entrada

`apps/backend/src/lib/notifications.ts`:

```ts
notify({ userId | userIds, type, actorId?, relatedType?, relatedId?, actionUrl?, data? }, db?)
  → Promise<DeliveredNotification[]>   // { id, userId, type, collapsed }
```

- **Best effort**: un error se registra y devuelve `[]`; nunca rompe la acción. Se llama después
  del commit (o con el cliente de la transacción: `NOTIFY` solo se emite en el `COMMIT`).
- **Una sola sentencia** (CTE): de los destinatarios únicos quita al actor, a las cuentas
  inactivas, a quien tenga `inApp` desactivado para el tipo (preferencia guardada o, si no hay,
  `NOTIFICATION_DEFAULTS`) y a quien tenga un bloqueo con el actor en cualquier sentido
  (`blockedEitherWaySql`); agrupa si procede e inserta el resto de golpe. En la misma sentencia
  encola en `push_outbox` las filas guardadas cuyo destinatario tiene `push` activo para el tipo y
  algún dispositivo (salvo una agrupación en una fila tocada hace menos de 2 min); cada
  `DeliveredNotification` lleva `pushQueued` ([FEATURE_PUSH.md](FEATURE_PUSH.md)).
- **Agrupación** (`COLLAPSIBLE_NOTIFICATION_TYPES` = `meetup_participant_joined`, `message`,
  `group_message`, `meetup_message`): si el
  destinatario tiene una no leída del mismo tipo y la misma entidad de menos de
  `NOTIFICATION_COLLAPSE_WINDOW_HOURS` (6 h), se actualiza en lugar de insertar: `created_at =
  NOW()` (sube arriba), último actor, `data` nueva y `data.count` + 1 (la primera vale 1 sin
  `count`; la web pinta "Ana y N más" con `count - 1`). Una vez leída, el siguiente evento crea
  otra. No hay columna `group_key`: la clave es `(user_id, type, related_type, related_id)`. No se
  agrupan tipos cuyas filas se borran por actor o por comentario (`group_join_request`,
  `meetup_comment`), porque borrar una agrupada se llevaría los demás eventos.
- Después: un `pg_notify` por fila (ver abajo). El push nunca se envía dentro de la petición:
  lo manda la tarea `push-send` del worker. El antiguo enganche `dispatchPush` se quitó.

## Contrato `pg_notify` (para el servicio de tiempo real)

- Canal: `ra_events` (`EVENTS_CHANNEL`).
- Una notificación por fila guardada (insertada o agrupada), todas en una sentencia:
  `SELECT pg_notify($1, payload) FROM unnest($2::text[])`.
- Payload JSON (`NotificationEvent` de `@rutamigo/config`), muy por debajo de los 8000 bytes de
  Postgres:

  ```json
  { "kind": "notification", "userId": "<destinatario>", "id": "<notification id>", "type": "meetup_comment" }
  ```
- El servicio hace `LISTEN ra_events`, filtra por `kind`, envía al socket del `userId` y la web
  vuelve a pedir `unread-count` (y la lista si está abierta). Un `id` repetido = agrupada:
  sustituir la fila. El chat usa el mismo canal con `kind: 'message'` y `kind: 'membership'`
  ([FEATURE_CHAT.md](FEATURE_CHAT.md)).
- Sin listener las notificaciones se pierden sin efecto: la bandeja en BD es la fuente de verdad.

## Preferencias

`profiles.notification_preferences jsonb` = `{ [type]: { inApp, push, email } }`, parcial: lo que
falte toma `NOTIFICATION_DEFAULTS` (in-app siempre activo; push activo salvo
`meetup_participant_joined`; email desactivado, todavía no se envía). `inApp` y `push` tienen efecto
(los lee `notify()` en SQL; el worker vuelve a mirar `push` al enviar); `email`, un bloque posterior.
El push solo llega a los dispositivos donde la persona lo activó (`push_subscriptions`).

| Método y ruta | Cuerpo | Respuesta |
|---|---|---|
| `GET /api/private/notification-preferences` | — | `NotificationPreferences` (todos los tipos y canales, con los defaults) · 403 `no_profile` |
| `PATCH /api/private/notification-preferences` | `NotificationPreferencesPatch` = `{ [type]: { inApp?, push?, email? } }` | el conjunto completo · 400 `{ field, code }` con `code` = `unknown_type \| invalid_channels \| unknown_channel \| not_boolean \| invalid_body` · 403 `no_profile` |

El PATCH fusiona por tipo en una sola sentencia atómica (`jsonb_each` + `||`); las claves
antiguas o desconocidas guardadas se ignoran al leer.

## Endpoints de la bandeja (`withAuth`)

| Método y ruta | Entrada | Respuesta |
|---|---|---|
| `GET /api/private/notifications` | `cursor`, `limit` (1–50, por defecto 20), `unreadOnly` (`true\|false\|1\|0`) | `CursorPage<NotificationItem>`, más nuevas primero · 400 `cursor` / `unreadOnly` |
| `GET /api/private/notifications/unread-count` | — | `{ count }` (todas las no leídas) |
| `PATCH /api/private/notifications/:id` | `{ read: boolean }` | `{ id, isRead, readAt, unreadCount }` · idempotente (marcar leída otra vez conserva el primer `readAt`) · 404 `notification_not_found` si no es mía · 400 `id` / `read` |
| `POST /api/private/notifications/read-all` | opcional `{ before: ISO }` | `{ updated, unreadCount }` · 400 `before` |
| `DELETE /api/private/notifications/:id` | — | `{ id, deleted: true, unreadCount }` · 404 si no es mía |

`NotificationItem` = `{ id, type, actor: UserSummary | null, relatedType, relatedId, actionUrl,
data, isRead, readAt, createdAt }`. `actor` es null si no hay actor, si su cuenta está inactiva o
si hay un bloqueo en cualquier sentido (la notificación se sigue viendo, sin la persona).

`read-all` con `before` = `createdAt` del elemento más nuevo que la web cargó: lo que llegó o se
agrupó después sigue sin leer. `createdAt` tiene milisegundos y la columna microsegundos, así que
el backend compara con `before + 1 ms`. Al agrupar, una fila sube arriba: con la lista ya
paginada puede repetirse en otra página (la web deduplica por `id`).

## Retención

`pruneOldNotifications(now, db?, batchSize = 5000)` borra las leídas de más de 90 días y las no
leídas de más de 180 (`NOTIFICATION_RETENTION`, por `created_at`), en lotes, y devuelve cuántas.
La ejecuta a diario el worker (tarea `notifications-prune`, 03:30 Europe/Madrid).

## Pendiente

- **Tiempo real**: servicio aparte que escuche `ra_events` (contrato arriba).
- Email: canal guardado pero sin envío.

## Código

| Dónde | Qué |
|---|---|
| `packages/config/src/social.ts` | `NOTIFICATION_TYPES`, `NotificationType` |
| `packages/config/src/notifications.ts` | `NOTIFICATION_CHANNELS`, `NOTIFICATION_DEFAULTS`, `NOTIFICATION_CATEGORIES`, `notificationCategoryOf`, `isNotificationType`, `mergeNotificationPreferences`, `parseNotificationPreferencesPatch`, `COLLAPSIBLE_NOTIFICATION_TYPES`, `NOTIFICATION_COLLAPSE_WINDOW_HOURS`, `NOTIFICATION_RETENTION`, `NOTIFICATIONS_DEFAULT_LIMIT` / `_MAX_LIMIT`, `NOTIFICATION_RELATED_TYPES`; tipos `NotificationItem`, `NotificationPreferences(Patch)`, `NotificationUnreadCount`, `NotificationReadState`, `NotificationsReadAllResult`, `NotificationDeleteResult`, `NotificationEvent` |
| `apps/backend/migrations/1800800000000_notifications.mjs` | CHECK de tipos (lista exportada), coherencia de lectura, índices |
| `apps/backend/src/lib/notifications.ts` | `notify`, `EVENTS_CHANNEL`, lista, contador, marcar, borrar, `pruneOldNotifications` |
| `apps/backend/src/lib/notification-preferences.ts` | Leer y fusionar preferencias |
| `apps/backend/src/app/api/private/notifications/**`, `notification-preferences/` | Rutas |
| `apps/backend/src/__tests__/unit/api/notifications.test.ts`, `unit/lib/notifications.test.ts`, `unit/lib/notification-config.test.ts` | Tests (`notificationInserts` en `helpers.ts` aplana los INSERT masivos para los tests de otros bloques) |

## Web

- **Campana**: `NotificationBadgeSync` (`hooks/useNotificationBadge.ts`, montado en `PrivateShell`)
  lee `unread-count` al montar y al recuperar el foco (sin intervalo: el tiempo real llegará
  después) y lo pone en `ShellBadgesContext.notifications`. Cada mutación lo actualiza con el
  `unreadCount` de su respuesta.
- **`/private/notifications`** (`?filter=unread` → `unreadOnly=true`): `usePagedList` (30 por página,
  scroll infinito), deduplicada por `id`, agrupada en Hoy / Esta semana (6 días anteriores) / Antes
  según la zona del navegador. Cada fila: avatar del actor (logo si `actor` es null), texto pintado
  con `notificationText()` (`lib/notifications.ts`) desde `type + data + actor` en el idioma actual
  (nunca texto guardado), tiempo relativo y punto de no leída. Tocar = `PATCH {read:true}` y navegar
  con `useGuardedRouter` a `notificationHref(actionUrl, locale)` (añade el locale; descarta URLs
  externas). Botones de 44px: leída/no leída y borrar. "Marcar todo leído" = `POST /read-all` con
  `before` = `createdAt` más nuevo cargado. Todo es optimista y se deshace con un toast si falla.
- **Textos** `notifications.types.<type>` (es/en/fr) con ICU: `meetup_participant_joined` pluraliza
  `others = count - 1` ("Ana y 2 personas más…"), los de mensajes pluralizan `count` (total de
  mensajes), `meetup_reminder` distingue `window` con el día y la hora en la zona de la cita
  (`reminderWhen`), `meetup_cancelled` distingue `reasonCode`
  (`series_changed` / `series_ended`), motivo o ninguno; `meetup_updated` lista `changes[]`.
- **Ajustes** en `/private/settings/notifications` (Ajustes → Notificaciones; la antigua
  `/private/profile/notifications` redirige): una tarjeta por
  categoría con tipos (`messages` visible desde el bloque 6), interruptores **En la app** y **Push** por tipo. **Email
  oculto** hasta que exista el envío (solo una nota). Encima, `PushPermissionCard` ("Activar
  notificaciones en este dispositivo") y una nota: el push llega a los dispositivos donde se active
  ([FEATURE_PUSH.md](FEATURE_PUSH.md)).
  Guardar explícito en el subfooter con el guard de cambios sin guardar; envía solo lo cambiado
  (`preferencesPatch`) y marca la fila de un 400 `{ field }`.
- Tests: `apps/web/src/__tests__/notifications.test.tsx`.
