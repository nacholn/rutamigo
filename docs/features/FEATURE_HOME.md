# Portada pública y Explorar (bloque 10)

Dos "home": la **portada pública** (`/[locale]`, SEO, sin sesión) y **Explorar** (`/[locale]/private`,
la pestaña de inicio con sesión). Solo web (`apps/web`); usa endpoints que ya existen.

## Portada pública (`app/[locale]/page.tsx`)

Server Component con **ISR** (`export const revalidate = 300`, 5 min). Orden:

| Sección | Componente | Datos |
|---|---|---|
| Hero (CTA según sesión) | `components/home/Hero` + `AccountCta` | Estático |
| Cifras (Sun) | `Facts` | Catálogo (`@rutamigo/config`) |
| **Próximas citas** | `UpcomingMeetups` | `GET /api/public/meetups?limit=6` |
| **Grupos populares** | `PopularGroups` (sobre `GroupCard`) | `GET /api/public/groups?sort=members&limit=6` |
| Deportes + accesos por deporte | `SportCards` | Estático; enlaces `/meetups?sport=…` y `/groups?sport=…` |
| Cómo funciona | `HowItWorks` | Estático |
| Únete (CTA según sesión) | `JoinCta` + `AccountCta` | Estático |

- **Lectura en servidor**: `lib/server-api.ts` (`apiBase()` = `INTERNAL_API_URL` →
  `NEXT_PUBLIC_API_URL` → `http://localhost:3001`; `fetchPublic(path, { revalidate })` con
  `next.revalidate` y timeout de 3 s, nunca lanza). `lib/landing-data.ts` (`getLandingData()`) pide
  las dos listas en paralelo. Mismo patrón que ComuniJob (`public-stats.ts` / `server-api.ts`).
  Solo rutas `/api/public/*` (regla de niveles).
- **API caída**: cada lista llega como `null` y su sección **no se pinta** (tampoco si viene vacía);
  el resto de la portada se sirve igual. En el build de CI el backend no está: la página se genera
  sin esas secciones y se regenera en la primera visita pasados 5 min.
- **Tarjeta de cita** (`UpcomingMeetups`): portada (`ResponsiveImage` → `imageUrl`, o el tinte del
  deporte), `SportBadge` sólido (modalidad si la hay), fecha y hora **en la zona de la cita**
  (`formatMeetupShort(startsAt, locale, meetup.timezone)`: se renderiza en el servidor, así que no
  depende del navegador ni provoca desajustes de hidratación), municipio y plazas (`seatsState`:
  quedan N · completa · plazas libres). Toda la tarjeta enlaza a `/meetups/{slug}`.
- **"Populares"**: `sort=members` (más miembros primero, luego nombre; ver
  [FEATURE_GROUPS.md](FEATURE_GROUPS.md)) en la URL de `getLandingData`.
- **SEO**: `generateMetadata` traducido (`meta.title` absoluto, descripción, canónica `/{locale}`,
  `alternates` por idioma, Open Graph) y JSON-LD `Organization` + `WebSite`
  (`lib/structured-data.ts`, `jsonLdHtml` escapa `<`). La portada ya está en `sitemap.ts`.
  El LCP es el titular del hero (texto en el HTML, sin placeholders de cliente).

### Usuarios con sesión en la portada

La sesión de Supabase vive en `localStorage` (`ra_auth`), **no en una cookie**: el servidor no tiene
una señal fiable, así que **no hay redirección en servidor**. La portada se sirve igual para todos
(estática, cacheable) y `AccountCta` (cliente) cambia el CTA del hero y del bloque final cuando
`AuthContext` conoce la cuenta:

| Estado | CTA |
|---|---|
| `loading`, `signedOut`, `blocked` | "Quiero unirme" → `/register` |
| `needsOnboarding` | "Terminar mi perfil" → `/onboarding` |
| `ready`, `error` | "Ir a mis citas" → `/private/meetups?tab=going` |

Sin loader a pantalla completa ni parpadeo (el defecto de Bicicita). La cabecera ya cambiaba a
"Mi cuenta" (`HeaderAccountLinks`).

## Explorar (`app/[locale]/private/page.tsx`)

