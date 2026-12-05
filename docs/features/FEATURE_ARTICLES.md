# Noticias (artículos)

Noticias escritas en webadmin y publicadas en la web pública para SEO: `/es/noticias` y `/en/news`.
Es la feature *Articles* de ComuniJob portada a Rutamigo (sin guías, por ahora), con un botón de
**traducción automática** (DeepL, y Google de respaldo) que ComuniJob no tenía.

- Un artículo tiene un `type` (hoy solo `news`). Añadir otro tipo (guías…) es una entrada en
  `ARTICLE_TYPES` y en `ARTICLE_SECTIONS` (`packages/config/src/articles.ts`), una migración que
  amplíe el CHECK de `articles.type` y su ruta en `apps/web/src/app/[locale]/`.
- Cada artículo tiene una traducción por idioma (es, en), cada una con su **slug**, título,
  resumen, cuerpo en Markdown y campos SEO.

## Idiomas de la web: es + en (francés en pausa)

Desde esta feature la web pública sirve solo **es** y **en** (`WEB_LOCALES` en `@rutamigo/config`):

- El selector de idioma (cabecera y perfil), el sitemap, robots, hreflang y `og:locale` usan
  `WEB_LOCALES`.
- `/fr` y `/fr/*` responden **308** a `/en/*` (`pausedLocaleRedirect` en
  `apps/web/src/lib/content-pathnames.ts`, aplicado en el middleware). Así siguen funcionando los
  enlaces antiguos, los push con `/fr/...` y los perfiles con `locale = 'fr'`.
- `SUPPORTED_LOCALES` sigue incluyendo `fr`: el backend, los perfiles y los textos push lo aceptan,
  y `messages/fr.json` se mantiene completo (lo exige el test de paridad). Para reactivar el
  francés: añadirlo a `WEB_LOCALES`, a `ARTICLE_SECTIONS` y quitarlo de `PAUSED_LOCALES`.

## URLs

| Página | es | en |
|---|---|---|
| Listado | `/es/noticias` (`?page=2`…) | `/en/news` |
| Portada de categoría | `/es/noticias/competiciones` · `eventos` · `clubes` · `actualidad` | `/en/news/races` · `events` · `clubs` · `latest` |
| Portada de deporte | `/es/noticias/running` · `trail` · `trekking` · `ciclismo` | `/en/news/running` · `trail` · `hiking` · `cycling` |
| Noticia | `/es/noticias/{slug-es}` | `/en/news/{slug-en}` |
| RSS | `/es/feed.xml` | `/en/feed.xml` |

- **Excepción a la regla 9** (rutas en inglés): la sección de noticias se traduce por SEO. La ruta
  de Next es inglesa (`app/[locale]/news`) y el middleware de next-intl traduce la española con
  `pathnames` (`CONTENT_PATHNAMES`). `/es/news` redirige a `/es/noticias`.
- **Portadas (landings)**: cada categoría y cada deporte tiene su propia URL indexable, con título,
  H1, descripción y canonical propios (`articles.landings.*` en los mensajes). Los segmentos están
  en `ARTICLE_CATEGORY_SEGMENTS` / `ARTICLE_SPORT_SEGMENTS` (`@rutamigo/config`). Las rutas de Next
  son `app/[locale]/news/category/[category]` y `news/sport/[sport]`; `CONTENT_PATHNAMES` las
  traduce, y next-intl prueba las plantillas estáticas antes que `/news/[slug]`.
  - Categoría + deporte → la portada de la categoría con `?sport=` (`/es/noticias/competiciones?sport=trail`),
    canonical a la portada de la categoría sola. `filtersHref` / `filtersCanonical` en `lib/articles-api.ts`.
  - Los chips enlazan siempre a las portadas; `/es/noticias?category=…` sigue filtrando, sin
    redirección, con la portada como canonical.
  - Esas palabras están **reservadas como slug** de noticia (`RESERVED_ARTICLE_SLUGS`): el backend
    rechaza crearlas o importarlas, y la traducción automática les añade `-1`.
- **Slug renombrado**: si se cambia el slug de una traducción **publicada**, el viejo queda en
  `article_slug_redirects` y la web responde **308** a la URL nueva. En borradores no se guardan
  redirecciones.
- Si una noticia no tiene versión en un idioma, el selector de idioma lleva al listado de ese idioma.

## Modelo (migración `1801600000000_articles`)

