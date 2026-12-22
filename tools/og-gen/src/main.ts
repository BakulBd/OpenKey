/**
 * Draws the pictures other sites and the operating system show for OpenKey (pnpm og:gen):
 *   apps/web/public/og.png                    link preview of the app (1200×630)
 *   apps/web/public/og/brands/<slug>.png      link preview of each brand page
 *   apps/web/public/icon.svg and icon PNGs    app icon, also for installed copies
 * Every keyboard is the layout OpenKey's own driver reports for that board, and the numbers are
 * counted from the device data, so none of this can drift from what the app does.
 */
import { existsSync, mkdirSync, writeFileSync } from 'node:fs';
import path from 'node:path';
import { chromium } from 'playwright-core';
import type { KeyboardLayout } from '@openkey/core';
import { LAYOUTS, ansiLayout } from '@openkey/devices';
import type { DemoKind } from '../../../apps/web/src/state/demo-kinds.js';
import {
  COLORS,
  HERO_EXTRAS,
  ROOT,
  boardSvg,
  esc,
  film,
  filmStrip,
  fontFaces,
  mark,
  n,
} from '../../art/src/board.js';
import { layoutOf } from '../../demo-outlines/src/outlines.js';
import { KNOWN_IDS, PROTOCOL_FAMILIES } from '../../guide-docs/src/readme.js';

const PUBLIC = path.join(ROOT, 'apps/web/public');
const BRANDS_DIR = path.join(PUBLIC, 'og/brands');
const IDS = `${(Math.floor(KNOWN_IDS / 100) * 100).toLocaleString('en')}+`;

interface Card {
  title: string;
  text: string;
  layout: KeyboardLayout;
}

/** Words above, the keyboard below at almost full width, running off the lower edge. */
function cardHtml({ title, text, layout }: Card): string {
  const boardWidth = 1096;
  const unit = Math.min(86, boardWidth / (layout.width + 0.48));
  const board = boardSvg(layout, { unit, screen });
  return `<!doctype html><meta charset="utf-8"><style>${fontFaces()}
*{box-sizing:border-box;margin:0}
body{width:1200px;height:630px;overflow:hidden;background:${COLORS.bg};color:${COLORS.text};
 font-family:'Atkinson Hyperlegible Next';padding:44px 52px;position:relative}
.name{display:flex;align-items:center;gap:13px;font:700 30px/1 'National Park'}
h1{font:750 ${title.length > 26 ? 74 : 92}px/.98 'National Park';letter-spacing:-.015em;margin-top:26px;max-width:1060px}
p{font-size:28px;line-height:1.35;color:${COLORS.text2};margin-top:16px;max-width:1060px}
.board{position:absolute;left:52px;top:352px}
svg text{font-family:'National Park';font-weight:600}
</style>
<div class="name"><svg width="44" height="44" viewBox="0 0 44 44"><rect width="44" height="44" rx="10" fill="#1e2220"/>${mark(8, 8, 28)}</svg>OpenKey</div>
<h1>${esc(title)}</h1>
<p>${esc(text)}</p>
<svg class="board" width="${n(board.width)}" height="${n(board.height)}">${board.svg}</svg>`;
}

