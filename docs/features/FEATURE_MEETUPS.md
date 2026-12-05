# Citas (meetups)

Bloque 4. Una cita es una salida de **un solo deporte** (y opcionalmente una modalidad), con día y
hora (`timestamptz` + zona IANA), municipio y punto de encuentro, ritmo, aforo y lista de espera.
Puede pertenecer a un grupo y seguir una ruta. La lógica se ha portado de Bicicita (`rides`),
corrigiendo sus defectos (ver al final).

## Modelo

| Tabla | Qué guarda |
|---|---|
| `meetups` | Bloque 1 (`1800200000000`) + `attributes` (`1800300000000`). `sport` + `discipline` (FK compuesta), `group_id`, `route_id`, `created_by` (organizador), `title`, `slug` (único, estable), `starts_at` + `timezone`, `municipality_id` + punto de encuentro, distancia, desnivel, duración, nivel, ritmo mín/máx (s/km), `max_participants`, `visibility` (`public · private`), `status`, horas reales, cancelación, URLs sociales |
| `meetup_participants` | PK `(meetup_id, user_id)`. Desde `1800600000000`: **`status`** (`signed_up · waitlisted`) y **`waitlisted_at`** (orden de la cola; CHECK: `waitlisted` ⇔ `waitlisted_at`). `attendance_status` (`signed_up · present · no_show · completed · did_not_finish`) |
| `meetup_guests` | Acompañantes sin cuenta (`added_by`). **Ocupan plaza** |
| `meetup_comments` | `reply_to_id` (misma cita), borrado físico (las respuestas quedan con `reply_to_id = NULL`) |

Migración: `1800600000000_meetups-participation` (ver [DATABASE.md](../architecture/DATABASE.md)).

## Reglas

### Visibilidad (404, nunca 403)

- **`public`**: la ve todo el mundo si la cita no tiene grupo o su grupo está activo y es público.
- **`private`**: solo los miembros **activos** del grupo. Una cita privada siempre tiene grupo.
- Además siempre la ven el organizador y quien esté apuntado o en la cola.
- Si el organizador y quien mira se han bloqueado (en cualquier sentido), la cita no existe para
  esa persona (salvo que ya esté apuntada; entonces `organizer` llega `null`).
- Las listas de personas (participantes, comentarios, invitados por su `added_by`) usan
  `blockedEitherWaySql` y ocultan cuentas inactivas. Los contadores cuentan a todos.
- `/api/public/*` solo enseña citas `public` en grupos públicos/activos o sin grupo y, de las
  personas, solo el **nombre del organizador** (`organizerName`).

### Decisiones

| Pregunta | Decisión |
|---|---|
| ¿Citas sin grupo? | Sí: **citas personales**, siempre `public` (`private` sin grupo → 400 `group_required`). Aforo por defecto y máximo `DEFAULT_MAX_MEETUP_PARTICIPANTS` (49). Así se puede quedar sin depender de que exista un grupo (los grupos los crea solo el panel) |
| ¿Quién crea en un grupo? | Cualquier **miembro activo** (403 `group_membership_required`). El grupo debe practicar el deporte (400 `sport` `not_in_group`). Grupo privado ⇒ cita privada (`public` → 400 `group_private`) |
| Aforo | Por defecto `groups.max_meetup_participants`; nunca por encima (400 `too_many`, `details.max`) |
| Bajar el aforo por debajo de lo ocupado | **Se rechaza** (400 `maxParticipants` `below_occupied`, `details.occupied`). No se mueve a nadie a la cola: es más predecible y no castiga a quien ya tenía plaza. Subirlo promociona la cola |
| ¿Deporte o grupo cambian al editar? | No: 400 `immutable`. La gente se apuntó a eso |
| ¿Quién gestiona? | Organizador u **owner/admin del grupo** (`canManage`): editar, cancelar, reactivar, empezar, terminar, asistencia, borrar invitados y comentarios |
| Borrar citas | Los usuarios **no borran**: cancelan (con motivo) y pueden reactivar. El borrado físico desde el panel no es de este bloque |
| ¿Quién comenta? | Organizador, participantes (también en cola) y miembros activos del grupo (403 `not_participant`). Lee quien ve la cita |
| Invitados | Un participante con plaza puede traer hasta `MEETUP_MAX_GUESTS_PER_PARTICIPANT` (3, 409 `guest_limit`); organizador y admins solo tienen el límite del aforo. **Un invitado nunca va a la cola** (409 `meetup_full`). Si su anfitrión se va, sus invitados también |
| Asistencia sin grupo | Activada. Con grupo, solo si `groups.attendance_enabled` (403 `attendance_disabled`) |

