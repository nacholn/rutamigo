# Archivos subidos (static-files)

Next.js solo sirve la carpeta `public/` tal y como estaba al hacer el build. Lo que el backend
escribe después (tracks GPX de las rutas, fotos de perfiles, grupos, rutas y citas) lo sirve un
nginx de solo lectura, `rutamigo-static-files`. Es el mismo patrón que usan Bicicita y ComuniJob.

**Todo lo subido va bajo un único prefijo, `/uploads/`:**
- `/uploads/images/...`: fotos en WebP con sufijo de tamaño. La columna `*_path_base` guarda la
  ruta sin sufijo.
- `/uploads/files/...`: tracks GPX (`routes.gpx_file_path`).

## Cómo llega una petición

```
navegador ─► Traefik (prioridad 100, PathPrefix /uploads/) ─► ra-static-files (nginx, :ro)
   (dev, sin Traefik) web / panel ─► rewrite de Next /uploads/:path* ─► backend /:path*
```

- **PRE/PRO**: Traefik manda `/uploads/*` de los hosts de la web, del panel
  (`admin${SUBDOMAIN_SUFFIX}.${DOMAIN}`) y de la API directamente al nginx (router
  `ra-static-files`, mismas reglas `Host` que `ra-web`, `ra-webadmin` y `ra-backend`). Next.js no
  interviene y **no hay rewrite de respaldo**: en producción el rewrite no existe.
- **Desarrollo**: los rewrites de `apps/web/next.config.js` y `apps/webadmin/next.config.js`
  (solo con `NODE_ENV !== 'production'`) reenvían `/uploads/*` al backend, que sirve
  `public/images` y `public/files` (cabeceras de `apps/backend/next.config.js` iguales a las de
  nginx: `nosniff`, y `attachment` + CSP `sandbox` en `/files`).

## Volúmenes

| Host (`/opt/rutamigo`) | Backend (rw) | nginx (ro) |
|---|---|---|
| `backend-images/` | `/app/apps/backend/public/images` | `/usr/share/nginx/html/images` |
| `backend-files/` | `/app/apps/backend/public/files` | `/usr/share/nginx/html/files` |

El backend corre con UID 1001 y escribe en esas carpetas. El nginx las monta en solo lectura.

## Reglas de nginx (`nginx/static-files.conf`)

- **Imágenes**: solo `.webp` (cualquier otra cosa, 403), caché de un año `immutable` y
  `nosniff`. Los nombres son **aleatorios** y nunca se reutilizan (sustituir una imagen crea un
  nombre nuevo), así que el contenido de una URL no cambia nunca.
- **Archivos**: solo `.gpx`, servidos como descarga (`Content-Disposition: attachment`), con
  `noindex`, `nosniff` y una CSP `sandbox`. Cualquier otra extensión devuelve 403 y nunca se
  listan directorios.
- `/health` responde `OK` para el healthcheck de Docker.

## Subidas

Implementadas: validación con sharp, conversión a WebP en los tamaños de cada carpeta y path
base en la base de datos. Endpoints, tamaños, límites y helpers de URL en
[FEATURE_IMAGES.md](../features/FEATURE_IMAGES.md). Los GPX los suben `POST` / `PATCH
/api/private/routes` (`saveRouteGpx`: `routes/<routeId>/<uuid>.gpx`, nunca se sobrescribe; el
sustituido se borra tras el COMMIT) y la vista previa del mapa va a `images/routes/…` como una
foto más. Ver [FEATURE_ROUTES.md](../features/FEATURE_ROUTES.md).

`apps/web/public/uploads` no debe existir: en PRE/PRO Traefik nunca lo serviría. Un test del
backend lo comprueba, junto con que `public/images` y `public/files` del backend estén en
`.gitignore` (con `.gitkeep`) y en `.dockerignore`.
