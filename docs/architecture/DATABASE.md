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
  `last_login_at` y `last_seen_at` (los actualiza `withAuth`).
- **profile_sports**: PK `(user_id, sport)`, `level`, `discipline_slugs[]`, `pace_sec_per_km`,
  `attributes jsonb` (objeto; preguntas de perfil del deporte), `is_primary` (como mucho uno por usuario, mediante un índice único parcial).
- **friend_requests**: solo puede haber una pendiente por par y dirección (índice único
  parcial); las contestadas se conservan como historial.
- **friendships** y **blocked_users**: PK compuesta, sin relaciones consigo mismo.

### Grupos
- **groups**:
  - `name`, `slug`, `type` (`club | local | general`);
  - `municipality_id` (obligatorio si el tipo es `local`);
  - `visibility`, `join_policy` (`open | approval`);
  - `max_meetup_participants` (aforo por defecto de sus citas, 49);
  - `attendance_enabled`, `sexes[]` (NULL = abierto a todos), enlaces, `created_by`.
- **group_sports**: PK `(group_id, sport)`, `levels[]` (vacío = todos), `discipline_slugs[]`,
  `is_primary`.
- **group_members**: PK `(group_id, user_id)`, `role` (`owner | admin | member`), `status`
  (`active | pending`).
- **group_images**, **group_routes**.

### Rutas
- **routes**:
  - `title`, `slug`, `municipality_id` (salida) + `start_latitude/longitude` opcionales;
  - `distance_km`, `elevation_gain_m` / `_loss_m`, `max_altitude_m`;
  - `route_type` (`circular | point_to_point | out_and_back`);
  - `terrain[]` (`asphalt | dirt_track | trail | technical | rock | snow | sand | mixed`);
  - `difficulty`, `gpx_file_path`, `url`, `is_published`.
- **route_sports**: PK `(route_id, sport)`, `estimated_minutes`. La misma ruta puede servir para
  trail y para trekking con tiempos distintos.
- **route_images**.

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
  - Índices `(sport, starts_at)`, `(municipality_id, starts_at)`, `(group_id, starts_at)` y uno
    parcial de próximas citas.
- **meetup_participants**: PK `(meetup_id, user_id)`, `attendance_status`
  (`signed_up | present | no_show | completed | did_not_finish`) y marcas de recordatorio.
- **meetup_guests**: acompañantes sin cuenta; cuentan para el aforo.
- **meetup_images**, **meetup_comments** (con `reply_to_id`).

### Sistema
- **notifications**: `type` libre (sin CHECK, así un tipo nuevo no necesita migración), `actor_id`,
  `related_type` / `related_id`, `action_url` y estado de lectura.
- **push_subscriptions**: `platform` (`web | android | ios`). `endpoint` guarda el endpoint de
  Web Push o el token nativo; las claves `p256dh` y `auth` son obligatorias solo en web.

## Comprobaciones

- **Local**: `npm run docker:up`, después `npm run migrate:up -w backend`, y luego `psql` en
  `localhost:5434/rutamigo_db`.
- **CI** (`.github/workflows/ci.yml`, job `database`), con Postgres 18:
  - aplica las migraciones (`up`);
  - comprueba que hay 8.132 municipios, 3 deportes y 13 modalidades;
  - comprueba que la FK compuesta rechaza una modalidad de otro deporte;
  - aplica `down` de todo, comprueba que no queda ninguna tabla y vuelve a aplicar `up`.
