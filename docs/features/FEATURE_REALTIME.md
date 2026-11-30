# Tiempo real (bloque 8, `apps/realtime`)

Servicio Socket.IO aparte que empuja a la web lo que pasa en la base de datos: notificaciones
nuevas, contadores (badges), presencia de amigos y, cuando llegue el chat, mensajes y "escribiendo".
Sustituye al Socket.IO de Bicicita metido en el servidor de Next.

## Arquitectura

```
backend (Next API)                         apps/realtime (Node, :3003)                     web
─────────────────                          ───────────────────────────                     ───
notify() ─► INSERT notifications
         └► SELECT pg_notify('ra_events', payload)
                 │
           PostgreSQL ── NOTIFY ra_events ──► PgEventListener (pg.Client dedicado,
                                                LISTEN, reconexión con backoff)
                                                   │ parseDbEvent()
                                                   ▼
                                              handleEvent()
                                               ├ notification → io.local.to('user:<id>')
                                               │     notification:new {id,type,collapsed}
                                               │     + badge:update (1 consulta, debounce 250 ms)
                                               ├ membership removed → sockets del usuario
                                               │     salen de '<scope>:<id>'
                                               └ message → 1 SELECT (loadMessageFanout) →
                                                     message:* a 'conversation:<id>' (por persona),
                                                     conversation:activity + badge:update {chat}
                                                     a 'user:<id>' de cada miembro
                                                   │
                                  Socket.IO rooms: user:<id> (automática)        RealtimeProvider
                                                   conversation:<id> (tras       ├ setBadges()
                                                   comprobar en BD)              ├ on(event, handler)
                                                   │ ◄────── WebSocket ────────► └ catch-up al reconectar
                          (varias réplicas: @socket.io/postgres-adapter sobre NOTIFY 'socket.io#…')
```

- La BD es la fuente de verdad. Un evento perdido (servicio caído, socket desconectado) no rompe
  nada: la web vuelve a pedir los contadores al reconectar y al recuperar el foco.
- El servicio **solo lee** de la BD: perfiles, notificaciones, solicitudes, amistades, bloqueos y
  las tablas del chat (`conversations`, `conversation_members`, `messages`, `message_reactions`).

## Contrato (`packages/config/src/realtime.ts`)

Canal `RA_EVENTS_CHANNEL = 'ra_events'`, ruta `REALTIME_PATH = '/socket.io'`, puerto
`REALTIME_DEFAULT_PORT = 3003`, salas `realtimeRooms.{user,conversation,group,meetup}`.

### Eventos de BD (`DbEvent`, payload de `pg_notify`, < 8000 bytes)

| `kind` | Forma | Qué hace realtime |
|---|---|---|
| `notification` | `{ kind, userId, id, type }` (una por fila guardada; un `id` repetido = agrupada) | `notification:new` + `badge:update` a `user:<userId>` |
| `membership` | `{ kind, userId, scope: 'group'\|'meetup'\|'conversation', id, action: 'removed'\|'added' }` | `removed`: los sockets de ese usuario salen de `<scope>:<id>`. `added`: nada (el cliente se une él mismo) |
| `message` | `{ kind, conversationId, messageId, action: 'new'\|'edited'\|'deleted'\|'reaction', actorId?, emoji?, added? }` (los tres últimos solo en `reaction`) | Lee el mensaje una vez y emite `message:*` a la sala, `conversation:activity` a cada miembro y `badge:update` (ver [FEATURE_CHAT.md](FEATURE_CHAT.md)). En orden por conversación |

Payload mal formado o `kind` desconocido → se ignora (log `db_event_invalid`).

### Servidor → cliente (`ServerToClientEvents`)

