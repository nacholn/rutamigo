# Modelo de datos

PostgreSQL con migraciones `node-pg-migrate` en `apps/backend/migrations/*.mjs`. La auth vive en
Supabase: `profiles.user_id` es `auth.users.id`, y casi todas las FK de personas apuntan a
`profiles(user_id)`.

| Migración | Contenido |
|---|---|
| `1800000000000_initial-schema` | Extensiones, `municipalities`, `sports`, `sport_disciplines`, `profiles`, `profile_sports`, grafo social, `notifications`, `push_subscriptions` |
| `1800100000000_groups-and-routes` | `groups`, `group_sports`, `group_members`, `group_images`, `routes`, `route_sports`, `route_images`, `group_routes` |
| `1800200000000_meetups` | `meetups`, `meetup_participants`, `meetup_guests`, `meetup_images`, `meetup_comments` |
| `1800300000000_cycling-and-sport-attributes` | Ciclismo (`data/sports-cycling.json`), métrica `speed`, CHECKs de ritmo 60–1200, `attributes jsonb` en `profile_sports` y `meetups` |
| `1800400000000_social-and-notifications` | `notifications.title`/`message` opcionales y `data jsonb`; `friend_requests.responded_at`; índices keyset de solicitudes pendientes, periodo de espera y bloqueos |
| `1800500000000_groups-membership` | `groups.show_join_confirmation` / `member_count` / `is_active`; `group_members.requested_at` / `approved_by`, un solo owner por grupo e índices; `group_suggestions`, `group_invitations` |
| `1800600000000_meetups-participation` | `meetup_participants.status` (`signed_up \| waitlisted`) + `waitlisted_at` (lista de espera); índices de la cola, de contadores por estado, keyset `meetups (starts_at, id)` y `meetup_comments (meetup_id, created_at, id)` |
| `1800700000000_meetup-series` | `meetup_series` (plantilla + regla semanal de las citas fijas); `meetups.series_id` / `series_occurrence_date` / `series_detached` con UNIQUE `(series_id, series_occurrence_date)` |
| `1800800000000_notifications` | CHECK `notifications_type_check` (lista de `NOTIFICATION_TYPES` exportada por la migración), CHECK `is_read = (read_at IS NOT NULL)`, índices keyset `(user_id, created_at DESC, id DESC)` y parcial de no leídas (sustituyen `(user_id, is_read, created_at DESC)`) |
| `1800900000000_images` | Índices `meetup_images (meetup_id, created_at, id)` (keyset) y `(meetup_id, uploaded_by)` (límite por persona); `image_path_base` UNIQUE en `meetup_images` y `group_images` (ver [FEATURE_IMAGES.md](../features/FEATURE_IMAGES.md)) |
| `1801000000000_worker` | `job_runs` y `worker_heartbeats` (worker); `meetup_participants.reminder_24h_sent_at` / `reminder_2h_sent_at`; `notifications_type_check` recreado con `meetup_reminder`, `message`, `group_message`, `meetup_message` (lista exportada). Ver [FEATURE_WORKER.md](../features/FEATURE_WORKER.md) |
| `1801200000000_rankings` | `profiles.exclude_from_ranking`; `user_activity_days`; `ranking_config` (sembrada con `RANKING_DEFAULT_CONFIG`); `ranking_periods`; `monthly_rankings`; índices por fecha en `meetup_comments` / `meetup_images`. Ver [FEATURE_RANKINGS.md](../features/FEATURE_RANKINGS.md) |
| `1801300000000_routes` | `routes`: `end_latitude/longitude`, `min_altitude_m`, `bbox numeric[4]`, `polyline jsonb`, `points_count`, `gpx_original_name`, `map_image_path_base`, `deleted_at` + CHECKs e índices parciales de rutas vivas; `route_sports.estimate_is_manual`; `route_images` path único + keyset; `group_routes.added_by` + `(group_id, created_at)`. Ver [FEATURE_ROUTES.md](../features/FEATURE_ROUTES.md) |
| `1801100000000_chat` | `conversations` (`dm \| group \| meetup`), `conversation_members` (marca de lectura), `messages` (`bigserial`, respuesta en la misma conversación por FK compuesta, borrado lógico), `message_reactions`; relleno idempotente de conversaciones de grupos y citas. Ver [FEATURE_CHAT.md](../features/FEATURE_CHAT.md) |
| `1801400000000_groups-member-count-sort` | Índice parcial `groups (member_count DESC, name, id) WHERE is_active` para `sort=members` en las listas de grupos. Ver [FEATURE_GROUPS.md](../features/FEATURE_GROUPS.md) |
| `1801800000000_profile-privacy` | `profiles`: `profile_visibility`, `show_in_people`, `activity_visibility`, `friend_requests_from` (privacidad), `deleted_at` (borrado de cuenta) + CHECK `profiles_deleted_inactive` e índice parcial `profiles_deleted_at_idx`. Ver [FEATURE_PRIVACY.md](../features/FEATURE_PRIVACY.md) |
| `1801500000000_push-outbox` | `push_outbox` (cola de Web Push: una fila por notificación y destinatario, `next_attempt_at` NULL = terminada, UNIQUE parcial de una pendiente por notificación) e índice `push_subscriptions (user_id, updated_at DESC)`. Ver [FEATURE_PUSH.md](../features/FEATURE_PUSH.md) |
| `1802000000000_municipality-slug` | `municipalities.slug` (`varchar(120)`, NOT NULL, UNIQUE `municipalities_slug_key`): el nombre plegado (`slugifyMunicipality`); los nombres repetidos en varias provincias llevan la provincia (`cieza-murcia`). Ver [FEATURE_CITY_DIRECTORY.md](../features/FEATURE_CITY_DIRECTORY.md) |

