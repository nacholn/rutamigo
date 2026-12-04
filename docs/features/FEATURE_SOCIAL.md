# Social: amistades y bloqueos

Bloque 2. Una persona puede buscar a otras (por nombre, deporte y municipio), enviarles una
solicitud de amistad, aceptarla o rechazarla, ver la lista de amigos (la suya y la de sus amigos)
y bloquear a quien no quiera ver. Todas las listas usan paginación por cursor (keyset).

## Modelo

| Tabla | Qué guarda |
|---|---|
| `friend_requests` | `requester_id → addressee_id`, `status` (`pending · accepted · rejected`), `responded_at`. Como mucho **una pendiente por par y dirección** (índice único parcial). Las contestadas se conservan como historial (sirven para el periodo de espera). Cancelar una pendiente **borra la fila** |
| `friendships` | **Una fila por dirección** (A→B y B→A), PK compuesta. "Amigos de X" es `user_id = X` |
| `blocked_users` | `blocker_id → blocked_id`, PK compuesta |
| `notifications` | `type`, `actor_id`, `related_type` / `related_id`, `action_url`, `data jsonb`. Sin texto traducido: la web lo pinta a partir del tipo |

Migración: `1800400000000_social-and-notifications` (ver [DATABASE.md](../architecture/DATABASE.md)).

## Reglas

1. **Bloqueo central** (`apps/backend/src/lib/blocks.ts`):
   - `blockedEitherWaySql('$1', 'p.user_id')` devuelve un `NOT EXISTS (…)` que excluye bloqueos
     en los dos sentidos. **Toda consulta que liste o muestre personas lo usa** (solicitudes,
     contador, amigos, buscador). Solo valida placeholders `$n` y nombres de columna.
   - `isBlockedEitherWay(a, b)` y `getBlockState(viewer, other)` → `none | blocked_by_me | blocked_me`
     (si los dos se bloquearon, gana `blocked_by_me` para que se pueda desbloquear).
   - **Nunca se revela un bloqueo**: quien te bloqueó, una cuenta inactiva y un usuario inexistente
     responden igual, `404 { reason: 'user_not_available' }`.
2. **Bloquear** (en una transacción): borra la amistad y las solicitudes pendientes en los dos
   sentidos y sus notificaciones (`friend_request`, `friend_accepted` entre los dos), e inserta el
   bloqueo con `ON CONFLICT DO NOTHING`. Desbloquear no recupera nada.
3. **Solicitudes**:
   - A uno mismo → 400 `self`. Ya amigos → 409 `already_friends`.
   - Repetir una pendiente → **200 con la misma** (idempotente, sin notificar otra vez).
   - Si la otra persona ya me había enviado una pendiente → **se acepta sola** (amistad + solicitud
     `accepted` en la misma transacción) y se notifica `friend_accepted`.
   - Si mi última solicitud a esa persona fue **rechazada hace menos de 30 días**
     (`FRIEND_REQUEST_COOLDOWN_DAYS`) → 429 `friend_request_cooldown` con `retryAfter`.
   - Si su `friend_requests_from` no me deja (`nobody`, o `shared_groups` sin un grupo activo en
     común) → 403 `friend_requests_closed` ([FEATURE_PRIVACY.md](FEATURE_PRIVACY.md)). Una
     solicitud cruzada se acepta igualmente.
   - Solo el destinatario acepta o rechaza, y solo si está pendiente. Aceptar crea la amistad y
     marca la solicitud en **una transacción**. Repetir la misma respuesta → 200 sin efectos; otra
     respuesta distinta → 409 `not_pending`. Rechazar no notifica.
   - Solo quien la envió la cancela (borra la fila y la notificación `friend_request`).
   - Cada escritura entre dos personas toma un `pg_advisory_xact_lock` del par: dos solicitudes
     cruzadas a la vez acaban en una amistad, no en dos pendientes.
