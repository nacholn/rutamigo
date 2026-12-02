# Chat (bloque 9): DM entre amigos · grupo · cita

Un **único modelo** para los tres tipos de conversación (Bicicita tenía dos: `messages` para
privados y `group_messages` + `group_message_reads` para grupos). Backend en `apps/backend`,
entrega en tiempo real en `apps/realtime` ([FEATURE_REALTIME.md](FEATURE_REALTIME.md)) y contrato
en `@rutamigo/config` (`chat.ts`, `realtime.ts`).

## Modelo (`1801100000000_chat`)

| Tabla | Qué guarda |
|---|---|
| `conversations` | `kind` (`dm \| group \| meetup`). Grupo: `group_id` UNIQUE (una por grupo). Cita: `meetup_id` UNIQUE (una por cita). DM: par ordenado `dm_user_low < dm_user_high` UNIQUE. CHECK `conversations_kind_columns` ata cada tipo a sus columnas. `last_message_id` / `last_message_at` (orden de la lista y vista previa), `created_at`, `updated_at` (trigger) |
| `conversation_members` | PK `(conversation_id, user_id)`, `joined_at`, `last_read_message_id` (**marca de lectura**), `last_read_at`, `muted_until`, `left_at`. Índice `(user_id, left_at)` |
| `messages` | `id bigserial` (cursor keyset y marca de lectura), `conversation_id`, `sender_id` (SET NULL), `kind` (`user \| system`), `body` (1–2000 caracteres, CHECK), `image_path_base` (carpeta `chats`, UNIQUE), `reply_to_id`, `system_code` + `subject_id` + `data jsonb` (mensajes de sistema), `edited_at`, `deleted_at` + `deleted_by` (borrado lógico). UNIQUE `(conversation_id, id)` = índice keyset |
| `message_reactions` | PK `(message_id, user_id, emoji)`; `emoji` ≤ 16 (la lista blanca está en el config) |

CHECKs de `messages`: un mensaje `system` no tiene remitente, imagen ni respuesta y sí
`system_code`; uno `user` tiene texto o imagen salvo si está borrado; borrado ⇒ `body` e imagen
`NULL`. **La respuesta debe ser de la misma conversación**: FK compuesta `(reply_to_id,
conversation_id) → messages (id, conversation_id) ON DELETE SET NULL (reply_to_id)` (el código lo
comprueba antes y responde 400; la FK es la red de seguridad).

**Ids**: `bigint` que viajan como **cadena** en la API (`"42"`; un número JS pierde precisión por
encima de 2^53). Al publicar, la fila de la conversación se bloquea (`FOR UPDATE`) antes del
`INSERT`, así que los ids de una conversación se asignan y confirman en orden: el keyset y la marca
de lectura nunca se saltan un mensaje que llega tarde.

**Relleno inicial** (idempotente, `ON CONFLICT DO NOTHING`, exportado como `BACKFILL_SQL`): una
conversación por grupo con sus miembros activos y una por cita con organizador + participantes
(+ owner/admins activos del grupo en citas `scheduled`/`in_progress`).

## Quién es miembro

Se sincroniza en `lib/chat-membership.ts`, **dentro de la misma transacción** que el cambio de
origen y **reconciliando** (lee quién debe estar y añade o saca; repetirlo no hace nada).

| Conversación | Miembros | Llamado desde |
|---|---|---|
| Grupo | Miembros **activos** del grupo (los pendientes no) | crear grupo (panel o sugerencia aprobada), unirse (`open` o con invitación), aprobar, aceptar invitación, salir, expulsar, cambio de rol desde el panel |
| Cita | Organizador + participantes **`signed_up` y `waitlisted`** (la cola lee y escribe) + owner/admins activos del grupo de la cita | crear cita, ocurrencias de una serie (worker), apuntarse (también a la cola), salir |
| Grupo → chats de sus citas | Un nuevo owner/admin entra en los chats de las citas `scheduled`/`in_progress` del grupo; al dejar de serlo sale de todas las del grupo en las que no es organizador ni participante | ascender, degradar, transferir, salir, expulsar, panel |
| DM | Las dos personas, siempre | se crea al abrirlo (`POST /conversations/dm`) |