Una migración ya aplicada **nunca se edita**: los cambios van en una migración nueva.

## Principios

1. **Localización centralizada en `municipalities`** (heredado de ComuniJob).
   - Es la tabla de los 8.132 municipios del INE, con código (`char(5)`, PK), nombre, nombre
     normalizado (`search_name`), provincia y coordenadas del centro.
   - Se siembra desde `apps/backend/data/municipalities.csv`, que genera
     `scripts/build-municipalities.mjs` a partir del INE y Wikidata.
   - Toda entidad con ubicación guarda `municipality_id` y nunca una ciudad en texto libre.
   - Las coordenadas exactas (punto de encuentro, inicio de ruta) son opcionales. Si faltan, se
     usan las del municipio.
   - Con esto se consigue:
     - **filtrar por municipio o provincia** con un join indexado (`municipalities_province_code_index`);
     - **"cerca de mí"** con un bounding box sobre `(latitude, longitude)` indexado y después la
       distancia exacta (`boundingBox` y `haversineKm` en `@rutamigo/config`);
     - **buscar por nombre sin tildes** con `search_name LIKE` y el índice `text_pattern_ops`.
     `normalizeSearch` existe en `@rutamigo/config` y en el script de generación, y un test
     comprueba que ambas copias son idénticas y que coinciden con el CSV.
   - Cada municipio tiene un **`slug`** único para las páginas de ciudad
     (`/es/grupos/ciudades/{slug}`). Se calcula con `slugifyMunicipality` / `provinceSlug`
     (copia en la migración, comprobada por test).
2. **Multideporte por catálogo.**
   - `sports` (running, trail, trekking, cycling) y `sport_disciplines` (19 modalidades) se
     siembran desde `apps/backend/data/sports.json` (migración inicial) y `data/sports-<slug>.json`
     (un archivo por deporte añadido después, sembrado por su propia migración), con nombres
     traducidos en JSONB (`{es, en, fr}`). `sports.json` no se toca: es de una migración aplicada.
   - En ciclismo **la modalidad es el tipo de bici** (`road, mtb, e_mtb, gravel, enduro, urban`),
     como en Bicicita.
   - El **slug es la clave primaria**, así que filtrar por deporte no necesita join.
   - Una cita guarda `(sport, discipline)` y una **FK compuesta** a
     `sport_disciplines(sport, slug)` impide, por ejemplo, un "running + ultra".
   - Perfiles, grupos y rutas pueden tener **varios deportes** mediante tablas puente
     (`profile_sports`, `group_sports`, `route_sports`), cada una con datos propios del deporte:
     nivel, modalidades, ritmo y tiempo estimado.
   - Las **preguntas propias de cada deporte** (¿no-drop?, ¿se admiten perros?) van en
     `attributes jsonb` y se validan con `SPORT_ATTRIBUTES` de `@rutamigo/config`. Ver
     [FEATURE_SPORT_ATTRIBUTES.md](../features/FEATURE_SPORT_ATTRIBUTES.md).
   - Un test comprueba que las semillas (`sports.json` + `sports-*.json`) coinciden con
     `SPORT_SLUGS` y `SPORT_DISCIPLINES` de `@rutamigo/config`, y que cada `sports-*.json` lo
     siembra alguna migración.
