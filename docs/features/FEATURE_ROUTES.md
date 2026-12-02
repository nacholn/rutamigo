# Rutas (bloque 12)

Rutas reutilizables con track GPX opcional: distancia, desnivel y mapa estático calculados en el
servidor, varias modalidades deportivas por ruta (con su tiempo estimado), fotos, rutas de grupo
y selección en el asistente de citas. Basado en Bicicita (`routes`, `upload-gpx`, `ride-stats`),
sin su mapa de teselas (CyclOSM desde el servidor) ni su parser por regex sin límites.

## Modelo

| Tabla | Qué |
|---|---|
| `routes` | `1800100000000` + `1801300000000`. Título, slug (estable: no cambia al editar), descripción, `municipality_id` (salida) + `start_latitude/longitude`, `end_latitude/longitude`, `distance_km`, `elevation_gain_m` / `_loss_m`, `max_altitude_m` / `min_altitude_m`, `route_type`, `terrain[]`, `difficulty`, `gpx_file_path`, `gpx_original_name`, `url`, `bbox numeric[4]`, `polyline jsonb`, `points_count`, `map_image_path_base`, `main_image_path_base`, `is_published`, `deleted_at`, `created_by` |
| `route_sports` | PK `(route_id, sport)`, `estimated_minutes`, `estimate_is_manual` |
| `route_images` | Fotos (`image_path_base` único, keyset `(route_id, created_at, id)`) |
| `group_routes` | PK `(group_id, route_id)`, `display_order`, `added_by`, `created_at` |

`meetups.route_id` y `meetup_series.route_id` apuntan a la ruta (`ON DELETE SET NULL`).

## Pipeline de subida

```
multipart (gpx + campos) ─► readForm (Content-Length, 413) ─► rejectUnknownForm ─► readSingleFile (file.size, 413)
  ─► parseRoutePayload (con GPX: las estadísticas no se escriben a mano → not_applicable)
  ─► analyseGpx: validateGpx (10 MB, raíz <gpx) ─► sin DOCTYPE/ENTITY ─► tokenizador lineal ─► estadísticas
  ─► perfil, deportes activos, municipio (el enviado o el más cercano a la salida)
  ─► archivos: saveRouteGpx (UUID aleatorio, `wx`) + PNG del mapa ─► processAndSaveImage('routes')
  ─► transacción: routes + route_sports (si falla: se borran los archivos nuevos)
  ─► (PATCH) tras el COMMIT: se borran el GPX y el mapa sustituidos
```

### Parser (`apps/backend/src/lib/gpx.ts`, puro)

- **Nunca un parser XML general**: un único recorrido con una regex acotada
  (`[^>]{0,1000}`) sobre `trkseg`, `trkpt`, `rtept` y `ele`. Ningún caso es cuadrático: los
  comentarios y CDATA se quitan con `indexOf` (`stripBlocks`), no con una regex perezosa.
- **XXE / billion laughs**: cualquier `<!DOCTYPE` o `<!ENTITY` → 400 `invalid_file`. Nada se
  expande nunca.
- Puntos: los del track (`trkpt`); si no hay, los de la ruta (`rtept`). Los waypoints (`wpt`)
  no forman parte del recorrido. Prefijos de espacio de nombres admitidos (`<g:trkpt>`).
- Coordenadas fuera de rango → el punto se ignora. `ele` fuera de −500…9000 m → sin altitud.
- Límites: `FILE_LIMITS.gpxMaxBytes` (10 MB) y `ROUTE_LIMITS.gpxMaxPoints` (50.000 puntos →
  400 `gpx_too_many_points`); menos de 2 puntos válidos o longitud 0 → `gpx_no_points`; más de
  1.000 km o más de 20.000 m de desnivel → `invalid_file`.

### Estadísticas

