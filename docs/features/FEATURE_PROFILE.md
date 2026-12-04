# Perfil: estadísticas de actividad

Gráfica semanal y contadores de la ficha de una persona (o de la propia), al estilo Strava.
La ficha en sí (`/users/:userId/overview`) está en [FEATURE_SOCIAL.md](FEATURE_SOCIAL.md) y
[FEATURE_PRIVACY.md](FEATURE_PRIVACY.md).

## `GET /api/private/users/:userId/stats?sport=<slug>&weeks=12`

`withAuth`. `userId` = UUID o `me` (yo). Respuesta `ok(UserStats)` (`@rutamigo/config`,
`packages/config/src/types.ts`, junto a `UserOverview`).

| Parámetro | Valores | Por defecto |
|---|---|---|
| `sport` | un slug de `SPORT_SLUGS` | todos |
| `weeks` | entero 4–52 (`USER_STATS_WEEKS`) | 12 |

```json
{
  "restricted": false,
  "sport": "trail",
  "weeks": [{ "weekStart": "2026-11-30", "meetups": 2, "distanceKm": 25.5, "elevationM": 1400, "durationMin": 270 }],
  "totals": { "meetups": 9, "distanceKm": 101.25, "elevationM": 5200, "durationMin": 1080 },
  "thisWeek": { "meetups": 2, "distanceKm": 25.5, "elevationM": 1400, "durationMin": 270 },
  "lifetime": { "meetups": 40, "groups": 3, "friends": 12, "routesCreated": 2 },
  "sportsPracticed": [{ "sport": "trail", "meetups": 30 }, { "sport": "running", "meetups": 10 }]
}
```

- `weeks`: siempre `weeks` entradas, de la más antigua a la actual; `weekStart` es el **lunes**
  en Europe/Madrid (`YYYY-MM-DD`). Las semanas sin citas van con ceros (`generate_series`).
- `totals` = suma de `weeks`; `thisWeek` = la última entrada.
- `lifetime`: `meetups` (todas las asistidas, del deporte si hay `sport`), `groups` (miembro
  activo de grupos activos; con `sport`, grupos de ese deporte), `friends` (amigos con cuenta
  activa; nunca por deporte), `routesCreated` (publicadas y no borradas; con `sport`, rutas de
  ese deporte).
- `sportsPracticed`: todas las asistidas por deporte, de siempre y **sin** filtro de deporte;
  más citas primero.

### Qué cuenta como "asistida"

Plaza (`meetup_participants.status = 'signed_up'`, nunca la cola) en una cita `finished`, sin
`attendance_status = 'no_show'`. Pasar lista es opcional, así que una plaza sin marcar cuenta;
`did_not_finish` también cuenta (fue). La semana es la de `starts_at`.

### De dónde salen distancia, desnivel y tiempo

De lo **planificado en la cita**: `meetups.distance_km`, `elevation_gain_m` y
`estimated_minutes` (al crear una cita sobre una ruta se rellenan con los de la ruta si el
organizador los dejó vacíos). Si la cita los tiene vacíos, se usan los de la ruta
(`routes.distance_km`, `routes.elevation_gain_m`, `route_sports.estimated_minutes` del deporte
de la cita). No se usa la duración real (`finished_at - started_at`): el cierre automático la
haría poco fiable. Distancia redondeada a 2 decimales en SQL y sumada en centésimas en TS.

### Privacidad

- Uno mismo siempre lo ve.
- Otro: si `canSeeActivitySql` no lo permite (actividad `private`, `friends` sin ser amigos,
  perfil restringido) → `200` con `{ restricted: true, sport, weeks: null, totals: null,
  thisWeek: null, lifetime: null, sportsPracticed: null }`. Un bloqueo mío hacia él también da
  `restricted`.
- Son agregados de todas sus citas asistidas (no se identifica ninguna cita), así que no pasan
  por `visibleMeetupSql`.

### Errores

- 400 `Invalid user id` `{ field: "userId" }`, `Invalid sport` `{ field: "sport" }`,
  `Invalid weeks` `{ field: "weeks" }` (no entero o fuera de 4–52).
- 404 `{ reason: "user_not_available" }`: no existe, inactivo, borrado o me bloqueó (como la
  ficha).
- 401 / 403 de `withAuth`; 500 `Internal server error`.

## Código

| Dónde | Qué |
|---|---|
| `apps/backend/src/app/api/private/users/[userId]/stats/route.ts` | Validación |
| `apps/backend/src/lib/user-stats.ts` | Consultas (`getUserStats`, `sumWeeks`, `parseStatsWeeks`) |
| `packages/config/src/types.ts` | `UserStats`, `UserStatsWeek`, `UserStatsTotals`, `UserStatsLifetime`, `UserStatsSport`, `USER_STATS_WEEKS` |
| `apps/backend/src/__tests__/unit/api/user-stats.test.ts` | Tests |

## Web

