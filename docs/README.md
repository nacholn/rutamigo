# Documentación de Rutamigo

## Arquitectura
- [ARCHITECTURE.md](architecture/ARCHITECTURE.md): apps, capas de la API, auth y paquetes.
- [DATABASE.md](architecture/DATABASE.md): tablas, municipios centralizados y modelo multideporte.
- [ROADMAP.md](architecture/ROADMAP.md): fases.

## Guías
- [BRAND.md](guides/BRAND.md): imagen corporativa (símbolo, color, tipografía, tono).
- [UX_PRINCIPLES.md](guides/UX_PRINCIPLES.md): principios de UX, referentes por área y lista de revisión de diseño.
- [DESIGN_SYSTEM.md](guides/DESIGN_SYSTEM.md): la marca aplicada en Tailwind v4 (auditoría de uso real, tipografía, espaciado, radios, estados, movimiento, preparación para Capacitor y tokens propuestos).
- [UI_PATTERNS.md](guides/UI_PATTERNS.md): navegación, menús, listas, fichas, hojas y diálogos, formularios, filtros, feedback y transiciones, con el componente de cada uno.
- [CHAT_UX.md](guides/CHAT_UX.md): diseño objetivo del chat (estilo WhatsApp/Telegram con la marca Rutamigo) y backlog del rediseño.

## Despliegue
- [FEATURE_DEPLOY.md](deployment/FEATURE_DEPLOY.md): CI/CD con GitHub Actions, PRE y PRO, rollback.
- [SHARED_SERVER.md](deployment/SHARED_SERVER.md): preparación del servidor compartido (edge Traefik, deploy-gate).
- [STATIC_FILES.md](deployment/STATIC_FILES.md): archivos subidos (`/uploads/`).
- [FEATURE_NATIVE_APPS.md](deployment/FEATURE_NATIVE_APPS.md): apps Android/iOS con Capacitor (`apps/native` + capacitor-next-native-kit), reglas para la web, login nativo de Google/Apple y workflows de release.

