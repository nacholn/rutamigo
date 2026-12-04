# Cuentas: registro, login, onboarding y bloqueo

Fase 1 del [roadmap](../architecture/ROADMAP.md). Una persona crea su cuenta (email y contraseña o
Google), completa su perfil de ruta (nombre, municipio, deportes con nivel, modalidades y ritmo) y
desde ahí entra en la parte privada. El admin puede bloquear cuentas.

## Piezas

| Capa | Dónde | Qué |
|---|---|---|
| Reglas compartidas | `packages/config/src/profile.ts` | `parseProfilePayload`, `parseProfileSports`, `parseProfileName`, `parseProfileBio`. Las usan la web (antes de enviar) y el backend (siempre). Los errores son `{ field, code, index? }`, nunca texto |
| Backend | `app/api/private/me/route.ts` | `GET` perfil · `POST` onboarding · `PATCH` ajustes |
| Backend | `lib/profile.ts` | `createProfile`, `updateProfile`, `replaceProfileSports` (en transacción) |
| Backend | `app/api/webadmin/users/…`, `lib/admin-users.ts` | Listado de usuarios y bloqueo |
| Web | `lib/supabase.ts` | Cliente de Supabase del navegador (PKCE, solo Auth) |
| Web | `app/auth/confirm/route.ts`, `lib/auth-links.ts` | Enlaces de las plantillas propias (`token_hash`), detección de errores del callback |
| Web | `lib/auth.ts` | Acciones de Supabase Auth; devuelven `{ error }` con una clave de traducción |
| Web | `lib/api.ts` → `privateApi` | Token de la sesión; en un 401 refresca una vez y reintenta |
| Web | `contexts/AuthContext.tsx` | Estado de la cuenta, usuario y perfil |
| Web | `hooks/useAccountRedirect.ts` | Guardas: a dónde va cada estado en cada tipo de página |
| Web | `components/profile/` | `MunicipalityPicker` y `SportPreferencesEditor`, usados en onboarding y ajustes |
| Admin | `app/users/page.tsx` | Buscar, filtrar por estado, bloquear y desbloquear |

## Estados de la cuenta (`AuthContext`)

| Estado | Cuándo | Páginas de invitado | Onboarding | Privadas |
|---|---|---|---|---|
| `loading` | Comprobando sesión o cargando el perfil | esperan | esperan | esperan |
| `signedOut` | Sin sesión | se quedan | → login | → `login?next=…` |
| `needsOnboarding` | Sesión, `GET /me` → 404 `no_profile` | → onboarding | se queda | → onboarding |
| `ready` | Sesión y perfil | → `next` o `/private` | → `/private` | se quedan |
| `blocked` | `GET /me` → 403 `blocked`; se cierra la sesión local | se quedan (aviso) | → `login?reason=blocked` | → `login?reason=blocked` |
| `error` | Fallo de red o 500 al cargar el perfil | → `/private` | pantalla de reintento | pantalla de reintento |

`accountDestination()` concentra esta tabla y tiene tests.

## Flujos

**Registro con email.** `/[locale]/register` → `supabase.auth.signUp` con
`emailRedirectTo = /[locale]/auth/callback` y `data.locale`. Con la confirmación activada (lo
normal) se muestra "Revisa tu correo" con reenvío. Por privacidad Supabase responde igual si el
email ya tiene cuenta. El enlace del correo puede llegar de dos formas a `/[locale]/auth/callback`:

| Enlace | Plantilla | Callback | ¿Otro dispositivo? |
|---|---|---|---|
| `/auth/confirm?token_hash=…&type=signup&locale=…` | personalizada (recomendada) | `verifyOtp` | **Sí** |
| `/[locale]/auth/callback?code=…` | la de Supabase por defecto | `exchangeCodeForSession` (PKCE) | No: solo en el navegador donde se registró |

`/auth/confirm` (`app/auth/confirm/route.ts`) solo reenvía al callback con el idioma del enlace
(o la cookie `NEXT_LOCALE`, o `es`). El callback detecta errores en la query o en el hash
(`#error=…`) y, si en 8 s no ha terminado, muestra la pantalla de error (nunca un spinner infinito).

**Google.** `signInWithOAuth` → Google → `/[locale]/auth/callback?code=…` → onboarding (con el
nombre de Google ya puesto) o la app.

**Login.** `/[locale]/login?next=…` → `signInWithPassword`. La página no navega: cuando el
contexto pasa a `ready` o `needsOnboarding`, `useAccountRedirect` lleva a `next` (solo rutas
relativas, `safeReturnUrl`) o a donde toque.

