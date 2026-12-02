# Grupos (creación solo por administradores)

Bloque 3. Las personas buscan grupos por nombre, deporte, modalidad, nivel, municipio, provincia
o cercanía; se unen (directamente o con aprobación), reciben invitaciones y **sugieren** grupos
nuevos. **Solo los administradores de la plataforma crean grupos** (desde el panel o aprobando una
sugerencia), y siempre con su propietario en la misma transacción. Así se evita el fallo de
Bicicita: un `POST` privado que creaba grupos sin nadie al mando.

## Modelo

| Tabla | Qué guarda |
|---|---|
| `groups` | Campos del bloque 1 + `show_join_confirmation` (`always · ask · none`, por defecto `ask`), `member_count` y `is_active` (borrado lógico) |
| `group_sports` | Deportes del grupo: `levels[]` y `discipline_slugs[]` (vacío = todos), `is_primary` (uno) |
| `group_members` | `role` (`owner · admin · member`), `status` (`active · pending`), `joined_at`, `requested_at`, `approved_by`. **Como mucho un `owner` por grupo** (índice único parcial). Una fila `pending` solo puede ser `member` (CHECK) |
| `group_suggestions` | Lo que propone una persona: nombre, descripción, `sports[]`, `type`, `municipality_id`, `status` (`pending · approved · rejected`), `admin_note`, `created_group_id`, `reviewed_by`, `reviewed_at` |
| `group_invitations` | `group_id`, `inviter_id`, `invitee_id`, `status` (`pending · accepted · declined · cancelled`), `responded_at`. **Una pendiente por (grupo, invitado)** |

Migración: `1800500000000_groups-membership` (ver [DATABASE.md](../architecture/DATABASE.md)).

### `member_count`

Se **recalcula en código** (`refreshMemberCount`: `COUNT(*)` de los miembros activos) dentro de
cada transacción que cambia los miembros activos (unirse, aprobar, salir, expulsar, aceptar una
invitación, crear el grupo, cambio de rol desde el panel). Esas transacciones bloquean antes la fila
del grupo (`SELECT … FOR UPDATE`), así que se serializan y el contador no se desvía. Se recalcula
en lugar de sumar o restar, de modo que un error previo se corrige en el siguiente cambio.
Cuenta también a miembros bloqueados o con la cuenta desactivada (es un número, no revela a nadie).
Al recalcularlo se actualiza también `groups.updated_at` (trigger).

## Visibilidad

- Un grupo **inactivo** (`is_active = false`) no existe para nadie fuera del panel.
- **Público**: lo ve todo el mundo (también `/api/public`).
- **Privado**: solo lo ven sus miembros (activos o pendientes) y quien tenga una invitación
  pendiente. Para el resto responde **404** (`group_not_found`), nunca 403.
- Las listas de personas (miembros, solicitudes, invitaciones) usan `blockedEitherWaySql`: nunca
  aparece nadie bloqueado en cualquier sentido con quien mira. Las cuentas inactivas tampoco.

## Roles

| Acción | owner | admin | member |
|---|---|---|---|
| Ver solicitudes pendientes, contador de pendientes | sí | sí | no |
| Aprobar / rechazar solicitudes | sí | sí | no |
| Expulsar | admins y miembros | solo miembros | no |
| Invitar, ver y cancelar invitaciones del grupo | sí | sí | no (solo cancela las suyas) |
| Ascender a admin / degradar a miembro | sí | no | no |
| Transferir la propiedad | sí | no | no |
| Salir | no (transfiere antes) | sí | sí |

La matriz vive en `canManageMember(actorRole, target, action)` de `@rutamigo/config` (la web la
puede usar para mostrar u ocultar botones) y la aplica `lib/group-members.ts`.

La **moderación ignora los bloqueos**: si quien pide unirse bloqueó a un admin, ese admin no le ve
en las listas, pero puede aprobar o expulsar por id (y los demás admins sí le ven). Bloquear a un
admin no sirve para evitar una expulsión.