| Dato | Regla |
|---|---|
| Distancia | Suma haversine (`haversineKm`) **dentro de cada `trkseg`** (el salto entre segmentos no cuenta), km con 2 decimales |
| Desnivel + / − | Histéresis de `ROUTE_LIMITS.elevationThresholdM` = **3 m**: la altitud de referencia solo se mueve (y suma) cuando el track ha subido o bajado al menos 3 m desde ella, así el ruido del GPS (±1–2 m) no se acumula. Cada segmento reinicia la referencia. Sin altitudes → `null` |
| Altitud máx. / mín. | De los puntos en bruto, redondeadas |
| Inicio, fin, bbox | Primer y último punto; caja `[minLat, minLng, maxLat, maxLng]` (6 decimales) |
| Circular | Inicio y fin a menos de `loopThresholdM` = **200 m** → `route_type = 'circular'`, si no `point_to_point` (solo cuando el autor no elige el tipo; en una edición, solo si la ruta no tenía GPX) |
| Polilínea | Douglas–Peucker iterativo en proyección local en metros, tolerancia desde 2 m doblando hasta que quepa en `polylineMaxPoints` = **300**; si tras 16 rondas no cabe, muestreo uniforme. `[lat, lng]` con 5 decimales (≈ 1 m) |
| Municipio | `nearestMunicipality(lat, lng, 30 km)` (`lib/municipalities.ts`: bounding box indexado + haversine sobre los centros). Sin ninguno a 30 km → 400 `municipalityId required` (hay que enviarlo). El enviado siempre gana |

### Tiempo estimado por deporte (`estimateMinutes`, `@rutamigo/config`)

`minutos = (km × secPerKm + desnivel/100 × secPer100mGain) / 60`, redondeado, mínimo 1, máximo
`MEETUP_MAX_ESTIMATED_MINUTES`. Valores en `ROUTE_ESTIMATE_RULES`:

| Deporte (métrica) | En llano | Por cada 100 m de subida |
|---|---|---|
| running (ritmo) | 6:00 min/km | +1 min |
| trail (ritmo) | 7:30 min/km | +6 min |
| trekking (duración, Naismith) | 12 min/km (5 km/h) | +10 min (1 h cada 600 m) |
| cycling (velocidad) | 3 min/km (20 km/h) | +5 min |

El autor puede escribir el tiempo de un deporte (`estimatedMinutes: { trail: 150 }`): queda
`estimate_is_manual = true` y sobrevive a una nueva distancia o a otro GPX. `null` para un deporte
vuelve al cálculo automático. Los automáticos se recalculan cuando cambian distancia o desnivel.

### Mapa estático (`apps/backend/src/lib/route-map.ts`)

- SVG → PNG con sharp, **sin teselas ni claves externas** (pedir teselas de OSM desde un servidor
  incumple su política de uso; el mapa interactivo de la web es Leaflet en el navegador).
- 1200 × 630 (tamaño de tarjeta social), Web Mercator ajustado con 60 px de margen sin deformar,
  cuadrícula suave, track Coral con halo Ink, salida verde (Trail) y llegada Berry (un solo
  anillo si es circular). Sin texto (no necesita fuentes en el contenedor).
- Colores: `ROUTE_MAP_PALETTE` en `@rutamigo/config`, los mismos valores que
  `packages/ui/src/theme.css` (un PNG no puede leer variables CSS). Es el único sitio con esos
  hex; si cambia el tema, cambia ahí.
- Se guarda con `processAndSaveImage(png, 'routes', routeId)` (4 tamaños WebP) en
  `map_image_path_base`. Es la imagen principal mientras la ruta no tiene fotos. Si falla el
  render, la ruta queda sin vista previa (se registra el error; la subida no falla).

## Permisos y visibilidad

| | Ver | Editar (`PATCH`, fotos) | Borrar |
|---|---|---|---|
| Autor (`created_by`) | sí (también despublicada) | sí | sí |
| Owner / admin activo de un grupo activo que la lista | sí (también despublicada) | sí | no |
| Cualquier persona con sesión | si está publicada | no | no |
| Público (`/api/public`) | si está publicada | — | — |
| Panel | todas (también borradas) | sí (y `isPublished`) | borrado físico si nadie la usa |

- Borrada (`deleted_at`) = invisible para todos menos el panel (404). Las citas la siguen
  referenciando, pero su `route` sale `null` (el join filtra `deleted_at IS NULL`) y ya no se puede
  elegir (`routeExists`).
