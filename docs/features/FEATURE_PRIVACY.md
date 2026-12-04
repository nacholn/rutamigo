# Privacidad, exportación y borrado de cuenta

Cada persona decide quién ve su perfil y su actividad, si aparece en la búsqueda de personas y
quién puede pedirle amistad. Puede descargar sus datos y borrar su cuenta; el borrado anonimiza
al momento y el worker elimina la cuenta 30 días después.

## Ajustes (`profiles`, migración `1801800000000_profile-privacy`)

| Ajuste (API) | Columna | Valores (por defecto en **negrita**) | Efecto |
|---|---|---|---|
| `profileVisibility` | `profile_visibility` | **`public`** · `friends` | `friends`: quien no es amigo solo ve nombre, avatar, municipio y deportes en la ficha (`restricted: true`; sin bio, contadores ni actividad) |
| `showInPeople` | `show_in_people` | **`true`** · `false` | `false`: no sale en la búsqueda de personas ni en sugerencias. Por enlace directo sigue accesible, con su `profileVisibility` |
| `activityVisibility` | `activity_visibility` | **`public`** · `friends` · `private` | Quién ve las citas a las que va (ficha y, más adelante, el feed social) |
| `friendRequestsFrom` | `friend_requests_from` | **`everyone`** · `shared_groups` · `nobody` | Quién puede enviarle solicitud. `shared_groups` = los dos son miembros **activos** de al menos un grupo **activo** |

Tipos y validación compartidos en `@rutamigo/config` (`packages/config/src/privacy.ts`):
`PrivacySettings`, `PROFILE_VISIBILITIES`, `ACTIVITY_VISIBILITIES`, `FRIEND_REQUEST_POLICIES`,
`PRIVACY_DEFAULTS`, `parsePrivacySettingsPatch`, `UserActivity`, `AccountExport`,
`DELETE_ACCOUNT_CONFIRMATION`, `DELETED_USER_NAME`, `ACCOUNT_PURGE_AFTER_DAYS`,
`ORGANIZER_DELETED_CANCELLATION_REASON`.

## Reglas (`apps/backend/src/lib/privacy.ts`)

Un único sitio decide "¿puede el visor ver esto?", para que la ficha, la búsqueda, las
solicitudes y el futuro feed apliquen lo mismo:

- **Perfil completo**: uno mismo · o `public` · o `friends` y son amigos. Nunca con un bloqueo en
  cualquier sentido, ni de cuentas inactivas o borradas.
- **Actividad**: uno mismo · o `activityVisibility = public` **y** perfil `public` · o
  `public | friends` y son amigos. `private` = solo el dueño. Un perfil restringido nunca enseña
  actividad.
- **Búsqueda de personas**: `listedInPeopleSql('p')` = activo, no borrado y `show_in_people`.
- **Solicitudes**: `acceptsFriendRequestFrom(requester, target)`.

Helpers reutilizables:

| Helper | Uso |
|---|---|
| `canSeeProfileSql('$1', 'p')` / `canSeeActivitySql('$1', 'op')` | Condición SQL sobre una fila de `profiles` (el feed hará `JOIN profiles op … WHERE ${canSeeActivitySql('$1', 'op')}`; las citas siguen pasando por `visibleMeetupSql`) |
| `canSeeProfile(viewer, owner)` / `canSeeActivity(viewer, owner)` | Lo mismo por id (una consulta) |
| `canSeeFullProfile(...)` / `canSeeActivityOf(...)` | Reglas puras cuando ya se conoce la relación (la ficha) |
| `listedInPeopleSql('p')` | Búsqueda y sugerencias de personas |

Los argumentos SQL son código (placeholder `$n` y alias simple) y se validan igualmente.

### Dónde se aplican

- `GET /api/private/users/:userId/overview` (`lib/user-overview.ts`): `restricted` y `activity`
  (abajo). Un perfil borrado o inactivo es 404 `user_not_available`.
- `GET /api/private/users` (búsqueda): solo `show_in_people` y no borrados. No hay todavía
  endpoint de sugerencias de personas; cuando exista debe usar `listedInPeopleSql`.
- `POST /api/private/friend-requests`: tras comprobar existencia, bloqueos, amistad y
  solicitudes pendientes, aplica `friend_requests_from` → **403 `friend_requests_closed`**. Una
  solicitud cruzada (el otro ya me la había enviado) se acepta siempre: la pidió él.
- `GET /api/private/feed` ([FEATURE_FEED.md](FEATURE_FEED.md)): amigos solo con `canSeeActivitySql`, citas con
  `visibleMeetupSql`, autores de fotos sin bloqueos ni cuentas borradas.
