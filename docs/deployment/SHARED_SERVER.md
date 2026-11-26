# Servidores: preparación, Traefik compartido y varios proyectos

## Resumen

Todos los servidores (PRE ahora; PRO en el futuro) se montan igual, con los scripts de
`scripts_prod/`. Un servidor puede alojar varios proyectos (Rutamigo, Bicicita…) sin que
choquen: hay **un solo Traefik** compartido y cada proyecto tiene su carpeta, su red interna y
**su propia clave de despliegue**, que solo puede desplegar ese proyecto.

```
/opt/edge        traefik + socket-proxy + pgadmin    ← lo único en los puertos 80/443
   red "edge"
/opt/rutamigo   rutas rt-*, red rutamigo-internal  ← clave → deploy-gate rutamigo
/opt/bicicita    rutas bc-*, red bicicita-internal   ← clave → deploy-gate bicicita
/etc/deploy-gate/<proyecto>.conf   registro, imagen bundle, carpeta, entorno (pre|pro) — de root
```

PRE actual: OVH VPS, 4 vCore, 8 GB, 75 GB NVMe, **Ubuntu 26.04**.

## Piezas

| Archivo | En el servidor | Qué hace |
|---|---|---|
| `scripts_prod/install-server.sh` | — | Preparación y seguridad, una vez por servidor (se puede repetir) |
| `scripts_prod/add-project.sh` | `/usr/local/sbin/add-project` | Da de alta un proyecto y su clave; repetir = rotar la clave |
| `scripts_prod/server/deploy-gate` | `/usr/local/bin/deploy-gate` | Lo único que puede ejecutar una clave de despliegue |
| `scripts_prod/server/deploy-backup` | `/usr/local/bin/deploy-backup` | Copia diaria de cada proyecto |
| `scripts_prod/edge/*` | `/opt/edge/` | Traefik, socket-proxy, pgAdmin y `edge-up.sh` |

## Preparar un servidor (primera vez)

### 1. OVH
1. VPS con **Ubuntu 26.04** y **tu clave SSH personal** en el formulario (si no tienes:
   `ssh-keygen -t ed25519` en PowerShell y sube `~/.ssh/id_ed25519.pub`).
2. DNS (Web Cloud → Dominios → Zona DNS): registros **A** (sin AAAA de momento) a la IP del VPS
   para `traefik-pre`, `pgadmin-pre` y los de cada proyecto (Rutamigo: `pre`, `api-pre`, `admin-pre`).
3. **Network Firewall de OVH desactivado** (el firewall es UFW). Haz un **snapshot** antes de seguir.

### 2. Instalar (desde tu PC y en el VPS)
```powershell
scp -r scripts_prod ubuntu@<IP>:~      # PowerShell, en la raíz del repo
ssh ubuntu@<IP>
```
```bash
sudo ADMIN_USER=ubuntu bash ~/scripts_prod/install-server.sh
```
**Sin cerrar esa sesión**, comprueba en otra ventana que `ssh ubuntu@<IP>` sigue entrando.
Si algo falla: arréglalo desde la primera sesión, o consola KVM / snapshot de OVH.

### 3. Edge (Traefik + pgAdmin)
```bash
sudo -u deploy cp /opt/edge/.env.example /opt/edge/.env
htpasswd -nbB admin 'una-contraseña-larga'     # → TRAEFIK_DASHBOARD_USERS='…' (comillas simples)
sudo -u deploy nano /opt/edge/.env && sudo chmod 600 /opt/edge/.env
sudo -u deploy /opt/edge/edge-up.sh
```
`traefik-pre.<dominio>` y `pgadmin-pre.<dominio>` piden primero el usuario básico.

### 4. Cada proyecto
Una clave por proyecto y entorno (PowerShell):
```powershell
ssh-keygen -t ed25519 -f $HOME\.ssh\rutamigo_pre_deploy -N '""' -C "github-actions-rutamigo-pre"
```
En el VPS:
```bash
sudo add-project rutamigo pre "ssh-ed25519 AAAA… github-actions-rutamigo-pre"
sudo add-project bicicita  pre "ssh-ed25519 AAAA… github-actions-bicicita-pre" ghcr.io/nacholn bicicitav3-postgres
```
Después, el `.env` del proyecto y los secretos de GitHub: ver el documento de despliegue de
cada proyecto ([Rutamigo](FEATURE_DEPLOY.md)).

Comprobar que la clave está bloqueada (debe responder `command not allowed`):
```powershell
ssh -i $HOME\.ssh\rutamigo_pre_deploy deploy@<IP>
```

## Cómo funciona un despliegue

1. La Action se conecta como `deploy` con la clave del proyecto y envía `deploy <sha>`, más el
   usuario y el token temporal de GHCR por la entrada estándar.
2. `authorized_keys` (de root) obliga a ejecutar `deploy-gate <proyecto>`. La puerta solo acepta
   `deploy <sha>` y `status`; cualquier otra cosa se rechaza y queda en `logs/deploy-gate.log`.
3. La puerta lee `/etc/deploy-gate/<proyecto>.conf` (de root): registro, imagen, carpeta y
   **entorno**. Nada de eso lo decide quien se conecta.
