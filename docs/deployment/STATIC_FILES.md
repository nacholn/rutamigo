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
             └─ si no casa (dev) ─► rewrite de Next /uploads/:path* ─► backend /:path*
```

- **PRE/PRO**: Traefik manda `/uploads/*` de los hosts de la web y de la API directamente al
  nginx. Next.js no interviene.
- **Desarrollo**: el rewrite de `apps/web/next.config.js` reenvía `/uploads/*` al backend, que
  sirve `public/images` y `public/files`.

## Volúmenes

| Host (`/opt/rutamigo`) | Backend (rw) | nginx (ro) |
|---|---|---|
| `backend-images/` | `/app/apps/backend/public/images` | `/usr/share/nginx/html/images` |
| `backend-files/` | `/app/apps/backend/public/files` | `/usr/share/nginx/html/files` |

El backend corre con UID 1001 y escribe en esas carpetas. El nginx las monta en solo lectura.

## Reglas de nginx (`nginx/static-files.conf`)

- **Imágenes**: caché de un año, `immutable`. Los nombres son únicos por contenido.
- **Archivos**: solo `.gpx`, servidos como descarga (`Content-Disposition: attachment`), con
  `noindex`, `nosniff` y una CSP `sandbox`. Cualquier otra extensión devuelve 403 y nunca se
  listan directorios.
- `/health` responde `OK` para el healthcheck de Docker.

## Pendiente

Las subidas (validación, conversión a WebP con sharp y ruta en la base de datos) llegan con las
funcionalidades de rutas y citas. La infraestructura ya está lista.
