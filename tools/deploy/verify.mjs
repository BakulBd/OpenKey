/** Verify the exact static directory that hosting providers and the Docker image ship. */
import assert from 'node:assert/strict';
import { readFileSync, readdirSync } from 'node:fs';

const dist = new URL('../../apps/web/dist/', import.meta.url);
const file = (path) => {
  const url = new URL(path, dist);
  assert(url.href.startsWith(dist.href), `Non-local build path: ${path}`);
  const data = readFileSync(url);
  assert(data.length, `Empty build file: ${path}`);
  return data;
};
const text = (path) => file(path).toString('utf8');
const worker = text('sw.js');
assert.match(worker, /const BUILD_ID = '[0-9a-f]{12}'/);
const entries = JSON.parse(worker.match(/^const PRECACHE = (\[.*\]);$/m)?.[1] ?? 'null');
assert(Array.isArray(entries), 'Missing service-worker precache');
const cache = new Set(entries);
assert.equal(cache.size, entries.length, 'Duplicate precache entries');
let bytes = 0;
for (const entry of cache) {
  assert(
    entry.startsWith('./') && !entry.endsWith('.map') && !['./_headers', './sw.js'].includes(entry),
    `Unexpected precache entry: ${entry}`,
  );
  bytes += file(entry).length;
}
function offline(path) {
  assert(cache.has('./' + path), `Missing from offline build: ${path}`);
}
offline('index.html');
offline('manifest.webmanifest');
for (const { src } of JSON.parse(text('manifest.webmanifest')).icons)
  offline(src.replace(/^\.\//, ''));
for (const dir of ['assets', 'gallery', 'contributors'])
  for (const name of readdirSync(new URL(dir + '/', dist))) {
    if (!name.endsWith('.map')) offline(dir + '/' + name);
  }
for (const name of ['70-openkey.rules', 'install-openkey-udev.sh']) {
  offline('linux/' + name);
  assert(
    file('linux/' + name).equals(readFileSync(new URL('../../udev/' + name, import.meta.url))),
    `Stale Linux download: ${name}`,
  );
}
const index = text('index.html');
assert(!index.includes('__SITE_URL__'), 'Unresolved public URL');
for (const [, src] of index.matchAll(/(?:src|href)="\.\/(assets\/[^"]+)"/g)) offline(src);
const headers = text('_headers');
assert.match(headers, /Permissions-Policy: hid=\(self\)/i);
assert.match(headers, /Content-Security-Policy:/i);
for (const name of ['404.html', 'robots.txt', 'og.png']) file(name);
const links = [...text('sitemap.xml').matchAll(/<loc>([^<]+)<\/loc>/g)].map((m) => m[1]);
assert(links.length > 1, 'Empty sitemap');
const root = links[0];
const paths = new Set();
for (const link of links) {
  assert(link.startsWith(root), `Unexpected sitemap URL: ${link}`);
  const path = link.slice(root.length);
  const html = text(!path || path.endsWith('/') ? path + 'index.html' : path);
  for (const [, url] of html.matchAll(/(?:href|src)="(\/[^"#?]*)/g)) paths.add(url.slice(1));
}
for (const path of paths) file(!path || path.endsWith('/') ? path + 'index.html' : path);
console.log(
  `Verified ${cache.size} offline files (${(bytes / 1048576).toFixed(2)} MiB), Linux downloads, headers and ${links.length} sitemap links.`,
);
