# Sistema de diseño (cómo se usa la marca en la UI)

[BRAND.md](BRAND.md) dice **qué** es la marca. Esta guía dice **cómo** se construye una pantalla
con ella: qué clase de Tailwind usar para cada rol. Se basa en una **auditoría del uso real** de
`apps/web/src` (203 componentes, diciembre de 2026): fija lo que ya funciona y corrige las
incoherencias.

**Stack:** Tailwind CSS v4 configurado en CSS (sin `tailwind.config`). Los tokens viven **solo**
en `packages/ui/src/theme.css` (`:root`, `.dark`, `@theme inline`, `@utility`); las bases y
animaciones de marca en `apps/web/src/app/globals.css`. Utilidades: `cn()` (`clsx` +
`tailwind-merge`) de `@rutamigo/ui` e iconos `lucide-react`. Nombres de color al estilo shadcn/ui
(`primary` / `primary-foreground` / `primary-soft`).

Componentes base: Radix UI sin estilos (`alert-dialog` en `@rutamigo/ui`, `dropdown-menu` en la
web) y `vaul` para las hojas inferiores, siempre pintados con nuestros tokens. Envueltos en
`components/ui/{IconButton,ActionMenu,Sheet,SwipeRow}.tsx`: los componentes de producto usan estos,
no Radix ni vaul directamente. `popover` no hizo falta (el menú cubre ese caso).

## Lo que dice la auditoría

| Hallazgo | Estado | Acción |
|---|---|---|
| Cero hex en componentes; colores siempre por token | Bien | Mantener |
| `bg-muted` (114), `bg-card` (76), `text-muted-foreground` (206): superficies coherentes | Bien | Mantener |
| `Button` (48 px), `inputClass` (48 px), botones icono `size-11` (44 px) | Bien | Mantener; extraer `IconButton` (ver abajo) |
| **Ningún estado `active:`** en toda la web | En curso | Utilidad `press` creada; extenderla a todo lo táctil |
| Seis pesos de letra (`bold` 191, `black` 63, `semibold` 54, `extrabold` 47, `normal` 11, `medium` 3) | Disperso | Reducir a cuatro roles (ver Tipografía) |
| `shadow` genérico (4 usos) junto a `shadow-card` / `shadow-raised` | Disperso | Solo sombras de marca |
| Radios arbitrarios `rounded-[1.75rem]`, `rounded-[2rem]` (hero) | Resuelto en el área privada (escala plana); quedan en la portada pública | Solo la escala |
| Transiciones: solo `transition-colors`, `duration-300` en 3 sitios, ninguna curva | Hecho | Tokens de movimiento (ver Movimiento) |
| El botón icono redondo se repite a mano (`inline-flex size-11 … rounded-full hover:bg-muted`) en chat, cabeceras y tarjetas | Duplicado | Componente `IconButton` en `components/ui` |
| `animate-pulse` para skeletons (20 usos) | Bien | Mantener; un `Skeleton` común |

## Tipografía

Fuentes: **Unbounded** (`font-heading`, h1–h4 por defecto en `globals.css`) y **Plus Jakarta
Sans** (`font-sans`, todo lo demás). La escala es la de Tailwind; cada rol usa un escalón fijo:

| Rol | Clases | Ejemplo |
|---|---|---|
| Portada / display | `font-heading text-4xl sm:text-5xl font-black` | Hero público |
| Título de pantalla | `font-heading text-2xl font-extrabold` | "Mis citas" |
| Título de sección | `font-heading text-lg font-bold` | "Próximas" |
| Título de tarjeta / fila | `text-base font-bold` (Jakarta) | `ListCardShell`, `ListRow` |
| Cifra de actividad (estilo Strava) | `text-xl font-bold tabular` sobre etiqueta `text-xs text-muted-foreground` | `FeedMeetupCard`, `MeetupStatGrid` |
| Cuerpo | `text-base` (16 px, interlineado 1.6) | Descripciones, mensajes |
| Interfaz / secundario | `text-sm font-semibold` o `text-sm text-muted-foreground` | Etiquetas, metadatos |
| Mínimo | `text-xs font-bold` | Hora, contadores, insignias |
| Cifras | `tabular` + peso del rol | Ritmos, distancias, plazas |

Pesos: **400** texto, **600** énfasis suave, **700** etiquetas y botones, **800** títulos de
interfaz. **900** (`font-black`) solo en display con Unbounded. `font-medium` no se usa.
Nunca texto de cuerpo por debajo de `text-sm`; `text-xs` solo para metadatos de una línea.

