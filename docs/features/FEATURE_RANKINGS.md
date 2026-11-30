# Rankings mensuales (bloque 11)

Cada mes natural (hora de Madrid) hay dos rankings: **general** (interacción: salir y participar)
y **organizadores** (citas organizadas que de verdad se celebraron). Cada uno existe para
**todos los deportes juntos** (`sport = 'all'`) y para **cada deporte** del catálogo. Las
posiciones se calculan en lote (worker cada hora o desde el panel) y se guardan: ningún endpoint
ordena a nadie al vuelo. El 1.º, 2.º y 3.º de un mes cerrado ganan una **insignia**.

Portado de Bicicita (`interaction-score.ts`, `rankings.ts`), corrigiendo sus defectos (al final).

## Qué cuenta

Una cita pertenece al mes de su `starts_at`. Una cita está **celebrada** si no está cancelada y
está `finished` o su inicio ya pasó. Solo cuentan las **plazas** (`meetup_participants.status =
'signed_up'`): la lista de espera nunca. Los invitados sin cuenta tampoco (un organizador podría
inventárselos).

### General

| Señal | Qué es | Peso | Tope (elementos/mes) | ¿Por deporte? |
|---|---|---|---|---|
| `meetupAttended` | Cita celebrada con asistencia confirmada (`present` / `completed`), también las propias | 10 | 20 | sí |
| `meetupJoined` | Cita celebrada con plaza y sin pase de lista (`signed_up`) o `did_not_finish` | 6 | 20 | sí |
| `meetupSignup` | Plaza en una cita **no cancelada** del mes organizada por otra persona | 3 | 20 | sí |
| `noShow` | Marcado `no_show` en una cita celebrada (penalización) | −8 | sin tope | sí |
| `comment` | Comentario en una cita no cancelada (por la fecha del comentario) | 1 | 30 | sí |
| `photo` | Foto subida a una cita no cancelada | 2 | 10 | sí |
| `friendship` | Amistad nueva (una fila por persona) | 2 | 10 | no |
| `groupJoined` | Entrada como miembro activo en un grupo activo | 3 | 5 | no |
| `activeDay` | Día con actividad en la app (`user_activity_days`) | 2 | 25 | no |

### Organizadores

| Señal | Qué es | Peso | Tope | ¿Por deporte? |
|---|---|---|---|---|
| `meetupHeld` | Cita propia celebrada con **≥ 1 participante registrado más** (que no sea `no_show`) | 15 | 30 | sí |
| `participant` | Otros participantes registrados de esas citas (sin `no_show`) | 3 | 150 | sí |
| `seriesOccurrence` | De esas citas, las que son ocurrencia de una cita fija (bonus) | 5 | 30 | sí |
| `lateCancellation` | Cita propia con gente apuntada, **cancelada por el organizador** a menos de 24 h del inicio | −10 | sin tope | sí |

- Puntos de una señal = `min(cantidad, tope) × peso`. La puntuación es la suma, **nunca menor
  que 0**. Pesos enteros (±1000; las penalizaciones ≤ 0), topes enteros 1–1000 o `null`.
- Las señales sin deporte (amistades, grupos, días activos) **solo suman en `all`**; en el
  ranking de un deporte solo cuentan sus citas, comentarios y fotos.
- `breakdown` (jsonb) de cada fila: `{ counts, points, eligible }` (cantidades sin tope y puntos
  ya con tope).

### Requisitos para tener posición

- **General**: ≥ `minMeetups` (1) citas celebradas con participación (`meetupAttended` +
  `meetupJoined`) **en ese ámbito** y ≥ `minActiveDays` (1) días activos en el mes. Solo chatear,
  apuntarse o hacer amigos no basta.
- **Organizadores**: ≥ `minMeetups` (1) `meetupHeld` en ese ámbito y los mismos días activos (si
  no, una cita fija generada sola daría puntos a alguien que ya no usa la app).
