# Worker (bloque 6)

Las tareas periódicas (cron) corren en un **contenedor propio**, `rutamigo-worker`, fuera del
proceso web: una tarea lenta nunca compite con las peticiones de la API y se pueden tener varias
réplicas sin duplicar trabajo. Sustituye al scheduler dentro del servidor de Bicicita
(`scheduler.ts` / `scheduler-jobs.ts`), del que hereda el candado por tarea.

**Vive dentro de `apps/backend`** como segunda entrada (`src/worker/`), no como app aparte: reutiliza
tal cual las librerías del backend (`@/lib/*`) y `@rutamigo/config`.

## Tareas

| Tarea | Cuándo | Timeout | Qué hace | `summary` en `job_runs` |
|---|---|---|---|---|
| `meetup-series-generate` | cada 15 min (:01, :16, :31, :46) | 10 min | `generateSeriesOccurrences(now)`: ocurrencias que faltan de las series activas ([FEATURE_MEETUP_SERIES.md](FEATURE_MEETUP_SERIES.md)) | `{ series, skipped, created }` |
| `meetups-auto-close` | cada 10 min (:02, :12…) | 5 min | `closeOverdueMeetups(now)`: termina las citas que nadie cerró ([FEATURE_MEETUPS.md](FEATURE_MEETUPS.md)) | `{ closed }` |
| `meetup-reminders` | cada 5 min | 4 min | `sendMeetupReminders(now)`: recordatorios 24 h y 2 h (abajo) | `{ "24h": { marked, meetups, delivered }, "2h": {…} }` |
| `notifications-prune` | a diario, 03:30 Europe/Madrid | 30 min | `pruneOldNotifications(now)`: leídas > 90 días, no leídas > 180 | `{ deleted }` |
| `job-runs-prune` | a diario, 03:45 Europe/Madrid | 5 min | Deja las 1.000 ejecuciones más recientes de cada tarea y borra latidos de workers que llevan > 24 h sin latir | `{ deleted, heartbeats }` |
| `push-send` | cada 20 s (:05, :25, :45) | 18 s | `deliverPendingPushes(now, { signal, budgetMs: 12 s })`: envía la cola `push_outbox` con web-push; sin VAPID no hace nada ([FEATURE_PUSH.md](FEATURE_PUSH.md)) | `{ claimed, sent, skipped, retrying, failed, devicesRemoved, batches }` o `{ skipped: 'not_configured' }` |
| `push-outbox-prune` | a diario, 03:50 Europe/Madrid | 10 min | `prunePushOutbox(now)`: terminadas > 7 días, pendientes > 2 | `{ deleted }` |
| `purge-deleted-accounts` | a diario, 04:10 Europe/Madrid | 30 min | `purgeDeletedAccounts(now, { signal })`: cuentas con `deleted_at` de hace más de 30 días → borra el usuario de Supabase Auth, vacía sus mensajes y borra el perfil (lotes de 50, idempotente). Sin `NEXT_PUBLIC_SUPABASE_URL` / `SUPABASE_SERVICE_ROLE_KEY` no hace nada ([FEATURE_PRIVACY.md](FEATURE_PRIVACY.md)) | `{ candidates, purged, authMissing, failed }` o `{ skipped: 'not_configured' }` |
| `rankings-refresh` | cada hora (:07) | 15 min | `refreshRankings(now, { signal })`: recalcula el mes actual y, hasta el día 3 (Madrid), el anterior, que el día 3 se cierra para siempre ([FEATURE_RANKINGS.md](FEATURE_RANKINGS.md)). Una consulta agregada por mes + una transacción por (mes, categoría) | `{ results: [{ period, category, status, rows, ranked, removed }] }` |

Los intervalos van **alineados al reloj** (múltiplos del intervalo desde la época, más un
desfase para que no arranquen todas a la vez); las diarias usan la hora local de su zona, con el
cambio de hora. Al arrancar no se ejecuta nada hasta el siguiente hueco.

**Añadir una tarea**: un fichero en `src/worker/jobs/` que exporte un
`JobDefinition` (`name` único en kebab-case, `schedule`, `timeoutMs` menor que el intervalo, `run`
que devuelve un resumen JSON pequeño) y una línea en `defaultJobs()` (`src/worker/jobs/index.ts`;
la última es `purgeDeletedAccountsJob`, de privacidad). La tarea debe ser idempotente y mirar
`ctx.signal` entre lotes.

