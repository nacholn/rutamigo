# Web Push (bloque 7b)

Avisos push en el navegador (y en la PWA instalada) para las mismas notificaciones de la bandeja.
`notify()` sigue siendo la única entrada: el push no se envía en la petición, se encola en la misma
sentencia y lo manda el worker.

Corrige los defectos de Bicicita: nada de envío dentro de la petición, nada de consultar
preferencias y contador de no leídas por cada envío (una consulta por lote), las suscripciones
muertas se borran (404/410), y el permiso nunca se pide al cargar la página.

## Flujo

```
acción (API) ─► notify() ── una sentencia ──► notifications (insert / agrupa)
                                         └──► push_outbox  (solo quien tiene push activo
                                                             para el tipo y algún dispositivo)
worker push-send (cada 20 s) ─► reclama lote (FOR UPDATE SKIP LOCKED)
     └─► pinta el texto en el idioma del destinatario (profiles.locale) desde la notificación actual
     └─► web-push (VAPID) ─► servicio push del navegador (FCM, Mozilla, Apple, WNS)
                                └─► public/sw.js: push → showNotification(tag = notificationId)
                                                  notificationclick → enfoca pestaña o abre la URL
```

## Backend

### Suscripciones (`withAuth`)

| Método y ruta | Cuerpo / query | Respuesta |
|---|---|---|
| `PUT /api/private/push-subscriptions` | `{ endpoint, keys: { p256dh, auth }, userAgent? }` (lo que da `PushSubscription.toJSON()`) | `PushSubscriptionSaved` = `{ device, created }` · 201 nueva, 200 ya existía · 400 `{ field, code }` · 403 `no_profile` |
| `DELETE /api/private/push-subscriptions` | `{ endpoint }` | `{ deleted }` (idempotente: `false` si no existía o era de otra cuenta) · 400 |
| `GET /api/private/push-subscriptions` | `?endpoint=` opcional (el de este navegador) | `PushDevicesResult` = `{ count, devices: PushDevice[] }`; sin claves ni endpoint (solo el host del servicio); `current: true` en el de `?endpoint=` |

- **Upsert por endpoint** (UNIQUE): claves nuevas, `last_send_success = NULL` y **dueño = quien
  llama**. Un endpoint de otra cuenta (dispositivo compartido, cerrar sesión y entrar con otra) pasa
  a la nueva: la anterior deja de recibir push en ese navegador. Sus pushes pendientes no llegan
  ahí porque el worker reparte por los dispositivos actuales del destinatario.
- **Tope** de `PUSH_MAX_DEVICES_PER_USER` (20) por cuenta, en la misma sentencia: se borran los
  menos actualizados.
- **Validación** (`code`: `required | invalid | not_allowed | too_long`):
  - `endpoint`: URL `https:` de hasta 2048 caracteres, sin usuario/contraseña ni puerto, con host en
    `PUSH_SERVICE_HOSTS` (`@rutamigo/config`): `fcm.googleapis.com` (Chrome, Edge, Android…),
    `updates.push.services.mozilla.com` (Firefox), `web.push.apple.com` y `*.push.apple.com`
    (Safari / iOS), `*.notify.windows.com` (WNS). El servidor hace un POST a esa URL, así que
    cualquier otra (red interna, metadatos del proveedor…) se rechaza para evitar SSRF. Un navegador
    nuevo con otro servicio = añadir el host a la lista.
  - `keys.p256dh`: base64url de 65 bytes (punto P-256 sin comprimir); `keys.auth`: base64url de 16.
  - `userAgent`: texto opcional; si falta se usa la cabecera; se corta a 512.

### Cola: `push_outbox` (migración `1801500000000_push-outbox`)

| Columna | Qué |
|---|---|
| `user_id`, `notification_id` | Destinatario y notificación (CASCADE: una notificación borrada nunca se envía) |
| `payload jsonb` | `{}` al encolar; el worker guarda lo último que envió y, al reintentar, `retrySubscriptionIds` |
| `attempts` | Intentos hechos (se suma al reclamar) |
| `next_attempt_at` | Cuándo toca; **NULL = terminada** (enviada o abandonada) |
| `sent_at` | Algún dispositivo la aceptó |
| `error` | `retry: 503`, `gave up: 503`, `failed: 403`, `gone`, `skipped: read \| push_off \| inactive \| no_devices` |

