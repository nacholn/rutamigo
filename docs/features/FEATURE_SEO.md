# SEO de las fichas públicas y sitemap

Las fichas públicas de citas, grupos y rutas (`/[locale]/meetups/[idOrSlug]`, `/groups/[slug]`,
`/routes/[slug]`) salen en el sitemap y cada una tiene su propio `<head>`, generado en el servidor. La
vista sigue cargándose en el navegador (`Public*View` con `publicApi`); lo que se renderiza en el
servidor son los metadatos, el JSON-LD y el 404.

Las noticias tienen su propio SEO, descrito en [FEATURE_ARTICLES.md](FEATURE_ARTICLES.md). La portada se
describe en [FEATURE_HOME.md](FEATURE_HOME.md).

## Sitemap (`apps/web/src/app/sitemap.ts`)
Se genera en cada petición (`force-dynamic`). Las lecturas del backend se cachean 1 h. Incluye:

| Qué | Cuáles | Prioridad · frecuencia |
|---|---|---|
| Home y listados | `/`, `/groups`, `/meetups`, `/routes` | 1 / 0.8 / 0.8 / 0.7 · weekly |
| Noticias | sección y cada traducción publicada | ver FEATURE_ARTICLES |
| Citas | públicas, `scheduled` y que aún no han empezado | 0.6 · daily |
| Grupos | públicos y activos | 0.7 · weekly |
| Rutas | publicadas y no borradas | 0.6 · monthly |

- Cada URL aparece una vez por idioma de `WEB_LOCALES` (es, en), con hreflang a las demás y
  `x-default` a es. Las fichas no tienen slug por idioma: solo se traduce la interfaz.
- Las citas pasadas o canceladas siguen siendo accesibles por su enlace, pero no se listan.
- Hay un tope de `SITEMAP_LIMIT_PER_TYPE` (10.000) por tipo, para no pasar de las 50.000 URLs que
  admite un sitemap.
- Si el backend falla, el sitemap sale igual, sin esas entradas.

**Endpoint** `GET /api/public/sitemap` → `PublicSitemap`
(`{ meetups, groups, routes: { slug, updatedAt }[] }`, en `packages/config/src/seo.ts`).
- Lleva `Cache-Control` de 1 h.
- Lo implementa `apps/backend/src/lib/sitemap.ts`, con las mismas condiciones de visibilidad que el
  detalle público:
  - citas: `PUBLIC_MEETUP_SQL`;
  - grupos: la misma regla que `getPublicGroup`;
  - rutas: la misma regla que `getPublicRoute`.
- La consulta de citas usa el índice parcial de próximas citas.

## Cabecera de cada ficha (`apps/web/src/lib/seo-detail.ts`)
`generateMetadata` lee la ficha con `fetchPublic` (`lib/seo-api.ts`, revalidación cada 5 min). La
página repite la misma lectura, pero Next la sirve de la caché de fetch, así que solo se pide una vez.

| | Título (`· Rutamigo` lo añade la plantilla) | Descripción (≤ 155, cortada en palabra) |
|---|---|---|
| Cita | `{título} · {deporte} en {municipio}` | «Trail el sáb, 12 dic, 9:00 en Cercedilla · Intermedio · 14,5 km», y después su descripción |
| Grupo | `{nombre}` | «Grupo de Running y Trail en Cercedilla», y después su descripción o «· 23 miembros» |
| Ruta | `{título} · 11,2 km en {municipio}` | «Ruta de Trekking desde Cercedilla · 11,2 km · 640 m de desnivel», y después su descripción |

- La fecha de la cita se muestra en **su** zona horaria (`timezone`), no en la del servidor.
- **Canonical:** se construye con el slug real, así que una cita abierta por id apunta a su slug.
  Lleva alternates es/en y `x-default`.
- **Open Graph y Twitter:** `summary_large_image` con la imagen principal en tamaño `large`. Sin
  imagen, `summary`.
- **Cita cancelada:** `robots: noindex, follow`.
- **Si la ficha no existe**, porque el backend responde 404 o 400 (por ejemplo, una cita privada):
  la página llama a `notFound()` y responde un **404 real**.
- **Si el backend no responde** (error de red o 5xx): se usan los metadatos genéricos de antes y la
  vista del navegador decide qué mostrar.

## JSON-LD (`apps/web/src/lib/structured-data.ts`)
- **Cita:** `meetupEventLd` genera un `SportsEvent` con estos campos:
  - `startDate`, y `endDate` si hay `estimatedMinutes`;
  - `eventStatus`: `EventScheduled` o `EventCancelled`;
  - `OfflineEventAttendanceMode`;
  - `location`: un `Place` con el punto de encuentro, el municipio y la provincia como
    `PostalAddress` (`ES`) y `geo` si hay coordenadas;
  - `organizer`: el grupo (`SportsOrganization`) o el nombre del organizador (`Person`);
  - `image`, `sport` e `isAccessibleForFree`.
- **Grupo:** `groupLd` genera una `SportsOrganization` con los deportes, la dirección del municipio,
  la imagen y `sameAs` (web e Instagram).
- **Ruta:** solo migas, porque no hay un tipo schema.org con resultado enriquecido que encaje.
- Las tres fichas llevan `BreadcrumbList` `Inicio › Citas/Grupos/Rutas › {nombre}`. Se insertan con
  `PublicGroupsFrame` (prop `jsonLd`).

## Textos
- Las claves `breadcrumb` y `seo*` están en `meetups.public`, `groups.public` y `routes.public`, en es,
  en y fr. Los nombres de los deportes salen de `sports.{slug}.name` y los niveles, de `levels.*`.
- En `routes.public.metaTitle` y `detailMetaTitle` se quitó el `| Rutamigo`, porque la plantilla
  del layout ya añade `· Rutamigo`.

## Tests
- **backend:** `unit/api/public-sitemap.test.ts` (condiciones de visibilidad, tope, mapeo, Cache-Control
  y 500 sin detalles).
- **web:** `__tests__/seo-detail.test.ts` (títulos y descripciones con los mensajes reales, zona
  horaria, canonical y alternates, noindex, JSON-LD, lecturas `missing`/`unavailable` y sitemap con
  fichas en es/en y sin fr).

## QA manual
1. `/sitemap.xml` lista las citas futuras públicas, los grupos y las rutas en es y en. Una cita
   privada, cancelada o pasada no aparece.
2. En el código fuente de `/es/meetups/{slug}` (y entrando por `/es/meetups/{id}`) deben aparecer:
   un `<title>` propio, la descripción, el canonical con el slug, `og:image` y el JSON-LD
   `SportsEvent`. Pasarlo por el Rich Results Test de Google.
3. `/es/meetups/no-existe`, `/es/groups/no-existe` y `/es/routes/no-existe` responden 404.

## Pendiente
- Las fichas no tienen versión renderizada en el servidor: el texto visible lo pinta el navegador.
  Si se quiere que Google indexe también el cuerpo sin ejecutar JS, habría que pasar la ficha
  leída en el servidor como estado inicial de `Public*View`.