- `GET /api/private/users/:userId/stats` ([FEATURE_PROFILE.md](FEATURE_PROFILE.md)): `restricted: true` con todo a
  `null` si `canSeeActivitySql` no deja ver la actividad.
- `getProfileStates` (usado por todas las acciones entre personas) trata una cuenta borrada como
  inactiva aunque `is_active` dijera otra cosa.

## Endpoints

Todos en `/api/private/*` con `withAuth`. Errores siempre con el sobre `{ success: false, error,
details? }`.

### `GET /api/private/me/privacy`

```json
{ "success": true, "data": { "profileVisibility": "public", "showInPeople": true, "activityVisibility": "public", "friendRequestsFrom": "everyone" } }
```

403 `{ "reason": "no_profile" }` antes del onboarding.

### `PATCH /api/private/me/privacy`

Cuerpo parcial con cualquiera de los cuatro ajustes, por ejemplo
`{ "profileVisibility": "friends", "friendRequestsFrom": "shared_groups" }`. Devuelve los cuatro
(misma forma que el GET).

- 400 `Invalid JSON body` si el cuerpo no es un objeto JSON.
- 400 `Invalid privacy settings` con `details: { field, code }`: `code` = `empty` (`field:
  "body"`, objeto vacío), `unknown_field` (`field` = la clave desconocida) o `invalid` (valor
  fuera de la lista o `showInPeople` no booleano).
- 403 `no_profile`.

### `GET /api/private/users/:userId/overview` (cambios)

Añade dos campos a `UserOverview`:

```json
{
  "restricted": false,
  "activity": { "upcoming": [/* MeetupSummary */], "recent": [/* MeetupSummary */] }
}
```

- `restricted: true` → `bio: null`, `counts: null`, `activity: null`; se mantienen nombre, avatar,
  municipio, deporte principal y `sports`.
- `activity`: `null` si su `activityVisibility` no deja verla (o perfil restringido, o
  `blocked_by_me`). Si no, hasta `USER_ACTIVITY_LIMIT` (5) citas en las que tiene **plaza**
  (`signed_up`, no la lista de espera): `upcoming` = `scheduled | in_progress` por fecha
  ascendente, `recent` = `finished` por fecha descendente. Solo citas que el visor podría ver de
  todos modos (`visibleMeetupSql`); nunca canceladas.

### `GET /api/private/me/export`

Descarga JSON **sin** el sobre `ok()` (es un archivo):

- `Content-Type: application/json; charset=utf-8`
- `Content-Disposition: attachment; filename="rutamigo-export-YYYY-MM-DD.json"` (fecha UTC)
- `Cache-Control: no-store`, `Access-Control-Expose-Headers: Content-Disposition`

Documento `AccountExport` (`exportVersion: 1`): `generatedAt`, `profile` (email, nombre, bio,
avatar, fecha de nacimiento, sexo, idioma, municipio, términos aceptados, último acceso, alta),
`sports`, `privacy`, `notificationPreferences` (lo guardado), `friends` (id, nombre, desde),
`friendRequests` (enviadas y recibidas, con historial), `blockedUsers`, `groups` (rol y estado),
`meetupsOrganized`, `meetupsAttended` (estado de plaza y de asistencia), `routesCreated` (no
borradas), `chatMessages` (solo los suyos, de tipo `user`, con id de conversación y tipo) y
`meetupComments`. De las demás personas solo aparecen id y nombre. 403 `no_profile`; 500 con el
sobre.

### `DELETE /api/private/me`

Cuerpo `{ "confirm": "DELETE" }`: la constante `DELETE_ACCOUNT_CONFIRMATION`, exacta (mayúsculas,
sin espacios) e **independiente del idioma** de la interfaz: la web pide teclear `DELETE` también
en español.

```json
{ "success": true, "data": { "deleted": true, "deletedAt": "2026-12-04T10:00:00.000Z", "purgeAfter": "2027-01-03T10:00:00.000Z" } }
```

- 400 `Invalid JSON body`; 400 `Confirmation does not match` con
  `{ "field": "confirm", "code": "confirmation_mismatch" }`.
- 404 `{ "reason": "no_profile" }`; 403 `{ "reason": "account_deleted" }` si ya estaba borrada.
- Después, **cualquier** llamada a `/api/private/*` con ese usuario responde
  **403 `{ "reason": "account_deleted" }`** (`withAuth`; la web debe cerrar la sesión). Una cuenta
  bloqueada desde el panel sigue respondiendo 403 `{ "reason": "blocked" }`.