3. **Fechas en `timestamptz`.** `meetups.starts_at` + `timezone` (IANA). Bicicita guardaba
   DATE + TIME y perdía un día al este de UTC.
4. **Ritmo en segundos por km** (`integer`). La BD solo comprueba la envolvente 60–1200; el rango
   de cada deporte está en `PACE_BOUNDS` (running/trail 120–1200, ciclismo 60–720 = 5–60 km/h).
   Ciclismo (`primary_metric = 'speed'`) guarda igual s/km y la web lo muestra en km/h
   (`paceToSpeedKmh`, `parseSpeed`). `formatPace` y `parsePace` están en `@rutamigo/config`.
5. **Niveles comunes** a todos los deportes: `beginner | intermediate | advanced`.

## Tablas

### Referencia
- **municipalities**: `id char(5)`, `name`, `search_name`, `province_code`, `province_name`,
  `latitude`, `longitude`.
- **sports**: `slug` (PK), `name jsonb`, `color`, `icon` (lucide), `primary_metric`
  (`pace | duration | speed`), `display_order`, `is_active`.
- **sport_disciplines**: PK `(sport, slug)`, `name jsonb`, `display_order`, `is_active`.

### Personas
- **profiles**: `user_id` (Supabase, único), `email`, `name`, `bio`, `avatar_path_base`,
  `date_of_birth`, `sex`, `locale` (`es | en | fr`), `municipality_id`, `is_admin`, `is_active`
  (si es `false`, `withAuth` responde 403), `notification_preferences`, `accepted_terms_at`,
  `last_login_at` y `last_seen_at` (los actualiza `withAuth`). Desde `1801200000000`:
  `exclude_from_ranking` (panel: sin posición en los rankings). Desde `1801800000000`
  (privacidad, [FEATURE_PRIVACY.md](../features/FEATURE_PRIVACY.md)): `profile_visibility`
  (`public | friends`, por defecto `public`), `show_in_people` (por defecto `true`),
  `activity_visibility` (`public | friends | private`, por defecto `public`),
  `friend_requests_from` (`everyone | shared_groups | nobody`, por defecto `everyone`) y
  `deleted_at` (borrado pedido: perfil anonimizado, `withAuth` responde 403 `account_deleted`; la
  tarea `purge-deleted-accounts` borra la fila y el usuario de Supabase 30 días después). CHECK
  `profiles_deleted_inactive` (`deleted_at IS NULL OR NOT is_active`) e índice parcial
  `profiles_deleted_at_idx (deleted_at) WHERE deleted_at IS NOT NULL`.
- **profile_sports**: PK `(user_id, sport)`, `level`, `discipline_slugs[]`, `pace_sec_per_km`,
  `attributes jsonb` (objeto; preguntas de perfil del deporte), `is_primary` (como mucho uno por usuario, mediante un índice único parcial).
- **friend_requests**: solo puede haber una pendiente por par y dirección (índice único
  parcial); las contestadas se conservan como historial. `responded_at` se rellena al aceptar o
  rechazar (CHECK: `pending` ⇔ `responded_at IS NULL`) y marca el periodo de espera de 30 días
  tras un rechazo. Cancelar una pendiente borra la fila. Índices parciales
  `(addressee_id, created_at DESC, id DESC)` y `(requester_id, created_at DESC, id DESC)` para las
  pendientes y `(requester_id, addressee_id, created_at DESC)` para las contestadas.
- **friendships**: una fila por dirección (A→B y B→A), PK compuesta, sin relaciones consigo
  mismo.
- **blocked_users**: PK compuesta `(blocker_id, blocked_id)`, sin relaciones consigo mismo;
  índice `(blocker_id, created_at DESC, blocked_id DESC)` para la lista de bloqueados.
  Ver [FEATURE_SOCIAL.md](../features/FEATURE_SOCIAL.md).

