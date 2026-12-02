# Principios de UX de Rutamigo

Cómo decidimos el diseño de cualquier pantalla. La identidad (logo, paleta, tipografía, tono) está
en [BRAND.md](BRAND.md); cómo se traduce a clases y tokens, en [DESIGN_SYSTEM.md](DESIGN_SYSTEM.md);
los patrones reutilizables, en [UI_PATTERNS.md](UI_PATTERNS.md); el chat, en [CHAT_UX.md](CHAT_UX.md).

## Los seis principios

1. **Móvil primero y a una mano.** La web se empaqueta con Capacitor como app nativa: diseñamos
   para un pulgar en una pantalla de 360 px. Las acciones principales van **abajo** (barra de
   pestañas, subfooter, composer, hojas inferiores); arriba solo navegación e información.
2. **Legible al aire libre.** Se usa con sol, guantes y prisa: contraste AA como mínimo (AAA en
   textos clave), cuerpo de 16 px, objetivos táctiles de **44 px o más**, textos cortos y cifras
   con `tabular`.
3. **Ir juntos por delante de las métricas.** Caras, nombres y "¿te vienes?" pesan más que ritmos
   o rankings. Una cita se entiende en un vistazo: deporte, cuándo, dónde, quién va.
4. **Rápido de verdad y rápido de sensación.** Respuesta optimista (el chat ya lo hace), skeletons
   con la forma del contenido, nunca un spinner a pantalla completa, nunca bloquear la pantalla
   mientras se guarda.
5. **Una acción principal por pantalla.** Un solo botón dominante (Apuntarme, Unirme, Enviar). El
   resto, secundario o en el menú "…".
6. **Se siente nativo.** Gestos que la gente ya conoce (deslizar, pulsación larga, arrastrar una
   hoja hacia abajo), transiciones con dirección, feedback al pulsar y háptica ligera. Nada que
   solo funcione con ratón.

## Marco de referencia

| Fuente | Para qué la usamos |
|---|---|
| [Apple Human Interface Guidelines](https://developer.apple.com/design/human-interface-guidelines/) | Medidas táctiles, hojas, menús, barras de pestañas, gestos de iOS |
| [Material 3](https://m3.material.io/) | Navegación, listas, campos de texto, snackbars y **movimiento** (curvas y duraciones) |
| [WCAG 2.2 AA](https://www.w3.org/TR/WCAG22/) | Contraste, foco visible, objetivo mínimo (2.5.8), errores en formularios (3.3) |
| [Heurísticas de Nielsen](https://www.nngroup.com/articles/ten-usability-heuristics/) | Revisar pantallas: estado visible, deshacer, prevenir errores, consistencia |
| [Laws of UX](https://lawsofux.com/) | Fitts (objetivos grandes y cerca del pulgar), Hick (pocas opciones), Jakob (haz lo que hacen las apps que ya usan) |
| *Refactoring UI* (Wathan y Schoger) | Jerarquía visual: peso y color antes que tamaño, menos bordes, más espacio |

Cuando Apple y Material discrepan, elegimos lo que funciona igual en los dos sistemas (la app irá a
iOS y Android) y lo anotamos en la guía correspondiente.

## Referentes por área

Copiamos **patrones** (anatomía, gestos, jerarquía, flujos). **Nunca** su aspecto: ni colores, ni
iconos, ni fondos, ni nombres. Todo se pinta con nuestros tokens.

| Área | Referentes | Qué tomamos |
|---|---|---|
| Chat | WhatsApp, Telegram, Signal, iMessage | Burbujas agrupadas con cola, hora dentro de la burbuja, deslizar para responder, reacciones sobre la burbuja, mensaje fijado, composer en píldora, dos paneles en escritorio |
| Deporte y actividad | Strava | Feed con caras, cifras grandes y tabulares, celebrar la actividad del grupo |
| Rutas | Komoot, AllTrails | Ficha de ruta: mapa arriba, distancia/desnivel/duración en una fila de datos, dificultad con color |
| Quedadas | Meetup, Luma | Ficha de evento con un CTA único fijo abajo, pila de asistentes, fecha y lugar destacados |
| Tarjetas y filtros | Airbnb | Fotos protagonistas, filtros en hoja inferior con contador de resultados |
| Densidad y estados | Linear | Estados de carga y vacíos cuidados, menús contextuales, transiciones cortas |
| Celebración | Duolingo | Medallas y rankings con momentos de alegría, sin agresividad |
| Ajustes y formularios | Ajustes de iOS, Stripe | Grupos de filas, validación en línea, guardar siempre a mano |

## Lista de revisión de diseño

Ningún cambio de UI está terminado sin repasar esto (además de `npm run build`):

- [ ] Funciona a **360 px** y con el teclado virtual abierto; nada queda bajo la barra de pestañas,
      el notch ni el indicador de inicio (`pb-safe`, `pb-shell-bottom`).
- [ ] Tiene estados **cargando** (skeleton), **vacío** (mensaje + acción) y **error** (motivo +
      reintentar).
- [ ] **Modo oscuro** revisado.
- [ ] Probado en **es, en y fr** (el francés es ~20 % más largo): nada se corta ni desborda.
- [ ] Todo objetivo táctil mide **44 px o más** y tiene estado **pulsado** (`active:`), no solo
      `hover:`.
- [ ] Todo gesto tiene **alternativa** accesible (botón o menú) y todo icono suelto tiene
      `aria-label`.
- [ ] Teclado: orden de tabulación lógico, foco visible, Escape cierra lo que se abre.
- [ ] Solo tokens (`bg-primary`, `text-muted-foreground`…), sin hex ni valores arbitrarios
      evitables.
- [ ] Animaciones con las duraciones de [DESIGN_SYSTEM.md](DESIGN_SYSTEM.md#movimiento) y
      respetando `prefers-reduced-motion`.
- [ ] Nada depende de `hover` para descubrirse ni de `100vh` para medir (ver
      [Capacitor](DESIGN_SYSTEM.md#preparado-para-capacitor)).