- `is_published` lo controla el panel (moderación). Una ruta nueva está publicada.
- Fotos: suben autor y managers de un grupo que la lista (máx. `ROUTE_LIMITS.photosMax` = 12,
  comprobado antes de procesar y otra vez con la ruta bloqueada); borran el autor de la foto, el
  de la ruta y esos managers. La primera foto sustituye al mapa como principal; al borrar la
  principal pasa a la siguiente foto o vuelve al mapa.

### Borrado (`DELETE /api/private/routes/:id`)

- Si alguna cita o cita fija la usa: **borrado lógico** (`deleted_at = NOW()`, se quita de todos
  los grupos, los archivos se conservan). Respuesta `{ id, mode: 'soft' }`.
- Si no: se borran la fila (CASCADE a deportes, fotos y grupos) y, tras el COMMIT, el GPX, el mapa
  y las fotos. `{ id, mode: 'hard' }`.

## Citas

`createMeetup` / `updateMeetup` (`lib/meetup-lifecycle.ts`, `prefillFromRoute`): con un `routeId`
publicado y vivo, los campos `distanceKm`, `elevationGainM` y `estimatedMinutes` (el de
`route_sports` del deporte de la cita) que lleguen vacíos se rellenan desde la ruta **antes** de
validar, así una cita de trail sobre una ruta no necesita escribir distancia ni desnivel. Lo que
escribe el organizador siempre gana. En una edición solo actúa al cambiar de ruta y solo sobre
campos vacíos. Las citas fijas (`meetup-series.ts`) no rellenan todavía.

## Endpoints

Todos con `ok()/fail()`. Errores de campo: `400 { field, code, index? }` (`code`: `required ·
invalid · too_short · too_long · too_many · duplicate · not_applicable · not_found`). Errores del
GPX: `400/413 { field: 'gpx', code }` (`required · too_many · too_large · invalid_file ·
gpx_no_points · gpx_too_many_points`). Un campo que no se espera → `400 { field }`.

| Método y ruta | Capa | Entrada | Respuesta |
|---|---|---|---|
| `GET /api/private/routes?q=&sport=&municipalityId=&near=&radiusKm=&distanceMin=&distanceMax=&mine=true&groupId=&cursor=&limit=` | private | — | `CursorPage<RouteSummary>` (más recientes primero; publicadas + mías; `mine` solo mías; `groupId` las de un grupo visible, si no 400 `{ field: 'groupId' }`) |
| `POST /api/private/routes` | private | multipart (`gpx` + campos) o JSON (manual) | 201 `RouteDetail` · 400 · 403 `no_profile` · 413 |
| `GET /api/private/routes/:idOrSlug` | private | — | `RouteDetail` · 404 `route_not_found` |
| `PATCH /api/private/routes/:id` | private | JSON o multipart con `gpx` nuevo; cualquier subconjunto | `RouteDetail` · 403 `not_route_editor` · 404 |
| `DELETE /api/private/routes/:id` | private | — | `RouteDeleted { id, mode: 'soft' \| 'hard' }` · 403 `not_route_owner` · 404 |
| `GET /api/private/routes/:id/images` | private | — | `RouteImageList { items, max, canUpload, remaining }` |
| `POST /api/private/routes/:id/images` | private | `photos` (1–5) | 201 `RouteImagesAdded { items, mainImagePathBase }` · 403 · 409 `image_limit { max, remaining }` |
| `DELETE /api/private/routes/:id/images/:imageId` | private | — | `RouteImageDeleted { id, deleted, mainImagePathBase }` · 403 `not_allowed` · 404 `image_not_found` |
| `GET /api/private/groups/:id/routes` | private | — | `GroupRouteList { items: (RouteSummary & { addedAt })[], canManage, max }` · 404 `group_not_found` |
| `POST /api/private/groups/:id/routes/:routeId` | private | — | 201 (200 si ya estaba) `GroupRouteChange { groupId, routeId, attached: true }` · 403 `not_group_manager` · 404 `route_not_found` · 409 `group_routes_limit { max }` |
| `DELETE /api/private/groups/:id/routes/:routeId` | private | — | `GroupRouteChange { attached: false }` (idempotente) |
| `GET /api/public/routes?…` | public | mismos filtros sin `mine` / `groupId` | `CursorPage<RouteSummary>` (solo publicadas) |
| `GET /api/public/routes/:slug` | public | — | `PublicRouteDetail` (`creatorName` y `images: string[]`; sin permisos ni perfil del autor) |
| `GET /api/webadmin/routes?search=&status=all\|published\|unpublished\|deleted&limit=&offset=` | webadmin | — | `PaginatedData<AdminRoute>` |
| `GET /api/webadmin/routes/:id` | webadmin | — | `AdminRouteDetail` |
| `PATCH /api/webadmin/routes/:id` | webadmin | JSON `{ isPublished?, ...campos }` | `AdminRouteDetail` (no edita borradas: 404) |
| `DELETE /api/webadmin/routes/:id` | webadmin | — | `{ id, deleted: true }` · 409 `route_in_use { meetups, series }` |