- Además: perfil activo, no excluido desde el panel y puntuación > 0.
- **Ranking de competición** (1, 2, 2, 4): los empates comparten posición. Quien no cumple queda
  guardado con `rank = NULL` (el panel lo ve; su `me` muestra puntos y `breakdown`).

### Configuración

`ranking_config` (claves `general`, `organizers`, `eligibility`), editable con
`PATCH /api/webadmin/rankings/config`. Lo guardado se fusiona sobre `RANKING_DEFAULT_CONFIG`
(`packages/config/src/rankings.ts`): una clave que falta o un valor inválido usa el valor por
defecto. Los cambios valen **desde el siguiente refresco**; los meses cerrados no cambian.

## Días activos

`withAuth` ya actualizaba `last_seen_at` como mucho cada 5 minutos por persona. La misma
sentencia (un CTE `UPDATE … RETURNING` + `INSERT INTO user_activity_days … ON CONFLICT DO
NOTHING`) apunta el día local de Madrid: un solo viaje a la base de datos y solo cuando el
`UPDATE` se ejecuta. Toda acción de la app pasa por `/api/private/*`, así que basta con eso. Las
consultas que caigan dentro de los 5 minutos tras la medianoche de una sesión que ya venía del
día anterior se apuntan en el siguiente hueco de 5 minutos. Antes de esta migración no hay días
guardados (el mes del despliegue empieza a contar desde ese día).

## Periodos y cierre

- `refreshRankings(now, { period? })` (`lib/rankings-refresh.ts`) recalcula el **mes actual** y,
  hasta el día `RANKING_FINALIZE_DAY` (**3**, hora de Madrid) del mes, también el **anterior**
  (la asistencia de las citas de fin de mes se marca a veces un día o dos después). La primera
  ejecución desde el día 3 recalcula el anterior por última vez y lo **cierra** (`is_final`); un
  mes cerrado **nunca se vuelve a tocar** (ni siquiera se calculan sus estadísticas).
- Con `period`, solo ese mes (no futuro): un mes anterior al pasado se cierra al calcularlo; el
  actual nunca.
- **Upsert, no borrar todo**: `INSERT … ON CONFLICT DO UPDATE … WHERE (…) IS DISTINCT FROM (…)`
  (las filas sin cambios no se reescriben y su `updated_at` se mantiene) y después se borran solo
  las filas que ya no tienen ninguna señal (p. ej., la única cita se canceló).
- **Una transacción por (periodo, categoría)**: bloquea su fila de `ranking_periods` (`FOR
  UPDATE`) y vuelve a mirar `is_final`, así dos ejecuciones a la vez (dos workers, o worker +
  panel) se serializan y la segunda ve el mes cerrado.
- Las estadísticas del mes salen de **una sola consulta agregada** (`RANKING_STATS_SQL` en
  `lib/rankings-score.ts`, CTEs) para todas las personas y deportes; las puntuaciones y posiciones
  se calculan en TypeScript (funciones puras con tests). Sin N+1.

## Visibilidad

- Lista de un usuario: se quitan las personas **bloqueadas en cualquier sentido** y las cuentas
  inactivas, pero **cada cual conserva la posición calculada** (la lista puede ir 1, 2, 4). No se
  anonimiza: simplemente no aparecen. `limit` se aplica después del filtro.
- Excluidos desde el panel (`profiles.exclude_from_ranking`): conservan sus filas sin posición
  desde el siguiente refresco; en meses abiertos se ocultan de las listas al momento; los meses
  cerrados quedan como se otorgaron, pero sus insignias no se muestran mientras sigan excluidos.
- `me` se calcula sobre el ranking entero (no sobre la lista filtrada): `toNext` = puntos para
  **igualar** la siguiente puntuación mejor (empatar da la posición), `podiumGap` = puntos para
  igualar la puntuación más baja del podio (0 si ya estás). Ambos `null` sin posición.

## Endpoints

Sobre `{ success, data | error, details? }`. Tipos en `@rutamigo/config` (`rankings.ts`).