Un solo componente, `components/profile/ProfileView.tsx`, para **tu perfil** (pestaña Tú,
`/private/profile`, carga tu `overview` con `useUserOverview(profile.userId)`) y el de **otra
persona** (`/private/users/[userId]`, dentro de un `DetailSubheader`). Ambas páginas envuelven la
vista en `<Suspense>` (usa `useSearchParams`).

### Cabecera (estilo Strava)

- Avatar de 88 px (`size-22`) a la izquierda; nombre (`font-heading`), municipio · provincia y la
  fila de `SportBadge` de sus deportes. Nombres con `useDisplayName` ("Usuario eliminado").
- Contadores "N amigos · N grupos · N citas" de `stats.lifetime` (la petición sin deporte); sin
  ella, solo amigos de `overview.counts`. En tu perfil "amigos" enlaza a `/private/contacts`.
- Bio (4 líneas como mucho).
- **Tú**: dos botones iguales *Editar perfil* (→ `/private/settings/profile`) y *Compartir perfil*
  (`shareProfile`: Web Share API con la URL absoluta `/{locale}/private/users/{id}`; sin ella o si
  falla, copia al portapapeles + toast; cancelar la hoja no es un error).
- **Otra persona**: la acción de la relación (ver [FEATURE_SOCIAL.md](FEATURE_SOCIAL.md#web)) y el
  menú ⋯ (quitar amigo, bloquear) con `ConfirmDialog`.

### Pestañas (`Tabs` underline con icono, `?tab=`)

| Pestaña | Contenido |
|---|---|
| `summary` (Resumen, por defecto) | Tarjeta **Progreso** (`ProgressCard`), `RankingBadges` y **Próximas citas** (`activity.upcoming` como `MeetupCard`; "Ver todas" → `/private/meetups` en el tuyo) |
| `activity` (Actividad) | Tarjetas de actividad (`components/feed/ActivityCard`). Tú: las citas terminadas y las fotos de `GET /feed?tab=mine` (una tarjeta por cita, con sus fotos; scroll infinito). Otros: `overview.activity.recent`; `activity: null` → candado "La actividad de X es privada" |
| `groups` (Grupos, solo tú) | `GET /groups?mine=true` como `GroupCard` |
| `routes` (Rutas, solo tú) | `GET /routes?mine=true` como `RouteCard` (`RouteList`) |

No hay endpoint de grupos ni de rutas **de otra persona**, así que en perfiles ajenos solo hay
Resumen y Actividad (`OTHER_PROFILE_TABS`).

### Progreso (`ProgressCard` + `WeeklyChart`)

- Chips de deporte (`aria-pressed`): Todos + `sportsPracticed`; elegir uno pide
  `GET /users/{me|id}/stats?sport=&weeks=12` (`useUserStats`), "Todos" reutiliza la respuesta base.
- Rango de la semana elegida ("Esta semana · 30 nov – 6 dic", `aria-live`) y sus tres cifras:
  Distancia (km con un decimal), Tiempo (h/min) y Desnivel (m).
- Gráfica "Últimas 12 semanas": SVG hecho a mano al **ancho real** del contenedor
  (`ResizeObserver`), línea + puntos en `stroke-primary` / `fill-primary`, tres guías con etiqueta a
  la derecha (0, mitad y un máximo "bonito" `niceMax`: 1 · 2 · 2,5 · 5 × 10ⁿ; 10 km si todo es 0),
  meses bajo el eje (`Intl`, es/en/fr) y la semana elegida (por defecto la última) con línea
  vertical y punto grande. Tocar (o pasar el ratón por) una semana la elige; con el foco, ← → Inicio
  Fin. Accesible: `role="img"` con resumen en `aria-label` + tabla `sr-only` con todas las semanas.
  Todo a cero → línea plana y "Apúntate a una cita para empezar a sumar".

### Restringido y bloqueado

- `overview.restricted` o `stats.restricted`: cabecera (nombre, avatar, municipio, deportes) y una
  tarjeta con candado "Este perfil es privado" con la acción de amistad; sin pestañas.
- `blocked_by_me`: cabecera mínima, aviso y "Desbloquear"; no se piden estadísticas.

### Código y tests

| Dónde | Qué |
|---|---|
| `components/profile/ProfileView.tsx` | Vista, cabecera, contadores, `shareProfile`, `ProfileSkeleton` |
| `components/profile/ProfileRelationship.tsx` | `useProfileRelationship`, acciones y menú ⋯ |
| `components/profile/ProgressCard.tsx`, `WeeklyChart.tsx` | Progreso y gráfica |
| `components/profile/ProfileSections.tsx` | Próximas citas, actividad, grupos, rutas, candado |
| `hooks/useUserOverview.ts`, `hooks/useUserStats.ts` | Datos |
| `lib/profile-stats.ts` | Pestañas, escala, meses, formatos |
| `apps/web/src/__tests__/profile.test.tsx` | Cabecera, compartir, pestañas, gráfica, chips, restringido, acciones |
