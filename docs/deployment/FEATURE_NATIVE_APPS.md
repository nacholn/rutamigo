# Apps nativas de Rutamigo (Android e iOS con Capacitor)

## Resumen

La app de las tiendas es la **misma web** (`apps/web`) empaquetada con Capacitor 8, pero solo con:

- la **zona privada**
- el **onboarding**
- el acceso: entrar, registrarse, recuperar la contraseña y el callback de auth

Las páginas públicas (portada, grupos, citas y ciudades SEO, noticias, rutas públicas,
legales) se quedan en la web. Un enlace a ellas desde la app se abre en el navegador del sistema.

- El proyecto nativo vive en `apps/native` (workspace `native`). El build lo hace
  **[capacitor-next-native-kit](https://github.com/nacholn/capacitor-next-native-kit)**
  (comando `cnnk`), una librería compartida con ComuniJob y Bicicita. Allí están el script de
  build, los overrides de Next, las plantillas de `android/` e `ios/` y los workflows
  reutilizables. Su README explica todo lo común. Esta página cubre lo propio de Rutamigo.
- `apps/web` **nunca se modifica para el build**: el kit la copia a `apps/native/.build/web`,
  la recorta y la exporta como estática (`output: 'export'`).
- El APK/AAB (Android) y el IPA (iOS) se generan a mano en **GitHub Actions** con
  `android-release.yml` e `ios-release.yml`.
- Identificador de la app: **`com.rutamigo.app`** (Android `applicationId` e iOS bundle id).
- Sin push nativo (FCM/APNs) en esta fase. En la app se ocultan los avisos de Web Push.

```
apps/web ──copia──► apps/native/.build/web ──recorte + overrides──► next build (export)
                                                                        │
                                              apps/native/www ◄─────────┘
                                                    │ cap sync
                         ┌──────────────────────────┴───────────────────────────┐
                 android/ (Gradle)                                        ios/ (Xcode)
              APK + AAB firmados                                        IPA → TestFlight
```

## Qué hay en `apps/native`

| Fichero | Qué es |
|---|---|
| `native.config.json` | Lo propio de Rutamigo para el kit (detalle en la tabla siguiente) |
| `capacitor.config.ts` | appId, plugins (splash, teclado, barras, social login) y colores Ink/Paper |
| `overrides/src/app/[locale]/page.tsx` | Home de la app: manda al login, al onboarding o a `/private` según el estado de la cuenta |
| `android/`, `ios/` | Proyectos nativos generados con `cnnk init` y commiteados, iconos incluidos |
| `assets/` | Fuentes de iconos y splash (`cnnk assets` desde `brand/maskable.svg` y `brand/icon.svg`) |
| `build-number.json` | Número de build de los builds release locales (hay que commitearlo) |
| `.env.native.example` | Variables para builds locales |

`native.config.json` contiene:

- las páginas que se quedan en la app: `login`, `register`, `forgot-password`, `auth`, `onboarding` y `private`;
- lo que se borra: middleware, sitemap, robots, el route handler `/auth/confirm`, la redirección antigua `private/profile/notifications`, `sw.js` y el manifest;
- los ficheros de comprobación;
- los colores de los iconos.

Los paquetes nativos están en dos `package.json`:

- `apps/native/package.json`: los proyectos nativos los necesitan.
- `apps/web/package.json`: el código web los importa.

Un plugin nuevo va en los dos, y después hay que ejecutar `npx cap sync` en `apps/native` y
commitear `capacitor.settings.gradle` y `Package.swift`.

## Reglas para el código de `apps/web`

| Regla | Por qué |
|---|---|
| Páginas privadas: el id con `useParams()` y la query con `useSearchParams()`, **nunca** con las props `params`/`searchParams` | En la app cada ruta dinámica tiene una sola página (`/es/private/meetups/_/?id=123`) y el id real solo lo recupera el hook |
| Nada de `redirect()`, `headers()`, `cookies()`, `force-dynamic` ni `revalidate` en las páginas que van en la app | El export estático no tiene servidor |
| Llamadas al backend con `publicApi`/`privateApi` (rutas `/api/...`) | En la app, `/api` y `/uploads` se mandan a `NEXT_PUBLIC_APP_URL` (`lib/native/api-url.ts` y el parche de `fetch` de `NativeBridge`) |
| Fotos subidas con `ResponsiveImage` o `UserAvatar` | Pasan `src`/`srcSet` por `apiUrl`/`apiSrcSet`. Un `<img src="/uploads/...">` suelto no se vería en la app |
| Enlaces con `next/link` o `router.push`, y las páginas SEO con `publicPath()` | En la app se reescriben a la página `_` o, si son públicas, se abren en la web |
| Lo que no tiene sentido en la app va detrás de `isNativeBuild` (`lib/native/native-path.ts`) | Hoy: Web Push (`PushServiceWorker`, `PushPromptHost`, `PushPermissionCard`) y `viewportFit: 'cover'` |

El kit importa `@/lib/native/native-path`, así que hay que mantener sus exportaciones
(`isNativeBuild`, `isNativeRoute`, `toNativePath`, `toNativeTarget`, `restoreNativeParams`).

Piezas nativas de la web:

- **`src/lib/native/*`**: rutas, URL de la API, splash, teclado, háptica y login de Google y Apple.
- **`src/components/native/NativeBridge.tsx`**, que solo se monta en la app:
  - oculta el splash cuando la sesión está resuelta;
  - abre en el navegador del sistema los GPX subidos y los enlaces a otros sitios;
  - activa `html.ra-keyboard-open` con el teclado nativo, para que la barra inferior se oculte como en la web;
  - manda `haptic()` a `@capacitor/haptics`.

Las áreas seguras las resuelve el lado nativo, no CSS:

- **iOS:** el `SceneDelegate.swift` del kit coloca el WebView debajo de la barra de estado y por encima del teclado.
- **Android:** al no usar `viewport-fit=cover`, Capacitor deja el WebView entre las barras del sistema.

## Acceso en la app

| Qué | En la app |
|---|---|
| Email y contraseña | Igual que en la web (Supabase en el WebView, sesión en `localStorage`) |
| Registro | Igual que en la web. El correo de confirmación abre la **web**: `authCallbackUrl` usa `NEXT_PUBLIC_APP_URL` dentro de la app, porque `https://localhost` no se puede abrir desde un correo |
| Recuperar contraseña | La app pide el correo y el enlace abre la **web**. Después se entra en la app con la contraseña nueva |
| Google | Selector de cuentas del sistema (`@capgo/capacitor-social-login`) → `signInWithIdToken`, porque Google no permite OAuth dentro de un WebView. Lo hace `GoogleButton` vía `signInWithProviderNative`; el `useAccountRedirect` de la página continúa al onboarding o a la app |
| Apple | `AppleButton`, solo en iOS: la App Store lo exige si se ofrece Google. Usa la hoja de Apple ID → `signInWithIdToken`. Apple solo manda el nombre la primera vez y se guarda en `full_name` |

El backend y el realtime aceptan los orígenes de la app en CORS: `https://localhost` en Android
y `capacitor://localhost` en iOS (`apps/backend/src/lib/native-origins.ts`, copiado en
`apps/realtime/src/cors.ts`). El socket del realtime va a `NEXT_PUBLIC_API_URL`, igual que en
la web en producción.

## Comandos

Ejecútalos desde `D:/…` en mayúscula (ver CLAUDE.md).

```bash
npm run native:web -w native                              # solo el export → apps/native/www
npm run native:android -w native                          # APK debug (usa apps/web/.env si no hay .env.native)
npm run native:ios -w native                              # build de simulador (macOS)
npm run native:release -w native -- --platform android    # APK + AAB firmados
npm run native:release -w native -- --platform ios        # IPA firmado (macOS)
npm run native:open:android -w native                     # Android Studio
npm run native:assets -w native                           # iconos y splash
npm test -w native                                        # cnnk check (native.config.json ↔ capacitor.config.ts)
```

Opciones: `--skip-web` reutiliza `www/` y `--no-bump` no sube `build-number.json`.

Requisitos locales: Node 22+, JDK 21 (sirve el `jbr` de Android Studio) y el Android SDK. iOS
solo en macOS con Xcode. Para builds locales, copia `apps/native/.env.native.example` a
`apps/native/.env.native`. Un build release se niega a usar URLs `localhost`. En el emulador,
`localhost` es el propio dispositivo: para probar contra el entorno local usa `10.0.2.2` (solo
en debug) o apunta a PRE.

## Versión y número de build

- **Versión** (`versionName` / `CFBundleShortVersionString`): la de `apps/native/package.json`. Sube con el resto en `npm run release -- patch`.
- **Número de build** (`versionCode` / `CFBundleVersion`):
  - En CI, `100 + run_number` de cada workflow.
  - En local, `build-number.json`, que sube con cada release y hay que commitear.

## Configuración única

### Supabase

- **Google:** en *Auth → Providers → Google*, añade a *Client IDs*, separados por comas, el client ID **web** y el **iOS**.
- **Apple:** activa el proveedor Apple y pon `com.rutamigo.app` en *Client IDs*.

### Google Cloud (el proyecto del OAuth de Supabase)

1. *Credentials → OAuth client ID → iOS*, con bundle id `com.rutamigo.app`. Su ID va en la variable `<P>_GOOGLE_IOS_CLIENT_ID`.
2. *Credentials → OAuth client ID → Android*, con paquete `com.rutamigo.app` y la **SHA-1** de:
   - el keystore de subida;
   - *App signing* de Play Console;
   - `~/.android/debug.keystore`, para el APK debug.
3. El client ID **web** es el que ya usa Supabase. Va en `<P>_GOOGLE_WEB_CLIENT_ID`.

### Apple Developer

1. *Identifiers → App IDs*: `com.rutamigo.app` con **Sign in with Apple**.
2. App Store Connect: crea la app con ese bundle id.
3. *Users and Access → Integrations → App Store Connect API*: crea una clave con rol **Admin** y guarda el `.p8`, el Key ID y el Issuer ID.
4. Certificado **Apple Development** fijo para CI, exportado como `.p12` y pasado a base64 (detalle en el README del kit).

### Android: keystore de subida

```bash
keytool -genkeypair -v -keystore rutamigo-upload.jks -alias rutamigo \
  -keyalg RSA -keysize 2048 -validity 10000
base64 -w0 rutamigo-upload.jks      # Windows: certutil -encode, quitando cabecera y saltos
```

Guarda el `.jks` y sus contraseñas en el gestor de contraseñas: **sin él no se pueden publicar
actualizaciones**. En Play Console usa *Play App Signing*.

## GitHub Actions

`android-release.yml` e `ios-release.yml` llaman a los workflows reutilizables del kit
(`uses: nacholn/capacitor-next-native-kit/.github/workflows/<android|ios>.yml@vX.Y.Z`,
`secrets: inherit`). Se lanzan a mano (*Actions → Run workflow*) y piden `env`:

- `pro`, por defecto: el backend de producción, lo que va a las tiendas.
- `pre`: para probar contra PRE.

El tag del `uses:` tiene que ir a la par que la versión del kit en `apps/native/package.json`.

**Variables del repositorio** (`<P>` = `PRE` o `PRO`):

| Variable | Uso |
|---|---|
| `<P>_DOMAIN`, `<P>_SUBDOMAIN_WEB`, `<P>_SUBDOMAIN_SUFFIX`, `<P>_SUPABASE_URL`, `<P>_SUPABASE_ANON_KEY`, `NEXT_PUBLIC_CONTACT_EMAIL` | Ya existen (despliegue web) |
| `<P>_GOOGLE_WEB_CLIENT_ID` | **Nueva**, obligatoria |
| `<P>_GOOGLE_IOS_CLIENT_ID` | **Nueva** |

**Secretos:**

| Secreto | Workflow |
|---|---|
| `ANDROID_KEYSTORE_BASE64`, `ANDROID_KEYSTORE_PASSWORD`, `ANDROID_KEY_ALIAS`, `ANDROID_KEY_PASSWORD` | Android |
| `APPLE_TEAM_ID`, `APP_STORE_CONNECT_KEY_ID`, `APP_STORE_CONNECT_ISSUER_ID`, `APP_STORE_CONNECT_KEY_P8`, `IOS_DEV_CERT_P12_BASE64`, `IOS_DEV_CERT_PASSWORD` | iOS |

`deploy-pre.yml` ignora `apps/native/**`, así que tocar la app no despliega la web. Los
Dockerfiles copian `apps/native/package.json` porque `npm ci` comprueba el lockfile contra
todos los workspaces.

## Problemas conocidos

Los problemas generales (patch o smoke file que falla, SHA-1 de Google, nonce, esquema de iOS,
SPM 504) están en el README del kit. Los propios de Rutamigo:

| Síntoma | Causa / solución |
|---|---|
| `Failed to fetch … from Google Fonts` en `native:web` | `next/font` descarga Plus Jakarta Sans y Unbounded en cada export limpio. Normalmente es un corte de red: vuelve a lanzarlo |
| Una foto no se ve en la app | Usa `ResponsiveImage`/`UserAvatar` o pasa la URL por `apiUrl` |
| Error de export en una página privada nueva con `[param]` | Usa la prop `params`: cámbiala a `useParams()` |
| El login con Google no hace nada en Android | Falta `<P>_GOOGLE_WEB_CLIENT_ID` en el build o el cliente Android con la SHA-1 |

## Fuera de esta fase

- Push nativas (FCM/APNs). La tabla `push_subscriptions` ya admite `android`/`ios`.
- Universal Links / App Links (que los enlaces de los correos abran la app).
- Botón atrás de Android cerrando hojas y diálogos (`@capacitor/app`), y barra de estado según el tema.
- Aviso de actualización obligatoria y subida automática a Play.