| Tabla | Qué guarda |
|---|---|
| `articles` | `type`, `status` (`draft | published`), `published_at` (futuro = **programada**; al publicar sin fecha se pone `NOW()`), `cover_image_path_base`, `show_in_private` («Novedades»), `author_profile_id` |
| `article_translations` | PK `(article_id, locale)`, `UNIQUE(locale, slug)`, `title`, `excerpt`, `body_md`, `body_html` (renderizado y saneado al guardar), `meta_title`, `meta_description`, `cover_alt`. El CHECK ya admite `fr` |
| `article_slug_redirects` | PK `(locale, old_slug)` → `article_id` |
| `article_images` | Todas las fotos subidas para la noticia (portada o cuerpo), para listarlas y borrar sus archivos con ella |

### Clasificación (migración `1801700000000_article-sports-category`)

`type` es la sección de la URL (hoy solo `news`); para clasificar hay dos campos más:

- **`category`** (`competition | event | club | general`, por defecto `general`):
  Competición, Evento, Clubes y Actualidad. Una por noticia.
- **Deportes** en la tabla puente **`article_sports`** (`article_id`, `sport` → `sports.slug`),
  como grupos y rutas. **Sin filas = noticia general**, para todos los deportes.
- **`cover_credit`** (≤ 300): autor y licencia de una portada que no es nuestra, con el formato
  «Autor · Licencia · Wikimedia Commons». La web lo muestra bajo la foto («Foto: …»). Las
  licencias CC BY y CC BY-SA lo exigen.

Filtros:
- `?category=&sport=` en los listados público y de webadmin; un valor fuera del catálogo devuelve
  400 `{ field }`.
- En el público, `sport` **incluye las generales**; en el webadmin solo las etiquetadas con ese
  deporte.
- «Novedades» (privada) muestra las noticias de los deportes del perfil más las generales; si el
  usuario no tiene deportes, las ve todas.

**Visible en público** = `status = 'published' AND published_at <= NOW()` y con traducción en ese
idioma. Las imágenes van a la carpeta `articles` (4 tamaños WebP, ver
[FEATURE_IMAGES.md](FEATURE_IMAGES.md)).

## Markdown

`apps/backend/src/lib/markdown.ts` (el de ComuniJob): un renderer propio para el subconjunto que
escribe el editor (`##`/`###`/`####`, párrafos, **negrita**, *cursiva*, `código`, enlaces,
imágenes, listas, citas, bloques de código, `---`). Un `#` se convierte en `##` (el único `<h1>` es
el título). La salida pasa **siempre** por DOMPurify con lista blanca de etiquetas y atributos y
URLs `http(s)`, `mailto:`, `tel:`, relativas o `#`. Los enlaces externos llevan
`rel="noopener noreferrer" target="_blank"` y las imágenes `loading="lazy"`. El HTML se genera al
guardar (`body_html`), no en cada visita.

## API

| Ruta | Auth | Qué hace |
|---|---|---|
| `GET /api/public/articles?locale&type&category&sport&limit&offset` | — | Publicadas en ese idioma, más nuevas primero (12 por página, máx. 50). `s-maxage=600` |
| `GET /api/public/articles/:locale/:slug` | — | `ArticleLookup`: `{ kind: 'article', article }` o `{ kind: 'redirect', type, slug }`. 404 en borradores, programadas y desconocidas |
| `GET /api/public/articles/sitemap` | — | Cada publicada con sus slugs por idioma |
| `GET /api/private/articles?locale&limit` | `withAuth` | Solo las marcadas `show_in_private` y de los deportes del usuario o generales (bloque «Novedades») |
| `GET/POST /api/webadmin/articles` | `withAdmin` | Listado (estado, búsqueda, categoría, deporte) y creación → 201 `{ id }` |
| `POST /api/webadmin/articles/import` | `withAdmin` | Importa un fichero de noticias (ver «Importar noticias»); `dryRun: true` solo valida |
| `GET/PATCH/DELETE /api/webadmin/articles/:id` | `withAdmin` | Detalle, guardar (traducciones, estado, fecha, Novedades, `removeLocales`) y borrar (con sus archivos) |
| `POST/PATCH/DELETE /api/webadmin/articles/:id/images` | `withAdmin` | Subir (multipart `image`, `cover=true`), portada `{ cover }`, borrar `?path=` |
| `POST /api/webadmin/articles/preview` | `withAdmin` | `{ bodyMd }` → `{ html }` exactamente como se publicará |
| `POST /api/webadmin/articles/translate` | `withAdmin` | `{ from, to, fields }` → `TranslateArticleResult` (no guarda nada) |