| Método y ruta | Entrada | Respuesta |
|---|---|---|
| `GET /api/private/rankings` | `period` (`YYYY-MM` o `current`, por defecto el actual; no futuro), `category` (`general` \| `organizers`), `sport` (`all` \| slug), `limit` (20, máx. 100) | `RankingList = { period, category, sport, isFinal, refreshedAt, items: RankingRow[], me: MyRanking, eligibility?: { minMeetups, minActiveDays } }`. `eligibility` = los mínimos **actuales** de `ranking_config` (fusionados sobre `RANKING_DEFAULT_CONFIG`; si la lectura falla, los por defecto) para la pista "cómo entrar en el ranking": cambia en cuanto un admin los edita (en un mes ya cerrado pueden no ser los que se aplicaron entonces). Opcional para clientes antiguos. `RankingRow = { rank, score, user: UserSummary }`. `MyRanking = { rank, score, breakdown, toNext, podiumGap, excluded }` · 400 `{ field: 'period' \| 'category' \| 'sport' }` |
| `GET /api/private/rankings/periods` | — | `RankingPeriod[] = { period, isFinal, refreshedAt, finalizedAt }`, más reciente primero (máx. 36) |
| `GET /api/private/rankings/badges` | `userId` (por defecto yo) | `RankingBadge[] = { period, category, sport, rank }` (rank 1–3, meses cerrados) · 400 `{ field: 'userId' }` · 404 `user_not_available` (no existe, inactivo o bloqueo en cualquier sentido) |
| `GET /api/webadmin/rankings` | `period`, `category`, `sport`, `limit` (50, máx. 200), `offset` | `AdminRankingList = { period, category, sport, isFinal, refreshedAt, items: AdminRankingRow[], total, limit, offset }`. `AdminRankingRow = { rank \| null, score, userId, name, email, isActive, excluded, breakdown, updatedAt }`; con posición primero, luego el resto por puntos. Sin filtro de bloqueos |
| `GET /api/webadmin/rankings/config` | — | `{ config: RankingConfig, defaults: RankingConfig, updatedAt }` |
| `PATCH /api/webadmin/rankings/config` | parcial `{ general?: { <señal>?: { weight?, cap? } }, organizers?: …, eligibility?: { minMeetups?, minActiveDays? } }` | 200 igual que el GET · 400 `{ field: 'general.comment.weight', code: 'invalid_body' \| 'unknown_key' \| 'invalid' \| 'not_integer' \| 'out_of_range' \| 'empty' }` |
| `POST /api/webadmin/rankings/refresh` | `{ period? }` (vacío = meses abiertos) | `{ results: [{ period, category, status: 'refreshed' \| 'finalized' \| 'final', rows, ranked, removed }] }` · 400 `{ field: 'period' }` |
| `GET·PATCH /api/webadmin/users/:userId/ranking` | PATCH `{ exclude: boolean }` | `{ userId, exclude }` · 400 `{ field: 'userId' \| 'exclude' }` · 404 |

`PATCH /api/webadmin/users/:userId` (`{ isActive }`) ya existía, por eso la exclusión va en una
subruta propia.

## Worker

`rankings-refresh` (`src/worker/jobs/rankings-refresh.ts`): cada **hora** a los :07, timeout
15 min. Con la consulta agregada cuesta una consulta por mes y dos transacciones cortas, así que
la clasificación nunca tiene más de una hora de retraso (Bicicita la recalculaba cada ~24 h y se
iba desplazando). Comprueba `ctx.signal` entre transacciones. `summary` en `job_runs`:
`{ results: [{ period, category, status, rows, ranked, removed }] }`. Ver
[FEATURE_WORKER.md](FEATURE_WORKER.md).

## Defectos de Bicicita corregidos

- Las citas **canceladas** y sus RSVP, comentarios y fotos ya no puntúan; los `no_show` y las
  cancelaciones tardías penalizan.
