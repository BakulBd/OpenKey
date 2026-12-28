#!/usr/bin/env node
/**
 * The README's animated tour (docs/images/tour.webp): the built app with simulated keyboards, a drawn
 * pointer and a caption per scene. Needs `pnpm build:web` first and ffmpeg with libwebp.
 */
import { execFileSync } from 'node:child_process';
import { mkdtemp, rm, stat, writeFile } from 'node:fs/promises';
import os from 'node:os';
import path from 'node:path';
import { chromium } from 'playwright-core';
import { CHROME, serve } from '../e2e/server.mjs';

const OUT = path.resolve(import.meta.dirname, '../../docs/images/tour.webp');
const SIZE = { width: 1400, height: 860 };
const dir = await mkdtemp(path.join(os.tmpdir(), 'openkey-tour-'));
const { server, url } = await serve();
const browser = await chromium.launch({ executablePath: CHROME, headless: true });
const page = await (
  await browser.newContext({ colorScheme: 'dark', viewport: SIZE, reducedMotion: 'reduce' })
).newPage();

page.setDefaultTimeout(8000);

const frames = [];
let caption = '';
let pointer = { x: SIZE.width / 2, y: SIZE.height * 0.7 };

/** Draws the pointer and the caption over the page, then keeps the picture for `ms`. */
async function frame(ms) {
  await page.evaluate(
    ({ text, x, y }) => {
      const layer = (id, css) => {
        let el = document.getElementById(id);
        if (!el) {
          el = document.createElement('div');
          el.id = id;
          document.body.append(el);
        }
        Object.assign(el.style, { position: 'fixed', zIndex: 9999, pointerEvents: 'none' }, css);
        return el;
      };
      layer('tour-caption', {
        ...{ right: '34px', top: '62px', whiteSpace: 'nowrap' },
        ...{ padding: '9px 18px 14px', borderRadius: '7px', background: '#d2411d', color: '#fff' },
        ...{ font: "600 22px 'National Park'", boxShadow: 'inset 0 -5px 0 #9c2c11' },
      }).textContent = text;
      layer('tour-pointer', {
        ...{ left: `${x - 11}px`, top: `${y - 11}px`, width: '22px', height: '22px' },
        ...{ borderRadius: '50%', background: '#fffc', border: '3px solid #d2411d' },
        boxSizing: 'border-box',
      });
    },
    { text: caption, ...pointer },
  );
  const file = path.join(dir, `${String(frames.length).padStart(4, '0')}.png`);
  await page.screenshot({ path: file });
  frames.push({ file, ms });
}

/** Films a drawing that moves by itself: every picture stays as long as it took to take the next. */
async function film(ms) {
  const end = Date.now() + ms;
  while (Date.now() < end) {
    const start = Date.now();
    await frame(0);
    await page.waitForTimeout(40);
    frames.at(-1).ms = Date.now() - start;
  }
}

async function moveTo(locator, steps = 5) {
  await locator.scrollIntoViewIfNeeded();
  const box = await locator.boundingBox();
  const to = { x: box.x + box.width / 2, y: box.y + box.height / 2 };
  const from = pointer;
  for (let i = 1; i <= steps; i++) {
    const k = 1 - (1 - i / steps) ** 2;
    pointer = { x: from.x + (to.x - from.x) * k, y: from.y + (to.y - from.y) * k };
    await frame(60);
  }
}

async function click(locator) {
  await moveTo(locator);
  await locator.click();
}

const key = (name) =>
  page
    .locator('.kb-key')
    .filter({ hasText: new RegExp(`^${name}`) })
    .first();