| Evento | Payload | Cuándo |
|---|---|---|
| `notification:new` | `{ id, type, collapsed }` | Notificación guardada. `collapsed` = el id ya se vio (sustituir la fila, no añadir) |
| `badge:update` | `{ notifications, friendRequests, chat }` | Tras notificaciones, mensajes nuevos o borrados (a los demás miembros) y salidas de una conversación (agrupado por usuario en 250 ms, una consulta). Mismas reglas de conteo que `notifications/unread-count`, `friend-requests/count` y `chat/unread-count` (`chat` = conversaciones) |
| `message:new` · `message:edited` | `{ conversationId, kind: 'dm'\|'group'\|'meetup', message: ChatMessage }` | Mensaje completo, adaptado a quien lo recibe (`hidden` por bloqueos, `reactedByMe`). Solo a sockets en `conversation:<id>` |
| `message:deleted` | `{ conversationId, kind, messageId }` | Borrado lógico |
| `message:reaction` | `{ conversationId, kind, messageId, reactions: { emoji, count }[], actorId, emoji, added }` | Reacción añadida o quitada (no a quien tiene el mensaje oculto) |
| `conversation:activity` | `{ conversationId, kind, lastMessageId, lastMessageAt, preview: ChatMessagePreview \| null }` | A `user:<id>` de cada miembro: mensaje nuevo (o editado/borrado si es el último). `preview: null` si el remitente está bloqueado con ese miembro |
| `typing` | `{ conversationId, userId, isTyping }` | Otro miembro de una sala de conversación escribe |
| `presence:snapshot` | `{ online: string[] }` | Al conectar: amigos conectados ahora mismo |
| `presence:update` | `{ userId, online }` | Un amigo abre su primer socket o cierra el último |
| `auth:expired` | — | El token caducó; el servidor desconecta justo después |

### Cliente → servidor (`ClientToServerEvents`)

| Evento | Payload | Ack (`RealtimeAck`) |
|---|---|---|
| `auth:refresh` | `{ token }` | `{ ok: true }` o `{ ok:false, error:'unauthorized' }`. Token de otro usuario o cuenta bloqueada → desconexión |
| `conversation:join` | `{ conversationId }` | `{ ok: true }` si `canJoinConversation` (miembro activo de una conversación visible) · `forbidden` · `invalid` |
| `conversation:leave` | `{ conversationId }` | `{ ok: true }` |
| `typing` | `{ conversationId, isTyping }` | Sin ack. Solo se reenvía a una sala `conversation:<id>` en la que el socket esté, máx. 5 cada 3 s por socket; lo demás se descarta en silencio |

**No hay ningún otro reenvío cliente → cliente.** Cualquier evento no listado se ignora.

## Autenticación

1. **Handshake**: `io(url, { auth: (cb) => cb({ token }) })`. El middleware verifica el token
   exactamente como `withAuth` del backend: `supabase.auth.getUser(token)` (firma, caducidad y
   sesión viva; basta la anon key) y exige perfil **activo** (`profiles.is_active`). Errores de
   `connect_error`: `unauthorized` (sin token, inválido, caducado o sin perfil), `blocked`,
   `unavailable` (Supabase o BD caídos).
2. **Caducidad**: se guarda `exp` del JWT en `socket.data.expiresAt` y se programa un temporizador.
   Al vencer: `auth:expired` + `disconnect(true)`.
3. **Renovación**: cuando supabase-js refresca la sesión (`TOKEN_REFRESHED`), la web envía
   `auth:refresh { token }`; el servidor vuelve a verificarlo (mismo usuario, perfil activo) y
   mueve la caducidad. Así un socket nunca vive más que su token.

## Salas y pertenencia

- `user:<id>`: se une automáticamente al conectar. Todos los eventos personales van aquí (todas las
  pestañas del usuario).
- `conversation:<id>`: solo tras `conversation:join` y `store.canJoinConversation(userId, id)`
  (consulta a la BD): fila de `conversation_members` con `left_at IS NULL`, grupo activo y, en DM,
  sin bloqueo en ningún sentido (la misma visibilidad que `GET /conversations/:id`). Un DM entre
  ex amigos se puede abrir (historial de solo lectura).
- Al repartir un mensaje, un socket de la sala que ya no es miembro sale de ella en lugar de
  recibirlo (por si el evento `membership` aún no ha llegado).
- Expulsión: el backend publica `{kind:'membership', action:'removed', …}` y el servicio saca de la
  sala a todos los sockets de ese usuario (arregla el defecto de Bicicita: los expulsados seguían
  recibiendo).

## Presencia

