# Patrones de interfaz

Piezas reutilizables de la web y de la futura app (Capacitor). Cada patrón dice **cuándo** se usa,
su **anatomía**, las **reglas** y **qué componente** lo implementa (o "pendiente"). Clases, tokens
y movimiento en [DESIGN_SYSTEM.md](DESIGN_SYSTEM.md); principios y referentes en
[UX_PRINCIPLES.md](UX_PRINCIPLES.md). El chat tiene su propia guía: [CHAT_UX.md](CHAT_UX.md).

Regla general: **antes de crear un componente, busca aquí**. Si el patrón existe, se amplía con un
slot o una prop; no se duplica.

## Navegación

### Barra de pestañas (móvil) · `components/layout/BottomTabBar.tsx`
Referente: Strava, Instagram · HIG *Tab bars* · M3 *Navigation bar*.
- **Inicio · Explorar · (+) · Grupos · Tú**: cinco columnas iguales, icono (24 px) + etiqueta
  (11 px) siempre visibles; el activo solo con color `text-primary` e icono más grueso, sin
  píldora de fondo (Strava). Barra `bg-card` sólida, 56 px + zona segura.
- El **(+)** central no es un destino: botón redondo elevado `bg-gradient-route` que abre la hoja
  **Crear** (`CreateSheet`: nueva cita, nueva ruta, proponer grupo). `aria-haspopup="dialog"`.
- **Tú** muestra el avatar del usuario (`NavAvatar`), con `ring-2 ring-primary` si está activa.
- Contadores con `NavBadge` (solicitudes en Tú). Chat y notificaciones van en la cabecera.
- Se oculta con el teclado abierto y dentro del chat (`useImmersiveShell`).
- Tocar la pestaña activa **sube al principio** de la lista (patrón iOS). Pendiente.
- Desde `lg`, la navegación pasa a la cabecera: enlaces planos con subrayado `border-primary` en
  el activo (no píldora) y un botón "Crear" con el degradado. Cabecera `bg-card` de 56 px.
- Detalle en [FEATURE_APP_SHELL.md](../features/FEATURE_APP_SHELL.md).

### Cabecera y subcabecera · `PrivateHeader`, `PageSubheader`, `DetailSubheader`
- Cabecera: marca (izquierda) y accesos globales a la derecha: **Chat** (con contador) y
  **Notificaciones**. En la pestaña Tú (`/private/profile`) pasan a **(+)** y **Ajustes** (rueda),
  como el perfil de Strava. Subcabecera de detalle: atrás (`BackButton`), título en una
  línea y como máximo dos acciones icono; el resto en un menú "…".
- Al hacer scroll, la subcabecera se queda fija (`top-sticky`) sobre un fondo `bg-card` sólido.
- Atrás: vuelve al historial; sin historial, al padre lógico (lista).

### Pestañas de página · `components/ui/Tabs.tsx`
Referente: Strava (perfil, actividades) · M3 *Tabs*.
- Un componente para todas las pestañas en la URL (`?tab=x`): Contactos, Grupos, Citas, Rutas,
  Miembros y Participantes. Cada pestaña es un `Link` con `replace`, `scroll={false}` y
  `aria-current="page"` en la activa; `badge` (con `NavBadge`) para novedades, `count` para totales.
- `variant="underline"` (por defecto, pestañas de nivel de página): fila a todo el ancho con
  borde inferior `border-border`, activa `text-foreground` con subrayado de 3 px `border-primary`,
  inactivas `text-muted-foreground`, icono opcional encima de la etiqueta, 44 px mínimo y scroll
  horizontal si no caben.
- `variant="pill"`: control segmentado dentro de una tarjeta (activa `bg-foreground text-background`).
- No se vuelve a copiar el patrón a mano: si falta algo, una prop nueva aquí.