4. **Lista de amigos de otra persona**: solo si sois amigos (403 `not_friends`); si no está
   disponible, 404.
5. **Perfil de otra persona** (`overview`): si yo la bloqueé, perfil mínimo (sin bio, deportes ni
   contadores) con `relationship: 'blocked_by_me'`; si me bloqueó, 404.
6. **Notificaciones** (`lib/notifications.ts`): `notify({ userId | userIds, type, actorId,
   relatedType, relatedId, actionUrl, data })` es la única entrada, "best effort" después del
   commit: si falla, la acción no falla. Filtra actor, bloqueos y preferencias. Tipos en
   `NOTIFICATION_TYPES` de `@rutamigo/config`. `action_url` es una ruta de la web sin locale.
   Ver [FEATURE_NOTIFICATIONS.md](FEATURE_NOTIFICATIONS.md).

## Paginación por cursor

`lib/pagination.ts`: `parseCursorParams(searchParams, { defaultLimit: 20, maxLimit: 50, kind })`,
`encodeCursor` / `decodeCursor` (base64url de `{ k, id }`), `toCursorPage(rows, limit, …)` (se piden
`limit + 1` filas) y `cursorTimestampSql(col)` (la clave temporal sale de SQL con microsegundos; un
`Date` de JS los perdería y se repetirían o saltarían filas).

- Respuesta: `CursorPage<T> = { items: T[]; nextCursor: string | null }` (`@rutamigo/config`).
- La siguiente página: `?cursor=<nextCursor>`. El cursor es opaco.
- Cursor inválido, manipulado o de otro tipo de lista → `400 { field: 'cursor' }`.
- `limit` inválido → 20; mayor que 50 → 50.

## Endpoints (`/api/private/*`, todos con `withAuth`)

Todos responden con el sobre `{ success, data | error, details? }`. `UserSummary` =
`{ userId, name, avatarPathBase, municipality: { id, name, provinceName } | null, primarySport }`.

| Método y ruta | Entrada | Respuesta |
|---|---|---|
| `GET /friend-requests` | `?direction=received\|sent` (por defecto `received`), `cursor`, `limit` | `CursorPage<FriendRequestItem>`, más nuevas primero. `FriendRequestItem = { id, status, direction, createdAt, respondedAt, user: UserSummary }` (`user` = la otra persona) |
| `POST /friend-requests` | `{ userId }` | 201 `FriendRequestItem` (`status: 'pending'`, o `'accepted'` si se aceptó sola) · 200 la pendiente ya existente · 400 `self` / `{ field: 'userId' }` · 403 `no_profile` / `friend_requests_closed` · 404 `user_not_available` · 409 `already_friends` · 429 `{ reason: 'friend_request_cooldown', retryAfter }` |
| `PATCH /friend-requests/:requestId` | `{ action: 'accept' \| 'reject' }` | 200 `{ id, status, respondedAt }` · 400 `{ field: 'requestId' \| 'action' }` · 403 `not_addressee` · 404 · 409 `{ reason: 'not_pending', status }` |
| `DELETE /friend-requests/:requestId` | — | 200 `{ id, cancelled: boolean }` (idempotente) · 409 `not_pending` |
| `GET /friend-requests/count` | — | `{ received: number }` |
| `GET /friends` | `?userId=` (por defecto yo), `q`, `cursor`, `limit` | `CursorPage<Friend>` por nombre. `Friend = UserSummary & { friendsSince }` · 403 `not_friends` · 404 `user_not_available` |
| `DELETE /friends/:userId` | — | 200 `{ userId, removed: boolean }` (idempotente) |
| `GET /blocks` | `cursor`, `limit` | `CursorPage<BlockedUser>`, más recientes primero. `BlockedUser = UserSummary & { blockedAt }` |
| `POST /blocks` | `{ userId }` | 200 `{ userId, blocked: true }` (idempotente) · 400 · 403 `no_profile` · 404 |
| `DELETE /blocks/:userId` | — (**parámetro de ruta**, no query) | 200 `{ userId, blocked: false, wasBlocked }` (idempotente) |
| `GET /users` | `q`, `sport` (`SPORT_SLUGS`), `municipalityId` (INE), `cursor`, `limit` | `CursorPage<UserSearchItem>` por nombre. `UserSearchItem = UserSummary & { relationship: 'friends' \| 'pending_incoming' \| 'pending_outgoing' \| 'none' }`. Nunca yo, inactivos ni bloqueados |
| `GET /users/:userId/overview` | — | `UserOverview = UserSummary & { bio, sports: [{ sport, level, disciplines, paceSecPerKm, isPrimary }], counts: { friends } \| null, restricted, activity: { upcoming, recent } \| null, memberSince, relationship, requestId }` · 404 `user_not_available` |