- Amigos = `friendships` con perfil activo y sin bloqueo en ningún sentido.
- Al conectar: `fetchSockets()` de las salas `user:<amigo>` (a través del adapter, todas las
  réplicas) → `presence:snapshot` solo con amigos conectados.
- `presence:update` a los amigos solo con el **primer** socket del usuario (se comprueba antes de
  unirse a `user:<id>`) y el **último** (tras desconectar no queda ninguno). Dos conexiones
  simultáneas pueden duplicar un `online: true`: inofensivo.

## Escalado (varias réplicas)

- Cada réplica hace su propio `LISTEN ra_events` y recibe **todos** los eventos de BD, así que los
  entrega con `io.local` (cada réplica a sus sockets, sin duplicados) y solo consulta contadores si
  tiene sockets de ese usuario.
- Lo originado por un cliente (`typing`, presencia) y `fetchSockets()` usan el adapter, que con
  `REALTIME_CLUSTER_ADAPTER=postgres` es `@socket.io/postgres-adapter` (NOTIFY en canales
  `socket.io#…`, pool propio). Sin la variable: adapter en memoria = **una sola instancia**
  (configuración actual de PRE/PRO).
- Para activarlo hace falta **una migración** (el adapter guarda ahí los mensajes > 8000 bytes y
  la limpia cada 30 s):

  ```sql
  CREATE TABLE IF NOT EXISTS socket_io_attachments (
    id         bigserial UNIQUE,
    created_at timestamptz DEFAULT NOW(),
    payload    bytea
  );
  ```
  y, si se usa el transporte `polling` (fallback cuando no hay WebSocket), sesiones pegajosas en
  Traefik (`loadbalancer.sticky.cookie`). Con WebSocket puro no hacen falta.
- Los ids de notificaciones vistos (`collapsed`) se guardan por réplica (10 000 como máximo); tras
  reiniciar, la primera agrupada llega como `collapsed: false`, y la web deduplica por `id`.

## Web (`apps/web`)

- `RealtimeProvider` (`contexts/RealtimeContext.tsx`), montado en `PrivateShell` dentro de
  `ShellBadgesProvider`. Una conexión por pestaña con sesión.
- URL: `NEXT_PUBLIC_REALTIME_URL`; si falta, en producción `NEXT_PUBLIC_API_URL` (mismo host `api.`,
  ruta `/socket.io`) y en desarrollo `http://localhost:3003` (`lib/realtime.ts`).
- Reconexión infinita con backoff aleatorio (1 s → 30 s, ±50 %). Socket.IO no reintenta si el
  middleware rechaza o el servidor expulsa: el provider reintenta él mismo (refrescando la sesión
  si fue `unauthorized` o `auth:expired`). `blocked` no reintenta.
- `badge:update` → `setBadges`. Al **re**conectar: `unread-count` + `friend-requests/count`
  (catch-up) y se avisa a `onReconnect`. El refresco al recuperar el foco sigue como respaldo.
- API: `useRealtime()` → `{ connected, on(event, handler) → off, onReconnect(handler) → off,
  getSocket() }`; `useRealtimeEvent(event, handler)`. Fuera del provider no hace nada.
- `/private/notifications`: `useLiveNotifications` vuelve a pedir la primera página en
  `notification:new` (una petición por ráfaga, 300 ms) y tras reconectar, y la mezcla sin
  skeleton (`mergeFreshPage`: la copia nueva sustituye a la agrupada).

## Desarrollo

```bash
cp apps/realtime/.env.example apps/realtime/.env   # DATABASE_URL, SUPABASE_URL, SUPABASE_ANON_KEY
npm run dev                                        # turbo arranca también realtime (tsx watch)
curl http://localhost:3003/health                  # 200 {"status":"ok"} con LISTEN conectado
```

| Variable | Qué |
|---|---|
| `PORT` | 3003 |
| `DATABASE_URL`, `DATABASE_SSL` | Igual que el backend |
| `SUPABASE_URL`, `SUPABASE_ANON_KEY` | O `NEXT_PUBLIC_SUPABASE_URL` / `NEXT_PUBLIC_SUPABASE_ANON_KEY`. No necesita la service role key |
| `NEXT_PUBLIC_ALLOWED_ORIGINS`, `NEXT_PUBLIC_APP_URL`, `DOMAIN` | CORS, misma lógica que `apps/backend/src/lib/cors.ts` |
| `REALTIME_CLUSTER_ADAPTER` | `postgres` = varias réplicas (ver arriba). Vacío = una instancia |
| `LOG_LEVEL` | `debug \| info \| warn \| error` (logs JSON por línea) |

