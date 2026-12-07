/**
 * Generates crisp 1200x630 Open Graph PNG cards using Playwright + real OpenKey screenshots:
 *  - apps/web/public/og.png (main site social card)
 *  - apps/web/public/og/brands/<slug>.png (brand-specific cards for programmatic SEO pages)
 */
import { mkdirSync, readFileSync } from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { chromium } from 'playwright-core';

const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '../../..');
const PUBLIC = path.join(ROOT, 'apps/web/public');
const BRANDS_DIR = path.join(PUBLIC, 'og/brands');

const toDataUri = (relPath: string, mime = 'image/png') =>
  `data:${mime};base64,${readFileSync(path.join(ROOT, relPath)).toString('base64')}`;

const ICON_SVG = readFileSync(path.join(PUBLIC, 'icon.svg'), 'utf8');
const SHOT_PERKEY = toDataUri('docs/images/per-key.png');
const SHOT_SCREEN = toDataUri('docs/images/screen.png');

function mainCardHtml(): string {
  return `<!doctype html>
<html>
<head>
<meta charset="utf-8" />
<style>
  * { box-sizing: border-box; margin: 0; padding: 0; }
  body {
    width: 1200px;
    height: 630px;
    overflow: hidden;
    font-family: -apple-system, BlinkMacSystemFont, "Inter", "Segoe UI", Roboto, sans-serif;
    background: radial-gradient(circle at 12% 18%, #1e2749 0%, #0d0f13 56%, #090b0f 100%);
    color: #f3f5fa;
    display: flex;
    position: relative;
  }
  .glow {
    position: absolute;
    right: -120px;
    top: -120px;
    width: 680px;
    height: 680px;
    border-radius: 50%;
    background: radial-gradient(circle, rgba(123, 147, 255, 0.28) 0%, rgba(123, 147, 255, 0) 68%);
    pointer-events: none;
  }
  .left {
    width: 650px;
    padding: 50px 44px 46px 56px;
    display: flex;
    flex-direction: column;
    justify-content: space-between;
    z-index: 2;
  }
  .brand {
    display: flex;
    align-items: center;
    gap: 16px;
  }
  .logo {
    width: 52px;
    height: 52px;
    border-radius: 13px;
    overflow: hidden;
    box-shadow: 0 8px 24px rgba(0, 0, 0, 0.45), 0 0 0 1px rgba(255, 255, 255, 0.12);
  }
  .logo svg { width: 52px; height: 52px; display: block; }
  .brand-name {
    font-size: 30px;
    font-weight: 800;
    letter-spacing: -0.03em;
    color: #ffffff;
  }
  .badge {
    margin-left: 8px;
    font-size: 13px;
    font-weight: 700;
    letter-spacing: 0.06em;
    text-transform: uppercase;
    padding: 6px 12px;
    border-radius: 999px;
    background: rgba(123, 147, 255, 0.18);
    border: 1px solid rgba(123, 147, 255, 0.45);
    color: #b7c6ff;
  }
  h1 {
    font-size: 48px;
    line-height: 1.07;
    font-weight: 800;
    letter-spacing: -0.035em;
    margin-top: 20px;
    color: #ffffff;
  }
  h1 span { color: #8ea4ff; }
  .sub {
    margin-top: 16px;
    font-size: 20px;
    line-height: 1.42;
    color: #b8c0d4;
    font-weight: 500;
  }
  .stats {
    display: flex;
    gap: 14px;
    margin-top: 24px;
  }
  .stat {
    flex: 1;
    background: rgba(255, 255, 255, 0.045);
    border: 1px solid rgba(255, 255, 255, 0.1);
    border-radius: 14px;
    padding: 14px 16px;
  }
  .stat-val {
    font-size: 26px;
    font-weight: 800;
    color: #ffffff;
    letter-spacing: -0.02em;
  }
  .stat-lbl {
    font-size: 13px;
    color: #9ba5bc;
    margin-top: 3px;
    font-weight: 600;
  }
  .pills {
    display: flex;
    flex-wrap: wrap;
    gap: 10px;
    margin-top: 22px;
  }
  .pill {
    font-size: 14px;
    font-weight: 700;
    padding: 7px 14px;
    border-radius: 10px;
    background: rgba(255, 255, 255, 0.07);
    border: 1px solid rgba(255, 255, 255, 0.12);
    color: #e2e7f5;
  }
  .footer {
    margin-top: 22px;
    font-size: 16px;
    font-weight: 700;
    color: #8ea4ff;
    letter-spacing: 0.01em;
  }
  .right {
    flex: 1;
    position: relative;
    display: flex;
    align-items: center;
    justify-content: center;
    z-index: 2;
  }
  .shot-main {
    position: absolute;
    right: 36px;
    top: 44px;
    width: 495px;
    border-radius: 16px;
    border: 1px solid rgba(255, 255, 255, 0.18);
    box-shadow: 0 28px 64px rgba(0, 0, 0, 0.65);
    overflow: hidden;
    background: #111520;
  }
  .shot-main img, .shot-sub img { width: 100%; display: block; }
  .shot-sub {
    position: absolute;
    right: 54px;
    bottom: 40px;
    width: 390px;
    border-radius: 14px;
    border: 1px solid rgba(142, 164, 255, 0.45);
    box-shadow: 0 24px 56px rgba(0, 0, 0, 0.75);
    overflow: hidden;
    background: #111520;
  }
</style>
</head>
<body>
  <div class="glow"></div>
  <div class="left">
    <div>
      <div class="brand">
        <div class="logo">${ICON_SVG}</div>
        <div class="brand-name">OpenKey</div>
        <div class="badge">WebHID · MIT</div>
      </div>
      <h1>Browser Keyboard <span>Configurator</span></h1>
      <p class="sub">Hall Effect · Per-Key RGB · VIA · Vial · QMK · ZMK · TFT Screens</p>
      <div class="stats">
        <div class="stat">
          <div class="stat-val">2,500+</div>
          <div class="stat-lbl">Devices &amp; Keyboards</div>
        </div>
        <div class="stat">
          <div class="stat-val">41</div>
          <div class="stat-lbl">Protocol Families</div>
        </div>
        <div class="stat">
          <div class="stat-val">100%</div>
          <div class="stat-lbl">Local &amp; Safe</div>
        </div>
      </div>
      <div class="pills">
        <span class="pill">Actuation &amp; Rapid Trigger</span>
        <span class="pill">57 Screen Animations</span>
        <span class="pill">Linux · Windows · macOS</span>
      </div>
    </div>
    <div class="footer">No install. No account. Open source.</div>
  </div>
  <div class="right">
    <div class="shot-main"><img src="${SHOT_PERKEY}" alt="OpenKey Per-Key RGB Studio" /></div>
    <div class="shot-sub"><img src="${SHOT_SCREEN}" alt="OpenKey TFT Screen Studio" /></div>
  </div>
</body>
</html>`;
}

