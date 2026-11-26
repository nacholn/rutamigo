/**
 * Generates the favicons and PWA PNG icons from the brand SVG sources in /brand.
 *   npm run generate-icons
 * Edit brand/icon.svg / brand/maskable.svg / brand/icon-mono.svg and run it again.
 * The SVGs are also copied to the apps' public folders, so /brand is the only source.
 */
import sharp from 'sharp';
import { copyFileSync, mkdirSync } from 'node:fs';
import { fileURLToPath } from 'node:url';
import path from 'node:path';

const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const brand = path.join(root, 'brand');
const webIcons = path.join(root, 'apps/web/public/icons');
const webadminPublic = path.join(root, 'apps/webadmin/public');
mkdirSync(webIcons, { recursive: true });
mkdirSync(webadminPublic, { recursive: true });

for (const file of ['icon.svg', 'maskable.svg', 'icon-mono.svg', 'logo.svg', 'logo-dark.svg']) {
  copyFileSync(path.join(brand, file), path.join(webIcons, file));
}
copyFileSync(path.join(brand, 'icon.svg'), path.join(webadminPublic, 'icon.svg'));

const jobs = [
  { src: 'icon.svg', out: path.join(webIcons, 'icon-192x192.png'), size: 192 },
  { src: 'icon.svg', out: path.join(webIcons, 'icon-512x512.png'), size: 512 },
  { src: 'icon.svg', out: path.join(webIcons, 'favicon-32x32.png'), size: 32 },
  { src: 'maskable.svg', out: path.join(webIcons, 'maskable-512x512.png'), size: 512 },
  // iOS draws its own rounded mask: use the full-bleed version.
  { src: 'maskable.svg', out: path.join(webIcons, 'apple-touch-icon.png'), size: 180 },
  { src: 'icon.svg', out: path.join(webadminPublic, 'favicon.png'), size: 32 },
];

for (const job of jobs) {
  await sharp(path.join(brand, job.src), { density: 512 })
    .resize(job.size, job.size)
    .png()
    .toFile(job.out);
  console.log(`✓ ${path.relative(root, job.out)}`);
}
