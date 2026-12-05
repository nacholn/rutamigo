# Rutamigo — Claude Code Project Guide

Turborepo monorepo (npm workspaces) for **Rutamigo**: group running, trail and trekking.
People find groups and **meetups** ("citas") by **sport, discipline, level and pace** in
their **municipality**. Groups and meetups are defined per sport.

**Brand:** Rutamigo = *ruta + amigo* — going out **together**. Domain `rutamigo.com`
(`pre.` / `api.` / `admin.`). Repo `github.com/nacholn/rutamigo`; GHCR images `rutamigo-*`;
server dir `/opt/rutamigo`; Traefik names and CSS/storage prefixes use `ra-` / `ra_`.
The project was called **Ruteiro** until 2026-11; any `ruteiro` left anywhere is a bug.

> Built from the best of two sibling projects. Look there for proven patterns before inventing:
> - **ComuniJob** (`D:\MyCode\COMUNIJOB\comunijob`): base architecture, `ok()/fail()`, Tailwind v4
>   tokens, admin auth, deploy flow, centralised `municipalities`.
> - **Bicicita** (`D:\MyCode\bicicita\bicicita`): sports domain (rides → meetups, routes, groups,
>   attendance, capacity, cancellation).
> Never copy their domain code blindly (no communities, quotes or bike types here).

## Repo layout