## Flujo de borrado (`lib/account-deletion.ts`)

Una sola transacción, con la fila del perfil bloqueada:

1. **Citas que organiza**, futuras y `scheduled`: se cancelan como con `POST …/cancel`
   (`cancelled_by` = la persona, `cancellation_reason = 'organizer_account_deleted'`, mensaje de
   sistema `meetup_cancelled` en su chat). Tras el commit, los apuntados reciben
   `meetup_cancelled` con `data.reason` y `data.reasonCode = 'organizer_account_deleted'` (la web
   pinta un texto traducido para ese código). Sus **citas fijas** activas se pausan.
2. **Plazas en citas futuras**: se borra su participación y la de sus acompañantes, sale de esos
   chats y la lista de espera avanza (los promocionados reciben `meetup_waitlist_promoted`).
3. **Grupos**: sale de todos (contador y chat de grupo reconciliados) y se borran sus
   invitaciones pendientes. Un grupo del que era **owner** sigue sin owner hasta que un admin de
   la plataforma asigne uno (la creación de grupos ya es solo de admins).
4. **Social y dispositivos**: amistades, solicitudes (las dos direcciones, con historial y sus
   avisos), suscripciones push, su bandeja de notificaciones y su cola push.
5. **Fotos de sus mensajes de chat**: se quitan (si el mensaje solo era foto, queda como mensaje
   borrado); los archivos se borran tras el commit, igual que el avatar.
6. **Anonimiza el perfil**: `deleted_at = now()`, `is_active = false`, `name = 'Deleted user'`
   (`DELETED_USER_NAME`; la web lo traduce, p. ej. «Usuario eliminado», al verlo como autor de
   comentarios, mensajes o citas antiguas), `email = deleted+<userId>@rutamigo.invalid`, sin bio,
   avatar, fecha de nacimiento, sexo, municipio, deportes ni preferencias de notificación; ajustes
   de privacidad al máximo (`friends`, oculto, `private`, `nobody`) y `exclude_from_ranking`.

Se guarda un nombre neutro en inglés (y no una clave) porque ese nombre sale tal cual en
consultas que ya existen (chat, comentarios, organizador); así nada se rompe aunque una pantalla
no lo traduzca.