## Flujos

### Unirse (`POST /groups/:id/members`)

1. Ya es miembro o está pendiente → **200** con la misma membresía (idempotente, sin efectos).
2. Tiene una invitación pendiente → se acepta: **201** activo, aunque el grupo sea `approval` o privado.
3. Privado sin invitación → **404**.
4. `open` → **201** activo.
5. `approval` → **201** `pending` (`requested_at`) y se notifica `group_join_request` al owner y a
   los admins. **Un owner/admin bloqueado en cualquier sentido con quien pide no recibe la
   notificación** (la solicitud se permite igualmente y los demás sí la reciben).

`sexes` (grupos solo para un sexo) **todavía no se comprueba** al unirse: el onboarding no pide el
sexo. Queda pendiente.

### Salir (`DELETE /groups/:id/members`)

- Miembro o admin → sale (se recalcula el contador). Pendiente → cancela su solicitud (y se borran
  sus notificaciones `group_join_request`).
- **El owner no puede salir**: con más miembros activos → **409 `owner_must_transfer`**; si es el
  único miembro → **409 `owner_cannot_leave`**. El grupo se queda como está y lo gestionan los
  administradores de la plataforma (pueden cambiar el owner o desactivarlo desde el panel).
- No ser miembro → 200 `{ left: false }` (idempotente).

### Gestionar miembros (`PATCH /groups/:id/members/:userId`)

- `approve`: pendiente → activo (`approved_by`, `joined_at = NOW()`), notifica `group_join_approved`.
  Ya activo → 200 `changed: false`.
- `reject`: pendiente → se borra la fila (sin notificar; se borran sus `group_join_request`).
  Activo → 409 `not_pending`.
- `promote` / `demote`: solo el owner, solo miembros activos; notifica `group_role_changed`
  (`data.role`). Repetir → 200 `changed: false`. Pendiente → 409 `not_active`; sobre el owner →
  409 `is_owner`.
- `transfer_ownership`: solo el owner, a un miembro activo. En **una transacción**: primero
  owner → admin y luego destino → owner (respeta el índice de un solo owner). Notifica
  `group_role_changed` con `role: 'owner'`.

### Invitaciones

- `POST /groups/:id/invitations { userId }` (owner/admin). Invitado inexistente, inactivo o
  bloqueado en cualquier sentido con quien invita → 404 `user_not_available`. Ya miembro → 409
  `already_member`; con solicitud pendiente → 409 `join_request_pending` (apruébala). Repetir →
  200 con la misma pendiente, sin notificar otra vez. Nueva → 201 y `group_invitation`.
- El invitado acepta (activo, en una transacción; si tenía solicitud pendiente pasa a activo) o
  rechaza. Repetir la misma respuesta → 200; otra distinta → 409 `not_pending`. La invitación de
  otra persona → 404.
- Cancela quien invitó o cualquier owner/admin (queda `cancelled` y se borra su notificación).
  Un miembro normal → 403; el invitado o alguien ajeno → 404.

### Sugerencias

- `POST /group-suggestions`: nombre 3–120, descripción ≤ 2000, `sports` del catálogo (1–4, sin
  repetir), `type`, municipio obligatorio si es `local` y debe existir. Como mucho
  **3 pendientes por persona** (`MAX_PENDING_GROUP_SUGGESTIONS`) → 429
  `too_many_pending_suggestions`. La comprobación y la inserción van bajo un advisory lock por
  persona.
- El panel la **aprueba** (crea grupo + deportes + owner y marca la sugerencia en **una
  transacción**; owner = quien sugirió salvo `ownerUserId`) o la **rechaza** con nota opcional.

### Slugs

`slugifyGroupName` (`@rutamigo/config`): `normalizeSearch` (sin tildes, minúsculas), `ñ → n`,
`ç → c`, espacios → `-`, máx. 120. Si existe se añade `-2`, `-3`… (`uniqueGroupSlug`), bajo un
advisory lock global de slugs dentro de la transacción de creación. El slug **no cambia** al
renombrar (URLs estables).

