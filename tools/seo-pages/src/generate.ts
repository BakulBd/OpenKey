/**
 * Programmatic static SEO page generator for OpenKey.
 *
 * Emits crawlable, zero-JS-required static HTML pages directly from OpenKey's real device
 * databases (`MODEL_GUIDE`, `CATALOG`, `createDefaultRegistry()`, `via-index.json`):
 *  - Brand directories (`/brands/<slug>/`)
 *  - Individual keyboard compatibility pages (`/keyboards/<slug>/`)
 *  - Protocol-family documentation pages (`/protocols/<id>/`)
 *  - High-value topical guides (`/guides/<slug>/`)
 *  - Shared CSP-safe stylesheet (`/seo.css`), branded `/404.html`, `/robots.txt`, `/sitemap.xml`
 *
 * Every page uses honest verification labels (never claiming physical verification where none
 * exists), unique titles/descriptions, canonical URLs, Open Graph & Twitter metadata, and
 * BreadcrumbList + WebPage/TechArticle JSON-LD.
 */
import { existsSync, readFileSync } from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { CATALOG, VIA_PROFILES } from '@openkey/devices/catalog';
import { MODEL_GUIDE } from '@openkey/devices/guide';
import type { GuideEntry } from '@openkey/devices/guide';
import { SERIAL_PROTOCOLS, createDefaultRegistry } from '@openkey/protocols';

const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '../../..');

export interface EmittedSeoFile {
  fileName: string;
  source: string | Uint8Array;
}

export function slugify(input: string): string {
  return input
    .toLowerCase()
    .replace(/&/g, ' and ')
    .replace(/[^a-z0-9]+/g, '-')
    .replace(/^-+|-+$/g, '')
    .slice(0, 80);
}