Errores: 400 `{ field }` (con `translations.N.campo`), 400 `{ field: 'status', code: 'empty' }`
al publicar sin título y texto, 409 `{ field: 'slug', code: 'taken' }`, 404
`article_not_found`; traducción: 503 `translation_unavailable` y 502 `translation_failed`.

## Traducción automática

**Elección**: DeepL (mejor calidad es↔en, gratis hasta 500.000 caracteres al mes) con **Google
Cloud Translation v2** de respaldo (también 500.000 al mes gratis). Cada proveedor se prueba por
separado: un error o la cuota agotada en DeepL (403/456…) pasa a Google. Este fue el fallo de
Bicicita, donde un error de DeepL devolvía el texto sin traducir sin probar Google.

| Variable (backend) | Qué es |
|---|---|
| `DEEPL_API_KEY` | Clave de DeepL. Las gratuitas acaban en `:fx` y usan `api-free.deepl.com`; las de pago, `api.deepl.com` |
| `GOOGLE_TRANSLATE_API_KEY` | Clave de Google Cloud con la API *Cloud Translation* activada (cabecera `x-goog-api-key`) |

Las dos son opcionales. Sin ninguna, el botón muestra un aviso (503). En el servidor se ponen en el
`.env` de `/opt/rutamigo` (las pasa `docker-compose.prod.yml` al backend).

**El Markdown no se manda tal cual** (`apps/backend/src/lib/translate.ts`):

1. Se trocea por líneas. Los bloques de código, las líneas vacías y los `---` no se envían.
2. El prefijo de bloque (`## `, `- `, `1. `, `> `) se separa y se conserva.
3. La sintaxis en línea se convierte en etiquetas que los traductores respetan: `**x**` → `<b>`,
   `*x*` → `<i>`, `[texto](url)` → `<a id=n>texto</a>`, `![alt](url)` → `<m id=n>alt</m>`, y el
   código y las URLs sueltas → `<x id=n/>`. Así **se traducen los textos de enlaces y los alt,
   pero nunca las URLs ni el código**. DeepL con `tag_handling=xml`; Google con `format=html`.
4. Todo (título, resumen, cuerpo, SEO, alt de portada) va en el menor número de peticiones
   (lotes de 50 segmentos / 25.000 caracteres) y se recompone. Lo que crece por encima del tamaño
   de su columna se corta en un límite de palabra.
5. Propone el slug a partir del título traducido.

**En webadmin**: en la pestaña Inglés, «Traducir al inglés» crea la versión desde el español (o
«Traducir desde español», que pide confirmación si ya hay texto). Rellena el borrador **sin
guardar**: se revisa y luego se pulsa Guardar. El slug traducido solo se aplica a una versión
nueva; nunca cambia el de una existente (podría estar publicada). También sirve en sentido inverso
(en → es).

## Web pública (SEO)

- **Datos**: lectura en servidor con `fetchPublic` (ISR, `revalidate = 600`). `getArticle`
  devuelve `null` solo con 404 y lanza en cualquier otro error, para no cachear un 404 falso.
- **Metadatos**: `title = metaTitle || title`, `description = metaDescription || excerpt`,
  canonical absoluto, `alternates.languages` con el slug de cada idioma más `x-default` (es), Open
  Graph `article` con `publishedTime`/`modifiedTime` y la portada `large`, Twitter
  `summary_large_image`. El listado declara el RSS en `alternates.types`; desde la página 2 el
  canonical incluye `?page=N`. Cada portada de categoría o deporte tiene su canonical y hreflang.
- **RSS**: los enlaces «Suscríbete por RSS» y «RSS» del pie se abren en otra pestaña.
- **JSON-LD** (`lib/structured-data.ts`): `NewsArticle` (con `datePublished`, `dateModified`,
  imagen y la organización como autor y editor), `BreadcrumbList` e `ItemList` en el listado.
- **Sitemap**: secciones por idioma, las 8 portadas por idioma, y una entrada por traducción publicada, con hreflang,
  `x-default` y `lastModified`. Pasa a `force-dynamic` para que salgan las noticias nuevas.
- **RSS 2.0**: `/{locale}/feed.xml`, las 20 últimas, con escapado XML.
- **Página**: migas, fecha de publicación (y de actualización si es otro día), tiempo de lectura,
  portada, cuerpo `.article-body` (estilos con tokens en `globals.css`), CTA de registro y grupos y
  «Más noticias». Enlaces «Noticias» en la cabecera y el pie.