### Estados

```
scheduled ──start──► in_progress ──finish──► finished
    │  ▲                   └────── auto-close (worker) ──┘
cancel  reactivate (solo si starts_at > ahora)
    ▼  │
 cancelled
```

- **start** (`POST /start`): no antes de `ATTENDANCE_OPENS_HOURS_BEFORE` (2 h) del inicio
  (409 `too_early`). Con asistencia activada cierra el pase de lista como Bicicita: `present →
  completed` y los que siguen `signed_up → no_show` (participantes con plaza e invitados). Repetir
  → 200 `changed: false`.
- **finish**: rellena `started_at` si faltaba y pasa `present → completed`. Desde `scheduled`
  también, con la misma regla de "no antes de 2 h".
- **cancel** `{ reason }` (3–500): solo desde `scheduled` (409 `not_cancellable`). Repetir sobre
  una cancelada solo cambia el motivo y no notifica.
- **reactivate**: solo `cancelled` con `starts_at` futuro (409 `meetup_in_past`).
- **Editar** solo en `scheduled` (409 `meetup_not_editable`).
- **Auto-close** (`closeOverdueMeetups(now)` en `lib/meetup-auto-close.ts`, lo llamará el worker
  del bloque 6): `scheduled`/`in_progress` cuyo inicio (real o previsto) + duración estimada
  (`MEETUP_AUTO_CLOSE_DEFAULT_MINUTES` = 240 si no hay) + gracia (`MEETUP_AUTO_CLOSE_GRACE_MINUTES`
  = 120) ya pasó → `finished`, `started_at` = real o previsto, `finished_at` = inicio + duración
  (nunca después de ahora), `auto_closed_at` = ahora. `present → completed`; los no marcados quedan
  `signed_up`; la cola no se toca. Sin notificaciones. `FOR UPDATE SKIP LOCKED`: idempotente y
  seguro con varias instancias.

### Aforo y lista de espera

- **Ocupado = participantes `signed_up` + invitados.** Los `waitlisted` no cuentan.
  `max_participants` NULL = sin límite (no se crea así desde la API).
- Todo cambio de plazas (apuntarse, salir, invitados, aforo) va en **una transacción** que primero
  bloquea la fila de la cita (`SELECT … FOR UPDATE OF m`): dos personas por la última plaza se
  serializan.
- **Apuntarse** (`PUT /rsvp`, idempotente): con plaza → `signed_up`; lleno → `waitlisted` (200,
  `waitlistPosition`, `message` lo dice). Ya dentro → 200 con su estado y `changed: false`.
- **Promoción**: al liberarse plaza (alguien sale, se quita un invitado, se sube el aforo) se
  promociona a la persona **más antigua de la cola** (`waitlisted_at`, `user_id`) en la misma
  transacción y se le notifica `meetup_waitlist_promoted` tras el commit. Antes de apuntar a alguien
  también se "cura" la cola por si hubiera plazas libres con gente esperando.
- **El organizador no puede salir** (409 `organizer_cannot_leave`: que cancele).
- Solo se entra mientras la cita está `scheduled` y su inicio no ha pasado (409 `meetup_closed`;
  cancelada → 409 `meetup_cancelled`). Salir: no en `in_progress`/`finished` (409 `meetup_closed`).

### Asistencia

`PATCH /attendance { userId | guestId, status }` (uno de los dos). Ventana: desde 2 h antes del
inicio hasta `ATTENDANCE_WINDOW_HOURS` (24 h) después del inicio real (o previsto)
(`isAttendanceWindowOpen`, 409 `attendance_window_closed`). Cancelada → 409. Una persona en cola
no tiene plaza → 409 `participant_waitlisted`.

### Fechas y zona horaria

- `startsAt` es un **instante ISO con zona** (`Z` o `±hh:mm`); sin zona → 400. La web compone el
  instante con `localDateTimeToInstant(date, time, timezone)` (gestiona el cambio de hora; una hora
  en el hueco de primavera se adelanta).