## Funcionalidades
Una página `features/FEATURE_<NOMBRE>.md` por funcionalidad, a medida que se implementen.
- [FEATURE_ACCOUNTS.md](features/FEATURE_ACCOUNTS.md): registro, login (email y Google), onboarding, ajustes de perfil y bloqueo.
- [FEATURE_SPORT_ATTRIBUTES.md](features/FEATURE_SPORT_ATTRIBUTES.md): ciclismo, velocidad en km/h y preguntas propias de cada deporte.
- [FEATURE_APP_SHELL.md](features/FEATURE_APP_SHELL.md): estructura privada (barra inferior, subheader/subfooter fijos), aviso de cambios sin guardar y listados con paginación por cursor.
- [FEATURE_SOCIAL.md](features/FEATURE_SOCIAL.md): solicitudes de amistad, amigos, bloqueo en ambos sentidos y búsqueda de personas.
- [FEATURE_PRIVACY.md](features/FEATURE_PRIVACY.md): ajustes de privacidad (perfil solo amigos, búsqueda, actividad, quién pide amistad), exportación de datos y borrado de cuenta con purga a los 30 días.
- [FEATURE_PROFILE.md](features/FEATURE_PROFILE.md): estadísticas de actividad de un perfil (serie semanal, totales, de siempre y deportes), con la privacidad de la actividad, y el perfil estilo Strava de la web (cabecera, pestañas, gráfica de progreso).
- [FEATURE_FEED.md](features/FEATURE_FEED.md): feed social (citas con amigos, fotos, uniones a grupos y asistencias) por pestañas following / nearby / mine, con cursor opaco y privacidad.
- [FEATURE_GROUPS.md](features/FEATURE_GROUPS.md): sugerencias aprobadas por admin, unirse (abierto o con aprobación), roles, traspaso de propiedad, invitaciones y búsqueda por deporte y municipio.
- [FEATURE_MEETUPS.md](features/FEATURE_MEETUPS.md): citas por deporte, apuntarse idempotente, aforo con lista de espera, invitados, cancelación, pasar lista, comentarios y cierre automático.
- [FEATURE_MEETUP_SERIES.md](features/FEATURE_MEETUP_SERIES.md): citas fijas (series semanales), generación con horizonte, cambios de hora, editar "solo esta" o "esta y las siguientes", pausar y terminar.
- [FEATURE_NOTIFICATIONS.md](features/FEATURE_NOTIFICATIONS.md): notificaciones in-app (tipos, agrupado, bloqueos), preferencias por tipo y canal, contrato `pg_notify` para el tiempo real.
- [FEATURE_CHAT.md](features/FEATURE_CHAT.md): chat unificado (privado entre amigos, grupo y cita), membresía sincronizada, no leídos por marca de lectura, reacciones, imágenes y eventos en tiempo real.
- [FEATURE_RANKINGS.md](features/FEATURE_RANKINGS.md): rankings mensuales de interacción y de organización (general y por deporte), pesos editables, cierre del mes y medallas.
- [FEATURE_ROUTES.md](features/FEATURE_ROUTES.md): rutas con GPX (distancia, desnivel, circular, municipio de salida, duración por deporte), imagen del recorrido sin claves externas, rutas de grupo y precarga en citas.
- [FEATURE_HOME.md](features/FEATURE_HOME.md): portada pública (citas y grupos reales con ISR, SEO y JSON-LD) y el Inicio con sesión (feed social con pestañas y rail en escritorio).
- [FEATURE_WORKER.md](features/FEATURE_WORKER.md): proceso programado (contenedor `rutamigo-worker`): citas fijas, cierre automático, recordatorios y limpiezas, con bloqueo por tarea.
- [FEATURE_REALTIME.md](features/FEATURE_REALTIME.md): servicio `apps/realtime` (Socket.IO) alimentado por `LISTEN ra_events`: avisos y contadores al instante, presencia y "escribiendo".
- [FEATURE_PUSH.md](features/FEATURE_PUSH.md): envío push web (cola `push_outbox` en el mismo paso que la notificación, envío desde el worker con reintentos, textos en el idioma de cada usuario, service worker y permiso contextual).
- [FEATURE_IMAGES.md](features/FEATURE_IMAGES.md): subida y procesado de imágenes (WebP en varios tamaños), avatares, fotos de citas, imágenes de grupo y servicio por `/uploads/`.
- [FEATURE_SEO.md](features/FEATURE_SEO.md): sitemap con citas futuras, grupos y rutas, y `<head>` propio de cada ficha pública (título, descripción, canonical, Open Graph, JSON-LD `SportsEvent` / `SportsOrganization`, 404 real).
- [FEATURE_ARTICLES.md](features/FEATURE_ARTICLES.md): noticias en es/en (`/es/noticias` ↔ `/en/news`) desde webadmin, traducción automática (DeepL + Google), SEO (hreflang, JSON-LD, sitemap, RSS), «Novedades» y la web limitada a es/en.
- [FEATURE_CITY_DIRECTORY.md](features/FEATURE_CITY_DIRECTORY.md): directorio público de ciudades con grupos (`/es/grupos/ciudades` ↔ `/en/groups/cities`), página por ciudad con grupos, citas y ciudades cercanas, `municipalities.slug` y las rutas públicas traducidas (`/es/grupos`, `/es/citas`).
- [FEATURE_DEMO_IMPORT.md](features/FEATURE_DEMO_IMPORT.md): importar usuarios (cuentas Supabase @yopmail.com, solo PRE), grupos, rutas (track en puntos), citas (las pasadas, finalizadas) y mensajes de chats de grupo y de cita desde el webadmin, con los JSON de Madrid en `data/demo-import/` para llenar PRE.
- [FEATURE_THEME.md](features/FEATURE_THEME.md): modo claro / oscuro / sistema (cookie `ra_theme`, script antes de pintar, `ThemeContext`, `ThemeSelector`, color de la barra del navegador).
