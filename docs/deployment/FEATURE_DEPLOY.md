# Despliegue de Rutamigo (PRE ahora, PRO más adelante)

## Resumen

Cada `git push` a `main` pasa los tests, construye las imágenes Docker en GitHub, las sube a
GHCR (registro privado de GitHub) y las despliega en **PRE** por SSH. **PRO** se despliega a mano,
desde Actions, y solo con un commit que ya ha pasado por PRE. Los servidores **nunca compilan**
ni reciben el código fuente: solo descargan imágenes ya probadas.

El servidor (preparación, seguridad, Traefik compartido, varios proyectos) está en
[SHARED_SERVER.md](SHARED_SERVER.md). Este documento cubre lo propio de Rutamigo.

```
Tu PC (Windows)          GitHub Actions                                    Servidor PRE (OVH)
───────────────          ──────────────                                    ──────────────────
git push main ────────►  Deploy PRE: ci.yml (lint, test, build, migraciones) → build (pre-<sha>) → push GHCR
                                     → ssh deploy@PRE "deploy <sha>" ────► deploy-gate rutamigo
                                                                            → deploy.sh (prod + pre)
                         Deploy PRO (manual, confirm=deploy-pro)           Servidor PRO (futuro)
                           ¿existe pre-<sha>? → build (pro-<sha>) ───────► deploy-gate rutamigo
                                                                            → deploy.sh (prod)
```

## Piezas

| Archivo | Qué hace |
|---|---|
| `docker-compose.prod.yml` | La app completa (postgres, migrate, backend, web, webadmin, static-files). Es lo que corre PRO |
| `docker-compose.pre.yml` | Solo lo que cambia en PRE: `noindex` en todas las rutas y menos memoria |
| `apps/*/Dockerfile.prod`, `.dockerignore` | Imágenes (Node 24, standalone, usuario no root 1001) |
| `scripts_prod/bundle.Dockerfile` | Imagen `rutamigo-deploy:<env>-<sha>` con los dos compose, `nginx/` y `deploy.sh` |
| `scripts_prod/deploy.sh` | Despliega en el servidor: pull, migraciones, arranque con healthchecks |
| `.github/workflows/ci.yml` | Lint, tests, build y migraciones up/down/up contra Postgres 18; en cada PR, en cada push y antes de cada build de PRE |
| `.github/workflows/build-deploy.yml` | Flujo reutilizable: ci → build → deploy → limpieza de imágenes |
| `.github/workflows/deploy-pre.yml` | PRE: en cada push a `main`, o a mano para volver atrás |
| `.github/workflows/deploy-pro.yml` | PRO: solo a mano, con confirmación y solo commits ya probados en PRE |
| `.env.prod.example` | Plantilla del `.env` del servidor (mismas claves en PRE y PRO) |

Hosts: PRE `pre.X`, `api-pre.X`, `admin-pre.X` · PRO `X`, `api.X`, `admin.X`. Las rutas de
Traefik se llaman `rt-*` para no chocar con otros proyectos del mismo servidor.

## Imágenes por entorno

Las variables `NEXT_PUBLIC_*` (dominio, Supabase, VAPID) quedan dentro del JavaScript al
compilar, así que PRE y PRO tienen imágenes distintas:
`rutamigo-{backend,web,webadmin}:pre-<sha>`, `rutamigo-backend:pre-<sha>-migrate`,
`rutamigo-deploy:pre-<sha>` (y lo mismo con `pro-`). El servidor decide el entorno desde su
propia configuración: una clave de PRE nunca puede desplegar imágenes de PRO.

## GitHub: secretos y variables

Los repos son privados y la cuenta es GitHub Free, que **no tiene environments en repos
privados**. Por eso todo va a nivel de repositorio, con prefijo por entorno:
**Settings → Secrets and variables → Actions**.