- `timezone` IANA validada con `Intl.DateTimeFormat` (`isValidTimeZone`); por defecto
  `Europe/Madrid`.
- Crear y mover la fecha: no al pasado (`past`) ni a más de `MEETUP_MAX_DAYS_AHEAD` (365, `too_far`).
- Filtros `from`/`to` de las listas: instante ISO o día `YYYY-MM-DD` en `?timezone=` (por defecto
  Madrid); `to` como día es inclusivo.

### Validación (`parseMeetupPayload`, `@rutamigo/config`)

La misma función en el asistente de la web y en el backend (crear, y en el PATCH sobre la cita
guardada **fusionada** con el cuerpo).

| Campo | Regla |
|---|---|
| `sport` | `SPORT_SLUGS`, activo en el catálogo |
| `discipline` | de ese deporte (`mismatch`) |
| `title` | 3–160, espacios colapsados |
| `description` | ≤ 5000 |
| `startsAt`, `timezone` | ver arriba |
| `municipalityId` | INE, debe existir (`not_found`) |
| `meetingPointName` ≤ 200, `meetingLatitude`/`meetingLongitude` | las dos o ninguna |
| `distanceKm` | 0 < d ≤ 1000 (2 decimales) · `elevationGainM` 0–20000 · `estimatedMinutes` 1–4320 |
| Obligatorios por deporte (`MEETUP_REQUIRED_FIELDS`) | running/cycling: `distanceKm`; trail: `distanceKm`, `elevationGainM`; trekking: `distanceKm`, `estimatedMinutes` |
| `level` | `LEVELS` |
| Ritmo | `paceMinSecPerKm` ≤ `paceMaxSecPerKm` (`range`), cada uno en `PACE_BOUNDS` del deporte (`out_of_range`). Ciclismo (`speed`) acepta `speedMinKmh`/`speedMaxKmh` y los convierte con `speedKmhToPace` (la velocidad máxima es el ritmo mínimo). Trekking (`duration`) no lleva ritmo (`not_applicable`) |
| `attributes` | `parseSportAttributes(sport, 'meetup', …)` |
| `maxParticipants` | 1–1000 y ≤ aforo del grupo |
| `visibility` | `public · private` (+ reglas de grupo) |
| `instagramUrl`, `facebookUrl`, `stravaUrl` | http(s), ≤ 500 |
| `routeId` | ruta publicada (`not_found`) · `groupId`: grupo visible y activo |

Errores: `400 { field, code }` con `code` ∈ `required · invalid · too_short · too_long · too_many
· past · too_far · mismatch · out_of_range · range · not_applicable · immutable · not_in_group ·
group_required · group_private · below_occupied · not_found`.

## Endpoints

Sobre `{ success, data | error, message?, details? }`. Errores de estado: `details.reason`.
Listas: `CursorPage<T>` (`?cursor=&limit=`, máx. 50; cursor inválido → 400 `{ field: 'cursor' }`).
`:id` inválido → 400 `{ field: 'id' }`. Cita no visible → 404 `meetup_not_found`.

Tipos (`packages/config/src/meetups.ts`):

- `MeetupCounts = { signedUp, guests, waitlisted, capacity | null, seatsLeft | null }`
- `MeetupSummary = { id, slug, sport, discipline, title, startsAt, timezone, municipality: { id,
  name, provinceName }, group: { id, slug, name } | null, level, paceMinSecPerKm, paceMaxSecPerKm,
  distanceKm, elevationGainM, estimatedMinutes, visibility, status, counts, mainImagePathBase,
  distanceFromKm (solo con near), myStatus: 'signed_up' | 'waitlisted' | null, isOrganizer }`
- `MeetupDetail = MeetupSummary` con `municipality: Municipality` (con coordenadas) y `group:
  { id, slug, name, visibility, showJoinConfirmation, attendanceEnabled, maxMeetupParticipants,
  membership } | null`, más `description, meetingPointName, meetingLatitude, meetingLongitude,
  route { id, slug, title } | null, attributes, instagramUrl, facebookUrl, stravaUrl, startedAt,
  finishedAt, autoClosedAt, cancelledAt, cancellationReason, organizer: UserSummary | null,
  participants: MeetupParticipant[] (12 primeros con plaza), guests: MeetupGuest[],
  myAttendanceStatus, myWaitlistPosition, permissions: { canEdit, canCancel, canReactivate,
  canManageAttendance, canJoin, canComment }, conversationId?: string | null, createdAt, updatedAt`.
  `conversationId` = el chat de la cita (`/private/chat/{conversationId}`) solo si soy miembro
  actual de su conversación (`conversation_members.left_at IS NULL`); si no, `null`