### Menús
Referente: Linear, menús contextuales de iOS.
- **Escritorio** (puntero fino): popover anclado al botón (Radix `dropdown-menu`).
- **Móvil**: hoja inferior (`vaul`) con las mismas opciones, ítems de 48 px, destructivas al
  final en `text-destructive` y separadas.
- Un solo componente `ActionMenu` (`components/ui`) que decide por `(pointer: coarse)`. Ya lo usan
  el menú del mensaje, el de silencio de `ThreadHeader` y el de cada fila de la lista de chats.

## Listados

### Tarjeta de lista · `components/ui/ListCardShell.tsx` + `ListGrid`
Referente: Airbnb (foto protagonista), Strava (caras).
- **La** tarjeta de las listas privadas de citas, grupos y rutas: miniatura de 80 px, línea de
  meta, título de una línea (`text-base font-bold`), subtítulo apagado y acción opcional (36 px
  visibles, 44 px de área). `rounded-lg`, borde, sin sombra; 80 px de alto.
- `ListGrid` decide las columnas por **el ancho de su contenedor** (`@container`: 1 → 2 desde
  42 rem → 3 desde 56 rem), así una lista sirve a página completa y en el rail de la home.
- No se bifurca: si falta algo, se añade un slot.
- Mejoras pendientes: estado pulsado (`active:scale-[0.98]`), miniatura con foto real cuando la
  haya, transición compartida de la foto al detalle.

### Fila densa (estilo lista de chats o ajustes)
Referente: WhatsApp, Ajustes de iOS · HIG *Lists*.
- Para listas largas y homogéneas (conversaciones, notificaciones, miembros, ajustes): avatar
  40–56 px, dos líneas, metadato a la derecha, separador fino que empieza tras el avatar.
- Sin borde ni tarjeta por fila: la lista entera es una superficie `bg-card`.
- Pulsado: `active:bg-muted`.
- `components/ui/ListRow.tsx` ✅: avatar redondo de 44 px, nombre, meta y subtítulo en una línea,
  acción a la derecha fuera del enlace; ~64 px de alto (fila de atleta de Strava). Lo usa
  `UserListCard` (todas las listas de personas). `ConversationRow` sigue con la suya (gestos).

### Acciones al deslizar
Referente: WhatsApp, Mail de iOS.
- Solo en filas densas, solo atajos de acciones que **también** están en el menú (silenciar,
  marcar leído, salir). Máximo dos por lado; la destructiva con confirmación o deshacer.
- Pendiente: componente `SwipeRow` (pointer events, umbral 30 % del ancho, háptica al cruzarlo).

### Carga, vacío, error
- **Cargando**: skeleton con la forma real (`animate-pulse` sobre `bg-muted`, radios iguales al
  contenido). Ejemplos: `GroupPageSkeleton`, estados de `MeetupStates`. Pendiente un `Skeleton`
  común.
- **Vacío**: icono o ilustración de marca + una frase + **una acción** ("Explorar grupos").
- **Error**: motivo en lenguaje humano + "Reintentar" (`ListGrid` ya lo hace al paginar).
- **Paginación**: scroll infinito con `useInView` + botón "Cargar más" de respaldo
  (`usePagedList` + `ListGrid`). Nunca números de página en móvil.
- **Actualizar**: al recuperar el foco y al reconectar (ya se hace en chat y contadores).
  Pull-to-refresh: solo en la app nativa, pendiente.

## Home: feed social · `app/[locale]/private/page.tsx`

- Una columna (`max-w-2xl`): fila compacta de saludo (avatar 36 px + "Hola, Ana"), banner fino de
  no leídas si las hay, pestañas underline **Siguiendo · Cerca de ti · Mis citas** y el feed
  infinito. Desde `lg`, rail de descubrimiento a la derecha (grupos, rutas, ranking, novedades) en
  paneles `card`; en móvil no existe.
