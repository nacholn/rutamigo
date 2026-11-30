# Citas fijas (meetup series)

Bloque 5. Una **serie** es una cita que se repite ("los martes y jueves a las 19:00"). Vive
siempre dentro de un **grupo** y guarda una **plantilla** de cita más una **regla semanal**. El
backend materializa las ocurrencias de los próximos `horizon_days` como **citas normales**
(`meetups` con `series_id` + `series_occurrence_date`): RSVP, cola, invitados, comentarios,
asistencia y notificaciones funcionan exactamente igual que en [FEATURE_MEETUPS.md](FEATURE_MEETUPS.md).
Bicicita no tenía esto.

## Modelo

| Tabla | Qué guarda |
|---|---|
| `meetup_series` | `group_id` (NOT NULL), `created_by` (organizador de todas las ocurrencias). **Plantilla** con las mismas columnas que copia una cita: `sport` + `discipline` (FK compuesta), `route_id`, `title`, `description`, `municipality_id`, punto de encuentro, distancia, desnivel, duración, nivel, ritmo mín/máx (s/km), `attributes jsonb`, `max_participants`, `visibility`, URLs sociales. **Regla**: `frequency` (`weekly`), `interval_weeks` (1–4), `weekdays smallint[]` (ISO 1 = lunes … 7 = domingo, no vacío), `local_time time`, `timezone` (IANA), `starts_on date`, `ends_on date` (inclusivo, NULL = sin fin), `horizon_days` (7–60, def. 14). `is_active` + `paused_at` (CHECK `is_active ⇔ paused_at IS NULL`), `last_generated_at` (no toca `updated_at`) |
| `meetups` | + `series_id`, `series_occurrence_date` (las dos o ninguna, CHECK), `series_detached` (editada por su cuenta). UNIQUE `(series_id, series_occurrence_date)`: la generación es idempotente |

Migración: `1800700000000_meetup-series` (ver [DATABASE.md](../architecture/DATABASE.md)). Borrar
una serie (ningún endpoint lo hace) solo desvincula sus citas (trigger `BEFORE DELETE`).

## Regla (`packages/config/src/meetup-series.ts`)

- Semanal, cada `intervalWeeks` semanas, los `weekdays` indicados.
- **Ancla**: la semana ISO (lunes) de `startsOn`. Con intervalo 2, la semana de `startsOn` es "sí",
  la siguiente "no", etc., da igual desde qué día se pregunte. Los días anteriores a `startsOn`
  (aunque sean de esa primera semana) y posteriores a `endsOn` nunca son ocurrencias.
- `localTime` es hora de pared en `timezone`. Cada ocurrencia se convierte a **su** instante UTC
  (`localDateTimeToInstant`), así que las 09:00 siguen siendo las 09:00 tras el cambio de hora.
- **Cambio de hora** (Europe/Madrid):
  - Primavera (último domingo de marzo): una hora que **no existe** (02:30) se **adelanta** el
    tamaño del hueco → 03:30 CEST. La ocurrencia conserva su `occurrenceDate`.
  - Otoño (último domingo de octubre): una hora **ambigua** (02:30) toma la **segunda** (02:30
    CET, después de retrasar el reloj).
- "Hoy" es siempre la fecha en la zona de la serie (`localDateInZone`).

Funciones puras: `nextOccurrences(rule, fromDate, toDate, { after? })` (fechas locales
inclusivas; `after` descarta lo que ya empezó), `isOccurrenceDate`, `occurrenceInstant`,
`describeRule` (datos para la UI, sin texto traducido), `parseSeriesPayload`,
`parseSeriesTemplate`, `parseSeriesRecurrence`, `parseSeriesEndsOn`, constantes `SERIES_*`.

### Validación

- `groupId`: UUID obligatorio.
- `template`: exactamente las reglas de `parseMeetupPayload` (deporte, modalidad, título,
  municipio, ritmo, obligatorios por deporte, atributos, aforo, visibilidad, URLs) sin
  `startsAt`/`timezone`/`groupId` (se ignoran si llegan). En el backend, además, las de grupo:
  el grupo practica el deporte (`not_in_group`), aforo ≤ el del grupo (`too_many`, `details.max`),
  grupo privado ⇒ privada (`group_private`), municipio y ruta existentes (`not_found`).
