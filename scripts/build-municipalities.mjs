#!/usr/bin/env node
/**
 * Builds apps/backend/data/municipalities.csv — the list of Spanish municipalities seeded into
 * the `municipalities` table (see migration 1800000000000_initial-schema).
 *
 * Sources:
 *   - Names and codes: INE "Relación de municipios y códigos" (diccionarioYY.xlsx,
 *     https://www.ine.es/daco/daco42/codmun/). Open it in Excel/LibreOffice and save it as
 *     tab-separated text (columns CODAUTO, CPRO, CMUN, DC, NOMBRE). Header rows are skipped.
 *   - Coordinates: Wikidata (CC0), property P772 (INE municipality code) + P625 (coordinates),
 *     fetched from the public SPARQL endpoint.
 *
 * Usage:  node scripts/build-municipalities.mjs --ine path/to/diccionario.tsv
 *
 * Run once a year when the INE publishes a new dictionary, then add a migration that upserts
 * the changes (never edit the already-applied seed migration).
 */
import { readFileSync, writeFileSync } from 'node:fs';
import { dirname, join } from 'node:path';
import { fileURLToPath } from 'node:url';

const ROOT = join(dirname(fileURLToPath(import.meta.url)), '..');
const OUT = join(ROOT, 'apps/backend/data/municipalities.csv');

const PROVINCES = {
  '01': 'Araba/Álava', '02': 'Albacete', '03': 'Alicante/Alacant', '04': 'Almería',
  '05': 'Ávila', '06': 'Badajoz', '07': 'Illes Balears', '08': 'Barcelona', '09': 'Burgos',
  '10': 'Cáceres', '11': 'Cádiz', '12': 'Castellón/Castelló', '13': 'Ciudad Real',
  '14': 'Córdoba', '15': 'A Coruña', '16': 'Cuenca', '17': 'Girona', '18': 'Granada',
  '19': 'Guadalajara', '20': 'Gipuzkoa', '21': 'Huelva', '22': 'Huesca', '23': 'Jaén',
  '24': 'León', '25': 'Lleida', '26': 'La Rioja', '27': 'Lugo', '28': 'Madrid', '29': 'Málaga',
  '30': 'Murcia', '31': 'Navarra', '32': 'Ourense', '33': 'Asturias', '34': 'Palencia',
  '35': 'Las Palmas', '36': 'Pontevedra', '37': 'Salamanca', '38': 'Santa Cruz de Tenerife',
  '39': 'Cantabria', '40': 'Segovia', '41': 'Sevilla', '42': 'Soria', '43': 'Tarragona',
  '44': 'Teruel', '45': 'Toledo', '46': 'Valencia/València', '47': 'Valladolid',
  '48': 'Bizkaia', '49': 'Zamora', '50': 'Zaragoza', '51': 'Ceuta', '52': 'Melilla',
};

/** MUST stay identical to normalizeSearch() in packages/config/src/municipalities.ts (a test checks it). */
function normalizeSearch(value) {
  return value
    .normalize('NFD')
    .replace(/[̀-ͯ]/g, '')
    .toLowerCase()
    .replace(/[^a-z0-9ñç]+/g, ' ')
    .trim();
}

const ARTICLE_RE = /^(.+), (a|as|o|os|el|la|las|los|els|les|l'|lo|es|sa|ses|s')$/i;

/** INE writes "Rozas de Madrid, Las" — show it as "Las Rozas de Madrid" (each part of "A/B"). */
function displayName(raw) {
  return raw
    .split('/')
    .map((part) => {
      const m = part.trim().match(ARTICLE_RE);
      if (!m) return part.trim();
      const article = m[2].charAt(0).toUpperCase() + m[2].slice(1);
      return article.endsWith("'") ? `${article}${m[1]}` : `${article} ${m[1]}`;
    })
    .join('/');
}

function parseArgs() {
  const i = process.argv.indexOf('--ine');
  if (i === -1 || !process.argv[i + 1]) {
    console.error('Usage: node scripts/build-municipalities.mjs --ine path/to/diccionario.tsv');
    process.exit(1);
  }
  return process.argv[i + 1];
}

async function fetchCoordinates() {
  const sparql = `SELECT ?ine ?coord WHERE {
    ?m wdt:P772 ?ine ; wdt:P625 ?coord .
    FILTER(STRLEN(STR(?ine)) = 5)
    FILTER NOT EXISTS { ?m wdt:P576 ?dissolved }
  }`;
  const url = `https://query.wikidata.org/sparql?query=${encodeURIComponent(sparql)}`;
  const res = await fetch(url, {
    headers: { Accept: 'text/csv', 'User-Agent': 'Rutamigo-data-build/1.0' },
  });
  if (!res.ok) throw new Error(`Wikidata responded ${res.status}`);
  const coords = new Map();
  for (const line of (await res.text()).split(/\r?\n/).slice(1)) {
    const m = line.match(/^(\d{5}),"?Point\((-?[\d.]+) (-?[\d.]+)\)/);
    if (m && !coords.has(m[1])) coords.set(m[1], { lng: Number(m[2]), lat: Number(m[3]) });
  }
  return coords;
}

const csvCell = (value) => (/[",\n]/.test(value) ? `"${value.replace(/"/g, '""')}"` : value);

async function main() {
  const inePath = parseArgs();
  const coords = await fetchCoordinates();
  const rows = [];
  const missing = [];

  for (const line of readFileSync(inePath, 'utf8').split(/\r?\n/)) {
    const [, cpro, cmun, , nombre] = line.split('\t');
    if (!/^\d{2}$/.test(cpro ?? '') || !/^\d{3}$/.test(cmun ?? '') || !nombre) continue;
    const id = `${cpro}${cmun}`;
    const c = coords.get(id);
    if (!c) {
      missing.push(`${id} ${nombre}`);
      continue;
    }
    const name = displayName(nombre);
    rows.push([
      id,
      name,
      normalizeSearch(name),
      cpro,
      PROVINCES[cpro],
      c.lat.toFixed(6),
      c.lng.toFixed(6),
    ]);
  }

  rows.sort((a, b) => a[0].localeCompare(b[0]));
  const header = 'id,name,search_name,province_code,province_name,latitude,longitude';
  writeFileSync(OUT, [header, ...rows.map((r) => r.map(csvCell).join(','))].join('\n') + '\n');
  console.log(`Wrote ${rows.length} municipalities to ${OUT}`);
  if (missing.length) {
    console.warn(`${missing.length} without coordinates (skipped):\n  ${missing.join('\n  ')}`);
  }
}

main().catch((error) => {
  console.error(error);
  process.exit(1);
});