## Endpoints

Todas las respuestas usan el sobre `{ success, data | error, details? }`. Errores de validación:
`400 { field, code, index? }` (`code`: `required · invalid · too_short · too_long · too_many ·
duplicate · primary`). Listas privadas: `CursorPage<T>` (`?cursor=&limit=`, máx. 50). Listas del
panel: `PaginatedData<T>` (`?limit=&offset=`, máx. 100).

Tipos (en `packages/config/src/groups.ts`):

- `GroupSport = { sport, levels[], disciplines[], isPrimary }`
- `GroupMembership = { status: 'active'|'pending', role: 'owner'|'admin'|'member' }`
- `GroupSummary = { id, slug, name, type, visibility, joinPolicy, municipality: { id, name,
  provinceName } | null, sports: GroupSport[], memberCount, mainImagePathBase, membership |
  null, distanceKm | null }`
- `GroupDetail = GroupSummary & { description, websiteUrl, instagramUrl, maxMeetupParticipants,
  attendanceEnabled, sexes | null, showJoinConfirmation, createdAt }`
- `GroupMember = UserSummary & { role, status, joinedAt, requestedAt | null }`
- `GroupOverview = GroupDetail & { members: GroupMember[] (12), counts: { members, admins,
  pendingRequests | null }, pendingInvitationId | null, conversationId?: string | null }`.
  `conversationId` = el chat del grupo (`/private/chat/{conversationId}`) solo si soy miembro
  **activo** del grupo y de su conversación (`left_at IS NULL`); si no, `null`
- `GroupSort = 'name' | 'members'` (parámetro `sort` de las listas)
- `PublicGroupDetail = GroupDetail & { counts: { members } }`
- `GroupInvitation = { id, status, createdAt, respondedAt, group: { id, slug, name, type,
  mainImagePathBase, memberCount }, inviter: UserSummary | null, invitee: UserSummary | null }`
- `GroupSuggestion = { id, name, description, sports[], type, municipality | null, status,
  adminNote, createdGroup: { id, slug } | null, reviewedAt, createdAt }`
- `AdminGroupSuggestion = GroupSuggestion & { user: { userId, name, email } | null, reviewedBy }`
- `AdminGroup = GroupDetail & { isActive, metaDescription, owner: { userId, name, email } | null,
  createdBy, updatedAt }` (`membership` siempre null)
- `AdminGroupMember = { userId, name, email, role, status, isActive, joinedAt, requestedAt }`

**Orden `sort=members`** (listas pública y privada): más miembros primero, luego nombre e id.
Keyset sobre `(member_count, name, id)` con direcciones mixtas (`member_count < $c OR
(member_count = $c AND (name, id) > ($n, $id))`), servido por el índice parcial
`groups_member_count_sort_idx (member_count DESC, name, id) WHERE is_active` (migración
`1801400000000`). El cursor lleva la ordenación (`s: 'members'`, clave `<count>:<name>`); los
cursores por nombre no llevan etiqueta (los antiguos siguen valiendo) y usar el de una ordenación
con la otra responde 400 `cursor`.

### Privados (`/api/private/*`, `withAuth`)

