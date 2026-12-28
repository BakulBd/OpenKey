#!/usr/bin/env node
/**
 * README screenshots: serves the built app (apps/web/dist), runs the demo keyboards and saves a
 * fixed set of 1440 × 900 pictures to docs/images. Only the firmware simulators are used, so no
 * keyboard plugged into the computer is ever opened.
 *
 *   pnpm build:web && pnpm screenshots
 */
import { mkdir } from 'node:fs/promises';
import path from 'node:path';
import { chromium } from 'playwright-core';
import { CHROME, serve } from '../e2e/server.mjs';

const OUT = path.resolve(import.meta.dirname, '../../docs/images');
const { server, url: base } = await serve();
await mkdir(OUT, { recursive: true });

const browser = await chromium.launch({ executablePath: CHROME, headless: true });
const saved = [];

async function session(scheme, fn) {
  const ctx = await browser.newContext({
    colorScheme: scheme,
    viewport: { width: 1440, height: 900 },
    deviceScaleFactor: 1,
  });
  const page = await ctx.newPage();
  page.setDefaultTimeout(8000);
  try {
    await fn(page);
  } finally {
    await ctx.close();
  }
}

async function shot(page, name) {
  // Let transitions and canvas previews settle.
  await page.waitForTimeout(600);
  await page.screenshot({ path: path.join(OUT, `${name}.png`) });
  saved.push(`${name}.png`);
}

/** Paints the per-key board left to right through the hue wheel (locally; nothing is applied). */
async function paintRainbow(page) {
  const keys = page.locator('.kb-key:visible');
  await keys.first().waitFor();
  const boxes = await keys.evaluateAll((els) =>
    els.map((e) => {
      const r = e.getBoundingClientRect();
      return { x: r.x + r.width / 2, y: r.y + r.height / 2 };
    }),
  );
  const minX = Math.min(...boxes.map((b) => b.x));
  const maxX = Math.max(...boxes.map((b) => b.x));
  const brush = page.getByLabel('Brush');
  const hex = (h) => {
    const f = (n) => {
      const k = (n + h / 60) % 6;
      return Math.round(255 * (1 - Math.max(0, Math.min(k, 4 - k, 1))));
    };
    return `#${[f(5), f(3), f(1)].map((v) => v.toString(16).padStart(2, '0')).join('')}`;
  };
  for (let i = 0; i < boxes.length; i++) {
    const b = boxes[i];
    await brush.fill(hex(Math.round(((b.x - minX) / (maxX - minX || 1)) * 300 + (b.y % 40))));
    await keys.nth(i).dispatchEvent('pointerdown');
    await keys.nth(i).dispatchEvent('pointerup');
  }
  await page.mouse.move(0, 0);
}

/** Opens a page of the app. Edits that were never applied make it ask first; they are dropped here. */
async function go(page, route) {
  await page.goto(base + route);
  const discard = page.getByRole('button', { name: 'Discard and continue' });
  await discard
    .or(page.locator(`nav [aria-current="page"][href="${route}"]`))
    .first()
    .waitFor();
  if (await discard.isVisible()) await discard.click();
}

async function demo(page, name) {
  await page.goto(base, { waitUntil: 'networkidle' });
  if (name) {
    await page.getByRole('searchbox', { name: /Search demos/ }).fill(name);
    await page.locator('.demo-picker').getByRole('button', { name, exact: true }).click();
  } else await page.getByRole('button', { name: 'Try demo' }).first().click();
  await page.waitForURL(/#\/overview/);
}

try {
  await session('dark', async (page) => {
    await page.goto(base, { waitUntil: 'networkidle' });
    await page.getByRole('heading', { level: 1 }).first().waitFor();
    await shot(page, 'landing');

    await demo(page);
    await page.getByText('How OpenKey recognised it').waitFor();
    await shot(page, 'overview');

    await go(page, '#/keymap');
    await page.locator('.kb-key[tabindex="0"]').focus();
    for (const k of ['ArrowDown', 'ArrowDown', 'ArrowRight', 'ArrowRight', 'Enter'])
      await page.keyboard.press(k);
    await shot(page, 'keymap');

    await go(page, '#/rgb');
    await page.getByRole('heading', { name: 'Lighting' }).first().waitFor();
    await page.getByRole('checkbox', { name: 'Rainbow colours' }).check();
    await page.locator('.lit .kb-key[style*="--light"]').first().waitFor();
    await shot(page, 'lighting');
    await page.getByRole('tab', { name: 'Per-key colour' }).click();
    await paintRainbow(page);
    await shot(page, 'per-key');

    await go(page, '#/macros');
    await page.locator('main h1').first().waitFor();
    // Record a short macro in the browser (kept local; nothing is uploaded).
    await page.getByRole('button', { name: 'Record' }).click();
    const recorder = page.getByLabel('Macro recorder');
    await recorder.focus();
    for (const k of ['Control+c', 'Alt+Tab', 'Control+v', 'Enter']) {
      await page.keyboard.press(k, { delay: 60 });
      await page.waitForTimeout(90);
    }
    // Leaving the recorder box stops recording.
    await page.locator('main h1').first().click();
    await shot(page, 'macros');

    await go(page, '#/screen');
    await page.locator('.tiles').getByRole('button', { name: 'Koi pond', exact: true }).click();
    await page.locator('.tile canvas[data-ready]').nth(20).waitFor();
    // The still pictures come first; give the animations time to replace them.
    await page.waitForTimeout(3000);
    await shot(page, 'screen');

    // Keyboard tester: start it and press a few keys (browser key events only).
    await go(page, '#/tester');
    await page.getByRole('button', { name: 'Start test' }).click();
    for (const k of [
      'KeyO',
      'KeyP',
      'KeyE',
      'KeyN',
      'KeyK',
      'KeyE',
      'KeyY',
      'Space',
      'ShiftLeft',
      'Enter',
    ])
      await page.keyboard.press(k, { delay: 40 });
    await shot(page, 'tester');

    await go(page, '#/typing');
    const line = await page.locator('.type-field > .visually-hidden').textContent();
    await page.getByRole('textbox', { name: 'Type the text shown' }).focus();
    for (const letter of line.slice(0, 14)) {
      await page.keyboard.press(letter === ' ' ? 'Space' : letter, { delay: 40 });
      await page.waitForTimeout(60);
    }
    await shot(page, 'typing');

    for (const [route, name] of [
      ['#/compat', 'compatibility'],
      ['#/doctor', 'doctor'],
    ]) {
      await go(page, route);
      await page.locator('main h1').first().waitFor();
      await shot(page, name);
    }
  });

  await session('dark', async (page) => {
    await demo(page, 'Keychron K8 HE');
    await go(page, '#/actuation');
    await page.getByRole('button', { name: 'Select WASD' }).click();
    await page.getByRole('button', { name: /^FPS/ }).click();
    // The drawing of one press, with the keys it belongs to above it.
    await page.locator('.press-demo').evaluate((el) => {
      window.scrollTo(0, el.getBoundingClientRect().bottom + window.scrollY - 560);
    });
    await shot(page, 'actuation');
  });

  await session('light', async (page) => {
    await demo(page);
    await go(page, '#/keymap');
    await page.locator('.kb-key').first().waitFor();
    await shot(page, 'keymap-light');
    await go(page, '#/rgb');
    await page.getByRole('heading', { name: 'Lighting' }).first().waitFor();
    await page.getByRole('checkbox', { name: 'Rainbow colours' }).check();
    await shot(page, 'lighting-light');
  });
} finally {
  await browser.close();
  server.close();
}
console.log(`saved ${saved.length} screenshots to docs/images: ${saved.join(', ')}`);