### Campos (`parseRoutePayload`, `@rutamigo/config`)

| Campo | Regla |
|---|---|
| `title` | 3–160, obligatorio al crear |
| `description` | ≤ 5.000 |
| `sports` | 1–4 slugs del catálogo, sin repetir (activos en la BD: si no, `not_found` con `index`). En multipart: repetido (`sports=trail&sports=trekking`), JSON o lista con comas |
| `difficulty` | `beginner · intermediate · advanced` (`ROUTE_DIFFICULTIES = LEVELS`) |
| `terrain` | `ROUTE_TERRAINS` (mismo CHECK que la BD) |
| `routeType` | `ROUTE_TYPES` |
| `url` | http(s), ≤ 500 |
| `municipalityId` | INE; obligatorio sin GPX |
| `distanceKm` (obligatorio sin GPX), `elevationGainM`, `elevationLossM`, `maxAltitudeM`, `startLatitude` + `startLongitude` | Solo rutas manuales (con GPX → `not_applicable`) |
| `estimatedMinutes` | `{ [sport]: minutos \| null }` (JSON en multipart) |

### Formas (`packages/config/src/routes.ts`)

```ts
RouteSummary = { id, slug, title, municipality { id, name, provinceName }, distanceKm, elevationGainM,
  elevationLossM, maxAltitudeM, minAltitudeM, routeType, difficulty, terrain[], sports: RouteSport[],
  mainImagePathBase, hasGpx, isPublished, createdAt, distanceFromKm }
RouteSport = { sport, estimatedMinutes, estimateIsManual }
RouteDetail = RouteSummary & { description, url, startLatitude, startLongitude, endLatitude, endLongitude,
  bbox { minLatitude, minLongitude, maxLatitude, maxLongitude } | null, polyline: [lat, lng][] | null,
  pointsCount, mapImagePathBase, gpxUrl, gpxOriginalName, updatedAt, createdBy: UserSummary | null,
  images: RouteImage[], groups: { id, slug, name }[], meetupsCount,
  permissions { canEdit, canDelete, canUploadImages } }
RouteImage = { id, pathBase, createdAt, canDelete }
```

`gpxUrl` es `/uploads/files/routes/<routeId>/<uuid>.gpx` y nginx lo sirve como descarga
(`attachment`, CSP `sandbox`; ver [STATIC_FILES.md](../deployment/STATIC_FILES.md)).

## Código

| Archivo | Qué |
|---|---|
| `packages/config/src/routes.ts` | Tipos, límites, `ROUTE_TERRAINS`, `ROUTE_DIFFICULTIES`, `ROUTE_ESTIMATE_RULES`, `estimateMinutes`, `ROUTE_MAP_PALETTE`, `parseRoutePayload`, `slugifyRouteTitle`, `isRouteSlug`, `formatRouteMinutes` |
| `apps/backend/src/lib/gpx.ts` | Parser y estadísticas (`parseGpx`, `analyseGpx`, `douglasPeucker`, `simplifyTrack`, `sanitizeGpxName`) |
| `apps/backend/src/lib/route-map.ts` | Mapa estático |
| `apps/backend/src/lib/routes.ts` | Lectura: columnas, acceso, búsqueda, detalle, público, rutas de grupo |
| `apps/backend/src/lib/route-write.ts` | Alta, edición (con reemplazo de archivos), borrado lógico / físico |
| `apps/backend/src/lib/route-images.ts` | Fotos |
| `apps/backend/src/lib/admin-routes.ts` | Panel |
| `apps/backend/src/lib/route-api.ts` | Lectura de multipart / JSON, filtros, respuestas |
| `apps/backend/src/lib/municipalities.ts` | `nearestMunicipality` |
| `migrations/1801300000000_routes.mjs` | Columnas e índices nuevos |