| Path | What it is | Port |
|---|---|---|
| `apps/backend` | Next.js API + PostgreSQL (node-pg-migrate) + Supabase Auth | 3001 |
| `apps/web` | Next.js 15 App Router, next-intl (serves es/en; fr paused → 308 to /en), Tailwind v4 | 3000 |
| `apps/webadmin` | Admin panel | 3002 |
| `apps/realtime` | Socket.IO service fed by Postgres `LISTEN ra_events` (`docs/features/FEATURE_REALTIME.md`) | 3003 |
| `apps/native` | Capacitor 8 apps (APK/AAB, IPA) from the static export of `apps/web`, built by [capacitor-next-native-kit](https://github.com/nacholn/capacitor-next-native-kit) (`docs/deployment/FEATURE_NATIVE_APPS.md`) | — |
| `apps/backend/src/worker` | Cron worker, own image `rutamigo-worker` (`npm run worker -w backend`, `docs/features/FEATURE_WORKER.md`) | — |
| `packages/config` | `@rutamigo/config`: types, sports/levels/pace, meetups, municipalities helpers | — |
| `packages/ui` | `@rutamigo/ui`: Logo, SportBadge, dialogs, toast + **design tokens** `src/theme.css` | — |
| `brand/` | Logo and icon SVGs (source of every icon) | — |
| `docs/` | All documentation | — |

## Commands

```bash
npm install
npm run dev                         # all apps via turbo
npm run build                       # REQUIRED before calling any task complete
npm run lint
npm test                            # backend + web + webadmin (vitest)

npm run docker:up                   # PostgreSQL 16 on localhost:5434
npm run migrate:up   -w backend     # DATABASE_URL from apps/backend/.env
npm run migrate:create -w backend -- add_something

npm run generate-icons              # PNG icons from brand/*.svg
npm run native:web -w native        # static export of the app (apps/native/www)
npm run native:android -w native    # debug APK (JDK 21 + Android SDK)
npm run release -- patch            # bump every package.json (one product version)
```

## Non-negotiable rules

1. **3-tier API auth.** `/api/public/*` (no auth) · `/api/private/*` (`withAuth`) ·
   `/api/webadmin/*` (`withAdmin`; only `auth/login` and `auth/refresh` skip it).
2. **`apps/webadmin` may ONLY call `/api/webadmin/*`** (`adminApi()` enforces it by type).
3. **Web tiers:** public pages → `publicApi` (`/api/public/*`), private pages → `privateApi`.
4. **Parameterized SQL only.** `query('... WHERE id = $1', [id])`.
5. **Response envelope** via `ok()` / `fail()` (`@/lib/api-response`). Never leak internals.
6. **Locations = `municipalities`.** Every located entity stores `municipality_id` (INE code),
   never a free-text city. Exact coordinates are optional. Read it only through
   `apps/backend/src/lib/municipalities.ts`.
7. **Sports = catalogue.** Use `SPORT_SLUGS`, `SPORT_DISCIPLINES`, `LEVELS` from `@rutamigo/config`;
   the DB seed is `apps/backend/data/sports.json` + one `sports-<slug>.json` per sport added later
   (each seeded by its own migration; a test keeps them in sync). A meetup has exactly one sport;
   groups/routes/profiles can have several (bridge tables). Sport-specific questions go in
   `SPORT_ATTRIBUTES` + the `attributes jsonb` columns, never in new columns.
8. **Design tokens only** (`packages/ui/src/theme.css`): `bg-primary`, `bg-sun`,
   `text-sport-trail-strong`, `bg-gradient-route`… Never hex in components. Never white on Sun.
   Palette: Sun · Coral · Berry · Grape · Ink · Paper (see `docs/guides/BRAND.md`).
9. **English URL paths, translated UI** in `apps/web/src/messages/{es,en,fr}.json` (same keys,
   tested). The web serves `WEB_LOCALES` (es, en); fr is paused but its messages stay complete.
   Exceptions (public SEO pages, next-intl `pathnames` in `lib/content-pathnames.ts`): news
   `/es/noticias` ↔ `/en/news` and its landings (`FEATURE_ARTICLES.md`), groups `/es/grupos`,
   meetups `/es/citas`, city directory `/es/grupos/ciudades` (`FEATURE_CITY_DIRECTORY.md`).
   Build those links only with `publicPath()` / `articlePath()` from `@rutamigo/config`.
10. **Migrations are append-only**: never edit an applied one. Times are `timestamptz`; pace is
    seconds per km.
11. **Tests are mandatory** for new endpoints, components, utils and logic changes.
12. **Docs in `/docs/<category>/`**, one `FEATURE_<NAME>.md` per feature, indexed in `docs/README.md`.
13. **Nothing is complete until `npm run build` passes.**
14. **Pages shipped in the native app** (`private/**`, onboarding, auth): read route ids with
    `useParams()` and queries with `useSearchParams()`, never the `params`/`searchParams` props;
    no `redirect()`/`headers()`/`cookies()`; uploads only through `ResponsiveImage`/`UserAvatar`/
    `apiUrl`; web-only features behind `isNativeBuild` (`FEATURE_NATIVE_APPS.md`).
15. **Deploys are CI-only**: images are built by GitHub Actions and pulled by the server. Never
    build or `git pull` on a server.

## Where to look

| Doing what | Read |
|---|---|
| Tables, constraints, indexes | `docs/architecture/DATABASE.md` |
| Backend route / auth | `docs/architecture/ARCHITECTURE.md`, subagent `backend-api` |
| Web UI, brand, colours | `docs/guides/BRAND.md`, subagent `frontend-web` |
| UI design: tokens in use, patterns, motion, Capacitor | `docs/guides/DESIGN_SYSTEM.md`, `UI_PATTERNS.md`, `UX_PRINCIPLES.md` |
| Chat look and feel | `docs/guides/CHAT_UX.md` |
| Admin panel | subagent `webadmin` |
| Tests | subagent `testing-qa` |
| CI/CD, servers | `docs/deployment/FEATURE_DEPLOY.md`, `SHARED_SERVER.md` |
| Native apps (Capacitor) | `docs/deployment/FEATURE_NATIVE_APPS.md`, subagent `native-capacitor` |
| What comes next | `docs/architecture/ROADMAP.md` |

## Style of work here

- TypeScript everywhere; no `any` without a comment justifying it.
- No `console.log` in production paths (`console.error` in catch blocks is the norm).
- Validate input at the top of every handler.
- Match the surrounding file's conventions over any generic preference.

## Gotchas

- **Windows drive-letter casing:** run tests and builds from `D:/…` (uppercase). Starting them
  from `d:/…` makes Vitest load twice and every suite fails.
- After moving the folder, the local Postgres volume is new (compose project = folder name):
  `npm run docker:up && npm run migrate:up -w backend`. Local DB name is `rutamigo_db`.