/** Brand page → what OpenKey configures there, and a board of that brand to draw. */
const BRAND_CARDS: [
  slug: string,
  brand: string,
  text: string,
  board: DemoKind | (() => KeyboardLayout),
][] = [
  [
    'ajazz',
    'AJAZZ',
    'AK820, AK680, AK980 and more: keys, lighting, macros and the screen.',
    'ak820',
  ],
  [
    'royal-kludge',
    'Royal Kludge',
    'C87 HE, R75, M87 and the classic RK61 to RK100: keys, lighting and actuation.',
    'rk-r75',
  ],
  [
    'madlions',
    'MADLIONS',
    'MAD60 HE, MAD68 HE, FIRE68 and FGG boards: actuation, Rapid Trigger, keys and lighting.',
    'mad68-he',
  ],
  ['aula', 'AULA', 'F75, F87S, F99 and WIN60 HE, by cable or receiver.', 'aula-f99-usb'],
  ['dareu', 'Dareu', 'COOL 60, 68 and 71: actuation, Rapid Trigger, polling rate, keys.', 'cool68'],
  [
    'keychron',
    'Keychron',
    'Q, V, K, C and HE series: every layer, knobs, macros and lighting.',
    () => LAYOUTS['ansi-75'] ?? LAYOUTS['ak820-max']!,
  ],
  ['akko', 'Akko', 'ROYUAN and QMK/VIA boards: keys, lighting and magnetic switches.', () => tkl],
  [
    'monsgeek',
    'MonsGeek',
    'FUN60, M1 V5 and the M series: keys, lighting, actuation.',
    () => sixty,
  ],
  [
    'corsair',
    'Corsair',
    'K55 to K100: effects and a colour for every key, no iCUE.',
    'corsair-k100',
  ],
  [
    'razer',
    'Razer',
    'BlackWidow, Huntsman and more: effects and per-key colour, no Synapse.',
    () => tkl,
  ],
  [
    'logitech',
    'Logitech G',
    'G213 to G915: effects and per-key colour, no G HUB.',
    'logitech-g810',
  ],
  ['wooting', 'Wooting', '60HE, 80HE and Two HE: per-key and solid lighting.', () => sixty],
  [
    'asus',
    'ASUS ROG',
    'Azoth, Falchion, Scope and Strix: Aura lighting, no Armoury Crate.',
    'asus-azoth',
  ],
  [
    'drunkdeer',
    'DrunkDeer',
    'A75, G75, G65 and G60: actuation, Rapid Trigger and lighting.',
    'drunkdeer-a75',
  ],
  [
    'nuphy',
    'NuPhy',
    'Air, Field and Halo HE plus QMK/VIA boards: keys, lighting, actuation.',
    'nuphy-air60he',
  ],
  ['zuoya', 'Zuoya', 'GMK87: its colour screen, clock and lighting.', 'gmk87'],
  [
    'cherry',
    'Cherry',
    'MX Board and KC boards: effects, brightness and per-key colour.',
    'cherry-mx3s',
  ],
  ['steelseries', 'SteelSeries', 'Apex 5, 7, 9 and Pro: per-key colour without GG.', () => tkl],
];

const standard = (size: '60' | 'tkl') =>
  ansiLayout({ id: size, name: size, size, light: () => null, source: 'Standard ANSI geometry' });
const sixty = standard('60');
const tkl = standard('tkl');

const HERO: KeyboardLayout = { ...LAYOUTS['ak820-max']!, extras: HERO_EXTRAS };
const screen = film(filmStrip('kitty', 48));

/** `inset` keeps the mark inside the circle that maskable icons may be cut to. */
const iconSvg = (radius: number, inset: number) =>
  `<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 512 512"><rect width="512" height="512" rx="${radius}" fill="#1e2220"/>${mark(inset, inset, 512 - 2 * inset)}</svg>\n`;

const executablePath =
  process.env.CHROME_PATH ??
  ['/usr/bin/google-chrome', '/usr/bin/chromium', '/usr/bin/chromium-browser'].find(existsSync);
mkdirSync(BRANDS_DIR, { recursive: true });
writeFileSync(path.join(PUBLIC, 'icon.svg'), iconSvg(112, 92));

const browser = await chromium.launch({ executablePath });
try {
  const page = await browser.newPage({ viewport: { width: 1200, height: 630 } });
  const shoot = async (html: string, file: string) => {
    await page.setContent(html);
    await page.evaluate(() => document.fonts.ready);
    await page.screenshot({ path: path.join(PUBLIC, file) });
  };
  await shoot(
    cardHtml({
      title: 'Configure your keyboard in the browser.',
      text: `${IDS} keyboards, ${PROTOCOL_FAMILIES} protocol families. Free, open source, no account.`,
      layout: HERO,
    }),
    'og.png',
  );
  for (const [slug, brand, text, board] of BRAND_CARDS) {
    const layout = typeof board === 'function' ? board() : await layoutOf(board);
    if (!layout) throw new Error(`${slug}: no keyboard to draw`);
    await shoot(cardHtml({ title: `${brand} keyboards`, text, layout }), `og/brands/${slug}.png`);
  }
  for (const [file, size, radius, inset] of [
    ['icon-192.png', 192, 112, 92],
    ['icon-512.png', 512, 112, 92],
    ['icon-maskable-512.png', 512, 0, 132],
    ['apple-touch-icon.png', 180, 0, 92],
  ] as const) {
    await page.setViewportSize({ width: size, height: size });
    await page.setContent(
      `<style>body{margin:0}svg{display:block;width:${size}px;height:${size}px}</style>${iconSvg(radius, inset)}`,
    );
    await page.screenshot({ path: path.join(PUBLIC, file), omitBackground: true });
  }
  console.log(`Drew the icons, og.png and ${BRAND_CARDS.length} brand pictures.`);
} finally {
  await browser.close();
}
