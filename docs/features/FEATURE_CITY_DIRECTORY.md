# Directorio de ciudades y rutas públicas traducidas

Páginas públicas para SEO local: «grupos de running en San Sebastián de los Reyes». Además, las
secciones públicas de grupos y citas usan rutas en español.

## URLs

| Página | es | en |
|---|---|---|
| Grupos | `/es/grupos` | `/en/groups` |
| Grupo | `/es/grupos/{slug}` | `/en/groups/{slug}` |
| Citas | `/es/citas` | `/en/meetups` |
| Cita | `/es/citas/{slug}` | `/en/meetups/{slug}` |
| Directorio de ciudades | `/es/grupos/ciudades` | `/en/groups/cities` |
| Ciudad | `/es/grupos/ciudades/{slug}` | `/en/groups/cities/{slug}` |

- Las rutas de Next siguen en inglés (`app/[locale]/groups`, `meetups`, `groups/cities/[city]`).
  `CONTENT_PATHNAMES` (`apps/web/src/lib/content-pathnames.ts`) traduce las españolas en el
  middleware de next-intl (comportamiento propio de next-intl: la forma sin traducir, `/es/groups`,
  lleva a `/es/grupos`; no hay redirecciones propias).
- **Un solo sitio para construir enlaces**: `publicPath(locale, 'groups' | 'meetups' | 'cities', slug?)`
  y `publicAlternates()` en `packages/config/src/public-paths.ts`. `publicGroupPath`,
  `publicMeetupPath`, `sportListPath`, `detailPath` y el sitemap pasan por ahí.
- Las páginas privadas (`/[locale]/private/*`) y las rutas (`/routes`) siguen en inglés.
- `cities` y `ciudades` están reservados como slug de grupo (`RESERVED_PUBLIC_GROUP_SLUGS`): la
  ruta estática taparía un grupo con ese nombre (y `GET /api/public/groups/cities`).

## Datos

- Migración `1802000000000_municipality-slug`: `municipalities.slug` único. Es el nombre plegado
  (`slugifyMunicipality`: `normalizeSearch`, ñ → n, ç → c, espacios → `-`). Los 17 nombres repetidos
  en varias provincias llevan todos la provincia (`provinceSlug`, el nombre en castellano si es
  bilingüe): `cieza-murcia`, `cieza-cantabria`. La migración tiene una copia de las funciones; un
  test la compara con `@rutamigo/config` sobre todo el CSV y comprueba que no hay duplicados.
- API pública:
  - `GET /api/public/groups/cities` → `CityGroupCount[]` (`id, slug, name, provinceCode,
    provinceName, latitude, longitude, groupCount`): municipios con algún grupo activo y público,
    por provincia y nombre.
  - `GET /api/public/municipalities?slug=` → `[MunicipalityBySlug]` o `[]`; slug mal formado = 400
    `{ field: 'slug' }`.
- Lectura solo por `apps/backend/src/lib/municipalities.ts` (`getMunicipalityBySlug`,
  `listCitiesWithGroups`).

## Web

- `/es/grupos/ciudades`: provincias A–Z en columnas con cada ciudad y su número de grupos
  (`citiesByProvince`), migas y JSON-LD `ItemList`. ISR 15 min.
- `/es/grupos/ciudades/{slug}`: H1 «Grupos en {ciudad}», grupos públicos de la ciudad (más
  miembros primero), próximas citas en la ciudad y ciudades cercanas con grupos (≤ 40 km,
  `nearbyCities`). 404 si el slug no existe; `noindex, follow` si no tiene grupos.
- Enlace «Ver grupos por ciudad» en `/es/grupos` y «Grupos por ciudad» en el pie.
- Sitemap: el directorio y cada ciudad con grupos, en es y en, con hreflang.
- Lecturas en servidor: `getCitiesWithGroups`, `getCityBySlug`, `getCityListings` (`lib/seo-api.ts`).

## Navegación pública

- Cabecera: **Grupos · Citas · Noticias** (`aria-current` en la sección actual). En móvil van en
  una fila compacta bajo la barra, sin menú; las páginas con banda Ink usan `SITE_HEADER_BAND`
  para dejarle sitio.
- Pie: Grupos, Citas, Grupos por ciudad, Noticias y RSS (en otra pestaña).

## Pendiente

- Enlazar la ciudad desde la ficha del grupo (el `Municipality` de la API aún no trae el slug).
- Páginas ciudad + deporte (`/es/grupos/ciudades/vigo/trail`) si el volumen lo justifica.