- Salir guarda la fila con `left_at` (se pierde el acceso al historial); volver la reactiva con la
  marca de lectura en el último mensaje (sin "no leídos" de mientras estuvo fuera). Un miembro
  nuevo ve el historial completo.
- **Mensajes de sistema**: `member_joined` / `member_left` (con `subject`) solo en grupos (en las
  citas serían ruido); `meetup_cancelled` (`data.reason` o `data.reasonCode` de una serie) y
  `meetup_reactivated` en las citas. No cuentan como no leídos.
- Cada alta/baja publica `{kind:'membership', scope:'conversation', id, userId, action}`; con
  `removed`, realtime saca los sockets de esa persona de la sala.

## Permisos

**Ver** (si no, 404 `conversation_not_found`, nunca 403): fila de miembro con `left_at IS NULL`;
en grupos, el grupo activo; en DM, **ningún bloqueo en ningún sentido** (un bloqueo hace
desaparecer el DM para los dos: ni lista, ni detalle, ni contador, ni sala; desbloquear lo
devuelve, de solo lectura si ya no sois amigos).

**Escribir** (`permissions.canWrite`; si no, 403 con `reason`):

| Tipo | Regla | `reason` |
|---|---|---|
| DM | amigos y la otra cuenta activa | `not_friends` (dejasteis de ser amigos: historial visible, solo lectura) · `user_not_available` |
| Grupo | siempre | — |
| Cita | no cancelada (terminada sí: para la foto y las gracias) | `meetup_cancelled` |

**Moderar** (`permissions.canModerate`, borrar mensajes de otros): owner/admin del grupo; en citas,
el organizador u owner/admin del grupo. Nunca en DM.

**Bloqueos en grupos y citas**: los mensajes de alguien bloqueado en cualquier sentido (o un
mensaje de sistema sobre esa persona) llegan con `hidden: true`, sin remitente, texto, imagen,
respuesta ni reacciones; tampoco se puede responder a ellos ni reaccionar, no cuentan como no
leídos y la vista previa de la lista sale oculta. Un remitente con la cuenta inactiva sale con
`sender: null` (el texto se conserva).

## Límites (`@rutamigo/config`)

`MESSAGE_MAX_LENGTH` 2000 (puntos de código, como `char_length`), `MESSAGE_PREVIEW_LENGTH` 140,
`EDIT_WINDOW_MINUTES` 15, `CHAT_RATE_LIMIT` 20 mensajes / 10 s por persona (contado en la BD con
el índice `(sender_id, created_at)`, vale con varias instancias), páginas de mensajes 30 (máx. 50),
de conversaciones 20 (máx. 50), `CHAT_UNREAD_CAP` 100 por conversación, `REACTION_EMOJIS` =
👍 ❤️ 😂 😮 😢 🔥 👏 💪. `parseMessageBody` (CRLF → LF, quita caracteres de control, recorta,
1–2000) y `parseMessageId` se usan igual en web y backend.

## Endpoints (`/api/private/*`, `withAuth`)

Sobre `{ success, data | error, details? }`. `:id` no UUID → 400 `{ field: 'id' }`; `messageId`
no válido → 400 `{ field, code: 'invalid' }`.