interface BrandCardSpec {
  slug: string;
  brand: string;
  tagline: string;
  highlights: string[];
  accent: string;
}

const BRAND_CARDS: BrandCardSpec[] = [
  {
    slug: 'ajazz',
    brand: 'AJAZZ',
    tagline: 'AK820 Pro/MAX, AK680 MAX HE, AK980 & ALUX in your browser',
    highlights: ['TFT Screen & GIFs', 'Hall Effect & 8000 Hz', 'Per-Key RGB & Keymaps'],
    accent: '#7b93ff',
  },
  {
    slug: 'royal-kludge',
    brand: 'Royal Kludge',
    tagline: 'RK C87 HE (SparkLink KB2), RK R75, M87 & 78 classic RK models',
    highlights: ['Exact Micron Actuation', '27 SparkLink HE Models', 'Linux WebHID Native'],
    accent: '#63d2ff',
  },
  {
    slug: 'madlions',
    brand: 'MADLIONS / FGG',
    tagline: 'MAD60 HE, MAD68 HE, FIRE68, MAG68 & Z60/Z68 Hall-effect series',
    highlights: ['0.05–3.40 mm Actuation', 'Rapid Trigger & RT', '4-Layer Keymaps & RGB'],
    accent: '#ff6b9d',
  },
  {
    slug: 'aula',
    brand: 'AULA',
    tagline: 'F75, F87S 8K, F99, NOVA75-2 & WIN60/68 HE over WebHID',
    highlights: ['Wired & 2.4 GHz Support', 'RGB & Per-Key Studio', 'Keymaps & Macros'],
    accent: '#5ce1e6',
  },
  {
    slug: 'dareu',
    brand: 'Dareu',
    tagline: 'COOL 68 HE, COOL 60 & 71 Dareu TG/HS wired and wireless boards',
    highlights: ['1000–8000 Hz Polling', 'Hall Effect & Rapid Trigger', '19 RGB Effects & Macros'],
    accent: '#ff965a',
  },
  {
    slug: 'keychron',
    brand: 'Keychron',
    tagline: 'Q, V, K Pro/Max, HE & Lemokey keyboards via QMK / VIA / Vial',
    highlights: ['Full Layer Keymaps', 'Knobs & Custom Menus', 'Instant VIA Layout Fetch'],
    accent: '#7b93ff',
  },
  {
    slug: 'akko',
    brand: 'Akko',
    tagline: 'ROYUAN mechanical & magnetic keyboards plus QMK/VIA models',
    highlights: ['ROYUAN & VIA Support', 'Per-Key Actuation & RT', 'RGB & Layer Keymaps'],
    accent: '#f08cff',
  },
  {
    slug: 'monsgeek',
    brand: 'MonsGeek',
    tagline: 'FUN60 Pro/Max/Ultra HE, M1 V5 TMR & M-Series over WebHID',
    highlights: ['Hall Effect & TMR Support', 'Rapid Trigger (0xE5/0x65)', 'RGB & Keymaps'],
    accent: '#82e0aa',
  },
  {
    slug: 'corsair',
    brand: 'Corsair',
    tagline: '42 Corsair CUE & Bragi V2 RGB keyboards without iCUE bloat',
    highlights: ['K65 / K70 / K95 / K100', 'Per-Key RGB Studio', 'Linux & macOS Ready'],
    accent: '#ffd166',
  },
  {
    slug: 'razer',
    brand: 'Razer',
    tagline: '52 Razer Chroma keyboards without installing Synapse',
    highlights: ['BlackWidow & Huntsman', 'Built-In & Per-Key RGB', 'Local-First WebHID'],
    accent: '#44d62c',
  },
  {
    slug: 'logitech',
    brand: 'Logitech G',
    tagline: 'G915/G815 HID++ wireless plus 12 wired G213–G910 RGB boards',
    highlights: ['HID++ & G-LED Protocols', 'Per-Key RGB Pattern Studio', 'No G HUB Required'],
    accent: '#00b8fc',
  },
  {
    slug: 'wooting',
    brand: 'Wooting',
    tagline: 'Wooting 60HE, 80HE & Two HE RGB lighting over open WebHID',
    highlights: ['Per-Key & Direct RGB', 'Cross-Platform Browser', 'Open-Source MIT'],
    accent: '#f9c74f',
  },
  {
    slug: 'asus',
    brand: 'ASUS ROG / TUF',
    tagline: '29 ROG Azoth, Falchion, Scope & Strix keyboards without Armoury Crate',
    highlights: ['Aura RGB & Per-Key', 'Direct USB WebHID', 'Zero Background Services'],
    accent: '#ff4d6d',
  },
  {
    slug: 'drunkdeer',
    brand: 'DrunkDeer',
    tagline: 'A75, G60, G65 & G75 Hall-effect keyboards in any Chromium browser',
    highlights: ['Actuation & Rapid Trigger', 'Continuous RT Support', 'Per-Key RGB Lighting'],
    accent: '#ff7b54',
  },
  {
    slug: 'nuphy',
    brand: 'NuPhy',
    tagline: 'Air60 HE, Air75 HE, Field75 HE, Halo65 HE & QMK/VIA boards',
    highlights: ['Hall Effect & QMK/VIA', 'Rapid Trigger Control', 'macOS & Linux Native'],
    accent: '#56cfe1',
  },
  {
    slug: 'zuoya',
    brand: 'Zuoya',
    tagline: 'GMK87 240x135 TFT LCD screen, BCD clock sync & underglow RGB',
    highlights: ['57 Built-In Animations', '36-Frame GIF Upload', 'Safe Read-Guard Protocol'],
    accent: '#a991ff',
  },
  {
    slug: 'cherry',
    brand: 'Cherry',
    tagline: '25 Cherry MX Board & KC RGB keyboards plus TMR/HE models',
    highlights: ['Hardware RGB Effects', 'Per-Key Pattern Studio', 'Linux/Windows/macOS'],
    accent: '#ef476f',
  },
  {
    slug: 'steelseries',
    brand: 'SteelSeries',
    tagline: 'Apex 5, 7, 9 & Apex Pro RGB lighting without SteelSeries GG',
    highlights: ['Direct Per-Key RGB', 'Zero Telemetry', 'Instant Browser Launch'],
    accent: '#ff8c42',
  },
];