Índices: parcial `(next_attempt_at) WHERE next_attempt_at IS NOT NULL` (reclamar) y UNIQUE parcial
`(notification_id) WHERE next_attempt_at IS NOT NULL` (**una pendiente por notificación**).

**Encolado** (`NOTIFY_SQL` en `lib/notifications.ts`, la misma sentencia que inserta o agrupa): por cada
fila guardada, si el destinatario tiene `push` activo para el tipo (preferencia guardada o
`NOTIFICATION_DEFAULTS`, `$10`) y al menos una fila en `push_subscriptions`. `DeliveredNotification`
lleva `pushQueued`. Sin dispositivos no se encola nada (la tabla no crece para quien no usa push).

**Sin tormentas de avisos**: una notificación agrupable (mensajes, `meetup_participant_joined`) que
se agrupa en una no leída **actualizada hace menos de 2 minutos** (`PUSH_COLLAPSE_QUIET_SECONDS`)
no se vuelve a encolar. En una ráfaga de chat llega un push; el texto se pinta al enviar, así que
si el worker lo coge segundos después ya dice "3 mensajes". Pasados 2 minutos sin mensajes, el
siguiente vuelve a avisar y sustituye al anterior en pantalla (mismo `tag`). Si su push anterior
sigue pendiente, la misma fila se reutiliza (`ON CONFLICT … DO UPDATE`). Se descartó saltar el push
cuando la persona está conectada al tiempo real: no sabemos si está mirando esa conversación, y
el móvil en el bolsillo con la web abierta en el PC es el caso típico.

### Envío: tarea `push-send` (`lib/push-delivery.ts`)

- Cada **20 s** (desfase 5 s), timeout 18 s; deja de empezar lotes a los 12 s. Lotes de 200,
  10 envíos en paralelo, 10 s de timeout HTTP por envío.
- **Sin VAPID** (`VAPID_PUBLIC_KEY` / `VAPID_PRIVATE_KEY` vacías) no hace nada: un aviso en el log
  por proceso y `summary = { skipped: 'not_configured' }`. Las filas esperan (o las poda la retención).
- **Una consulta por lote** reclama (`FOR UPDATE SKIP LOCKED`, suma `attempts`, alquila la fila 5
  min por si el worker muere) y trae en el mismo `SELECT` la notificación tal como está ahora, el
  `locale`/estado/preferencia del destinatario, el nombre del actor (si su cuenta está activa), el
  número de no leídas (`badgeCount`) y sus dispositivos web. Después, como mucho tres escrituras en
  bloque (`unnest`): dispositivos borrados, resultado por dispositivo (`last_used_at`,
  `last_send_success`) y resultado por fila de la cola.
- Se salta (y termina) si la notificación ya está leída, la cuenta está inactiva, desactivó el push
  del tipo después de encolarse o no le quedan dispositivos.
- **Por dispositivo**: 2xx ok · **404/410 → se borra la suscripción** · 429, 5xx o error de red →
  reintento · otro 4xx (400, 403 clave VAPID distinta, 413) → fallo definitivo (se marca
  `last_send_success = false`, no se borra).
- **Reintentos** solo a los dispositivos que fallaron (`retrySubscriptionIds`), con espera de 30 s,
  2 min, 10 min y 30 min, hasta `PUSH_MAX_ATTEMPTS` (5) intentos; después `gave up`.
- **Opciones web-push** por tipo (`PUSH_DELIVERY`): `urgency` `high` en recordatorios, cancelaciones,
  cambios de cita y plaza desde la cola (TTL 2–12 h: no sirven pasada la cita), `low` en
  propuestas de grupo, cambios de rol y nuevos apuntados, `normal` en el resto (TTL 1 día).
  `topic` = id de la notificación sin guiones: el servicio sustituye un push aún no entregado de
  la misma notificación.
- **Payload** (`PushPayload`, muy por debajo de los 4 KB): `{ notificationId, type, title, body,
  url, badgeCount }`. `title` = "Rutamigo"; `body` = la frase de la bandeja en el idioma del
  destinatario; `url` = `action_url` con su locale (`/fr/private/meetups/…`; si no es una ruta del
  sitio, `/<locale>/private/notifications`).