| Método y ruta | Entrada | Respuesta |
|---|---|---|
| `GET /conversations` | `kind=dm\|group\|meetup`, `cursor`, `limit` | `CursorPage<ConversationSummary>`, actividad más reciente primero (keyset `(COALESCE(last_message_at, created_at), id)`). **Una sola consulta**. Los DM vacíos no salen · 400 `kind` / `cursor` |
| `GET /conversations/:id` | — | `ConversationDetail` · 404 |
| `PATCH /conversations/:id` | `{ mutedUntil: ISO futuro \| null }` | `{ conversationId, mutedUntil, isMuted }` · 400 `{ field: 'mutedUntil', code: required \| invalid \| past }` / campo desconocido |
| `POST /conversations/dm` | `{ userId }` | 201 nuevo / 200 existente `ConversationDetail` · 400 `userId` (`code: 'self'`) · 403 `not_friends` \| `no_profile` · 404 `user_not_available` (inexistente, inactiva o bloqueo, sin distinguir) |
| `GET /conversations/:id/messages` | `before=<id>` \| `after=<id>` (no los dos), `limit` | `ChatMessagePage { items, hasMore }`, **siempre de más antiguo a más nuevo**. Sin cursor: los más nuevos; `before`: más antiguos (subir); `after`: los siguientes (puesta al día al reconectar; repetir mientras `hasMore`) |
| `POST /conversations/:id/messages` | `{ body, replyToId? }` | 201 `ChatMessage` · 400 `body` (`required \| too_long \| invalid`) / `replyToId` (`invalid \| not_found`: de otra conversación, borrado, oculto o de sistema) · 403 solo lectura · 404 · 429 `{ reason: 'rate_limited', retryAfter }` (segundos) |
| `POST /conversations/:id/images` | multipart `image` (1, ≤ 10 MB) + `body?` (pie) + `replyToId?` | 201 `ChatMessage` con `imagePathBase` · errores de archivo de [FEATURE_IMAGES.md](FEATURE_IMAGES.md) (`required \| too_many \| invalid_image`, 413 `too_large`) · campo desconocido 400 · mismos 403/404/429 (comprobados **antes** de procesar la foto; si el mensaje no se guarda, se borran los archivos) |
| `PATCH /conversations/:id/messages/:messageId` | `{ body }` | 200 `ChatMessage` (`editedAt`) · 403 `not_message_author` / solo lectura · 404 `message_not_found` · 409 `edit_window_closed { minutes }` \| `message_deleted` |
| `DELETE /conversations/:id/messages/:messageId` | — | 200 `{ id, conversationId, deleted: true }` (idempotente; borra texto, imagen —archivos tras el commit— y reacciones) · 403 `not_allowed` · 404 |
| `PUT·DELETE /conversations/:id/messages/:messageId/reactions` | `{ emoji }` | 200 `{ messageId, reactions }` (idempotente) · 400 `{ field: 'emoji', code: 'invalid', allowed }` · 403 solo lectura (solo al añadir) · 404 (borrado, oculto, de sistema) |
| `POST /conversations/:id/read` | `{ messageId }` | 200 `{ conversationId, lastReadMessageId, unreadCount, chat: { conversations, messages } }`. La marca **solo avanza** (`GREATEST`); el mensaje debe ser de la conversación (400 `messageId` `not_found`). Al llegar al último mensaje marca leídas las notificaciones de esa conversación |
| `GET /chat/unread-count` | — | `{ conversations, messages }`: conversaciones visibles y **no silenciadas** con no leídos, y su total (cada una hasta 100) |

Enviar un mensaje mueve tu propia marca de lectura hasta él.

### Tipos (`packages/config/src/chat.ts`)

```ts
ChatSender = { userId, name, avatarPathBase }
ChatMessage = { id: string, conversationId, kind: 'user'|'system', sender: ChatSender|null,
  subject: ChatSender|null, body, imagePathBase, replyTo: ChatReplyPreview|null,
  systemCode, data, reactions: { emoji, count, reactedByMe }[], editedAt, deletedAt, createdAt, hidden }
ChatReplyPreview = { id, sender, body (≤140), hasImage, deleted, hidden }
ChatMessagePreview = { id, kind, senderId, senderName, body (≤140), hasImage, systemCode,
  subjectName, deleted, hidden, createdAt }
ConversationSummary = { id, kind, otherUser: UserSummary|null (dm), group: { id, slug, name,
  mainImagePathBase, memberCount }|null, meetup: { id, slug, title, sport, startsAt, timezone,
  status, mainImagePathBase, group }|null, lastMessage: ChatMessagePreview|null, activityAt,
  unreadCount, mutedUntil, isMuted }
ConversationDetail = ConversationSummary & { permissions: { canWrite, reason, canModerate },
  membership: { joinedAt, lastReadMessageId, lastReadAt } }
```

Botones en la web: editar = mío, `kind: 'user'`, no borrado y < 15 min; borrar = mío o
`permissions.canModerate` (grupo/cita); reaccionar/responder = `canWrite` y no `hidden`.