- `MeetupParticipant = UserSummary & { status, attendanceStatus, joinedAt, waitlistedAt,
  waitlistPosition, isOrganizer }` · `MeetupGuest = { id, name, attendanceStatus, addedBy, createdAt }`
- `MeetupComment = { id, content, replyToId, isEdited, createdAt, updatedAt, author: UserSummary,
  canDelete }`
- `PublicMeetupSummary = MeetupSummary − { myStatus, isOrganizer } + { organizerName }`;
  `PublicMeetupDetail` añade descripción, punto de encuentro, ruta, atributos, URLs y cancelación.

**`showJoinConfirmation`** del grupo llega en el detalle para que la web confirme antes de unirse
al grupo (`always · ask · none`).

### Privados (`/api/private/*`, `withAuth`)

| Método y ruta | Entrada | Respuesta |
|---|---|---|
| `GET /meetups` | `sport, discipline, level, groupId, municipalityId, provinceCode, near + radiusKm (1–200, def. 25), from, to, timezone, past=true, going=true, organized=true, includeCancelled=true` (solo con `organized`), `myGroups=true`, `excludeGoing=true`, `cursor, limit` | `CursorPage<MeetupSummary>` por `starts_at` ascendente (keyset `starts_at, id`); `past=true` → ya empezadas, más recientes primero. Sin fechas: lo que sigue en pie (`scheduled`/`in_progress`). **Nunca canceladas** salvo `organized&includeCancelled`. `myGroups=true` → solo citas **programadas y futuras** de grupos (activos) donde soy miembro **activo**, públicas o privadas, con las reglas de visibilidad de siempre (una sola consulta: el join `gm` sobre `group_members`); no combina con `past` ni `includeCancelled` (400 `myGroups`). `excludeGoing=true` → quita aquellas en las que ya estoy apuntado o en espera (no combina con `going`: 400 `excludeGoing`) · 400 `{ field }` |
| `POST /meetups` | `MeetupPayload` | 201 `MeetupDetail` (organizador apuntado en la misma transacción) · 400 · 403 `no_profile \| group_membership_required` |
| `GET /meetups/:idOrSlug` | — | `MeetupDetail` (con `conversationId`) · 404 |
| `PATCH /meetups/:id` | subconjunto de `MeetupPayload` | 200 `MeetupDetail` · 400 · 403 `not_meetup_manager` · 409 `meetup_not_editable` |
| `PUT /meetups/:id/rsvp` | — | 200 `MeetupRsvpResult = { meetupId, status, waitlistPosition, changed, counts }` · 403 `no_profile \| group_membership_required` · 409 `meetup_cancelled \| meetup_closed` |
| `DELETE /meetups/:id/rsvp` | — | 200 `{ meetupId, left, counts }` · 409 `organizer_cannot_leave \| meetup_closed` |
| `GET /meetups/:id/participants` | `status=signed_up` (def.) `\| waitlisted`, `cursor, limit` | `CursorPage<MeetupParticipant>` (por llegada / orden de cola con posición real) |
| `POST /meetups/:id/guests` | `{ name }` (1–80) | 201 `{ guest, counts }` · 403 `not_participant` · 409 `meetup_full \| guest_limit \| meetup_cancelled \| meetup_closed` |
| `DELETE /meetups/:id/guests/:guestId` | — | 200 `{ guestId, removed, counts }` · 403 `not_allowed` · 404 `guest_not_found` · 409 `meetup_closed` |
| `POST /meetups/:id/cancel` | `{ reason }` (3–500) | 200 `{ meetupId, status, changed }` · 403 · 409 `not_cancellable` |
| `POST /meetups/:id/reactivate` | — | 200 `{ meetupId, status, changed }` · 409 `meetup_in_past \| not_cancelled` |
| `POST /meetups/:id/start` | — | 200 `{ meetupId, status, startedAt, finishedAt, changed }` · 409 `too_early \| meetup_cancelled \| meetup_finished` |
| `POST /meetups/:id/finish` | — | ídem · 409 `too_early \| meetup_cancelled` |
| `PATCH /meetups/:id/attendance` | `{ userId \| guestId, status: AttendanceStatus }` | 200 `{ userId, guestId, attendanceStatus }` · 403 `attendance_disabled` · 404 `participant_not_found \| guest_not_found` · 409 `attendance_window_closed \| participant_waitlisted \| meetup_cancelled` |
| `GET /meetups/:id/comments` | `cursor, limit` | `CursorPage<MeetupComment>`, más antiguos primero |
| `POST /meetups/:id/comments` | `{ content (1–2000), replyToId? }` | 201 `MeetupComment` · 400 `content \| replyToId` (`not_found` si es de otra cita, no existe o su autor está bloqueado) · 403 `not_participant` |
| `DELETE /meetups/:id/comments/:commentId` | — | 200 `{ id, deleted: true }` · 403 `not_allowed` · 404 `comment_not_found` |

