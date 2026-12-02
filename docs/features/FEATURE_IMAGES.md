# Imágenes (subidas)

Fotos de perfil, imagen principal y galería de grupos, y fotos de citas. Mismo patrón que
ComuniJob (`local-images.ts`), con sus fallos corregidos. Los tracks GPX de las rutas usan el
mismo almacenamiento (`local-files.ts`), pero su endpoint llega con las rutas.

## Pipeline

```
multipart ─► readForm (Content-Length) ─► rejectUnknownForm ─► readSingleFile / readFiles (file.size → 413)
          ─► permisos y límites (antes de procesar nada)
          ─► sharp: validar formato real ─► .rotate().resize(width, inside, sin ampliar).webp(q80, effort 4)
          ─► fila en la BD (si falla: se borran los archivos recién escritos)
          ─► tras el COMMIT: se borran los archivos de la imagen sustituida o eliminada
```

- **Nunca un endpoint genérico de subida**: cada subida está atada a una entidad y a sus
  permisos (`/me/avatar`, `/meetups/:id/images`, `/groups/:id/main-image`…).
- **Tamaño primero**: `file.size` se comprueba antes de leer un byte (en ComuniJob los artículos
  leían el archivo entero antes). `readForm` además rechaza con 413 un `Content-Length` que ya
  supera `n × 10 MB`.
- **Contenido, no cabeceras**: sharp debe reconocer `jpeg | png | webp | gif | avif | tiff | heif`
  (`ACCEPTED_IMAGE_FORMATS`). El `Content-Type` y el nombre del archivo se ignoran. SVG no.
- **EXIF**: `.rotate()` aplica la orientación del móvil y los metadatos (GPS incluido) se
  descartan al convertir a WebP.
- **Nombres aleatorios**: `{folder}/{entityUuid}/{base36(Date.now())}-{16 hex}`. Nunca derivados
  del contenido; sustituir una imagen crea un nombre nuevo, así que una URL nunca cambia de
  contenido (caché `immutable` de un año).
- **Rollback**: si falla un tamaño a medias se borran los ya escritos; si falla la fila se borran
  todos; en un lote (varias fotos) o todas o ninguna.
- **Errores de disco** (`ENOSPC`, `EACCES`…) son 500, no un "la foto no vale".
- **Contención**: carpeta de una lista cerrada, `entityId` UUID estricto, `ensurePathWithinBase`
  en cada escritura y borrado, y `isImagePathBase` (regex estricta) antes de borrar. Un borrado de
  algo que no es nuestro lanza (`deleteLocalImage`) o se ignora (`deleteLocalImagesQuietly`).

## Tamaños por carpeta (`@rutamigo/config`, `images.ts`)

`IMAGE_WIDTHS = { thumb: 200, small: 480, medium: 768, large: 1440 }` (px de ancho; nunca se amplía:
una foto de 1000 px se guarda a 1000 en `large`).

| Carpeta (`IMAGE_FOLDERS`) | Entidad | Tamaños (`FOLDER_SIZES`) |
|---|---|---|
| `profiles` | `user_id` | `thumb`, `small` |
| `groups` | `groups.id` (principal y galería) | los 4 |
| `meetups` | `meetups.id` | los 4 |
| `routes` | `routes.id` (fotos y vista previa del mapa, ver [FEATURE_ROUTES.md](FEATURE_ROUTES.md)) | los 4 |
| `chats` | `conversations.id` (`POST /api/private/conversations/:id/images`, ver [FEATURE_CHAT.md](FEATURE_CHAT.md)) | `thumb`, `medium`, `large` |
| `articles` | `articles.id` (`POST /api/webadmin/articles/:id/images`, ver [FEATURE_ARTICLES.md](FEATURE_ARTICLES.md)) | los cuatro |

Archivo: `{folder}/{entityId}/{imageId}_{width}.webp`. La BD guarda solo el **path base**
`{folder}/{entityId}/{imageId}` (`profiles.avatar_path_base`, `groups.main_image_path_base`,
`meetups.main_image_path_base`, `*_images.image_path_base`).

## Límites (`IMAGE_LIMITS`)

| Clave | Valor |
|---|---|
| `maxBytes` | 10 MB por archivo (413) |
| `perRequestMax` | 5 fotos por petición |
| `meetupPhotosMax` | 20 fotos por cita |
| `meetupPhotosPerUserMax` | 5 fotos por persona y cita |
| `groupGalleryMax` | 12 fotos en la galería (la principal aparte) |
| `meetupPreview` | 6 fotos en el detalle público de la cita |