**Contraseña olvidada.** `/[locale]/forgot-password` → `resetPasswordForEmail` con
`redirectTo = /auth/callback?next=/[locale]/reset-password` → `updateUser({ password })`.
Con la plantilla personalizada (`type=recovery`) el callback verifica el token y va a
`reset-password` desde cualquier dispositivo. Siempre se responde "mira tu correo", exista o no
la cuenta.

**Onboarding.** `/[locale]/onboarding`, tres pasos: sobre ti (nombre y municipio), deportes y
confirmación con aceptación de condiciones. `POST /api/private/me`; si el servidor rechaza un
campo, se vuelve al paso que lo contiene con el error al lado.

**Editar perfil.** `/[locale]/private/settings/profile` (Ajustes → Editar perfil): nombre, bio, municipio, deportes, idioma (si cambia,
se navega al mismo path en el nuevo idioma). `PATCH /api/private/me` con todo el formulario.

**Cerrar sesión.** `signOut(redirectTo)` cierra la sesión local y hace una carga completa de
`redirectTo`; mientras tanto el estado queda en `loading` para que las guardas no manden al login.

## API

### `POST /api/private/me` (onboarding)

```json
{
  "name": "Ana García",
  "municipalityId": "36057",
  "locale": "es",
  "acceptTerms": true,
  "sports": [
    { "sport": "trail", "level": "intermediate", "disciplines": ["short"], "paceSecPerKm": 390, "isPrimary": true },
    { "sport": "trekking", "level": "beginner", "disciplines": [] }
  ]
}
```

- 201 con el perfil completo · 400 `{ field, code, index? }` · 409 `{ reason: "profile_exists" }`.
- El email sale del token, nunca del cuerpo. Campos desconocidos (`is_admin`…) se ignoran.
- El municipio debe existir y cada deporte estar activo (comprobado en BD).

### `PATCH /api/private/me` (ajustes)

Cualquier subconjunto de `name`, `bio`, `municipalityId`, `locale`, `sports` (los deportes se
reemplazan enteros). 400 si no hay nada que cambiar, 404 `no_profile` sin perfil. Solo se
escriben las columnas de una lista blanca.

### Reglas del perfil

| Campo | Regla | Códigos |
|---|---|---|
| `name` | 2–80 caracteres, espacios colapsados | `required`, `too_short`, `too_long` |
| `bio` | ≤ 500; vacío → `null` | `too_long`, `invalid` |
| `municipalityId` | código INE de 5 dígitos que exista | `required`, `invalid` |
| `locale` | `es`, `en`, `fr` | `invalid` |
| `sports` | 1–3, sin repetir; nivel válido; modalidades del deporte; ritmo 2:00–20:00 min/km solo en deportes de ritmo (en trekking se guarda `null`); un único principal (si no hay, el primero) | `required`, `too_many`, `duplicate`, `invalid`, `pace`, `primary` |
| `acceptTerms` | `true` en el onboarding (guarda `accepted_terms_at`) | `required` |

### Admin

- `GET /api/webadmin/users?search=&status=all|active|blocked&limit=&offset=` → `PaginatedData<AdminUser>`.
  La búsqueda (nombre o email) es literal: se escapan `%`, `_` y `\`.
- `PATCH /api/webadmin/users/:userId` `{ isActive }`. Un admin no puede bloquearse a sí mismo.
  El bloqueo es inmediato: `withAuth` mira `is_active` en cada petición y responde 403
  `{ reason: "blocked" }`; la web cierra la sesión y lo explica en el login.
- Una cuenta **borrada por su dueño** (`DELETE /api/private/me`, `profiles.deleted_at`) responde
  403 `{ reason: "account_deleted" }` y se purga a los 30 días. Ver
  [FEATURE_PRIVACY.md](FEATURE_PRIVACY.md).

No hace falta migración: `profiles.municipality_id` ya admitía `NULL` "mientras el alta no
termina", y el perfil solo existe una vez hecho el onboarding.

## Configuración de Supabase (una vez por entorno)

En el panel del proyecto de Rutamigo, **Authentication**:

1. **URL Configuration**
   - *Site URL*: `https://<dominio>` (en local `http://localhost:3000`). Las plantillas lo usan
     como `{{ .SiteURL }}`.
   - *Redirect URLs*: `https://<dominio>/*/auth/callback` (y `http://localhost:3000/*/auth/callback`).