## Espaciado y medidas

Rejilla de 4 px (escala de Tailwind). Lo que ya se usa es la escala oficial:

| Uso | Valor |
|---|---|
| Dentro de un control (icono + texto) | `gap-1.5` / `gap-2` |
| Entre elementos de una tarjeta o fila | `gap-2` / `gap-3` |
| Entre tarjetas de una lista | `gap-2` (`ListGrid`, `FeedList`) |
| Entre bloques de una ficha | `space-y-2 sm:space-y-3` (paneles sobre el gris de página) |
| Entre secciones de la home | `space-y-5` (feed) · `space-y-3` (rail) |
| Relleno de tarjeta | `p-2.5` (lista) · `p-4`/`p-5` (panel de ficha, diálogo) |
| Margen lateral de página | `container-page` (16 px móvil, 24 px desde `sm`) |
| Altura de control | `h-11` botones y campos · `size-11` botón icono · área táctil nunca menor de 44 px (un botón visual de 36 px amplía su zona con `before:-inset-1`) |
| Ancho de lectura | `max-w-2xl` formularios y fichas · `max-w-3xl` hilos de chat · `container-page` listados |

Alturas del shell: siempre las utilidades (`top-header`, `h-subheader`, `pb-shell-bottom`,
`bottom-nav-offset`…) de [FEATURE_APP_SHELL.md](../features/FEATURE_APP_SHELL.md). Nunca píxeles
fijos.

## Radios y elevación

**Dirección (dic. 2026): plana y densa, al estilo Strava.** Superficies blancas con borde fino
sobre un fondo gris de página (`bg-surface-page`, solo en el área privada), radios pequeños y
casi sin sombra. La elevación la da el borde, no la sombra.

`--radius` = 8 px. Escala explícita: `rounded-sm` 4 · `rounded-md` 6 · `rounded-lg` 8 ·
`rounded-xl` 12 · `rounded-2xl` 16 · `rounded-full`.

| Superficie | Radio | Sombra |
|---|---|---|
| Chips, insignias, avatares, píldoras de reacción | `rounded-full` | — |
| Botones y campos | `rounded-lg` (`h-11`) | — |
| Tarjetas de lista, paneles, estados vacíos | `rounded-lg` + `border border-border` | — |
| Paneles de ficha y tarjetas del feed en móvil | sin radio, a sangre (`-mx-4 border-y`), `sm:rounded-lg sm:border-x` | — |
| Hojas, popovers, menús | `rounded-xl` (hoja: `rounded-t-xl`) | `shadow-raised` (popover, menú, botón flotante) |
| Burbujas de chat | `rounded-2xl` (16 px), lado del remitente `-sm` donde une | — (ver [CHAT_UX.md](CHAT_UX.md)) |
| Ítems de menú | `rounded-md` | — |
| Momento de marca (portada pública) | según diseño | `shadow-glow` (máx. uno por pantalla) |

`shadow-card` es ya solo un filo de 1 px: no lo uses para separar superficies, usa el borde. La
portada pública (`components/home`) conserva sus radios propios.

## Superficies y color funcional

| Capa | Token | Uso |
|---|---|---|
| Fondo de app | `bg-background` (Paper / Ink) | Pantallas |
| Superficie | `bg-card` | Tarjetas, barras, hojas, composer |
| Hundido | `bg-muted` | Campos de búsqueda, chips inactivos, separadores de día, skeletons |
| Tinte | `bg-*-soft` | Destacar sin gritar: cita a la que voy, mensajes no leídos, avisos |
| Velo | `bg-scrim/60` (hojas, diálogos) · `bg-scrim/95` (visor de fotos) | Hoy hay también `/40` y `/70`: unificar en estos dos |

- **Primary** (Coral 600) = la acción principal y lo "mío". **Sun** (`bg-sun text-ink`) = acción
  estrella o de envío (enviar mensaje, "ir abajo"). **Secondary** (Grape) = enlaces secundarios,
  citas de respuesta, foco.
- **Degradado** `bg-gradient-route`: solo en momentos de marca (portada, cabecera de perfil,
  celebración). Nunca en botones pequeños, campos ni fondos de lectura.
- **Color de deporte**: como franja, chip (`SportBadge`), icono o tinte `-soft`. Nunca un fondo
  entero vivo detrás de texto.