### Públicos (`/api/public/*`, sin auth)

| Método y ruta | Entrada | Respuesta |
|---|---|---|
| `GET /meetups` | los filtros privados salvo `going`, `organized`, `includeCancelled`, `myGroups`, `excludeGoing` (→ 400) | `CursorPage<PublicMeetupSummary>`, nunca canceladas ni privadas |
| `GET /meetups/:idOrSlug` | — | `PublicMeetupDetail` (también cancelada, para que el enlace siga funcionando) · 404 privada / grupo privado o inactivo / inexistente |

Sitemap y `<head>` de la ficha pública (título, descripción, canonical por slug, `SportsEvent`, noindex si está cancelada): [FEATURE_SEO.md](FEATURE_SEO.md).

### Panel (`/api/webadmin/*`, `withAdmin`)

Página **Citas** de webadmin (`apps/webadmin/src/app/meetups`): lista con búsqueda, filtros y un
panel de detalle (`MeetupDetailPanel`). Las escrituras reutilizan `meetup-lifecycle.ts` con
`{ asAdmin: true }`: se saltan las comprobaciones de visibilidad y de gestor, pero mantienen todas las
demás reglas (solo se edita una cita programada, deporte y grupo inmutables, plazas ≥ ocupadas…). La
lógica vive en `lib/admin-meetups.ts`.

| Método y ruta | Entrada | Respuesta |
|---|---|---|
| `GET /meetups` | `search` (título, slug o grupo), `sport`, `status`, `when=upcoming\|past\|all` (por defecto `upcoming`), `limit`, `offset` | `PaginatedData<AdminMeetup>`: todas, también privadas y de grupos inactivos. Próximas, la más cercana primero; pasadas y todas, la más reciente primero |
| `GET /meetups/:id` | — | `AdminMeetupDetail` · 404 |
| `PATCH /meetups/:id` | cualquier subconjunto de `MeetupPayload` | `AdminMeetupDetail` · 400 `{ field, code }` · 409 `meetup_not_editable`. Avisa `meetup_updated` como el organizador |
| `POST /meetups/:id/cancel` | `{ reason }` | `AdminMeetupDetail` · 409 `not_cancellable`. Avisa `meetup_cancelled` |
| `POST /meetups/:id/reactivate` | — | `AdminMeetupDetail` · 409 `meetup_in_past \| not_cancelled`. Avisa `meetup_reactivated` |
| `DELETE /meetups/:id` | — | `{ id, deleted: true }`: borrado físico, que arrastra apuntados, invitados, comentarios, fotos (también los archivos) y chat (`ON DELETE CASCADE`). Si la cita estaba programada y por delante, avisa `meetup_cancelled` |

## Notificaciones

`related_type = 'meetup'`, `related_id` = id de la cita. `data` siempre lleva `meetupId,
meetupSlug, title, startsAt`. Se crean después del commit (`notify`, best effort).

| Tipo | Para | Cuándo | `action_url` | `data` extra |
|---|---|---|---|---|
| `meetup_participant_joined` | organizador (si no está bloqueado con quien entra) | alguien se apunta o entra en la cola | `/private/meetups/{id}` | `status` |
| `meetup_waitlist_promoted` | quien consigue plaza | promoción de la cola | ídem | — |
| `meetup_updated` | resto de apuntados y en cola | cambia fecha, municipio o punto de encuentro | ídem | `changes: ('startsAt' \| 'municipality' \| 'meetingPoint')[]` |
| `meetup_cancelled` | resto de apuntados y en cola | cancelación | ídem | `reason` |
| `meetup_reactivated` | resto de apuntados y en cola | reactivación | ídem | — |
| `meetup_comment` | organizador y autor del comentario respondido (nunca quien escribe ni bloqueados) | comentario nuevo | `/private/meetups/{id}#comments` | `commentId, reply` |