| Método y ruta | Entrada | Respuesta |
|---|---|---|
| `GET /groups` | `q`, `sport`, `discipline`, `level`, `municipalityId`, `provinceCode`, `near` (municipio) + `radiusKm` (1–200, def. 25), `mine=true`, `sort=name\|members`, `cursor`, `limit` | `CursorPage<GroupSummary>` por nombre (def.) o, con `sort=members`, por miembros (`member_count DESC, name, id`). `mine=true`: mis grupos activos. `distanceKm` solo con `near` · 400 `{ field }` (`sort` desconocido → `{ field: 'sort' }`; un cursor de la otra ordenación → `{ field: 'cursor' }`) |
| `GET /groups/:idOrSlug/overview` | — | `GroupOverview` (con `conversationId`) · 404 `group_not_found` |
| `GET /groups/:id/members` | `status=active` (def.) `\| pending`, `cursor`, `limit` | `CursorPage<GroupMember>`. Activos: owner, admins y luego por nombre. Pendientes (más antiguas primero): solo owner/admin, si no 403 `not_group_manager` |
| `POST /groups/:id/members` | — | 201 / 200 `{ groupId, membership }` · 403 `no_profile` · 404 |
| `DELETE /groups/:id/members` | — | 200 `{ groupId, left }` · 409 `owner_must_transfer` \| `owner_cannot_leave` |
| `PATCH /groups/:id/members/:userId` | `{ action: approve \| reject \| promote \| demote \| transfer_ownership }` | 200 `{ groupId, member: { userId, role, status } \| null, changed }` · 400 `{ field: 'action' }` / `self` · 403 `not_group_manager \| not_group_owner \| not_allowed` · 404 `group_not_found \| member_not_found` · 409 `not_pending \| not_active \| is_owner` |
| `DELETE /groups/:id/members/:userId` | — | 200 `{ groupId, userId, removed }` · 400 `self` · 403 |
| `GET /groups/:id/invitations` | `cursor`, `limit` | `CursorPage<GroupInvitation>` pendientes (owner/admin) |
| `POST /groups/:id/invitations` | `{ userId }` | 201 / 200 `GroupInvitation` · 400 · 403 · 404 `user_not_available` · 409 `already_member \| join_request_pending` |
| `GET /group-invitations` | `cursor`, `limit` | `CursorPage<GroupInvitation>` recibidas y pendientes |
| `PATCH /group-invitations/:id` | `{ action: accept \| decline }` | 200 `{ id, status, respondedAt }` · 404 `invitation_not_found` · 409 `{ reason: 'not_pending', status }` |
| `DELETE /group-invitations/:id` | — | 200 `{ id, cancelled }` · 403 `not_allowed` · 404 · 409 `not_pending` |
| `GET /group-suggestions` | `cursor`, `limit` | `CursorPage<GroupSuggestion>` (las mías, más nuevas primero) |
| `POST /group-suggestions` | `{ name, description?, sports: SportSlug[], type?, municipalityId? }` | 201 `GroupSuggestion` · 400 · 403 `no_profile` · 429 `{ reason: 'too_many_pending_suggestions', max: 3 }` |

### Públicos (`/api/public/*`, sin auth)

| Método y ruta | Entrada | Respuesta |
|---|---|---|
| `GET /groups` | los mismos filtros salvo `mine` (→ 400), con `sort=name\|members` | `CursorPage<GroupSummary>` (solo públicos y activos, `membership: null`) |
| `GET /groups/:slug` | — | `PublicGroupDetail` (sin lista de miembros) · 404 privado / inactivo / inexistente |

Sitemap y `<head>` de la ficha pública (`SportsOrganization`): [FEATURE_SEO.md](FEATURE_SEO.md).

### Panel (`/api/webadmin/*`, `withAdmin`)