Se conserva hasta la purga: el usuario de Supabase Auth (por eso `withAuth` responde
`account_deleted` y el email no puede registrarse de nuevo durante esos 30 días), los textos de
sus mensajes y comentarios, su asistencia pasada y las rutas y citas que creó (con autor "Deleted
user").

## Purga a los 30 días (worker `purge-deleted-accounts`)

`lib/account-purge.ts` + `src/worker/jobs/purge-deleted-accounts.ts`; a diario a las 04:10
Europe/Madrid, timeout 30 min, en lotes de 50. Para cada perfil con `deleted_at` anterior a
`ACCOUNT_PURGE_AFTER_DAYS` (30):

1. Borra el usuario de Supabase Auth (`auth.admin.deleteUser`; un 404 / `user_not_found` cuenta
   como hecho).
2. En una transacción: vacía sus mensajes de chat (`body` e imagen a NULL, `deleted_at`; la fila
   queda como "mensaje borrado" para no romper respuestas ni marcas de lectura) y borra la fila de
   `profiles` (solo si sigue con `deleted_at`). Las FK hacen el resto: CASCADE borra
   participaciones, comentarios, membresías de chat, conversaciones privadas (DM, también para la
   otra persona), reacciones, días de actividad y rankings; SET NULL deja sin autor citas, rutas,
   imágenes y mensajes.

Es **idempotente**: si Supabase falla, el perfil se queda y se reintenta al día siguiente (en la
misma ejecución nunca se repite: lleva la lista de los ya intentados); si la transacción falla
después de borrar el usuario de Auth, la siguiente ejecución lo encuentra ya borrado y termina.
`summary` en `job_runs`: `{ candidates, purged, authMissing, failed }`, o
`{ skipped: 'not_configured' }` sin credenciales.

**Despliegue**: el worker necesita `NEXT_PUBLIC_SUPABASE_URL` y `SUPABASE_SERVICE_ROLE_KEY` (ya
tiene salida HTTPS por `rutamigo-egress`); `docker-compose.prod.yml` (y por tanto PRE) se los pasa.
Sin ellos, la tarea registra `skipped` y no borra nada. Los archivos (avatar, fotos de chat) no dependen del
worker: los borra la API al anonimizar, porque el contenedor del worker no monta `/uploads`.

## Web (`apps/web`)

- **Ajustes → Privacidad** (`/private/settings/privacy`, `settings/privacy/PrivacySettingsForm.tsx`):
  `GET /api/private/me/privacy` con skeleton y estado de error con reintentar. Tres tarjetas de
  radio (`profileVisibility`, `activityVisibility`, `friendRequestsFrom`) con una línea que explica
  cada opción, y un interruptor (`components/ui/Switch.tsx`, el mismo de las notificaciones) para
  `showInPeople`. **Se guarda al cambiar**, como el tema: el control se mueve al momento, el PATCH
  manda solo ese campo, toast «Ajuste guardado»; si falla vuelve al valor anterior (solo ese campo)
  con un toast de error. El control queda deshabilitado mientras se guarda. Se eligió esto en vez del
  «Guardar» explícito de las notificaciones porque son cuatro ajustes independientes y cada uno se
  entiende solo.
- **Descargar mis datos** (fila de Ajustes y botón en la página de borrado): `privateDownload`
  (`lib/api.ts`: mismo token y reintento tras 401 que `privateApi`, pero devuelve el blob y el
  nombre de `Content-Disposition`) → `downloadAccountExport` (`lib/account.ts`) lo guarda con una
  object URL y un `<a download>` temporal. Hook `useAccountExport`: una descarga a la vez, progreso
  en la fila y toast al terminar o fallar.
- **Eliminar cuenta** (`/private/settings/delete-account`, `DeleteAccountView.tsx`): explica qué pasa
  (anonimizada al momento, se cancelan las próximas citas que organizas, sales de tus grupos,
  definitivo a los `ACCOUNT_PURGE_AFTER_DAYS` días), ofrece descargar los datos antes, y pide teclear
  `DELETE_ACCOUNT_CONFIRMATION` (`DELETE`, igual en todos los idiomas). El botón destructivo está
  deshabilitado hasta que coincide; luego `ConfirmDialog` de `@rutamigo/ui` y `DELETE /api/private/me`.
  Un 400 `confirmation_mismatch` marca el campo; otros errores, toast. Al terminar se guarda un
  «flash toast» en sessionStorage (`setFlashToast('accountDeleted')`), `signOut('/<locale>')` recarga
  la página y `FlashToast` (en `Providers`) lo enseña una vez en la home.
- **Solicitudes cerradas**: el 403 `{ reason: 'friend_requests_closed' }` se traduce en
  `socialErrorKey` → `social.errors.requestsClosed`, y `useRelationshipActions` muestra el toast en
  cualquier sitio desde el que se envía una solicitud.
- **Nombre de cuentas borradas**: `displayName(name, t)` (`lib/account.ts`) y el hook
  `useDisplayName()` cambian `DELETED_USER_NAME` por `account.deletedUser` («Usuario eliminado»).
  Se usa en el autor de los mensajes del chat (burbuja y citas), en los comentarios de las citas y
  en los participantes y el organizador del detalle de una cita. Pendiente: perfil de otra persona,
  listas de participantes/miembros y feed (los rehace otra fase).
- Textos `privacy.*`, `account.*`, `settings.*` (es/en/fr). Tests: `apps/web/src/__tests__/settings.test.tsx`
  (privacidad, exportación, borrado, redirección, solicitudes cerradas) y `account.test.ts`
  (`privateDownload`, `filenameFromDisposition`, `downloadAccountExport`, helpers).

## Código

| Dónde | Qué |
|---|---|
| `apps/backend/migrations/1801800000000_profile-privacy.mjs` | Columnas, CHECK `profiles_deleted_inactive`, índice parcial `profiles_deleted_at_idx` |
| `apps/backend/src/lib/privacy.ts` | Reglas, helpers SQL y lectura/escritura de los ajustes |
| `apps/backend/src/lib/user-overview.ts` | Ficha de otra persona con `restricted` y `activity` |
| `apps/backend/src/lib/account-export.ts` | Documento de exportación |
| `apps/backend/src/lib/account-deletion.ts` | Borrado (transacción + avisos y archivos después) |
| `apps/backend/src/lib/account-purge.ts`, `src/worker/jobs/purge-deleted-accounts.ts` | Purga |
| `apps/backend/src/lib/middleware/withAuth.ts` | 403 `account_deleted` |
| `apps/backend/src/app/api/private/me/{privacy,export}/route.ts`, `me/route.ts` (DELETE) | Endpoints |
| `packages/config/src/privacy.ts` | Tipos, constantes y validación compartidos |
| `apps/backend/src/__tests__/unit/api/privacy.test.ts`, `unit/lib/privacy.test.ts`, `unit/worker/purge-deleted-accounts.test.ts` | Tests |
