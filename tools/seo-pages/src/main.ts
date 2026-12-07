/**
 * Emits programmatic SEO static HTML pages, seo.css, 404.html, robots.txt, and sitemap.xml
 * into apps/web/dist/ after `vite build`.
 */
import { mkdirSync, writeFileSync } from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { generateSeoFiles } from './generate.js';

const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '../../..');
const DIST = path.join(ROOT, 'apps/web/dist');
const SITE_URL = (process.env.OPENKEY_SITE_URL ?? 'https://openkey-lovat.vercel.app').replace(
  /\/+$/,
  '',
);

const files = generateSeoFiles(SITE_URL);
for (const f of files) {
  const full = path.join(DIST, f.fileName);
  mkdirSync(path.dirname(full), { recursive: true });
  writeFileSync(full, f.source, 'utf8');
}
console.log(`Generated ${files.length} static SEO files in apps/web/dist/ for ${SITE_URL}`);