2. **Providers → Email**: activado, con *Confirm email*. Longitud mínima de contraseña: 8 (la
   misma que `MIN_PASSWORD_LENGTH` en la web).
3. **Providers → Google**: Client ID y Secret de un cliente OAuth de Google Cloud cuyo
   *Authorized redirect URI* sea `https://<proyecto>.supabase.co/auth/v1/callback`.
4. **SMTP propio (obligatorio antes de abrir)**: *Authentication → SMTP Settings*. Con el correo
   integrado de Supabase el proyecto entero puede enviar **2 emails por hora** (confirmaciones y
   recuperaciones juntas): no da ni para PRE. Sirve cualquier proveedor (Resend, Brevo, Amazon
   SES…); la misma cuenta puede alimentar las variables `SMTP_*` del backend. Después, subir
   *Rate Limits → emails sent* a lo que permita el proveedor.
5. **Email Templates** (en español, o con los tres idiomas en el mismo correo). El enlace debe ir
   a `/auth/confirm` con `token_hash`, para que funcione en cualquier dispositivo:
   - *Confirm signup*:
     `<a href="{{ .SiteURL }}/auth/confirm?token_hash={{ .TokenHash }}&type=signup&locale={{ .Data.locale }}">Confirmar mi cuenta</a>`
   - *Reset password*:
     `<a href="{{ .SiteURL }}/auth/confirm?token_hash={{ .TokenHash }}&type=recovery&locale={{ .Data.locale }}">Elegir nueva contraseña</a>`
   - `{{ .Data.locale }}` sale de los metadatos que guarda `signUp`; si viene vacío (cuentas de
     Google) se usa la cookie de idioma o `es`.
   - Si se dejan las plantillas por defecto (`{{ .ConfirmationURL }}`) todo funciona, pero el
     enlace solo vale en el navegador donde se pidió (PKCE).

### Límites de Supabase Auth (por defecto)

| Qué | Límite | Cuenta |
|---|---|---|
| Emails enviados (correo integrado) | 2 / hora | todo el proyecto |
| Registro, recuperación, reenvío (`/signup`, `/recover`, `/resend`) | 30 / 5 min | por IP |
| Verificación (`/verify`) | 30 / 5 min | por IP |
| Login y refresco (`/token`) | 150 / 5 min | por IP |
| Mismo email (`/signup`, `/recover`) | 1 / 60 s | por usuario |

Como la web llama a Supabase Auth desde el navegador, cuenta la IP de cada persona y no hace falta
reenviar IPs (`Sb-Forwarded-For`), algo que sí haría falta si el registro pasara por el backend.
Fuente: <https://supabase.com/docs/guides/auth/rate-limits>.

La web solo necesita `NEXT_PUBLIC_SUPABASE_URL` y `NEXT_PUBLIC_SUPABASE_ANON_KEY` (ya son build
args del Dockerfile). El primer admin se nombra a mano:
`UPDATE profiles SET is_admin = true WHERE lower(email) = '…';`

## Tests

- `backend/src/__tests__/unit/lib/profile-input.test.ts`: reglas compartidas.
- `backend/src/__tests__/unit/api/me.test.ts`: GET/POST/PATCH (validación, 409, lista blanca, bloqueo).
- `backend/src/__tests__/unit/api/webadmin-users.test.ts`: listado, búsqueda literal, bloqueo, auto-bloqueo.
- `web/src/__tests__/auth.test.ts`: `privateApi` (token, refresco y reintento), errores de Supabase,
  `accountDestination`, ayudas del formulario.
- `web/src/__tests__/profile-components.test.tsx`: `SportPreferencesEditor` y `MunicipalityPicker`.
- `web/src/__tests__/auth-links.test.ts`: `confirmRedirectPath` (idioma, tipos, enlaces rotos) y `hasAuthError`.
- `web/src/__tests__/auth-callback.test.tsx`: `token_hash` → `verifyOtp`, recuperación → `reset-password`,
  `code` → canje PKCE, error en el hash y timeout.
- `webadmin/src/__tests__/users.test.tsx`: página de usuarios (bloquear con confirmación).

## Pendiente

- Páginas legales (condiciones y privacidad) a las que enlazar desde el onboarding.
- Borrado de cuenta (RGPD) y cambio de email.
- Avatar: backend hecho (`PUT/DELETE /api/private/me/avatar`, ver [FEATURE_IMAGES.md](FEATURE_IMAGES.md)); subida en la web pendiente.
- Smoke test con Playwright del flujo completo contra un Supabase de pruebas.
