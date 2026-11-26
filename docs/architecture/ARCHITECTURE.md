# Arquitectura

```
navegador ─► web (Next 15, :3000) ──rewrite /api/*──►┐
admin     ─► webadmin (:3002) ─rewrite /api/webadmin/*─►┤ backend (Next API, :3001) ─► PostgreSQL
                                                      └──────────────────────────── Supabase Auth
```

## Backend (`apps/backend`)

- **Rutas**: `src/app/api/{public,private,webadmin}/<recurso>/route.ts`.
  - `public`: sin auth.
  - `private`: `withAuth` verifica el JWT de Supabase, responde 403 si la cuenta está bloqueada
    (`is_active = false`) y actualiza `last_seen_at` / `last_login_at`.
  - `webadmin`: `withAdmin` exige `is_admin` además de una cuenta activa. Las únicas excepciones
    son `auth/login` y `auth/refresh`, que vuelven a comprobar `isActiveAdmin` por su cuenta.
- **Respuestas**: siempre con `ok(data, status?, message?)` / `fail(error, status, details?)`.
- **Datos**: `src/lib/db.ts` (`query`, `withTransaction`), siempre con SQL parametrizado.
- **Helpers por dominio** en `src/lib/`:
  - `municipalities.ts`: búsqueda, por código y cercanos;
  - `municipalities-api.ts`: handler compartido por `/public` y `/webadmin`;
  - `sports.ts`: catálogo;
  - `profile.ts`: perfil con municipio y deportes; alta (onboarding) y edición;
  - `admin-users.ts`: listado de usuarios y bloqueo para el panel.
- **CORS** en `src/middleware.ts` + `src/lib/cors.ts`: orígenes de la lista y subdominios
  https de `DOMAIN`.

### Endpoints actuales

| Método y ruta | Capa | Qué hace |
|---|---|---|
| `GET /api/public/health` | public | Vida + comprobación de la base de datos (lo usa el deploy) |
| `GET /api/public/sports` | public | Deportes activos con sus modalidades |
| `GET /api/public/municipalities?search=&province=` · `?id=` · `?lat=&lng=&radius=` | public | Municipios del INE |
| `GET /api/private/me` | private | Perfil propio con municipio y deportes (404 `no_profile` antes del onboarding) |
| `POST /api/private/me` | private | Onboarding: crea el perfil (nombre, municipio, deportes, condiciones) |
| `PATCH /api/private/me` | private | Ajustes del perfil (nombre, bio, municipio, idioma, deportes) |
| `POST /api/webadmin/auth/login` · `POST /api/webadmin/auth/refresh` | webadmin | Sesión del panel |
| `GET /api/webadmin/sports` | webadmin | Catálogo completo, también lo inactivo |
| `GET /api/webadmin/municipalities` | webadmin | Mismo buscador que el público |
| `GET /api/webadmin/users?search=&status=` | webadmin | Usuarios paginados con municipio, deportes y estado |
| `PATCH /api/webadmin/users/:userId` | webadmin | `{ isActive }`: bloquear o desbloquear una cuenta |

## Web (`apps/web`)

- App Router con `[locale]` (`es | en | fr`, siempre con prefijo) y next-intl.
- Mensajes en `src/messages/*.json`; un test comprueba que los tres ficheros tienen las mismas
  claves.
- Tailwind v4 con los tokens de `@rutamigo/ui/theme.css`. Fuentes: Unbounded y Plus Jakarta Sans.
- `src/lib/api.ts` → `publicApi('/api/public/…')` y `privateApi('/api/private/…')` (token de
  Supabase, reintento tras refrescar en un 401).
- Cuentas: `AuthContext` (estado de la cuenta), `lib/auth.ts` (Supabase Auth) y
  `useAccountRedirect` (guardas). Ver [FEATURE_ACCOUNTS.md](../features/FEATURE_ACCOUNTS.md).

## Webadmin (`apps/webadmin`)

- Login contra `/api/webadmin/auth/login`. La sesión se guarda en localStorage y se refresca
  5 minutos antes de caducar (`src/lib/auth.ts`).
- `adminApi('/api/webadmin/…')`: el tipo del parámetro impide llamar a otra capa.
- Páginas: panel, usuarios (bloqueo), deportes y municipios.

## Paquetes

- **`@rutamigo/config`**:
  - locales y `localize`;
  - deportes, modalidades, niveles y ritmo (`formatPace`, `parsePace`, `isValidPace`);
  - citas (estados, asistencia, aforo);
  - municipios (`normalizeSearch`, `isMunicipalityId`, `boundingBox`, `haversineKm`);
  - reglas del perfil (`parseProfilePayload`, `parseProfileSports`), compartidas por web y backend;
  - tipos de la API.
- **`@rutamigo/ui`**: `Logo`, `LogoMark`, `SportBadge`, `ConfirmDialog`, `InfoDialog`, `toast`,
  `cn` y `theme.css`.

Los paquetes compilan a `dist` con `tsc` (turbo `^build`). Las apps y vitest los resuelven
desde `src` mediante `paths` y alias.