`relationship` (`RELATIONSHIPS`): `self · friends · pending_incoming · pending_outgoing ·
blocked_by_me · none` (`blocked_me` existe en el tipo, pero la API responde 404).
`requestId` viene relleno con `pending_incoming` (para aceptar/rechazar) y `pending_outgoing`
(para cancelar).

La búsqueda por nombre (`q`, máx. 100 caracteres) no distingue tildes ni mayúsculas: compara
`normalizeSearch(q)` con `unaccent(lower(name))` normalizado igual que `municipalities.search_name`.
Solo salen cuentas activas, no borradas y con `show_in_people` (privacidad); la ficha de otra
persona aplica su `profile_visibility` y `activity_visibility` ([FEATURE_PRIVACY.md](FEATURE_PRIVACY.md)).

## Notificaciones que se crean

| Tipo | Para | Cuándo | `related_*` | `action_url` |
|---|---|---|---|---|
| `friend_request` | destinatario | nueva solicitud | `friend_request` / id | `/private/contacts?tab=requests` |
| `friend_accepted` | quien la envió | aceptada (a mano o sola) | `friend_request` / id | `/private/users/{actorId}` |

## Código

| Dónde | Qué |
|---|---|
| `packages/config/src/social.ts` | Constantes y tipos: estados, direcciones, acciones, `RELATIONSHIPS`, `NOTIFICATION_TYPES`, `FRIEND_REQUEST_COOLDOWN_DAYS` |
| `packages/config/src/types.ts` | `CursorPage`, `UserSummary`, `FriendRequestItem`, `Friend`, `BlockedUser`, `UserSearchItem`, `UserOverview` |
| `apps/backend/src/lib/blocks.ts` | Bloqueo central |
| `apps/backend/src/lib/friends.ts` | Solicitudes y amistades (enviar, contestar, cancelar, listar, contar) |
| `apps/backend/src/lib/users.ts` | `UserSummary`, relación, buscador, perfil público, lista de bloqueados |
| `apps/backend/src/lib/notifications.ts` | `notify` y la bandeja ([FEATURE_NOTIFICATIONS.md](FEATURE_NOTIFICATIONS.md)) |
| `apps/backend/src/lib/social-api.ts` | Respuestas comunes (`notAvailable`, `invalidCursor`…) |
| `apps/backend/src/app/api/private/{friend-requests,friends,blocks,users}/…` | Rutas |
| `apps/backend/src/__tests__/unit/api/friend-requests.test.ts`, `friends-blocks-users.test.ts`, `unit/lib/blocks.test.ts`, `unit/lib/cursor-pagination.test.ts` | Tests |

## Web

