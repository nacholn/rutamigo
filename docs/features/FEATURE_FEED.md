# Feed social

Un feed al estilo Strava en la home privada: citas próximas en las que hay amigos o grupos
propios, fotos recientes de citas, amigos que se unen a grupos y amigos que han ido a una cita.

## Endpoint

### `GET /api/private/feed?tab=following|nearby|mine&cursor=&limit=20`

`withAuth`. Respuesta `ok(FeedPage)` = `{ items: FeedItem[], nextCursor: string | null }`
(misma forma que `CursorPage<FeedItem>`), ordenado por `ts` descendente.

| Parámetro | Valores | Por defecto |
|---|---|---|
| `tab` | `following` · `nearby` · `mine` | `following` |
| `limit` | entero 1–50 (`FEED_MAX_LIMIT`) | 20 (`FEED_DEFAULT_LIMIT`) |
| `cursor` | el `nextCursor` de la página anterior, opaco | — |

Errores (sobre `{ success: false, error, details }`):

- 400 `Invalid tab` `{ field: "tab" }`, `Invalid limit` `{ field: "limit" }` (no entero o fuera
  de 1–50; a diferencia de otras listas, aquí no se recorta en silencio), `Invalid cursor`
  `{ field: "cursor" }`.
- 401 sin token; 403 `blocked` / `account_deleted` (`withAuth`); 500 `Internal server error`.

## Tipos (`@rutamigo/config`, `packages/config/src/feed.ts`)

`FeedItem` es una unión discriminada por `type`. Todos llevan `id` (único en el feed, sirve de
`key`) y `ts` (instante ISO por el que se ordena).

| `type` | Campos | `id` | `ts` |
|---|---|---|---|
| `meetup` | `meetup: FeedMeetup` | `meetup:<meetupId>` | ver pestañas |
| `photos` | `meetup: FeedMeetup`, `photos: FeedPhoto[]` (≤ `FEED_PHOTOS_MAX` = 4, las más recientes), `photoCount` (todas las visibles) | `photos:<meetupId>` | subida más reciente |
| `group_join` | `friend: FeedPerson`, `group: FeedGroupRef` | `group_join:<groupId>:<userId>` | `group_members.joined_at` |
| `attended` | `friend: FeedPerson`, `meetup: FeedMeetup` | `attended:<meetupId>:<userId>` | `COALESCE(finished_at, starts_at)` |

- `FeedMeetup` = `MeetupSummary` (el mismo de `GET /api/private/meetups`, que usaban
  los antiguos `MyNextMeetups` / `MeetupsForYou`) **más**: `route: FeedRouteSummary | null` (`id, slug, title,
  distanceKm, elevationGainM, url` — `url` es el enlace externo, p. ej. Wikiloc; null si la ruta
  está borrada), `stravaUrl`, `goingCount` (plazas ocupadas = apuntados con plaza + invitados),
  `capacity` (= `counts.capacity`), `viewerStatus` (`going` · `waitlist` · `none`),
  `friendsGoing: FeedPerson[]` (≤ `FEED_FRIENDS_GOING_MAX` = 3, los últimos en apuntarse) y
  `friendsGoingCount`.
- `FeedPerson` = `{ userId, name, avatarPathBase }`. `FeedPhoto` = `{ id, pathBase, authorId,
  authorName }` (la URL se construye con `imageUrl(pathBase, size)`, como el resto de imágenes).
- `FeedGroupRef` = `{ id, slug, name, visibility, mainImagePathBase, memberCount }`.

## Pestañas

| Pestaña | Contenido |
|---|---|
| `following` | `meetup`: citas próximas (`scheduled | in_progress`, empezadas hace < 1 día) en las que estoy (organizo, plaza o cola), de mis grupos activos, o con un amigo apuntado; `ts` = la última novedad: `GREATEST(creación, cuándo me apunté, cuándo se apuntó el último amigo visible)`. `photos` de citas pasadas en las que tuve plaza / organicé, de mis grupos o donde fue un amigo. `group_join` y `attended` de amigos. |
| `nearby` | `meetup`: citas **públicas** futuras `scheduled` en mi provincia o a ≤ `FEED_NEARBY_RADIUS_KM` (30 km) de mi municipio (`municipalitiesNear`, cruza límites de provincia), de alguno de mis deportes (todos si no tengo); `ts` = creación. `photos` de citas públicas pasadas de la misma zona y deportes. Sin municipio en el perfil → `{ items: [], nextCursor: null }`. |
| `mine` | `meetup`: mis citas próximas (organizo, plaza o cola; `ts` = `GREATEST(creación, cuándo me apunté)`) y las terminadas en las que tuve plaza u organicé (`ts` = fin). `photos` de esas citas. Sin límite temporal. |

En `following` y `nearby` lo pasado (fotos, uniones a grupos, asistencias) solo llega
`FEED_LOOKBACK_DAYS` (60 días) atrás. Las citas canceladas nunca aparecen.

## Privacidad (lib/privacy.ts)

- **Citas**: todas pasan `visibleMeetupSql` (visibilidad, grupo activo, bloqueos con el
  organizador), igual que las listas de citas.
