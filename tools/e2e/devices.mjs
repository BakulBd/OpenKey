/** Exercise each simulator on the production build in its own browser context, with no hardware. */
import assert from 'node:assert/strict';
import { chromium } from 'playwright-core';
import { CHROME, serve } from './server.mjs';

const browser = await chromium.launch({ executablePath: CHROME, headless: true });
const { server, url } = await serve();
const desktop = { width: 1250, height: 860 };
const phone = { width: 375, height: 812 };
const problems = [];
let pages = 0;

/**
 * A keyboard takes 10 to 20 seconds. A page that stopped answering never ends by itself, and most
 * browser calls wait for it without a limit, so each keyboard and the whole run have their own.
 */
const DEMO_LIMIT_MS = 2 * 60_000;
const RUN_LIMIT_MS = 25 * 60_000;
const CLOSE_LIMIT_MS = 10_000;
/** Keyboards being checked, with their page. */
const open = new Map();

/** Settles as `work` does, or fails with `reason` after `ms`. */
async function within(ms, work, reason) {
  let timer;
  const limit = new Promise((_, reject) => {
    timer = setTimeout(() => reject(new Error(reason)), ms);
  });
  try {
    return await Promise.race([work, limit]);
  } finally {
    clearTimeout(timer);
  }
}

/** Closing waits for the page too: one that is stuck is left to the end of this process. */
const close = (what) =>
  within(CLOSE_LIMIT_MS, what.close(), 'did not close').catch(() => undefined);

const runLimit = setTimeout(() => {
  const stuck = [...open].map(([name, page]) => `${name} ${page.url()}`);
  console.error(
    [...problems, `Stopped after ${RUN_LIMIT_MS / 60_000} minutes. Still open:`, ...stuck].join(
      '\n',
    ),
  );
  process.exit(1);
}, RUN_LIMIT_MS);

async function fits(page, viewport) {
  await page.setViewportSize(viewport);
  const overflow = await page.evaluate(
    () => document.documentElement.scrollWidth - window.innerWidth,
  );
  assert(overflow <= 1, `page exceeds ${viewport.width}px by ${overflow}px`);
}

async function checkDemo(name) {
  const page = await browser.newPage({ viewport: desktop, reducedMotion: 'reduce' });
  open.set(name, page);
  page.setDefaultTimeout(7000);
  const report = (reason) => problems.push(`${name} ${page.url()}: ${reason}`);
  page.on('pageerror', (error) => report(error.message));
  page.on('console', (msg) => {
    if (msg.type() === 'error') report(msg.text());
  });
  const check = async () => {
    await page.goto(url);
    // The picker shows the first dozen; its search finds the rest.
    await page.getByRole('searchbox', { name: /Search demos/ }).fill(name);
    await page.locator('.demo-picker').getByRole('button', { name, exact: true }).click();
    await page.waitForURL(/#\/overview/);
    await page.locator('.device-hero').waitFor();
    const profile = page.getByRole('button', { name: /I have the/ });
    if (await profile.count()) await profile.first().click();
    const routes = await page
      .locator('nav .nav-item')
      .evaluateAll((links) =>
        links
          .map((a) => a.getAttribute('href'))
          .filter((h) =>
            /^#\/(rgb|keymap|macros|actuation|settings-device|mouse|overview|advanced|screen|vial|custom)$/.test(
              h,
            ),
          ),
      );
    assert(routes.includes('#/overview'), 'missing overview');
    for (const route of routes) {
      await page.goto(url + route);
      // Adjacent research pages reuse their heading element. Observe the active route instead.
      await page
        .locator(`nav [aria-current="page"][href="${route}"]`)
        .waitFor({ state: 'attached' });
      await page.locator('main h1').first().waitFor();
      await page
        .locator('#main .loading:visible, .status-op:visible')
        .first()
        .waitFor({ state: 'hidden' });
      const errors = await page
        .locator(
          '.n-error:visible, #main .callout.warn[role=alert]:visible, #main .card[role=alert]:visible',
        )
        .allTextContents();
      assert.equal(errors.length, 0, errors.join(' '));
      if (route === '#/rgb' && (await page.locator('#tab-perkey').count())) {
        await page.locator('#tab-perkey').click();
        await page.locator('.kb-key:visible').first().waitFor();
      }
      if (route === '#/keymap' && /^(Keychron|Lemokey|NuPhy (?!Air60 HE))/.test(name)) {
        await page.locator('.kb-key').first().waitFor();
        const clip = await page
          .locator('.studio .kb-wrap')
          .first()
          .evaluate((el) => el.scrollWidth - el.clientWidth);
        assert(clip <= 1, `keymap clipped by ${clip}px`);
      }
      await fits(page, phone);
      await fits(page, desktop);
      pages++;
    }
    // Round-trip the actual document through IndexedDB and the restore validator. No writes.
    await page.goto(url + '#/backup');
    await page.getByRole('button', { name: 'Keep in this browser' }).click();
    await page.getByRole('button', { name: 'Use', exact: true }).click();
    await page.getByRole('button', { name: 'Restore', exact: true }).waitFor();
    await fits(page, desktop);
    await fits(page, phone);
    pages++;
  };
  try {
    await within(DEMO_LIMIT_MS, check(), `no end after ${DEMO_LIMIT_MS / 1000} seconds`);
  } catch (e) {
    report(e.message);
  } finally {
    await close(page);
    open.delete(name);
  }
}

try {
  const landing = await browser.newPage({ viewport: desktop, reducedMotion: 'reduce' });
  await landing.goto(url);
  await landing.locator('.demo-options .demo').first().waitFor();
  await landing.getByRole('button', { name: 'Play', exact: true }).waitFor();
  await landing.locator('.demo-picker .more-button').click();
  const all = await landing
    .locator('.demo-options .demo')
    .evaluateAll((options) => options.map((n) => n.getAttribute('aria-label')));
  assert(all.length >= 76 && new Set(all).size === all.length, 'Missing or duplicate demos');
  // E2E_ONLY: check just the demos whose name contains this text.
  const names = all.filter((n) => n.includes(process.env.E2E_ONLY ?? ''));
  assert(names.length, 'No demo has that name');
  await fits(landing, phone);
  await landing.close();
  let next = 0;
  let done = 0;
  const run = async () => {
    while (next < names.length) {
      await checkDemo(names[next++]);
      if (++done % 25 === 0) console.log(`${done} of ${names.length} keyboards checked`);
    }
  };
  // E2E_PAGES: how many keyboards are open at once; three suit a small CI runner.
  await Promise.all(Array.from({ length: Number(process.env.E2E_PAGES) || 3 }, run));
  console.log(`Checked ${pages} pages across ${names.length} demos at desktop and phone widths.`);
  if (problems.length) {
    console.error(problems.join('\n'));
    process.exitCode = 1;
  }
} catch (e) {
  console.error(e);
  process.exitCode = 1;
} finally {
  clearTimeout(runLimit);
  await close(browser);
  server.close();
}
// A page that never closed would keep this process alive.
process.exit();
