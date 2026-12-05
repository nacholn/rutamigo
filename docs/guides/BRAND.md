# Imagen corporativa de Rutamigo

**Rutamigo** = **ruta + amigo**: salir a correr, al monte o a caminar *con gente*. La marca es
**cálida, viva y cercana**: el grupo, la quedada y el camino compartido por delante de la marca
personal o la competición. Dominio: **rutamigo.com**.

## Símbolo: "la r de ruta"

- La **«r» minúscula** de rutamigo dibujada como una ruta de **dos carriles paralelos**: dos
  amigos que van a la par, uno blanco (por fuera) y otro Ink (por dentro), con aire entre ellos.
- La ruta sube y gira hacia una **meta Sun** (amarillo con núcleo Ink).
- Todo va dentro de un squircle con el **degradado atardecer** (Sun → Coral → Berry → Grape).
- Geometría (viewBox 512, rediseño 2026-12 «B equilibrada»): carriles de grosor 67.5 con extremos
  redondos, separados 104.5 entre ejes (hueco de degradado de 37); la «r» ocupa ~77 % del squircle.
  Meta en (390.2, 192.2) con r = 60.8 (núcleo Ink r = 21.3), **equidistante** de los extremos de
  ambos carriles (mismo hueco al blanco y al Ink). Los trazados viven en `LOGO_LANES` (`@rutamigo/ui`).

| Archivo | Uso |
|---|---|
| `brand/icon.svg` | Símbolo principal (app, favicon, avatar de redes) |
| `brand/maskable.svg` | Versión a sangre para iconos PWA y Apple (símbolo al 75 %) |
| `brand/icon-mono.svg` | Símbolo monocromo (`currentColor`): sellos, marcas de agua |
| `brand/logo.svg` / `logo-dark.svg` | Símbolo + logotipo, para fondo claro y oscuro |
| `brand/wordmark.svg` | Solo el logotipo |

- En React: `<Logo />` y `<LogoMark />` de `@rutamigo/ui`, con la misma geometría que
  `icon.svg`. Si se cambia una, hay que cambiar la otra.
- Los PNG (favicons, PWA, Apple) se generan con `npm run generate-icons` a partir de `/brand`.
- El logotipo es **"rutamigo" en minúsculas**, en Unbounded ExtraBold con tracking negativo. En
  los SVG va como `<text>`; para imprenta conviene convertirlo a trazos en un editor vectorial.
- Espacio de respeto: ½ del alto del símbolo alrededor. Tamaño mínimo del símbolo: 20 px.

## Color

Paleta cálida y viva, pensada para la amistad:

| Nombre | Hex | Token | Papel |
|---|---|---|---|
| **Sun** | `#FFC93C` | `sun` | Acento: CTA, meta, selección. **Siempre con texto Ink** |
| **Coral** | `#FF5A4E` | `coral` | Calidez. Centro del degradado |
| **Berry** | `#FF3D8B` | `berry` | Final del degradado, brillos (`shadow-glow`) |
| **Grape** | `#6C3CF0` | `grape` | Color `secondary`, contrapunto frío |
| **Ink** | `#1B1035` | `ink` | Ciruela muy oscuro: texto y fondos oscuros (hero, pie, modo oscuro) |
| **Paper** | `#FFF9F4` | `paper` | Fondo claro cálido |
| **Mint** | `#3DDCB0` | `mint` | Acento decorativo (naturaleza, brillos). Nunca texto; no sustituye al color de Trail |

- **Degradado atardecer** (`--gradient-route`): Sun → Coral → Berry → Grape, a 120° (paradas
  0 / 38 / 70 / 100 %). Es el del símbolo. Utilidad `bg-gradient-route`.
- **Texto con degradado** (`--gradient-route-text`, utilidad `text-gradient-route`): se queda en
  Sun → Coral → Berry, porque Grape no se lee sobre Ink (portada, modo oscuro).
- **Accesibilidad** (WCAG AA, ≥ 4,5:1):
  - `primary` = Coral 600 (`#D2352B`), 4,9:1 con texto blanco. Coral puro solo para decoración.
  - `secondary` = Grape, 5,9:1 con texto blanco.
  - `accent` = Sun con texto Ink, 11,7:1. **Nunca texto blanco sobre Sun.**
  - En modo oscuro: `primary` `#FF7A6E` y `secondary` `#A98BFF`, ambos con texto Ink; `ring` = Sun.