## Tiempo real

El backend publica en `ra_events` (en la transacción: se entrega en el `COMMIT`) **solo ids**:

```json
{ "kind": "message", "conversationId": "<uuid>", "messageId": "42", "action": "new|edited|deleted|reaction",
  "actorId": "<uuid>", "emoji": "👍", "added": true }      // los tres últimos solo en reaction
{ "kind": "membership", "userId": "<uuid>", "scope": "conversation", "id": "<uuid>", "action": "added|removed" }
```

`apps/realtime` lee el mensaje **una vez** (`loadMessageFanout`: mensaje, tipo, miembros activos y
bloqueos de los implicados) y lo adapta a cada destinatario (`hidden`, `reactedByMe`):

| Evento | A quién | Payload |
|---|---|---|
| `message:new` · `message:edited` | sockets en `conversation:<id>` (tras `conversation:join`) | `{ conversationId, kind, message: ChatMessage }` — el mensaje completo, sin otra petición |
| `message:deleted` | sala | `{ conversationId, kind, messageId }` |
| `message:reaction` | sala (no a quien no ve el mensaje) | `{ conversationId, kind, messageId, reactions: { emoji, count }[], actorId, emoji, added }` (`reactedByMe` = `added` si `actorId` soy yo) |
| `conversation:activity` | `user:<id>` de cada miembro (para la lista) | `{ conversationId, kind, lastMessageId, lastMessageAt, preview: ChatMessagePreview \| null }` en `new`, y en `edited`/`deleted` del último mensaje. `preview: null` si el remitente está bloqueado con ese miembro |
| `badge:update { notifications, friendRequests, chat }` | cada miembro salvo el remitente, agrupado por persona (250 ms) | `chat` = conversaciones con no leídos, misma regla que `GET /chat/unread-count` (un test compara las dos SQL) |

Los eventos de una conversación se entregan **en orden de id** (cadena de promesas por
conversación en realtime). La web debe insertar por id y deduplicar (un `new` puede llegar
después de haber pedido `after`). Tras reconectar: `GET …/messages?after=<último id>` y
`GET /chat/unread-count`. El "escribiendo" (`typing`) ya se reenvía en la sala.

## Notificaciones

Tras el commit, **una sola llamada** a `notify()` con todos los destinatarios (Bicicita
notificaba uno a uno en un bucle): miembros activos salvo quien escribe, los silenciados
(`muted_until` futuro) y quien ya leyó hasta ese mensaje. `notify()` quita además bloqueos,
cuentas inactivas y preferencias `inApp` desactivadas.

| Tipo | Conversación | `data` |
|---|---|---|
| `message` | DM | `conversationId` |
| `group_message` | grupo | `conversationId, groupId, groupSlug, groupName` |
| `meetup_message` | cita | `conversationId, meetupId, meetupSlug, title, startsAt` |

`relatedType: 'conversation'`, `relatedId` = id de la conversación, `actionUrl` =
`/private/chat/{conversationId}`. Son agrupables: mientras no la leas (6 h), cada mensaje nuevo
actualiza la misma fila (`data.count`, último remitente como actor). Nunca se borran por mensaje;
se marcan leídas al leer la conversación hasta el final (`POST …/read`). No hay "presencia en la
conversación" en el backend: quien tiene el chat abierto marca leído y su notificación desaparece.

## Defectos de Bicicita corregidos

| Bicicita | Rutamigo |
|---|---|
| Dos modelos (`messages`, `group_messages`) | Un modelo para DM, grupo y cita |
| Lista de conversaciones N+1 (2 consultas por amigo y por grupo) | Una consulta con `LATERAL` |
| DM a no amigos invisibles para quien los recibía | Solo entre amigos; al dejar de serlo, solo lectura con historial |
| Paginación por offset inestable con inserciones en vivo | Keyset por id (`before` / `after`), ids en orden de commit |
| `group_message_reads`: una fila por mensaje y persona | Marca de lectura por miembro (`last_read_message_id`) |
| Sin índice compuesto | UNIQUE `(conversation_id, id)` + `(sender_id, created_at)` |
| POST de grupo notificando uno a uno | Un `notify()` agrupable por conversación |
| `replyToMessageId` sin comprobar que fuese del mismo grupo | Comprobado en código + FK compuesta |
| `imageUrl` arbitraria | Subida propia (`chats`, sharp, nombre aleatorio) |
| Sin límite de longitud | 2000 en el config y CHECK en la BD |
| Marcar leído sin comprobar pertenencia | Miembro activo y mensaje de esa conversación |
| Notificaciones de grupo con tipo `message` | `message` / `group_message` / `meetup_message` |