Tests: `unit/lib/gpx.test.ts` (parser, XXE, límites, estadísticas sobre `__tests__/fixtures/loop.gpx`,
bucle, simplificación), `unit/lib/routes-lib.test.ts` (config, estimaciones, `nearestMunicipality`,
mapa con sharp real), `unit/api/routes.test.ts` (capas, permisos, validación, límites, reemplazo de
archivos tras el COMMIT, borrado lógico, rutas de grupo, público, panel; fake en
`__tests__/route-fakes.ts`), `unit/api/meetups.test.ts` (relleno desde la ruta) e
`integration/routes-upload.db.test.ts` (subida real con PostgreSQL y archivos temporales; se
ejecuta con `ROUTES_DB_URL`).

## Pendiente

- Perfil de altitud en la ficha (el GPX ya guarda las altitudes; falta guardarlas en la polilínea simplificada y dibujarlo).
- Barrido de archivos huérfanos (rutas borradas a medias por una caída del proceso).

## Panel de administración

Pantalla **Rutas** (`apps/webadmin/src/app/routes/page.tsx`, entrada en el menú) sobre los
endpoints `/api/webadmin/routes*`:

- **Listado**: búsqueda (título o slug) y estado (Todas · Publicadas · No publicadas · Borradas),
  25 por página (`limit` / `offset`). Columnas: miniatura (`mainImagePathBase`, `thumb`), título y
  slug, municipio, distancia, desnivel +, deportes, autor, citas / grupos, estado (+ chip GPX) y
  última actualización.
- **Ficha** (`components/RouteDetailPanel.tsx`): mapa, estadísticas de solo lectura (distancia,
  desnivel ±, altitudes, circular, puntos del GPX original (`pointsCount`), GPX sí/no con enlace de
  descarga `gpxUrl`) y edición de título, descripción, dificultad, tipo, enlace, terreno,
  deportes y minutos estimados por deporte (vacío = automático). Las estadísticas solo se
  editan en rutas sin GPX. El `PATCH` lleva **solo los campos cambiados**, validados antes con
  `parseRoutePayload`; los `400 { field, code }` se muestran bajo su campo. Cerrar la ficha o
  abrir otra ruta con cambios sin guardar pide confirmación. Las rutas borradas son de solo
  lectura.
- **Publicar / despublicar**: con confirmación, `PATCH { isPublished }` (conserva la edición en curso).
- **Borrar**: con confirmación; si responde `409 route_in_use { meetups, series }` se muestra
  «Usada en N citas y M series: despublícala en lugar de borrarla» con un botón «Despublicar».

Lógica en `apps/webadmin/src/lib/routes.ts` (etiquetas, consulta, diff del formulario, mensajes de
error). Tests: `__tests__/routes.test.tsx` y `__tests__/routes-lib.test.ts`.

## Web

Sitemap y `<head>` de la ficha pública (título con distancia y municipio, descripción con desnivel): [FEATURE_SEO.md](FEATURE_SEO.md).

Todo en `apps/web` (textos en `routes.*` de `messages/{es,en,fr}.json`). Lógica pura en
`src/lib/routes.ts`: rutas de URL, filtros, comprobaciones del GPX, borrador del formulario
(validado con `parseRoutePayload`), diff de la edición y traducción de errores.