## Importar noticias (solo desde el webadmin)

Para cargar muchas noticias de una vez, en cualquier entorno: **Webadmin → Noticias → Importar**
(`/articles/import`). Se elige un `.json`, el panel lo valida con `dryRun` y enseña una fila por
noticia (se crearía, ya existe o tiene un error). «Importar N noticias» las crea **como
borrador**, para revisarlas y publicarlas a mano. **No hay script ni CLI**: es la única vía.
El mismo patrón (y la descarga de fotos, en `lib/import-common.ts`) sirve para importar
usuarios, grupos y rutas: ver [FEATURE_DEMO_IMPORT.md](FEATURE_DEMO_IMPORT.md).

Los ficheros viven en el repo, en **`data/news-import/*.json`** (el primero,
`2026-12-madrid.json`: 23 noticias de Madrid de septiembre a diciembre de 2026, en es + en). El
test `unit/lib/news-import-files.test.ts` pasa cada fichero por la misma validación que el
endpoint.

```jsonc
{
  "version": 1,
  "items": [
    {
      "category": "competition",          // competition | event | club | general
      "sports": ["trail"],                // [] = general
      "status": "draft",
      "publishedAt": "2026-10-12T08:00:00Z",
      "showInPrivate": true,
      "cover": {                          // opcional
        "url": "https://upload.wikimedia.org/wikipedia/commons/thumb/…/1920px-….jpg",
        "credit": "Autor · CC BY 4.0 · Wikimedia Commons"
      },
      "translations": [
        { "locale": "es", "slug": "…", "title": "…", "excerpt": "…", "bodyMd": "…",
          "metaTitle": "…", "metaDescription": "…", "coverAlt": "…" },
        { "locale": "en", "slug": "…", "title": "…" }
      ]
    }
  ]
}
```

Reglas (`apps/backend/src/lib/article-import.ts`):
- Hasta **100 noticias** por fichero, y cada una pasa por `parseArticleInput`, como en el editor.
  Un slug repetido dentro del fichero es un error.
- **Idempotente.** Si el slug ya existe, la noticia sale como `skipped` («ya existe»), así que se
  puede reimportar el mismo fichero.
- **Transacciones.** Cada noticia va en su propia transacción: un fallo no tumba las demás.
- **Portada.** El backend descarga la foto, pero:
  - solo por `https` y desde **`ARTICLE_IMAGE_HOSTS`** (hoy solo `upload.wikimedia.org`), contra
    SSRF;
  - sin redirecciones, con 15 s de tiempo y el tope de `IMAGE_LIMITS.maxBytes`.
  - Si falla, el borrador se crea igualmente sin portada (`reason: 'image'`).
- **Contenido.** Texto redactado por nosotros, nunca copiado. Cada noticia termina con
  «Fuente: [medio](url)» / «Source: …», y sus fotos son libres (CC0, CC BY o CC BY-SA) con autor y
  licencia comprobados en la página del fichero de Commons.
- Usa la miniatura `upload.wikimedia.org/…/thumb/…/1920px-…`, que responde sin redirección.

## Zona privada: «Novedades»

`NewsTeaser` en la columna derecha de la home privada: las 3 últimas noticias con
`show_in_private`, en el idioma del usuario, con «Ver todas». Si no hay ninguna, el bloque no se
muestra.

## Webadmin

- Menú **Noticias** (`/articles`): tabla con estado (Borrador, Programada, Publicada),
  clasificación, idiomas, búsqueda y filtros de categoría y deporte. Botón **Importar**.
- **Nueva noticia**: título en español → borrador → editor.
- **Editor** (`components/articles/ArticleEditor.tsx`):
  - Pestañas Español/Inglés con título, URL (sigue al título hasta que se edita), resumen y texto
    (`MarkdownField`: barra de formato, subir imagen al texto y vista previa del backend).
  - Fieldset «Buscadores y redes» con contadores `n/max · ideal a–b`.
  - Botón de traducir (ver arriba).
  - Lateral:
    - `SeoPanel`: vista previa de Google y comprobaciones n/7 (`lib/article-seo.ts`).
    - Publicación: fecha (una fecha futura la programa) y «Mostrar en Novedades».
    - Clasificación: categoría y chips de deportes (ninguno = todos).
    - Imágenes: portada, copiar Markdown y borrar; «Crédito de la portada» si hay portada.
    - Zona peligrosa.
  - Guardar / Publicar / Pasar a borrador, y «Ver en la web». La URL de la web sale de
    `NEXT_PUBLIC_WEB_URL` o del host del panel (`admin.x` → `x`, `admin-pre.x` → `pre.x`).