`FILE_LIMITS.gpxMaxBytes` = 10 MB.

## URLs en la web y el panel

```ts
import { imageUrl, avatarUrl, imageSrcSet, imageSrcSetAttr } from '@rutamigo/config';

avatarUrl(user.avatarPathBase, 'thumb');   // tipado: solo 'thumb' | 'small'
imageUrl(meetup.mainImagePathBase, 'large');
<img src={imageUrl(p, 'small')} srcSet={imageSrcSetAttr(p)} sizes="(min-width: 768px) 50vw, 100vw" />
```

- `imageUrl(pathBase, size)` → `/uploads/images/{pathBase}_{width}.webp`. Si la carpeta no tiene
  ese tamaño (p. ej. `large` de un avatar) usa el mayor disponible por debajo, así que **nunca
  pide un archivo que no existe** (fallo de ComuniJob).
- `avatarUrl(pathBase, size: AvatarSize)` limita el tipo a los tamaños de `profiles`;
  `FolderSize<'groups'>` etc. para el resto.
- `imageSrcSet` / `imageSrcSetAttr` devuelven solo los tamaños guardados.
- `ACCEPTED_IMAGE_MIME_TYPES` para `<input type="file" accept>`.

## Endpoints

Todos con `ok()/fail()`. Errores de archivo: `details: { field, code }` con
`code: required | too_many | too_large | invalid_image` (413 para `too_large`). Un campo del
formulario que no se espera → 400 `{ field: '<nombre>' }`.

| Método y ruta | Capa | Formulario | Respuesta |
|---|---|---|---|
| `PUT /api/private/me/avatar` | private | `avatar` (1) | 200 `AvatarResult { avatarPathBase }` · 404 `no_profile` |
| `DELETE /api/private/me/avatar` | private | — | 200 `{ avatarPathBase: null }` · 404 `no_profile` |
| `GET /api/private/meetups/:id/images?cursor=&limit=` | private | — | 200 `MeetupImagePage { items: MeetupImage[], nextCursor, canUpload, remaining }` · 404 `meetup_not_found` |
| `POST /api/private/meetups/:id/images` | private | `photos` (1–5) | 201 `MeetupImagesAdded { items, mainImagePathBase }` · 403 `not_allowed` · 404 · 409 `meetup_cancelled` \| `image_limit { scope: meetup\|user, max, remaining }` |
| `DELETE /api/private/meetups/:id/images/:imageId` | private | — | 200 `MeetupImageDeleted { id, deleted: true, mainImagePathBase }` · 403 `not_allowed` · 404 `image_not_found` |
| `PUT /api/private/groups/:id/main-image` | private | `image` (1) | 200 `MainImageResult { id, mainImagePathBase }` · 403 `not_group_manager` · 404 `group_not_found` |
| `DELETE /api/private/groups/:id/main-image` | private | — | 200 `{ id, mainImagePathBase: null }` · 403 · 404 |
| `PUT·DELETE /api/webadmin/groups/:id/main-image` | webadmin | `image` (1) | igual que el privado; también grupos inactivos |
| `GET /api/webadmin/groups/:id/images` | webadmin | — | 200 `GroupImageList { items: GroupImage[], max }` · 404 |
| `POST /api/webadmin/groups/:id/images` | webadmin | `photos` (1–5) | 201 `GroupImageList` · 409 `image_limit { field, max, remaining }` |
| `DELETE /api/webadmin/groups/:id/images/:imageId` | webadmin | — | 200 `{ id, deleted: true }` · 404 `image_not_found` |

`MeetupImage = { id, pathBase, uploadedBy: UserSummary | null, createdAt, canDelete }`;
`GroupImage = { id, pathBase, displayOrder, createdAt }`.

### Permisos de las fotos de una cita

| Quién | Ver | Subir | Borrar |
|---|---|---|---|
| Quien ve la cita | sí | — | las suyas |
| Organizador | sí | sí | todas |
| Participante `signed_up` | sí | sí | las suyas |
| En lista de espera (`waitlisted`) | sí | **no** | las suyas |
| Owner / admin activo del grupo de la cita | sí | sí | todas |
| Miembro normal del grupo | sí | no | las suyas |