- Cada elemento es una **tarjeta de actividad** (abajo) o una de sus variantes: cita próxima
  (`FeedMeetupCard`), fotos (`FeedPhotosCard`, rejilla 2×2 con "+N"), unión a grupo
  (`FeedGroupJoinCard`) y asistencia (`ActivityCard` con actor). `FeedItemCard` elige por `type`.
- Separadas 8 px (`space-y-2`), a sangre en móvil (`-mx-4 border-y`), tarjeta con borde desde `sm`.
  Vacío / error en `FeedPanel` (una acción por pestaña); carga en `FeedSkeleton`.

### Tarjeta de actividad · `components/feed/` (`FeedCard`, `ActivityCard`, `FeedMeetupCard`)
Referente: actividad de Strava, pero social.
- **Cabecera**: avatar (actor, grupo con iniciales del color del deporte o `SportGlyph`, el icono
  del deporte sobre su tinte) + nombre en negrita + "hace 2 h" / fecha · municipio; a la derecha el
  estado (`MyStatusChip`) o el icono del deporte.
- **Título** `text-lg font-bold` enlazado al detalle.
- **Cifras** (`FeedStats`): cifra grande `text-xl font-bold tabular` sobre etiqueta `text-xs`;
  distancia · desnivel · ritmo (próximas) o distancia · desnivel · tiempo (pasadas). Solo las que
  hay.