### Color por deporte

Cada cita y cada grupo lleva el color de su deporte. Tokens: `--sport-*`, `-strong` (texto
sobre claro) y `-soft` (fondo).

| Deporte | Vivo | Texto | Fondo |
|---|---|---|---|
| Running | `#FF4A1C` | `#C2300A` | `#FFE7DF` |
| Trail | `#19C37D` | `#0E7A4C` | `#DCF7EA` |
| Trekking | `#1E9BFF` | `#0B63B5` | `#DFF0FF` |
| Ciclismo | `#FF9F0A` | `#A35400` | `#FFF0D6` |

Componente: `<SportBadge sport="trail">Trail</SportBadge>` (`variant="solid"` sobre fondos oscuros
o fotos).

## Tipografía

- **Unbounded** (700–900): titulares y logotipo. Ancha, redonda y con mucha presencia.
  Tracking `-0.025em`.
- **Plus Jakarta Sans** (400–800): textos e interfaz.
- Las dos van en el repo (woff2 variable, subset latin) en `apps/{web,webadmin}/src/fonts/` y se
  cargan con `next/font/local` en las variables `--font-unbounded` y `--font-jakarta`; se usan con
  las clases `font-heading` y `font-sans`. No uses `next/font/google`: descarga en cada build y ha
  roto builds de Docker cuando Google devolvió URLs que Next no sabe leer.
- Para cifras (ritmos, distancias, plazas) se usa la utilidad `tabular`.

## Tono

- Directo, en tuteo y con verbos de acción: *"Sal a la ruta"*, *"Apúntate"*, *"¿La próxima?"*.
- Celebra ir juntos: el grupo, la quedada, el "¿te vienes?". Nunca la competición agresiva.
- Mensajes cortos: se leen en el móvil, al aire libre.

## Movimiento

- `ra-draw`: la ruta se dibuja sola.
- `ra-float`: las tarjetas flotan.
- `ra-breathe`: los brillos de fondo respiran.
- `ra-rise`: entrada escalonada.
- Todo se desactiva con `prefers-reduced-motion`.

## Maquetación y capas

- Alturas del shell como variables (`--ra-header-h`, `--ra-subheader-h`, `--ra-bottom-nav-h` con
  `env(safe-area-inset-bottom)`, `--ra-subfooter-h`) y utilidades `h-header`, `top-sticky`,
  `bottom-nav-offset`, `pb-shell-bottom`. Nunca píxeles mágicos.
- Escala de capas: `z-subheader` < `z-header` < `z-subfooter` < `z-nav` < `z-overlay` <
  `z-dialog` < `z-toast`. Los diálogos siempre por encima de la barra de pestañas.
- Detalle en `docs/features/FEATURE_APP_SHELL.md`.

### Área privada: plana y densa (dic. 2026)

La app privada sigue a Strava: fondo de página gris cálido (`--surface-page`), superficies
blancas con borde fino, radios pequeños (cards 8 px, burbujas 16 px), casi sin sombras y listas
densas. La home es un feed de actividad (citas) con cifras grandes. La paleta no cambia: Coral
sigue siendo la acción, Sun el botón de enviar. La portada pública conserva su tono expresivo
(radios grandes, `shadow-glow`). Reglas concretas en [DESIGN_SYSTEM.md](DESIGN_SYSTEM.md#radios-y-elevación).

## Cómo se aplica

Uso en la interfaz (escalas, estados, movimiento, patrones y chat): [DESIGN_SYSTEM.md](DESIGN_SYSTEM.md),
[UI_PATTERNS.md](UI_PATTERNS.md), [UX_PRINCIPLES.md](UX_PRINCIPLES.md) y [CHAT_UX.md](CHAT_UX.md).

## Dónde se toca

- **Solo** en `packages/ui/src/theme.css`, que contiene los tokens HSL/hex, el modo oscuro
  (`.dark`), los radios, las sombras (`shadow-glow`, `shadow-raised`) y las fuentes.
- Los componentes usan nombres de token (`bg-primary`, `text-sport-trail-strong`,
  `bg-sun`…) y nunca hex.