Cliente (dentro de `PrivateShell`, siempre con perfil). **Maquetación de feed al estilo Strava**
(ver [UI_PATTERNS.md](../guides/UI_PATTERNS.md#home-feed-estilo-strava--applocaleprivatepagetsx)):

- Desde `lg`, tres columnas: `_explore/ProfileSummary` (avatar, saludo `h1`, municipio, deportes
  con nivel, accesos rápidos y "Editar perfil"; fija al hacer scroll) · **feed** (`home-feed`:
  Mis próximas citas + Citas para ti como `FeedMeetupCard`) · **rail** (`home-rail`:
  Notificaciones sin leer, Grupos para ti, Rutas cerca, Personas, Ranking, en paneles).
- En móvil, una columna con ese mismo orden; el perfil es una fila compacta, sin hero.

Secciones, en orden del DOM:

| Sección | Petición | Notas |
|---|---|---|
| Mis próximas citas | `GET /api/private/meetups?going=true&limit=3` | `components/meetups/MyNextMeetups` |
| Citas para ti | 1.º `GET /api/private/meetups?myGroups=true&excludeGoing=true&limit=12`; si no deja nada, `GET /api/private/meetups?near={mi municipio}&radiusKm=25[&sport=]&excludeGoing=true&limit=12` | `_explore/MeetupsForYou`. Ver "Citas para ti" abajo; se muestran 3 |
| Notificaciones sin leer | `GET /api/private/notifications?unreadOnly=true&limit=3` | En vivo con `useLiveNotifications` (`notification:new` y reconexión); abrir una la marca leída |
| Grupos para ti | `GET /api/private/groups?near={mi municipio}&radiusKm=25[&sport=]&limit=12` | Fuera los grupos donde soy miembro activo y los sin deporte en común; se muestran 3 |
| Rutas cerca | `GET /api/private/routes?near={mi municipio}&radiusKm=25&limit=3` | `_explore/RoutesNearby` |
| Personas | — | Buscar personas + Mis contactos (badge de solicitudes) |
| Ranking | `GET /api/private/rankings?period=current&category=general&sport=all&limit=3` | `_explore/RankingTeaser` |

- **Citas para ti** (una sola sección, título fijo, sin parpadeo de títulos): primero las citas
  **de mis grupos** (`EXPLORE_GROUP_MEETUPS_PARAMS` = `myGroups=true&excludeGoing=true`: programadas
  y futuras de mis grupos activos a las que no voy; de cualquier deporte, porque son mis grupos; ver
  [FEATURE_MEETUPS.md](FEATURE_MEETUPS.md)). Si eso no deja nada —no tengo grupos, mis grupos no
  tienen nada programado o una API antigua rechaza `myGroups` (400)— la misma sección pasa a
  **cerca de ti** (`exploreNearParams(profile, 'meetups')`, que añade `excludeGoing=true`, y filtro
  por mis deportes). Una línea bajo el título dice el origen («De tus grupos» / «Cerca de {town}»)
  y "Ver todas" lleva a `/private/meetups?groups=mine` (chip "Mis grupos" de Próximas) o a la
  lista con los filtros de cerca (`exploreSeeAllHref`). En ambos casos se quitan también las que
  organizo. Se eligió el respaldo en lugar de dos secciones para que quien no tiene grupos no vea un
  bloque vacío y quien los tiene vea primero lo suyo, con una petición si hay citas de grupo.
- **Deportes**: la API acepta un solo `sport`. Con un deporte va en la URL; con varios se pide sin
  deporte y se filtra en cliente (`sharesSport`), por eso se piden 12 y se enseñan 3.
- **Sin municipio**: "Grupos para ti" no hace petición y "Citas para ti" solo pide las de mis
  grupos; sin ellas, las dos muestran "Añadir mi municipio" → `/private/profile`. El saludo usa `subtitleNoTown`.
- **Estados** (`components/explore/ExploreSection`, `variant="feed"` sin caja en el feed y
  `card` en el rail): skeleton (`FeedSkeleton` en el feed, `ListSkeleton` en el rail; vacío y
  error del feed dentro de `FeedPanel`), vacío con CTA
  (`ExploreEmpty`: crear cita / buscar citas, buscar / sugerir grupo, ver notificaciones), error
  con Reintentar dentro de la sección (`ExploreError`, el resto sigue funcionando) y "Ver todo"
  hacia la lista privada con los mismos filtros en la URL (`exploreSeeAllHref`).
- Accesibilidad: un `h1` (saludo), cada sección es un `<section aria-labelledby>` con `h2`; enlaces y
  botones ≥ 44 px; una columna a 360 px.
- Las secciones viven junto a la página en `app/[locale]/private/_explore/` (carpeta privada, no
  es ruta).

## Textos

`home.*` (portada: citas, grupos, enlaces por deporte), `hero.ctaSignedIn|ctaOnboarding`,
`cta.buttonSignedIn|buttonOnboarding`, `private.home.*` (Explorar). Se eliminaron las claves de
"próximamente" que ya no se usaban (`private.home.soon|groupsTitle|groupsText|meetupsTitle|meetupsText`
y `private.soon.meetups|groups|notifications`); `ComingSoon` se eliminó después, con el bloque del chat.

## Tests

`apps/web/src/__tests__/home.test.tsx`: datos de la portada (URL interna, `revalidate`, `null` si
la API falla), secciones con datos y ocultas sin ellos, hora en la zona de cada cita, enlaces por
deporte, JSON-LD, CTA según sesión, orden de Explorar, parámetros según municipio y deportes, sin
municipio, vacíos, error + reintento, citas de mis grupos primero (subtítulo y "Ver todas") con
respaldo a cerca de ti, y el teaser de notificaciones con un evento en vivo.

## Pendiente

- ~~Orden por miembros en `GET /api/public/groups`~~ — **hecho** (backend y web: `getLandingData`).
- ~~Citas de mis grupos en Explorar~~ — **hecho** (backend `myGroups` / `excludeGoing`; web
  `MeetupsForYou`).
- Slugs de citas y grupos en el sitemap.
