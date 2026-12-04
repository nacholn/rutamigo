# Importar usuarios, grupos, rutas, citas y mensajes (datos de PRE)

Para llenar PRE (o un entorno local) con datos realistas desde el webadmin, con el mismo patrón
que [importar noticias](FEATURE_ARTICLES.md#importar-noticias-solo-desde-el-webadmin):

1. Eliges un `.json`.
2. El panel lo comprueba con `dryRun` y enseña una fila por elemento: «Se creará», «Ya existe» o
   «Error» con el motivo.
3. Pulsas «Importar N».

| Qué | Webadmin | Endpoint | Fichero |
|---|---|---|---|
| Usuarios | Usuarios → Importar (`/users/import`) | `POST /api/webadmin/users/import` | `data/demo-import/users-madrid.json` (40) |
| Grupos | Grupos → Importar (`/groups/import`) | `POST /api/webadmin/groups/import` | `data/demo-import/groups-madrid.json` (15) |
| Rutas | Rutas → Importar (`/routes/import`) | `POST /api/webadmin/routes/import` | `data/demo-import/routes-madrid.json` (25) |
| Citas | Grupos → Importar citas (`/groups/import-meetups`) | `POST /api/webadmin/meetups/import` | `data/demo-import/meetups-madrid.json` (46) |
| Mensajes | Grupos → Importar mensajes (`/groups/import-messages`) | `POST /api/webadmin/chats/import` | `data/demo-import/messages-madrid.json` (26 chats, 210 mensajes) |

**Orden: usuarios → grupos → rutas → citas → mensajes.** Las relaciones van por claves
naturales, nunca por UUID:

- un grupo cita a su dueño y a sus miembros por email;
- una ruta cita a su autor por email y a sus grupos por slug;
- una cita cita a su organizador y a sus apuntados por email, a su grupo por slug y a su ruta
  por autor + título;
- un chat se busca por el slug de su grupo o de su cita, y cada mensaje cita a su autor por email.

Si algo no existe todavía, esa fila sale «Error» con `reason: 'ref'` y el campo
(`ownerEmail`, `members.3`, `groups.0`, `route`, `messages.4.from`…). El resto se importa igualmente.

## Formato

Todos los ficheros son `{ "version": 1, "items": [...] }`, con 1–100 elementos
(`DEMO_IMPORT_LIMITS`). Una clave desconocida en un elemento es un error. Los tipos están en
`packages/config/src/demo-import.ts`.

### Usuario (`UserImportItem`)

```json
{
  "email": "rutaamigojose@yopmail.com",
  "name": "José Martín",
  "bio": "Corro por Madrid Río…",
  "municipalityId": "28079",
  "locale": "es",
  "sports": [
    { "sport": "running", "level": "intermediate", "disciplines": ["road"], "paceSecPerKm": 300, "isPrimary": true }
  ]
}
```

- **Solo emails `@yopmail.com`** (`normalizeDemoEmail`). Son buzones públicos de prueba, nunca
  la dirección de una persona real. Los ficheros usan `rutaamigo<nombre>@yopmail.com`.
- Se valida con el mismo parser del alta (`parseProfilePayload`). La base de datos comprueba que
  el municipio y los deportes existan.
- Por cada persona:
  - se crea la cuenta en Supabase **confirmada** (`auth.admin.createUser`, `email_confirm: true`)
    con la contraseña común `DEMO_USER_PASSWORD`;
  - después se crea su perfil con `createProfile`, como si hubiera hecho el alta.
- Si la cuenta ya existía en Supabase sin perfil, se reutiliza. Si falla el perfil, se borra la
  cuenta recién creada.
- Clave: el email. Si ya hay un perfil con ese email, se salta.

### Grupo (`GroupImportItem`)

Lleva los campos del alta del panel (`parseGroupPayload` en modo `create`) y además:

- `slug`: fijo y clave; si ya existe, se salta.
- `ownerEmail`.
- `members: [{ email, role? }]`: `role` es `admin` o `member`; por defecto, `member`.
- `cover: { url, credit }`.

El grupo se crea con `createGroupInTx` (dueño, chat del grupo). Los miembros entran activos en
la misma transacción, con `refreshMemberCount` y `syncGroupChatMembers`.

### Ruta (`RouteImportItem`)

Lleva los campos de `parseRoutePayload`: `title`, `description`, `sports`, `difficulty`,
`terrain`, `routeType` y `municipalityId` (opcional). Además:

- `creatorEmail`;
- `groups: [slug]`;
- `photo: { url, credit }`;
- `points: [[lat, lon, ele?], …]`, entre 2 y 2000 puntos.

Con los puntos, el backend escribe un GPX en memoria (`buildGpx` en `lib/gpx.ts`) y crea la ruta
con el mismo flujo que una subida (`analyseGpx` → `createRoute`). Así salen la distancia, el
desnivel, el polyline, el mapa PNG, el municipio de salida más cercano y el GPX descargable.

- Escribir estadísticas a mano es un error (`not_applicable`).
- Clave: autor + título. El slug de una ruta lleva un sufijo aleatorio; si ese autor ya tiene
  una ruta con ese título, se salta.

Los tracks de `routes-madrid.json` se trazaron a mano a partir de puntos de paso conocidos (con
coordenadas y altitudes aproximadas) e interpolados. Valen para PRE; no son rutas para navegar.

### Cita (`MeetupImportItem`)

Lleva los campos del formulario de cita (`parseMeetupPayload`, sin `groupId` ni `routeId`) y además:

- `slug`: fijo y clave; si ya existe, se salta.
- `creatorEmail`: el organizador.
- `group?`: slug del grupo.
- `route?`: `{ creatorEmail, title }`.
- `participants?`: emails, en orden de apuntado.

La cita se crea con las mismas comprobaciones que en la app (`createMeetupInTx` en
`meetup-lifecycle.ts`, el mismo código que usa `createMeetup`):

- el organizador es miembro activo del grupo y el grupo practica el deporte;
- la visibilidad y el cupo salen del grupo;
- se crea el chat de la cita.

Después se apunta a los participantes en orden. Por encima del cupo entran en lista de espera.
En una cita privada, todos tienen que ser miembros del grupo.

- **Fechas pasadas permitidas** (`requireFuture: false`); sigue el tope de un año por delante.
- **Una cita que ya acabó** (inicio + duración + margen, como `closeOverdueMeetups`) se importa
  **finalizada**:
  - quien estaba apuntado queda con asistencia `completed`;
  - su `created_at` y el `joined_at` de los apuntados se adelantan a antes de la cita.
- Sin notificaciones.

### Chat (`MessageThreadImportItem`)

```json
{ "group": "runners-madrid-rio", "messages": [
  { "from": "rutaamigojose@yopmail.com", "sentAt": "2026-11-02T08:15:00+01:00", "body": "¡Bienvenidos!" },
  { "from": "rutaamigoana@yopmail.com", "sentAt": "2026-11-02T08:40:00+01:00", "body": "Gracias", "replyTo": 0 }
] }
```

- Lleva `group` **o** `meetup` (slug), y entre 1 y 200 mensajes **en orden cronológico**, con
  `sentAt` ISO con zona y nunca en el futuro.
- `replyTo` es el índice de un mensaje anterior del mismo chat.
- Quien escribe tiene que ser miembro activo del chat:
  - en un grupo, sus miembros;
  - en una cita, el organizador, los apuntados y el dueño y los admins del grupo.

**No pasa por `postMessage`**, que tiene límite de ritmo, avisa (NOTIFY y push) y pone `NOW()`
como fecha. `lib/chat-import.ts` hace los inserts con su `created_at`, en orden, en una
transacción por chat y con la conversación bloqueada:

- Los ids siguen a las fechas, porque el no leído y la paginación van por id.
- El último mensaje de la conversación y la marca de leído de todos pasan al mensaje más nuevo, así
  que el historial no aparece como no leído.
- No se emite ningún evento.

Detalles:

- Los mensajes de sistema que dejó el import de grupos (`member_joined`, con fecha del import) se
  mueven a justo antes del historial.
- Si el chat ya tiene mensajes de personas más nuevos que el historial, la fila sale
  `invalid` (`messages.0.sentAt`).
- Clave: el primer mensaje (autor + fecha + texto). Si ya está, el chat se salta.

### Datos de Madrid

`meetups-madrid.json` y `messages-madrid.json` salen de los ficheros de usuarios, grupos y rutas.
Se generaron el **2026-12-04** con un script, con fechas fijas:

- 17 citas pasadas (noviembre de 2026);
- 29 próximas (de diciembre de 2026 a marzo de 2027), una con lista de espera y 3 sin grupo;
- 26 sobre rutas del fichero;
- 15 chats de grupo y 11 de cita.

Con el tiempo, las próximas pasarán y el worker las cerrará: si PRE necesita citas futuras,
toca regenerarlas con fechas nuevas.

## Interruptor de entorno (solo usuarios)

`POST /api/webadmin/users/import` responde **403 `{ reason: 'disabled' }`** salvo que el backend
tenga estas dos variables:

```env
DEMO_IMPORT_ENABLED=true
DEMO_USER_PASSWORD=<contraseña común de las cuentas demo>
```

- En PRE `NODE_ENV` también es `production`, por eso hace falta una variable propia.
- **En PRO, déjalas vacías**: así nunca se crean cuentas demo.
- La contraseña nunca va en el JSON.
- Las dos variables están en `apps/backend/.env.example`, `.env.prod.example` y
  `docker-compose.prod.yml`.
- Grupos, rutas, citas y mensajes no tienen interruptor: no crean cuentas y se pueden importar en
  cualquier entorno (pero necesitan que existan las personas).

## Fotos

Las fotos siguen las mismas reglas que las portadas de noticias (`lib/import-common.ts`):

- solo `https://upload.wikimedia.org/…` (`ARTICLE_IMAGE_HOSTS`, contra SSRF);
- sin redirecciones, con 15 s de tiempo máximo y el mismo tope de tamaño que cualquier foto subida;
- con licencia libre comprobada en Commons (CC0, CC BY, CC BY-SA).

Commons limita las ráfagas de miniaturas (HTTP 429). `downloadImage` reintenta hasta 3 veces
respetando `Retry-After` (como mucho 10 s por espera). Si aun así falla, el grupo o la ruta se
crea **sin foto** (fila «Creado» con `reason: 'image'`). Como reimportar salta lo existente, esa
foto se sube después a mano desde el panel o la web.

**Crédito** (CC BY y CC BY-SA lo exigen junto a la foto):

- Se guarda en `groups.main_image_credit` / `routes.main_image_credit` (migración
  `1801900000000_main-image-credit`).
- Sale en `GroupDetail.mainImageCredit` / `RouteDetail.mainImageCredit`.
- La web lo pinta bajo la portada con `PhotoCredit` («Foto: …», `images.photoCredit`).
- Se borra cuando cambia la portada del grupo (`swapGroupMainImage`) o la foto principal de la
  ruta (`route-images.ts`).

## Código

| Pieza | Dónde |
|---|---|
| Tipos y límites | `packages/config/src/demo-import.ts` |
| Común (fotos, sobre del fichero, filas) | `apps/backend/src/lib/import-common.ts` (también lo usa `article-import.ts`) |
| Usuarios / grupos / rutas / citas / mensajes | `apps/backend/src/lib/{user,group,route,meetup,chat}-import.ts` |
| Endpoints | `apps/backend/src/app/api/webadmin/{users,groups,routes,meetups,chats}/import/route.ts` |
| Alta de cita en una transacción | `createMeetupInTx` en `apps/backend/src/lib/meetup-lifecycle.ts` |
| GPX desde puntos | `buildGpx` en `apps/backend/src/lib/gpx.ts` |
| Panel | `apps/webadmin/src/components/ImportPanel.tsx`, `src/lib/demo-import.ts`, `src/app/{users,groups,routes}/import/page.tsx`, `src/app/groups/import-{meetups,messages}/page.tsx` |
| Crédito en la web | `apps/web/src/components/images/PhotoCredit.tsx` (en `GroupHero` y `RouteHero`) |

## Tests

- `apps/backend/src/__tests__/unit/lib/demo-import-files.test.ts` comprueba cada fichero de
  `data/demo-import`:
  - pasa los `check*` de su endpoint, elemento a elemento;
  - solo usa emails yopmail, sin repetir;
  - cada email y slug al que remite está definido en los otros ficheros;
  - las fotos son de Commons y llevan crédito;
  - los tracks dan distancias reales;
  - organizadores y apuntados son miembros del grupo de la cita, y su ruta existe;
  - cada mensaje lo escribe un miembro de su chat, en orden de fecha.
- `apps/backend/src/__tests__/unit/api/demo-import.test.ts` cubre los tres endpoints:
  - el 403 con el interruptor apagado;
  - el dry run y las filas created / skipped / ref / invalid;
  - la cuenta de Supabase, y su limpieza si falla el perfil;
  - el slug fijo, los miembros y el crédito de la portada;
  - el GPX construido, los grupos y la foto de la ruta;
  - `buildGpx` y el reintento tras un 429.
- `apps/backend/src/__tests__/unit/api/demo-import-meetups-chats.test.ts`:
  - citas: dry run, filas ref / invalid, slug fijo, lista de espera, cierre de las pasadas, grupo
    privado;
  - chats: validación, miembro que no está, reimportar, orden, fechas, respuestas, último mensaje
    y marcas de leído.
- `apps/webadmin/src/__tests__/demo-import.test.tsx`: helpers, comprobación y luego import,
  aviso de solo PRE, fichero no válido y endpoints de grupos, rutas, citas y chats. Los botones de
  Grupos, en `groups.test.tsx`.
- `apps/web/src/__tests__/photo-credit.test.tsx`: el pie «Foto: …» en es / en, nada sin
  crédito y su sitio bajo la portada de la ruta.

## QA manual (PRE)

1. Añade `DEMO_IMPORT_ENABLED=true` y `DEMO_USER_PASSWORD` al `.env` del backend en PRE y
   redespliega. El despliegue lo hace solo el CI.
2. Importa `users-madrid.json`:
   - la comprobación da 40 «Se creará»;
   - tras importar hay 40 creados, que aparecen en Usuarios.
3. Importa `groups-madrid.json`: 15 grupos, 12 con portada.
4. Importa `routes-madrid.json`: 25 rutas, 23 con foto, todas con mapa y GPX.
5. Importa `meetups-madrid.json` (46 citas: 17 finalizadas, 29 próximas) y luego
   `messages-madrid.json` (26 chats).
6. Reimporta cualquiera de los ficheros: todo sale «Ya existe».
7. Entra en la web como `rutaamigojose@yopmail.com` con la contraseña común:
   - ve sus grupos (Runners Madrid Río, Corredores del Retiro, Trail Casa de Campo) y su chat
     con historial ordenado y sin no leídos;
   - ve sus citas próximas (Tirada larga hasta El Pardo…) y las pasadas como finalizadas;
   - el chat de la cita tiene sus mensajes;
   - las rutas muestran el pie «Foto: … · Wikimedia Commons».
8. En PRO, el import de usuarios responde 403.
