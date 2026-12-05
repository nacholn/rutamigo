# Portada pública y Explorar (bloque 10)

Dos "home": la **portada pública** (`/[locale]`, SEO, sin sesión) y el **Inicio** con sesión
(`/[locale]/private`, pestaña "Inicio"; hasta la fase 2 de navegación se llamaba "Explorar", que
ahora es `/private/explore`, ver [FEATURE_APP_SHELL.md](FEATURE_APP_SHELL.md)). Solo web (`apps/web`); usa endpoints que ya existen.

## Portada pública (`app/[locale]/page.tsx`)

Server Component con **ISR** (`export const revalidate = 300`, 5 min). Orden:

| Sección | Componente | Datos |
|---|---|---|
| Hero (CTA según sesión, «Vamos de ruta. Nunca más en solitario.») | `components/home/Hero` + `AccountCta` + `HeroMeetupCarousel` (4 citas de ejemplo, una por deporte, `hero.cards.*`; cambia cada 6 s, se para al pasar el ratón o con foco y con `prefers-reduced-motion`) | Estático |
| Cifras (Sun) | `Facts` | Catálogo (`@rutamigo/config`) |
| **Próximas citas** | `UpcomingMeetups` | `GET /api/public/meetups?limit=6` |
| **Grupos populares** | `PopularGroups` (sobre `GroupCard`) | `GET /api/public/groups?sort=members&limit=6` |
| Deportes + accesos por deporte | `SportCards` (tarjetas compactas: icono y nombre en una fila) | Estático; enlaces `/es/citas?sport=…` y `/es/grupos?sport=…` |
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
- **Tarjeta de cita** (`LandingMeetupCard` en `UpcomingMeetups`): compacta, sobre `ListCardShell`
  como `GroupCard`, así que tiene **la misma altura que las de Grupos populares** (misma rejilla
  `gap-4 md:grid-cols-2 lg:grid-cols-3`). Miniatura de 80 px (foto `ResponsiveImage` o el tinte del
  deporte con un calendario), `SportBadge` (modalidad si la hay) y fecha y hora **en la zona de la
  cita** (`formatMeetupShort(startsAt, locale, meetup.timezone)`: se renderiza en el servidor, así que
  no depende del navegador ni provoca desajustes de hidratación), título en una línea y debajo
  municipio · plazas (`seatsState`: quedan N · completa · plazas libres). Toda la tarjeta enlaza a
  `/meetups/{slug}`. La usa también la página de ciudad.
- **Cómo funciona** (`HowItWorks`): en móvil cada paso pone el icono (48 px) a la izquierda del texto
  para ocupar menos alto; desde `md`, tres columnas con el icono encima y la línea discontinua.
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

## Inicio con sesión (`app/[locale]/private/page.tsx`)

Cliente (dentro de `PrivateShell`, siempre con perfil). Desde diciembre de 2026 es un **feed
social** al estilo Strava (ver [FEATURE_FEED.md](FEATURE_FEED.md#web) y
[UI_PATTERNS.md](../guides/UI_PATTERNS.md#home-feed-social--applocaleprivatepagetsx)):

1. Fila compacta de saludo: avatar pequeño + "Hola, {nombre}" (`h1`), sin tarjeta.
2. Banner fino "Tienes N notificaciones sin leer" (contador del shell, `useShellBadges`), solo si
   hay alguna; enlaza a `/private/notifications?filter=unread`.
3. Pestañas **Siguiendo · Cerca de ti · Mis citas** (`?tab=`) y el feed infinito (`_explore/HomeFeed`).
4. Desde `lg`, un **rail** a la derecha (solo se monta en escritorio, `useMediaQuery(DESKTOP_QUERY)`):
   Grupos para ti, Rutas cerca, Ranking y Novedades (`_explore/GroupsForYou`, `RoutesNearby`,
   `RankingTeaser`, `NewsTeaser`, en paneles `card` con `ExploreSection`). En móvil no se pinta
   para no esconder nada bajo una lista sin fin.

La página envuelve la vista en `<Suspense>` (usa `useSearchParams`).

Se retiraron `ProfileSummary` (tarjeta de perfil), `MyNextMeetups`, `MeetupsForYou` y
`UnreadNotifications` (teaser con lista): el feed (Mis citas, Siguiendo) y el banner los
sustituyen. `lib/home.ts` (`exploreNearParams`, `exploreSeeAllHref`, `sharesSport`) sigue sirviendo
al rail. "Añadir mi municipio" (`CompleteTownCta`) apunta ya a `/private/settings/profile`.

## Textos

`home.*` (portada: citas, grupos, enlaces por deporte), `hero.ctaSignedIn|ctaOnboarding`,
`cta.buttonSignedIn|buttonOnboarding`, `private.home.*` (saludo, banner `unread`, rail) y `feed.*`
(pestañas, tarjetas y vacíos del feed). Se quitaron `private.home.nearby|notifications|feed|links|
subtitle|subtitleNoTown|yourSports|editProfile` y `meetups.home` al retirar sus componentes. Se eliminaron las claves de
"próximamente" que ya no se usaban (`private.home.soon|groupsTitle|groupsText|meetupsTitle|meetupsText`
y `private.soon.meetups|groups|notifications`); `ComingSoon` se eliminó después, con el bloque del chat.

## Tests

`apps/web/src/__tests__/home.test.tsx`: datos de la portada (URL interna, `revalidate`, `null` si
la API falla), secciones con datos y ocultas sin ellos, hora en la zona de cada cita, enlaces por
deporte, JSON-LD, CTA según sesión, ayudantes de Explorar, y el Inicio con sesión: saludo y
pestañas, petición por pestaña, cada tipo de elemento, tarjeta de gente tras el 3.º, paginación por
cursor, vacíos (incl. "Cerca" sin municipio sin petición), error + reintento, banner de no leídas y
rail solo en escritorio.

## Pendiente

- ~~Orden por miembros en `GET /api/public/groups`~~ — **hecho** (backend y web: `getLandingData`).
- ~~Citas de mis grupos en Explorar~~ — **hecho** (backend `myGroups` / `excludeGoing`; web
  `MeetupsForYou`).
- Slugs de citas y grupos en el sitemap.