### Grupos
- **groups**:
  - `name`, `slug`, `type` (`club | local | general`);
  - `municipality_id` (obligatorio si el tipo es `local`);
  - `visibility`, `join_policy` (`open | approval`);
  - `max_meetup_participants` (aforo por defecto de sus citas, 49);
  - `attendance_enabled`, `sexes[]` (NULL = abierto a todos), enlaces, `created_by`.
  - Desde `1800500000000`: `show_join_confirmation` (`always | ask | none`, por defecto `ask`),
    `member_count` (miembros activos; el backend lo **recalcula** en la misma transacción de cada
    cambio, con la fila del grupo bloqueada) e `is_active` (borrado lógico desde el panel).
    Índice parcial `(name, id) WHERE is_active` para la búsqueda por nombre.
  - Desde `1801400000000`: índice parcial `groups_member_count_sort_idx (member_count DESC, name,
    id) WHERE is_active` para las listas con `sort=members` (orden y keyset).
  - Desde `1801900000000`: `main_image_credit varchar(200)` («Autor · Licencia · Wikimedia
    Commons» de una portada importada; NULL si la subió una persona). Se borra al cambiar la
    portada. Ver [FEATURE_DEMO_IMPORT.md](../features/FEATURE_DEMO_IMPORT.md).
- **group_sports**: PK `(group_id, sport)`, `levels[]` (vacío = todos), `discipline_slugs[]`,
  `is_primary`.
- **group_members**: PK `(group_id, user_id)`, `role` (`owner | admin | member`), `status`
  (`active | pending`), `joined_at`, `requested_at` (solicitud en grupos `approval`),
  `approved_by`. **Como mucho un owner por grupo** (índice único parcial
  `group_members_one_owner_idx`); una fila `pending` solo puede ser `member` (CHECK). Índices
  `(group_id, status, role)` y `(user_id, status)`.
- **group_suggestions**: `user_id`, `name`, `description`, `sports[]` (no vacío; los slugs se
  validan en código contra el catálogo), `type`, `municipality_id` (obligatorio si `local`),
  `status` (`pending | approved | rejected`; `pending` ⇔ `reviewed_at IS NULL`), `admin_note`,
  `created_group_id`, `reviewed_by`, `reviewed_at`. Índices `(status, created_at)` y
  `(user_id, created_at DESC, id DESC)`.
- **group_invitations**: `group_id`, `inviter_id` (SET NULL), `invitee_id`, `status`
  (`pending | accepted | declined | cancelled`; `pending` ⇔ `responded_at IS NULL`). Una pendiente
  por `(group_id, invitee_id)` (índice único parcial) e índices keyset de pendientes por invitado
  y por grupo.
- **group_images** (galería: `image_path_base` único, `uploaded_by`, `display_order`; máx.
  `IMAGE_LIMITS.groupGalleryMax`, solo desde el panel), **group_routes**.

  Ver [FEATURE_GROUPS.md](../features/FEATURE_GROUPS.md).

### Rutas
- **routes**:
  - `title`, `slug`, `municipality_id` (salida) + `start_latitude/longitude` opcionales;
  - `distance_km`, `elevation_gain_m` / `_loss_m`, `max_altitude_m`;
  - `route_type` (`circular | point_to_point | out_and_back`);
  - `terrain[]` (`asphalt | dirt_track | trail | technical | rock | snow | sand | mixed`);
  - `difficulty`, `gpx_file_path`, `url`, `is_published` (moderación del panel), `created_by`.
  - Desde `1801300000000` (calculado del GPX; `NULL` en rutas manuales): `end_latitude/longitude`
    (los dos o ninguno), `min_altitude_m` (≤ `max_altitude_m`), `bbox numeric(9,6)[]` (4 valores:
    minLat, minLng, maxLat, maxLng), `polyline jsonb` (array `[lat, lng]`, ≤ 300 puntos),
    `points_count` (≥ 2), `gpx_original_name`, `map_image_path_base` (vista previa generada;
    `main_image_path_base` vuelve a ella sin fotos) y `deleted_at` (borrado lógico cuando citas o
    citas fijas la usan). Índices parciales `WHERE deleted_at IS NULL`: `(created_at DESC, id DESC)`
    (keyset de las listas) y `(municipality_id, created_at)`.
  - Desde `1801900000000`: `main_image_credit varchar(200)`, crédito de la foto principal
    importada (se borra cuando la foto principal cambia).