| Tipo | PRE (ahora) | PRO (cuando exista) |
|---|---|---|
| Secrets | `PRE_HOST`, `PRE_SSH_KEY`, `PRE_SSH_KNOWN_HOSTS`, `PRE_SSH_PORT` (opcional) | `PRO_HOST`, `PRO_SSH_KEY`, `PRO_SSH_KNOWN_HOSTS`, `PRO_SSH_PORT` |
| Variables | `PRE_DOMAIN`, `PRE_SUBDOMAIN_WEB` (`pre.`), `PRE_SUBDOMAIN_SUFFIX` (`-pre`), `PRE_SUPABASE_URL`, `PRE_SUPABASE_ANON_KEY`, `PRE_VAPID_PUBLIC_KEY` | Igual con `PRO_` (subdominios vacíos) |
| Variable común | `NEXT_PUBLIC_CONTACT_EMAIL` | |

- `<P>_SSH_KEY`: la clave **privada** de despliegue de ese entorno (la pública va a `add-project`).
- `<P>_SSH_KNOWN_HOSTS`: salida de `ssh-keyscan <IP>` (evita conectarse a un servidor falso).
- Las variables son públicas (acaban en el navegador). Los secretos del servidor (contraseña
  de la base de datos, service role de Supabase, SMTP…) **solo** están en `/opt/rutamigo/.env`.

Protecciones que sustituyen a los environments:

- Solo se despliega desde `main`.
- PRO solo se lanza a mano y escribiendo `deploy-pro` en `confirm`.
- PRO rechaza cualquier commit que no tenga imagen `pre-<sha>` (no ha pasado por PRE).
- Los PR desde forks nunca reciben secretos.
- Los secretos de repo los puede leer cualquier workflow de cualquier rama: **nadie más debe
  tener permiso de escritura en el repo** mientras no haya environments.

**Pasar a GitHub environments** (GitHub Pro, ~4 $/mes: environments en repos privados y 3.000
minutos en vez de 2.000): crear los environments `pre` y `pro`, mover allí los secretos con los
mismos nombres, limitar cada uno a la rama `main` y descomentar `environment:` en el job
`deploy` de `build-deploy.yml`. Merece la pena si se acaban los minutos o entra otra persona
con permiso de escritura.

## Puesta en marcha de PRE (primera vez)

1. **Servidor**: sigue [SHARED_SERVER.md](SHARED_SERVER.md) hasta tener el edge funcionando.
2. **Clave de despliegue** (PowerShell, en tu PC):
   ```powershell
   ssh-keygen -t ed25519 -f $HOME\.ssh\rutamigo_pre_deploy -N '""' -C "github-actions-rutamigo-pre"
   Get-Content $HOME\.ssh\rutamigo_pre_deploy.pub
   ```
3. **Registrar el proyecto** (en el VPS):
   ```bash
   sudo add-project rutamigo pre "ssh-ed25519 AAAA… github-actions-rutamigo-pre"
   ```
4. **`.env`** desde [`.env.prod.example`](../../.env.prod.example), con un **proyecto de Supabase
   solo para PRE**:
   ```bash
   sudo -u deploy nano /opt/rutamigo/.env && sudo chmod 600 /opt/rutamigo/.env
   openssl rand -hex 24      # → POSTGRES_PASSWORD (solo letras y números)
   ```
5. **DNS**: registros A a la IP del VPS para `pre`, `api-pre`, `admin-pre`.
6. **GitHub**: los secretos y variables `PRE_*` de la tabla. `PRE_SSH_KEY` =
   `Get-Content $HOME\.ssh\rutamigo_pre_deploy` (todo); `PRE_SSH_KNOWN_HOSTS` = `ssh-keyscan <IP>`.
   Guarda la clave privada en un gestor de contraseñas y bórrala del PC.
7. **Supabase (PRE)** → Authentication → URL Configuration: `https://pre.X`.
8. **Actions → Deploy PRE → Run workflow**. Comprueba:
   - `https://api-pre.X/api/public/health` → `"status":"ok"`.
   - `https://pre.X` (registro, login) y `https://admin-pre.X`.
   - `https://api-pre.X/api/public/sports` devuelve los 3 deportes y `.../municipalities?search=vigo` responde.
   - `curl -sI https://pre.X | grep -i x-robots-tag` → `noindex, nofollow`.
   - GitHub → tu perfil → **Packages**: los `rutamigo-*` están en **Private**.

## Día a día

