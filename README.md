# Rutamigo

**Running, trail y trekking en grupo.** Grupos y citas por deporte, modalidad, nivel y ritmo,
en tu municipio. **Ruta + amigo**: sal a la ruta con tu gente. → [rutamigo.com](https://rutamigo.com)

Monorepo Turborepo (npm workspaces):

| App | Qué es | Puerto |
|---|---|---|
| `apps/backend` | API Next.js + PostgreSQL + Supabase Auth | 3001 |
| `apps/web` | Web pública (Next.js 15, es/en/fr) | 3000 |
| `apps/webadmin` | Panel de administración | 3002 |
| `packages/config` | Tipos y constantes compartidas (`@rutamigo/config`) | — |
| `packages/ui` | Marca, componentes y tokens de diseño (`@rutamigo/ui`) | — |

## Arranque local

```bash
npm install
npm run docker:up                                  # PostgreSQL en localhost:5434
cp apps/backend/.env.example apps/backend/.env     # y lo mismo en web y webadmin
npm run migrate:up -w backend                      # tablas + 8.132 municipios + deportes
npm run dev
```

- Web: http://localhost:3000/es
- API: http://localhost:3001/api/public/sports
- Admin: http://localhost:3002, con un usuario que tenga `profiles.is_admin = true`.

## Calidad

```bash
npm run lint && npm test && npm run build
```

## Despliegue

Solo desde GitHub Actions: CI → imágenes en GHCR → el servidor hace pull y arranca. En el
servidor no se compila nada.
- **PRE**: cada push a `main`.
- **PRO**: a mano, y solo con commits ya probados en PRE.

Guía completa: [docs/deployment/FEATURE_DEPLOY.md](docs/deployment/FEATURE_DEPLOY.md).

## Documentación

Índice en [docs/README.md](docs/README.md). Para empezar:
- [Modelo de datos](docs/architecture/DATABASE.md)
- [Imagen corporativa](docs/guides/BRAND.md)
- [Roadmap](docs/architecture/ROADMAP.md)

## Cambio de nombre: Ruteiro → Rutamigo (pendiente, a mano)

El código ya está renombrado por completo: paquetes `@rutamigo/*`, imágenes `rutamigo-*`, BD
`rutamigo_db`, dominio `rutamigo.com`, prefijos `ra-` / `ra_`, logo y paleta nuevos. Quedan
estos pasos fuera del repo:

1. **Mover la carpeta** (p. ej. a `D:\MyCode\RUTAMIGO\src\rutamigo`). Abrir siempre desde
   `D:\` en mayúscula (ver *Gotchas* en `CLAUDE.md`).
2. **GitHub**: renombrar el repo a `rutamigo` (GitHub deja redirección) y luego
   `git remote set-url origin https://github.com/nacholn/rutamigo.git`.
3. ~~**Local**~~ (hecho 2026-11-27): `.env` renombrados, BD recreada como `rutamigo_db` en el
   volumen `rutamigo_postgres_data` y migraciones aplicadas.
4. **Dominio**: DNS de `rutamigo.com`, `pre.`, `api.`, `api-pre.`, `admin.`, `admin-pre.`.
5. **Supabase**: Site URL y redirect URLs a `rutamigo.com`; remitente SMTP
   `noreply@rutamigo.com`; nombre del proyecto.
6. **GitHub Actions**: revisar secretos y environments (`PRE_*`, `PRO_*`) tras el renombrado.
7. **Servidor**: `/opt/rutamigo` + `sudo add-project rutamigo pre "<clave>"`, nueva clave SSH
   `rutamigo_pre_deploy` (guía en `docs/deployment/SHARED_SERVER.md`); `.env` del servidor a
   partir de `.env.prod.example`.