### Textos en el idioma del destinatario

El service worker no puede ejecutar el i18n de la web, así que el texto se pinta en el servidor
(`lib/push-text.ts`) con los **mismos mensajes ICU** (`intl-messageformat`, el motor de next-intl) y
los mismos valores que `notificationText()` de la web. Las imágenes del backend y del worker se
construyen solo con `packages/config` y `apps/backend` (ver `Dockerfile.prod`), así que no pueden
importar `apps/web/src/messages/*.json`: **`packages/config/src/push-texts.ts` es una copia generada**
de `notifications.{types,someone,untitled,fallback,changes}` por `npm run generate-push-texts`
(`scripts/generate-push-texts.mjs`). El test `unit/lib/push-texts.test.ts` falla si la copia y los
JSON difieren: después de tocar esos textos en la web, regenera.

### Retención

`push-outbox-prune` (a diario, 03:50 Europe/Madrid): borra las terminadas de más de 7 días y las
pendientes de más de 2 (atascadas: su aviso ya no tendría sentido), `PUSH_OUTBOX_RETENTION`.

## Web

- **`public/sw.js`**: solo push, sin `fetch` ni caché (no puede servir páginas viejas). `push` →
  `showNotification(title, { body, icon, badge, tag: notificationId, data: { url } })` y el badge
  de la app (`setAppBadge`, si existe); `notificationclick` → enfoca una pestaña de Rutamigo y la
  navega a la URL (solo mismo origen) o abre una ventana; `pushsubscriptionchange` → se vuelve a
  suscribir con la misma clave y avisa a las páginas abiertas (`ra:push-resubscribe`) para que
  hagan el PUT: el worker del navegador no tiene el token de sesión. Si no hay ninguna abierta, la
  app lo envía al volver a cargar (el hook reenvía la suscripción una vez por sesión) y el
  endpoint viejo acaba en 410 y se borra. Cabeceras en `next.config.js`: `no-cache`,
  `Service-Worker-Allowed: /`. El middleware de idioma ya excluye `sw.js`.
- **Registro** (`components/push/PushServiceWorker`, en `PrivateShell`): solo en builds de
  producción o con `NEXT_PUBLIC_ENABLE_SW=true` en desarrollo. Registrar no pide permiso. El
  manifest (`/manifest.json`, `display: standalone`) no cambia.
- **`usePushSubscription()`**: estado `unconfigured` (sin `NEXT_PUBLIC_VAPID_PUBLIC_KEY` o SW
  desactivado) · `unsupported` · `needs_install` (iPhone/iPad fuera de la PWA instalada) · `denied`
  · `default` · `granted` (permitido pero sin suscripción) · `subscribed`; `subscribe()` pide el
  permiso (desde un clic), registra el SW, se suscribe con la clave VAPID y hace el PUT (si el PUT
  falla, deshace la suscripción del navegador); `unsubscribe()` hace el DELETE y después
  `unsubscribe()` en el navegador.
- **`PushPermissionCard`**: "Notificaciones en este dispositivo" con un estado por caso
  (instrucciones si está bloqueado o hay que instalar la app; botón activar / desactivar). Está en
  `/private/settings/notifications` encima de los interruptores, cuya nota ahora dice que el push
  llega a los dispositivos donde se active.
- **Nunca al cargar**: `PushPromptHost` (en `PrivateShell`) espera a `requestPushPrompt(reason)`,
  que se lanza al apuntarse a una cita (`useMeetupActions.join`) o al enviar un mensaje
  (`useChatActions`). Solo abre el diálogo si el navegador puede, el permiso está sin decidir y no se
  pulsó "Ahora no" en los últimos 30 días (`ra_push_prompt_dismissed_at`).
- Textos en el espacio `push.*` de `messages/{es,en,fr}.json`.
- **iOS / iPadOS**: Web Push solo existe desde 16.4 y **solo en la PWA instalada** (Compartir →
  Añadir a pantalla de inicio). En Safari normal la tarjeta lo explica (`needs_install`).

## Configuración

Claves VAPID, **distintas por entorno** (la pública se comparte con el navegador):

```bash
npx web-push generate-vapid-keys
```