- **Amigos** (`group_join`, `attended`, `friendsGoing` y el criterio "va un amigo"): solo los que
  pasan `canSeeActivitySql('$1', 'fp')`: cuenta activa y no borrada, sin bloqueo en ningún
  sentido y `activityVisibility` que me deja verlo (`private` nunca; `friends` para amigos).
- **`attended`**: plaza (`signed_up`) en una cita `finished`, sin `no_show`.
- **`group_join`**: miembro activo de un grupo activo; si el grupo es privado, solo si yo también
  soy miembro activo.
- **Fotos**: se omiten las de autores inactivos, borrados o bloqueados en cualquier sentido
  (como `GET /meetups/:id/images`). Una tarjeta de fotos sin ninguna visible no se envía.
- Si algo deja de ser visible entre la consulta de claves y la de detalle, el elemento se omite
  (la página puede traer menos de `limit`; `nextCursor` sigue siendo correcto).

## Cursor y consultas (`apps/backend/src/lib/feed.ts`)

1. **Claves**: un `UNION ALL` de consultas ligeras por tipo que devuelven `(type, item_key, ts,
   meetup_id, actor_id, group_id)`, con keyset `(ts, item_key) < (cursor)` y `ORDER BY ts DESC,
   item_key DESC LIMIT limit + 1` (la fila extra solo indica que hay más).
2. **Detalle** de la página en paralelo: resúmenes de cita (`MEETUP_SUMMARY_COLUMNS` + ruta +
   amigos que van), fotos (ventana por cita), personas y grupos.

El cursor es `base64url(JSON { k, id })`: `k` = `ts` en UTC con microsegundos
(`cursorTimestampSql`), `id` = `item_key`. Se valida con forma estricta (fecha ISO y
`<tipo>:<uuid>[:<uuid>]`); cualquier otra cosa es 400. El `ts` de una cita de `following` puede
moverse si se apunta otro amigo; como en cualquier feed, eso puede repetir o saltar un elemento
entre páginas.

Índices usados (ya existían, sin migración nueva): `meetup_participants (user_id)`,
`group_members (user_id, status)`, `meetup_images (created_at)` y `(meetup_id, created_at, id)`,
`meetups (created_by)`, `meetups (starts_at, id)`, `friendships` PK.

## Código

| Dónde | Qué |
|---|---|
| `apps/backend/src/app/api/private/feed/route.ts` | Validación de parámetros |
| `apps/backend/src/lib/feed.ts` | Consultas, cursor, serialización (`toFeedMeetup`) |
| `packages/config/src/feed.ts` | Tipos y constantes |
| `apps/backend/src/__tests__/unit/api/feed.test.ts` | Tests |

## Web

La home privada (`/private`, ver [FEATURE_HOME.md](FEATURE_HOME.md)) es este feed:

- Pestañas `Tabs` underline **Siguiendo · Cerca de ti · Mis citas** (`?tab=following|nearby|mine`,
  `lib/feed.ts`: `readFeedTab`, `feedTabHref`). Cambiar de pestaña remonta la lista.
- `_explore/HomeFeed.tsx`: `usePagedList('/api/private/feed', { tab })` (el `FeedPage` tiene la forma
  de `CursorPage`), scroll infinito con `useInView` + botón "Cargar más" de respaldo, skeleton
  (`FeedSkeleton`), error con Reintentar (`ExploreError` en `FeedPanel`) y vacío con CTA por pestaña
  (Siguiendo → `/private/explore?tab=people`; Cerca sin municipio → `/private/settings/profile` y
  **sin petición**; Cerca → crear cita; Mis citas → crear cita / explorar citas).
- En Siguiendo, la tarjeta "Gente" (`PeopleSection`) va tras el 3.er elemento.
- Tarjetas (`components/feed/`, `FeedItemCard` decide por `type`):

| `type` | Tarjeta |
|---|---|
| `meetup` (próxima) | `FeedMeetupCard`: grupo u "Cita personal" + hace cuánto (`ts`), título, deporte · nivel, cuándo y dónde, cifras (distancia · desnivel · ritmo), chips Strava/Wikiloc (`ExternalLinks`), foto o franja del deporte, "Ana, Luis y 3 amigos más van" con `AvatarStack`, plazas `12/20` y **Me apunto** (enlace al detalle, donde vive el flujo de apuntarse con sus confirmaciones) o `MyStatusChip` (Vas / En lista de espera) |
| `meetup` (terminada, en Mis citas) | `ActivityCard` |
| `photos` | `FeedPhotosCard`: "Fotos de {cita}", rejilla 2×2 (máx. 4, "+N" sobre la última), enlaza a la cita |
| `group_join` | `FeedGroupJoinCard`: "{amigo} se ha unido a {grupo}" con imagen del grupo, miembros y "Ver grupo" |
| `attended` | `ActivityCard` con `actor`: "{amigo} fue a" + cifras (distancia · desnivel · tiempo) |

- Imágenes con `ResponsiveImage` / `UserAvatar` (`imageUrl` / `avatarUrl` de `@rutamigo/config`).
- Tests: `apps/web/src/__tests__/home.test.tsx` (pestañas, cada tipo, cursor, vacíos, error) y
  `feed.test.tsx` (tarjetas, `friendsLine`, `ExternalLinks`).