`meetup_participant_joined` se agrupa: mientras el organizador no la lea (6 h), las entradas
nuevas actualizan la misma con `data.count` (ver [FEATURE_NOTIFICATIONS.md](FEATURE_NOTIFICATIONS.md)).
Borrar un comentario borra sus `meetup_comment`.

## Código

| Dónde | Qué |
|---|---|
| `packages/config/src/meetups.ts` | Estados, `PARTICIPANT_STATUSES`, límites, ventanas, `isAttendanceWindowOpen`, `canStartMeetupAt`, `isValidTimeZone`, `localDateTimeToInstant`, tipos de la API |
| `packages/config/src/meetup-payload.ts` | `parseMeetupPayload`, `parseMeetupPace`, `parseStartsAt`, `parseCancellationReason`, `parseCommentContent`, `parseGuestName`, `slugifyMeetupTitle`, `MEETUP_REQUIRED_FIELDS` |
| `apps/backend/src/lib/meetups.ts` | Acceso y visibilidad (`getMeetupAccess`), permisos, búsqueda, detalle, participantes, invitados |
| `apps/backend/src/lib/meetup-participation.ts` | RSVP, cola (`promoteWaitlist`), invitados |
| `apps/backend/src/lib/meetup-lifecycle.ts` | Crear, editar, cancelar, reactivar, empezar, terminar, asistencia |
| `apps/backend/src/lib/meetup-auto-close.ts` | `closeOverdueMeetups(now)` para el worker |
| `apps/backend/src/lib/meetup-comments.ts` | Comentarios |
| `apps/backend/src/lib/meetup-notify.ts`, `meetup-errors.ts`, `meetup-api.ts` | Notificaciones, errores estables, filtros de las listas |
| `apps/backend/src/__tests__/unit/api/meetups.test.ts`, `unit/lib/meetup-payload.test.ts`, `unit/lib/meetup-auto-close.test.ts` | Tests (`src/__tests__/meetup-fakes.ts`: cita en memoria que responde a las sentencias etiquetadas `/* meetup:<nombre> */`) |

Los flujos críticos (crear, cola y promoción, invitados, aforo, PATCH con notificaciones, listas,
privadas, comentarios paginados con bloqueos, cancelar/reactivar, auto-close) se ejecutaron una vez
contra el Postgres local con un test temporal que luego se borró junto con sus filas.

## Defectos de Bicicita corregidos

- RSVP como POST que alternaba, sin idempotencia y con la comprobación de aforo fuera de la
  transacción → `PUT`/`DELETE` idempotentes, todo en una transacción con la cita bloqueada.
- El organizador podía salirse; no se comprobaba la pertenencia al grupo; no se avisaba al
  organizador.
- Sin lista de espera.
- Creación sin transacción (cita sin organizador apuntado si fallaba el segundo INSERT).
- PATCH casi sin validar → validación completa sobre la cita fusionada.
- Borrado físico → cancelar con motivo y reactivar.
- Canceladas en listas y puntuaciones → todas las listas las excluyen salvo `includeCancelled`.
- Fecha + hora sin zona → `timestamptz` + zona IANA.
- Comentarios sin paginar ni filtrar bloqueos.

## Pendiente
- Imágenes de la cita: backend hecho (ver [FEATURE_IMAGES.md](FEATURE_IMAGES.md)); galería en la web pendiente.
- Imágenes de la cita (`meetup_images`, `main_image_path_base`): sin endpoints.
- Recordatorios (`reminder_*_sent_at`) y el worker que llame a `closeOverdueMeetups`: bloque 6.
- Editar comentarios (`is_edited` existe, no hay endpoint).
- Filtro por `attributes` (`attributes @> …`, índice GIN listo) en las listas.

## Web

Solo `privateApi` en `/private/*` y `publicApi` en las páginas públicas. Textos en `meetups.*`
(y `notifications.types.meetup_*` para el bloque 7) de `messages/{es,en,fr}.json`.