| Método y ruta | Entrada | Respuesta |
|---|---|---|
| `GET /group-suggestions` | `status=all\|pending\|approved\|rejected`, `limit`, `offset` | `PaginatedData<AdminGroupSuggestion>`: pendientes primero (más antiguas), luego revisadas (más nuevas) |
| `GET /group-suggestions/:id` | — | `AdminGroupSuggestion` |
| `PATCH /group-suggestions/:id` | `{ action: 'approve', group?: Partial<GroupPayload>, ownerUserId? }` · `{ action: 'reject', note? }` | 200 `{ suggestion, group: { id, slug, name } }` · 200 `{ suggestion }` · 400 campos / `owner_unavailable` · 404 · 409 `not_pending` |
| `GET /groups` | `search` (nombre o slug), `status=all\|active\|inactive`, `limit`, `offset` | `PaginatedData<AdminGroup>` |
| `POST /groups` | `GroupPayload` (`name` y `sports` obligatorios) + `ownerUserId` | 201 `AdminGroup` · 400 `{ field }` / `owner_unavailable` |
| `GET /groups/:id` | — | `AdminGroup` (también inactivos) |
| `PATCH /groups/:id` | cualquier subconjunto de `GroupPayload` + `isActive?` | 200 `AdminGroup`. `sports` sustituye todos. Un grupo `local` necesita municipio |
| `DELETE /groups/:id` | — | 200 `{ id, isActive: false }` (borrado lógico) |
| `GET /groups/:id/members` | `status`, `search`, `limit`, `offset` | `PaginatedData<AdminGroupMember>` (sin filtro de bloqueos) |
| `PATCH /groups/:id/members` | `{ userId, role: owner \| admin \| member }` | 200 `{ groupId, userId, role, changed }`. Añade a la persona si no era miembro. `owner` transfiere (el anterior pasa a admin). 409 `owner_required` al degradar al owner directamente |

`GroupPayload` = `{ name, description, type, municipalityId, sports: (SportSlug | { sport,
levels?, disciplines?, isPrimary? })[], visibility, joinPolicy, maxMeetupParticipants (1–1000),
attendanceEnabled, sexes (null \| ['male'\|'female'\|'other']), websiteUrl, instagramUrl (http/https),
metaDescription, showJoinConfirmation }`. Se valida con `parseGroupPayload` de `@rutamigo/config`.

## Notificaciones

| Tipo | Para | Cuándo | `related_*` | `action_url` | `data` |
|---|---|---|---|---|---|
| `group_join_request` | owner y admins (no bloqueados) | solicitud en grupo `approval` | `group` / id | `/private/groups/{slug}?tab=requests` | `groupId, groupSlug, groupName` |
| `group_join_approved` | quien pidió | aprobada | `group` / id | `/private/groups/{slug}` | ídem |
| `group_role_changed` | la persona | promote, demote, transfer o cambio desde el panel | `group` / id | `/private/groups/{slug}` | ídem + `role` |
| `group_invitation` | invitado | nueva invitación | `group_invitation` / id | `/private/groups/{slug}` | ídem + `invitationId` |
| `group_suggestion_approved` | quien sugirió | aprobada | `group` / id | `/private/groups/{slug}` | `suggestionId, groupId, groupSlug, groupName` |
| `group_suggestion_rejected` | quien sugirió | rechazada | `group_suggestion` / id | `/private/groups/suggestions` | `suggestionId, name, note` |

Las de admins del panel (`group_suggestion_*`, cambio de rol desde el panel) van con `actor_id` nulo.

## Código

| Dónde | Qué |
|---|---|
| `packages/config/src/groups.ts` | Límites, estados, acciones, `canManageMember`, tipos, `parseGroupSuggestionPayload`, `parseGroupPayload`, `parseGroupSports`, `slugifyGroupName` |
| `packages/config/src/social.ts` | `NOTIFICATION_TYPES` con los tipos de grupos |
| `apps/backend/src/lib/groups.ts` | Lectura, visibilidad, búsqueda, overview, lista de miembros, `refreshMemberCount`, slugs |
| `apps/backend/src/lib/group-members.ts` | Unirse, salir, gestionar y expulsar |
| `apps/backend/src/lib/group-invitations.ts` | Invitaciones |
| `apps/backend/src/lib/group-suggestions.ts` | Sugerencias y su revisión |
| `apps/backend/src/lib/admin-groups.ts` | Alta con owner (`createGroupInTx`), edición, borrado lógico, miembros del panel |
| `apps/backend/src/lib/group-api.ts` | Filtros de búsqueda (incl. `near`) y respuestas comunes |
| `apps/backend/src/__tests__/unit/api/groups.test.ts`, `group-invitations-suggestions.test.ts`, `webadmin-groups.test.ts`, `unit/lib/group-rules.test.ts` | Tests (`src/__tests__/group-fakes.ts`: grupo en memoria para las rutas) |

