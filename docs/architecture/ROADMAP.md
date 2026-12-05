# Roadmap

Se trabaja por fases: se planifica una, se implementa, se valida y se pasa a la siguiente.

## Fase 0 — Base (hecha)
- Monorepo backend / web / webadmin + `@rutamigo/config` / `@rutamigo/ui`.
- Tablas principales: municipios, catálogo multideporte, perfiles, grafo social, grupos, rutas,
  citas, notificaciones y push. Ver [DATABASE.md](DATABASE.md).
- Imagen corporativa, landing en es/en/fr, panel de admin (login, deportes, municipios).
- CI (lint, tests, build y migraciones up/down/up contra Postgres) y despliegue PRE/PRO desde
  GitHub Actions con imágenes en GHCR.

## Fase 1 — Cuentas (implementada, pendiente de validar)
Registro y login con Supabase (email y Google), onboarding (municipio, deportes, nivel y
ritmo), `privateApi`, ajustes de perfil y bloqueo desde el admin.
Ver [FEATURE_ACCOUNTS.md](../features/FEATURE_ACCOUNTS.md). Pendiente: páginas legales
(condiciones y privacidad) y borrado de cuenta.

## Fase 2 — Grupos
Crear grupos y unirse (abierto o con aprobación), deportes del grupo, miembros y roles,
buscador por municipio, provincia o cercanía y por deporte.

## Fase 3 — Citas
Asistente de creación por deporte (modalidad, nivel, ritmo, punto de encuentro, ruta),
apuntarse, aforo e invitados, cancelación, recordatorios, pasar lista y cierre automático.

## Fase 4 — Rutas
Subida de GPX (mapa estático, distancia y desnivel calculados), rutas de grupo y fotos.

## Fase 5 — Social y notificaciones
Amistades, comentarios en citas, notificaciones in-app, Web Push y emails.

## Noticias (hecha)
Noticias es/en gestionadas desde webadmin con traducción automática, SEO completo, RSS y
«Novedades». La web pasa a servir solo es y en (francés en pausa). Ver
[FEATURE_ARTICLES.md](../features/FEATURE_ARTICLES.md).

## Más adelante
Chat de grupo, rankings, valoraciones de citas, push nativas en las apps (las apps Capacitor ya
se generan: [FEATURE_NATIVE_APPS.md](../deployment/FEATURE_NATIVE_APPS.md)), más deportes
(se añaden con una migración que inserte filas en `sports` / `sport_disciplines`).
