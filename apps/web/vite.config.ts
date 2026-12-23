import { createHash } from 'node:crypto';
import { readdirSync, readFileSync } from 'node:fs';
import { defineConfig, normalizePath } from 'vite';
import type { Plugin } from 'vite';
import react from '@vitejs/plugin-react';
import { headersFile } from '../../tools/deploy/src/headers.js';
import type { HeaderRule } from '../../tools/deploy/src/headers.js';

const pkg = JSON.parse(readFileSync(new URL('../../package.json', import.meta.url), 'utf8')) as {
  version: string;
};

/** Files copied from public/ (not part of the Rollup bundle). */
const PUBLIC_FILES = [
  './manifest.webmanifest',
  './icon.svg',
  './icon-192.png',
  './icon-512.png',
  './icon-maskable-512.png',
  './apple-touch-icon.png',
  ...['gallery', 'contributors'].flatMap((dir) =>
    readdirSync(new URL('./public/' + dir + '/', import.meta.url))
      .sort()
      .filter((name) => /\.(png|gif|webp|jpe?g)$/i.test(name))
      .map((name) => './' + dir + '/' + name),
  ),
];

function serviceWorker(): Plugin {
  return {
    name: 'openkey-service-worker',
    apply: 'build',
    generateBundle(_opts, bundle) {
      const files = Object.keys(bundle).filter(
        (f) =>
          f !== '_headers' &&
          !f.endsWith('.map') &&
          !f.endsWith('.xml') &&
          !f.endsWith('.txt') &&
          f !== '404.html' &&
          f !== 'seo.css' &&
          !f.startsWith('fonts/') &&
          !f.startsWith('brands/') &&
          !f.startsWith('keyboards/') &&
          !f.startsWith('protocols/') &&
          !f.startsWith('guides/'),
      );
      const extras = Object.keys(STATIC_EXTRAS);
      const precache = [
        './index.html',
        ...PUBLIC_FILES,
        ...[...extras, ...files].sort().map((f) => `./${f}`),
      ];
      const template = readFileSync(new URL('./src/sw-template.js', import.meta.url), 'utf8');
      // Icons, rules and HTML can change without any hashed JS file changing.
      const hash = createHash('sha256')
        .update(template)
        .update(SITE_URL)
        .update(readFileSync(new URL('./index.html', import.meta.url)));
      for (const f of PUBLIC_FILES)
        hash.update(f).update(readFileSync(new URL('./public/' + f, import.meta.url)));
      for (const f of extras) hash.update(f).update(readFileSync(STATIC_EXTRAS[f]!.file));
      for (const f of files.sort()) {
        const output = bundle[f]!;
        hash.update(f).update(output.type === 'chunk' ? output.code : output.source);
      }
      const id = hash.digest('hex').slice(0, 12);
      this.emitFile({
        type: 'asset',
        fileName: 'sw.js',
        source: template
          .replace('__BUILD_ID__', id)
          .replace('__PRECACHE__', JSON.stringify([...new Set(precache)])),
      });
    },
  };
}

/**
 * Files served next to the app: the Linux udev rule and its installer (single source: udev/ in the
 * repository) and the `_headers` file for Netlify / Cloudflare Pages (generated from vercel.json).
 * The dev server serves the same files.
 */
const STATIC_EXTRAS: Record<string, { file: URL; type: string }> = {
  'linux/70-openkey.rules': {
    file: new URL('../../udev/70-openkey.rules', import.meta.url),
    type: 'text/plain; charset=utf-8',
  },
  'linux/install-openkey-udev.sh': {
    file: new URL('../../udev/install-openkey-udev.sh', import.meta.url),
    type: 'text/x-shellscript; charset=utf-8',
  },
};

function deployExtras(): Plugin {
  return {
    name: 'openkey-deploy-extras',
    configureServer(server) {
      server.middlewares.use((req, res, next) => {
        const extra = STATIC_EXTRAS[(req.url ?? '').replace(/^\//, '').split('?')[0]!];
        if (!extra) return next();
        res.setHeader('content-type', extra.type);
        res.end(readFileSync(extra.file));
      });
    },
    generateBundle() {
      for (const [fileName, { file }] of Object.entries(STATIC_EXTRAS))
        this.emitFile({ type: 'asset', fileName, source: readFileSync(file) });
      const vercel = JSON.parse(
        readFileSync(new URL('../../vercel.json', import.meta.url), 'utf8'),
      ) as { headers: HeaderRule[] };
      this.emitFile({ type: 'asset', fileName: '_headers', source: headersFile(vercel.headers) });
    },
  };
}

/** Public URL of the deployment, for canonical links, social previews and the sitemap. */
const SITE_URL = (process.env.OPENKEY_SITE_URL ?? 'https://openkey-alpha.vercel.app').replace(
  /\/+$/,
  '',
);

/** Fills the site URL into index.html (static SEO pages, robots.txt & sitemap.xml emit post-build). */
function seo(): Plugin {
  return {
    name: 'openkey-seo',
    transformIndexHtml: (html) => html.replaceAll('__SITE_URL__', SITE_URL),
  };
}

// WebHID needs a secure context: http://localhost in development, HTTPS in production.
export default defineConfig({
  plugins: [react(), serviceWorker(), deployExtras(), seo()],
  base: './',
  define: { __APP_VERSION__: JSON.stringify(pkg.version) },
  server: { host: 'localhost', port: 5173 },
  build: {
    target: 'es2022',
    sourcemap: true,
    // Cache the largest controller families as one chunk. Their shared driver classes must
    // load before the adapters and stay independent of the module that registers them.
    rolldownOptions: {
      output: {
        codeSplitting: {
          includeDependenciesRecursively: false,
          groups: [
            {
              name: 'protocol-base',
              test(id) {
                const path = normalizePath(id);
                return (
                  path.includes('/protocols/src/families/common/') ||
                  path.endsWith('/protocols/src/registry.ts') ||
                  path.endsWith('/hid/src/logging.ts') ||
                  /\/core\/src\/(driver|bytes|state-store|model\/(device|diagnostics))\.ts$/.test(
                    path,
                  )
                );
              },
            },
            // Split between two page chunks, the picture code would import a page and that page the
            // picture code: the gallery was then read before it existed.
            {
              name: 'tft',
              test: (id) => normalizePath(id).includes('/packages/tft/src/'),
            },
            {
              name: 'protocols-ajazz-aula-rk',
              test(id) {
                const path = normalizePath(id);
                if (/\/sonix-aa55\/(web|maker)-index\.json$/.test(path)) return true;
                if (path.endsWith('-data.ts')) return false;
                return /\/families\/(sonix-feature|sonix-aa55|hub-aa55|aula-receiver|by-tech|rk-classic|sparklink|winbond)\/.+\.ts$/.test(
                  path,
                );
              },
            },
          ],
        },
      },
    },
  },
});