| Ruta | Qué hay |
|---|---|
| `/private/users/[userId]?tab=summary\|activity` | Perfil de otra persona: el mismo `components/profile/ProfileView` que la pestaña Tú (ver [FEATURE_PROFILE.md](FEATURE_PROFILE.md#web)), dentro de un `DetailSubheader`. La **cabecera** lleva la acción que hace avanzar la relación y un menú **⋯** (`ActionMenu`) con quitar amigo y bloquear, tras `ConfirmDialog`. Perfil restringido → candado con la acción de amistad. 404 → estado traducido "no disponible" |
| `/private/contacts?tab=friends\|requests\|blocked` | Contactos. Pestañas en la URL (`aria-current` correcto en las tres), contador de recibidas en "Solicitudes" (badge del shell). Amigos: buscador por nombre con debounce + scroll infinito. Solicitudes: `&direction=sent` para las enviadas; Aceptar/Rechazar o Cancelar en la fila. Bloqueados: Desbloquear en la fila |
| `/private/people?q=&sport=&municipality=` | Buscador de gente (`useUrlFilters` + `FilterPanel` + `MunicipalityPicker`, chips quitables). Fila con píldora de relación y "Añadir amigo" directo (optimista) |

Acción principal por relación (`primaryRelationshipAction`, `lib/social.ts`):

| `relationship` | Cabecera del perfil | Menú ⋯ |
|---|---|---|
| `self` | Editar perfil (→ `/private/settings/profile`) · Compartir perfil | — |
| `none` | Añadir amigo | Bloquear |
| `pending_outgoing` | Cancelar solicitud | Bloquear |
| `pending_incoming` | Rechazar · Aceptar | Bloquear |
| `friends` | Amigos ✓ (abre el menú) · Mensaje (`/private/chat?user=`) | Eliminar de amigos · Bloquear |
| `blocked_by_me` | Desbloquear | — |

La lógica (resultado → nuevo `overview`, optimista al quitar amigo, recarga ante `already_friends`
/ `not_pending` o si al hacerse amigos se abre un perfil restringido) vive en
`useProfileRelationship` (`components/profile/ProfileRelationship.tsx`), sobre
`useRelationshipActions`. Ya no hay subfooter en el perfil.

- **`useRelationshipActions(userId)`** (`hooks/`): única puerta a los endpoints (`relationshipRequests`:
  `POST/DELETE/PATCH /friend-requests…`, `DELETE /friends/{id}`, `POST /blocks`,
  `DELETE /blocks/{userId}` por ruta). Una acción a la vez (`busy`), toasts de éxito y de error
  traducidos desde `details.reason` (`socialErrorKey`: `friend_request_cooldown` con la fecha de
  `retryAfter`, `already_friends`, `not_pending`, `user_not_available`, red…). Tras aceptar o
  rechazar refresca el badge.
- **Badge de solicitudes**: `FriendRequestBadgeSync` (montado en `PrivateShell`) lee
  `GET /friend-requests/count` al entrar y al volver el foco a la ventana; sin polling (el tiempo
  real lo sustituirá). Se ve en la pestaña Tú, en "Mis contactos" (Perfil y Explorar) y en la
  pestaña "Solicitudes".
- **Optimista donde es seguro**: quitar amigo en el perfil, filas de solicitudes/bloqueados y
  "Añadir" del buscador se aplican al momento y se deshacen si la llamada falla (salvo si la
  fila ya no existe: `not_pending`, `user_not_available`). Enviar/aceptar en el perfil esperan a la
  respuesta porque puede auto-aceptarse.
- **Una sola tarjeta**: `components/people/UserListCard` (sobre `ListCardShell`) + `UserAvatar`.
- **Navegación**: Contactos (y Ajustes, y tu propio perfil público) cuelgan de la pestaña Tú
  (`also` en `PRIVATE_NAV`) y People de Explorar (también pestaña "Gente" de `/private/explore`).
- Defectos de Bicicita evitados: URL de desbloqueo, textos en español fijos, `<Link><Button>`
  anidados (se usa `buttonClass()` en enlaces), pestaña "solicitudes" que no se marcaba, sin
  paginación en solicitudes, spinner en vez de skeletons y fallos silenciosos.
- Tests: `apps/web/src/__tests__/social.test.tsx` (contactos, acciones, perfil de otra persona) y
  `profile.test.tsx` (`ProfileView`).