## Código

| Dónde | Qué |
|---|---|
| `packages/config/src/chat.ts` | Tipos, límites, `parseMessageBody`, `parseMessageId`, `REACTION_EMOJIS` |
| `packages/config/src/realtime.ts` | `DbMessageEvent`, payloads `message:*`, `conversation:activity` |
| `apps/backend/migrations/1801100000000_chat.mjs` | Tablas, CHECKs, FK de respuesta, índices, `BACKFILL_SQL` |
| `apps/backend/src/lib/chat.ts` | Acceso y permisos, lista y detalle (una consulta), DM, marca de lectura, silencio, `CHAT_UNREAD_SQL` |
| `apps/backend/src/lib/chat-messages.ts` | Páginas, enviar, límite de ritmo, editar, borrar, reacciones, notificación |
| `apps/backend/src/lib/chat-membership.ts` | Sincronización de miembros y mensajes de sistema |
| `apps/backend/src/lib/chat-events.ts`, `chat-api.ts` | `pg_notify` y utilidades de las rutas |
| `apps/backend/src/app/api/private/{conversations,chat}/**` | Rutas |
| `apps/realtime/src/store.ts` (`canJoinConversation`, `loadMessageFanout`, `CHAT_UNREAD_SQL`), `chat.ts`, `server.ts` | Tiempo real |
| `apps/backend/src/__tests__/unit/api/chat.test.ts` (+ `chat-fakes.ts`), `unit/lib/chat.test.ts`, bloques "chat membership sync" en `groups.test.ts`, `meetups.test.ts`, `group-invitations-suggestions.test.ts`; `apps/realtime/src/__tests__/*` | Tests |

Los flujos críticos (sincronización de grupo y cita con cola y gestores, mensajes de sistema,
keyset, respuesta a otra conversación rechazada por la FK, CHECKs, marca de lectura, agrupación de
notificaciones, solo lectura tras dejar de ser amigos, bloqueo, `NOTIFY` en el commit, store de
realtime y relleno idempotente) se ejecutaron una vez contra el Postgres local con un test temporal
que después se borró junto con sus filas.

## Pendiente

- Web (`/private/chat`, `/private/chat/{conversationId}`; los enlaces actuales `?user=` / `?group=`
  deben abrir con `POST /conversations/dm` o buscar la conversación del grupo en la lista).
- Push (bloque 7b) para los mensajes; borrar del disco las fotos de conversaciones borradas en
  cascada (barrido de huérfanos del worker).
- Multi-pestaña: leer en una pestaña no avisa a las otras del nuevo contador (lo recogen al
  recuperar el foco).

## Web

Hecho (resuelve el primer punto de "Pendiente"). Todo en `apps/web/src`, solo `privateApi`.

### Páginas

| Ruta | Qué |
|---|---|
| `/private/chat` | Lista (`ChatList`): chips Todas · Amigos (`dm`) · Grupos · Citas (`?kind=`), una columna, scroll infinito (keyset). Fila (`ConversationRow`): avatar (persona / imagen del grupo / tinte del deporte de la cita), título, hora, vista previa traducida (`Tú: …`, `Ana: …`, foto, oculto, borrado, sistema), no leídos (`99+` por encima de 99; el backend corta en 100) e icono de silenciado (sin burbuja). Vacía: CTA "Buscar gente" / "Explorar grupos" |
| `/private/chat?user=` · `?group=` · `?meetup=` | `ChatResolver`: DM → `POST /conversations/dm`; grupo / cita → recorre `GET /conversations?kind=group\|meetup&limit=50` (máx. 10 páginas) buscando `group.id` / `meetup.id`. Hoy solo es el **respaldo** cuando la ficha no trae `conversationId` (API antigua o `null`); con él, grupo y cita enlazan directo al hilo. Encontrada → `router.replace('/private/chat/{id}')`; si no, explica el motivo (`not_friends`, `user_not_available`, `no_profile`, `conversation_not_found`, red) |
| `/private/chat/{conversationId}` | `ChatThread` a pantalla completa bajo la cabecera (`useImmersiveShell` en `ShellSlots`: el shell no pinta la barra de pestañas mientras está montado, como Bicicita dentro de una conversación) |

