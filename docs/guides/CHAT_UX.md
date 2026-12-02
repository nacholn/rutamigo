# Chat: diseño objetivo

Cómo debe **verse y sentirse** el chat: tan familiar como WhatsApp o Telegram y, a la vez,
claramente Rutamigo. La funcionalidad ya existe y está documentada en
[FEATURE_CHAT.md](../features/FEATURE_CHAT.md); esta guía es la especificación del rediseño
(`apps/web/src/components/chat/*`). Base común en [DESIGN_SYSTEM.md](DESIGN_SYSTEM.md) y
[UI_PATTERNS.md](UI_PATTERNS.md).

**Regla:** de WhatsApp y Telegram tomamos la **anatomía y los gestos**, que la gente ya domina
(ley de Jakob). Nada de su verde, sus fondos, sus iconos ni sus nombres: colores de Rutamigo,
la «r» de ruta como patrón y nuestro tono.

**Lo que nos diferencia:** los chats de **cita** y de **grupo** giran alrededor de salir juntos.
La tarjeta de la cita fijada arriba, el color del deporte y los mensajes de sistema ("Ana se ha
apuntado") son el corazón; un DM es un DM normal.

## Layout

| Ancho | Disposición |
|---|---|
| Móvil (< `lg`) | Lista a pantalla completa → hilo a pantalla completa (`useImmersiveShell`, sin barra de pestañas). Transición: el hilo entra desde la derecha |
| Escritorio (≥ `lg`) | **Dos paneles**: lista fija a la izquierda (360 px) + hilo a la derecha; sin hilo abierto, panel vacío de marca ("Elige una conversación"). La URL sigue siendo `/private/chat/{id}` |

- El hilo ocupa la altura **visible** (`dvh`), no `100vh`; con el teclado abierto el composer
  queda justo encima (hoy `useVirtualKeyboard`; en Capacitor, `@capacitor/keyboard` en modo
  `resize`).
- Anchura de lectura del hilo: `max-w-3xl` centrado (ya).

## Fondo del hilo ("wallpaper" de Rutamigo)

- Fondo `bg-background` (Paper / Ink) con un **patrón muy sutil de carriles de ruta y la «r»**
  (trazos de `LOGO_LANES`), repetido en mosaico, girado y a distintos tamaños.
- Se pinta con un pseudo-elemento: `bg-foreground` + `mask-image` del SVG del patrón, opacidad
  4 % en claro y 6 % en oscuro. Así el color sale de tokens y cambia solo con el tema.
- Chats de cita o grupo: el patrón toma el **color del deporte** (`bg-sport-*`) en lugar de
  `foreground`, misma opacidad. Un DM usa el neutro.
- Fijo al hacer scroll (`background-attachment` no funciona en iOS: el pseudo-elemento va
  `fixed` dentro del panel).

## Burbujas · `MessageBubble`

### Color

| Burbuja | Propuesta | Hoy |
|---|---|---|
| Mía | **`bg-primary-soft text-foreground`** (tinte coral claro; en oscuro, coral muy oscuro con texto claro) | `bg-primary text-primary-foreground` |
| De otra persona | `bg-chat-other text-chat-other-foreground`, sin sombra | Igual |
| Resaltada (al saltar a una cita) | Destello `bg-accent-soft` que se apaga en 1,2 s | `ring-4 ring-sun` |

Por qué cambiar la mía a tinte claro: un hilo largo en Coral 600 macizo cansa y compite con los
botones (WhatsApp y Telegram usan un tinte claro para lo propio por eso). El Coral fuerte queda
para lo que hay que pulsar: no leídos, acciones. Se valida AA en claro y oscuro con los tokens
`--chat-*` (abajo).

### Forma

**Compactas y planas (dic. 2026, estilo iMessage / Strava):** la versión anterior (radio 30 px,
cola, sombra, 12 px entre grupos) ocupaba demasiado.

- `rounded-2xl` (16 px) en las cuatro esquinas, **sin cola y sin sombra**. En un grupo, las
  esquinas del lado del remitente que tocan a una vecina bajan a `rounded-*-sm` (4 px): la
  primera tiene abajo-lado a 4 px, las intermedias arriba y abajo, la última solo arriba. Una
  burbuja sola es redonda del todo (`bubbleShape(mine, grouped, last)`).
- Relleno `px-2.5 py-1`, texto `text-[0.9375rem] leading-snug` (15 px).
- Agrupación: mismo remitente y < 5 min. Espacio **`pt-0.5` (2 px) dentro del grupo y `pt-2`
  (8 px) entre grupos**. Mis burbujas pendientes se unen a mi último mensaje enviado.
- Márgenes laterales `px-2 sm:px-3`. Ancho máximo **80 %** en móvil y **65 %** desde `sm`.
- La última del grupo lleva `data-last` (tests).

### Contenido

- **Grupos y citas**: nombre del remitente en la primera burbuja del grupo, **dentro** de la
  burbuja, en `text-xs font-bold` con un color estable por persona (hash del `userId` sobre la
  paleta `--chat-name-1…6`). Avatar de **24 px** solo junto a la **última** burbuja del grupo.
- **Hora y estado dentro de la burbuja**, abajo a la derecha, flotando al final de la última
  línea si cabe (`float-right ml-2`). `text-[0.6875rem] tabular` apagado. "editado" delante de la hora.
- **Estado del envío** (solo mías): reloj = enviando, ✓ = enviado, aviso rojo = fallido con
  Reintentar (ya existe en `PendingBubble`). **Doble check de leído**: pendiente de backend
  (exponer la marca de lectura de los demás miembros en DM); no se pinta hasta que exista.
- **Fotos**: a sangre dentro de la burbuja (sin relleno, mismo radio), la hora sobre la foto en una
  píldora `bg-scrim/60 text-scrim-foreground` si no hay pie.
- **Cita de respuesta**: bloque con borde izquierdo de 4 px del color del nombre citado y fondo
  translúcido; tocarla salta al original (ya).
- **Reacciones**: píldoras de 24 px (`h-6 text-xs`, sin sombra) pegadas al borde inferior,
  solapándolo 6 px (`-mt-1.5`); la mía con borde `border-primary`. El área táctil sigue siendo de
  44 px (un `::before` invisible), no la píldora.
- **Enlaces**: subrayados, color `text-secondary` (en la mía también), largos partidos con
  `break-words`.
- **Solo emojis** (1–3): sin burbuja, emoji grande (Telegram).

### Mensajes especiales

- **Sistema** (`SystemMessage`): píldora centrada `bg-card/90 text-xs font-semibold px-3 py-0.5`
  sobre el patrón. Los de cita (cancelada, reactivada) con icono y color de estado.
- **Separador de día**: misma píldora. Además, un **chip de fecha flotante** fijo arriba que
  muestra el día de lo que se está viendo al hacer scroll y se oculta 1 s después de parar.
- **Borrado / oculto**: línea en cursiva apagada dentro de una burbuja con borde discontinuo (ya).
- **No leídos**: al abrir un hilo con pendientes, barra "N mensajes nuevos" antes del primero y
  scroll hasta ella (no hasta el final).

## Interacciones

| Gesto | Acción | Alternativa accesible |
|---|---|---|
| Deslizar una burbuja a la derecha (≥ 60 px) | Responder (aparece el icono de respuesta, háptica al cruzar el umbral, vuelve con muelle) | Menú → Responder |
| Pulsación larga (500 ms, ya) | Se atenúa el resto, la burbuja se eleva, **barra de reacciones encima** y menú de acciones debajo (Telegram / iMessage) | Botón "…" con teclado (ya) |
| Doble toque | Reacción rápida con el primer emoji de `REACTION_EMOJIS` | Barra de reacciones |
| Tocar una foto | Visor a pantalla completa, cerrar deslizando hacia abajo | Botón cerrar, Escape |
| Tocar la cita de respuesta | Salta y resalta el original | — |

- En escritorio el "…" aparece al pasar por la burbuja; en táctil queda oculto a la vista
  (`pointer-coarse:sr-only`) pero accesible para lector de pantalla y teclado, y se usa la
  pulsación larga. **Hecho.** El menú es el `ActionMenu` común (hoja en móvil, popover en escritorio).
- Copiar texto: opción del menú (las burbujas llevan `select-none` para que la pulsación larga
  no seleccione).
- Háptica (`haptic()`): enviar, reaccionar, umbral de deslizar, abrir el menú.

## Composer · `Composer`

Referente: Telegram / WhatsApp.

- Barra sólida `bg-card border-t` (iMessage): dentro, un campo `rounded-[1.375rem] border
  bg-background` sin sombra que crece hasta 6 líneas (luego scroll interno), con el botón de
  adjuntar foto **dentro**. `data-testid="composer-pill"`.
- A la derecha, fuera de la píldora, el botón **Enviar** circular `size-11 bg-sun text-ink` (ya
  Sun): aparece con escala + fundido (`fast`) cuando hay texto o foto; vacío, se muestra
  atenuado. Pulsado: `active:scale-90` + háptica.
- Encima, en una tarjeta que sale de la píldora: chip de **respuesta** (barra lateral del color
  del nombre, texto truncado, cerrar) o de **edición** (borde Sun, ya); vista previa de la foto
  con pie.
- Intro envía en escritorio y es salto de línea con puntero grueso (ya). `enterKeyHint="send"`.
- Contador desde 1800 caracteres (ya). Respeta `pb-safe`.
- Pendiente (fase 2): notas de voz (botón micrófono que se convierte en Enviar), varias fotos.

## Cabecera · `ThreadHeader`

- Atrás · avatar 40 px · título (una línea, `font-heading`) · subtítulo vivo · acciones.
- Subtítulo por prioridad: "Ana está escribiendo…" (en `text-primary`, sustituye a todo) →
  DM: "En línea" con punto `bg-success` (ya) → grupo: "N miembros" → cita: deporte + fecha.
- Tocar el título abre el perfil, grupo o cita (ya). El avatar comparte transición con el de la
  fila de la lista.
- Acciones: menú "…" (silenciar, ver información, salir si aplica) con `ActionMenu`.
- Fondo `bg-background/90 backdrop-blur` sobre el patrón.

### Tarjeta fijada de la cita (el diferencial)

Debajo de la cabecera, en chats de **cita**, una franja fija y plegable (estilo mensaje fijado de
Telegram):

- Franja izquierda del color del deporte, `SportBadge`, **fecha y hora** grandes (`tabular`),
  punto de encuentro (municipio), plazas "8/12" y el botón contextual: **Apuntarme** / **Voy ✓** /
  **Lista de espera**.
- Tocarla abre la ficha de la cita. Cancelada: la franja pasa a `bg-destructive-soft` con el
  motivo y el composer a solo lectura (ya existe `ReadOnlyBanner`).
- En chats de **grupo**: misma franja con la **próxima cita** del grupo, si hay.
- Datos: `detail.meetup` y el detalle de la cita (`useMeetupDetail`); acciones con
  `useMeetupActions`. Sin endpoints nuevos.

## Lista de conversaciones · `ChatList`, `ConversationRow`

Referente: WhatsApp / Telegram.

- **Filas densas** (patrón `ListRow`), no tarjetas: la lista es una sola superficie, filas de
  64 px, avatar **48 px**, separador fino que empieza tras el avatar. Hoy cada fila es una
  tarjeta con borde: se pierde densidad.
- Línea 1: título (`font-bold`, `font-extrabold` si hay no leídos) + hora a la derecha (en
  `text-primary font-bold` si hay no leídos).
- Línea 2: vista previa (ya traducida: "Tú: …", "Ana: …", foto) o "escribiendo…" en
  `text-primary` + a la derecha silenciado (icono) y contador `bg-primary` (ya). Silenciado con
  pendientes: contador en `bg-muted-foreground`.
- Avatar de cita: tinte del deporte con su icono; de grupo, su imagen; DM, la persona con punto de
  presencia.
- Arriba: **buscador** (filtra por título en local; búsqueda en servidor pendiente) y chips
  Todas · Amigos · Grupos · Citas (ya).
- Deslizar: a la izquierda **Silenciar** / **Activar** (endpoint ya existe), a la derecha
  **Marcar leído** (`POST …/read` con el último id). Archivar y fijar conversaciones: pendiente
  de backend.
- Fila activa en escritorio (dos paneles): `bg-muted`.
- Vacía: ilustración de marca + "Buscar gente" / "Explorar grupos" (ya).

## Otros elementos

- **Botón "ir abajo"**: circular `size-11 bg-card shadow-raised` con flecha, abajo a la derecha
  sobre el composer, con contador `bg-primary` de mensajes nuevos encima. Aparece tras subir más
  de una pantalla. Hoy es una píldora Sun con texto.
- **Escribiendo**: en la cabecera (subtítulo) y, en grupos, una burbuja fantasma con tres puntos
  animados al final del hilo con el avatar de quien escribe.
- **Mensaje nuevo**: entra con fundido + 8 px hacia arriba (`base`). El mío, desde el composer.
- **Sonido**: ninguno en web; en nativo, el del sistema vía notificación push.

## Accesibilidad y rendimiento

- `role="log"` + `aria-live="polite"` en la lista (ya). Cada burbuja anuncia "Remitente, hora,
  texto, estado".
- Todo gesto tiene equivalente en el menú; el menú se abre también con teclado (ya).
- Objetivos táctiles de 44 px (botones del composer, reacciones, chips).
- Contraste AA de texto en las dos burbujas y de la hora apagada en claro y oscuro.
- Virtualizar la lista del hilo cuando pase de ~300 mensajes cargados (pendiente, medir antes).
- Las imágenes reservan su hueco (`aspect-*`) para que el scroll no salte.

## Tokens del chat

**Añadidos** a `theme.css` (claro y `.dark`); contraste medido, todos ≥ 4,5:1 (texto de la
burbuja mía 15:1 / 12,9:1, hora 5,9:1 / 6,5:1, nombres 4,9–6,7:1 en claro y 6,0–8,2:1 en oscuro).
Utilidades: `bg-chat-mine`, `text-chat-mine-foreground`, `bg-chat-other`, `text-chat-meta`,
`text-chat-name-1…6`.

| Token | Valor de partida |
|---|---|
| `--chat-mine` / `--chat-mine-foreground` | Tinte coral claro / Ink (oscuro: coral muy oscuro / texto claro) |
| `--chat-other` / `--chat-other-foreground` | `card` / `card-foreground` |
| `--chat-meta` | Hora y estado dentro de la burbuja (apagado, AA sobre las dos burbujas) |
| `--chat-pattern-opacity` | 0.04 claro · 0.06 oscuro |
| `--chat-name-1` … `--chat-name-6` | Colores de nombre en grupos, derivados de la marca (Coral, Grape, Berry y tonos intermedios), AA sobre `--chat-other`; **sin** colores de deporte para no confundir |

## Hoy → objetivo (backlog del rediseño)

| Componente | Hoy | Objetivo |
|---|---|---|
| `ChatThread` / página | Pantalla completa | ✅ Fondo con patrón (`ra-chat-wallpaper`, color del deporte en citas), entrada `ra-slide-in` en móvil, **dos paneles desde `lg`** (`ChatPanes` en `private/chat/layout.tsx`: lista fija a la izquierda, hilo o "Elige una conversación" a la derecha, sin remontar el hilo) |
| `MessageList` | Separadores de día fijos | ✅ Separadores translúcidos, botón "ir abajo" circular con contador, esquinas de grupo sin cola, animación solo en lo que llega en vivo · pendiente: chip de fecha flotante, barra "N nuevos" |
| `MessageBubble` / `PendingBubble` | — | ✅ Tokens `--chat-*`, compactas sin cola ni sombra (2/8 px), esquinas de grupo de 4 px, hora y ✓/reloj flotando al final, avatar junto a la última, nombre de color dentro, foto a sangre con hora encima, emojis grandes, destello al saltar a una cita |
| `ReactionBar` | — | ✅ Píldora solapada al borde; la mía con borde `primary` |
| Menú del mensaje | Hoja / popover propio | ✅ `ActionMenu`: reacciones arriba (`menuitemcheckbox`), responder, **copiar**, editar, eliminar · simplificado: la burbuja no se "eleva" sobre el velo (la hoja muestra las reacciones arriba) |
| Gestos | Pulsación larga y clic derecho | ✅ Deslizar a la derecha para responder (60 px, pista con icono), doble toque = primera reacción, háptica en enviar, reaccionar, umbral y pulsación larga |
| `Composer` | Barra con borde | ✅ Píldora flotante con adjuntar dentro, Enviar Sun que se "prepara" con contenido, respuesta / edición / foto / avisos en una tarjeta encima, `enterKeyHint` según puntero |
| `ThreadHeader` | Menú de silencio propio | ✅ `ActionMenu`; "Ana está escribiendo…" en el subtítulo |
| Tarjeta fijada | — | ✅ `PinnedMeetupCard`: cita del chat (punto de encuentro, plazas, mi estado, "Me apunto" / lista de espera, cancelada con motivo) y próxima cita en grupos; plegable por conversación (`sessionStorage`) |
| `ConversationRow` / `ChatList` | Tarjetas con borde | ✅ Filas densas (64 px, avatar 48 px, separador tras el avatar, hora en `primary` con no leídos), buscador local sin acentos, deslizar derecha = leído, izquierda = silenciar / activar, mismas acciones en el menú "…" o pulsación larga |
| `TypingIndicator` | Línea de texto | ✅ Burbuja con tres puntos (`ra-typing-dot`) en grupos y citas; en DM, solo la cabecera |
| `SystemMessage` | Píldora `bg-muted` | Pendiente: píldora translúcida sobre el patrón; iconos por tipo |
| Pendiente (web) | — | Chip de fecha flotante, barra "N mensajes nuevos", "escribiendo…" en la lista, virtualizar hilos largos, View Transitions |
| Backend (pendiente) | — | Marca de lectura de los demás (doble check en DM), archivar, fijar, búsqueda en servidor |

Hecho en orden: tokens y burbujas → composer → cabecera y tarjeta fijada → lista → gestos → dos
paneles. Tests: `__tests__/chat.test.tsx` (bloques "chat redesign"), `chat-bubbles.test.tsx` y
`ui-base.test.tsx`.