- Nada de totales históricos en la puntuación: solo el mes.
- Sin N+1 (Bicicita hacía consultas por grupo): una consulta agregada por mes.
- Pesos configurables desde el panel en vez de constantes en el código.
- No se borra el mes entero en cada refresco (upsert + borrado de lo que sobra) y lo cerrado no se
  toca.
- Ranking por deporte.
- Refresco cada hora alineado al reloj en vez de "cada 24 h desde la última vez".
- Los invitados no cuentan (no se pueden inventar participantes).

## Código

| Dónde | Qué |
|---|---|
| `packages/config/src/rankings.ts` | Categorías, señales, `RANKING_DEFAULT_CONFIG` (alias `RANKING_DEFAULT_WEIGHTS`), `RANKING_FINALIZE_DAY`, periodos, tipos de la API, `parseRankingConfigPatch`, `mergeRankingConfig`, `applyRankingConfigPatch` |
| `apps/backend/migrations/1801200000000_rankings.mjs` | `user_activity_days`, `ranking_config` (semilla), `ranking_periods`, `monthly_rankings`, `profiles.exclude_from_ranking` |
| `apps/backend/src/lib/rankings-score.ts` | `RANKING_STATS_SQL`, puntuación, ámbitos por deporte, ranking de competición |
| `apps/backend/src/lib/rankings-refresh.ts` | `planRankingRefresh`, `refreshRankings` |
| `apps/backend/src/lib/rankings-config.ts` | Leer / guardar `ranking_config` |
| `apps/backend/src/lib/rankings.ts` | Listas, `me`, periodos, insignias, vista del panel, exclusión |
| `apps/backend/src/lib/middleware/withAuth.ts` | `ACTIVITY_UPDATE_SQL` con `user_activity_days` |
| `apps/backend/src/app/api/{private,webadmin}/rankings/…`, `webadmin/users/[userId]/ranking` | Rutas |
| `apps/backend/src/__tests__/unit/lib/rankings-*.test.ts`, `ranking-config.test.ts`, `unit/api/rankings.test.ts` | Tests unitarios |
| `apps/backend/src/__tests__/integration/rankings-refresh.db.test.ts` | Contra PostgreSQL real (solo con `RANKINGS_DB_URL`; siembra filas en marzo de 2001 y las borra) |

## Panel de administración

Pantalla **Rankings** (`apps/webadmin/src/app/rankings/page.tsx`, entrada en el menú). Solo llama
a `/api/webadmin/*` (`rankings`, `rankings/config`, `rankings/refresh`, `users/:id/ranking`,
`sports`).

- **Filtros**: mes (generado en el cliente desde el mes actual de Madrid hacia atrás, 24 meses;
  el endpoint de periodos es privado), categoría (Interacción / Organización) y deporte (Todos +
  catálogo). La cabecera muestra «Mes cerrado» o «Abierto · actualizado hace X» con `isFinal` /
  `refreshedAt` de la propia lista.
- **Tabla** (50 por página): posición («—» sin posición), nombre y email, puntos, si cumple los
  requisitos, chips *Excluido* / *Inactivo* y última actualización. Cada fila se despliega con el
  desglose (cantidad y puntos por señal, etiquetas en español).
- **Excluir del ranking / Incluir**: `PATCH /users/:id/ranking` tras un `ConfirmDialog`, luego
  recarga.
- **Recalcular ahora**: `POST /rankings/refresh` sin cuerpo (meses abiertos) o con el mes elegido
  («Solo <mes>»); muestra el resumen por periodo y categoría. Deshabilitado mientras corre.
- **Configuración de puntuación** (`components/RankingConfigPanel.tsx`): peso y tope de cada
  señal y los requisitos, con el valor por defecto al lado y «Restablecer» por campo. Valida en el
  cliente con `parseRankingConfigPatch` campo a campo (enteros, penalizaciones ≤ 0, topes 1–1000
  o vacío = sin tope), envía solo lo cambiado y coloca los 400 `{ field, code }` bajo su input.
  Avisa al cerrar con cambios sin guardar (`ConfirmDialog`) y al salir de la página
  (`beforeunload`). Los cambios valen desde el siguiente recálculo y nunca para meses cerrados.