Entradas: perfil "Enviar mensaje" (`?user=`), grupo "Chat" y cita "Chat" en la barra inferior.
Grupo y cita usan `entityChatPath(locale, conversationId, target, eligible)` (`lib/chat.ts`): con
`conversationId` → `/private/chat/{conversationId}` directo (sin recorrer la lista); sin él (campo
ausente en una API antigua, o `null`) → `?group=` / `?meetup=` con `ChatResolver` **solo** si la
página cree que estoy dentro (`eligible`: miembro activo del grupo; `inMeetupChat` en la cita:
organizador, apuntado o en cola, u owner/admin activo del grupo); si no, el botón no se pinta.
`chatTargetPath()` construye los enlaces del resolver.

> **Hecho en el backend:** `GroupOverview.conversationId` (`GET /groups/:idOrSlug/overview`: solo
> si soy miembro activo del grupo y de su conversación) y `MeetupDetail.conversationId`
> (`GET /meetups/:id`: solo si soy miembro actual de su conversación), `null` en otro caso. La web
> **ya se salta el recorrido** de `GET /conversations?kind=group|meetup` y enlaza directamente a
> `/private/chat/{conversationId}` (ver Entradas). Son campos opcionales: los clientes antiguos no cambian.

### Hilo

- **Cabecera** (`ThreadHeader`): atrás (sin historial vuelve a la lista), avatar + título enlazado
  al perfil / grupo / cita, subtítulo (amigo "En línea" por presencia, miembros del grupo, deporte y
  fecha de la cita) y menú de silencio: 1 h, 8 h, 1 día o "hasta que lo vuelva a activar"
  (`MUTE_FOREVER = 9999-12-31T00:00:00Z`: la API exige un instante futuro; un año ≥ 9999 se muestra
  como silenciado sin fecha) → `PATCH { mutedUntil }`, toast y refresco del contador.
- **Mensajes** (`useConversationMessages`, reductor `messagesReducer` en `lib/chat.ts`): primera
  página (la más nueva) → `before=<primer id>` al acercarse arriba (o con el botón) conservando la
  posición → `conversation:join` al montar (`conversation:leave` al desmontar) y, **tras cada ack del
  join** (la primera vez y en cada reconexión), puesta al día `after=<último id>` repitiendo mientras
  `hasMore` (máx. 10 páginas; si hay más, recarga la página más nueva). También al recuperar el foco.
  Todo se inserta por id y se deduplica (`mergeMessages`; ids bigint comparados como cadenas), así que
  el eco en tiempo real de mi propio POST o un `new` que llega después del `after` nunca se duplica.
- **En vivo**: `message:new|edited` (upsert), `message:deleted` (borrado lógico local),
  `message:reaction` (contadores; `reactedByMe` solo cambia si `actorId` soy yo). Filtrado por
  `conversationId`.
- **Lista de mensajes** (`MessageList`, `role="log"` + `aria-live="polite"`): separadores de día
  (Hoy / Ayer / fecha), burbujas agrupadas (mismo remitente, < 5 min), sistema centrado
  (`SystemMessage`: `member_joined`, `member_left`, `meetup_cancelled` con motivo,
  `meetup_reactivated`), ocultos ("Mensaje de una persona bloqueada"), borrados, "editado", cita de
  respuesta (al tocarla salta al original si está cargado; si no, aviso), fotos con `Lightbox`,
  reacciones (`ReactionBar`). Se pega abajo si estabas abajo; si no, botón "Ir a los mensajes nuevos".