- **route_sports**: PK `(route_id, sport)`, `estimated_minutes`. La misma ruta puede servir para
  trail y para trekking con tiempos distintos. Desde `1801300000000`: `estimate_is_manual` (el
  autor escribió el tiempo; si no, se recalcula con `estimateMinutes`).
- **route_images** (`image_path_base` único, keyset `(route_id, created_at, id)`, índice
  `uploaded_by`), **group_routes** (PK `(group_id, route_id)`, `display_order`, `added_by` SET NULL,
  índice `(group_id, created_at)`).

  Ver [FEATURE_ROUTES.md](../features/FEATURE_ROUTES.md).

### Citas (meetups)
- **meetups**:
  - `sport` (obligatorio) + `discipline`, `group_id`, `route_id`, `created_by`;
  - `starts_at`, `timezone`;
  - `municipality_id` + `meeting_point_name` / `meeting_latitude` / `meeting_longitude`;
  - `distance_km`, `elevation_gain_m`, `estimated_minutes`, `level`;
  - `pace_min_sec_per_km` ≤ `pace_max_sec_per_km`;
  - `attributes jsonb` (objeto; preguntas de cita del deporte, índice GIN para filtrar con `@>`);
  - `max_participants`, `visibility`;
  - `status` (`scheduled | in_progress | finished | cancelled`) con `started_at`, `finished_at`,
    `auto_closed_at`, `cancelled_at`, `cancellation_reason` y `cancelled_by`
    (`cancelled` ⇔ `cancelled_at`);
  - URLs sociales (Instagram, Facebook, Strava).
  - Índices `(sport, starts_at)`, `(municipality_id, starts_at)`, `(group_id, starts_at)`, uno
    parcial de próximas citas y `(starts_at, id)` para el keyset de las listas (`1800600000000`).
- **meetup_participants**: PK `(meetup_id, user_id)`, `attendance_status`
  (`signed_up | present | no_show | completed | did_not_finish`) y marcas de recordatorio.
  Desde `1800600000000`: `status` (`signed_up` = con plaza, `waitlisted` = en cola; por defecto
  `signed_up`) y `waitlisted_at` (orden de la cola; CHECK `waitlisted` ⇔ `waitlisted_at`). Los de
  la cola **no ocupan plaza**; el backend promociona al más antiguo en la misma transacción que
  libera una plaza, con la fila de la cita bloqueada. Índices `(meetup_id, status)` y parcial
  `(meetup_id, waitlisted_at, user_id) WHERE status = 'waitlisted'`.
  Desde `1801000000000`: `reminder_24h_sent_at` / `reminder_2h_sent_at`, marcas de los
  recordatorios del worker (se ponen antes de notificar; una marca anterior a `starts_at -
  ventana` se considera de una fecha antigua). `reminder_push_sent_at` / `reminder_email_sent_at`
  (heredadas de Bicicita) no se usan.
- **meetup_guests**: acompañantes sin cuenta; cuentan para el aforo.
- **meetup_images** (`image_path_base` único, `uploaded_by`, `display_order`, `created_at`;
  keyset `(meetup_id, created_at, id)` desde `1800900000000`; la primera foto pasa a
  `meetups.main_image_path_base` si estaba vacía. Ver [FEATURE_IMAGES.md](../features/FEATURE_IMAGES.md)),
  **meetup_comments** (con `reply_to_id`; índice keyset
  `(meetup_id, created_at, id)`).
- **meetup_series** (`1800700000000`, citas fijas): `group_id` (NOT NULL, CASCADE), `created_by`
  (organizador de las ocurrencias); plantilla con las mismas columnas y CHECKs que `meetups`
  (FK compuesta `(sport, discipline)`, ritmo, punto de encuentro, `attributes` objeto…); regla
  `frequency` (`weekly`), `interval_weeks` 1–4, `weekdays smallint[]` (ISO 1–7, no vacío),
  `local_time time`, `timezone`, `starts_on date`, `ends_on date` (≥ `starts_on`),
  `horizon_days` 7–60; `is_active` ⇔ `paused_at IS NULL`; `last_generated_at` (no actualiza
  `updated_at`: el trigger tiene `WHEN`). Índices `(group_id, created_at, id)` y parcial de activas.
  Borrarla desvincula sus citas (trigger `BEFORE DELETE`).