| Dónde | Variables |
|---|---|
| `apps/backend/.env` (dev) y `/opt/rutamigo/.env` (servidor) | `VAPID_PUBLIC_KEY`, `VAPID_PRIVATE_KEY`, `VAPID_SUBJECT` (`mailto:` de contacto) |
| `docker-compose.prod.yml` | El servicio `worker` las recibe (es quien envía); ya estaban. El worker se une además a la red `rutamigo-egress` (bridge creada por compose, con salida a Internet) para llegar a los servicios push; `rutamigo-internal` no tiene salida |
| Web, en el build | `NEXT_PUBLIC_VAPID_PUBLIC_KEY` = la misma pública; en CI sale de la variable de GitHub `PRE_VAPID_PUBLIC_KEY` / `PRO_VAPID_PUBLIC_KEY` (build arg) |
| Web, desarrollo | `apps/web/.env.local`: `NEXT_PUBLIC_VAPID_PUBLIC_KEY=…` y `NEXT_PUBLIC_ENABLE_SW=true` (el SW no se registra en `next dev` sin ella) |

Cambiar las claves invalida todas las suscripciones (los servicios responden 403/410): las de 410
se borran solas; las de 403 quedan con `last_send_success = false` hasta que el navegador vuelva a
suscribirse al cargar la app.

Probar en local: worker con `npm run worker -w backend` (o `WORKER_JOBS=push-send`), web con
`NEXT_PUBLIC_ENABLE_SW=true`, activar en `/es/private/settings/notifications` y provocar una
notificación desde otra cuenta.

```sql
SELECT o.created_at, o.attempts, o.next_attempt_at, o.sent_at, o.error, o.payload ->> 'body' AS body
FROM push_outbox o ORDER BY o.created_at DESC LIMIT 20;
```

## Código

| Dónde | Qué |
|---|---|
| `packages/config/src/push.ts` | `PUSH_SERVICE_HOSTS`, `pushEndpointHost`, `PUSH_DELIVERY`, `PUSH_COLLAPSE_QUIET_SECONDS`, `PUSH_MAX_ATTEMPTS`, `PUSH_RETRY_BACKOFF_SECONDS`, `PUSH_OUTBOX_RETENTION`, `PUSH_MAX_DEVICES_PER_USER`, `PUSH_SW_RESUBSCRIBE_MESSAGE`; tipos `PushSubscriptionInput`, `PushDevice(sResult)`, `PushSubscriptionSaved`, `PushUnsubscribeResult`, `PushPayload` |
| `packages/config/src/push-texts.ts` | `PUSH_TEXTS` (generado) |
| `scripts/generate-push-texts.mjs` | `npm run generate-push-texts` |
| `apps/backend/migrations/1801500000000_push-outbox.mjs` | `push_outbox`, índice de dispositivos por cuenta |
| `apps/backend/src/lib/notifications.ts` | Encolado dentro de `NOTIFY_SQL` |
| `apps/backend/src/lib/push-subscriptions.ts`, `app/api/private/push-subscriptions/route.ts` | Validación, upsert, borrado, lista |
| `apps/backend/src/lib/push-delivery.ts`, `push-text.ts` | Envío por lotes, reintentos, poda; textos y URL |
| `apps/backend/src/worker/jobs/push-send.ts`, `push-outbox-prune.ts` | Tareas |
| `apps/web/public/sw.js` | Service worker |
| `apps/web/src/lib/push.ts`, `hooks/usePushSubscription.ts`, `components/push/*` | Detección, hook, tarjeta, diálogo contextual, registro |
| Tests | backend `unit/api/push-subscriptions.test.ts`, `unit/lib/push-delivery.test.ts`, `unit/lib/push-texts.test.ts`, `unit/worker/push-jobs.test.ts`, `unit/lib/notifications.test.ts` (encolado), `integration/push.db.test.ts` (Postgres real, con `PUSH_DB_URL`); web `__tests__/push.test.tsx` (hook con `PushManager` falso, tarjeta, diálogo, y `sw.js` cargado en un `ServiceWorkerGlobalScope` falso) |

## Pendiente

- Push nativo (`platform` `android | ios` en `push_subscriptions`, FCM/APNs) cuando haya apps.
- Email (el canal sigue guardado sin envío).
