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
- Cinco destinos fijos, icono (24 px) + etiqueta (11 px) siempre visibles; el activo solo con
  color `text-primary` e icono más grueso, sin píldora de fondo (Strava). Barra `bg-card` sólida, 56 px.
- Contadores con `NavBadge` (no leídos del chat, solicitudes).
- Se oculta con el teclado abierto y dentro del chat (`useImmersiveShell`).
- Tocar la pestaña activa **sube al principio** de la lista (patrón iOS). Pendiente.
- Desde `lg`, la navegación pasa a la cabecera: enlaces planos con subrayado `border-primary` en
  el activo (no píldora). Cabecera `bg-card` de 56 px.

### Cabecera y subcabecera · `PrivateHeader`, `PageSubheader`, `DetailSubheader`
- Cabecera: marca y accesos globales. Subcabecera de detalle: atrás (`BackButton`), título en una
  línea y como máximo dos acciones icono; el resto en un menú "…".
- Al hacer scroll, la subcabecera se queda fija (`top-sticky`) sobre un fondo `bg-card` sólido.
- Atrás: vuelve al historial; sin historial, al padre lógico (lista).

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

## Home: feed (estilo Strava) · `app/[locale]/private/page.tsx`

- **Escritorio (`lg`)**: tres columnas. Izquierda `ProfileSummary` (avatar, saludo `h1`, municipio,
  deportes, accesos), fija al hacer scroll. Centro el **feed**. Derecha el rail de descubrimiento
  (notificaciones sin leer, grupos para ti, rutas cerca, personas, ranking) en paneles `card`.
- **Móvil**: una columna — fila compacta de perfil, feed y después los bloques del rail.
- El feed son `ExploreSection variant="feed"` (sin caja) con `FeedList` de
  **`FeedMeetupCard`** (`components/feed`): cabecera con grupo u organizador + cuándo + dónde,
  título, chips, **fila de cifras** (distancia · desnivel · ritmo/velocidad · nivel, cifra grande
  sobre etiqueta pequeña), foto 2:1 o franja del color del deporte, y pie con plazas y "Ver cita".
  A sangre en móvil (`-mx-4 border-y`), tarjeta con borde desde `sm`. Las citas a las que voy
  llevan un filo `border-l-primary`.
- Vacío / error / CTA del feed van en `FeedPanel`; la carga en `FeedSkeleton`.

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
- Pila de avatares para asistentes: 3–5 caras solapadas con borde `border-card` + "+N".
  Componente común pendiente.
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
| `FeedMeetupCard`, `FeedList`, `FeedPanel`, `FeedSkeleton` | `components/feed` | Rejilla de tarjetas en la home | ✅ Home |
| `Skeleton` | `components/ui` | Bloques `animate-pulse` sueltos | Pendiente |
| `AvatarStack` | `components/people` | — | Pendiente |

`ActionMenu` se abre siempre con el `onClick` del botón (nunca en pointer-down), así ratón, toque y
lector de pantalla se comportan igual; con puntero grueso (`pointer: coarse`) es una hoja inferior.

Cada uno con su test (regla 11 de CLAUDE.md) y usando solo tokens.