## Recordatorios de citas

`src/lib/meetup-reminders.ts`, tipo de notificación `meetup_reminder`:

- Para: participantes **con plaza** (`meetup_participants.status = 'signed_up'`; nunca la lista
  de espera) de citas **`scheduled`** (canceladas, empezadas y terminadas no).
- Ventanas: `24h` si la cita empieza en (ahora + 6 h, ahora + 24 h] —quien se apunta con menos de
  6 h de antelación solo recibe la de 2 h, para que no lleguen casi juntas— y `2h` si empieza en
  (ahora, ahora + 2 h].
- Marcas `reminder_24h_sent_at` / `reminder_2h_sent_at` (migración `1801000000000`). Una sola
  sentencia marca las filas (`UPDATE … FROM (SELECT … FOR UPDATE SKIP LOCKED LIMIT 1000)
  RETURNING`) y después se llama a `notify()` **una vez por cita** con todos sus destinatarios.
  Es idempotente y seguro con varios workers. Como mucho una vez: si `notify()` falla después de
  marcar, ese recordatorio se pierde (es solo un recordatorio).
- Si la cita se retrasa, la marca queda antes de `starts_at - ventana` y el recordatorio se
  vuelve a enviar con la hora nueva.
- `related` = `meetup` / id, `action_url` = `/private/meetups/{id}`, `data` = `{ meetupId,
  meetupSlug, title, startsAt, window: '24h' | '2h', timezone }`. Sin actor.
- Las columnas antiguas `reminder_push_sent_at` / `reminder_email_sent_at` (de Bicicita) no se usan.

## Scheduler

`src/worker/scheduler.ts`:

- **Candado por tarea**: cada ejecución coge una conexión propia y hace
  `pg_try_advisory_lock(hashtextextended('job:<name>', 0))`. Si otra réplica lo tiene, la ejecución
  se guarda como `skipped` (`summary = { reason: 'locked' }`) sin ejecutar nada.
- **Timeout por tarea**: se guarda `error` (`timeout after N ms`) y se dispara su `AbortSignal`.
  El candado se mantiene hasta que la ejecución termina de verdad (como mucho otro `timeoutMs`),
  para que otra réplica no la solape.
- **Aislamiento**: una tarea que falla se guarda como `error` y sigue con su calendario; las demás
  no se enteran. En un mismo proceso una tarea nunca se solapa consigo misma.
- **Parada ordenada** (`SIGTERM` / `SIGINT`): no programa nada más, espera a las tareas en curso
  hasta `WORKER_SHUTDOWN_GRACE_MS` (25 s), después aborta sus señales, borra su latido y cierra el
  pool. Compose le da `stop_grace_period: 40s`.
- **`job_runs`**: una fila por ejecución (`job_name`, `worker_id`, `started_at`, `finished_at`,
  `status` `ok | error | skipped`, `summary jsonb`, `error`).

```sql
SELECT job_name, status, started_at, finished_at - started_at AS took, summary, error
FROM job_runs ORDER BY started_at DESC LIMIT 20;
```

## Salud

- El worker escribe su latido en `worker_heartbeats` (`worker_id` = hostname del contenedor o
  `WORKER_ID`) al arrancar y cada `WORKER_HEARTBEAT_MS` (30 s), en un temporizador aparte: una
  tarea larga no lo vuelve unhealthy.
- `npm run worker:health -w backend` (en la imagen, `node worker/health.js`) sale con 0 si **su**
  latido tiene menos de 3 periodos (90 s) y con 1 si falta, está viejo o la base de datos no
  responde. Es el healthcheck de Docker.

## Logs

JSON por línea (`src/worker/logger.ts`): `{ ts, level, msg, service, workerId, job, … }`. Info y
avisos con `process.stdout.write`, errores con `console.error` (stderr). No usa `console.log`
(prohibido en código de producción) y, al no tener HTTP, la salida del contenedor es lo único que
cuenta lo que hizo; en JSON se puede filtrar:

```bash
docker logs rutamigo-worker --since 1h | jq -c 'select(.msg == "job finished")'
```

## Desarrollo

```bash
npm run worker -w backend          # tsx + apps/backend/.env (DATABASE_URL); Ctrl+C = parada ordenada
npm run worker:health -w backend   # código de salida
npm run worker:build -w backend    # bundle de producción en apps/backend/dist/worker
```