- **Enlaces externos** (`components/meetups/ExternalLinks`): chips redondos con icono; la etiqueta
  sale del dominio (strava.com → Strava, wikiloc.com → Wikiloc, si no "Ruta externa" / "Enlace
  externo"); solo `http(s)`; nueva pestaña con `noopener`. Los usa también el detalle de cita
  (`size="md"`).
- **Personas**: `AvatarStack` (2–3 caras con `ring-card` + "+N") y una frase ("Ana, Luis y 3
  amigos más van" · "6 personas").
- **Fotos**: tira de 4 miniaturas cuadradas (actividad) o rejilla 2×2 (tarjeta de fotos), "+N"
  sobre `bg-scrim/60`.
- **Pie**: plazas `12/20` (`tabular`) y la acción: **Me apunto** (`buttonClass('sun')`, enlace al
  detalle) o "Ver cita".

## Perfil (estilo Strava) · `components/profile/ProfileView.tsx`

- **Cabecera** en un panel a sangre: avatar de 88 px a la izquierda; a la derecha nombre
  (`font-heading text-2xl font-bold`), municipio y fila de `SportBadge`. Debajo, contadores
  "12 amigos · 3 grupos · 40 citas" (`text-sm font-bold tabular`, cada uno con 44 px de alto) y la
  bio. Acciones a todo el ancho en dos columnas iguales: **Editar perfil** · **Compartir perfil**
  (tuyo) o la acción de la relación (otros; "Amigos ✓" · "Mensaje" si sois amigos). El resto
  (quitar amigo, bloquear) en el menú ⋯ de la esquina (`ActionMenu`). Sin subfooter.
- **Pestañas** underline con icono encima: Resumen · Actividad · Grupos · Rutas (Grupos y Rutas
  solo en el tuyo).
- **Progreso**: chips de deporte (`rounded-full`, el elegido `bg-foreground text-background`),
  rango de la semana, tres cifras y una gráfica de línea SVG propia (ver
  [FEATURE_PROFILE.md](../features/FEATURE_PROFILE.md#web)): colores solo con clases de token
  (`stroke-primary`, `fill-primary`, `stroke-border`, `fill-muted-foreground`), así funciona en
  oscuro; se toca para elegir semana; tabla `sr-only` para lectores.
- **Privado**: tarjeta con candado (`PrivateNotice`) y la acción que lo abre.

## Fichas de detalle

Referente: Luma y Meetup (cita), Komoot y AllTrails (ruta), Strava (actividad).
- **Paneles a sangre** (Strava): cada bloque es un panel blanco `-mx-4 border-y` en móvil
  (`sm:rounded-lg sm:border-x` desde `sm`) separado 8 px del siguiente sobre el gris de página
  (`space-y-2 sm:space-y-3`). Títulos de sección `text-base font-bold`.
- La fila de datos (`MeetupStatGrid`, `RouteStatGrid`) es **un solo panel** con cifras grandes
  sin caja por dato.
- Orden: imagen o mapa → título y deporte → **fila de datos** (cuándo, dónde, distancia, ritmo,
  plazas) con iconos y `tabular` → personas (pila de avatares + "y 12 más") → descripción →
  secundario.
- **Una acción principal fija abajo** en el subfooter (`PageSubfooter`): Apuntarme, Unirme,
  Chat. El resto en la subcabecera o en el menú.
- El color del deporte aparece en la franja, el chip y el mapa; no tiñe toda la página.

## Hojas, diálogos y popovers

| Necesito… | Uso | Componente |
|---|---|---|
| Elegir entre opciones o filtrar (móvil) | Hoja inferior arrastrable | `Modal` hoy (hoja en móvil, tarjeta desde `sm`); pasará a `vaul` |
| Confirmar algo destructivo o irreversible | Diálogo centrado | `ConfirmDialog` (`@rutamigo/ui`, Radix) |
| Informar sin decidir | Diálogo | `InfoDialog` |
| Acciones sobre un elemento | Menú (popover / hoja) | `ActionMenu` (pendiente) |
| Decir que algo salió bien o mal | Toast | `toast` (sonner, `@rutamigo/ui`) |

Reglas de hoja inferior: asa visible, se cierra arrastrando hacia abajo, tocando el velo, con
Escape y con el atrás de Android; foco atrapado y devuelto al cerrar (ya en `Modal`); altura máx.
`90dvh`; botón de acción fijo abajo con `pb-safe`.

Confirmar solo lo irreversible. Para lo reversible (salir de un grupo, borrar un borrador): hacerlo
al momento y ofrecer **Deshacer** en el toast (sonner admite `action`).

## Formularios y edición

Referente: Stripe, Ajustes de iOS · HIG y M3 *Text fields* · WCAG 3.3.
Componentes: `Field`, `TextInput`, `TextArea`, `PasswordInput`, `Button` (`components/ui/form.tsx`).

- Etiqueta siempre visible encima (nunca solo placeholder); ayuda debajo; error debajo en
  `text-destructive` con `role="alert"` (ya en `Field`).
- Validar **al salir del campo** y al enviar; no mientras se escribe la primera vez.
- Teclado adecuado: `inputMode`, `type="email"`, `autoComplete`, `enterKeyHint`.
- Formularios largos: secciones con título, un campo por fila en móvil, botón **Guardar fijo
  abajo** (subfooter) y desactivado solo mientras se guarda, no por "no hay cambios".
- Salir con cambios sin guardar: aviso (`useUnsavedChanges` / `UnsavedChangesContext`).
- Tras guardar: toast breve y volver a la ficha; nunca recargar la página.
- Editar en el sitio (un solo campo, como el título): permitido en fichas propias, con Guardar /
  Cancelar visibles y Escape para cancelar.
- Selectores (municipio, deporte, nivel, fecha): en hoja inferior con búsqueda si hay más de 7
  opciones; chips si hay 7 o menos.

## Filtros y chips · `FilterPanel`, `useUrlFilters`

Referente: Airbnb.
- Filtros rápidos como chips horizontales desplazables (`rounded-full`, seleccionado relleno).
- Filtros completos en hoja inferior con "Ver N resultados" fijo abajo y "Borrar".
- El estado vive en la URL (`useUrlFilters`), así se comparte y sobrevive al atrás.
- Contador de filtros activos sobre el botón de filtros.

## Feedback y notificaciones

- Toast (sonner): abajo en móvil por encima de la barra de pestañas (`z-toast`), 4 s, una línea,
  acción opcional. No para errores de formulario (van en el campo).
- Banners persistentes (`bg-warning-soft`, `bg-destructive-soft`): estados que no se van solos
  (sin conexión, cita cancelada, chat de solo lectura).
- Insignias y contadores: `rounded-full` `text-xs font-extrabold tabular`, `99+` como máximo.

## Personas

- `UserAvatar`: iniciales con color del deporte si no hay foto. Tamaños: 32 (burbuja), 40
  (cabecera, fila de miembros), 48–56 (lista de chats), 96 (perfil).
- Pila de avatares para asistentes: `AvatarStack` (`components/people`), 2–5 caras de 28 px
  solapadas con `ring-2 ring-card` + "+N".
- Presencia: punto `bg-success` en la esquina del avatar (ya en cabecera del chat).

## Imágenes

- `ResponsiveImage` (WebP en varios tamaños, `FEATURE_IMAGES.md`) siempre; reservar el hueco
  con `aspect-*` para que nada salte al cargar.
- Visor a pantalla completa: `Lightbox` (`components/images`), fondo `bg-scrim/95`, cerrar
  deslizando hacia abajo (pendiente) y con Escape.
- Subida: `PhotoUploader`; previsualización inmediata y progreso.

## Transiciones entre pantallas

| Navegación | Movimiento |
|---|---|
| Lista → detalle | Entra desde la derecha (`slow`, `emphasized-out`); avatar o foto compartidos si aporta |
| Detalle → atrás | Sale hacia la derecha (más rápida) |
| Cambio de pestaña | Fundido corto (`base`), sin desplazamiento |
| Abrir hoja / diálogo | Sube desde abajo / escala 0,96 → 1 con fundido |
| Elemento nuevo en lista (mensaje, notificación) | Aparece con fundido + 8 px hacia arriba (`base`) |
| Elemento borrado | Se pliega con fundido (`fast`) |

Implementación y tokens en [DESIGN_SYSTEM.md](DESIGN_SYSTEM.md#movimiento).

## Componentes nuevos que salen de esta guía

| Componente | Dónde | Sustituye a | Estado |
|---|---|---|---|
| `IconButton` (+ `iconButtonClass`) | `components/ui` | Botones icono `size-11` repetidos a mano | ✅ En el chat; extender al resto |
| `ActionMenu` | `components/ui` (Radix `dropdown-menu` + `Sheet`) | `MessageMenu` (borrado), menú de silencio de `ThreadHeader`, menú de fila | ✅ |
| `Sheet` | `components/ui` (`vaul`) | La variante hoja de `Modal` | ✅ Usado por `ActionMenu`; migrar `Modal` |
| `SwipeRow` + `useSwipe` | `components/ui`, `hooks` | — | ✅ Lista de chats y deslizar para responder |
| `haptic()` + `setHapticsDriver` | `lib/haptics.ts` | — | ✅ Web (`navigator.vibrate`); Capacitor enchufa su driver |
| `usePointerCoarse`, `useMediaQuery` | `hooks` | `matchMedia` sueltos | ✅ |
| `ListRow` | `components/ui` | Filas de `UserListCard` | ✅ Personas; `ConversationRow` mantiene la suya |
| `FeedMeetupCard`, `ActivityCard`, `FeedItemCard`, `FeedList`, `FeedPanel`, `FeedSkeleton` | `components/feed` | Rejilla de tarjetas en la home | ✅ Home y perfil |
| `ExternalLinks` | `components/meetups` | Botones de enlaces del detalle de cita | ✅ Feed, actividad, detalle de cita |
| `Skeleton` | `components/ui` | Bloques `animate-pulse` sueltos | Pendiente |
| `AvatarStack` | `components/people` | — | ✅ Feed y actividad |

`ActionMenu` se abre siempre con el `onClick` del botón (nunca en pointer-down), así ratón, toque y
lector de pantalla se comportan igual; con puntero grueso (`pointer: coarse`) es una hoja inferior.

Cada uno con su test (regla 11 de CLAUDE.md) y usando solo tokens.