| Página | Qué |
|---|---|
| `/private/routes` (`?tab=mine`) | Explorar (publicadas) y Mis rutas. Filtros en la URL (`RouteFilters`): nombre, deporte, municipio + radio (`near` + `radiusKm`; sin radio, `municipalityId`) y distancia desde / hasta. `RouteCard` sobre `ListCardShell` (vista previa o primera foto, deportes con su tiempo, chip circular, municipio, distancia, desnivel ±, dificultad), scroll infinito, vacíos y «Nueva ruta» |
| `/private/routes/new` | `RouteForm`: primero el recorrido (**Subir GPX** o **Ruta manual**), luego distancia y desnivel (solo manual; con GPX se muestran de solo lectura), datos (nombre, 1–4 deportes, municipio —opcional con GPX—, dificultad, tipo, terreno, descripción, enlace) y minutos por deporte. Avisa al salir con cambios. Al crear → ficha |
| `/private/routes/[slug]` | Portada, `RouteMap` (track + salida / llegada, ajustado al `bbox`), estadísticas, tiempos por deporte (automático / indicado), descarga del GPX (`gpxUrl`), fotos (`RoutePhotos`: galería, subida si `canUpload`, borrado por foto), autor, citas que la usan, grupos que la listan. Acciones según `permissions`: Editar, Borrar (confirmación; con citas explica el borrado lógico y el toast dice `soft` / `hard` según la respuesta) y «Crear una cita con esta ruta» → `/private/meetups/new?route=<id>` |
| `/private/routes/[slug]/edit` | El mismo formulario: `PATCH` con **solo lo cambiado** (`changedRouteBody`); con GPX (guardado o nuevo) nunca se envían estadísticas; un GPX nuevo va en multipart y sustituye el track; un tiempo indicado que se vacía se envía como `null` (vuelve al automático) |
| `/private/groups/[slug]/routes` | Todas las rutas del grupo (`GroupRoutesSection` sin límite) |
| `/routes`, `/routes/[slug]` | Públicas (`publicApi`), mismos filtros y ficha sin acciones, con llamada a entrar (`PublicRouteCta`, `next` = la ficha privada). `/routes` está en el sitemap |

- **GPX en el navegador** (`checkGpxFile`, `normalizeGpxFile`): `accept` incluye
  `application/octet-stream` (Android entrega GPX sin tipo); se rechaza otra extensión, un archivo
  vacío, > 10 MB o que no empieza como XML; un archivo sin extensión se renombra a `<nombre>.gpx`.
  Los códigos del backend (`{ field: 'gpx', code }`, también 413) se muestran bajo el campo
  (`routes.gpxErrors.*`). `400 municipalityId required` con GPX = no hay municipio a 30 km de la
  salida: se muestra en el campo del municipio.
- **Tiempo estimado**: vacío = automático; el placeholder es `estimateMinutes` con la distancia y
  el desnivel escritos (manual) o guardados (GPX); con un GPX pendiente de subir, «se calculará».
  Escribir un valor lo deja fijo (`estimateIsManual`).
- **Mapa**: `LeafletRouteMap` comparte `createBaseMap` con el mapa de citas (OSM, atribución, sin
  zoom con la rueda, sin animaciones con `prefers-reduced-motion`) y `RouteMap` comparte la caja
  perezosa (`LazyMapRegion`: carga al acercarse o con «Ver mapa»). Colores por clases de tokens.
- **Grupos**: sección «Rutas del grupo» en la ficha del grupo (4 primeras + «Ver todas»). Owners y
  admins (`canManage`) añaden con el selector (`RoutePickerDialog`, búsqueda sobre
  `/api/private/routes`) y quitan con confirmación; `409 group_routes_limit` es un toast.
- **Citas**: paso 3 del asistente (y edición), `MeetupRouteField`: el selector filtra por el
  deporte de la cita y pone primero las rutas del grupo. La ruta elegida muestra sus datos y avisa
  de que distancia, desnivel y duración vacíos salen de ella; el cuerpo enviado ya lleva esos
  valores (`draftToBody` replica `prefillFromRoute`, así pasan la validación del cliente y las
  citas fijas también los reciben). `?route=` preselecciona la ruta y, en citas personales, su
  primer deporte y su municipio. La ficha de la cita muestra la tarjeta de la ruta y su mapa.
- **Entradas**: sección «Rutas cerca de ti» en Explorar, enlace «Rutas» en Citas y la sección del
  grupo (sin pestaña nueva; `/private/routes` resalta Explorar).

Tests: `src/__tests__/routes.test.tsx` (GPX, errores, formulario manual / GPX, placeholder y
manual, edición con solo lo cambiado, borrado soft / hard, mapa con `fitBounds`, rutas de grupo,
selector del asistente, `?route=`, páginas públicas, sitemap).