function brandCardHtml(spec: BrandCardSpec): string {
  return `<!doctype html>
<html>
<head>
<meta charset="utf-8" />
<style>
  * { box-sizing: border-box; margin: 0; padding: 0; }
  body {
    width: 1200px;
    height: 630px;
    overflow: hidden;
    font-family: -apple-system, BlinkMacSystemFont, "Inter", "Segoe UI", Roboto, sans-serif;
    background: radial-gradient(circle at 82% 20%, ${spec.accent}33 0%, #0d0f13 55%, #090b0f 100%);
    color: #f3f5fa;
    padding: 58px 64px;
    display: flex;
    flex-direction: column;
    justify-content: space-between;
  }
  .top { display: flex; align-items: center; justify-content: space-between; }
  .brand-row { display: flex; align-items: center; gap: 16px; }
  .logo { width: 52px; height: 52px; border-radius: 13px; overflow: hidden; }
  .logo svg { width: 52px; height: 52px; display: block; }
  .site { font-size: 28px; font-weight: 800; letter-spacing: -0.02em; }
  .tag {
    font-size: 15px;
    font-weight: 700;
    padding: 8px 16px;
    border-radius: 999px;
    background: ${spec.accent}24;
    border: 1px solid ${spec.accent}70;
    color: #ffffff;
  }
  .mid { max-width: 960px; }
  .eyebrow {
    font-size: 18px;
    font-weight: 700;
    letter-spacing: 0.08em;
    text-transform: uppercase;
    color: ${spec.accent};
    margin-bottom: 14px;
  }
  h1 {
    font-size: 64px;
    line-height: 1.05;
    font-weight: 800;
    letter-spacing: -0.035em;
    color: #ffffff;
  }
  p {
    margin-top: 18px;
    font-size: 26px;
    line-height: 1.38;
    color: #c2cadc;
  }
  .pills { display: flex; gap: 14px; margin-top: 30px; flex-wrap: wrap; }
  .pill {
    font-size: 18px;
    font-weight: 700;
    padding: 11px 20px;
    border-radius: 12px;
    background: rgba(255, 255, 255, 0.06);
    border: 1px solid rgba(255, 255, 255, 0.14);
    color: #f0f4ff;
  }
  .bot {
    display: flex;
    justify-content: space-between;
    align-items: center;
    border-top: 1px solid rgba(255, 255, 255, 0.12);
    padding-top: 22px;
    font-size: 18px;
    font-weight: 700;
    color: #9ba5bc;
  }
  .bot strong { color: ${spec.accent}; }
</style>
</head>
<body>
  <div class="top">
    <div class="brand-row">
      <div class="logo">${ICON_SVG}</div>
      <div class="site">OpenKey</div>
    </div>
    <div class="tag">WebHID · Open Source</div>
  </div>
  <div class="mid">
    <div class="eyebrow">Browser Keyboard Configurator</div>
    <h1>${spec.brand} Keyboards</h1>
    <p>${spec.tagline}</p>
    <div class="pills">
      ${spec.highlights.map((h) => `<span class="pill">${h}</span>`).join('')}
    </div>
  </div>
  <div class="bot">
    <span><strong>No install.</strong> No account. Zero telemetry.</span>
    <span>41 Protocol Families · 2,500+ Devices</span>
  </div>
</body>
</html>`;
}

async function main() {
  mkdirSync(BRANDS_DIR, { recursive: true });
  const executablePath =
    process.env.CHROME_PATH ||
    ['/usr/bin/google-chrome', '/usr/bin/chromium', '/usr/bin/chromium-browser'].find((p) => {
      try {
        readFileSync(p);
        return true;
      } catch {
        return false;
      }
    });

  const browser = await chromium.launch({
    executablePath,
    args: ['--no-sandbox', '--disable-setuid-sandbox'],
  });
  try {
    const page = await browser.newPage({ viewport: { width: 1200, height: 630 } });
    await page.setContent(mainCardHtml(), { waitUntil: 'load' });
    await page.screenshot({ path: path.join(PUBLIC, 'og.png'), type: 'png' });
    console.log('Generated apps/web/public/og.png (1200x630)');

    for (const spec of BRAND_CARDS) {
      await page.setContent(brandCardHtml(spec), { waitUntil: 'load' });
      await page.screenshot({ path: path.join(BRANDS_DIR, `${spec.slug}.png`), type: 'png' });
    }
    console.log(`Generated ${BRAND_CARDS.length} brand OG images in apps/web/public/og/brands/`);
  } finally {
    await browser.close();
  }
}

void main();