function esc(s: string): string {
  return s
    .replace(/&/g, '&amp;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;')
    .replace(/"/g, '&quot;')
    .replace(/'/g, '&#39;');
}

function hexId(vendorId: number, productId: number): string {
  return `${vendorId.toString(16).toUpperCase().padStart(4, '0')}:${productId.toString(16).toUpperCase().padStart(4, '0')}`;
}

function brandOgPath(brandSlug: string): string {
  const candidate = path.join(ROOT, 'apps/web/public/og/brands', `${brandSlug}.png`);
  return existsSync(candidate) ? `/og/brands/${brandSlug}.png` : '/og.png';
}

const LEVEL_META: Record<
  GuideEntry['level'],
  { label: string; badgeClass: string; summary: string }
> = {
  verified: {
    label: 'Physically Verified on Hardware',
    badgeClass: 'badge-ok',
    summary:
      'Tested end-to-end on real physical hardware with read-back verification. Writes still show a diff and require confirmation.',
  },
  via: {
    label: 'QMK / VIA / Vial Supported',
    badgeClass: 'badge-ok',
    summary:
      'Configurable directly in the browser over QMK/VIA or Vial Raw HID (layers, keymaps, macros, RGB, encoders, and custom menus).',
  },
  adapter: {
    label: 'Dedicated OpenKey Adapter',
    badgeClass: 'badge-ok',
    summary:
      'Supported through a dedicated OpenKey protocol adapter with explicit safety gates and read-back verification where hardware allows.',
  },
  depends: {
    label: 'Depends on Hardware Revision',
    badgeClass: 'badge-warn',
    summary:
      'This model ships with multiple controller revisions. Supported revisions configure automatically; unverified revisions open read-only in Device Lab.',
  },
  'vendor-only': {
    label: 'Read-Only Inspection Only',
    badgeClass: 'badge-muted',
    summary:
      'No verified open write protocol yet. OpenKey inspects descriptors safely read-only and exports a sanitized diagnostic bundle for community reverse engineering.',
  },
  'nothing-to-configure': {
    label: 'Hardware-Fixed (Nothing to Configure)',
    badgeClass: 'badge-muted',
    summary:
      'This keyboard stores no software-programmable layers or RGB tables; all settings are controlled directly on the keyboard hardware.',
  },
};

/** The app's look (apps/web/src/styles.css) for pages that load no script. */
const SEO_CSS = `@font-face {
  font-family: 'National Park';
  font-weight: 200 800;
  font-display: swap;
  src: url('/fonts/national-park.woff2') format('woff2');
}
@font-face {
  font-family: 'Atkinson Hyperlegible Next';
  font-weight: 200 800;
  font-display: swap;
  src: url('/fonts/atkinson-hyperlegible-next.woff2') format('woff2');
}
:root {
  color-scheme: light dark;
  --bg: #e6e8e6;
  --raised: #f7f8f6;
  --line: #c9cecb;
  --line-strong: #a4aca8;
  --fg: #171b1a;
  --muted: #404846;
  --accent: #0a5a62;
  --accent-side: #063b41;
  --accent-text: #ffffff;
  --ok: #1a7440;
  --warn: #d98a00;
  --off: #535b58;
  --legend: 'National Park', 'Segoe UI', system-ui, sans-serif;
}
@media (prefers-color-scheme: dark) {
  :root {
    --bg: #151817;
    --raised: #1e2220;
    --line: #2f3633;
    --line-strong: #4a524f;
    --fg: #e8ebe9;
    --muted: #b8bfbc;
    --accent: #72c5c3;
    --accent-side: #3f8785;
    --accent-text: #06201f;
    --ok: #5fc98a;
    --warn: #e8a33a;
    --off: #929a97;
  }
}
* { box-sizing: border-box; }
body {
  margin: 0;
  font: 17px/1.6 'Atkinson Hyperlegible Next', 'Segoe UI', system-ui, sans-serif;
  background: var(--bg);
  color: var(--fg);
}
a { color: var(--accent); text-underline-offset: 3px; text-decoration-thickness: 1px; }
a:hover { text-decoration-thickness: 2px; }
:focus-visible { outline: 3px solid var(--accent); outline-offset: 2px; }
.wrap { max-width: 1040px; margin: 0 auto; padding: 20px 20px 64px; }
header.top {
  display: flex;
  flex-wrap: wrap;
  align-items: center;
  justify-content: space-between;
  gap: 14px 24px;
  margin-bottom: 40px;
}
.brand-link {
  display: inline-flex;
  align-items: center;
  gap: 10px;
  font: 700 22px/1 var(--legend);
  color: var(--fg);
  text-decoration: none;
}
.brand-link img { width: 32px; height: 32px; }
nav.top-nav { display: flex; flex-wrap: wrap; align-items: center; gap: 10px 20px; }
nav.top-nav a:not(.cta) { color: var(--fg); text-decoration: none; }
nav.top-nav a:not(.cta):hover { text-decoration: underline; }
/* Buttons are keycaps: a face with a thicker lower edge, pressed down when active. */
.cta, .btn-ghost {
  display: inline-block;
  padding: 10px 16px 13px;
  border-radius: 7px;
  font: 600 17px/1.2 var(--legend);
  text-decoration: none;
}
.cta { background: var(--accent); color: var(--accent-text); box-shadow: inset 0 -4px 0 var(--accent-side); }
.btn-ghost { background: var(--raised); color: var(--fg); box-shadow: inset 0 0 0 1px var(--line-strong), inset 0 -4px 0 var(--line-strong); }
.cta:active, .btn-ghost:active { transform: translateY(2px); }
.crumbs { font-size: 0.88rem; color: var(--muted); margin-bottom: 10px; }
.crumbs a { color: inherit; }
.crumbs a + span { margin: 0 7px; }
h1, h2, h3 { font-family: var(--legend); line-height: 1.15; text-wrap: balance; }
h1 { font-size: clamp(2.1rem, 5vw, 3.3rem); font-weight: 750; line-height: 1.02; margin: 0 0 14px; letter-spacing: -0.01em; }
h2 { font-size: 1.5rem; margin: 48px 0 8px; }
h3 { font-size: 1.1rem; margin: 22px 0 4px; }
.lead { font-size: 1.12rem; color: var(--muted); max-width: 68ch; margin: 0 0 22px; }
p, ul.clean, ol { max-width: 76ch; }
/* A state is a small lamp and a word. */
.badge { display: inline-flex; align-items: center; gap: 7px; margin: 0 20px 12px 0; }
.badge::before { content: ''; width: 9px; height: 9px; border-radius: 2px; background: var(--off); }
.badge-ok::before { background: var(--ok); }
.badge-warn::before { background: var(--warn); }
td .badge { margin: 0; white-space: nowrap; }
.card { border-top: 1px solid var(--line-strong); padding: 4px 0 8px; margin-top: 28px; }
.card > h2:first-child { margin-top: 14px; }
.grid { border-top: 1px solid var(--line-strong); margin: 16px 0; }
.item-card {
  display: grid;
  grid-template-columns: minmax(0, 300px) minmax(0, 1fr);
  gap: 2px 28px;
  align-items: baseline;
  padding: 11px 0;
  border-bottom: 1px solid var(--line);
  color: var(--fg);
  text-decoration: none;
}
.item-card strong { font: 600 1.05rem/1.35 var(--legend); overflow-wrap: anywhere; }
.item-card:hover strong { text-decoration: underline; text-underline-offset: 3px; }
.item-card p { margin: 0; font-size: 0.94rem; color: var(--muted); overflow-wrap: anywhere; }
code, pre { font-family: ui-monospace, SFMono-Regular, Menlo, Consolas, monospace; font-size: 0.88em; }
pre { background: var(--raised); border-radius: 7px; padding: 12px 14px; overflow-x: auto; }
table { width: 100%; border-collapse: collapse; margin: 12px 0; font-size: 0.95rem; }
th, td { text-align: left; padding: 9px 16px 9px 0; border-bottom: 1px solid var(--line); vertical-align: top; }
th { color: var(--muted); font-weight: 600; border-bottom-color: var(--line-strong); }
ul.clean { padding-left: 20px; margin: 8px 0; }
ul.clean li { margin: 5px 0; }
.actions { display: flex; flex-wrap: wrap; gap: 12px; align-items: center; margin: 20px 0; }
footer.foot {
  margin-top: 64px;
  padding-top: 18px;
  border-top: 1px solid var(--line-strong);
  font-size: 0.92rem;
  color: var(--muted);
  display: flex;
  flex-wrap: wrap;
  justify-content: space-between;
  gap: 12px 32px;
}
footer.foot span:first-child { max-width: 52ch; }
@media (max-width: 640px) {
  .item-card { grid-template-columns: minmax(0, 1fr); }
  table { display: block; overflow-x: auto; }
}
`;

/** Fonts are served from the site itself, as in the app (SIL OFL 1.1, apps/web/src/fonts/OFL.txt). */
const FONTS: [served: string, file: string][] = [
  ['national-park', 'national-park-latin-wght-normal'],
  ['atkinson-hyperlegible-next', 'atkinson-hyperlegible-next-latin-wght-normal'],
];

/** Search results cut titles at about 60 characters and descriptions at about 160. */
const TITLE_MAX = 65;
const DESCRIPTION_MAX = 158;

/** Shortens a text at a word, so nothing ends in the middle of one. */
export function clip(text: string, max: number): string {
  if (text.length <= max) return text;
  return `${text.slice(0, max - 1).replace(/[\s,;:.(–—/-]+\S*$/, '')}…`;
}

/** The first wording that fits a search result, with the site name; the last one is shortened. */
function fitTitle(...wordings: string[]): string {
  const site = ' · OpenKey';
  const fits = wordings.find((w) => w.length + site.length <= TITLE_MAX);
  return (fits ?? clip(wordings.at(-1)!, TITLE_MAX - site.length)) + site;
}

const plural = (n: number, one: string) => `${n} ${one}${n === 1 ? '' : 's'}`;

interface PageOpts {
  siteUrl: string;
  canonicalPath: string; // e.g. '/brands/ajazz/'
  title: string;
  description: string;
  ogImage?: string;
  breadcrumbs: { name: string; path: string }[];
  bodyHtml: string;
  jsonLdExtra?: Record<string, unknown>;
  noindex?: boolean;
}

function renderLayout(opts: PageOpts): string {
  const canonical = `${opts.siteUrl}${opts.canonicalPath}`;
  const description = clip(opts.description, DESCRIPTION_MAX);
  const ogImg = `${opts.siteUrl}${opts.ogImage ?? '/og.png'}`;
  const breadcrumbLd = {
    '@type': 'BreadcrumbList',
    itemListElement: opts.breadcrumbs.map((b, i) => ({
      '@type': 'ListItem',
      position: i + 1,
      name: b.name,
      item: `${opts.siteUrl}${b.path}`,
    })),
  };
  const graph: Record<string, unknown>[] = [breadcrumbLd];
  if (opts.jsonLdExtra) graph.push(opts.jsonLdExtra);
  const ldJson = JSON.stringify({ '@context': 'https://schema.org', '@graph': graph });
  const crumbsHtml = opts.breadcrumbs
    .map((b, i) =>
      i === opts.breadcrumbs.length - 1
        ? `<span>${esc(b.name)}</span>`
        : `<a href="${esc(b.path)}">${esc(b.name)}</a><span>/</span>`,
    )
    .join('');

  return `<!doctype html>
<html lang="en">
<head>
  <meta charset="UTF-8" />
  <meta name="viewport" content="width=device-width, initial-scale=1.0" />
  <title>${esc(opts.title)}</title>
  <meta name="description" content="${esc(description)}" />
  <meta name="robots" content="${opts.noindex ? 'noindex, follow' : 'index, follow, max-image-preview:large, max-snippet:-1'}" />
  <meta name="theme-color" content="#151817" media="(prefers-color-scheme: dark)" />
  <meta name="theme-color" content="#e6e8e6" media="(prefers-color-scheme: light)" />
  <link rel="canonical" href="${esc(canonical)}" />
  <meta property="og:type" content="article" />
  <meta property="og:site_name" content="OpenKey" />
  <meta property="og:title" content="${esc(opts.title)}" />
  <meta property="og:description" content="${esc(description)}" />
  <meta property="og:url" content="${esc(canonical)}" />
  <meta property="og:image" content="${esc(ogImg)}" />
  <meta property="og:image:type" content="image/png" />
  <meta property="og:image:width" content="1200" />
  <meta property="og:image:height" content="630" />
  <meta name="twitter:card" content="summary_large_image" />
  <meta name="twitter:title" content="${esc(opts.title)}" />
  <meta name="twitter:description" content="${esc(description)}" />
  <meta name="twitter:image" content="${esc(ogImg)}" />
  <link rel="icon" href="/icon.svg" type="image/svg+xml" />
  <link rel="stylesheet" href="/seo.css" />
  <script type="application/ld+json">${ldJson}</script>
</head>
<body>
  <div class="wrap">
    <header class="top">
      <a class="brand-link" href="/">
        <img src="/icon.svg" alt="OpenKey" width="28" height="28" />
        <span>OpenKey</span>
      </a>
      <nav class="top-nav" aria-label="OpenKey directory">
        <a href="/brands/">Brands</a>
        <a href="/keyboards/">Keyboards</a>
        <a href="/protocols/">Protocols</a>
        <a href="/guides/">Guides</a>
        <a class="cta" href="/">Open Configurator</a>
      </nav>
    </header>
    <nav class="crumbs" aria-label="Breadcrumb">${crumbsHtml}</nav>
    <main>
      ${opts.bodyHtml}
    </main>
    <footer class="foot">
      <span>OpenKey — MIT-licensed, local-first WebHID keyboard configurator. No account, no telemetry.</span>
      <span>
        <a href="/">Configurator</a> ·
        <a href="/brands/">Brands</a> ·
        <a href="/protocols/">Protocols</a> ·
        <a href="/guides/">Guides</a> ·
        <a href="https://github.com/BakulBd/openkey" rel="noopener noreferrer">GitHub</a>
      </span>
    </footer>
  </div>
</body>
</html>
`;
}

/** Keyboard pages that got another address when their entry was split or renamed. */
const MOVED_KEYBOARDS = [
  ['mchose-ace-60-pro-ace-68-jet-75-gx87', 'mchose-gx87', 'MCHOSE GX87'],
  ['pfu-hhkb-professional-hybrid', 'hhkb-professional-hybrid', 'HHKB Professional Hybrid'],
] as const;

export function generateSeoFiles(siteUrl: string): EmittedSeoFile[] {
  const base = siteUrl.replace(/\/+$/, '');
  const lastmod = new Date().toISOString().slice(0, 10);
  const registry = createDefaultRegistry();
  const adapters = registry.list();
  const protocols = [...adapters, ...SERIAL_PROTOCOLS];
  const viaRaw = JSON.parse(
    readFileSync(path.join(ROOT, 'packages/devices/src/via-index.json'), 'utf8'),
  ) as { boards?: unknown[] };
  const viaCount = Array.isArray(viaRaw.boards) ? viaRaw.boards.length : 2021;

  const files: EmittedSeoFile[] = [];
  const sitemapUrls: { path: string; priority: string; freq: string }[] = [
    { path: '/', priority: '1.0', freq: 'weekly' },
  ];

  const emitHtml = (
    canonicalPath: string,
    html: string,
    opts?: { inSitemap?: boolean; priority?: string; freq?: string },
  ) => {
    const fileName =
      canonicalPath === '/404.html' ? '404.html' : `${canonicalPath.replace(/^\/+/, '')}index.html`;
    files.push({ fileName, source: html });
    if (opts?.inSitemap !== false && canonicalPath !== '/404.html') {
      sitemapUrls.push({
        path: canonicalPath,
        priority: opts?.priority ?? '0.7',
        freq: opts?.freq ?? 'monthly',
      });
    }
  };

  files.push({ fileName: 'seo.css', source: SEO_CSS });
  for (const [served, file] of FONTS)
    files.push({
      fileName: `fonts/${served}.woff2`,
      source: readFileSync(path.join(ROOT, `apps/web/src/fonts/${file}.woff2`)),
    });
  // The font licence asks for its text next to every copy of the fonts.
  files.push({
    fileName: 'fonts/OFL.txt',
    source: readFileSync(path.join(ROOT, 'apps/web/src/fonts/OFL.txt'), 'utf8'),
  });

  const wirelessModels = [
    ...new Set(
      CATALOG.filter(
        (e) =>
          e.link !== 'usb' &&
          !['research', 'unsupported'].includes(e.status) &&
          !/mouse|battery only/i.test(e.model),
      ).map((e) => `${e.brand} ${e.model}`),
    ),
  ].sort((a, b) => a.localeCompare(b));

  // 1. Pillar Guides
  const guides: {
    slug: string;
    title: string;
    h1: string;
    description: string;
    bodyHtml: string;
  }[] = [
    {
      slug: 'bluetooth-or-cable',
      title: 'Bluetooth or Cable? Changing Keyboard Settings · OpenKey',
      h1: 'Bluetooth or cable? Why keyboard settings need USB',
      description:
        'Over Bluetooth a keyboard can type, but its lighting, keys and macros are changed through the USB cable. How to switch to the cable in three steps.',
      bodyHtml: `
        <h1>Bluetooth or cable? Why keyboard settings need USB</h1>
        <p class="lead">For typing, use whichever you like. To change keys, lighting or macros, plug in the USB cable: over Bluetooth, most keyboards offer the computer typing and nothing else.</p>
        <h2>Switch to the cable in three steps</h2>
        <ol>
          <li><strong>Plug in the USB cable.</strong> Use the one that came with the keyboard if you can. Some cables only charge and carry no data.</li>
          <li><strong>Switch the keyboard to wired.</strong> Look for a small switch on the back or side, often marked USB, Cable or Off. Without one, the keyboard changes over by itself or with an Fn shortcut from its manual.</li>
          <li><strong>Open OpenKey and press “Connect keyboard”.</strong> The browser shows a list. The wired entry usually has no “BT”, “5.0” or “2.4G” in its name.</li>
        </ol>
        <div class="actions">
          <a class="cta" href="/">Connect a keyboard</a>
          <a class="btn-ghost" href="/#doctor">Check my connection</a>
        </div>
        <h2>What each connection can do</h2>
        <table>
          <thead><tr><th>Connection</th><th>Typing</th><th>Changing settings</th></tr></thead>
          <tbody>
            <tr><td>USB cable</td><td>Yes</td><td>Yes, on supported keyboards</td></tr>
            <tr><td>2.4 GHz receiver</td><td>Yes</td><td>Only on some keyboards, and often only part of the settings</td></tr>
            <tr><td>Bluetooth</td><td>Yes</td><td>Almost never</td></tr>
          </tbody>
        </table>
        <h2>Keyboards that answer without the cable</h2>
        <p>OpenKey has a way to talk to these over their receiver or Bluetooth. Expect fewer settings than over USB, and press a key first if the keyboard is asleep.</p>
        <ul>
          ${wirelessModels.map((m) => `<li>${esc(m)}</li>`).join('')}
        </ul>
        <h2>The keyboard is not in the browser’s list</h2>
        <p>Over Bluetooth this is normal: the browser keeps plain typing devices out of the list. With the cable in, check that the switch is on wired, try another cable or USB port, and close the keyboard maker’s own software. On Linux, do the <a href="/guides/linux-keyboard-configurator/">one-time setup</a>.</p>
        <h2>Going back to Bluetooth</h2>
        <p>Unplug the cable and move the switch back. Most keyboards save their settings on board, so your changes stay.</p>
      `,
    },
    {
      slug: 'typing-practice',
      title: 'Learn Touch Typing and Test Your Speed, Free · OpenKey',
      h1: 'Learn to type with ten fingers',
      description:
        'A free typing course in the browser: short lessons for every finger, a typing speed test, and practice made from the keys you miss. No account.',
      bodyHtml: `
        <h1>Learn to type with ten fingers</h1>
        <p class="lead">Fast typing is mostly not looking down. Each finger has its own keys, and after a while the hands know them. OpenKey teaches this in short lessons and shows which finger to use for every letter. It works with any keyboard; nothing has to be connected.</p>
        <div class="actions">
          <a class="cta" href="/#typing">Start the first lesson</a>
          <a class="btn-ghost" href="/#typing">Test my speed</a>
        </div>
        <h2>Which finger presses which key</h2>
        <p>Rest your fingers on A S D F and J K L ;. The small bumps on F and J let you find this row without looking. This is the US layout:</p>
        <table>
          <thead><tr><th>Finger</th><th>Left hand</th><th>Right hand</th></tr></thead>
          <tbody>
            <tr><td>Little finger</td><td>1 Q A Z, Tab, Shift</td><td>0 P ; /, Enter, Shift</td></tr>
            <tr><td>Ring finger</td><td>2 W S X</td><td>9 O L .</td></tr>
            <tr><td>Middle finger</td><td>3 E D C</td><td>8 I K ,</td></tr>
            <tr><td>Index finger</td><td>4 5 R T F G V B</td><td>6 7 Y U H J N M</td></tr>
            <tr><td>Thumb</td><td colspan="2">Space</td></tr>
          </tbody>
        </table>
        <h2>How to practise</h2>
        <ol>
          <li><strong>Ten minutes a day beats an hour on Sunday.</strong> The fingers learn between the sessions.</li>
          <li><strong>Go slowly enough to hit the right key.</strong> Speed comes by itself; wrong movements have to be unlearned.</li>
          <li><strong>Look at the screen, not at your hands.</strong> The drawing on the page shows the next key and the finger for it.</li>
          <li><strong>Repeat the keys you miss.</strong> OpenKey remembers them in your browser and can make a practice text out of them.</li>
        </ol>
        <h2>What the speed test measures</h2>
        <p>Typing speed is given in words per minute, where a word is five characters, spaces included. The test also shows how many key presses were right the first time. Lessons follow US, UK, German, French, Spanish, Russian, Dvorak and Colemak layouts.</p>
        <h2>Is it private?</h2>
        <p>Yes. The page runs in your browser. What you type and your results are not sent anywhere.</p>
        <h2>Some letters appear twice, or not at all</h2>
        <p>If one key press gives two letters, the switch may be dirty or worn. Check it in the <a href="/guides/keyboard-tester-latency/">keyboard tester</a>.</p>
      `,
    },
    {
      slug: 'hall-effect-keyboards',
      title: 'Hall Effect Keyboards: Actuation and Rapid Trigger · OpenKey',
      h1: 'Hall Effect & Magnetic Keyboard Configuration in the Browser',
      description:
        'Configure per-key actuation (0.05–4.0 mm), Rapid Trigger, Continuous RT, SOCD, deadzones, and 8000 Hz polling on Linux, macOS, and Windows over WebHID, without the vendor’s software.',
      bodyHtml: `
        <h1>Hall Effect &amp; Magnetic Keyboard Configuration in the Browser</h1>
        <p class="lead">Adjust magnetic switch actuation distance, Rapid Trigger sensitivity, Continuous RT, SOCD / Snap Tap, and top/bottom deadzones directly in Chromium browsers on Linux, Windows, and macOS.</p>
        <div class="actions">
          <a class="cta" href="/#actuation">Open Actuation Studio</a>
          <a class="btn-ghost" href="/#connect">Try Hall-Effect Demos</a>
        </div>
        <div class="card">
          <h2>Supported Hall-Effect Protocol Families</h2>
          <table>
            <thead><tr><th>Brand / Lineup</th><th>Adapter</th><th>Capabilities</th></tr></thead>
            <tbody>
              <tr><td><a href="/brands/royal-kludge/">Royal Kludge SparkLink KB2 (27 PIDs incl. RK C87 HE)</a></td><td><a href="/protocols/sparklink/">sparklink</a></td><td>Exact micron actuation (0.05–3.50 mm, fixing RK's Linux 10× scaling bug), Rapid Trigger, SOCD, Mod Tap, Toggle Key, DKS, deadzones, 8000 Hz polling, 4 profiles</td></tr>
              <tr><td><a href="/brands/madlions/">MADLIONS / FGG (25 models: MAD60/68 HE, FIRE68, MAG68)</a></td><td><a href="/protocols/madlions/">madlions</a></td><td>Per-key actuation (0.05–3.40 mm), Rapid Trigger, global &amp; per-key RGB, 4-layer keymaps, Win lock, Game mode</td></tr>
              <tr><td><a href="/brands/ajazz/">AJAZZ HE (AK680 MAX / PRO, AK820 MAX HE, ALUX, AK980 MAX)</a></td><td><a href="/protocols/sonix-aa55/">sonix-aa55</a></td><td>Per-key actuation, Rapid Trigger, Continuous RT, 1000–8000 Hz polling, macros, RGB</td></tr>
              <tr><td><a href="/brands/monsgeek/">Akko &amp; MonsGeek HE / TMR (FUN60, M1 V5 TMR)</a></td><td><a href="/protocols/royuan/">royuan</a></td><td>ROYUAN gen2 / RY5088 magnetism commands (0xE5/0x65), RGB, keymaps</td></tr>
              <tr><td><a href="/brands/dareu/">Dareu COOL 68 HE</a></td><td><a href="/protocols/by-tech-v3/">by-tech-v3</a></td><td>Actuation, Rapid Trigger, 1000–8000 Hz polling, 19 RGB effects, Per-Key RGB, 3 layers, 16 macros</td></tr>
              <tr><td><a href="/brands/mchose/">MCHOSE Ace 68 Air III, Ace 68 V2 III, Mix 87 III</a></td><td><a href="/protocols/mchose/">mchose</a></td><td>Per-key actuation, Rapid Trigger, SOCD, DKS, tap-hold, key maps, macros, per-key lighting, profiles, polling rate</td></tr>
              <tr><td><a href="/brands/redragon/">Redragon K721WRB, Wraith W75</a></td><td><a href="/protocols/m484/">m484</a></td><td>Per-key actuation, Rapid Trigger, lighting effects, key maps, polling rate</td></tr>
              <tr><td><a href="/brands/hhkb/">HHKB Studio</a></td><td><a href="/protocols/hhkb-studio/">hhkb-studio</a></td><td>Key maps on four layers and four profiles</td></tr>
              <tr><td><a href="/brands/redragon/">Redragon K617, K614, K618, K530 Pro, K633, K641, K652 Pro, KS82-B</a></td><td><a href="/protocols/sinowealth-pages/">sinowealth-pages</a></td><td>21 lighting effects, exact colours, per-key colours</td></tr>
              <tr><td><a href="/brands/g-come/">G-COME Raven68 HE, Raven61 HE</a></td><td><a href="/protocols/raven68/">raven68</a></td><td>Key maps, macros, advanced keys, lighting, actuation, Rapid Trigger</td></tr>
              <tr><td><a href="/brands/hhkb/">HHKB Professional Hybrid</a></td><td><a href="/protocols/topre/">topre</a></td><td>Key maps of the Japanese layout; model and DIP switches of the others</td></tr>
              <tr><td><a href="/brands/everglide/">Everglide AE64 Max, AE64 Pro; Wuque Studio BABAO60 HE</a></td><td><a href="/protocols/wuque/">wuque</a></td><td>Key maps, actuation, Rapid Trigger, lighting</td></tr>
              <tr><td><a href="/brands/steelseries/">SteelSeries Apex Pro Mini</a></td><td><a href="/protocols/steelseries-apex/">steelseries-apex</a></td><td>Per-key colours, actuation, Rapid Trigger</td></tr>
              <tr><td><a href="/brands/mchose/">MCHOSE Ace 60, Ace 68, Ace 75, Jet 75, Mix 87, G75 V2, G87 V2, K87S, K99 V3, ZERO 75X</a></td><td><a href="/protocols/mchose/">mchose</a></td><td>Key maps, actuation, Rapid Trigger, per-key colours</td></tr>
              <tr><td><a href="/brands/kreo/">Kreo Hive 75, Swarm, Hive 65</a></td><td><a href="/protocols/evision-v2/">evision-v2</a></td><td>Lighting effects, per-key colours</td></tr>
              <tr><td><a href="/brands/zuoya/">Zuoya HE30, Epomaker HE30</a></td><td><a href="/protocols/raven68/">raven68</a></td><td>Key maps, macros, advanced keys, lighting, actuation, Rapid Trigger</td></tr>
              <tr><td><a href="/brands/skyloong/">Skyloong GK61, GK64, GK84, SK61 and the rest of the GK6X series</a></td><td><a href="/protocols/gk6x/">gk6x</a></td><td>Key maps on four layers, macros, a colour for each key</td></tr>
              <tr><td><a href="/brands/chilkey/">Chilkey Slice75 HE</a></td><td><a href="/protocols/sparklink/">sparklink</a></td><td>Actuation and Rapid Trigger in steps of 0.02 mm, key maps on four layers, per-key colours, polling rate, four profiles</td></tr>
              <tr><td><a href="/brands/razer/">Razer Huntsman V3 Pro, TKL, Mini and 8KHz</a></td><td><a href="/protocols/razer-chroma/">razer-chroma</a></td><td>Actuation, Rapid Trigger, one Snap Tap pair, lighting effects and per-key colours</td></tr>
              <tr><td><a href="/brands/ajazz/">AJAZZ AK680 V3</a></td><td><a href="/protocols/xsyd/">xsyd</a></td><td>Per-key actuation, Rapid Trigger, dead zones, SOCD, DKS, tap-hold, macros, key maps on four layers, per-key colours, polling rate up to 8000 Hz</td></tr>
              <tr><td><a href="/brands/aula/">AULA WIN 60 SE</a></td><td><a href="/protocols/photonlink/">photonlink</a></td><td>Per-key actuation, Rapid Trigger, dead zones, SOCD, DKS, tap-hold, key maps, macros, per-key lighting, 125–8000 Hz polling</td></tr>
              <tr><td><a href="/brands/drunkdeer/">DrunkDeer A75, A75 Pro, X60</a> &amp; <a href="/brands/nuphy/">NuPhy HE</a></td><td><a href="/protocols/drunkdeer/">drunkdeer</a></td><td>Per-key actuation, Rapid Trigger, dead zones, SOCD, tap-hold, key maps, macros, per-key lighting</td></tr>
              <tr><td><a href="/brands/drunkdeer/">DrunkDeer first series (A75, G75, G65, G60)</a></td><td><a href="/protocols/drunkdeer-classic/">drunkdeer-classic</a></td><td>Per-key actuation, Rapid Trigger, key maps, per-key lighting</td></tr>
              <tr><td><a href="/protocols/hmk/">libhmk Open-Source HE Firmware</a></td><td><a href="/protocols/hmk/">hmk</a></td><td>Dynamic layout, keymaps, per-key actuation, Rapid Trigger</td></tr>
            </tbody>
          </table>
        </div>
        <div class="card">
          <h2>Hardware Safety &amp; Honest Verification</h2>
          <p>OpenKey never sends firmware-flashing, bootloader DFU, or destructive factory-wipe packets. Every supported write is shown as a diff before transmission and verified via hardware read-back wherever the controller supports reading state.</p>
        </div>
      `,
    },
    {
      slug: 'linux-keyboard-configurator',
      title: 'Keyboard Configurator for Linux, Without Wine · OpenKey',
      h1: 'Configure Gaming & Mechanical Keyboards Natively on Linux',
      description:
        'Set up AJAZZ, Royal Kludge, AULA, Akko, Keychron, Razer and VIA keyboards on Ubuntu, Fedora and Arch in the browser. One command, no Wine, no virtual machine.',
      bodyHtml: `
        <h1>Configure Gaming &amp; Mechanical Keyboards Natively on Linux</h1>
        <p class="lead">Most keyboard makers only ship Windows Electron apps. OpenKey communicates directly with your keyboard over Linux <code>hidraw</code> through Chromium WebHID — no Wine, no virtual machines, no root daemon.</p>
        <div class="actions">
          <a class="cta" href="/#doctor">Run Connection Doctor</a>
          <a class="btn-ghost" href="/linux/install-openkey-udev.sh">Download Linux udev Installer</a>
        </div>
        <div class="card">
          <h2>One-Command Linux udev Setup (569 Keyboards Covered)</h2>
          <p>Linux restricts raw HID write access by default. Install OpenKey's minimal, model-scoped <code>hidraw</code> udev rule (never world-writable <code>0666</code> — uses <code>MODE="0660", TAG+="uaccess"</code>):</p>
          <pre>curl -fsSL ${esc(base)}/linux/install-openkey-udev.sh | sudo sh</pre>
          <p>Unplug and replug your USB keyboard once, then open OpenKey in Chrome, Chromium, Brave, Vivaldi, or Edge. Flatpak Chromium users should grant <code>--device=all</code> or use the native distro package.</p>
        </div>
        <div class="card">
          <h2>Troubleshooting on Arch / CachyOS / Fedora / Ubuntu</h2>
          <ul class="clean">
            <li><strong>Device listed but fails to open:</strong> Verify <code>/etc/udev/rules.d/70-openkey.rules</code> is installed and reload with <code>sudo udevadm control --reload-rules &amp;&amp; sudo udevadm trigger</code>.</li>
            <li><strong>RK C87 HE actuation bug:</strong> OpenKey encodes travel in exact microns directly on Linux WebHID, avoiding the 10× sensitivity bug reported in RK's web driver.</li>
            <li><strong>Unknown or unlisted USB ID:</strong> Pass <code>--device VID:PID</code> to the installer script or inspect read-only in <a href="/#lab">Device Lab</a>.</li>
          </ul>
        </div>
      `,
    },
    {
      slug: 'via-vial-qmk-zmk',
      title: 'VIA, Vial, QMK and ZMK in One Browser App · OpenKey',
      h1: 'VIA, Vial, QMK & ZMK Studio in One Local-First Browser App',
      description:
        'Remap layers, encoders, macros, tap dance, combos, key overrides, QMK settings, and ZMK Studio wireless split layouts across 2,021+ VIA keyboards without an account.',
      bodyHtml: `
        <h1>VIA, Vial, QMK &amp; ZMK Studio in One Local-First Browser App</h1>
        <p class="lead">OpenKey natively speaks VIA (v9–v12), Vial (LZMA dynamic definitions), QMK Raw HID (<code>0xFF60/0x61</code>), and ZMK Studio RPC over Web Serial — covering ${viaCount.toLocaleString('en-US')}+ indexed VIA boards and custom split keyboards.</p>
        <div class="actions">
          <a class="cta" href="/">Connect VIA / Vial / ZMK Board</a>
          <a class="btn-ghost" href="/protocols/qmk-via/">QMK / VIA Protocol Docs</a>
        </div>
        <div class="card">
          <h2>What Works Across Open-Source Firmwares</h2>
          <ul class="clean">
            <li><strong>VIA (${viaCount.toLocaleString('en-US')} indexed USB IDs):</strong> Every layer keymap, rotary encoders, macros, QMK RGB lighting, layout options, and custom manufacturer menus — load definitions from a local JSON file, QMK <code>info.json</code>, or 1-click VIA fetch.</li>
            <li><strong>Vial:</strong> Automatic on-board LZMA definition decompression, Tap Dance, Combos, Key Overrides, QMK Settings, and hardware security unlock.</li>
            <li><strong>ZMK Studio (Web Serial):</strong> Wireless &amp; Bluetooth split keyboards (Corne, Sofle, Lily58, etc.) configured cleanly over USB serial after pressing the physical Studio unlock key.</li>
          </ul>
        </div>
      `,
    },
    {
      slug: 'keyboard-tester-latency',
      title: 'Online Keyboard Tester: Keys, Chatter, Polling Rate · OpenKey',
      h1: 'Online Keyboard Tester, Switch Chatter & 8000 Hz Polling Lab',
      description:
        'Test every key switch, N-key rollover (NKRO), double-click switch chatter, and real USB polling rate (125–8000 Hz) locally in your browser without tracking.',
      bodyHtml: `
        <h1>Online Keyboard Tester, Switch Chatter &amp; 8000 Hz Polling Lab</h1>
        <p class="lead">Diagnose faulty hot-swap switches, verify N-key rollover, detect sub-20 ms mechanical switch chatter, and measure real key event intervals directly in your browser — works with any keyboard on any OS.</p>
        <div class="actions">
          <a class="cta" href="/#tester">Open Keyboard Tester</a>
          <a class="btn-ghost" href="/#latency">Open Latency Lab</a>
        </div>
        <div class="card">
          <h2>Built-In Diagnostic Tools</h2>
          <ul class="clean">
            <li><strong>Keyboard Tester:</strong> Full ANSI/ISO key matrix highlight, simultaneous pressed-key counter (NKRO test), and automatic switch-chatter warnings.</li>
            <li><strong>Latency &amp; Polling Lab:</strong> Measures real inter-event intervals and key-hold duration histograms to verify 1000 Hz, 4000 Hz, and 8000 Hz modes.</li>
            <li><strong>Device Lab:</strong> Read-only HID descriptor inspection and sanitized diagnostic JSON export for contributing new keyboard support.</li>
          </ul>
        </div>
      `,
    },
    {
      slug: 'rgb-macros-tft-screen',
      title: 'Per-Key RGB, Macros and Keyboard Screen GIFs · OpenKey',
      h1: 'Per-key lighting, macros and pictures for your keyboard’s screen',
      description:
        'Paint every key, record macros, and put GIFs or 64 ready-made animations on the screens of the AJAZZ AK820 Pro / MAX and Zuoya GMK87, in the browser.',
      bodyHtml: `
        <h1>Per-key lighting, macros and pictures for your keyboard’s screen</h1>
        <p class="lead">Paint every key in its own colour, record macros, and put an animation, your own GIF or your name on the small screen of your keyboard. You can look through the animations and save them without a keyboard.</p>
        <div class="actions">
          <a class="cta" href="/#gallery">Look through the animations</a>
          <a class="btn-ghost" href="/keyboards/zuoya-gmk87/">Zuoya GMK87 Guide</a>
          <a class="btn-ghost" href="/keyboards/ajazz-ak820/">AJAZZ AK820 Guide</a>
        </div>
        <div class="card">
          <h2>What you can do</h2>
          <ul class="clean">
            <li><strong>Choose from 64 animations.</strong> A typing cat, a koi pond, a view from a train, festive lights and many more. They loop without a jump and fit 128×128 (AK820) and 240×135 (GMK87, AULA) screens.</li>
            <li><strong>Use your own picture or name.</strong> Drop in a PNG, JPG, WebP or GIF, crop it to the screen, change its speed or let it run there and back. Or type your name and pick one of 16 styles. Everything can be saved as a GIF or PNG.</li>
            <li><strong>Paint the keys.</strong> Colour them one by one, or start from a rainbow, a wave, a spiral or highlighted WASD keys.</li>
          </ul>
        </div>
      `,
    },
  ];

  emitHtml(
    '/guides/',
    renderLayout({
      siteUrl: base,
      canonicalPath: '/guides/',
      title: 'Keyboard Guides: Cable, Linux, Hall Effect, VIA, RGB · OpenKey',
      description:
        'Short guides: connecting by cable or Bluetooth, Linux setup, Hall-effect actuation, VIA, Vial, QMK and ZMK, key testing, per-key RGB and keyboard screens.',
      breadcrumbs: [
        { name: 'Home', path: '/' },
        { name: 'Guides', path: '/guides/' },
      ],
      bodyHtml: `
        <h1>OpenKey Keyboard Guides</h1>
        <p class="lead">How to configure mechanical and Hall-effect keyboards directly in the browser over WebHID and Web Serial.</p>
        <div class="grid">
          ${guides
            .map(
              (g) => `<a class="item-card" href="/guides/${g.slug}/">
                <strong>${esc(g.h1)}</strong>
                <p>${esc(g.description)}</p>
              </a>`,
            )
            .join('')}
        </div>
      `,
    }),
    { priority: '0.9', freq: 'weekly' },
  );

  for (const g of guides) {
    emitHtml(
      `/guides/${g.slug}/`,
      renderLayout({
        siteUrl: base,
        canonicalPath: `/guides/${g.slug}/`,
        title: g.title,
        description: g.description,
        breadcrumbs: [
          { name: 'Home', path: '/' },
          { name: 'Guides', path: '/guides/' },
          { name: g.h1, path: `/guides/${g.slug}/` },
        ],
        jsonLdExtra: {
          '@type': 'TechArticle',
          headline: g.h1,
          description: g.description,
          url: `${base}/guides/${g.slug}/`,
          author: { '@type': 'Organization', name: 'OpenKey' },
        },
        bodyHtml: g.bodyHtml,
      }),
      { priority: '0.9', freq: 'weekly' },
    );
  }

  // 2. Group MODEL_GUIDE by brand
  const byBrand = new Map<string, GuideEntry[]>();
  const profiles = VIA_PROFILES.map((p): GuideEntry => ({
    brand: p.brand,
    model: p.model,
    group: 'via',
    level: 'via',
    adapters: ['qmk-via'],
    note: `The built-in layout for ${p.name} has ${p.keys} keys and ${p.layers.length} layers. Connect by USB cable and check for ID ${p.id}. ${p.encoderSlot === null ? '' : 'The knob supports turn assignments when firmware reports both directions. '}${p.launcher ? 'Wireless sleep settings appear when firmware confirms support. ' : ''}${p.magnetic ? 'The active profile supports actuation and Rapid Trigger when the keyboard confirms Keychron analog matrix v4. ' : ''}This community profile has simulator coverage. Physical testing is pending.`,
    revisions: [
      {
        name: 'RGB · USB',
        chip: 'QMK firmware',
        adapter: 'qmk-via',
        ids: [p.id],
        status: 'community',
        tell: 'Confirm the layout and USB ID before enabling experimental writes.',
      },
    ],
  }));
  for (const entry of [...MODEL_GUIDE, ...profiles]) {
    const list = byBrand.get(entry.brand) ?? [];
    list.push(entry);
    byBrand.set(entry.brand, list);
  }
  const sortedBrands = [...byBrand.entries()].sort((a, b) => a[0].localeCompare(b[0]));

  emitHtml(
    '/brands/',
    renderLayout({
      siteUrl: base,
      canonicalPath: '/brands/',
      title: `${sortedBrands.length} Supported Keyboard Brands · OpenKey`,
      description: `${sortedBrands.length} keyboard brands and what OpenKey can change on each: AJAZZ, Royal Kludge, AULA, Akko, MonsGeek, Keychron, Corsair, Razer, Logitech, Wooting and more.`,
      breadcrumbs: [
        { name: 'Home', path: '/' },
        { name: 'Brands', path: '/brands/' },
      ],
      bodyHtml: `
        <h1>Keyboard Brands Directory</h1>
        <p class="lead">Every brand below links to what works on each hardware revision, taken from OpenKey's hardware guide (${MODEL_GUIDE.length} model families, ${profiles.length} built-in VIA layouts, ${CATALOG.length} cataloged USB IDs, and ${viaCount.toLocaleString('en-US')} indexed VIA keyboards).</p>
        <div class="grid">
          ${sortedBrands
            .map(([brand, entries]) => {
              const bSlug = slugify(brand);
              const configurable = entries.filter((e) => e.level !== 'vendor-only').length;
              return `<a class="item-card" href="/brands/${bSlug}/">
                <strong>${esc(brand)}</strong>
                <p>${entries.length} listed model${entries.length === 1 ? '' : 's'} · ${configurable} configurable in browser</p>
              </a>`;
            })
            .join('')}
        </div>
      `,
    }),
    { priority: '0.9', freq: 'weekly' },
  );

  // Track unique keyboard slugs cleanly
  const usedKbSlugs = new Set<string>();
  const keyboardListHtml: string[] = [];

  for (const [brand, entries] of sortedBrands) {
    const bSlug = slugify(brand);
    const ogImg = brandOgPath(bSlug);
    const brandAdapterIds = [...new Set(entries.flatMap((e) => e.adapters))];
    const brandCatalog = CATALOG.filter((c) => c.brand.toLowerCase() === brand.toLowerCase());

    const rowsHtml = entries
      .map((entry) => {
        let kbSlug = slugify(`${entry.brand}-${entry.model}`);
        if (usedKbSlugs.has(kbSlug)) kbSlug = `${kbSlug}-${usedKbSlugs.size}`;
        usedKbSlugs.add(kbSlug);

        const lvl = LEVEL_META[entry.level];
        const allIds = [...new Set((entry.revisions ?? []).flatMap((r) => r.ids))];
        const kbPath = `/keyboards/${kbSlug}/`;
        const builtIn = profiles.includes(entry);
        keyboardListHtml.push(
          `<a class="item-card" href="${kbPath}"><strong>${esc(entry.brand)} ${esc(entry.model)}</strong><p>${esc(lvl.label)}${allIds.length ? ` · ${allIds.slice(0, 3).join(', ')}` : ''}</p></a>`,
        );

        // Emit individual keyboard compatibility page
        const revRows = (entry.revisions ?? [])
          .map(
            (r) => `<tr>
              <td>${esc(r.name)}</td>
              <td>${esc(r.chip)}</td>
              <td>${r.adapter ? `<a href="/protocols/${esc(r.adapter)}/"><code>${esc(r.adapter)}</code></a>` : '—'}</td>
              <td><code>${esc(r.ids.join(', ') || '—')}</code></td>
              <td>${esc(r.status)}${r.tell ? ` — ${esc(r.tell)}` : ''}</td>
            </tr>`,
          )
          .join('');

        const adapterLinks = entry.adapters
          .map(
            (id) => `<a class="btn-ghost" href="/protocols/${esc(id)}/">Protocol: ${esc(id)}</a>`,
          )
          .join('');

        emitHtml(
          kbPath,
          renderLayout({
            siteUrl: base,
            canonicalPath: kbPath,
            title: fitTitle(
              `${entry.brand} ${entry.model}: Browser Setup & Compatibility`,
              `${entry.brand} ${entry.model}: Compatibility`,
              `${entry.brand} ${entry.model}`,
            ),
            description: `${entry.brand} ${entry.model} in the browser: ${entry.note}`,
            ogImage: ogImg,
            breadcrumbs: [
              { name: 'Home', path: '/' },
              { name: 'Brands', path: '/brands/' },
              { name: entry.brand, path: `/brands/${bSlug}/` },
              { name: entry.model, path: kbPath },
            ],
            jsonLdExtra: {
              '@type': 'TechArticle',
              headline: `${entry.brand} ${entry.model} OpenKey Compatibility`,
              description: entry.note,
              url: `${base}${kbPath}`,
              about: {
                '@type': 'Product',
                name: `${entry.brand} ${entry.model}`,
                brand: entry.brand,
              },
            },
            bodyHtml: `
              <span class="badge ${lvl.badgeClass}">${esc(lvl.label)}</span>
              <h1>${esc(entry.brand)} ${esc(entry.model)}</h1>
              <p class="lead">${esc(entry.note)}</p>
              <div class="actions">
                <a class="cta" href="/">Connect in OpenKey</a>
                ${builtIn ? `<a class="btn-ghost" href="/#/compat?model=${encodeURIComponent(allIds[0]!)}">View layout and demo</a>` : ''}
                ${adapterLinks}
                <a class="btn-ghost" href="/brands/${bSlug}/">All ${esc(entry.brand)} Keyboards</a>
              </div>
              <div class="card">
                <h2>Verification &amp; Safety Summary</h2>
                <p>${esc(lvl.summary)}</p>
                <p>OpenKey identifies hardware from live HID descriptors and family-specific read-only handshakes rather than guessing by USB ID alone. Writes require an explicit diff confirmation and are never sent to unrecognized revisions.</p>
              </div>
              ${
                revRows
                  ? `<div class="card">
                      <h2>Hardware Revisions &amp; USB IDs</h2>
                      <table>
                        <thead><tr><th>Revision</th><th>Controller</th><th>Adapter</th><th>USB IDs</th><th>Status</th></tr></thead>
                        <tbody>${revRows}</tbody>
                      </table>
                    </div>`
                  : ''
              }
              <div class="card">
                <h2>Connection Requirements &amp; Troubleshooting</h2>
                <ul class="clean">
                  <li><strong>Browser:</strong> Chromium-based desktop browser (Chrome, Edge, Brave, Vivaldi, Opera) with WebHID enabled.</li>
                  <li><strong>Cable:</strong> Connect over a USB data cable unless your revision specifically lists 2.4 GHz receiver support. Quit any vendor desktop app (Synapse, iCUE, G HUB, Armoury Crate) so the HID interface is free.</li>
                  <li><strong>Linux permissions:</strong> Install OpenKey's minimal udev rule (<code>curl -fsSL ${esc(base)}/linux/install-openkey-udev.sh | sudo sh</code>) and replug the keyboard.</li>
                  <li><strong>Not detected?</strong> Open <a href="/#doctor">Connection Doctor</a> or inspect safely read-only in <a href="/#lab">Device Lab</a>.</li>
                </ul>
              </div>
            `,
          }),
          { priority: '0.7', freq: 'monthly' },
        );

        return `<tr>
          <td><a href="${kbPath}"><strong>${esc(entry.model)}</strong></a></td>
          <td><span class="badge ${lvl.badgeClass}">${esc(lvl.label)}</span></td>
          <td>${entry.adapters.map((a) => `<a href="/protocols/${esc(a)}/"><code>${esc(a)}</code></a>`).join(', ') || '—'}</td>
          <td>${esc(entry.note)}</td>
        </tr>`;
      })
      .join('');

    emitHtml(
      `/brands/${bSlug}/`,
      renderLayout({
        siteUrl: base,
        canonicalPath: `/brands/${bSlug}/`,
        title: fitTitle(
          `${brand} Keyboard Configurator & Supported Models`,
          `${brand} Keyboard Configurator`,
          brand,
        ),
        description: `Change keys, lighting and macros on ${brand} keyboards in the browser, on Windows, macOS and Linux: ${plural(entries.length, 'model')} listed, nothing to install.`,
        ogImage: ogImg,
        breadcrumbs: [
          { name: 'Home', path: '/' },
          { name: 'Brands', path: '/brands/' },
          { name: brand, path: `/brands/${bSlug}/` },
        ],
        bodyHtml: `
          <h1>${esc(brand)} Keyboards in OpenKey</h1>
          <p class="lead">Open-source, local-first browser configuration for ${esc(brand)} keyboards over WebHID. ${entries.length} model famil${entries.length === 1 ? 'y' : 'ies'} documented${brandCatalog.length ? ` and ${brandCatalog.length} cataloged USB IDs` : ''}.</p>
          <div class="actions">
            <a class="cta" href="/">Connect ${esc(brand)} Keyboard</a>
          </div>
          ${brandAdapterIds.length ? `<p>Protocols: ${brandAdapterIds.map((id) => `<a href="/protocols/${esc(id)}/">${esc(id)}</a>`).join(', ')}.</p>` : ''}
          <div class="card">
            <h2>Model Compatibility Matrix</h2>
            <table>
              <thead><tr><th>Model</th><th>Support Level</th><th>Protocol</th><th>Details &amp; Limitations</th></tr></thead>
              <tbody>${rowsHtml}</tbody>
            </table>
          </div>
          ${
            brandCatalog.length
              ? `<div class="card">
                  <h2>Cataloged ${esc(brand)} USB IDs (${brandCatalog.length})</h2>
                  <p>${brandCatalog
                    .slice(0, 60)
                    .map((c) => `<code>${hexId(c.vendorId, c.productId)}</code> (${esc(c.model)})`)
                    .join(' · ')}</p>
                </div>`
              : ''
          }
        `,
      }),
      { priority: '0.8', freq: 'weekly' },
    );
  }

  emitHtml(
    '/keyboards/',
    renderLayout({
      siteUrl: base,
      canonicalPath: '/keyboards/',
      title: `Keyboard Compatibility Index (${MODEL_GUIDE.length} Models) · OpenKey`,
      description: `Searchable directory of ${MODEL_GUIDE.length} mechanical and Hall-effect keyboard families supported or researched by OpenKey, with exact USB IDs and what has been tested on hardware.`,
      breadcrumbs: [
        { name: 'Home', path: '/' },
        { name: 'Keyboards', path: '/keyboards/' },
      ],
      bodyHtml: `
        <h1>Keyboard Compatibility Directory</h1>
        <p class="lead">${MODEL_GUIDE.length} keyboard families documented with revision-level verification status, USB IDs, supported features, and known limitations. Plus ${viaCount.toLocaleString('en-US')} additional QMK/VIA keyboards.</p>
        <div class="grid">${keyboardListHtml.join('')}</div>
      `,
    }),
    { priority: '0.8', freq: 'weekly' },
  );

  // 3. Protocol family pages: every WebHID adapter and the USB serial ones.
  const protoCards = protocols
    .map(
      (a) => `<a class="item-card" href="/protocols/${esc(a.id)}/">
        <strong>${esc(a.name)}</strong>
        <p><code>${esc(a.id)}</code> · Status: ${esc(a.manifest.status)} · ${esc(a.supportedDevices)}</p>
      </a>`,
    )
    .join('');

  emitHtml(
    '/protocols/',
    renderLayout({
      siteUrl: base,
      canonicalPath: '/protocols/',
      title: `${protocols.length} Keyboard Protocols, Documented · OpenKey`,
      description: `Technical reference for all ${adapters.length} WebHID adapters plus ZMK Studio and Kaleidoscope over Web Serial in OpenKey — safety models, probe plans, supported hardware, and provenance.`,
      breadcrumbs: [
        { name: 'Home', path: '/' },
        { name: 'Protocols', path: '/protocols/' },
      ],
      bodyHtml: `
        <h1>${protocols.length} keyboard protocols, documented</h1>
        <p class="lead">How each keyboard family talks to a computer, which models use it and what was tested. ${adapters.length} protocols use WebHID and ${SERIAL_PROTOCOLS.length} use Web Serial. The code is MIT-licensed.</p>
        <div class="grid">
          ${protoCards}
        </div>
      `,
    }),
    { priority: '0.8', freq: 'weekly' },
  );

  for (const a of protocols) {
    const pPath = `/protocols/${a.id}/`;
    const familyCatalog = CATALOG.filter((c) => c.family === a.id);
    const badgeClass =
      a.manifest.status === 'verified' || a.manifest.status === 'community'
        ? 'badge-ok'
        : a.manifest.status === 'experimental'
          ? 'badge-warn'
          : 'badge-muted';

    emitHtml(
      pPath,
      renderLayout({
        siteUrl: base,
        canonicalPath: pPath,
        title: fitTitle(
          `${a.name} (${a.id})`,
          `${a.name.replace(/\s*\(.*/, '')} (${a.id})`,
          `${a.id}: ${a.name.replace(/\s*\(.*/, '')}`,
        ),
        description: `${a.name}: ${a.supportedDevices}. Verification status: ${a.manifest.status}. ${a.manifest.safety.slice(0, 140)}`,
        breadcrumbs: [
          { name: 'Home', path: '/' },
          { name: 'Protocols', path: '/protocols/' },
          { name: a.id, path: pPath },
        ],
        jsonLdExtra: {
          '@type': 'TechArticle',
          headline: `${a.name} (${a.id})`,
          description: a.supportedDevices,
          url: `${base}${pPath}`,
        },
        bodyHtml: `
          <span class="badge ${badgeClass}">Status: ${esc(a.manifest.status)}</span>
          <span class="badge badge-muted">License: ${esc(a.manifest.license)}</span>
          <h1>${esc(a.name)}</h1>
          <p class="lead">${esc(a.supportedDevices)}</p>
          <div class="actions">
            <a class="cta" href="/">Open Configurator</a>
            <a class="btn-ghost" href="/protocols/">All Protocols</a>
          </div>
          <div class="card">
            <h2>Verification &amp; Safety Model</h2>
            <p><strong>Verification:</strong> ${esc(a.manifest.verification)}</p>
            <p><strong>Safety:</strong> ${esc(a.manifest.safety)}</p>
            <p><strong>Configuration transports:</strong> ${esc(a.manifest.transports.configuration.join(', '))}</p>
            <p><strong>Firmware scope:</strong> ${esc(a.supportedFirmware)}</p>
          </div>
          ${
            a.manifest.limitations.length
              ? `<div class="card">
                  <h2>Known Limitations</h2>
                  <ul class="clean">${a.manifest.limitations.map((l) => `<li>${esc(l)}</li>`).join('')}</ul>
                </div>`
              : ''
          }
          ${
            familyCatalog.length
              ? `<div class="card">
                  <h2>Cataloged Devices (${familyCatalog.length})</h2>
                  <p>${familyCatalog
                    .slice(0, 80)
                    .map(
                      (c) =>
                        `<code>${hexId(c.vendorId, c.productId)}</code> ${esc(c.brand)} ${esc(c.model)}`,
                    )
                    .join(' · ')}</p>
                </div>`
              : ''
          }
          ${
            a.manifest.provenance.length
              ? `<div class="card">
                  <h2>Protocol Provenance</h2>
                  <ul class="clean">${a.manifest.provenance
                    .map((p) => `<li><strong>${esc(p.source)}</strong>: ${esc(p.reference)}</li>`)
                    .join('')}</ul>
                </div>`
              : ''
          }
        `,
      }),
      { priority: '0.7', freq: 'monthly' },
    );
  }

  // Renamed keyboard pages: the old address leads on, on any static host.
  for (const [from, to, name] of MOVED_KEYBOARDS) {
    const target = `/keyboards/${to}/`;
    emitHtml(
      `/keyboards/${from}/`,
      `<!doctype html>
<html lang="en">
<head>
  <meta charset="utf-8" />
  <title>${name}: this page has moved · OpenKey</title>
  <meta name="description" content="The page about the ${name} has a new address." />
  <meta name="viewport" content="width=device-width, initial-scale=1" />
  <link rel="canonical" href="${base}${target}" />
  <meta http-equiv="refresh" content="0; url=${target}" />
</head>
<body><p><a href="${target}">Open the page about the ${name}</a></p></body>
</html>
`,
      { inSitemap: false },
    );
  }

  // 4. Genuine static 404.html (served with real HTTP 404 by Vercel & Nginx)
  emitHtml(
    '/404.html',
    renderLayout({
      siteUrl: base,
      canonicalPath: '/404.html',
      title: 'Page Not Found (404) · OpenKey',
      description: 'The requested page could not be found on OpenKey.',
      noindex: true,
      breadcrumbs: [
        { name: 'Home', path: '/' },
        { name: '404', path: '/404.html' },
      ],
      bodyHtml: `
        <h1>404 — Page Not Found</h1>
        <p class="lead">That URL does not exist on OpenKey. Launch the browser keyboard configurator or explore the directories below.</p>
        <div class="actions">
          <a class="cta" href="/">Open OpenKey Configurator</a>
          <a class="btn-ghost" href="/brands/">Browse Brands</a>
          <a class="btn-ghost" href="/protocols/">Browse Protocols</a>
          <a class="btn-ghost" href="/guides/">Read Guides</a>
        </div>
      `,
    }),
    { inSitemap: false },
  );

  // 5. robots.txt & complete sitemap.xml
  files.push({
    fileName: 'robots.txt',
    source: `User-agent: *\nAllow: /\n\nSitemap: ${base}/sitemap.xml\n`,
  });

  const sitemapEntries = sitemapUrls
    .map(
      (u) =>
        `  <url><loc>${esc(`${base}${u.path}`)}</loc><lastmod>${lastmod}</lastmod><changefreq>${u.freq}</changefreq><priority>${u.priority}</priority></url>`,
    )
    .join('\n');
  files.push({
    fileName: 'sitemap.xml',
    source: `<?xml version="1.0" encoding="UTF-8"?>\n<urlset xmlns="http://www.sitemaps.org/schemas/sitemap/0.9">\n${sitemapEntries}\n</urlset>\n`,
  });

  return files;
}