- Nunca en una cita cancelada (409 `meetup_cancelled`); borrar sí se puede.
- La lista oculta fotos de quien está bloqueado con quien mira (en cualquier sentido) y de
  cuentas inactivas.
- Los límites se comprueban **dos veces**: antes de procesar (para no gastar CPU) y otra vez
  dentro de la transacción con la cita bloqueada (`FOR UPDATE`), así dos subidas a la vez no
  pasan del límite; si la segunda comprobación falla se borran los archivos.
- **Portada**: la primera foto pasa a `meetups.main_image_path_base` si estaba vacía; borrar la
  foto de portada la mueve a la siguiente más antigua (o la deja en `NULL`).
- `MeetupDetail.permissions.canUploadImages` (opcional) dice si mostrar el botón; los límites,
  en `GET …/images` (`remaining`).

### Campos nuevos en los DTO (todos opcionales, compatibles hacia atrás)

- `GroupDetail.images?: string[]` (galería en orden; llega en el overview privado, el detalle
  público y el del panel). La imagen principal sigue en `mainImagePathBase`.
- `PublicMeetupDetail.images?: string[]` (primeras `meetupPreview` fotos).
- `MeetupPermissions.canUploadImages?: boolean`.
- `avatarPathBase` (`Profile`, `UserSummary`) y `mainImagePathBase` (`GroupSummary`,
  `MeetupSummary`) ya existían.

## Servir los archivos

| Entorno | Camino |
|---|---|
| Desarrollo | La web (`:3000`) y el panel (`:3002`) reescriben `/uploads/:path*` → backend `/:path*` (solo con `NODE_ENV !== 'production'`); el backend sirve `public/images` y `public/files` con `nosniff` (y `attachment` + CSP `sandbox` en `/files`). |
| PRE / PRO | Traefik (prioridad 100) manda `/uploads/*` de los hosts web, admin y api al nginx `ra-static-files` (solo lectura). Next.js no interviene y no hay rewrite de respaldo. |

Ver [STATIC_FILES.md](../deployment/STATIC_FILES.md). `apps/web/public/uploads` no debe existir
(un test lo comprueba).

## Código

| Archivo | Qué |
|---|---|
| `packages/config/src/images.ts` | Tamaños, carpetas, límites, `imageUrl`, `avatarUrl`, `imageSrcSet`, `isImagePathBase`, tipos de la API |
| `apps/backend/src/lib/local-images.ts` | `processAndSaveImage`, `validateImage`, `deleteLocalImage`, `deleteLocalImagesQuietly` |
| `apps/backend/src/lib/local-files.ts` | `FileValidationError`, `ensurePathWithinBase`, GPX: `validateGpx`, `saveRouteGpx`, `deleteStoredFile` |
| `apps/backend/src/lib/form-data.ts` | `readForm`, `rejectUnknownForm`, `readSingleFile`, `readFiles` |
| `apps/backend/src/lib/image-api.ts` | Flujo compartido: `receiveSingleImage`, `receiveImages`, `commitSingleImage`, `clearSingleImage` |
| `apps/backend/src/lib/entity-images.ts` | BD de avatar, imagen principal y galería de grupo |
| `apps/backend/src/lib/meetup-images.ts` | Fotos de citas: lista, permisos, límites, alta y baja |
| `migrations/1800900000000_images.mjs` | Índices keyset y por autor de `meetup_images`; `image_path_base` único |

Tests: `unit/lib/local-images.test.ts` (sharp real en un directorio temporal),
`unit/lib/uploads-misc.test.ts` (helpers, GPX, carpetas públicas e ignores) y
`unit/api/images.test.ts` (capas, permisos, límites, rollback).

## Pendiente

- Reordenar la galería de grupo (`display_order` ya existe).
- Archivos huérfanos (proceso caído entre escribir y guardar la fila, o borrado lógico de una
  cita/grupo): un barrido periódico en el worker que compare disco y BD.

## Panel de administración

- **Grupos → Imágenes** (botón en cada fila y en la edición) abre `GroupImagesPanel`
  (`apps/webadmin/src/components/GroupImagesPanel.tsx`): imagen principal (ver en `medium` con
  `srcSet`, sustituir con vista previa, quitar con confirmación) y galería (`n / max`, hasta 5
  fotos por subida sin pasar de lo que cabe, borrar con confirmación). La fila del listado
  muestra la miniatura (`thumb`) de la imagen principal.