4. Descarga `<proyecto>-deploy:<entorno>-<sha>` (compose, `nginx/`, `deploy.sh`), lo copia en
   `/opt/<proyecto>` y ejecuta `deploy.sh`. Al terminar cierra la sesión de GHCR.

Por qué tanta restricción: `deploy` está en el grupo `docker`, que equivale a root. Con la
puerta, una clave filtrada solo puede volver a desplegar versiones que CI ya construyó para su
propio proyecto y entorno: no abre shell, no sube archivos, no crea túneles.

## Seguridad del servidor

| Capa | Medida |
|---|---|
| SSH | Solo claves; sin root; `AllowUsers <admin> deploy`; drop-in `00-server-hardening.conf` (gana al de cloud-init); fail2ban (1 día, reincidentes 1 semana); UFW con rate limit en el 22 |
| Claves de despliegue | `command="deploy-gate <proyecto>",restrict`, archivo de root, una por proyecto |
| Docker | Solo el Traefik del edge publica puertos (Docker se salta UFW); bases de datos en redes `internal`; Traefik lee Docker por un socket-proxy de solo lectura; `no-new-privileges`, `live-restore`, logs rotados |
| HTTP | HTTPS obligatorio (Let's Encrypt), HSTS, nosniff, frame deny, rate limit en las API, basic auth en Traefik y pgAdmin, `noindex` en PRE |
| Sistema | Actualizaciones de seguridad automáticas, sysctl endurecido, swap de 2 GB, limpieza semanal de imágenes |

**Ubuntu 26.04**: el script usa el repositorio de Docker para `resolute` (si no existiera, el de
24.04) y comprueba que las coreutils en Rust aceptan las opciones que usan los scripts. Si esa
comprobación falla, se para y explica cómo volver a las GNU coreutils.

**Rotar una clave**: genera otra y repite `sudo add-project <proyecto> <entorno> "<nueva>"`
(sustituye a la anterior); actualiza `<P>_SSH_KEY` en GitHub.

## Recursos (VPS de 8 GB)

| Qué | RAM aprox. |
|---|---|
| Ubuntu + Docker | 0,5 GB |
| Edge (Traefik, socket-proxy, pgAdmin) | 0,3 GB |
| Rutamigo PRE | 0,8–1,0 GB |
| Bicicita PRE (sin Ollama) | 0,9–1,2 GB |
| Ollama de Bicicita (límite 3 GB, se descarga tras 5 min sin uso) | ≤ 3 GB |
| **Total** | **≈ 5,5–6 GB de 8**, más 2 GB de swap. Disco ≈ 15–20 GB de 75 |

## Copias de seguridad

`add-project` programa una copia diaria por proyecto, separadas 30 minutos desde las 02:00
(`/etc/cron.d/deploy-projects`): `pg_dump -Fc` de su Postgres y `tar` de `backend-files` y
`backend-images`, en `/opt/<proyecto>/backups` (7 días, modo 700). Log:
`/opt/<proyecto>/logs/backup.log`. La copia diaria de OVH guarda solo el último día; conviene
sacar copias fuera del VPS de vez en cuando.

Restaurar (ejemplo Rutamigo):
```bash
docker exec -i rutamigo-postgres sh -c 'pg_restore -U "$POSTGRES_USER" -d "$POSTGRES_DB" --clean --if-exists' \
  < /opt/rutamigo/backups/db_AAAAMMDD_HHMMSS.dump
```

## pgAdmin

`https://pgadmin-pre.<dominio>` → basic auth → login de pgAdmin. Ve las bases de datos de todos
los proyectos (se une a cada red `<proyecto>-internal`). Para añadir un servidor: host
`rutamigo-postgres` (o `bicicitav3-postgres`), puerto `5432`, usuario y contraseña de su `.env`.

## Añadir otro proyecto

1. Su compose no publica puertos, se une a la red externa `edge` y usa una red externa
   `<proyecto>-internal` para la base de datos.
2. Rutas, servicios y middlewares de Traefik con prefijo propio (`xx-*`); los middlewares
   compartidos se usan como `secure-headers@docker`, `compress@docker`, `api-ratelimit@docker`,
   `noindex@docker` (en PRE).
3. Una imagen `<proyecto>-deploy:<entorno>-<sha>` con sus `*.yml`, `deploy.sh` y opcionalmente `nginx/`.
4. `sudo add-project <proyecto> <entorno> "<clave>" [registro] [contenedor-postgres]`.

## Problemas frecuentes

| Síntoma | Causa probable |
|---|---|
| `Missing …/server/deploy-gate` al instalar | Copia la carpeta entera: `scp -r scripts_prod …` |
| `coreutils self-test failed` | Coreutils en Rust sin alguna opción: sigue el comando que muestra el script |
| Certificado inválido | DNS aún no apunta al VPS, o límite de Let's Encrypt (usa el `caserver` de staging comentado en `/opt/edge/docker-compose.yml`) |
| Basic auth no acepta la contraseña | El hash en `/opt/edge/.env` sin comillas simples |
| pgAdmin no ve un proyecto | Repite `add-project` de ese proyecto o ejecuta `edge-up.sh` |
| Dos sitios dejan de responder a la vez | Nombres de ruta repetidos en Traefik: cada proyecto con su prefijo |
