# Notificaciones (bloque 7)

Bandeja in-app de cada persona, preferencias por tipo y canal, y el contrato `pg_notify` para el
futuro servicio de tiempo real. El envío push (bloque 7b) y el tiempo real todavía no existen:
el backend deja el punto de enganche preparado.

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

`messages` es la cuarta categoría, vacía hasta que llegue el chat. Borrados que limpian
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
  (`blockedEitherWaySql`); agrupa si procede e inserta el resto de golpe.
- **Agrupación** (`COLLAPSIBLE_NOTIFICATION_TYPES` = `meetup_participant_joined`): si el
  destinatario tiene una no leída del mismo tipo y la misma entidad de menos de
  `NOTIFICATION_COLLAPSE_WINDOW_HOURS` (6 h), se actualiza en lugar de insertar: `created_at =
  NOW()` (sube arriba), último actor, `data` nueva y `data.count` + 1 (la primera vale 1 sin
  `count`; la web pinta "Ana y N más" con `count - 1`). Una vez leída, el siguiente evento crea
  otra. No hay columna `group_key`: la clave es `(user_id, type, related_type, related_id)`. No se
  agrupan tipos cuyas filas se borran por actor o por comentario (`group_join_request`,
  `meetup_comment`), porque borrar una agrupada se llevaría los demás eventos.
- Después: un `pg_notify` por fila (ver abajo) y `dispatchPush(delivered)`, el **enganche del
  bloque 7b** (hoy no hace nada).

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
  sustituir la fila. Otros `kind` (chat) usarán el mismo canal.
- Sin listener las notificaciones se pierden sin efecto: la bandeja en BD es la fuente de verdad.

## Preferencias

`profiles.notification_preferences jsonb` = `{ [type]: { inApp, push, email } }`, parcial: lo que
falte toma `NOTIFICATION_DEFAULTS` (in-app siempre activo; push activo salvo
`meetup_participant_joined`; email desactivado, todavía no se envía). Hoy solo `inApp` tiene efecto
(lo lee `notify()` en SQL); `push` lo leerá el bloque 7b y `email` uno posterior.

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
La llamará el worker (todavía no existe).

## Pendiente

- **7b push**: rellenar `dispatchPush` (leer `push` de las preferencias y `push_subscriptions`,
  encolar para el worker), endpoints de suscripción.
- **Tiempo real**: servicio aparte que escuche `ra_events` (contrato arriba).
- **Worker**: ejecutar `pruneOldNotifications` a diario.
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
  `others = count - 1` ("Ana y 2 personas más…"), `meetup_cancelled` distingue `reasonCode`
  (`series_changed` / `series_ended`), motivo o ninguno; `meetup_updated` lista `changes[]`.
- **Ajustes** en `/private/profile/notifications` (enlazado desde el perfil): una tarjeta por
  categoría con tipos (`messages` oculta), interruptores **En la app** y **Push** por tipo. **Email
  oculto** hasta que exista el envío (solo una nota); push se guarda pero aún no tiene efecto (nota).
  Guardar explícito en el subfooter con el guard de cambios sin guardar; envía solo lo cambiado
  (`preferencesPatch`) y marca la fila de un 400 `{ field }`.
- Tests: `apps/web/src/__tests__/notifications.test.tsx`.