- **meetups** desde `1800700000000`: `series_id` (FK), `series_occurrence_date date`
  (CHECK: los dos o ninguno), `series_detached` (editada sola). UNIQUE `(series_id,
  series_occurrence_date)` (los NULL nunca chocan) para que la generación sea idempotente con
  `ON CONFLICT DO NOTHING`; índice parcial `(series_id, starts_at)`.

  Ver [FEATURE_MEETUPS.md](../features/FEATURE_MEETUPS.md) y
  [FEATURE_MEETUP_SERIES.md](../features/FEATURE_MEETUP_SERIES.md).

### Chat (`1801100000000`)
- **conversations**: `kind` (`dm | group | meetup`); `group_id` UNIQUE y `meetup_id` UNIQUE (CASCADE:
  una conversación por grupo y por cita); DM = `dm_user_low < dm_user_high` (UNIQUE, CASCADE desde
  `profiles`); CHECK `conversations_kind_columns` (cada tipo con sus columnas y solo esas);
  `last_message_id` (FK SET NULL) / `last_message_at`; `created_at`, `updated_at` (trigger). Índice
  parcial `(dm_user_high) WHERE kind = 'dm'`.
- **conversation_members**: PK `(conversation_id, user_id)`; `joined_at`, `last_read_message_id`
  (marca de lectura, sin FK: es una posición), `last_read_at`, `muted_until`, `left_at` (salir
  conserva la fila). Índice `(user_id, left_at)`. Se sincroniza en código, en la transacción del
  cambio de grupo/cita (`lib/chat-membership.ts`).
- **messages**: `id bigserial`; `conversation_id` (CASCADE), `sender_id` (SET NULL), `kind`
  (`user | system`), `body` (CHECK 1–2000 `char_length`), `image_path_base` (UNIQUE parcial),
  `reply_to_id` con FK compuesta `(reply_to_id, conversation_id) → (id, conversation_id) ON DELETE
  SET NULL (reply_to_id)` (misma conversación), `system_code`, `subject_id` (SET NULL), `data jsonb`
  (objeto), `edited_at`, `deleted_at`, `deleted_by`, `created_at`. CHECKs `messages_kind_shape` y
  `messages_deleted_cleared` (borrado ⇒ sin texto ni imagen). UNIQUE `(conversation_id, id)`
  (keyset, recorrido hacia atrás), índices `(sender_id, created_at DESC)` (límite de ritmo) y
  `(reply_to_id)` parcial.
- **message_reactions**: PK `(message_id, user_id, emoji)`, `emoji` 1–16 (lista blanca en el
  config), `created_at`.

  Ver [FEATURE_CHAT.md](../features/FEATURE_CHAT.md).

### Sistema
- **notifications**: `type`, `actor_id`, `related_type` / `related_id` (indexados), `action_url`,
  `data jsonb` (objeto) y estado de lectura. Desde `1800400000000` solo se guardan el tipo y las
  referencias: `title` y `message` son opcionales y la web pinta el texto traducido a partir del
  tipo. Desde `1800800000000`: `type` con CHECK contra `NOTIFICATION_TYPES` (un tipo nuevo
  necesita una migración que recree el CHECK; un test compara la lista), `is_read` ⇔ `read_at`,
  índices `(user_id, created_at DESC, id DESC)` y el mismo parcial `WHERE NOT is_read`. Ver
  [FEATURE_NOTIFICATIONS.md](../features/FEATURE_NOTIFICATIONS.md).
- **job_runs** (`1801000000000`): una fila por ejecución del worker: `job_name`, `worker_id`,
  `started_at`, `finished_at` (≥ inicio), `status` (`ok | error | skipped`; columna `error` NOT
  NULL ⇔ `status = 'error'`), `summary jsonb` (objeto). Índice `(job_name, started_at DESC, id
  DESC)`; la tarea `job-runs-prune` deja las 1.000 últimas por tarea.
- **worker_heartbeats** (`1801000000000`): `worker_id` (PK, hostname del contenedor),
  `started_at`, `beat_at`, `version`. El healthcheck del worker lee su fila. Ver
  [FEATURE_WORKER.md](../features/FEATURE_WORKER.md).