- Comprobaciones en el navegador antes de subir (`src/lib/group-images.ts`): tipo por MIME de
  `ACCEPTED_IMAGE_MIME_TYPES` (o por extensión si el navegador no da MIME) y
  `IMAGE_LIMITS.maxBytes`. Los códigos del backend (`image_limit` con `remaining`, `too_large`,
  `invalid_image`, `too_many`) se muestran en español.
- Las vistas previas usan `URL.createObjectURL` y se revocan al quitarlas, al subir y al
  desmontar. Las subidas van como `FormData` por `adminApi()` (`authenticatedFetch` no pone
  `Content-Type` a un `FormData`, para que el navegador añada el boundary).
- Tests: `apps/webadmin/src/__tests__/group-images.test.tsx`.

## Web

- **Helpers** (`apps/web/src/lib/images.ts`): `checkPhoto(file)` (tamaño antes de leer nada y
  luego los 16 primeros bytes: JPEG, PNG, WebP, GIF, AVIF y TIFF valen; HEIC tiene su propio
  mensaje con cómo evitarlo), `normalizeImageFile` (los archivos de un WebView de Android sin
  tipo ni extensión se reenvuelven con el tipo real), `photoForm(field, files)` y
  `imageUploadError(result)` → clave de `images.errors.*` (`too_large`/413, `too_many`,
  `invalid_image`, `image_limit` por `scope`, `meetup_cancelled`, `not_allowed`,
  `not_group_manager`, `image_not_found`). Las subidas van como `FormData` por `privateApi`
  (sin `Content-Type`: lo pone el navegador con el boundary).
- **Componentes** (`components/images/`): `ResponsiveImage` (`<img>` normal con `srcSet` solo
  de los tamaños guardados de la carpeta; nunca `next/image`), `ImagePicker` (una imagen: sube al
  elegir con vista previa, quitar con confirmación), `PhotoUploader` (varias, hasta
  `min(remaining, perRequestMax)`, errores por archivo, vistas previas revocadas al quitar, al
  subir y al desmontar), `PhotoGrid` (miniaturas que abren el `Lightbox`) y `Lightbox`
  (`large`, ←/→/Esc, foco atrapado y devuelto al cerrar, `role="dialog"`).
- **Avatares**: `UserAvatar` recibe `pathBase` (thumb/small con `srcSet`) y vuelve a las
  iniciales si la imagen falla. En el perfil, `AvatarEditor` (`PUT`/`DELETE /me/avatar`)
  actualiza el perfil del `AuthContext` al momento.
- **Citas**: `MeetupPhotos` en `/private/meetups/[id]` (`useMeetupImages`: keyset con "ver más",
  `canUpload`/`remaining` refrescados tras cada cambio con `?limit=1`; borrar las que tienen
  `canDelete`, con confirmación; si cambia la portada se recarga la cita). `MeetupHero` y
  `MeetupCard` muestran `mainImagePathBase`. El detalle público enseña `images` (las 6 primeras)
  en solo lectura.
- **Grupos**: `GroupHero` muestra la imagen principal; owner/admin la cambian o quitan con
  `GroupMainImageEditor` en la página del grupo; `GroupGallery` (privada y pública) enseña la
  galería en solo lectura (subirla es cosa del panel).
- Tests: `apps/web/src/__tests__/images.test.tsx`.

### Mapa

- `leaflet@1.9.4` con teselas de OpenStreetMap (`https://tile.openstreetmap.org/{z}/{x}/{y}.png`)
  y su atribución. `components/map/LeafletMap.tsx` (CSS de Leaflet importado localmente; el
  marcador es un `divIcon` con tokens, sin rutas de imágenes; sin animaciones con
  `prefers-reduced-motion`; la rueda no hace zoom; con foco, flechas y +/-).
- `MeetupMap` (detalle privado y público): `next/dynamic` con `ssr: false`, solo se carga al
  acercarse al viewport (`useInView`) o con "Ver mapa". Con coordenadas, marcador en el punto;
  sin ellas, el centroide del municipio con un círculo y zoom amplio, sin marcador (el público lo
  busca en `/api/public/municipalities`). Se mantiene el enlace a OpenStreetMap.
- En el paso 2 del asistente (y en editar) "Elegir en el mapa" fija `meetingLatitude` /
  `meetingLongitude` con un clic o con "Usar el centro del mapa" (teclado).
- Tests: `apps/web/src/__tests__/map.test.tsx` (Leaflet simulado).
