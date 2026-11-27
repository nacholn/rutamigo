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