- **Ruta** (como en las citas, `prefillFromRoute` de `lib/meetup-lifecycle.ts`): con `routeId`, la
  plantilla toma de la ruta (publicada y no borrada) la distancia, el desnivel y el tiempo estimado
  **de su deporte** para cada uno de esos campos que llegue **vacío**; lo que escribe el manager
  siempre gana. Al crear se aplica siempre que haya ruta; en el PATCH **solo si `template.routeId`
  cambia**, y "vacío" se mira sobre la plantilla guardada + el cuerpo (no se pisa lo que ya tenía).
  Una ruta desconocida no rellena nada y luego responde `routeId` `not_found`.
- `recurrence`:

| Campo | Regla |
|---|---|
| `frequency` | `weekly` (def.) |
| `intervalWeeks` | entero 1–4 (def. 1; `out_of_range`) |
| `weekdays` | array no vacío de 1–7 (`required`, `invalid`); se deduplica y ordena |
| `localTime` | `HH:MM` (acepta `HH:MM:SS`) |
| `timezone` | IANA (def. `Europe/Madrid`) |
| `startsOn` | fecha real; no anterior a hoy (`past`; en el PATCH solo si cambia); ≤ 365 días (`too_far`) |
| `endsOn` | opcional; ≥ `startsOn` (`range`); no anterior a hoy (`past`; en el PATCH solo si cambia) |
| `horizonDays` | 7–60 (def. 14; `out_of_range`) |

Errores `400 { field, code }` como en las citas; `field` puede ser también `template`,
`recurrence`, `scope`, `frequency`, `intervalWeeks`, `weekdays`, `localTime`, `startsOn`,
`endsOn`, `horizonDays`.

## Permisos

| Quién | Qué |
|---|---|
| **owner/admin activos** de un grupo activo ("managers") | crear, editar, pausar, reanudar, terminar; ven también las pausadas |
| Miembros activos | ver las series activas (lista y detalle) |
| Resto | lista: 404 `group_not_found` (grupo no visible) o 403 `group_membership_required`; detalle: 404 `series_not_found` |

Crear: 403 `group_manager_required` (también si la fila de owner está `pending`).
Las ocurrencias, al ser citas, siguen sus propias reglas: el organizador (el creador) y los
managers del grupo las gestionan una a una.

## Generación

`generateSeriesOccurrences(now?, { seriesId? })` en `apps/backend/src/lib/meetup-series.ts`
(la llamará el worker del bloque 6; aquí no hay cron). Se ejecuta también al crear (en la misma
transacción), al editar y al reanudar.

- Candidatas: `is_active`, grupo activo, `ends_on` no pasado.
- Cada serie en su propia transacción con `pg_try_advisory_xact_lock('meetup-series:<id>')`
  (ocupada → `skipped`, la siguiente pasada la hará) y la fila `FOR UPDATE`.
- Ocurrencias de hoy (zona de la serie) a hoy + `horizon_days`, descartando las que ya
  empezaron. Un único `INSERT … SELECT FROM meetup_series … ON CONFLICT (series_id,
  series_occurrence_date) DO NOTHING` copia la plantilla y, en la misma sentencia, apunta al
  organizador (`created_by` de la serie) como `signed_up`, igual que la creación normal.
- Aforo = `LEAST(serie, grupo)`; visibilidad privada si el grupo es privado.
- No genera si la serie está pausada, el grupo desactivado o el creador ya no es miembro activo
  o su cuenta está bloqueada.
- Devuelve `{ series, skipped, created, meetupIds }`. Idempotente: dos pasadas no duplican nada.
- Sin notificaciones (no hay `meetup_series_created`: sería spam).

## Editar

| Alcance | Cómo |
|---|---|
| **Solo esta** | `PATCH /api/private/meetups/:id` (el de siempre). Marca `series_detached = true`: las ediciones de la serie ya no la tocan |
| **Esta y las siguientes** | `PATCH /api/private/meetup-series/:id { scope: 'future', template?, recurrence? }` |

`scope = future`: se fusionan plantilla y regla guardadas con el cuerpo y se validan enteras.
`sport` y `groupId` son inmutables (400 `immutable`). En una transacción con la serie bloqueada
(advisory lock + `FOR UPDATE`) se bloquean las ocurrencias **futuras** (no empezadas),
`scheduled` y **no separadas**, y después (otra sentencia, para ver los RSVP que esperaban el
bloqueo) se cuenta quién hay:

