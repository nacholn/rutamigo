# Documentación de Rutamigo

## Arquitectura
- [ARCHITECTURE.md](architecture/ARCHITECTURE.md): apps, capas de la API, auth y paquetes.
- [DATABASE.md](architecture/DATABASE.md): tablas, municipios centralizados y modelo multideporte.
- [ROADMAP.md](architecture/ROADMAP.md): fases.

## Guías
- [BRAND.md](guides/BRAND.md): imagen corporativa (símbolo, color, tipografía, tono).

## Despliegue
- [FEATURE_DEPLOY.md](deployment/FEATURE_DEPLOY.md): CI/CD con GitHub Actions, PRE y PRO, rollback.
- [SHARED_SERVER.md](deployment/SHARED_SERVER.md): preparación del servidor compartido (edge Traefik, deploy-gate).
- [STATIC_FILES.md](deployment/STATIC_FILES.md): archivos subidos (`/uploads/`).

## Funcionalidades
Una página `features/FEATURE_<NOMBRE>.md` por funcionalidad, a medida que se implementen.
- [FEATURE_ACCOUNTS.md](features/FEATURE_ACCOUNTS.md): registro, login (email y Google), onboarding, ajustes de perfil y bloqueo.
- [FEATURE_SPORT_ATTRIBUTES.md](features/FEATURE_SPORT_ATTRIBUTES.md): ciclismo, velocidad en km/h y preguntas propias de cada deporte.
- [FEATURE_APP_SHELL.md](features/FEATURE_APP_SHELL.md): estructura privada (barra inferior, subheader/subfooter fijos), aviso de cambios sin guardar y listados con paginación por cursor.
- [FEATURE_SOCIAL.md](features/FEATURE_SOCIAL.md): solicitudes de amistad, amigos, bloqueo en ambos sentidos y búsqueda de personas.
- [FEATURE_GROUPS.md](features/FEATURE_GROUPS.md): sugerencias aprobadas por admin, unirse (abierto o con aprobación), roles, traspaso de propiedad, invitaciones y búsqueda por deporte y municipio.
- [FEATURE_MEETUPS.md](features/FEATURE_MEETUPS.md): citas por deporte, apuntarse idempotente, aforo con lista de espera, invitados, cancelación, pasar lista, comentarios y cierre automático.
- [FEATURE_MEETUP_SERIES.md](features/FEATURE_MEETUP_SERIES.md): citas fijas (series semanales), generación con horizonte, cambios de hora, editar "solo esta" o "esta y las siguientes", pausar y terminar.
- [FEATURE_NOTIFICATIONS.md](features/FEATURE_NOTIFICATIONS.md): notificaciones in-app (tipos, agrupado, bloqueos), preferencias por tipo y canal, contrato `pg_notify` para el tiempo real.
- [FEATURE_IMAGES.md](features/FEATURE_IMAGES.md): subida y procesado de imágenes (WebP en varios tamaños), avatares, fotos de citas, imágenes de grupo y servicio por `/uploads/`.
