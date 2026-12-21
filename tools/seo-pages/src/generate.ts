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
import { createDefaultRegistry, zmk } from '@openkey/protocols';

const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '../../..');

export interface EmittedSeoFile {
  fileName: string;
  source: string;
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

const SEO_CSS = `:root {
  color-scheme: light dark;
  --bg: #0d0f13;
  --surface: #151922;
  --border: rgba(255, 255, 255, 0.11);
  --fg: #eef1f7;
  --muted: #9da7be;
  --accent: #869dff;
  --ok: #3cd070;
  --warn: #f4b740;
}
@media (prefers-color-scheme: light) {
  :root {
    --bg: #f6f7f9;
    --surface: #ffffff;
    --border: rgba(15, 23, 42, 0.12);
    --fg: #111827;
    --muted: #4b5563;
    --accent: #3d56e5;
    --ok: #15803d;
    --warn: #b45309;
  }
}
* { box-sizing: border-box; }
body {
  margin: 0;
  font-family: -apple-system, BlinkMacSystemFont, "Inter", "Segoe UI", Roboto, sans-serif;
  background: var(--bg);
  color: var(--fg);
  line-height: 1.62;
}
a { color: var(--accent); text-decoration: none; }
a:hover { text-decoration: underline; }
.wrap { max-width: 1040px; margin: 0 auto; padding: 24px 20px 64px; }
header.top {
  display: flex;
  flex-wrap: wrap;
  align-items: center;
  justify-content: space-between;
  gap: 14px;
  padding-bottom: 18px;
  border-bottom: 1px solid var(--border);
  margin-bottom: 28px;
}
.brand-link {
  display: inline-flex;
  align-items: center;
  gap: 10px;
  font-weight: 800;
  font-size: 1.15rem;
  color: var(--fg);
}
.brand-link img { width: 28px; height: 28px; border-radius: 7px; }
nav.top-nav { display: flex; flex-wrap: wrap; gap: 16px; font-size: 0.94rem; font-weight: 600; }
.cta {
  display: inline-block;
  padding: 10px 18px;
  border-radius: 10px;
  background: var(--accent);
  color: #ffffff;
  font-weight: 700;
}
.cta:hover { text-decoration: none; opacity: 0.92; }
.crumbs { font-size: 0.86rem; color: var(--muted); margin-bottom: 14px; }
.crumbs span { margin: 0 6px; }
h1 { font-size: clamp(1.75rem, 3.2vw, 2.5rem); line-height: 1.15; margin: 0 0 12px; letter-spacing: -0.025em; }
h2 { font-size: 1.3rem; margin: 28px 0 10px; letter-spacing: -0.015em; }
h3 { font-size: 1.05rem; margin: 18px 0 6px; }
.lead { font-size: 1.08rem; color: var(--muted); max-width: 78ch; margin: 0 0 20px; }
.badge {
  display: inline-block;
  font-size: 0.82rem;
  font-weight: 700;
  padding: 4px 11px;
  border-radius: 999px;
  border: 1px solid var(--border);
  margin: 0 8px 12px 0;
}
.badge-ok { color: var(--ok); border-color: var(--ok); }
.badge-warn { color: var(--warn); border-color: var(--warn); }
.badge-muted { color: var(--muted); }
.card {
  background: var(--surface);
  border: 1px solid var(--border);
  border-radius: 14px;
  padding: 18px 20px;
  margin-bottom: 18px;
}
.grid {
  display: grid;
  grid-template-columns: repeat(auto-fill, minmax(270px, 1fr));
  gap: 14px;
  margin: 16px 0;
}
.item-card {
  background: var(--surface);
  border: 1px solid var(--border);
  border-radius: 12px;
  padding: 15px 16px;
  display: flex;
  flex-direction: column;
  gap: 6px;
}
.item-card strong { font-size: 1rem; color: var(--fg); }
.item-card p { margin: 0; font-size: 0.9rem; color: var(--muted); }
code, pre {
  font-family: ui-monospace, SFMono-Regular, Menlo, Consolas, monospace;
  font-size: 0.88em;
}
pre {
  background: rgba(127, 127, 127, 0.12);
  border: 1px solid var(--border);
  border-radius: 10px;
  padding: 12px 14px;
  overflow-x: auto;
}
table { width: 100%; border-collapse: collapse; margin: 12px 0; font-size: 0.93rem; }
th, td { text-align: left; padding: 9px 10px; border-bottom: 1px solid var(--border); vertical-align: top; }
th { color: var(--muted); font-weight: 700; }
ul.clean { padding-left: 20px; margin: 8px 0; }
ul.clean li { margin: 5px 0; }
.actions { display: flex; flex-wrap: wrap; gap: 12px; align-items: center; margin: 18px 0; }
.btn-ghost {
  display: inline-block;
  padding: 9px 16px;
  border-radius: 10px;
  border: 1px solid var(--border);
  color: var(--fg);
  font-weight: 600;
}
footer.foot {
  margin-top: 44px;
  padding-top: 20px;
  border-top: 1px solid var(--border);
  font-size: 0.88rem;
  color: var(--muted);
  display: flex;
  flex-wrap: wrap;
  justify-content: space-between;
  gap: 12px;
}
`;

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
  <meta name="description" content="${esc(opts.description)}" />
  <meta name="robots" content="${opts.noindex ? 'noindex, follow' : 'index, follow, max-image-preview:large, max-snippet:-1'}" />
  <meta name="theme-color" content="#0d0f13" media="(prefers-color-scheme: dark)" />
  <meta name="theme-color" content="#f6f7f9" media="(prefers-color-scheme: light)" />
  <link rel="canonical" href="${esc(canonical)}" />
  <meta property="og:type" content="article" />
  <meta property="og:site_name" content="OpenKey" />
  <meta property="og:title" content="${esc(opts.title)}" />
  <meta property="og:description" content="${esc(opts.description)}" />
  <meta property="og:url" content="${esc(canonical)}" />
  <meta property="og:image" content="${esc(ogImg)}" />
  <meta property="og:image:type" content="image/png" />
  <meta property="og:image:width" content="1200" />
  <meta property="og:image:height" content="630" />
  <meta name="twitter:card" content="summary_large_image" />
  <meta name="twitter:title" content="${esc(opts.title)}" />
  <meta name="twitter:description" content="${esc(opts.description)}" />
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
      <span>OpenKey — MIT-licensed, local-first WebHID keyboard configurator. Zero accounts, zero telemetry.</span>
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

export function generateSeoFiles(siteUrl: string): EmittedSeoFile[] {
  const base = siteUrl.replace(/\/+$/, '');
  const lastmod = new Date().toISOString().slice(0, 10);
  const registry = createDefaultRegistry();
  const adapters = registry.list();
  const protocols = [...adapters, zmk.zmkStudioProtocol];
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

  // 1. Pillar Guides
  const guides: {
    slug: string;
    title: string;
    h1: string;
    description: string;
    bodyHtml: string;
  }[] = [
    {
      slug: 'hall-effect-keyboards',
      title: 'Hall Effect Keyboard WebHID Configurator Guide (Rapid Trigger & Actuation) · OpenKey',
      h1: 'Hall Effect & Magnetic Keyboard Configuration in the Browser',
      description:
        'Configure per-key actuation (0.05–4.0 mm), Rapid Trigger, Continuous RT, SOCD, deadzones, and 8000 Hz polling on Linux, macOS, and Windows over WebHID — no vendor bloatware.',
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
              <tr><td><a href="/brands/madlions/">MADLIONS / FGG (26 models: MAD60/68 HE, FIRE68, MAG68)</a></td><td><a href="/protocols/madlions/">madlions</a></td><td>Per-key actuation (0.05–3.40 mm), Rapid Trigger, global &amp; per-key RGB, 4-layer keymaps, Win lock, Game mode</td></tr>
              <tr><td><a href="/brands/ajazz/">AJAZZ HE (AK680 MAX, AK820 MAX HE, ALUX, AK980)</a></td><td><a href="/protocols/sonix-aa55/">sonix-aa55</a></td><td>Per-key actuation, Rapid Trigger, Continuous RT, 1000–8000 Hz polling, macros, RGB</td></tr>
              <tr><td><a href="/brands/monsgeek/">Akko &amp; MonsGeek HE / TMR (FUN60, M1 V5 TMR)</a></td><td><a href="/protocols/royuan/">royuan</a></td><td>ROYUAN gen2 / RY5088 magnetism commands (0xE5/0x65), RGB, keymaps</td></tr>
              <tr><td><a href="/brands/dareu/">Dareu COOL 68 HE</a></td><td><a href="/protocols/by-tech-v3/">by-tech-v3</a></td><td>Actuation, Rapid Trigger, 1000–8000 Hz polling, 19 RGB effects, Per-Key RGB, 3 layers, 16 macros</td></tr>
              <tr><td><a href="/brands/drunkdeer/">DrunkDeer &amp; NuPhy HE (36 USB IDs)</a></td><td><a href="/protocols/drunkdeer/">drunkdeer</a></td><td>Per-key actuation, Rapid Trigger, Continuous RT, RGB &amp; per-key lighting</td></tr>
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
      title:
        'Linux Keyboard Configurator Guide (WebHID, udev Rules & Arch/Ubuntu/Fedora) · OpenKey',
      h1: 'Configure Gaming & Mechanical Keyboards Natively on Linux',
      description:
        'Configure AJAZZ, Royal Kludge, MADLIONS, AULA, Dareu, Akko, MonsGeek, Corsair, Razer, Logitech, Keychron, and QMK/VIA keyboards natively on Arch, CachyOS, Ubuntu, and Fedora without Wine or VMs.',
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
      title: 'VIA, Vial, QMK & ZMK Browser Keyboard Configurator Guide · OpenKey',
      h1: 'VIA, Vial, QMK & ZMK Studio in One Local-First Browser App',
      description:
        'Remap layers, encoders, macros, tap dance, combos, key overrides, QMK settings, and ZMK Studio wireless split layouts across 2,021+ VIA keyboards with zero cloud accounts.',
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
      title: 'Online Keyboard Tester, Switch Chatter Detector & Polling Latency Lab · OpenKey',
      h1: 'Online Keyboard Tester, Switch Chatter & 8000 Hz Polling Lab',
      description:
        'Test every key switch, N-key rollover (NKRO), double-click switch chatter, and real USB polling rate (125–8000 Hz) locally in your browser with zero tracking.',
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
      title: 'Per-Key RGB Pattern Studio, Onboard Macros & Keyboard TFT Screen GIF Guide · OpenKey',
      h1: 'Per-Key RGB Pattern Studio, Macros & 57 Animated TFT Screen Themes',
      description:
        'Paint custom per-key RGB waves and reactive themes, record hardware macros, and upload animated GIFs or 57 built-in procedural wallpapers to AJAZZ AK820 Pro/MAX and Zuoya GMK87 LCD screens.',
      bodyHtml: `
        <h1>Per-Key RGB Pattern Studio, Macros &amp; 57 Animated TFT Screen Themes</h1>
        <p class="lead">Design per-key RGB gradients, record onboard key macros, and customize your keyboard's mini TFT LCD screen with 57 built-in seamless animations (including 10 animated wallpapers), 16 Name Studio styles, and local PNG export.</p>
        <div class="actions">
          <a class="cta" href="/">Try Screen &amp; RGB Demos</a>
          <a class="btn-ghost" href="/keyboards/zuoya-gmk87/">Zuoya GMK87 Guide</a>
          <a class="btn-ghost" href="/keyboards/ajazz-ak820/">AJAZZ AK820 Guide</a>
        </div>
        <div class="card">
          <h2>TFT Screen Studio Highlights</h2>
          <ul class="clean">
            <li><strong>57 Built-In Procedural Animations:</strong> Wallpapers, Cyber, Retro, Space, Nature, Cute, Abstract, Festive, and Tech — all loop seamlessly and scale cleanly to 128×128 (AK820) or 240×135 (GMK87 / AULA).</li>
            <li><strong>Name Studio &amp; Custom GIFs:</strong> Drag-and-drop PNG/JPG/WebP/GIF with cover/contain/stretch fit, Floyd-Steinberg dithering, frame-step scrubbing, speed/boomerang loops, and 1-click Save PNG.</li>
            <li><strong>Per-Key RGB Pattern Studio:</strong> Paint individual keys or generate multi-stop rainbows, waves, spirals, and gaming WASD highlights across 20+ supported RGB protocol families.</li>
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
      title: 'Keyboard Configuration Guides (Hall Effect, Linux, VIA/Vial, RGB & TFT) · OpenKey',
      description:
        'Step-by-step open-source guides for configuring Hall-effect keyboards, Linux WebHID udev rules, QMK/VIA/Vial/ZMK firmware, switch testing, RGB patterns, and keyboard TFT LCD screens.',
      breadcrumbs: [
        { name: 'Home', path: '/' },
        { name: 'Guides', path: '/guides/' },
      ],
      bodyHtml: `
        <h1>OpenKey Keyboard Guides</h1>
        <p class="lead">Practical, honest guides for configuring mechanical and Hall-effect keyboards directly in the browser over WebHID and Web Serial.</p>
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
    note: `The built-in ANSI RGB layout for ${p.name} has ${p.keys} keys and ${p.layers.length} layers. Connect by USB cable and check for ID ${p.id}. ${p.encoderSlot === null ? '' : 'The knob supports turn assignments when firmware reports both directions. '}${p.launcher ? 'Wireless sleep settings appear when firmware confirms support. ' : ''}${p.hallEffect ? 'The active profile supports actuation and Rapid Trigger when the keyboard confirms Keychron analog matrix v4. ' : ''}This community profile has simulator coverage. Physical testing is pending.`,
    revisions: [
      {
        name: 'ANSI RGB · USB',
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
      title: `Supported Keyboard Brands Directory (${protocols.length} Protocols) · OpenKey`,
      description: `Browse ${sortedBrands.length} keyboard brands supported by OpenKey over WebHID and Web Serial — including AJAZZ, Royal Kludge, MADLIONS, AULA, Dareu, Akko, MonsGeek, Keychron, Corsair, Razer, Logitech, and Wooting.`,
      breadcrumbs: [
        { name: 'Home', path: '/' },
        { name: 'Brands', path: '/brands/' },
      ],
      bodyHtml: `
        <h1>Keyboard Brands Directory</h1>
        <p class="lead">Every brand below links to honest, revision-level compatibility details drawn directly from OpenKey's hardware guide (${MODEL_GUIDE.length} model families, ${profiles.length} built-in VIA layouts, ${CATALOG.length} cataloged USB IDs, and ${viaCount.toLocaleString('en-US')} indexed VIA keyboards).</p>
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
            title: `${entry.brand} ${entry.model} WebHID Compatibility & Setup · OpenKey`,
            description: `${entry.brand} ${entry.model} browser configuration on Linux, Windows & macOS: ${entry.note.slice(0, 155)}`,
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
        title: `${brand} Keyboard WebHID Configurator & Compatibility List · OpenKey`,
        description: `Configure ${brand} keyboards directly in the browser on Linux, Windows & macOS with OpenKey: ${entries.length} listed models, ${brandCatalog.length} cataloged USB IDs, zero install or accounts.`,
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
            ${brandAdapterIds.map((id) => `<a class="btn-ghost" href="/protocols/${esc(id)}/">Adapter: ${esc(id)}</a>`).join('')}
          </div>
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
      description: `Searchable directory of ${MODEL_GUIDE.length} mechanical and Hall-effect keyboard families supported or researched by OpenKey, with exact USB IDs and honest verification statuses.`,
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

  // 3. Protocol Family Pages (all 40 WebHID + ZMK Web Serial = 41)
  const protoCards = adapters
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
      title: `${protocols.length} Keyboard Protocol Adapters (WebHID & Web Serial) · OpenKey`,
      description: `Technical reference for all ${adapters.length} WebHID adapters plus ZMK Studio Web Serial in OpenKey — safety models, probe plans, supported hardware, and provenance.`,
      breadcrumbs: [
        { name: 'Home', path: '/' },
        { name: 'Protocols', path: '/protocols/' },
      ],
      bodyHtml: `
        <h1>OpenKey Protocol Families (${adapters.length} WebHID + ZMK Studio)</h1>
        <p class="lead">Every keyboard protocol in OpenKey is implemented as a standalone, MIT-licensed adapter with explicit descriptor matching, safe identification handshakes, and honest verification metadata.</p>
        <div class="grid">
          ${protoCards}
          <a class="item-card" href="/protocols/zmk-studio/">
            <strong>ZMK Studio (Web Serial RPC)</strong>
            <p><code>zmk</code> · Wireless &amp; split keyboards over USB Web Serial with hardware unlock</p>
          </a>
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
        title: `${a.name} (${a.id}) ${a === zmk.zmkStudioProtocol ? 'Web Serial' : 'WebHID'} Protocol · OpenKey`,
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