- Estados: `success`, `warning`, `destructive` con sus `-soft` para avisos y banners.

## Estados de un control

Todo lo que se pulsa tiene los cinco estados:

| Estado | Regla |
|---|---|
| Reposo | Según variante |
| Hover (solo puntero fino) | `hover:bg-muted` (neutros) · `hover:bg-primary/90` (primario). Solo decoración extra: nada se descubre con hover |
| **Pulsado** | Utilidad **`press`** (escala 0,97 con duración `fast`; ya en `Button`, `ListCardAction`, `ConversationRow` y reacciones); `active:bg-muted` en filas densas |
| Foco | Anillo global de `globals.css` (`ring-2 ring-ring ring-offset-2`); no sobrescribirlo salvo `ring-inset` dentro de listas |
| Deshabilitado | `disabled:opacity-50 disabled:pointer-events-none` |
| Cargando | `Button loading` (spinner + `aria-busy`), mantiene el ancho |
| Seleccionado | `aria-pressed` / `aria-current` + relleno (`bg-primary text-primary-foreground` o `bg-secondary-soft`) |

## Iconografía

- `lucide-react`, trazo por defecto (2; `stroke-[2.5]` para el activo de la barra de pestañas).
- Tamaños: `size-4` en texto pequeño, `size-5` en botones y filas (por defecto), `size-6` en
  cabeceras, `size-8` en miniaturas de tarjeta.
- Siempre `aria-hidden="true"` en el icono; si el botón es solo icono, `aria-label` en el botón.

## Movimiento

Animaciones de marca: `ra-draw`, `ra-float`, `ra-breathe`, `ra-rise` (`globals.css`); de chat:
`ra-bubble-in` y `ra-flash`. Tokens de interfaz (Material 3 adaptado), **ya en `theme.css`**, con
utilidades `duration-fast|base|slow` y `ease-standard|emphasized-out|emphasized-in`:

| Token | Valor | Uso |
|---|---|---|
| `--ra-dur-fast` | 120 ms | Pulsado, hover, cambio de color, aparición de un icono |
| `--ra-dur-base` | 220 ms | Popover, menú, chips, toasts, burbuja nueva |
| `--ra-dur-slow` | 320 ms | Hoja inferior, cambio de pantalla, panel lateral |
| `--ra-ease-standard` | `cubic-bezier(0.2, 0, 0, 1)` | Casi todo |
| `--ra-ease-emphasized-out` | `cubic-bezier(0.05, 0.7, 0.1, 1)` | Entradas (hoja que sube, pantalla que entra) |
| `--ra-ease-emphasized-in` | `cubic-bezier(0.3, 0, 0.8, 0.15)` | Salidas (más rápidas que las entradas) |

Reglas:

- Se anima **transform y opacity**; nunca alto, ancho ni márgenes.
- Las salidas duran ~⅔ de la entrada.
- **Navegación con dirección**: entrar en un detalle desliza desde la derecha (`ra-slide-in`,
  ya en el chat móvil); cambiar de pestaña, fundido sin desplazamiento.
- View Transitions API y elementos compartidos (avatar de la lista → cabecera): **aplazado**. Con el
  router de Next 15 no hay una promesa fiable de "pantalla nueva pintada" para
  `document.startViewTransition`; se retomará cuando React/Next den soporte estable.
- Listas: la entrada escalonada `ra-rise` solo en la primera carga, nunca al paginar.
- `prefers-reduced-motion`: ya se anulan todas las animaciones en `globals.css`; no añadir
  excepciones.

## Modo oscuro

Preferencia del usuario `light | dark | system` (por defecto **system**, sigue al dispositivo).
Detalle completo en [FEATURE_THEME.md](../features/FEATURE_THEME.md).

- **Cómo se aplica:** la clase `.dark` en `<html>` cambia los tokens semánticos (bloque `.dark`
  de `theme.css`) y activa la variante `dark:`. También fija `color-scheme` (controles nativos,
  scrollbars, autofill).
- **Antes de pintar:** un script en línea en el `<head>` del layout de idioma
  (`THEME_INIT_SCRIPT`, `lib/theme.ts`) lee la cookie `ra_theme`, después el espejo en
  localStorage y, si es `system`, `prefers-color-scheme`. No hay parpadeo claro → oscuro.
  `<html>` lleva `suppressHydrationWarning` porque el script le añade la clase antes de hidratar.