## Código

| Dónde | Qué |
|---|---|
| `packages/config/src/articles.ts` | Tipos, límites, secciones, `articlePath`, `slugify`, DTOs, campos traducibles |
| `packages/config/src/constants.ts` | `WEB_LOCALES`, `isWebLocale` |
| `apps/backend/src/lib/articles.ts` | Validación y todo el SQL |
| `apps/backend/src/lib/article-api.ts` | Respuestas comunes, `rejectUnknown`, `readClassFilters`, caché pública |
| `apps/backend/src/lib/article-import.ts` | Validación del fichero, descarga de portadas e importación |
| `data/news-import/*.json` | Ficheros de noticias para importar desde el webadmin |
| `apps/backend/src/lib/markdown.ts` | Markdown → HTML saneado |
| `apps/backend/src/lib/translate.ts` | DeepL / Google y el troceado de Markdown |
| `apps/web/src/lib/articles-api.ts`, `content-pathnames.ts`, `rss.ts` | Lecturas, URLs traducidas y `/fr`, RSS |
| `apps/web/src/components/articles/*` | Listado, detalle, tarjeta y marco |
| `apps/webadmin/src/lib/articles.ts`, `components/articles/*`, `app/articles/*` | Panel |

## Tests

- **Backend**:
  - `unit/lib/articles-libs.test.ts`: slugs, Markdown y XSS, validación y redirecciones.
  - `unit/lib/translate.test.ts`: etiquetado de Markdown, DeepL, paso a Google, sin claves y
    recortes.
  - `unit/api/articles.test.ts`: todas las rutas, incluida `translate`.
  - `unit/api/article-import.test.ts`: clasificación, filtros, hosts de imagen, `dryRun`,
    importación, foto caída y fallo aislado.
  - `unit/lib/news-import-files.test.ts`: cada fichero de `data/news-import` es válido.
  - `integration/articles.db.test.ts` (con `ARTICLES_DB_URL`): publicar, alternates, redirección, programadas,
    «Novedades», sitemap, slug repetido y borrado sobre PostgreSQL real.
- **Web**: `articles.test.tsx` (URLs y `/fr`, tarjeta, Novedades, fallos de la API, RSS, JSON-LD y
  sitemap), más `home.test.tsx` y `routes.test.tsx` ajustados.
- **Webadmin**: `articles.test.tsx` (Markdown, SEO, PATCH, aplicar traducción, estado, URL de la
  web, subida y el flujo del botón traducir) y `article-import.test.tsx` (página de importar y
  clasificación en el editor).

## QA manual

1. En webadmin: Noticias → Nueva → título → escribir con `##`, enlace e imagen → subir portada con
   su descripción.
2. Pestaña Inglés → «Traducir al inglés» → revisar → Guardar → Publicar.
3. `/es/noticias` y `/en/news` la listan. En el detalle, ver el código fuente: canonical,
   `hreflang` es/en/x-default, `og:type=article` y JSON-LD `NewsArticle`.
4. El selector ES/EN lleva al slug del otro idioma.
5. Cambiar el slug publicado → la URL vieja da 308 a la nueva.
6. Poner una fecha futura → «Programada» y no aparece en la web hasta esa hora (más hasta 10 min de
   ISR).
7. `/sitemap.xml` y `/es/feed.xml`.
8. `/fr/groups` → 308 a `/en/groups`; el selector solo ofrece ES y EN.
9. Sin claves de traducción, el botón muestra el aviso y no se pierde nada.
10. Noticias → Importar → `data/news-import/2026-12-madrid.json`:
    - la vista previa muestra 23 filas válidas;
    - al importar se crean 23 borradores, 9 de ellos con portada y crédito;
    - si se importa otra vez, todas salen como «ya existe».
11. Publicar una noticia de trail → `/es/noticias?sport=trail` la lista, y el detalle enseña las
    etiquetas y «Foto: …».

## Pendiente

- Revalidar las páginas al publicar (hoy hasta 10 minutos de ISR).
- Tablas en Markdown, autor visible, guías como segundo tipo.