| Ruta | Qué hay |
|---|---|
| `/private/meetups?tab=upcoming\|going\|organised\|past` | Pestañas: Próximas (filtros deporte, modalidad, nivel, municipio + zona/radio/provincia y rango de días en la URL, `MeetupFilters`, y el chip **Mis grupos** junto a «Filtros»: `?groups=mine` → `myGroups=true`, `readMyGroups` / `meetupsTabParams(…, myGroups)`; vacío propio → explorar grupos), Voy (`going=true`, con chip de lista de espera), Organizo (`organized&includeCancelled`) y Pasadas (`past=true`). Agrupadas por día en la zona del navegador (`MeetupDayGroups`), `MeetupCard` sobre `ListCardShell`, scroll infinito, skeletons y vacíos (Próximas vacía → explorar grupos) |
| `/private/meetups/new?group=<slug\|id>` | Asistente de 4 pasos (`components/meetups/form/*Step.tsx`): cuándo y dónde · detalles · ruta y ritmo · resumen. Valida cada paso con `parseMeetupPayload` (`validateMeetupDraft`, `lib/meetup-draft.ts`) + reglas de grupo; los `400 { field, code }` vuelven a su paso. Borrador en sessionStorage (`useMeetupDraft`), recuperado tras recargar, guard de cambios sin guardar y "Descartar" con confirmación; salir (tras confirmar) lo descarta |
| `/private/meetups/[id]` | Detalle: hero (deporte, estado, cuenta atrás, línea de progreso o motivo de cancelación), estadísticas, punto de encuentro, plazas, participantes, organizador, grupo, enlaces y comentarios (`#comments`, "cargar más", responder, borrar). Subfooter según estado (`meetupPrimaryAction`, `meetupManageActions`): apuntarse / lista de espera (confirmación según `showJoinConfirmation`, reutilizando `useJoinConfirmation`), salir, añadir invitado, menú Gestionar (editar, arrancar, terminar, pasar lista, cancelar con motivo, reactivar). 404 → "no disponible" |
| `/private/meetups/[id]/edit` | Los mismos pasos en una página; grupo y deporte de solo lectura; PATCH solo con lo cambiado (`changedPayload`, comparando entradas para no alterar el ritmo al convertir km/h); aviso de que se notificará |
| `/private/meetups/[id]/participants?tab=signed_up\|waitlisted` | Apuntados / lista de espera con posición; invitados con "viene con" y quitar |
| `/private/meetups/[id]/attendance` | Pase de lista: presente · no vino · completó · no terminó (PATCH por fila, optimista); deshabilitado fuera de la ventana con la explicación traducida |
| `/meetups`, `/meetups/[idOrSlug]` | Públicas con los mismos filtros; ficha sin personas salvo el organizador y CTA a `/login?next=/private/meetups/{id}`. `/meetups` en el sitemap |

- **Fechas**: todo se calcula en `browserTimeZone()` (nunca "hoy" en UTC); el instante se compone
  con `localDateTimeToInstant`. Si la zona de la cita es otra, el detalle enseña también su hora local.
- **Ritmo**: min/km para running/trail; km/h para ciclismo (`speedMinKmh`/`speedMaxKmh`, el parser
  los convierte con `speedKmhToPace`); trekking sin ritmo.
- **`useMeetupActions(id)`**: única puerta a RSVP (`PUT`/`DELETE`), invitados, cancelar, reactivar,
  arrancar, terminar y asistencia, con toasts y errores traducidos desde `details.reason`
  (`meetupErrorKey`).
- Grupo: "Próxima cita" y "Citas del grupo" reales (`GroupMeetupsSection`, `?groupId=`); "Crear
  cita" lleva a `/private/meetups/new?group=<slug>`. Explorar muestra "Mis próximas citas".
- **Chat** de la barra inferior: con `conversationId` va directo a `/private/chat/{conversationId}`; sin él
  (API antigua o `null`) cae en `/private/chat?meetup=` solo si `inMeetupChat`; si no, no se pinta
  (`entityChatPath`, `lib/chat.ts`).
- Chip "Se repite" cuando la cita trae `series` (la interfaz de series llega después).
- Tests: `apps/web/src/__tests__/meetups.test.tsx`.
- Pendiente en web: interfaz de series, imágenes, mapa embebido, lista de notificaciones (bloque 7)
  y slugs de citas en el sitemap.