## Pendiente

- Imágenes de grupo: backend hecho (ver [FEATURE_IMAGES.md](FEATURE_IMAGES.md)); subida en la web y el panel pendiente.
- Imágenes de grupo (`group_images`, `main_image_path_base`): sin endpoints todavía.
- Sin expulsión directa desde el panel (se puede desactivar el grupo o cambiar roles).
- Si se borra el perfil del owner, el grupo queda sin owner (`ON DELETE CASCADE`) hasta que el
  panel asigne uno con `PATCH /webadmin/groups/:id/members`, y `member_count` no se recalcula
  hasta el siguiente cambio de miembros de ese grupo.

## Panel de administración

Dos secciones en el menú del panel (`apps/webadmin`), solo con `/api/webadmin/*`:

- **Sugerencias** (`/group-suggestions`): lista filtrable por estado (por defecto pendientes) con
  quien la propuso, deportes, tipo, municipio y fecha. *Revisar* abre el formulario del grupo
  rellenado con la sugerencia (el primer deporte es el principal) y el propietario (por defecto quien
  la sugirió, o *Otra persona* buscando en `/webadmin/users`). *Aprobar y crear grupo* envía
  `{ action: 'approve', group, ownerUserId? }` y enlaza el grupo creado (`/groups?id=…`).
  *Rechazar* pide confirmación con una nota opcional.
- **Grupos** (`/groups`): lista paginada con búsqueda (nombre o slug) y filtro activos/inactivos;
  *Nuevo grupo* (propietario obligatorio), *Editar* (PATCH con todos los campos), *Desactivar* /
  *Reactivar* con confirmación (DELETE lógico / `isActive: true`) y *Miembros*: búsqueda, filtro por
  estado, cambio de rol por fila y *Asignar* a otra persona. Pasar a `owner` pide confirmación
  (el anterior pasa a admin); el 409 `owner_required` se explica en la propia pantalla.

Un único `GroupForm` (`src/components/GroupForm.tsx`) para aprobar, crear y editar: valida con
`parseGroupPayload` antes de enviar y muestra bajo cada campo los `400 { field, code }` del backend.
Municipio y personas se buscan con `SearchSelect` (`/webadmin/municipalities`, `/webadmin/users`).
Etiquetas, consultas y mapeo de errores en `src/lib/groups.ts`; tests en
`src/__tests__/group-suggestions.test.tsx`, `groups.test.tsx` y `groups-lib.test.ts`.

## Web

Solo `privateApi` en `/private/*` y `publicApi` en las páginas públicas.