async function open(demo, route) {
  await page.goto(url, { waitUntil: 'networkidle' });
  await page.getByRole('searchbox', { name: /Search demos/ }).fill(demo);
  await page.locator('.demo-picker').getByRole('button', { name: demo, exact: true }).click();
  await page.waitForURL(/#\/overview/);
  await page.goto(url + route);
  await page.locator('.kb-key').first().waitFor();
}

try {
  await open('Keychron V1 Max', '#/keymap');
  caption = 'Pick a key, choose what it does';
  await frame(1000);
  await moveTo(key('Caps'));
  await key('Caps').dispatchEvent('pointerdown');
  await frame(500);
  const search = page.getByPlaceholder(/Search/).first();
  await click(search);
  for (const text of ['es', 'esc']) {
    await search.fill(text);
    await frame(220);
  }
  await click(page.locator('.key-result').first());
  await frame(900);
  caption = 'Review every change before it is sent';
  await click(page.getByRole('button', { name: /Review 1 change/ }));
  const write = page.getByRole('dialog').getByRole('button', { name: /Write 1 change/ });
  await write.waitFor();
  await frame(1500);
  await click(write);
  caption = 'Written, read back and verified';
  await page.locator('.changebar.cb-verified:visible').first().waitFor();
  await frame(1400);

  await open('AJAZZ AK820 MAX (screen)', '#/keymap');
  await page.goto(url + '#/rgb');
  caption = 'See an effect before you send it';
  await page.getByRole('button', { name: 'Play', exact: true }).click();
  await page.getByRole('checkbox', { name: 'Rainbow colours' }).check();
  await film(900);
  await click(page.getByRole('radio', { name: 'Ripples', exact: true }));
  await film(1800);
  await page.getByRole('button', { name: 'Discard changes' }).click();
  await page.getByRole('tab', { name: 'Per-key colour' }).click();
  caption = 'Paint every key';
  const keys = page.locator('.kb-key:visible');
  await keys.first().waitFor();
  await page.getByRole('button', { name: 'All off' }).click();
  const spots = await keys.evaluateAll((els) =>
    els.map((el, i) => {
      const r = el.getBoundingClientRect();
      return { i, x: r.x + r.width / 2, y: r.y + r.height / 2 };
    }),
  );
  spots.sort((a, b) => a.x + a.y * 0.5 - (b.x + b.y * 0.5));
  await frame(500);
  const brush = page.getByLabel('Brush');
  for (const [n, spot] of spots.entries()) {
    const hue = Math.round((n / spots.length) * 320);
    const channel = (k) => {
      const v = (k + hue / 60) % 6;
      return Math.round(255 * (1 - Math.max(0, Math.min(v, 4 - v, 1))));
    };
    const hex = [5, 3, 1].map((k) => channel(k).toString(16).padStart(2, '0')).join('');
    await brush.fill(`#${hex}`);
    await keys.nth(spot.i).dispatchEvent('pointerdown');
    await keys.nth(spot.i).dispatchEvent('pointerup');
    pointer = { x: spot.x, y: spot.y };
    if (n % 5 === 4) await frame(70);
  }
  await frame(1300);

  await open('Keychron K8 HE', '#/actuation');
  caption = 'Tune magnetic switches key by key';
  await frame(800);
  await click(page.getByRole('button', { name: 'Select WASD' }));
  await frame(500);
  await click(page.getByRole('button', { name: /^FPS/ }));
  await page.locator('.press-demo').evaluate((el) => {
    window.scrollTo(0, el.getBoundingClientRect().bottom + window.scrollY - 600);
  });
  await page.locator('.press-demo').getByRole('button', { name: 'Play' }).click();
  await film(2600);

  await open('AJAZZ AK820 MAX (screen)', '#/keymap');
  await page.goto(url + '#/screen');
  caption = 'Put an animation on the keyboard’s screen';
  await page.locator('.tile canvas[data-ready]').nth(10).waitFor();
  for (const name of ['River boat', 'Koi pond']) {
    await click(page.locator('.tiles').getByRole('button', { name, exact: true }));
    await frame(900);
  }
  await page.evaluate(() => window.scrollTo(0, 0));
  await frame(1800);

  const list = frames.map((f) => `file '${f.file}'\nduration ${f.ms / 1000}`).join('\n');
  // The concat reader ignores the duration of the last entry unless the file is named again.
  await writeFile(path.join(dir, 'list.txt'), `${list}\nfile '${frames.at(-1).file}'\n`);
  execFileSync('ffmpeg', [
    ...['-y', '-loglevel', 'error', '-f', 'concat', '-safe', '0', '-i', path.join(dir, 'list.txt')],
    ...['-fps_mode', 'vfr', '-vf', 'scale=1000:-2:flags=lanczos', '-c:v', 'libwebp_anim'],
    ...['-quality', '72', '-compression_level', '4', '-loop', '0', OUT],
  ]);
  const seconds = frames.reduce((n, f) => n + f.ms, 0) / 1000;
  const size = (await stat(OUT)).size / 1024;
  console.log(
    `docs/images/tour.webp: ${frames.length} frames, ${seconds.toFixed(1)} s, ${size.toFixed(0)} KiB`,
  );
} finally {
  await browser.close();
  server.close();
  await rm(dir, { recursive: true, force: true });
}