- **Aspecto** (diseño en [CHAT_UX.md](../guides/CHAT_UX.md)): tokens `--chat-*` (mía en tinte coral
  claro, ajena en tarjeta), cola solo en la última burbuja del grupo (`tail`, calculado en
  `MessageList` con `groupsWithPrevious` sobre el siguiente), nombre de color estable por persona
  dentro de la primera (`senderNameClass`), avatar junto a la última, hora y ✓ (enviado) / reloj
  (enviando) flotando al final del texto (`BubbleText`), foto a sangre con la hora encima, 1–3
  emojis grandes sin burbuja (`isEmojiOnly`), reacciones solapadas al borde, destello `ra-flash` al
  saltar a una cita, entrada `ra-bubble-in` solo en lo que llega en vivo, fondo con el patrón de la
  «r» (`ra-chat-wallpaper`, `public/chat-pattern.svg`; color del deporte en citas) y botón "ir
  abajo" circular con contador de nuevos. Tests en `__tests__/chat-bubbles.test.tsx`.
- **Composer** (`Composer`): píldora flotante con adjuntar dentro y Enviar Sun al lado
  (`data-ready` con contenido); respuesta (`ReplyChip`, color de la persona), edición, foto y avisos
  en una tarjeta encima. Háptica al enviar.
- **Cabecera** (`ThreadHeader`): "escribiendo…" en el subtítulo (`useTypingText`); silencio con
  `ActionMenu`. En grupos y citas, `TypingIndicator` pinta una burbuja con tres puntos.
- **Tarjeta fijada** (`PinnedMeetupCard` / `ThreadPin`): en citas, `GET /meetups/:id` (punto de
  encuentro, plazas, mi estado, motivo de cancelación) y "Me apunto" con `useMeetupActions.join`;
  en grupos, la próxima cita (`GET /meetups?groupId=&limit=1`); plegable por conversación.
- **Gestos** (`MessageBubble` + `useSwipe`): deslizar a la derecha = responder, doble toque = primera
  reacción, pulsación larga / clic derecho / "…" = `ActionMenu` (reacciones, responder, copiar,
  editar, eliminar). `MessageMenu` y `ReactionPicker` se borraron.
- **Lista** (`ChatList`, `ConversationRow`): filas densas sobre una superficie, buscador local
  (`matchesSearch`, sin acentos), deslizar (`SwipeRow`) derecha = `POST …/read` con el último id,
  izquierda = silenciar para siempre / activar; las mismas acciones en el menú de la fila.
- **Dos paneles** (`ChatPanes`, `app/[locale]/private/chat/layout.tsx`): desde `lg`, lista fija a la
  izquierda (fila activa por la ruta) y el hilo o `PickConversation` a la derecha; en móvil cada
  página a pantalla completa y el hilo entra con `ra-slide-in`. Tests en `chat.test.tsx` (bloques
  "chat redesign") y `ui-base.test.tsx`.
- **Acciones** (`ActionMenu` desde `MessageBubble`: botón "…" accesible con teclado, pulsación larga
  o clic derecho; hoja inferior con puntero grueso, menú Radix con ratón): reacciones `REACTION_EMOJIS` (PUT/DELETE), copiar,
  responder, editar (mío, < `EDIT_WINDOW_MINUTES`; el texto pasa al composer; 409 → aviso con los
  minutos) y borrar (mío, o moderador en grupo/cita) con `ConfirmDialog`. Reglas en `canEditMessage`,
  `canDeleteMessage` y `canInteract` (se puede escribir y el mensaje no está oculto, borrado ni es de
  sistema).
- **Composer** (`Composer`): textarea autoajustable; en escritorio Intro envía y Mayús+Intro salta
  línea (con puntero grueso Intro es salto de línea); contador a partir de 1800 caracteres; Enviar
  desactivado si está vacío o pasa de 2000 (`parseMessageBody`); chip de respuesta; una foto con pie
  (`normalizeImageFile` antes de subir → `POST …/images` multipart). **Optimista** (`useChatActions`):
  burbuja pendiente al instante, sustituida por la del servidor; si falla, "No se ha enviado: motivo"
  con Reintentar / Descartar. 429 `rate_limited` → aviso "Espera N s" (`retryAfter`); 403 → se vuelve
  a pedir el detalle y aparece el banner.