- **Vacía** (solo el organizador, sin invitados y sin comentarios) → se **borra y regenera** con
  la nueva plantilla/regla (si su fecha sigue en la regla).
- **Ocupada y su fecha sale de la regla** → se **cancela** con motivo `series_changed` y se
  avisa a sus apuntados (`meetup_cancelled`).
- **Ocupada y sigue** → se copia la plantilla en su sitio. La hora sigue la nueva regla (nunca al
  pasado: si caería antes de ahora, conserva la suya). El aforo nunca baja de lo ocupado
  (`GREATEST(nuevo, ocupado)`); si sube, se promociona la cola (`meetup_waitlist_promoted`).
  Cambios de fecha, municipio o punto de encuentro → `meetup_updated` con `data.changes`.
- Las separadas y las canceladas a mano no se tocan (y siguen ocupando su fecha: no se regeneran).

Al final se regenera lo que falte.

## Pausar, reanudar, terminar

- **pause**: `is_active = false`, `paused_at`. No genera; las ocurrencias ya creadas siguen ahí.
- **resume**: vuelve a activarla y genera en la misma transacción.
- **end** `{ endsOn }` (no anterior a hoy, ≥ `startsOn`): fija `ends_on`. Las ocurrencias futuras
  no separadas posteriores a `endsOn`: vacías → borradas; ocupadas → canceladas con
  `series_ended` y aviso.

## Endpoints (`/api/private/*`, `withAuth`)

Sobre `{ success, data | error, details? }`. `:id` inválido → 400 `{ field: 'id' }`.

| Método y ruta | Entrada | Respuesta |
|---|---|---|
| `POST /meetup-series` | `{ groupId, template: MeetupPayload − startsAt/timezone/groupId, recurrence }` | 201 `MeetupSeriesDetail` (ocurrencias ya generadas) · 400 · 403 `no_profile \| group_manager_required` |
| `GET /meetup-series?groupId=&cursor=&limit=` | — | `CursorPage<MeetupSeriesSummary>` (más nuevas primero) · 400 `{ field: 'groupId' \| 'cursor' }` · 403 `group_membership_required` · 404 `group_not_found` |
| `GET /meetup-series/:id` | — | `MeetupSeriesDetail` · 404 `series_not_found` |
| `PATCH /meetup-series/:id` | `{ scope: 'future', template?, recurrence? }` | 200 `MeetupSeriesUpdateResult = { series: MeetupSeriesDetail, applied: { updated, replaced, cancelled, created } }` · 400 · 403 `group_manager_required` · 404 |
| `POST /meetup-series/:id/pause` | — | 200 `{ seriesId, isActive: false, changed }` |
| `POST /meetup-series/:id/resume` | — | 200 `{ seriesId, isActive: true, changed, created }` |
| `POST /meetup-series/:id/end` | `{ endsOn: 'YYYY-MM-DD' }` | 200 `{ seriesId, endsOn, deleted, cancelled }` · 400 `{ field: 'endsOn', code }` |

Tipos (`packages/config/src/meetup-series.ts`):

- `MeetupSeriesSummary = { id, group: { id, slug, name }, sport, discipline, title, municipality:
  { id, name, provinceName }, level, rule: MeetupSeriesRuleDescription, horizonDays, isActive,
  pausedAt, nextOccurrence: { id, slug, startsAt } | null, createdAt, updatedAt }`
- `MeetupSeriesRuleDescription = { frequency, intervalWeeks, everyWeek, weekdays, localTime,
  timezone, startsOn, endsOn }`
- `MeetupSeriesDetail = MeetupSeriesSummary + { template: MeetupSeriesTemplateView, route { id,
  slug, title } | null, organizer: UserSummary | null, occurrences: MeetupSeriesOccurrenceItem[]
  (las 8 próximas no empezadas, canceladas incluidas), permissions: { canEdit, canPause,
  canResume, canEnd } }`
- `MeetupSeriesOccurrenceItem = { id, slug, occurrenceDate, startsAt, status, detached, counts }`

**Citas (compatible hacia atrás)**: `MeetupSummary` / `MeetupDetail` (y las públicas) llevan un
campo opcional `series: { id, detached } | null`.

## Notificaciones

Ninguna nueva. Se usan las de las citas, una por ocurrencia, después del commit:

