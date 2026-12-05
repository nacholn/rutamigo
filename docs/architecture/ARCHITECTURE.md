# Arquitectura

```
navegador ─► web (Next 15, :3000) ──rewrite /api/*──►┐
admin     ─► webadmin (:3002) ─rewrite /api/webadmin/*─►┤ backend (Next API, :3001) ─► PostgreSQL
                                                      └──────────────────────────── Supabase Auth
navegador ─► realtime (Socket.IO, :3003, /socket.io) ◄── LISTEN ra_events ── PostgreSQL ◄── NOTIFY (backend)
```

## Backend (`apps/backend`)

- **Rutas**: `src/app/api/{public,private,webadmin}/<recurso>/route.ts`.
  - `public`: sin auth.
  - `private`: `withAuth` verifica el JWT de Supabase, responde 403 si la cuenta está bloqueada
    (`is_active = false`) y actualiza `last_seen_at` / `last_login_at`.
  - `webadmin`: `withAdmin` exige `is_admin` además de una cuenta activa. Las únicas excepciones
    son `auth/login` y `auth/refresh`, que vuelven a comprobar `isActiveAdmin` por su cuenta.
- **Respuestas**: siempre con `ok(data, status?, message?)` / `fail(error, status, details?)`.
- **Datos**: `src/lib/db.ts` (`query`, `withTransaction`), siempre con SQL parametrizado.
- **Helpers por dominio** en `src/lib/`:
  - `municipalities.ts`: búsqueda, por código y cercanos;
  - `municipalities-api.ts`: handler compartido por `/public` y `/webadmin`;
  - `sports.ts`: catálogo;
  - `profile.ts`: perfil con municipio y deportes; alta (onboarding) y edición;
  - `admin-users.ts`: listado de usuarios y bloqueo para el panel.
  - `blocks.ts`: bloqueo central (`blockedEitherWaySql`, `isBlockedEitherWay`, `getBlockState`);
    toda consulta que liste personas lo usa;
  - `friends.ts`, `users.ts`: solicitudes, amistades, buscador y perfil público;
  - `notifications.ts`, `notification-preferences.ts`: `notify` (única entrada: filtra actor,
    bloqueos y preferencias, inserta en bloque, agrupa y emite `pg_notify('ra_events')`), bandeja,
    preferencias y `pruneOldNotifications` para el worker. Ver
    [FEATURE_NOTIFICATIONS.md](../features/FEATURE_NOTIFICATIONS.md);
  - `pagination.ts`: `parsePagination` (offset) y paginación por cursor (`parseCursorParams`,
    `toCursorPage`, `CursorPage<T>`).
  - `groups.ts`, `group-members.ts`, `group-invitations.ts`, `group-suggestions.ts`,
    `admin-groups.ts`, `group-api.ts`: grupos (lectura y visibilidad, membresía, invitaciones,
    sugerencias, alta solo desde el panel). Ver [FEATURE_GROUPS.md](../features/FEATURE_GROUPS.md).
  - `meetups.ts`, `meetup-participation.ts`, `meetup-lifecycle.ts`, `meetup-comments.ts`,
    `meetup-auto-close.ts`, `meetup-notify.ts`, `meetup-errors.ts`, `meetup-api.ts`: citas
    (visibilidad y permisos, RSVP con lista de espera, invitados, ciclo de vida, asistencia,
    comentarios y `closeOverdueMeetups` para el worker). Ver
    [FEATURE_MEETUPS.md](../features/FEATURE_MEETUPS.md).
  - `meetup-series.ts`, `meetup-series-api.ts`: citas fijas (series semanales dentro de un
    grupo, generación idempotente `generateSeriesOccurrences` para el worker, edición "esta y
    las siguientes"). Ver [FEATURE_MEETUP_SERIES.md](../features/FEATURE_MEETUP_SERIES.md).
  - `chat.ts`, `chat-messages.ts`, `chat-membership.ts`, `chat-events.ts`, `chat-api.ts`: chat
    (conversaciones DM / grupo / cita en un solo modelo, permisos, lista en una consulta, keyset
    por id, marca de lectura, reacciones, sincronización de miembros en las transacciones de grupos
    y citas, `pg_notify` de mensajes). Ver [FEATURE_CHAT.md](../features/FEATURE_CHAT.md).
  - `gpx.ts`, `route-map.ts`, `routes.ts`, `route-write.ts`, `route-images.ts`, `admin-routes.ts`,
    `route-api.ts`: rutas (parser GPX acotado, estadísticas, mapa estático sin teselas, permisos,
    borrado lógico, rutas de grupo). Ver [FEATURE_ROUTES.md](../features/FEATURE_ROUTES.md).
- **Worker** en `src/worker/` (segunda entrada del backend, contenedor `rutamigo-worker`): tareas
  periódicas con candado por tarea, `job_runs` y latido. Ver
  [FEATURE_WORKER.md](../features/FEATURE_WORKER.md).
- **CORS** en `src/middleware.ts` + `src/lib/cors.ts`: orígenes de la lista y subdominios
  https de `DOMAIN`.

### Endpoints actuales

| Método y ruta | Capa | Qué hace |
|---|---|---|
| `GET /api/public/health` | public | Vida + comprobación de la base de datos (lo usa el deploy) |
| `GET /api/public/sports` | public | Deportes activos con sus modalidades |
| `GET /api/public/municipalities?search=&province=` · `?id=` · `?lat=&lng=&radius=` | public | Municipios del INE |
| `GET /api/private/me` | private | Perfil propio con municipio y deportes (404 `no_profile` antes del onboarding) |
| `POST /api/private/me` | private | Onboarding: crea el perfil (nombre, municipio, deportes, condiciones) |
| `PATCH /api/private/me` | private | Ajustes del perfil (nombre, bio, municipio, idioma, deportes) |
| `GET·POST /api/private/friend-requests` · `PATCH·DELETE /api/private/friend-requests/:requestId` · `GET /api/private/friend-requests/count` | private | Solicitudes de amistad (ver [FEATURE_SOCIAL.md](../features/FEATURE_SOCIAL.md)) |
| `GET /api/private/friends?userId=&q=` · `DELETE /api/private/friends/:userId` | private | Amigos (los míos o los de un amigo) |
| `GET·POST /api/private/blocks` · `DELETE /api/private/blocks/:userId` | private | Bloqueos |
| `GET /api/private/users?q=&sport=&municipalityId=` · `GET /api/private/users/:userId/overview` | private | Buscador de personas y perfil público con la relación |
| `GET /api/public/groups` · `GET /api/public/groups/:slug` | public | Grupos públicos (búsqueda y detalle sin miembros) |
| `GET /api/private/groups?q=&sport=&discipline=&level=&municipalityId=&provinceCode=&near=&radiusKm=&mine=` | private | Buscador de grupos con mi membresía |
| `GET /api/private/groups/:idOrSlug/overview` | private | Detalle, primeros miembros, contadores y mi invitación |
| `GET·POST·DELETE /api/private/groups/:id/members` · `PATCH·DELETE /api/private/groups/:id/members/:userId` | private | Miembros, unirse, salir, aprobar, roles, transferir, expulsar |
| `GET·POST /api/private/groups/:id/invitations` · `GET /api/private/group-invitations` · `PATCH·DELETE /api/private/group-invitations/:id` | private | Invitaciones a grupos |
| `GET·POST /api/private/group-suggestions` | private | Sugerir un grupo (máx. 3 pendientes) y ver las mías |
| `GET /api/public/meetups` · `GET /api/public/meetups/:idOrSlug` | public | Citas públicas (búsqueda y detalle sin participantes) |
| `GET·POST /api/private/meetups` · `GET·PATCH /api/private/meetups/:idOrSlug` | private | Buscador de citas (filtros, `going`, `organized`), alta con el organizador apuntado, detalle con permisos y edición (ver [FEATURE_MEETUPS.md](../features/FEATURE_MEETUPS.md)) |
| `PUT·DELETE /api/private/meetups/:id/rsvp` · `GET …/participants` · `POST …/guests` · `DELETE …/guests/:guestId` | private | Apuntarse (o lista de espera) y salir, participantes, invitados |
| `POST /api/private/meetups/:id/{cancel,reactivate,start,finish}` · `PATCH …/attendance` | private | Ciclo de vida y asistencia (organizador y admins del grupo) |
| `GET·POST /api/private/meetups/:id/comments` · `DELETE …/comments/:commentId` | private | Comentarios paginados y respuestas |
| `GET·POST /api/private/meetup-series` · `GET·PATCH /api/private/meetup-series/:id` · `POST …/{pause,resume,end}` | private | Citas fijas: alta (owner/admin del grupo), lista del grupo, detalle con próximas ocurrencias, edición `scope: future`, pausar/reanudar/terminar (ver [FEATURE_MEETUP_SERIES.md](../features/FEATURE_MEETUP_SERIES.md)) |
| `GET /api/private/conversations?kind=&cursor=` · `GET·PATCH …/:id` · `POST /api/private/conversations/dm` · `GET·POST …/:id/messages?before=&after=` · `PATCH·DELETE …/:id/messages/:messageId` · `PUT·DELETE …/:messageId/reactions` · `POST …/:id/images` · `POST …/:id/read` · `GET /api/private/chat/unread-count` | private | Chat: DM entre amigos, grupo y cita (ver [FEATURE_CHAT.md](../features/FEATURE_CHAT.md)) |
| `GET /api/private/notifications?cursor=&limit=&unreadOnly=` · `GET …/unread-count` · `PATCH·DELETE …/:id` · `POST …/read-all` | private | Bandeja de notificaciones (ver [FEATURE_NOTIFICATIONS.md](../features/FEATURE_NOTIFICATIONS.md)) |
| `GET·PATCH /api/private/notification-preferences` | private | Preferencias por tipo y canal (`inApp`, `push`, `email`) |
| `GET·POST /api/private/routes` · `GET·PATCH·DELETE /api/private/routes/:idOrSlug` · `GET·POST …/:id/images` · `DELETE …/images/:imageId` · `GET /api/private/groups/:id/routes` · `POST·DELETE …/routes/:routeId` | private | Rutas: subida GPX o manual, buscador, detalle con polilínea, fotos, rutas de grupo (ver [FEATURE_ROUTES.md](../features/FEATURE_ROUTES.md)) |
| `GET /api/public/routes` · `GET /api/public/routes/:slug` | public | Rutas publicadas |
| `GET /api/public/sitemap` | public | Slugs de las citas futuras públicas, grupos públicos y rutas publicadas para `sitemap.xml` (ver [FEATURE_SEO.md](../features/FEATURE_SEO.md)) |
| `POST /api/webadmin/auth/login` · `POST /api/webadmin/auth/refresh` | webadmin | Sesión del panel |
| `GET /api/webadmin/sports` | webadmin | Catálogo completo, también lo inactivo |
| `GET /api/webadmin/municipalities` | webadmin | Mismo buscador que el público |
| `GET /api/webadmin/users?search=&status=` | webadmin | Usuarios paginados con municipio, deportes y estado |
| `PATCH /api/webadmin/users/:userId` | webadmin | `{ isActive }`: bloquear o desbloquear una cuenta |
| `GET /api/webadmin/group-suggestions` · `GET·PATCH /api/webadmin/group-suggestions/:id` | webadmin | Revisar sugerencias (aprobar crea el grupo con su owner en una transacción) |
| `GET·POST /api/webadmin/groups` · `GET·PATCH·DELETE /api/webadmin/groups/:id` | webadmin | Grupos: alta con owner, edición, borrado lógico |
| `GET·PATCH /api/webadmin/groups/:id/members` | webadmin | Miembros y cambio de rol / owner |
| `GET /api/webadmin/routes` · `GET·PATCH·DELETE /api/webadmin/routes/:id` | webadmin | Rutas: búsqueda, publicar / editar, borrado físico si nadie la usa |
| `GET /api/webadmin/meetups` · `GET·PATCH·DELETE /api/webadmin/meetups/:id` · `POST …/:id/cancel\|reactivate` | webadmin | Citas: búsqueda y filtros, edición, cancelar / reactivar, borrado físico |

## Web (`apps/web`)

- App Router con `[locale]` (`es | en | fr`, siempre con prefijo) y next-intl.
- Mensajes en `src/messages/*.json`; un test comprueba que los tres ficheros tienen las mismas
  claves.
- Tailwind v4 con los tokens de `@rutamigo/ui/theme.css`. Fuentes: Unbounded y Plus Jakarta Sans.
- `src/lib/api.ts` → `publicApi('/api/public/…')` y `privateApi('/api/private/…')` (token de
  Supabase, reintento tras refrescar en un 401).
- Cuentas: `AuthContext` (estado de la cuenta), `lib/auth.ts` (Supabase Auth) y
  `useAccountRedirect` (guardas). Ver [FEATURE_ACCOUNTS.md](../features/FEATURE_ACCOUNTS.md).

## Webadmin (`apps/webadmin`)

- Login contra `/api/webadmin/auth/login`. La sesión se guarda en localStorage y se refresca
  5 minutos antes de caducar (`src/lib/auth.ts`).
- `adminApi('/api/webadmin/…')`: el tipo del parámetro impide llamar a otra capa.
- Páginas: panel, usuarios (bloqueo), deportes y municipios.

## Realtime (`apps/realtime`)

- Servicio Node aparte (Socket.IO 4, puerto **3003**; en PRE/PRO, Traefik enruta
  `PathPrefix(/socket.io)` del host `api.` a él). Escucha `ra_events` con una conexión pg
  dedicada y empuja eventos a las salas `user:<id>`; nunca escribe en la BD.
- Autentica el token de Supabase como `withAuth` (`auth.getUser`) más perfil activo; caducidad
  vigilada por socket (`auth:expired` / `auth:refresh`).
- Chat: `conversation:join` tras `canJoinConversation` (miembro activo, conversación visible); los
  eventos `message` de la BD se leen una vez y se reparten adaptados a cada destinatario
  (`message:*` a la sala, `conversation:activity` y `badge:update { chat }` a cada miembro).
- Contrato tipado en `@rutamigo/config` (`realtime.ts`, `chat.ts`). Ver
  [FEATURE_REALTIME.md](../features/FEATURE_REALTIME.md).

## Paquetes

- **`@rutamigo/config`**:
  - locales y `localize`;
  - deportes, modalidades, niveles y ritmo (`formatPace`, `parsePace`, `isValidPace`);
  - citas (`meetups.ts`: estados, asistencia, aforo, lista de espera, zonas horarias, tipos de la
    API; `meetup-payload.ts`: `parseMeetupPayload` y validadores compartidos con el asistente);
  - citas fijas (`meetup-series.ts`: `nextOccurrences` con cambio de hora, `parseSeriesPayload`,
    `describeRule`, tipos de la API);
  - municipios (`normalizeSearch`, `isMunicipalityId`, `boundingBox`, `haversineKm`);
  - reglas del perfil (`parseProfilePayload`, `parseProfileSports`), compartidas por web y backend;
  - chat (`chat.ts`): tipos de la API, límites, `REACTION_EMOJIS`, `parseMessageBody`,
    `parseMessageId`;
  - grupos (`groups.ts`): tipos, límites, `canManageMember` (matriz de roles), `parseGroupPayload`,
    `parseGroupSuggestionPayload`, `slugifyGroupName`;
  - tipos de la API.
- **`@rutamigo/ui`**: `Logo`, `LogoMark`, `SportBadge`, `ConfirmDialog`, `InfoDialog`, `toast`,
  `cn` y `theme.css`.

Los paquetes compilan a `dist` con `tsc` (turbo `^build`). Las apps y vitest los resuelven
desde `src` mediante `paths` y alias.
