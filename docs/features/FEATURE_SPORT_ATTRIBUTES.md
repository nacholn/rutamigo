# Ciclismo y preguntas propias de cada deporte

Cada deporte del catálogo comparte lo común (nivel, modalidades, ritmo) y puede declarar sus
**propias preguntas**: en ciclismo, si la cita es *no-drop*; en trekking, si se admiten perros. Se añaden sin migraciones.

## Decisiones

| Pregunta | Decisión | Por qué |
|---|---|---|
| ¿Dónde va el tipo de bici? | Es la **modalidad** de ciclismo: `road, mtb, e_mtb, gravel, enduro, urban` | Reutiliza `discipline_slugs`, la FK compuesta de `meetups.discipline`, los filtros y `parseDisciplines`. Igual que `road/track` en running |
| ¿Y la bici eléctrica? | `e_mtb` es **una modalidad más**, como en Bicicita | No hay preguntas aparte de "eléctrica"; si hiciera falta e-road o e-gravel, serían modalidades nuevas |
| ¿Y `others` de Bicicita? | No existe | Sin modalidades elegidas = "cualquiera", como en el resto |
| ¿Cómo se mide el ciclismo? | `primary_metric = 'speed'`: se **guarda en s/km** y se muestra en km/h | Una sola columna de ritmo, comparaciones iguales para todos los deportes. 32 km/h = 112 s/km no cabía en el rango antiguo (120–1200) |
| ¿Columna por pregunta o genérica? | **Genérica**: `attributes jsonb` validado en `@rutamigo/config` | Una columna por pregunta no escala; una tabla EAV es demasiado para respuestas sí/no u opción |

## Piezas

| Capa | Dónde | Qué |
|---|---|---|
| Catálogo | `apps/backend/data/sports-cycling.json` | Semilla de ciclismo (la migración inicial siembra `sports.json`, que no se toca) |
| Migración | `migrations/1800300000000_cycling-and-sport-attributes.mjs` | Ciclismo, `speed`, CHECKs de ritmo 60–1200, `attributes jsonb` + GIN en `meetups` |
| Reglas | `packages/config/src/sports.ts` | `PACE_BOUNDS`, `isValidPaceFor`, `hasPace`, `speedKmhToPace`, `parseSpeed` |
| Reglas | `packages/config/src/sport-attributes.ts` | `SPORT_ATTRIBUTES`, `getSportAttributes`, `parseSportAttributes` |
| Perfil | `packages/config/src/profile.ts` | `parseProfileSports` valida ritmo por deporte y `attributes` (error `attributes`) |
| Backend | `src/lib/profile.ts` | Lee y escribe `profile_sports.attributes` |
| Web | `components/profile/SportPreferencesEditor.tsx` | km/h para ciclismo y campos de atributos de perfil pintados desde la definición (hoy ningún deporte tiene) |
| UI | `packages/ui/src/theme.css`, `sport-badge.tsx` | Tokens `sport-cycling`, `-strong`, `-soft` |

## Atributos actuales

| Deporte | Perfil | Cita |
|---|---|---|
| cycling | — | `no_drop` (sí/no) |
| trail | — | `poles_allowed` (sí/no) |
| trekking | — | `dog_friendly`, `circular` (sí/no) |
| running | — | `stroller_friendly` (sí/no) |

Los de cita ya se validan, pero aún no hay endpoints de citas: cuando lleguen, el handler llama a
`parseSportAttributes(sport, 'meetup', body.attributes)` y los filtros usan
`attributes @> $1::jsonb` (índice GIN `meetups_attributes_gin_idx`).

## Añadir una pregunta

1. Declárala en `SPORT_ATTRIBUTES` (`key` en snake_case, `scope`, `type`, `options` si es `enum`).
2. Traduce en `apps/web/src/messages/{es,en,fr}.json`: `sports.attributes.<sport>.<key>` y, si es
   `enum`, `sports.attributes.<sport>.<key>_options.<option>`. Un test falla si falta alguna.
3. No hace falta migración. Quitar una opción sí exige limpiar las filas que la usen (migración).

## Añadir un deporte

1. `SPORT_SLUGS`, `SPORT_DISCIPLINES`, `SPORT_PRIMARY_METRIC`, `PACE_BOUNDS`, `SPORT_ATTRIBUTES`.
2. `apps/backend/data/sports-<slug>.json` + una migración nueva que lo siembre.
3. Tokens `--sport-<slug>*` en `theme.css`, `SportBadge`, `SportCards`, `SportPreferencesEditor`.
4. Traducciones: `sports.<slug>`, `sports.disciplines.<slug>.*`, `sports.attributes.<slug>`.

Las modalidades se traducen **por deporte** (`sports.disciplines.<sport>.<slug>`) porque los slugs
pueden repetirse: `road` es "Asfalto" en running y "Carretera" en ciclismo.