- Ayudantes en `apps/webadmin/src/lib/rankings.ts`; tests en
  `apps/webadmin/src/__tests__/rankings{,-lib}.test.ts(x)`.

## Web

Pantalla **Rankings** (`apps/web/src/app/[locale]/private/rankings/`). Solo `privateApi`
(`rankings`, `rankings/periods`, `rankings/badges`). Sin bloqueo por insignias (Bicicita lo
tenía): todo el mundo ve los rankings. Pertenece a la pestaña Explorar (sin pestaña propia).

- **Todo en la URL**: `?category=general|organizers&sport=all|<slug>&period=YYYY-MM` (los
  valores por defecto no se escriben; lo desconocido vuelve al defecto). Pestañas Interacción /
  Organización en el subheader, chips Todos + cada deporte (`RANKING_SPORTS`) y selector de mes:
  «Este mes» primero y después los meses de `/rankings/periods` («<Mes> · cerrado» si `isFinal`);
  sin periodos (error) queda solo «Este mes». Cambiar algo hace `router.replace` sin scroll.
- **Cabecera de estado**: «Mes cerrado: posiciones definitivas», «Actualizado hace X»
  (`refreshedAt`) o «Aún sin calcular».
- **Tu mes** (`MyMonthCard.tsx`, arriba): posición o «Aún sin posición», puntos, `toNext`
  («X puntos para subir un puesto»), `podiumGap` («X puntos para el podio» / «Estás en el
  podio»), «¡Vas en cabeza!» en el 1.º. Sin posición: el requisito de la categoría con los
  mínimos de `eligibility` («ve al menos a 2 citas este mes y entra en la app al menos 3 días»,
  plurales ICU `hint.generalCount|organizersCount`; con `minActiveDays = 0` se omite esa parte); sin
  `eligibility` (API antigua) el texto genérico `hint.general|organizers`; o «suma puntos» si ya cumple (`eligible`); en meses
  cerrados no hay consejos. Excluido: solo el texto explicativo. **Desglose** desplegable
  (botón `aria-expanded`): tabla con cada señal de la categoría (`GENERAL_SIGNALS` /
  `ORGANIZER_SIGNALS`), cantidad y puntos con tope; en un deporte, amistades, grupos y días activos
  dicen «Solo en Todos» (`RANKING_SPORT_SIGNALS`).
- **Podio** (1–3, como mucho tres tarjetas aunque haya empates) y **filas** del 4 en adelante,
  con medallas (`components/rankings/RankMedal.tsx`: Sun con Ink, muted, Coral suave) y enlace al
  perfil. Las posiciones se pintan tal cual llegan (1, 3, 4 si alguien está bloqueado). Listas
  `<ol>`; cada enlace se anuncia «Posición N: nombre, X puntos» (o «tú») y la fila propia va
  resaltada. Límite 50.
- Estados: esqueleto, error con Reintentar, vacío (con «Buscar citas» solo en meses abiertos).
- **Entradas**: tarjeta «Rankings» en Explorar (`_explore/RankingTeaser.tsx`, interacción / todos
  / mes actual, `limit=3`: «Vas n.º N este mes» o CTA) y enlace en Perfil.
- **Medallas** (`components/rankings/RankingBadges.tsx`): en Perfil (las mías) y en
  `/private/users/[userId]` (`?userId=`): «Oro: Interacción · Trail · oct 2026» con icono de
  medalla y mes localizado. No se pinta nada sin medallas, con 404 (`user_not_available`) ni con
  error.
- Textos en `rankings.*` de `messages/{es,en,fr}.json`; ayudantes en `src/lib/rankings.ts`;
  tests en `src/__tests__/rankings.test.tsx` (consulta en la URL, podio y filas con huecos,
  estados de Tu mes, etiquetas de todas las señales en los tres idiomas, medallas, Explorar).