| Ruta | Qué hay |
|---|---|
| `/private/groups?tab=mine\|discover` | **Mis grupos**: invitaciones recibidas arriba (Aceptar / Rechazar en la tarjeta; solo si hay) y mis grupos (`mine=true`) con mi rol. **Descubrir**: `GroupFilters` (nombre, deporte, modalidad, nivel, municipio + zona: ese municipio · cerca con radio 10–200 km (`near` + `radiusKm`) · su provincia (`provinceCode`)) en la URL con `useUrlFilters`, chips quitables, scroll infinito y estados vacíos. Orden **Nombre · Más miembros** (botones `aria-pressed`, `?sort=members` en la URL con `useUrlParam`; no cuenta como filtro aplicado; `groupListParams` / `readGroupSort`). CTA "Sugerir un grupo" y enlace a mis sugerencias |
| `/private/groups/[slug]` | `overview`: hero (iniciales en el color del deporte principal, tipo, municipio, miembros, privado / con aprobación, `SportBadge` con niveles y modalidades), descripción y enlaces, tarjeta de miembros (12 avatares → página de miembros; solicitudes pendientes para managers), "Próxima cita" y "Citas" vacías hasta el bloque 4. Salir al final tras `ConfirmDialog`; al owner se le explica `owner_must_transfer` / `owner_cannot_leave` (con enlace a miembros). `?tab=requests` (notificación) redirige a `members?tab=requests`. 404 → "no disponible" |
| `/private/groups/[slug]/members?tab=active\|requests\|invitations` | Activos para todos; Solicitudes e Invitar solo owner/admin (con contador de pendientes). Botones por fila según `canManageMember` (nunca sobre uno mismo): aprobar, rechazar, hacer/quitar admin, pasar propiedad y expulsar (estos dos con `ConfirmDialog`). Invitar: sin texto lista tus amigos (`/friends`), con texto busca personas (`/users?q=`); debajo, invitaciones pendientes del grupo con Retirar |
| `/private/groups/suggestions` | Mis sugerencias con estado (en revisión · aprobada · rechazada), nota del equipo y enlace al grupo creado |
| `/private/groups/suggestions/new` | Formulario (nombre, descripción, deportes del catálogo, tipo, municipio con `MunicipalityPicker`, obligatorio si es `local`). Valida con `parseGroupSuggestionPayload`, muestra los `400 { field, code }`, guard de cambios sin guardar y el 429 como mensaje traducido |
| `/groups`, `/groups/[slug]` | Públicas (SEO: metadatos traducidos, canónica y alternates; `/groups` en el sitemap, los slugs todavía no). Mismos filtros; ficha con "Únete en Rutamigo" → `/login?next=/private/groups/{slug}` (o directo si ya hay sesión) |

Acción del subfooter (`groupPrimaryAction`, `lib/groups.ts`):

| Estado | Subfooter |
|---|---|
| Miembro activo | Chat (`/private/chat/{conversationId}` si el overview lo trae; sin él —API antigua o `null`— `/private/chat?group=` vía `ChatResolver`; `entityChatPath`, `lib/chat.ts`) + Crear cita (`/private/meetups/new?group=`); owner/admin también Gestionar |
| Invitación pendiente (gana a una solicitud) | Rechazar · Aceptar invitación |
| Solicitud pendiente | Cancelar solicitud |
| Fuera, grupo `approval` | Pedir unirme |
| Fuera, grupo `open` | Unirme |

- **`useGroupMembership(groupId)`** (`hooks/`): única puerta a unirse (`POST /members`), salir y
  cancelar solicitud (`DELETE /members`) y responder invitaciones (`PATCH /group-invitations/:id`).
  Una acción a la vez, toasts de éxito y errores traducidos desde `details.reason`
  (`groupErrorKey`). Nunca falla en silencio.
- **`useJoinConfirmation(showJoinConfirmation, join)`**: `always` → diálogo siempre, `ask` →
  diálogo con "No volver a preguntar" (`ra_group_join_skip_confirm` vía `lib/storage.ts`, que no
  lanza nunca), `none` → directo. Vale también para "Pedir unirme".
- **Una sola tarjeta**: `components/groups/GroupCard` (sobre `ListCardShell`, `layout="compact"`
  para invitaciones) con píldora de rol o de estado. Otros compartidos: `GroupHero` / `GroupAbout`,
  `GroupSportBadges`, `GroupFilters`, `JoinConfirmDialog`, `PublicJoinCta`, `GroupStates`.
- Gestión de miembros en `members/useGroupMemberActions.ts` (PATCH / DELETE de miembros, invitar y
  retirar invitaciones), con `busy` por fila.
- Textos en `groups.*` de `messages/{es,en,fr}.json`.
- Tests: `apps/web/src/__tests__/groups.test.tsx`.
- Pendiente en web: imágenes de grupo, citas reales (bloque 4), chat, slugs de grupos en el
  sitemap y metadatos por grupo (necesitarían leer el backend desde el servidor). Una ruta estática
  `/private/groups/suggestions` tapa un grupo con slug `suggestions` (convendría reservarlo en
  `uniqueGroupSlug`).