`GET /health` → 200 si la conexión `LISTEN` está viva, 503 si no. `SIGTERM`/`SIGINT`: cierra
sockets, el listener y los pools (máx. 10 s). Imagen: `apps/realtime/Dockerfile.prod`
(usuario 1001, compatible con `read_only` y `cap_drop: ALL`).

## Chat (bloque 9)

Hecho (ver [FEATURE_CHAT.md](FEATURE_CHAT.md)):

1. `canJoinConversation` y `loadMessageFanout` en `store.ts` (el mensaje, tipo de conversación,
   miembros activos y bloqueos de remitente / sujeto / autor citado, en dos consultas
   parametrizadas). `CHAT_UNREAD_SQL` es copia exacta de la del backend (un test del backend
   compara las dos) y entra en `BADGE_COUNTS_SQL`.
2. El backend publica `message` (ids, nunca el texto: límite de 8000 bytes) y `membership`
   (`scope: 'conversation'`) dentro de sus transacciones.
3. `server.ts` reparte con `chat.ts` (`viewMessage`, `viewPreview`, `reactionSummaries`) por
   destinatario, en orden por conversación (cadena de promesas), y solo si la réplica tiene sockets.
4. Pendiente en la web: `conversation:join` al abrir un chat, `typing` con throttle, añadir
   `message:reaction` y `conversation:activity` a `SERVER_EVENTS` de `RealtimeContext` y escuchar
   con `useRealtimeEvent`; al reconectar, `…/messages?after=<último id>` y `chat/unread-count`.

## Defectos de Bicicita corregidos

| Bicicita | Rutamigo |
|---|---|
| Socket.IO dentro del servidor de Next, estado en memoria, una instancia | Servicio aparte; adapter Postgres preparado; eventos de BD con `io.local` |
| Reenvío cliente → cliente de `send_message` / `typing_start` sin comprobar | Nada se reenvía salvo `typing`, en sala unida tras comprobar en BD, con límite |
| Token solo en el handshake | Caducidad vigilada, `auth:expired`, `auth:refresh` re-verificado |
| Expulsados seguían en las salas | Evento `membership removed` → salen |
| Reconexión se rendía a los 5 intentos | Infinita con backoff aleatorio, y reintento propio tras rechazo |
| Sin catch-up al reconectar | Refetch de contadores y de la bandeja abierta |
| Presencia sin estado inicial | `presence:snapshot` de amigos conectados |
| `typing` nunca se escuchaba; DM y grupo con los mismos nombres | Evento tipado `typing`; `kind: dm \| group \| meetup` en los mensajes |
| Payloads `any`, `console.log` | Contrato tipado compartido, logger JSON |

## Código

| Dónde | Qué |
|---|---|
| `packages/config/src/realtime.ts` | Contrato, canal, salas |
| `apps/realtime/src/server.ts` | Socket.IO, auth, salas, typing, presencia, eventos de BD, `/health` |
| `apps/realtime/src/listener.ts` | `PgEventListener` (LISTEN con reconexión) |
| `apps/realtime/src/store.ts` | Consultas (contadores con `chat`, amigos, perfil), `canJoinConversation`, `loadMessageFanout` |
| `apps/realtime/src/chat.ts` | Vista por destinatario de un mensaje (`hidden`, `reactedByMe`, vista previa) |
| `apps/realtime/src/auth.ts` · `events.ts` · `env.ts` · `cors.ts` · `logger.ts` | Verificador Supabase, parseo, entorno, CORS, logs |
| `apps/realtime/src/__tests__/*` | Servidor real en proceso + socket.io-client, store y verificador falsos |
| `apps/web/src/contexts/RealtimeContext.tsx`, `lib/realtime.ts`, `hooks/useLiveNotifications.ts` | Cliente |
| `apps/web/src/__tests__/realtime.test.tsx` | Tests del cliente (socket.io-client simulado) |