- **Solo lectura** (`ReadOnlyBanner`, en lugar del composer): `not_friends`, `user_not_available`,
  `meetup_cancelled` (cualquier otro motivo → texto genérico). Sin menú de acciones.
- **Escribiendo** (`useTyping`): `typing { isTyping: true }` como mucho cada 2 s mientras tecleas;
  `false` tras 3 s sin teclear, al enviar, al perder el foco y al salir. Se muestra "Ana está
  escribiendo…" (nombre del DM o del último mensaje de esa persona) y caduca a los 6 s sin noticias o
  en cuanto llega su mensaje.
- **Leído** (`useReadWatermark`): con la pestaña visible y el hilo abajo, `POST …/read` con el último
  id (espera 300 ms, solo hacia delante, nunca lo ya leído según `membership.lastReadMessageId`); la
  respuesta pone `chat.conversations` en la pestaña Chat.

### Tiempo real y contadores

- `RealtimeContext`: `SERVER_EVENTS` incluye `message:reaction` y `conversation:activity`; al
  reconectar pide también `GET /chat/unread-count`. Presencia en un `PresenceStore` externo
  (`presence:snapshot` / `presence:update`; se vacía al desconectar), leída con `usePresence(userId)`.
- `useChatBadge` (`ChatBadgeSync`, montado en `PrivateShell`): `unread-count` al montar y al recuperar
  el foco; `badge:update { chat }` lo mantiene en vivo.
- Lista en vivo (`useConversationList`): `conversation:activity` → `applyActivity` sube la fila y
  actualiza vista previa y hora; no leídos +1 solo si es un mensaje de usuario visible de otra
  persona y la conversación no está silenciada ni abierta (tope 100). La edición o el borrado del
  último mensaje no la mueven. Una conversación que no está cargada (DM nuevo, grupo recién unido) y
  cada reconexión → primera página fusionada sin skeleton (`mergeFreshConversations`, 300 ms).

### Defectos de Bicicita corregidos (web)

| Bicicita | Rutamigo |
|---|---|
| `typing` emitido pero nunca escuchado | Emitido con throttle y mostrado, con caducidad |
| Paginación por offset | Keyset `before` / `after` por id |
| Sin puesta al día al reconectar | `after=<último id>` tras cada join y al recuperar el foco |
| Duplicados entre la respuesta del POST y el socket | Inserción por id con deduplicación |
| `chat-messages/page.tsx` de 2767 líneas | `ChatThread` + componentes y hooks pequeños |
| Textos fijos en el código | `chat.*` en es / en / fr |

### Código y tests

`components/chat/*` (ChatList, ConversationRow, ConversationAvatar, ChatResolver, ChatThread,
ThreadHeader, PinnedMeetupCard, ChatPanes, MessageList, MessageBubble, PendingBubble, SystemMessage,
ReactionBar, Composer, ReplyChip, TypingIndicator, ReadOnlyBanner), `components/ui/{IconButton,ActionMenu,Sheet,SwipeRow}.tsx`,
`hooks/{useSwipe,usePointerCoarse,useMediaQuery}.ts`, `lib/haptics.ts`,
`hooks/{useConversationMessages,useChatActions,useTyping,useReadWatermark,useConversationList,useChatBadge,usePresence}.ts`,
`lib/{chat,chat-api}.ts`, `app/[locale]/private/chat/{page,ChatView}.tsx` y
`app/[locale]/private/chat/[conversationId]/page.tsx`. `ComingSoon` y `private.soon.*` se borraron
(el chat era su último uso).

Tests: `__tests__/chat.test.tsx` (helpers; lista ordenada y en vivo; entradas DM y grupo; hilo:
anteriores por keyset, puesta al día con deduplicación, eventos en vivo, sistema/oculto/borrado,
composer, envío optimista con reintento y 429, banner por motivo, escribiendo, marca de lectura,
silencio, editar/responder/borrar/reaccionar) y el bloque "chat over realtime" de
`__tests__/realtime.test.tsx` (contador desde `badge:update` y `unread-count`, reenvío de los eventos
nuevos, presencia).