| Tipo | Cuándo | `data` extra |
|---|---|---|
| `meetup_updated` | edición de la serie cambia fecha/municipio/punto de una ocurrencia ocupada | `changes`, `seriesId` |
| `meetup_cancelled` | la fecha sale de la regla o la serie termina | `reason` = `reasonCode` = `series_changed \| series_ended` (traducir por `reasonCode`), `seriesId` |
| `meetup_waitlist_promoted` | la edición sube el aforo | — |

`cancellation_reason` de esas citas guarda el mismo código (`SERIES_CANCEL_REASONS`).

## Código

| Dónde | Qué |
|---|---|
| `packages/config/src/meetup-series.ts` | Regla, fechas, validación y tipos de la API |
| `apps/backend/src/lib/meetup-series.ts` | Acceso, generación, crear, editar, pausar/reanudar/terminar, lista y detalle |
| `apps/backend/src/lib/meetup-series-api.ts` | Errores de ruta y notificaciones tras el commit |
| `apps/backend/src/app/api/private/meetup-series/**` | Rutas |
| `apps/backend/src/__tests__/unit/lib/meetup-series.test.ts`, `unit/api/meetup-series.test.ts` | Tests (`src/__tests__/series-fakes.ts`: grupo, series y ocurrencias en memoria que responden a `/* series:<nombre> */`) |

Los flujos críticos (crear con permisos, generar dos veces, RSVP, separar una, editar con
ocupadas/vacías/fechas quitadas, pausar/reanudar, terminar, grupo desactivado) se ejecutaron una
vez contra el Postgres local con un test temporal que luego se borró junto con sus filas.

## Pendiente

- Worker que llame a `generateSeriesOccurrences` (bloque 6).
- Traspasar la organización de una serie si su creador deja el grupo (hoy deja de generar).
- Reactivar una ocurrencia cancelada no la sincroniza con la plantilla actual.
- Otras frecuencias (mensual, "el primer sábado").

## Web

- **Crear**: en el paso 1 del asistente, "Repetir cada semana" solo aparece si el grupo elegido
  lo administras (owner/admin, de su overview: `MeetupDraftGroup.canManage`). Días (chips ISO
  1–7 con nombres cortos de `Intl`), cada 1–4 semanas y fin opcional; el horizonte, el de por
  defecto. Al crear con la repetición activa se envía `POST /meetup-series` con la plantilla
  (el payload de la cita sin `startsAt`/`timezone`/`groupId`) y `recurrence` (`localTime` y
  `startsOn` de la fecha y hora elegidas, `timezone` del navegador), validado antes con
  `parseSeriesPayload`; los errores `{ field, code }` vuelven a su paso (días, frecuencia y fin
  junto a la repetición; `startsOn`/`localTime` en la fecha). Después, a la página de la serie.
- **`/private/meetup-series/[id]`** (`SeriesView`): regla en texto (`ruleSummary`: "cada martes y
  jueves a las 19:30 · cada 2 semanas · hasta el 30 jun", con `Intl`), pausada, próximas
  ocurrencias como `MeetupCard` y, según `permissions`, Editar, Pausar/Reanudar y Terminar (con
  fecha) tras confirmación, con un aviso con el resultado.
- **`/private/meetup-series/[id]/edit`** (`EditSeriesForm`): los pasos del asistente para la
  plantilla + la repetición; `PATCH { scope: 'future', template?, recurrence? }` solo con lo que
  cambió (`seriesPatch`), tras un diálogo que explica que las ocupadas se actualizan y se avisa;
  el aviso final resume `applied`.
- **`/private/groups/[slug]/series`**: lista (`GET /meetup-series?groupId=`), "Pausada" para los
  managers, enlace desde la página del grupo para miembros.
- **Ocurrencia**: el chip "Cita fija" enlaza a la serie; para los managers, Editar pregunta
  "Solo esta cita" (`/meetups/:id/edit`) o "Esta y las siguientes" (edición de la serie). Los
  motivos `series_changed` / `series_ended` se traducen (`series.cancelReason.*`).
- Código: `apps/web/src/lib/meetup-series.ts`, `components/meetups/form/SeriesRepeatFields.tsx`,
  `components/meetups/EditScopeDialog.tsx`. Tests: `apps/web/src/__tests__/series.test.tsx`.