`tsx` resuelve los `paths` de `tsconfig.json` (`@/*`, `@rutamigo/config`), así que el worker usa los
mismos imports que el resto del backend; `esbuild` también los lee al empaquetar.

Variables (todas opcionales salvo `DATABASE_URL`):

| Variable | Por defecto | Qué |
|---|---|---|
| `WORKER_ID` | hostname | Nombre en `job_runs` y `worker_heartbeats` |
| `WORKER_HEARTBEAT_MS` | 30000 | Periodo del latido |
| `WORKER_SHUTDOWN_GRACE_MS` | 25000 | Espera a las tareas en curso al parar |
| `WORKER_JOBS` | todas | Lista separada por comas (un nombre desconocido impide arrancar) |
| `WORKER_INTERVAL_OVERRIDE_MS` | — | **Solo pruebas**: todas las tareas cada N ms, sin horario diario |

Probar todo en un minuto: `WORKER_INTERVAL_OVERRIDE_MS=15000 npm run worker -w backend` y mirar
`job_runs`. Dos instancias a la vez muestran el candado: la segunda guarda `skipped`.

## Despliegue

- **Imagen** `rutamigo-worker:<env>-<sha>`: target `worker` de `apps/backend/Dockerfile.prod`. La
  etapa `worker-build` empaqueta `src/worker/main.ts` y `health.ts` con esbuild en dos ficheros
  autocontenidos (librerías, `@rutamigo/config`, `pg` y la parte de `next/server` que importan
  las librerías). La imagen final es `node:24-alpine` + una capa de ~2 MB (JS + source maps): sin
  `node_modules` ni el build de Next, así que pesa lo mismo que la imagen base de Node, no
  depende del trazado del standalone y puede ir con sistema de archivos de solo lectura. Se
  descartó `tsx` en producción porque obliga a llevar todo el código fuente y `node_modules`
  completos (varios cientos de MB).
- **Servicio** `worker` en `docker-compose.prod.yml`: sin puertos ni Traefik, en la red
  `rutamigo-internal` (sin Internet) y en `rutamigo-egress` (salida HTTPS para el push del bloque 7b), `read_only`,
  `cap_drop: ALL`, `no-new-privileges`, 256 MB (192 MB en PRE), healthcheck con `worker/health.js`.
  Recibe `DATABASE_URL`, `VAPID_*` (push) y las de correo para el futuro. `purge-deleted-accounts`
  necesita además `NEXT_PUBLIC_SUPABASE_URL` y `SUPABASE_SERVICE_ROLE_KEY`, que el compose ya le pasa
  (sin ellos, la tarea queda en `skipped: not_configured`).
- CI construye, escanea (Trivy) y sube la imagen en `build-deploy.yml`; `deploy.sh` la descarga y
  arranca con las demás tras las migraciones. La primera vez, comprueba en GitHub → Packages que
  `rutamigo-worker` es privado y está vinculado al repo (si no, el servidor recibe `denied`).
- `ci.yml` ejecuta `npm run worker:build -w backend` para que un fallo del bundle salte antes del
  build de Docker.

## Código

| Dónde | Qué |
|---|---|
| `apps/backend/src/worker/main.ts`, `health.ts` | Entradas (worker y healthcheck) |
| `apps/backend/src/worker/worker.ts` | `startWorker`: latido, scheduler, parada ordenada |
| `apps/backend/src/worker/scheduler.ts` | `Scheduler`, `runJob`, `nextRunAt`, candado |
| `apps/backend/src/worker/job-runs.ts` | `job_runs` y `worker_heartbeats` |
| `apps/backend/src/worker/config.ts`, `logger.ts` | Variables y logger JSON |
| `apps/backend/src/worker/jobs/*.ts` | Una tarea por fichero; registro en `index.ts` |
| `apps/backend/src/lib/meetup-reminders.ts` | Recordatorios 24 h / 2 h |
| `apps/backend/src/lib/rankings-refresh.ts` | Rankings mensuales (`rankings-refresh`) |
| `apps/backend/src/lib/account-purge.ts` | Purga de cuentas borradas (`purge-deleted-accounts`) |
| `apps/backend/migrations/1801000000000_worker.mjs` | `job_runs`, `worker_heartbeats`, marcas de recordatorio, 4 tipos de notificación |
| `apps/backend/src/__tests__/unit/worker/*.test.ts` | Scheduler, job_runs, tareas, recordatorios, worker y logger |