| Quiero… | Cómo |
|---|---|
| Desplegar en PRE | `git push` a `main` (cambios solo en `docs/` o `*.md` no despliegan) |
| Volver atrás en PRE | Actions → Deploy PRE → Run workflow → `sha` = SHA **completo** anterior, `rollback` ✔ (~1 min) |
| Pasar a PRO | Actions → Deploy PRO → `sha` = commit verde en PRE (vacío = último de `main`), `confirm` = `deploy-pro` |
| Volver atrás en PRO | Deploy PRO con `rollback` ✔ y un SHA que ya estuvo en PRO |
| Cambiar un secreto | Editar `/opt/rutamigo/.env` y volver a desplegar (Run workflow o a mano) |
| Ver qué hay desplegado | `cat /opt/rutamigo/.deployed`, `logs/deploy-history.log` |
| SHA completo | `git rev-parse <sha-corto>` |

**A mano** (emergencia; las imágenes deben existir en GHCR):
```bash
sudo -iu deploy && cd /opt/rutamigo
echo <PAT con read:packages> | docker login ghcr.io -u <usuario-github> --password-stdin
./deploy.sh <sha>          # el entorno lo toma de /etc/deploy-gate/rutamigo.conf
docker logout ghcr.io
```

**Migraciones**: volver atrás cambia el código, no la base de datos. Las migraciones deben ser
compatibles hacia atrás (añadir columnas; renombrar o borrar en una versión posterior). Si una
migración falla, el despliegue se para y sigue la versión anterior.

## PRO (fase futura, sin código nuevo)

1. VPS nuevo → [SHARED_SERVER.md](SHARED_SERVER.md) con `EDGE_SUFFIX=` vacío.
2. Clave nueva `rutamigo_pro_deploy` → `sudo add-project rutamigo pro "<clave pública>"`.
3. `/opt/rutamigo/.env` con valores de PRO (subdominios vacíos, Supabase de PRO, claves VAPID
   propias, SMTP real).
4. GitHub: secretos y variables `PRO_*`.
5. Actions → Deploy PRO con un SHA ya probado en PRE.

## Seguridad propia de la app

- Imágenes sin secretos (solo `NEXT_PUBLIC_*`); `.dockerignore` excluye `.env*`; Trivy bloquea
  vulnerabilidades CRÍTICAS antes de subir; paquetes privados; token de GHCR temporal por ejecución.
- Postgres en la red `rutamigo-internal` (sin Internet, sin Traefik); ningún servicio publica
  puertos; `no-new-privileges` y límites de memoria; nginx de archivos con sistema de archivos de
  solo lectura.
- PRE nunca se indexa (`X-Robots-Tag: noindex`), usa su propio Supabase y no debe enviar correos
  a usuarios reales.
- Actions fijadas por SHA (Dependabot las actualiza) y `permissions` mínimos por job.

## Coste

- GitHub Free, repos privados: 2.000 min/mes compartidos entre tus repos (Linux ×1, macOS ×10:
  el build de iOS de Bicicita cuenta 10 veces). Un despliegue de PRE ≈ 10–15 min.
- Consumo: GitHub → Settings → **Billing and licensing → Usage**.
- GHCR: gratis de momento. El job `prune` deja las últimas 10 versiones de cada entorno (20 en
  el backend, que incluye la imagen de migraciones) y nunca borra las del otro entorno.

## Problemas frecuentes

| Síntoma | Causa probable |
|---|---|
| `repository variable PRE_DOMAIN is not set` | Faltan las variables `PRE_*` en Settings → Secrets and variables → Actions → Variables |
| `Host key verification failed` | `PRE_SSH_KNOWN_HOSTS` vacío o el VPS se reinstaló: repite `ssh-keyscan` |
| `command not allowed` | La clave no está registrada con `add-project`, o el comando no es `deploy <sha>` |
| `denied` al hacer pull en el servidor | El paquete no está vinculado al repo: Packages → paquete → Manage Actions access |
| `Network 'edge' missing` | Falta `install-server.sh` o `edge-up.sh` en ese servidor |
| PRO: `rutamigo-web:pre-<sha> does not exist` | Ese commit no se ha desplegado en PRE |
| `sha must be a full 40-character commit SHA` | Usa `git rev-parse <sha-corto>` |