- **user_activity_days** (`1801200000000`): PK `(user_id, day)` (`date`, día local de Madrid);
  la escribe `withAuth` en la misma sentencia (y con el mismo límite de 5 min) que `last_seen_at`.
  Índice `(day, user_id)`.
- **ranking_config** (`1801200000000`): `key` (PK, `general | organizers | eligibility`),
  `value jsonb` (objeto), `updated_at` (trigger), `updated_by` (SET NULL). Pesos, topes y
  requisitos de los rankings; el backend fusiona lo guardado sobre los valores por defecto.
- **ranking_periods** (`1801200000000`): PK `(period char(7) 'YYYY-MM', category)`, `is_final`
  ⇔ `finalized_at` (CHECK), `refreshed_at`. Es la fila que bloquea cada refresco; un periodo
  cerrado no se vuelve a tocar.
- **monthly_rankings** (`1801200000000`): PK `(period, category, sport, user_id)`; `sport`
  `NOT NULL DEFAULT 'all'` (todos los deportes) o un slug, con la FK a `sports` sobre la columna
  generada `sport_ref = NULLIF(sport, 'all')`; FK `(period, category)` → `ranking_periods`
  (CASCADE); `score numeric`, `rank` (NULL = sin posición; competición 1, 2, 2, 4),
  `breakdown jsonb` (`{ counts, points, eligible }`), `is_final`, `updated_at` (trigger; el
  upsert solo reescribe filas que cambian). Índices `(period, category, sport, rank)` y parcial
  `(user_id, period DESC) WHERE is_final AND rank <= 3` (insignias). Ver
  [FEATURE_RANKINGS.md](../features/FEATURE_RANKINGS.md).
- **push_subscriptions**: `platform` (`web | android | ios`). `endpoint` guarda el endpoint de
  Web Push o el token nativo; las claves `p256dh` y `auth` son obligatorias solo en web. El
  endpoint es la clave del upsert (UNIQUE) y solo se aceptan hosts de servicios push conocidos.
- **push_outbox**: lo escribe `notify()` en su misma sentencia y lo consume el worker
  (`push-send`); CASCADE desde `notifications` y `profiles`. Ver
  [FEATURE_PUSH.md](../features/FEATURE_PUSH.md).

### Noticias (`1801600000000`)
- **articles**: `type` (CHECK `'news'`), `status` (`draft | published`), `published_at` (futuro =
  programada), `cover_image_path_base`, `show_in_private`, `author_profile_id` (SET NULL),
  `updated_at` (trigger). Índice `(status, type, published_at DESC)`.
- **article_translations**: PK `(article_id, locale)`, `UNIQUE(locale, slug)`, `locale` CHECK
  `es | en | fr`, `title`, `excerpt`, `body_md`, `body_html` (saneado al guardar), `meta_title`,
  `meta_description`, `cover_alt`, `updated_at` (trigger).
- **article_slug_redirects**: PK `(locale, old_slug)` → `article_id` (CASCADE).
- **article_images**: `article_id` (CASCADE), `image_path_base`; índice `(article_id, created_at)`.
- (`1801700000000`) **articles.category** `varchar(20) NOT NULL DEFAULT 'general'`, CHECK
  `competition | event | club | general`, e índice `(status, type, category, published_at DESC)`.
  **articles.cover_credit** `varchar(300)` (autor y licencia de la portada).
- **article_sports**: PK `(article_id, sport)`, `article_id` (CASCADE), `sport` → `sports(slug)`;
  índice `(sport, article_id)`. Sin filas = noticia general.

  Ver [FEATURE_ARTICLES.md](../features/FEATURE_ARTICLES.md).

## Comprobaciones

- **Local**: `npm run docker:up`, después `npm run migrate:up -w backend`, y luego `psql` en
  `localhost:5434/rutamigo_db`.
- **CI** (`.github/workflows/ci.yml`, job `database`), con Postgres 18:
  - aplica las migraciones (`up`);
  - comprueba que hay 8.132 municipios, 3 deportes y 13 modalidades;
  - comprueba que la FK compuesta rechaza una modalidad de otro deporte;
  - aplica `down` de todo, comprueba que no queda ninguna tabla y vuelve a aplicar `up`.