- **Estado en React:** `ThemeContext` (`useTheme()` → `{ mode, resolved, setMode }`), montado en
  `Providers`. `setMode` escribe la cookie (1 año, `Path=/`, `SameSite=Lax`) y localStorage y, en
  `system`, escucha los cambios del dispositivo. El selector listo es
  `components/settings/ThemeSelector.tsx`.
- **Color de la barra del navegador:** `themeColor` del viewport por media query (Paper en claro,
  Ink en oscuro); con una elección forzada, `ThemeContext` reescribe las `<meta name="theme-color">`.
- **Sombras:** `shadow-card`, `shadow-raised` y `shadow-glow` leen `--ra-shadow-*`; `.dark` las
  cambia por negro más denso (la sombra Ink no se ve sobre Ink).

Reglas para que una pantalla funcione en los dos modos:

| En vez de | Usa |
|---|---|
| `bg-white`, `bg-paper` (superficie) | `bg-card`, `bg-background`, `bg-surface-page` |
| `text-ink`, `text-black` (texto) | `text-foreground`, `text-card-foreground` |
| `bg-ink text-paper` como estado activo | `bg-foreground text-background` |
| `border-ink` | `border-foreground` |
| `gray-*`, `blue-*`… | Nunca (siempre tokens) |

Excepciones válidas (no cambian con el modo): `bg-sun text-ink` (Sun siempre con Ink), las
insignias `SportBadge variant="solid"` (color de deporte con Ink), el texto `text-paper` sobre
`bg-gradient-route`, y los **bloques Ink intencionados** (hero, cifras, cómo funciona y deportes
de la portada, `SiteHeader`, pie, aside de login, cabeceras públicas, círculo Ink del `LogoMark`).
Los bloques Ink que viven **dentro** de una página (CTA públicas, «Tu mes» de rankings, CTA de
noticias) pasan a `dark:bg-card dark:ring-1 dark:ring-border` para no fundirse con el fondo.

## Preparado para Capacitor

La web ya se empaqueta con Capacitor (WebView de iOS y Android): ver
[FEATURE_NATIVE_APPS.md](../deployment/FEATURE_NATIVE_APPS.md). Reglas:

- **Áreas seguras**: `env(safe-area-inset-*)` en cabecera, barra de pestañas, composer y hojas
  (`pb-safe`, `--ra-safe-bottom`) para la PWA. En la app nativa el WebView ya queda entre las
  barras del sistema (sin `viewport-fit=cover`; en iOS lo coloca el `SceneDelegate.swift`), así
  que no hace falta el inset superior.
- **Nada de `100vh`**: usar `dvh` o el layout del shell. El teclado ya se detecta con
  `useVirtualKeyboard` (`html.ra-keyboard-open`); en nativo pone la misma clase
  `@capacitor/keyboard` (`lib/native/native-keyboard.ts`).
- **Nada solo con hover**: todo lo que aparece al pasar el ratón tiene que estar visible o en un
  menú en táctil.
- **Atrás de Android**: cierra primero la hoja, el diálogo o el menú abierto y luego navega.
  Hojas y diálogos deben exponer un cierre que el botón atrás pueda llamar.
- **Háptica**: `haptic('light' | 'medium' | 'success')` (`lib/haptics.ts`) usa `@capacitor/haptics`
  en nativo (`NativeBridge`) y `navigator.vibrate` en web (si existe). Solo en: enviar, reaccionar, pulsación
  larga, completar una acción importante.
- **Sin selección accidental**: `select-none` y `-webkit-touch-callout: none` en elementos con
  pulsación larga (burbujas, filas); el texto del mensaje se copia desde el menú.
- **Barra de estado** del color del fondo (Paper / Ink) en claro y oscuro.
- Enlaces externos y `target="_blank"` se abren en el navegador del sistema (`NativeBridge`); no
  depender de pestañas nuevas.
- **Fotos subidas** siempre con `ResponsiveImage`/`UserAvatar` (o `apiUrl`): en la app `/uploads`
  apunta a la web.

## Tokens

Ya añadidos: movimiento (`--ra-dur-*`, `--ra-ease-*`), utilidad `press` y `--chat-*`
([CHAT_UX.md](CHAT_UX.md#tokens-del-chat)).

Pendientes:

| Token | Para qué |
|---|---|
| `--ra-safe-top` y `pt-safe` | Cabecera bajo la barra de estado en nativo |

Se añaden en la tarea de rediseño que los use, con sus tests de contraste cuando haya texto.
