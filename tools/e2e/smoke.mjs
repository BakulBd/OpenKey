#!/usr/bin/env node
/**
 * Browser smoke test: loads the built app (or a deployed URL), runs the demo through every page,
 * and fails on console errors, uncaught exceptions or missing content. Uses the system Chrome via
 * playwright-core, so no browser download is needed. Real hardware is never touched.
 *
 *   node tools/e2e/smoke.mjs                       # serves apps/web/dist on a local port
 *   node tools/e2e/smoke.mjs https://example.app   # tests a deployment
 *   SCREENSHOTS=dir node tools/e2e/smoke.mjs        # also saves screenshots
 *   E2E_ONLY=text node tools/e2e/smoke.mjs          # only the sections whose code has this text
 */
import { Buffer } from 'node:buffer';
import { CHROME, serve } from './server.mjs';
import { readFile, mkdir } from 'node:fs/promises';
import path from 'node:path';
import { chromium } from 'playwright-core';

/**
 * Pretends to be Chrome on a given OS, so OS-specific guidance (udev on Linux, vendor apps on
 * Windows/macOS) is tested the same way on every CI runner.
 */
const UA = {
  linux: [
    'Mozilla/5.0 (X11; Linux x86_64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/140.0.0.0 Safari/537.36',
    'Linux',
  ],
  mac: [
    'Mozilla/5.0 (Macintosh; Intel Mac OS X 10_15_7) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/159.0.0.0 Safari/537.36',
    'macOS',
  ],
  windows: [
    'Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/140.0.0.0 Safari/537.36',
    'Windows',
  ],
};
async function osContext(os) {
  const [userAgent, platform] = UA[os];
  const ctx = await browser.newContext({ userAgent });
  await ctx.addInitScript((p) => {
    Object.defineProperty(Navigator.prototype, 'userAgentData', {
      get: () => ({ platform: p, mobile: false, brands: [] }),
      configurable: true,
    });
  }, platform);
  return ctx;
}

const target = process.argv[2];
const local = target ? null : await serve();
const base = target ?? local.url;
const shots = process.env.SCREENSHOTS;
if (shots) await mkdir(shots, { recursive: true });

const browser = await chromium.launch({ executablePath: CHROME, headless: true });
// A missing control must fail the suite instead of leaving CI waiting indefinitely.
browser.on('context', (ctx) => ctx.setDefaultTimeout(15000));

/**
 * Lightweight accessibility audit of the rendered page (no extra dependency): every interactive
 * control has an accessible name, labelled images, one h1, unique ids, no positive tabindex.
 */
async function a11yAudit(page) {
  return page.evaluate(() => {
    const problems = [];
    const visible = (el) =>
      !!(el.offsetWidth || el.offsetHeight || el.getClientRects().length) &&
      window.getComputedStyle(el).visibility !== 'hidden';
    const name = (el) => {
      const by = el.getAttribute('aria-labelledby');
      if (by)
        return by
          .split(/\s+/)
          .map((id) => document.getElementById(id)?.textContent ?? '')
          .join(' ')
          .trim();
      const aria = el.getAttribute('aria-label');
      if (aria) return aria.trim();
      if (el.labels && el.labels.length)
        return [...el.labels]
          .map((l) => l.textContent)
          .join(' ')
          .trim();
      return (
        (el.textContent ?? '').trim() ||
        el.getAttribute('title') ||
        el.getAttribute('placeholder') ||
        ''
      );
    };
    for (const el of document.querySelectorAll(
      'button, a[href], input:not([type=hidden]), select, textarea, [role=tab], [role=gridcell]',
    )) {
      if (!visible(el) && !el.classList.contains('visually-hidden')) continue;
      if (!name(el))
        problems.push(
          `unnamed ${el.tagName.toLowerCase()}${el.className ? '.' + String(el.className).split(' ')[0] : ''}`,
        );
    }
    for (const el of document.querySelectorAll('[role=img]'))
      if (!el.getAttribute('aria-label')) problems.push('role=img without label');
    const h1 = [...document.querySelectorAll('h1')].filter(visible).length;
    if (h1 !== 1) problems.push(`${h1} visible h1`);
    const ids = [...document.querySelectorAll('[id]')].map((e) => e.id);
    const dup = ids.filter((id, i) => ids.indexOf(id) !== i);
    if (dup.length) problems.push(`duplicate ids: ${[...new Set(dup)].join(', ')}`);
    if (document.querySelector('[tabindex]:not([tabindex="0"]):not([tabindex="-1"])'))
      problems.push('positive tabindex');
    return problems;
  });
}
/** The start page's main button: "Connect keyboard", or "Open …" for a keyboard already allowed. */
const connect = (page) => page.locator('.connect-panel .hero-actions button').first().click();

/** Keyboards for `fakeHid`: identity and [usage page, usage, report bytes] per collection. */
const KEYBOARDS = {
  bluetooth: [0x0c45, 0xfefe, 'AK820 MAX BT5.0', [0x01, 0x06, 8], [0x0c, 0x01, 2]],
  typing: [0x1234, 0x0002, 'Plain Keyboard', [0x01, 0x06, 8], [0x0c, 0x01, 2]],
  cable: [0x0c45, 0x8009, 'AK820 MAX', [0xff13, 0x01, 64], [0xff68, 0x61, 64]],
  // Looks like two families at once.
  twoKinds: [0x1234, 0x0001, 'Generic Keyboard', [0xff13, 0x01, 64], [0xff68, 0x61, 64]],
};
/**
 * A browser list with one keyboard in it (or none). `__replug` moves it to another link the way a
 * person does: the old entry disappears, then the new one is plugged in, already allowed or not.
 */
const fakeHid = (page, keyboard) =>
  page.addInitScript((first) => {
    const listeners = { connect: [], disconnect: [] };
    window.__hidSends = [];
    // One WebHID device per USB interface, as Chrome lists them.
    const make = ([vendorId, productId, productName, ...collections]) =>
      collections.map((c) => device(vendorId, productId, productName, c));
    const device = (vendorId, productId, productName, [usagePage, usage, n]) => {
      let last = new Uint8Array(64);
      const report = (n) => [{ reportId: 0, items: [{ reportSize: 8, reportCount: n }] }];
      const sent = (d) => {
        last = new Uint8Array(d.buffer ?? d).slice();
        window.__hidSends.push([...last.slice(0, 2)]);
        return Promise.resolve();
      };
      return {
        vendorId,
        productId,
        productName,
        opened: false,
        collections: [
          {
            usagePage,
            usage,
            children: [],
            inputReports: report(n),
            outputReports: report(n),
            featureReports: usagePage === 0xff13 ? report(n) : [],
          },
        ],
        open() {
          this.opened = true;
          return Promise.resolve();
        },
        close() {
          this.opened = false;
          return Promise.resolve();
        },
        sendReport: (_id, d) => sent(d),
        sendFeatureReport: (_id, d) => sent(d),
        // The SONiX handshake echoes the command and sets the ready byte.
        receiveFeatureReport: () => {
          const answer = new Uint8Array(64);
          if (last[0] === 4 && !window.__silent) answer.set([...last.slice(0, 3), 1]);
          return Promise.resolve(new DataView(answer.buffer));
        },
        addEventListener() {},
        removeEventListener() {},
      };
    };
    let present = first ? make(first) : [];
    let granted = [];
    const tell = (type, devices) => {
      for (const d of devices) for (const l of listeners[type]) l({ device: d });
    };
    window.__unplug = () => {
      const gone = present;
      present = granted = [];
      tell('disconnect', gone);
    };
    window.__plugIn = (k, allowed) => {
      present = make(k);
      granted = allowed ? present : [];
      tell('connect', granted);
    };
    const hid = {
      requestDevice: () => Promise.resolve((granted = present)),
      getDevices: () => Promise.resolve(granted),
      addEventListener: (type, l) => listeners[type]?.push(l),
      removeEventListener: (type, l) => {
        listeners[type] = (listeners[type] ?? []).filter((x) => x !== l);
      },
    };
    Object.defineProperty(Navigator.prototype, 'hid', { get: () => hid, configurable: true });
  }, keyboard);

/** Opens a built-in demo keyboard. The picker shows the first dozen; the search finds the rest. */
async function openDemo(page, name) {
  await page.getByRole('searchbox', { name: /Search demos/ }).fill(name);
  await page.locator('.demo-picker').getByRole('button', { name, exact: true }).click();
}
// Some editors show a review dialog before applying. Others immediately read the value back.
async function expectVerifiedDemoWrite(page) {
  const confirm = page
    .getByRole('dialog')
    .getByRole('button', { name: /Apply|Write|Confirm/ })
    .first();
  const verified = page.locator('.changebar.cb-verified:visible').first();
  await confirm.or(verified).first().waitFor();
  if (await confirm.isVisible()) await confirm.click();
  await verified.waitFor();
}

// Use the exported report descriptors with synthetic firmware replies.
async function installFixture(page, file) {
  const fixture = JSON.parse(
    await readFile(path.resolve(import.meta.dirname, '../../fixtures/diagnostics', file), 'utf8'),
  );
  await page.addInitScript((device) => {
    const k8 = Number(device.vendorId) === 0x3434;
    const sent = (window.__hidSends = []);
    const reports = (list) =>
      list.map(({ reportId, size }) => ({
        reportId,
        items: [{ reportSize: 8, reportCount: size }],
      }));
    const devices = device.interfaces.map((iface, index) =>
      Object.assign(new window.EventTarget(), {
        vendorId: Number(device.vendorId),
        productId: Number(device.productId),
        productName: device.productName,
        opened: false,
        collections: iface.collections.map((c) => ({
          usagePage: Number(c.usagePage),
          usage: Number(c.usage),
          children: [],
          inputReports: reports(c.inputReports),
          outputReports: reports(c.outputReports),
          featureReports: [],
        })),
        async open() {
          if (index !== 1) throw new Error('Opened the input-only sibling');
          this.opened = true;
        },
        async close() {
          this.opened = false;
        },
        async sendReport(id, data) {
          sent.push([...data]);
          if (k8) {
            if (!this.opened || index !== 1 || id !== 0 || data.length !== 32)
              throw new Error('Wrong K8 HE interface');
            // A sleeping VIA endpoint, followed by a Launcher-only response.
            if (data[0] === 1) return;
            const frame = new Uint8Array(32);
            if (data[0] === 0xa0) frame.set([0xa0, 2, 0, 2]);
            else if (data[0] === 0xa2) frame.set([0xa2, 0, 15]);
            else if (data[0] === 0xa3) frame.set([0xa3, 0]);
            else if (data[0] === 0xa9 && data[1] === 1) frame.set([0xa9, 1, 4]);
            else if (data[0] === 0xa9 && data[1] === 16) frame.set([0xa9, 16, 0, 3, 92, 3, 20, 20]);
            else if (data[0] === 0xa9 && data[1] === 18) {
              frame.set(data.subarray(0, 6));
              if (data[3] === 0 && data[4] === 0) frame.set([81, 4, 1, 0], 6);
            } else throw new Error('Unexpected K8 HE command');
            this.dispatchEvent(
              Object.assign(new window.Event('inputreport'), {
                data: new DataView(frame.buffer),
                reportId: 0,
              }),
            );
            return;
          }
          if (!this.opened || !index || id !== 0 || data.length !== 64)
            throw new Error('Wrong CRS command interface');
          if (data[4] === 0x0e) {
            const r = new Uint8Array(64);
            r.set([0xaa, 0x55, 0xcc, 0x33, 0x0e, 65, 1]);
            this.dispatchEvent(
              Object.assign(new window.Event('inputreport'), {
                data: new DataView(r.buffer),
                reportId: 0,
              }),
            );
          }
        },
      }),
    );
    const hid = Object.assign(new window.EventTarget(), {
      getDevices: async () => devices,
      requestDevice: async () => [devices[k8 ? 0 : 1]],
    });
    Object.defineProperty(Navigator.prototype, 'hid', { get: () => hid, configurable: true });
  }, fixture.device);
}

const failures = [];
const results = [];
/** Independent sections of the test: each opens its own browser context. */
const sections = [];
const section = (run) => sections.push(run);

for (const scheme of ['light', 'dark'])
  section(async () => {
    const ctx = await browser.newContext({
      colorScheme: scheme,
      reducedMotion: 'no-preference',
      viewport: { width: 1360, height: 900 },
    });
    const page = await ctx.newPage();
    page.on(
      'console',
      (m) => m.type() === 'error' && failures.push(`[${scheme}] console: ${m.text()}`),
    );
    page.on('pageerror', (e) => failures.push(`[${scheme}] pageerror: ${e.message}`));
    await page.addInitScript(() => {
      document.addEventListener('securitypolicyviolation', (e) =>
        console.error(`CSP violation: ${e.violatedDirective} ${e.blockedURI}`),
      );
    });
    await page.goto(base, { waitUntil: 'networkidle' });
    await page.getByRole('heading', { level: 1 }).first().waitFor();
    results.push(`landing: ${await page.getByRole('heading', { level: 1 }).first().textContent()}`);
    if (shots) await page.screenshot({ path: `${shots}/landing-${scheme}.png`, fullPage: true });
    results.push(`webhid in browser: ${await page.evaluate(() => 'hid' in navigator)}`);
    const served = await page.evaluate(async () => {
      const r = await fetch(location.pathname, { cache: 'no-store' });
      return [
        'content-security-policy',
        'permissions-policy',
        'x-content-type-options',
        'referrer-policy',
        'x-frame-options',
      ].map((h) => `${h}=${r.headers.get(h) ? 'set' : 'MISSING'}`);
    });
    results.push(`headers: ${served.join(' ')}`);
    if (served.some((h) => h.endsWith('MISSING')))
      failures.push(`missing security headers: ${served.join(' ')}`);
    // Permissions-Policy must still allow WebHID for this origin.
    results.push(
      `hid allowed by policy: ${await page.evaluate(() => (document.featurePolicy ?? document.permissionsPolicy)?.allowsFeature?.('hid') ?? 'n/a')}`,
    );

    // The start page's board: change the view, paint a key, press one on the real keyboard.
    const board = page.getByRole('region', { name: 'Example keyboard' });
    await board.getByRole('button', { name: 'Lighting' }).click();
    await board.getByRole('button', { name: 'Lighting', pressed: true }).waitFor();
    await board.locator('.lit .kb-key[style*="--light"]').first().waitFor();
    await board.getByRole('button', { name: 'Paint', exact: true }).click();
    await board.getByRole('group', { name: 'Paint colour' }).getByRole('button').nth(3).click();
    await board.locator('.kb-key').nth(20).click();
    await page.keyboard.down('g');
    await board.locator('.kb-key.is-pressed').waitFor();
    await page.keyboard.up('g');
    await board.getByRole('button', { name: 'Pause' }).click();
    await board.getByRole('button', { name: 'Play', pressed: true }).waitFor();
    const search = page.getByRole('searchbox', { name: /Search demos/ });
    await search.fill('0x1A2C:0x8FFF');
    if (
      (await page.locator('.demo-options .demo').count()) !== 1 ||
      !(await page.locator('.demo-options .demo').innerText()).includes('CRS')
    )
      failures.push('CRS USB ID search');
    await search.fill('no matching keyboard');
    await page.getByRole('button', { name: 'Clear search' }).click();
    await page.getByRole('button', { name: 'Try demo' }).first().click();
    await page.waitForURL(/#\/overview/);
    await page.getByText('How OpenKey recognised it').waitFor();
    if (shots) await page.screenshot({ path: `${shots}/overview-${scheme}.png`, fullPage: true });

    const navLinks = await page
      .locator('nav .nav-item')
      .evaluateAll((as) => as.map((a) => a.getAttribute('href')));
    results.push(`[${scheme}] nav: ${navLinks.join(' ')}`);
    for (const href of navLinks) {
      await page.goto(base + href);
      await page.locator('main h1').first().waitFor({ timeout: 10000 });
      const h1 = await page.locator('main h1').first().textContent();
      results.push(`[${scheme}] ${href} → ${h1}`);
      if (scheme === 'light') {
        const problems = await a11yAudit(page);
        if (problems.length) failures.push(`a11y ${href}: ${[...new Set(problems)].join('; ')}`);
      }
      if (shots)
        await page.screenshot({
          path: `${shots}/${href.replace(/[#/?]/g, '') || 'home'}-${scheme}.png`,
          fullPage: true,
        });
    }

    // Keyboard only: focus the board, move with arrows, select with Enter.
    await page.goto(base + '#/keymap');
    await page.locator('.kb-key[tabindex="0"]').focus();
    await page.keyboard.press('ArrowRight');
    await page.keyboard.press('ArrowDown');
    await page.keyboard.press('Enter');
    const inspectorTitle = await page.locator('.studio-side h2').first().textContent();
    if (!/\(slot \d+\)/.test(inspectorTitle ?? ''))
      failures.push(`keyboard selection did not open the key inspector: ${inspectorTitle}`);
    results.push(`[${scheme}] keyboard-only selection: ${inspectorTitle}`);
    await page.keyboard.press('Escape');

    // Keymap studio: stage a change, review it, apply against the simulator.
    await page.goto(base + '#/keymap');
    await page.locator('.kb-key').nth(30).dispatchEvent('pointerdown');
    await page.getByPlaceholder(/Search/).fill('volume');
    await page.locator('.key-result').first().click();
    await page.getByRole('button', { name: /Review 1 change/ }).click();
    await page
      .getByRole('dialog')
      .getByRole('button', { name: /Write 1 change/ })
      .click();
    // The outcome stays visible in the change bar (not only in a toast).
    await page
      .locator('.changebar')
      .getByText(/Sent · the keyboard cannot report it back|Saved and verified/)
      .waitFor();
    // Exactly the written key confirms it on the board.
    const settled = await page.locator('.kb-key.is-settled').count();
    if (settled !== 1) failures.push(`[${scheme}] ${settled} keys show as saved instead of 1`);
    results.push(`[${scheme}] keymap apply: ok`);

    // The footer's contributor wall is served by the site itself (img-src 'self').
    await page.goto(base, { waitUntil: 'networkidle' });
    // Avatars load lazily: bring the footer into view, then wait for them.
    await page.locator('.avatar-wall').scrollIntoViewIfNeeded();
    await page
      .waitForFunction(() =>
        [...document.querySelectorAll('.avatar-wall img')].every((i) => i.complete),
      )
      .catch(() => undefined);
    const avatars = await page
      .locator('.avatar-wall img')
      .evaluateAll((imgs) =>
        imgs.map((i) => ({ ok: i.complete && i.naturalWidth > 0, src: i.getAttribute('src') })),
      );
    if (!avatars.length || avatars.some((a) => !a.ok || !a.src.startsWith('./contributors/')))
      failures.push(`[${scheme}] contributor avatars missing or not self-hosted`);
    if (!(await page.getByRole('link', { name: 'Become a contributor' }).count()))
      failures.push(`[${scheme}] the footer has no contributor invitation`);
    results.push(`[${scheme}] footer: ${avatars.length} contributor avatar(s), self-hosted`);

    // Refresh on a deep route must work (static host, hash routing).
    await page.goto(base + '#/compat');
    await page.reload({ waitUntil: 'networkidle' });
    await page.locator('main h1').first().waitFor();
    results.push(
      `[${scheme}] refresh #/compat: ${await page.locator('main h1').first().textContent()}`,
    );
    await ctx.close();
  });

// Unknown-device mode end to end: a stubbed WebHID device with an AULA-like descriptor. The app must
// show read-only inspection and send nothing at all to the device.
section(async () => {
  const ctx = await browser.newContext();
  const page = await ctx.newPage();
  page.on('pageerror', (e) => failures.push(`[unknown] pageerror: ${e.message}`));
  await page.addInitScript(() => {
    const sent = (window.__hidSends = []);
    const record = (op) => () => {
      sent.push(op);
      return Promise.resolve(
        op === 'receiveFeatureReport' ? new DataView(new ArrayBuffer(64)) : undefined,
      );
    };
    const coll = (usagePage, usage, feature) => ({
      usagePage,
      usage,
      children: [],
      inputReports: [],
      outputReports: [],
      featureReports: feature
        ? [{ reportId: 6, items: [{ reportSize: 8, reportCount: 519 }] }]
        : [],
    });
    const device = {
      vendorId: 0x258a,
      productId: 0x010c,
      productName: 'USB-HID Keyboard',
      opened: false,
      collections: [coll(0x01, 0x06, false), coll(0xff00, 0x01, true)],
      open: () => Promise.resolve(),
      close: () => Promise.resolve(),
      sendReport: record('sendReport'),
      sendFeatureReport: record('sendFeatureReport'),
      receiveFeatureReport: record('receiveFeatureReport'),
      addEventListener() {},
      removeEventListener() {},
    };
    const hid = {
      requestDevice: () => Promise.resolve([device]),
      getDevices: () => Promise.resolve([device]),
      addEventListener() {},
      removeEventListener() {},
    };
    Object.defineProperty(Navigator.prototype, 'hid', { get: () => hid, configurable: true });
  });
  await page.goto(base, { waitUntil: 'networkidle' });
  await page.getByText('Other ways to connect').click();
  await page.getByRole('button', { name: 'Show every connected device' }).first().click();
  await page.waitForURL(/#\/overview/);
  await page.getByText('Technical details', { exact: true }).click();
  await page.getByText('Read-only.', { exact: true }).waitFor();
  const families = await page.locator('.explain').textContent();
  const sends = await page.evaluate(() => window.__hidSends.length);
  results.push(
    `unknown device: read-only view shown; possible AULA family listed: ${/AULA/.test(families)}; reports sent: ${sends}`,
  );
  if (sends !== 0) failures.push(`unknown-device mode sent ${sends} report(s)`);
  if (!/AULA/.test(families)) failures.push('unknown-device mode did not list the AULA signature');
  await ctx.close();
});

// Consent-gated identification: the AK820 topology under an identity no official software
// targets. Nothing may be sent until the user allows the handshake; then exactly START (04 18).
section(async () => {
  const ctx = await browser.newContext();
  const page = await ctx.newPage();
  page.on('pageerror', (e) => failures.push(`[consent] pageerror: ${e.message}`));
  await page.addInitScript(() => {
    const sent = (window.__hidSends = []);
    const items = (n) => [{ reportSize: 8, reportCount: n }];
    const mk = (usagePage, usage, input, output, feature) => ({
      usagePage,
      usage,
      children: [],
      inputReports: input ? [{ reportId: 0, items: items(input) }] : [],
      outputReports: output ? [{ reportId: 0, items: items(output) }] : [],
      featureReports: feature ? [{ reportId: 0, items: items(feature) }] : [],
    });
    const device = (collections) => ({
      vendorId: 0x1234,
      productId: 0x0001,
      productName: 'Generic Keyboard',
      opened: false,
      collections,
      open() {
        this.opened = true;
        return Promise.resolve();
      },
      close() {
        this.opened = false;
        return Promise.resolve();
      },
      sendReport: (id, d) => (
        sent.push(['out', id, [...new Uint8Array(d.buffer ?? d)].slice(0, 2)]),
        Promise.resolve()
      ),
      sendFeatureReport: (id, d) => (
        sent.push(['feature', id, [...new Uint8Array(d.buffer ?? d)].slice(0, 2)]),
        Promise.resolve()
      ),
      receiveFeatureReport: () => Promise.resolve(new DataView(new ArrayBuffer(64))),
      addEventListener() {},
      removeEventListener() {},
    });
    const devices = [
      device([mk(0xff13, 0x01, 64, 64, 64)]),
      device([mk(0xff68, 0x61, 64, 4096, 0)]),
    ];
    const hid = {
      requestDevice: () => Promise.resolve(devices),
      getDevices: () => Promise.resolve(devices),
      addEventListener() {},
      removeEventListener() {},
    };
    Object.defineProperty(Navigator.prototype, 'hid', { get: () => hid, configurable: true });
  });
  await page.goto(base, { waitUntil: 'networkidle' });
  await connect(page);
  await page.waitForURL(/#\/overview/);
  const identify = page.getByRole('button', { name: 'Identify my keyboard' });
  await identify.waitFor();
  if (shots) {
    await page.screenshot({ path: `${shots}/consent-desktop.png`, fullPage: true });
    await page.setViewportSize({ width: 390, height: 844 });
    await page.screenshot({ path: `${shots}/consent-mobile.png`, fullPage: true });
    const overflow = await page.evaluate(
      () => document.documentElement.scrollWidth - document.documentElement.clientWidth,
    );
    results.push(`consent page horizontal overflow at 390px: ${overflow}px`);
    if (overflow > 0) failures.push(`consent page scrolls horizontally at 390px (${overflow}px)`);
    await page.setViewportSize({ width: 1360, height: 900 });
  }
  const before = await page.evaluate(() => window.__hidSends.length);
  await identify.click();
  // This keyboard does not confirm: say so and offer another try, not the same question.
  await page.getByRole('heading', { name: /gave no answer OpenKey knows/ }).waitFor();
  await page.getByRole('button', { name: 'Ask again' }).waitFor();
  if (await identify.count()) failures.push('identification asks the same question again');
  await page.getByText('Technical details', { exact: true }).click();
  await page.getByText(/sent 1 identification report/).waitFor();
  const after = await page.evaluate(() => window.__hidSends);
  results.push(`consent: before=${before} after=${JSON.stringify(after)}`);
  if (before !== 0) failures.push(`identification sent ${before} report(s) before consent`);
  if (JSON.stringify(after) !== JSON.stringify([['feature', 0, [4, 0x18]]]))
    failures.push(`consented handshake sent ${JSON.stringify(after)}`);
  await ctx.close();
});

// A physical (stubbed) AK820 MAX: verified identity, experimental write with explicit opt-in, a
// visible write phase, then an unplug in the middle of a second write. The stub answers like the
// documented firmware (every command is echoed with status 01) and is slow on purpose.
section(async () => {
  const ctx = await browser.newContext({ viewport: { width: 1360, height: 900 } });
  const page = await ctx.newPage();
  page.on('pageerror', (e) => failures.push(`[hardware-stub] pageerror: ${e.message}`));
  await page.addInitScript(() => {
    const sent = (window.__hidSends = []);
    let last = new Uint8Array(64);
    const items = (n) => [{ reportSize: 8, reportCount: n }];
    const mk = (usagePage, usage, input, output, feature) => ({
      usagePage,
      usage,
      children: [],
      inputReports: input ? [{ reportId: 0, items: items(input) }] : [],
      outputReports: output ? [{ reportId: 0, items: items(output) }] : [],
      featureReports: feature ? [{ reportId: 0, items: items(feature) }] : [],
    });
    const wait = () => new Promise((r) => setTimeout(r, window.__hidDelay ?? 0));
    const device = (collections) => ({
      vendorId: 0x0c45,
      productId: 0x8009,
      productName: 'AK820 MAX',
      opened: false,
      collections,
      open() {
        this.opened = true;
        return Promise.resolve();
      },
      close() {
        this.opened = false;
        return Promise.resolve();
      },
      sendReport: () => wait(),
      async sendFeatureReport(_id, d) {
        await wait();
        last = new Uint8Array(d.buffer ?? d).slice();
        sent.push([...last.slice(0, 2)]);
      },
      async receiveFeatureReport() {
        await wait();
        const r = new Uint8Array(64);
        if (last[0] === 0x04) {
          r.set(last.slice(0, 3));
          r[3] = 1;
        }
        return new DataView(r.buffer);
      },
      addEventListener() {},
      removeEventListener() {},
    });
    const devices = [
      device([mk(0xff13, 0x01, 64, 64, 64)]),
      device([mk(0xff68, 0x61, 64, 4096, 0)]),
    ];
    const listeners = { connect: [], disconnect: [] };
    window.__unplug = () => {
      for (const l of listeners.disconnect) l({ device: devices[0] });
    };
    const hid = {
      requestDevice: () => Promise.resolve(devices),
      getDevices: () => Promise.resolve(devices),
      addEventListener: (type, l) => listeners[type]?.push(l),
      removeEventListener: (type, l) => {
        listeners[type] = (listeners[type] ?? []).filter((x) => x !== l);
      },
    };
    Object.defineProperty(Navigator.prototype, 'hid', { get: () => hid, configurable: true });
  });
  await page.goto(base, { waitUntil: 'networkidle' });
  await connect(page);
  await page.waitForURL(/#\/overview/);
  await page.locator('.statusbar').getByText('Connected · verified on this model').waitFor();
  results.push('hardware stub: status bar shows a verified match for a physical session');

  // Keymap: edit, review, confirm, write. The AK820 MAX keymap write is verified on hardware, so it
  // needs a confirmation but not the experimental opt-in.
  await page.goto(base + '#/keymap');
  await page.locator('.kb-key').nth(30).dispatchEvent('pointerdown');
  await page.getByPlaceholder(/Search/).fill('volume');
  await page.locator('.key-result').first().click();
  await page
    .locator('.statusbar')
    .getByText(/1 unapplied change/)
    .waitFor();
  await page.getByRole('button', { name: /Review 1 change/ }).click();
  await page
    .getByRole('dialog')
    .getByRole('button', { name: /Write 1 change/ })
    .click();
  const write = page.getByRole('dialog').getByRole('button', { name: 'Write', exact: true });
  if (await write.isDisabled())
    failures.push('a hardware-verified write still required the experimental opt-in');
  if (
    await page
      .getByRole('dialog')
      .getByLabel(/Enable experimental writes/)
      .count()
  )
    failures.push('the confirmation for a verified write offered the experimental opt-in');
  await page.evaluate(() => (window.__hidDelay = 40));
  await write.click();
  await page
    .locator('.statusbar')
    .getByText(/Writing to the keyboard/)
    .waitFor();
  await page
    .locator('.changebar')
    .getByText(/Sent · the keyboard cannot report it back/)
    .waitFor({ timeout: 15000 });
  const cmds = await page.evaluate(() =>
    window.__hidSends.filter((p) => p[0] === 4).map((p) => p[1].toString(16)),
  );
  results.push(`hardware stub: keymap write commands ${cmds.join(' ')}`);
  if (!cmds.includes('11') || !cmds.includes('2'))
    failures.push(`keymap write did not send the expected sequence: ${cmds}`);

  // Second write, unplugged while it runs: no spinner may survive, and the user is told the state is unknown.
  await page.locator('.kb-key').nth(31).dispatchEvent('pointerdown');
  await page.getByPlaceholder(/Search/).fill('mute');
  await page.locator('.key-result').first().click();
  await page.evaluate(() => (window.__hidDelay = 300));
  await page.getByRole('button', { name: /Review 1 change/ }).click();
  await page
    .getByRole('dialog')
    .getByRole('button', { name: /Write 1 change/ })
    .click();
  await page
    .locator('.statusbar')
    .getByText(/Writing to the keyboard/)
    .waitFor();
  await page.evaluate(() => window.__unplug());
  await page.getByText(/disconnected during/).waitFor();
  await page.locator('.statusbar').getByText('No keyboard connected').waitFor();
  if (await page.locator('.statusbar .spinner').count())
    failures.push('a spinner survived the unplug');
  results.push('hardware stub: unplug during a write ends the session without a stale spinner');
  await ctx.close();
});

// Linux permission problem: the browser lists the keyboard but cannot open it until the udev rule
// is installed. OpenKey must explain the fix, serve the installer, and connect on Retry.
section(async () => {
  const ctx = await osContext('linux');
  const page = await ctx.newPage();
  page.on('pageerror', (e) => failures.push(`[linux-setup] pageerror: ${e.message}`));
  await page.addInitScript(() => {
    window.__openOk = false;
    let last = new Uint8Array(64);
    const items = (n) => [{ reportSize: 8, reportCount: n }];
    const mk = (usagePage, usage, input, output, feature) => ({
      usagePage,
      usage,
      children: [],
      inputReports: input ? [{ reportId: 0, items: items(input) }] : [],
      outputReports: output ? [{ reportId: 0, items: items(output) }] : [],
      featureReports: feature ? [{ reportId: 0, items: items(feature) }] : [],
    });
    const device = (collections) => ({
      vendorId: 0x0c45,
      productId: 0x8009,
      productName: 'AK820 MAX',
      opened: false,
      collections,
      open() {
        if (!window.__openOk)
          return Promise.reject(
            new window.DOMException('Failed to open the device.', 'NotAllowedError'),
          );
        this.opened = true;
        return Promise.resolve();
      },
      close() {
        this.opened = false;
        return Promise.resolve();
      },
      sendReport: () => Promise.resolve(),
      sendFeatureReport(_id, d) {
        last = new Uint8Array(d.buffer ?? d).slice();
        return Promise.resolve();
      },
      receiveFeatureReport() {
        const r = new Uint8Array(64);
        if (last[0] === 0x04) {
          r.set(last.slice(0, 3));
          r[3] = 1;
        }
        return Promise.resolve(new DataView(r.buffer));
      },
      addEventListener() {},
      removeEventListener() {},
    });
    const devices = [
      device([mk(0xff13, 0x01, 64, 64, 64)]),
      device([mk(0xff68, 0x61, 64, 4096, 0)]),
    ];
    const hid = {
      requestDevice: () => Promise.resolve(devices),
      getDevices: () => Promise.resolve(devices),
      addEventListener() {},
      removeEventListener() {},
    };
    Object.defineProperty(Navigator.prototype, 'hid', { get: () => hid, configurable: true });
  });
  await page.goto(base, { waitUntil: 'networkidle' });
  await connect(page);
  await page.getByRole('heading', { name: 'Linux setup required' }).waitFor();
  if (shots) await page.screenshot({ path: `${shots}/linux-setup.png`, fullPage: true });
  const files = await page.evaluate(async () => {
    const get = async (u) => {
      const r = await fetch(u);
      return { ok: r.ok, text: await r.text() };
    };
    return {
      installer: await get('./linux/install-openkey-udev.sh'),
      rule: await get('./linux/70-openkey.rules'),
    };
  });
  if (!files.installer.ok || !files.installer.text.includes('OPENKEY_RULE_EOF'))
    failures.push('installer script is not served');
  if (!files.rule.ok || !files.rule.text.includes('SUBSYSTEM=="hidraw"'))
    failures.push('udev rule is not served');
  const cmd = await page.locator('.access-help .copy-line code').first().textContent();
  if (
    !/^curl -fsSL \S+\/linux\/install-openkey-udev\.sh -o \/tmp\/openkey-udev\.sh && sudo sh \/tmp\/openkey-udev\.sh$/.test(
      cmd ?? '',
    )
  )
    failures.push(`unexpected install command for a listed keyboard: ${cmd}`);
  // The user ran the installer and replugged: opening now works.
  await page.evaluate(() => (window.__openOk = true));
  await page.getByRole('button', { name: 'Retry connecting' }).click();
  await page.waitForURL(/#\/overview/);
  await page.locator('.statusbar').getByText('Connected · verified on this model').waitFor();
  results.push('linux setup: panel shown, rule and installer served, retry connected');
  await ctx.close();
});

// A keyboard the shipped rule does not list: the OS refuses to open it before any adapter probes it.
// OpenKey must still explain the Linux fix, with that keyboard's USB ID added to the command.
section(async () => {
  const ctx = await osContext('linux');
  const page = await ctx.newPage();
  page.on('pageerror', (e) => failures.push(`[linux-unlisted] pageerror: ${e.message}`));
  await page.addInitScript(() => {
    const dev = {
      vendorId: 0x1234,
      productId: 0x5678,
      productName: 'Some Keyboard',
      opened: false,
      collections: [
        {
          usagePage: 0xff00,
          usage: 1,
          children: [],
          inputReports: [],
          outputReports: [],
          featureReports: [{ reportId: 6, items: [{ reportSize: 8, reportCount: 32 }] }],
        },
      ],
      open: () =>
        Promise.reject(new window.DOMException('Failed to open the device.', 'NotAllowedError')),
      close: () => Promise.resolve(),
      sendReport: () => Promise.resolve(),
      sendFeatureReport: () => Promise.resolve(),
      receiveFeatureReport: () => Promise.resolve(new DataView(new ArrayBuffer(32))),
      addEventListener() {},
      removeEventListener() {},
    };
    window.__sent = 0;
    const hid = {
      requestDevice: () => Promise.resolve([dev]),
      getDevices: () => Promise.resolve([dev]),
      addEventListener() {},
      removeEventListener() {},
    };
    Object.defineProperty(Navigator.prototype, 'hid', { get: () => hid, configurable: true });
  });
  await page.goto(base, { waitUntil: 'networkidle' });
  await connect(page);
  await page.getByRole('heading', { name: 'Linux setup required' }).waitFor();
  const cmd = await page.locator('.access-help .copy-line code').first().textContent();
  if (!(cmd ?? '').endsWith('sudo sh /tmp/openkey-udev.sh --device 1234:5678'))
    failures.push(`install command does not add the unlisted keyboard: ${cmd}`);
  await page.getByText(/not in OpenKey’s list yet/).waitFor();
  results.push(
    'linux setup: unlisted keyboard detected before identification; command adds --device 1234:5678',
  );
  await ctx.close();
});

// Demo keyboards of the BY Tech family: AULA F75 and RK R75 (layout from RK's own web driver).
section(async () => {
  const ctx = await browser.newContext({ viewport: { width: 1360, height: 900 } });
  const page = await ctx.newPage();
  page.on('pageerror', (e) => failures.push(`[by-tech] pageerror: ${e.message}`));
  await page.goto(base, { waitUntil: 'networkidle' });
  await openDemo(page, 'AULA F75');
  await page.waitForURL(/#\/overview/);
  await page.locator('.dev-chip').getByText('AULA F75').waitFor();
  await page.goto(base + '#/rgb');
  await page.getByText('Fixed on').first().waitFor();
  if (shots) await page.screenshot({ path: `${shots}/aula-f75-lighting.png`, fullPage: true });
  await page.goto(base + '#/');
  await page.getByRole('link', { name: 'Continue' }).waitFor();
  await page.getByRole('button', { name: 'Disconnect' }).click();
  await page.getByRole('searchbox', { name: /Search demos/ }).fill('RK R75');
  if ((await page.locator('.demo-picker .demo').count()) !== 1)
    failures.push('Filtering demos by model failed');
  await openDemo(page, 'RK R75');
  await page.waitForURL(/#\/overview/);
  await page.locator('.dev-chip').getByText('RK R75 RGB (wired)').waitFor();
  await page.goto(base + '#/rgb');
  await page.getByText('Retro snake (default)').first().waitFor();
  if (shots) await page.screenshot({ path: `${shots}/rk-r75-lighting.png`, fullPage: true });
  // Key layers read from the keyboard: FN1 holds RK's factory media keys on F1–F12.
  await page.goto(base + '#/keymap');
  await page.getByRole('tab', { name: /FN1 layer/ }).click();
  await page.locator('.kb-key', { hasText: 'Esc' }).first().waitFor();
  await page.locator('.kb-key').nth(1).dispatchEvent('pointerdown');
  await page.getByPlaceholder(/Search/).fill('volume');
  await page.locator('.key-result').first().click();
  await page.getByRole('button', { name: /Review 1 change/ }).click();
  await page
    .getByRole('dialog')
    .getByRole('button', { name: /Write 1 change/ })
    .click();
  await page
    .locator('.changebar')
    .getByText(/Saved and verified/)
    .waitFor();
  if (shots) await page.screenshot({ path: `${shots}/rk-r75-fn1.png` });
  results.push(
    'by-tech demos: AULA F75 lighting decoded; RK R75 lighting named and an FN1 key written and read back',
  );
  await ctx.close();
});

// Manufacturer presets go through the same handshake and readback path as USB hardware.
section(async () => {
  const ctx = await browser.newContext({ viewport: { width: 1280, height: 840 } });
  const page = await ctx.newPage();
  page.on('pageerror', (e) => failures.push(`[built-in VIA] pageerror: ${e.message}`));
  await page.goto(base, { waitUntil: 'networkidle' });
  await page.getByRole('searchbox', { name: /Search demos/ }).fill('3434:0913');
  await page.getByRole('button', { name: 'Keychron V1 Max', exact: true }).click();
  await page.waitForURL(/#\/overview/);
  await page.goto(base + '#/keymap');
  await page.getByRole('tab', { name: 'Windows', exact: true, selected: true }).waitFor();
  if ((await page.locator('.kb-key').count()) !== 84) failures.push('Missing V1 Max keys or knob');
  await page.goto(base + '#/settings-device');
  const sleepOption = page.getByRole('combobox', { name: 'Wireless sleep after' });
  await sleepOption.selectOption('900');
  await page.locator('.skip').press('Enter');
  if (!page.url().endsWith('#/settings-device'))
    failures.push('Skip link changed the active editor');
  await page.evaluate(() => window.history.back());
  await page.getByRole('button', { name: 'Keep editing' }).click();
  if (!page.url().endsWith('#/settings-device') || (await sleepOption.inputValue()) !== '900')
    failures.push('Back navigation lost a pending edit');
  await page.locator('a.dev-chip').click();
  await page.getByRole('button', { name: 'Keep editing' }).click();
  await page.waitForURL(/#\/settings-device/);
  await page.keyboard.press('Control+k');
  const command = page.locator('.palette input');
  await command.press('ArrowDown');
  await command.fill('disconnect');
  await command.press('Enter');
  await page.getByRole('button', { name: 'Keep editing' }).click();
  if ((await sleepOption.inputValue()) !== '900')
    failures.push('The command palette lost pending changes');
  await page.getByRole('button', { name: 'Apply', exact: true }).click();
  await expectVerifiedDemoWrite(page);
  await page.evaluate(() => window.history.back());
  await page.waitForURL(/#\/keymap/);
  await page.goto(base + '#/backup');
  await page.getByRole('button', { name: 'Keep in this browser' }).click();
  await page.getByRole('button', { name: 'Use', exact: true }).click();
  const restore = page.getByRole('button', { name: 'Restore', exact: true });
  await restore.waitFor();
  await page.locator('input[type=file]').setInputFiles({
    name: 'invalid.json',
    mimeType: 'application/json',
    buffer: Buffer.from('{'),
  });
  await page.getByText('The file is not valid JSON.').waitFor();
  if (await restore.count()) failures.push('An invalid file left an old restore plan enabled');
  const { layers, mirrors } = await page.evaluate(async () => {
    const result = (req) =>
      new Promise((resolve, reject) => {
        req.onsuccess = () => resolve(req.result);
        req.onerror = () => reject(req.error);
      });
    const db = await result(window.indexedDB.open('openkey'));
    const tx = db.transaction(['mirror', 'records']);
    const [mirrors, records] = await Promise.all([
      result(tx.objectStore('mirror').count()),
      result(tx.objectStore('records').getAll()),
    ]);
    db.close();
    return { layers: records[0]?.data.fnLayers.additionalLayers.length, mirrors };
  });
  if (layers !== 2 || mirrors !== 0)
    failures.push('Demo backup or hardware storage isolation failed');
  await page.goto(base + '#/settings-device');
  await sleepOption.waitFor();
  await page.getByRole('button', { name: 'Disconnect' }).click();
  await page
    .locator('.demo-brands')
    .getByRole('button', { name: /^NuPhy / })
    .click();
  await openDemo(page, 'NuPhy Air75 V2');
  // Connecting from Device settings keeps that page open.
  await page.locator('.dev-chip').getByText('NuPhy Air75 V2').waitFor();
  await page.goto(base + '#/keymap');
  await page.getByRole('tab', { name: 'Windows Fn' }).click();
  await page
    .getByRole('gridcell', { name: /Transparent/ })
    .first()
    .waitFor();
  if ((await page.locator('.kb-sub').first().textContent()) !== '▽')
    failures.push('VIA transparent legend');
  if ((await page.locator('.kb-key').count()) !== 84 || (await page.getByRole('tab').count()) !== 8)
    failures.push('Incorrect NuPhy Air75 V2 layout or layers');
  await page.getByRole('button', { name: 'Disconnect' }).click();
  await page.goto(base + '#/compat');
  await page.getByRole('searchbox', { name: /Search a model/ }).fill('362D:0130');
  await page.getByRole('button', { name: 'Open demo', exact: true }).click();
  await page.waitForURL(/#\/keymap/);
  await page.locator('.kb-key').first().waitFor();
  if ((await page.locator('.kb-key').count()) !== 94)
    failures.push('Lemokey L3 demo from Compatibility');
  results.push(
    'built-in VIA demos: USB search, V1 Max knob and wireless sleep readback, Air75 V2 layers',
  );
  await ctx.close();
});

// QMK / VIA demo: the keymap asks for a definition, a matrix grid works, every layer is editable.
section(async () => {
  const ctx = await browser.newContext({ viewport: { width: 1360, height: 900 } });
  const page = await ctx.newPage();
  page.on('pageerror', (e) => failures.push(`[via] pageerror: ${e.message}`));
  await page.goto(base, { waitUntil: 'networkidle' });
  await openDemo(page, 'QMK / VIA board');
  await page.waitForURL(/#\/overview/);
  await page.goto(base + '#/keymap');
  await page.getByRole('heading', { name: 'Load this keyboard’s layout' }).waitFor();
  await page.getByText('No file? Use a matrix grid').click();
  await page.getByLabel('Rows').fill('5');
  await page.getByLabel('Columns').fill('15');
  await page.getByRole('button', { name: 'Use a grid' }).click();
  await page.getByRole('tab', { name: 'Layer 2' }).waitFor();
  await page.getByRole('tab', { name: 'Layer 2' }).click();
  const keys = await page.locator('.kb-key').count();
  if (shots) await page.screenshot({ path: `${shots}/via-keymap.png`, fullPage: true });
  if (keys !== 75) failures.push(`VIA grid shows ${keys} keys, expected 75`);
  if (await page.getByText(/Protocol error/).count())
    failures.push('VIA: an error toast appeared after choosing the grid');
  results.push(`via demo: definition step, 5×15 grid (${keys} keys), layers 0–3`);
  await ctx.close();
});

// Vial demo: the layout is read from the keyboard itself (read-only Vial commands), then used.
section(async () => {
  const ctx = await browser.newContext({ viewport: { width: 1360, height: 900 } });
  const page = await ctx.newPage();
  page.on('pageerror', (e) => failures.push(`[vial] pageerror: ${e.message}`));
  await page.goto(base, { waitUntil: 'networkidle' });
  await openDemo(page, 'Vial board');
  await page.waitForURL(/#\/overview/);
  await page.goto(base + '#/keymap');
  await page.getByRole('button', { name: 'Read the layout from the keyboard (Vial)' }).click();
  await page.locator('#main strong', { hasText: 'OpenKey Vial demo 60%' }).waitFor();
  await page.getByRole('button', { name: 'Use this layout' }).click();
  await page.getByRole('tab', { name: 'Layer 2' }).waitFor();
  const keys = await page.locator('.kb-key').count();
  if (shots) await page.screenshot({ path: `${shots}/vial-keymap.png`, fullPage: true });
  if (keys !== 63) failures.push(`Vial layout shows ${keys} keys (61 + knob ↺ ↻), expected 63`);
  results.push(`vial demo: layout read from the keyboard (${keys} keys incl. knob)`);
  // VIA custom menus from the keyboard's definition: read, conditional control, write + read-back.
  await page.goto(base + '#/custom');
  await page.getByLabel('Knob mode').waitFor();
  if (await page.getByText(/Scroll speed/).count())
    failures.push('custom menus: a showIf control is shown while its condition is false');
  await page.getByLabel('Knob mode').selectOption({ label: 'Scroll' });
  await page.getByText(/Scroll speed/).waitFor();
  await page.getByRole('button', { name: 'Apply', exact: true }).click();
  await expectVerifiedDemoWrite(page);
  if (shots) await page.screenshot({ path: `${shots}/vial-menus.png`, fullPage: true });
  results.push('vial demo: keyboard menus read, condition applied, write verified');
  // Vial extras: QMK settings and a tap dance, written and read back.
  await page.goto(base + '#/vial');
  await page.getByRole('tab', { name: 'QMK settings' }).waitFor();
  await page.getByLabel('Caps Lock acts as Ctrl').check();
  await page.getByRole('button', { name: 'Apply', exact: true }).click();
  await expectVerifiedDemoWrite(page);
  await page.getByRole('tab', { name: 'Tap dance' }).click();
  await page.getByRole('button', { name: /^Hold:/ }).click();
  await page.locator('.picker .search input').fill('esc');
  await page.locator('.key-results .key-result').first().click();
  await page.getByRole('button', { name: /^Hold: Esc/i }).waitFor();
  if (shots) await page.screenshot({ path: `${shots}/vial-extras.png`, fullPage: true });
  results.push('vial demo: QMK setting written and verified; tap dance editor works');
  await ctx.close();
});

// ZMK Studio demo (USB serial): locked at first, unlocked with the keyboard's own key, then a key is
// changed, saved and read back.
section(async () => {
  const ctx = await browser.newContext({ viewport: { width: 1360, height: 900 } });
  const page = await ctx.newPage();
  page.on('pageerror', (e) => failures.push(`[zmk] pageerror: ${e.message}`));
  await page.goto(base, { waitUntil: 'networkidle' });
  await openDemo(page, 'ZMK split');
  await page.getByText('Unlock the keyboard to edit it').waitFor();
  await page.waitForURL(/#\/overview/);
  await page.goto(base + '#/keymap');
  await page.locator('.kb-key').first().waitFor();
  const keys = await page.locator('.kb-key').count();
  if (keys !== 12) failures.push(`ZMK layout shows ${keys} keys, expected 12`);
  await page.locator('.kb-key').nth(1).dispatchEvent('pointerdown');
  await page.getByPlaceholder(/Search/).fill('volume');
  await page.locator('.key-result').first().click();
  await page.getByRole('button', { name: /Review 1 change/ }).click();
  await page
    .getByRole('dialog')
    .getByRole('button', { name: /Write 1 change/ })
    .click();
  await page
    .locator('.changebar')
    .getByText(/verified/i)
    .waitFor();
  if (shots) await page.screenshot({ path: `${shots}/zmk-keymap.png`, fullPage: true });
  results.push(`zmk demo: unlocked by its key, ${keys} keys, change saved and verified`);
  await ctx.close();
});

// K8 HE uses native increments and separate press/release settings.
section(async () => {
  const ctx = await browser.newContext({ viewport: { width: 1280, height: 840 } });
  const page = await ctx.newPage();
  page.on('pageerror', (e) => failures.push(`[K8 HE] pageerror: ${e.message}`));
  await page.goto(base, { waitUntil: 'networkidle' });
  await page.getByRole('searchbox', { name: /Search demos/ }).fill('3434:0E80');
  await page.getByRole('button', { name: 'Keychron K8 HE', exact: true }).click();
  await page.waitForURL(/#\/overview/);
  await page.goto(base + '#/actuation');
  await page.getByText(/K8 HE profile 1 of 3/).waitFor();
  await page.getByRole('button', { name: 'Select WASD' }).click();
  await page.getByRole('button', { name: /^FPS \(0\.4 mm/ }).click();
  if (await page.getByLabel('Continuous Rapid Trigger').count())
    failures.push('Invalid continuous RT option on K8 HE');
  await page.getByRole('button', { name: 'Apply', exact: true }).click();
  await expectVerifiedDemoWrite(page);
  await page.goto(base + '#/overview');
  await page.locator('.device-hero').waitFor();
  await page.goto(base + '#/actuation');
  await page.locator('.kb-key').first().waitFor();
  const count = await page.locator('.kb-key .kb-sub').filter({ hasText: '0.4 RT' }).count();
  if (count !== 4) failures.push(`K8 HE read back ${count} WASD settings, expected four`);
  results.push('K8 HE demo: verified WASD actuation and Rapid Trigger on profile 1');
  await ctx.close();
});

// libhmk (magnetic) demo: layout from the keyboard's metadata, per-key Rapid Trigger written and read back.
section(async () => {
  const ctx = await browser.newContext({ viewport: { width: 1360, height: 900 } });
  const page = await ctx.newPage();
  page.on('pageerror', (e) => failures.push(`[hmk] pageerror: ${e.message}`));
  await page.goto(base, { waitUntil: 'networkidle' });
  await openDemo(page, 'Magnetic (libhmk)');
  await page.waitForURL(/#\/overview/);
  await page.goto(base + '#/actuation');
  await page.getByRole('button', { name: 'Select all' }).click();
  // The drawing of one press counts again as soon as Rapid Trigger is on.
  await page.getByText('This movement types 1 letter').waitFor();
  await page.getByLabel('Rapid Trigger').check();
  await page.getByText('This movement types 2 letters').waitFor();
  await page.getByRole('button', { name: 'Apply', exact: true }).click();
  await expectVerifiedDemoWrite(page);
  const rt = await page.locator('.kb-key .kb-sub').filter({ hasText: 'RT' }).count();
  if (rt !== 12) failures.push(`HMK: ${rt} keys show Rapid Trigger after applying, expected 12`);
  const announced = await page.locator('.kb-key[aria-selected=true]').count();
  const grid = page.locator('.kb[role=grid][aria-multiselectable=true]');
  if (announced !== 12 || !(await grid.locator('[role=row]').count()))
    failures.push(`HMK: ${announced} selected keys are announced, expected 12 in rows`);
  // A settings file with its fields in another order is the same settings, not twelve changes.
  const file = page.waitForEvent('download');
  await page.getByRole('button', { name: 'Export settings' }).click();
  const saved = JSON.parse(await readFile(await (await file).path(), 'utf8'));
  const flip = (o) => Object.fromEntries(Object.entries(o).reverse());
  const load = (name, body) =>
    page.getByLabel('Import settings').setInputFiles({
      name,
      mimeType: 'application/json',
      buffer: Buffer.from(JSON.stringify(body)),
    });
  await load('same.json', { ...saved, actuations: saved.actuations.map(flip) });
  await page.getByText('Settings loaded. Check them, then apply.').waitFor();
  if (await page.getByText(/not yet written/).count())
    failures.push('HMK: a file with the same settings counts as changes');
  await load('bad.json', {
    ...saved,
    actuations: saved.actuations.map((a) => ({ ...a, actuationPoint: 999 })),
  });
  await page.getByText('This file has no usable actuation settings for this keyboard.').waitFor();
  await page.getByLabel('Import settings').focus();
  if (!(await page.getByLabel('Import settings').evaluate((el) => el === document.activeElement)))
    failures.push('HMK: Import settings cannot be reached with the keyboard');
  if (shots) await page.screenshot({ path: `${shots}/hmk-actuation.png`, fullPage: true });
  results.push(`hmk demo: Rapid Trigger on ${rt} keys, written and verified`);
  await ctx.close();
});

// ENDORFY Thock demo: the drawing plays the chosen effect, follows typing and can be paused; a macro
// shows its timing without being sent.
section(async () => {
  const ctx = await browser.newContext({ viewport: { width: 1360, height: 900 } });
  const page = await ctx.newPage();
  page.on('pageerror', (e) => failures.push(`[effects] pageerror: ${e.message}`));
  await page.goto(base, { waitUntil: 'networkidle' });
  await openDemo(page, 'ENDORFY Thock 75% Wireless');
  await page.waitForURL(/#\/overview/);
  await page.goto(base + '#/rgb');
  const picture = () =>
    page
      .locator('.lit .kb-key')
      .evaluateAll((keys) => keys.map((k) => k.style.getPropertyValue('--light')).join());
  await page.locator('.lit .kb-key[style*="--light"]').first().waitFor();
  const first = await picture();
  await page.waitForFunction(
    (was) =>
      [...document.querySelectorAll('.lit .kb-key')]
        .map((k) => k.style.getPropertyValue('--light'))
        .join() !== was,
    first,
  );
  await page.getByText('While Caps Lock is on, the keyboard turns that key white.').waitFor();
  await page.getByRole('radio', { name: 'Ripples' }).click();
  await page.getByText(/This effect follows your typing/).waitFor();
  await page.keyboard.down('g');
  await page.locator('.lit .kb-key.is-down').filter({ hasText: /^G$/ }).waitFor();
  await page.keyboard.up('g');
  await page.locator('.effect-preview').getByRole('button', { name: 'Pause' }).click();
  await page.locator('.effect-preview').getByRole('button', { name: 'Play' }).waitFor();
  const paused = await picture();
  await page.waitForTimeout(300);
  if ((await picture()) !== paused) failures.push('effects: the drawing moves after Pause');
  if (shots) await page.screenshot({ path: `${shots}/effect-preview.png` });

  await page.getByRole('button', { name: 'Discard' }).click();

  // Scrolling selects a direction that Launch does not use.
  const effect = (name) => page.getByRole('radio', { name, exact: true });
  const apply = page.getByRole('button', { name: 'Apply', exact: true });
  const modified = page.locator('.changebar.cb-modified');
  await effect('Launch').click();
  await apply.click();
  await page.locator('.changebar.cb-saved-unverified').waitFor();
  await effect('Scrolling').click();
  await modified.waitFor();
  await effect('Launch').click();
  await page.getByRole('radio', { name: 'Launch', checked: true }).waitFor();
  if (await apply.isEnabled()) failures.push('Thock counts an unused direction as a change');
  await page.getByLabel('Rainbow colours').check();
  await modified.getByText('1 change not yet written').waitFor();
  await page.getByRole('button', { name: 'Discard' }).click();

  // The key beside the tall Enter is the one a browser calls "Backslash" on this keyboard.
  await page.goto(base + '#/tester');
  await page.getByRole('button', { name: 'Start test' }).click();
  await page.keyboard.press('Backslash');
  await page.getByText('Backslash · 0x32').waitFor();
  await page.getByText(/^1 of \d+ keys tested$/).waitFor();
  if (shots) await page.screenshot({ path: `${shots}/tester-iso.png` });
  await page.getByRole('button', { name: 'Stop' }).click();

  await page.locator('nav a[href="#/macros"]').first().click();
  await page.getByRole('button', { name: /click/i }).click();
  await page.getByRole('button', { name: 'Show the timing' }).click();
  await page.locator('.events li.is-now').waitFor();
  await page.locator('.events li.is-now').waitFor({ state: 'detached' });
  await page.getByRole('button', { name: 'Show the timing' }).waitFor();
  results.push(
    'effects: drawn, typed, paused; macro timing shown; key beside the tall Enter found',
  );
  await ctx.close();
});

// AULA WIN 60 SE demo: keys, a pair, a macro without a last wait, lighting and Rapid Trigger, each read
// back from the simulated keyboard.
section(async () => {
  const ctx = await browser.newContext({ viewport: { width: 1360, height: 900 } });
  const page = await ctx.newPage();
  page.on('pageerror', (e) => failures.push(`[win 60 se] pageerror: ${e.message}`));
  await page.goto(base, { waitUntil: 'networkidle' });
  await openDemo(page, 'AULA WIN 60 SE');
  await page.waitForURL(/#\/overview/);
  await page.goto(base + '#/keymap');
  await page.locator('.kb-key[aria-label^="Caps"]').first().click();
  await page.getByLabel('When tapped').selectOption({ label: 'Esc' });
  await page.getByLabel('When held').selectOption({ label: 'Left Ctrl' });
  await page.getByRole('button', { name: /^Review 1 change/ }).click();
  await expectVerifiedDemoWrite(page);

  await page.goto(base + '#/macros');
  await page.getByRole('button', { name: 'Add click' }).click();
  await page.getByRole('button', { name: /^Upload 1 macro/ }).click();
  await expectVerifiedDemoWrite(page);
  if ((await page.locator('.events li').count()) !== 4)
    failures.push('WIN 60 SE: the wait after the last key of a macro is not shown');

  await page.goto(base + '#/rgb');
  await page.getByRole('radio', { name: 'Tides' }).click();
  await page.getByRole('button', { name: 'Apply', exact: true }).click();
  await expectVerifiedDemoWrite(page);
  if (shots) await page.screenshot({ path: `${shots}/win60se-rgb.png`, fullPage: true });

  await page.goto(base + '#/actuation');
  await page.getByRole('button', { name: 'Select WASD' }).click();
  await page.getByRole('button', { name: /^FPS/ }).click();
  await page.getByRole('button', { name: 'Apply', exact: true }).click();
  await expectVerifiedDemoWrite(page);
  // The pair is stored in the key map, so the keymap page must show it on both keys.
  await page.getByRole('button', { name: 'Apply key pair' }).click();
  await page.locator('.pair-list').getByText('A + D').waitFor();
  if (shots) await page.screenshot({ path: `${shots}/win60se-actuation.png`, fullPage: true });
  await page.goto(base + '#/keymap');
  await page.locator('.kb-key[aria-label*="SOCD"]').nth(1).waitFor();
  if (shots) await page.screenshot({ path: `${shots}/win60se-keymap.png`, fullPage: true });
  results.push('win 60 se demo: key, pair, macro, effect and Rapid Trigger written and verified');
  await ctx.close();
});

// AJAZZ AK980 V2 PRO demo: a tap-and-hold key, a pair of opposite keys and the factory's Fn functions.
section(async () => {
  const ctx = await browser.newContext({ viewport: { width: 1360, height: 900 } });
  const page = await ctx.newPage();
  page.on('pageerror', (e) => failures.push(`[ak980 v2] pageerror: ${e.message}`));
  await page.goto(base, { waitUntil: 'networkidle' });
  await openDemo(page, 'AJAZZ AK980 V2 PRO (8K, screen)');
  await page.waitForURL(/#\/overview/);
  await page.goto(base + '#/keymap');
  const key = (name) => page.locator(`.kb-key[aria-label^="${name}"]`).first();
  await key('Caps').click();
  await page.getByLabel('When tapped').selectOption({ label: 'Esc' });
  await page.getByLabel('When held').selectOption({ label: 'Left Alt' });
  await page.getByRole('button', { name: /^Review 1 change/ }).click();
  await expectVerifiedDemoWrite(page);
  await page.locator('.kb-key[aria-label*="Esc / hold: Left Alt (200 ms)"]').waitFor();
  // The pair is stored in the key map: both keys must show it at once, and lose it again.
  await page.getByRole('button', { name: 'W + S (forward and back)' }).click();
  await page.getByRole('button', { name: 'Apply key pair' }).click();
  await page.locator('.pair-list').getByText('W + S').waitFor();
  const paired = page.locator('.kb-key[aria-label*="SOCD"]');
  await paired.nth(1).waitFor();
  await page.getByRole('button', { name: 'Remove pair' }).click();
  await paired.first().waitFor({ state: 'detached' });
  await page.getByRole('tab', { name: 'Fn layer' }).click();
  await page.locator('.kb-key.is-locked[aria-label="F3: Mute"]').waitFor();
  if (await page.locator('.kb-key.is-mapped').count())
    failures.push('AK980 V2: factory Fn functions look like changes of the owner');
  if (shots) await page.screenshot({ path: `${shots}/ak980-v2-fn.png`, fullPage: true });
  results.push('ak980 v2 demo: tap-and-hold, key pair and factory Fn functions');
  await ctx.close();
});

// Magnetic AJAZZ AK820 MAX demo: sliders in the keyboard's own steps, read back unchanged.
section(async () => {
  const ctx = await browser.newContext({ viewport: { width: 1360, height: 900 } });
  const page = await ctx.newPage();
  page.on('pageerror', (e) => failures.push(`[ak820 he] pageerror: ${e.message}`));
  await page.goto(base, { waitUntil: 'networkidle' });
  await openDemo(page, 'AJAZZ AK820 MAX (NACODEX, HE)');
  await page.waitForURL(/#\/overview/);
  await page.goto(base + '#/actuation');
  await page.getByRole('button', { name: 'Select WASD' }).click();
  await page.getByRole('button', { name: 'FPS (0.4 mm, RT)' }).click();
  await page.getByRole('button', { name: 'Apply', exact: true }).click();
  await expectVerifiedDemoWrite(page);
  const fast = await page.locator('.kb-key .kb-sub').filter({ hasText: '0.4 RT' }).count();
  if (fast !== 4) failures.push(`AK820 MAX HE: ${fast} keys show 0.4 RT, expected 4`);
  // This firmware knows neither a switch type nor continuous Rapid Trigger.
  for (const label of ['Switch type', 'Continuous Rapid Trigger'])
    if (await page.getByLabel(label).count()) failures.push(`AK820 MAX HE offers “${label}”`);
  if (shots) await page.screenshot({ path: `${shots}/ak820-he.png`, fullPage: true });
  // On the AK680 MAX a pair gives its second key the first one's distances; the page must show it.
  await page.goto(base, { waitUntil: 'networkidle' });
  await openDemo(page, 'AJAZZ AK680 MAX (HE)');
  await page.waitForURL(/#\/overview/);
  await page.goto(base + '#/actuation');
  await page.locator('.kb-key[aria-label^="A:"], .kb-key[aria-label="A"]').first().click();
  await page.getByRole('button', { name: 'FPS (0.40 mm, RT)' }).click();
  await page.getByRole('button', { name: 'Apply', exact: true }).click();
  await expectVerifiedDemoWrite(page);
  const quick = page.locator('.kb-key .kb-sub').filter({ hasText: '0.40 RT' });
  await page.getByRole('button', { name: 'Apply key pair' }).click();
  await page.locator('.pair-list').getByText('A + D').waitFor();
  await quick.nth(1).waitFor();
  results.push('ak820 max he demo: 0.4 mm with Rapid Trigger written and verified');
  await ctx.close();
});

// AJAZZ AJ139 V2 MC mouse demo: debounce read from the mouse, changed, written and read back.
section(async () => {
  const ctx = await browser.newContext({ viewport: { width: 1360, height: 900 } });
  const page = await ctx.newPage();
  page.on('pageerror', (e) => failures.push(`[aj139] pageerror: ${e.message}`));
  await page.goto(base, { waitUntil: 'networkidle' });
  await openDemo(page, 'AJAZZ AJ139 mouse');
  await page.waitForURL(/#\/overview/);
  await page.goto(base + '#/mouse');
  const slider = page.getByLabel(/Debounce: 4 ms/);
  await slider.waitFor();
  await slider.fill('8');
  await page.getByText('Debounce: 8 ms').waitFor();
  await page.getByRole('button', { name: 'Apply', exact: true }).click();
  await expectVerifiedDemoWrite(page);
  if (shots) await page.screenshot({ path: `${shots}/aj139-mouse.png`, fullPage: true });
  results.push('aj139 demo: debounce 4 → 8 ms written and verified');
  await ctx.close();
});

// AJAZZ AJ179 mouse demo: the shared mouse page shows the AJ179's own settings (Motion Sync, lift-off).
section(async () => {
  const ctx = await browser.newContext({ viewport: { width: 1360, height: 900 } });
  const page = await ctx.newPage();
  page.on('pageerror', (e) => failures.push(`[aj179] pageerror: ${e.message}`));
  await page.goto(base, { waitUntil: 'networkidle' });
  await openDemo(page, 'AJAZZ AJ179 mouse');
  await page.waitForURL(/#\/overview/);
  await page.goto(base + '#/mouse');
  await page.getByText('Motion Sync').waitFor();
  await page.getByLabel('Lift-off distance').waitFor();
  await page.getByLabel(/Debounce: 8 ms/).waitFor();
  results.push('aj179 demo: mouse page rendered from the AJ179 schema');
  await ctx.close();
});

// Dynamic Lighting (HID LampArray) demo: the keyboard picture comes from the lamps the keyboard reports.
section(async () => {
  const ctx = await browser.newContext({ viewport: { width: 1360, height: 900 } });
  const page = await ctx.newPage();
  page.on('pageerror', (e) => failures.push(`[lamparray] pageerror: ${e.message}`));
  await page.goto(base, { waitUntil: 'networkidle' });
  await openDemo(page, 'Dynamic Lighting (LampArray)');
  await page.waitForURL(/#\/overview/);
  await page
    .getByText(/84 lamps/)
    .first()
    .waitFor({ state: 'attached' });
  results.push('lamparray demo: 84 lamps read from the keyboard');
  await ctx.close();
});

// MK870 demo (Winbond): the read-only protocol check runs on a click and only its shape is packaged.
section(async () => {
  const ctx = await browser.newContext({ viewport: { width: 1360, height: 900 } });
  const page = await ctx.newPage();
  page.on('pageerror', (e) => failures.push(`[mk870] pageerror: ${e.message}`));
  await page.goto(base, { waitUntil: 'networkidle' });
  await openDemo(page, 'FL Esports MK870');
  await page.waitForURL(/#\/overview/);
  await page.locator('.dev-chip').getByText('FL Esports MK870').waitFor();
  await page.goto(base + '#/lab');
  await page.getByRole('tab', { name: 'Report', exact: true }).click();
  await page.getByRole('heading', { name: 'Protocol checks' }).waitFor();
  await page.getByRole('button', { name: 'Run all checks' }).click();
  await page.getByText('driverModel: K223RGB').waitFor();
  await page.getByText('Answered: the keyboard repeated the command.').first().waitFor();
  await page.getByText('Preview the package').click();
  const pkg = await page
    .locator('details', { hasText: 'Preview the package' })
    .locator('pre')
    .textContent();
  if (
    !pkg?.includes('"protocolChecks"') ||
    !pkg.includes('"winbond-oem"') ||
    !pkg.includes('"driverModel": "K223RGB"')
  )
    failures.push(
      `MK870 package lacks the protocol check or the family hint: ${(pkg ?? '').slice(0, 300)}`,
    );
  if (pkg?.includes('"bytes"')) failures.push('MK870 package contains answer bytes');
  if (shots) await page.screenshot({ path: `${shots}/mk870-protocol-check.png`, fullPage: true });
  // FN1 layer (Fn+Tab): a change is reviewed and written like on the base layer.
  await page.goto(base + '#/keymap');
  await page.getByRole('tab', { name: /FN1 layer/ }).click();
  await page.locator('.kb-key').nth(30).dispatchEvent('pointerdown');
  await page.getByPlaceholder(/Search/).fill('volume');
  await page.locator('.key-result').first().click();
  await page.getByRole('button', { name: /Review 1 change/ }).click();
  await page
    .getByRole('dialog')
    .getByRole('button', { name: /Write 1 change/ })
    .click();
  await page
    .locator('.changebar')
    .getByText(/Sent · the keyboard cannot report it back|Saved and verified/)
    .waitFor();
  if (shots) await page.screenshot({ path: `${shots}/mk870-fn1-written.png` });
  results.push('mk870 demo: FN1 layer change reviewed and written');
  results.push('mk870 demo: protocol check answered; package has its shape and the family hint');
  await ctx.close();
});

// AJ179 demo: a mouse button is remapped on the Buttons page (written, kept as OpenKey's record).
section(async () => {
  const ctx = await browser.newContext({ viewport: { width: 1360, height: 900 } });
  const page = await ctx.newPage();
  page.on('pageerror', (e) => failures.push(`[aj179] pageerror: ${e.message}`));
  await page.goto(base, { waitUntil: 'networkidle' });
  await openDemo(page, 'AJAZZ AJ179 mouse');
  await page.waitForURL(/#\/overview/);
  await page.goto(base + '#/keymap');
  await page.locator('.kb-key', { hasText: 'Back' }).dispatchEvent('pointerdown');
  await page.getByPlaceholder(/Search/).fill('wheel');
  await page.locator('.key-result').first().click();
  await page.getByRole('button', { name: /Review 1 change/ }).click();
  await page
    .getByRole('dialog')
    .getByRole('button', { name: /Write 1 change/ })
    .click();
  await page
    .locator('.changebar')
    .getByText(/Sent · the keyboard cannot report it back|Saved and verified/)
    .waitFor();
  if (shots) await page.screenshot({ path: `${shots}/aj179-buttons.png` });
  results.push('aj179 demo: back button remapped and written');
  await ctx.close();
});

// RK61 demo (classic RK): the key map and per-key colours on the layout from RK's own key table.
section(async () => {
  const ctx = await browser.newContext({ viewport: { width: 1360, height: 900 } });
  const page = await ctx.newPage();
  page.on('pageerror', (e) => failures.push(`[rk61] pageerror: ${e.message}`));
  await page.goto(base, { waitUntil: 'networkidle' });
  await openDemo(page, 'RK61 RGB');
  await page.waitForURL(/#\/overview/);
  await page.goto(base + '#/keymap');
  await page.locator('.kb-key').first().waitFor();
  const keys = await page.locator('.kb-key').count();
  if (keys !== 61) failures.push(`RK61 layout has ${keys} keys, expected 61`);
  await page
    .locator('.kb-key', { hasText: /^Caps$/ })
    .first()
    .dispatchEvent('pointerdown');
  await page.getByPlaceholder(/Search/).fill('escape');
  await page.locator('.key-result').first().click();
  await page.getByRole('button', { name: /Review 1 change/ }).click();
  await page
    .getByRole('dialog')
    .getByRole('button', { name: /Write 1 change/ })
    .click();
  await page
    .locator('.changebar')
    .getByText(/Sent · the keyboard cannot report it back|Saved and verified/)
    .waitFor();
  if (shots) await page.screenshot({ path: `${shots}/rk61-keymap.png` });
  await page.goto(base + '#/perkey');
  await page
    .getByRole('button', { name: 'Fill all' })
    .click()
    .catch(() => undefined);
  if (shots) await page.screenshot({ path: `${shots}/rk61-perkey.png` });
  results.push('rk61 demo: layout from RK’s key table, Caps Lock remapped and written');
  await ctx.close();
});

// AULA F87S demo: the knob ring's colour is read, changed alone and read back.
section(async () => {
  const ctx = await browser.newContext({ viewport: { width: 1360, height: 900 } });
  const page = await ctx.newPage();
  page.on('pageerror', (e) => failures.push(`[f87s] pageerror: ${e.message}`));
  await page.goto(base, { waitUntil: 'networkidle' });
  await openDemo(page, 'AULA F87S 8K');
  await page.waitForURL(/#\/overview/);
  await page.goto(base + '#/rgb');
  await page.getByRole('tab', { name: 'Light zones' }).click();
  const ring = page.getByLabel('Knob ring');
  await ring.waitFor();
  await ring.fill('#ff0000');
  await page.getByRole('button', { name: 'Apply', exact: true }).click();
  const dialog = page.getByRole('dialog');
  if (await dialog.isVisible().catch(() => false))
    await dialog
      .getByRole('button')
      .filter({ hasText: /Write|Apply|Continue/ })
      .first()
      .click();
  await page.getByText('Saved and verified by read-back').first().waitFor();
  if (shots) await page.screenshot({ path: `${shots}/f87s-light-zones.png` });
  results.push('f87s demo: knob ring colour written and verified by read-back');
  await ctx.close();
});

// The AK680 V3 side light keeps its draft across tabs and reads its own settings back.
section(async () => {
  const ctx = await browser.newContext({ viewport: { width: 1280, height: 900 } });
  const page = await ctx.newPage();
  page.on('pageerror', (e) => failures.push(`[ak680] pageerror: ${e.message}`));
  await page.goto(base, { waitUntil: 'networkidle' });
  await openDemo(page, 'AJAZZ AK680 V3');
  await page.waitForURL(/#\/overview/);
  await page.goto(base + '#/rgb');
  const zones = page.getByRole('tab', { name: 'Light zones' });
  await zones.click();
  const panel = page.locator('#panel-zones');
  const mode = panel.getByRole('combobox');
  await mode.selectOption({ label: 'L6' });
  await panel.getByRole('slider', { name: /Brightness/ }).press('Home');
  await panel.getByRole('slider', { name: /Speed/ }).press('End');
  await panel.getByLabel(/Colour/).fill('#fa3110');
  await page.getByRole('tab', { name: 'Effects', exact: true }).click();
  await zones.click();
  if ((await mode.inputValue()) !== '5') failures.push('AK680 lost its side light draft');
  await panel.getByRole('button', { name: 'Apply', exact: true }).click();
  await expectVerifiedDemoWrite(page);
  results.push('AK680 V3 demo: side effect, brightness, speed and colour verified by read-back');
  await ctx.close();
});

// Screen gallery (demo): generated animations load into the local preview; nothing is uploaded.
section(async () => {
  const ctx = await browser.newContext({ viewport: { width: 1360, height: 900 } });
  const page = await ctx.newPage();
  page.on('pageerror', (e) => failures.push(`[gallery] pageerror: ${e.message}`));
  await page.goto(base, { waitUntil: 'networkidle' });
  await page.getByRole('button', { name: 'Try demo' }).first().click();
  await page.waitForURL(/#\/overview/);
  await page.goto(base + '#/screen');
  const tile = (name) => page.locator('.tiles').getByRole('button', { name, exact: true });
  const onScreen = async (name, frames) => {
    await page.locator('.screen-info h2').filter({ hasText: name }).waitFor();
    await page.locator(`.screen-info [data-frames="${frames}"]`).waitFor();
  };
  // Something is on the screen before anything is chosen.
  await onScreen('Typing cat', 24);
  const cards = await page.locator('.tile').count();
  if (cards < 75) failures.push(`gallery shows only ${cards} pictures`);
  await page.locator('.tile canvas[data-ready]').first().waitFor();
  await tile('Plasma').click();
  await onScreen('Plasma', 30);
  if (shots) await page.screenshot({ path: `${shots}/screen-gallery.png`, fullPage: true });
  // Categories and favourites (kept in this browser only).
  await page.getByRole('button', { name: 'Festive', exact: true }).click();
  const festive = await page.locator('.tile').allTextContents();
  if (!festive.some((x) => x.includes('Eid crescent')) || festive.length >= cards)
    failures.push('the Festive category does not filter the gallery');
  await page.getByRole('button', { name: 'Add Eid crescent to favourites' }).click();
  await page.getByRole('button', { name: 'Favourites', exact: true }).click();
  const favs = await page.locator('.tile').count();
  if (favs !== 1) failures.push(`favourites show ${favs} animations, expected 1`);
  await page.getByRole('button', { name: 'All', exact: true }).click();
  await page.getByRole('searchbox', { name: 'Search animations' }).fill('waving tail');
  await page
    .locator('.tiles')
    .getByRole('button', { name: /^Cat with a waving tail/ })
    .click();
  await onScreen('Cat with a waving tail', 2);
  results.push(`gallery: ${cards} pictures; Festive ${festive.length}; a public-domain GIF opens`);
  // There and back doubles the frames, minus the two ends; the file has as many.
  await page.getByRole('searchbox', { name: 'Search animations' }).fill('');
  await tile('Koi pond').click();
  await onScreen('Koi pond', 48);
  await page.getByRole('button', { name: 'There and back' }).click();
  await onScreen('Koi pond', 94);
  const [file] = await Promise.all([
    page.waitForEvent('download'),
    page.getByRole('button', { name: 'Save as GIF' }).click(),
  ]);
  const gif = await readFile(await file.path());
  if (file.suggestedFilename() !== 'koi-pond.gif' || gif.toString('latin1', 0, 6) !== 'GIF89a')
    failures.push(`GIF export: ${file.suggestedFilename()}, ${gif.length} bytes`);
  // The exported file opens again as a picture of one's own.
  await page.getByRole('tab', { name: 'My pictures' }).click();
  await page.locator('.dropzone input').setInputFiles({
    name: 'my pond.gif',
    mimeType: 'image/gif',
    buffer: gif,
  });
  await onScreen('my pond', 94);
  await page.getByRole('button', { name: 'Keep for later' }).click();
  await page.locator('.tile').filter({ hasText: 'my pond' }).waitFor();
  await page.reload();
  await page.getByRole('button', { name: 'Try demo' }).first().click();
  await onScreen('Typing cat', 24);
  await page.getByRole('tab', { name: 'My pictures' }).click();
  await tile('my pond').click();
  await onScreen('my pond', 94);
  await page.getByRole('button', { name: 'Remove my pond' }).click();
  await page.locator('.tile').waitFor({ state: 'detached' });
  results.push(`screen: GIF saved (${Math.round(gif.length / 1024)} KiB), reopened, kept, removed`);
  await page.getByRole('tab', { name: 'My name' }).click();
  await page.getByLabel('Your name').waitFor();
  const styles = await page.locator('.tile').count();
  await tile('Neon Pulse').click();
  await onScreen('Bakul · Neon Pulse', 30);
  await page.getByLabel('Your name').fill('Mira');
  await onScreen('Mira · Neon Pulse', 30);
  if (shots) await page.screenshot({ path: `${shots}/name-studio.png`, fullPage: true });
  if (styles < 10) failures.push(`My name shows only ${styles} styles`);
  results.push(`name cards: ${styles} styles; the one on the screen follows the typed name`);
  // Without a keyboard the same gallery is a page of its own.
  const open = await ctx.newPage();
  open.on('pageerror', (e) => failures.push(`[gallery page] pageerror: ${e.message}`));
  await open.goto(base + '#/gallery');
  await open.locator('.tile').first().waitFor();
  await open.getByLabel('Screen size').selectOption('240 × 135');
  const shape = await open.locator('.tft-canvas').evaluate((c) => [c.width, c.height].join());
  if (shape !== '240,135') failures.push(`gallery page: screen is ${shape}`);
  await ctx.close();
});

// Typing: a lesson finishes and unlocks the next, the speed test measures, and the results stay.
section(async () => {
  const ctx = await browser.newContext({ viewport: { width: 1280, height: 860 } });
  const page = await ctx.newPage();
  page.on('pageerror', (e) => failures.push(`[typing] pageerror: ${e.message}`));
  await page.goto(base + '#/typing');
  const field = page.getByRole('textbox', { name: 'Type the text shown' });
  const wanted = () => page.locator('.type-field > .visually-hidden').textContent();
  await field.focus();
  const line = await wanted();
  await page.keyboard.type(line.slice(0, 6), { delay: 20 });
  await page.keyboard.type('#');
  // In a lesson a wrong letter is marked and the text waits for the right one.
  if (!(await page.locator('.type-next.is-missed').count()))
    failures.push('typing: a wrong letter is not marked');
  await page.keyboard.type(line.slice(6), { delay: 20 });
  await page.locator('.type-end').waitFor();
  if (shots) await page.screenshot({ path: `${shots}/typing-lesson.png`, fullPage: true });
  await page.getByRole('tab', { name: 'Speed test' }).click();
  await page.getByRole('button', { name: '15 s' }).click();
  await field.focus();
  const text = await wanted();
  const end = Date.now() + 17000;
  for (let i = 0; Date.now() < end && !(await page.locator('.type-result').count()); i++)
    await page.keyboard.type(text[i], { delay: 60 });
  const speed = await page.locator('.type-figure').textContent();
  await page.reload();
  await page.getByRole('tab', { name: 'Progress' }).click();
  await page.locator('.type-figures').waitFor();
  results.push(
    `typing: lesson finished; speed test: ${speed.replace(/\s+/g, ' ').trim()}; progress kept`,
  );
  if (!/[1-9]/.test(speed)) failures.push(`typing: speed is ${speed}`);
  await ctx.close();
});

// Tester and latency lab work without a keyboard: a double press is named, and gaps are measured.
section(async () => {
  const ctx = await browser.newContext();
  const page = await ctx.newPage();
  page.on('pageerror', (e) => failures.push(`[tester] pageerror: ${e.message}`));
  await page.goto(base + '#/tester');
  await page.getByRole('button', { name: 'Start test' }).click();
  await page.keyboard.press('KeyA', { delay: 50 });
  // Two presses at once, as a worn switch sends them; real typing leaves far more time.
  await page.evaluate(() => {
    for (const type of ['keydown', 'keyup', 'keydown', 'keyup'])
      window.dispatchEvent(
        new window.KeyboardEvent(type, { code: 'KeyE', key: 'e', bubbles: true }),
      );
  });
  await page.getByText(/One press arrived twice: E \(1×\)/).waitFor();
  await page.getByText(/^2 of \d+ keys tested$/).waitFor();
  await page.goto(base + '#/latency');
  await page.getByRole('button', { name: 'Start measuring' }).click();
  for (let i = 0; i < 12; i++) await page.keyboard.press('KeyJ', { delay: 25 });
  await page.getByRole('button', { name: 'Stop' }).click();
  const gap = await page.locator('.run-stats dd').first().textContent();
  if (!(parseFloat(gap) > 10)) failures.push(`latency: usual gap is ${gap}`);
  results.push(`tester: double press named; latency: usual gap ${gap}`);
  await ctx.close();
});

// An old link to a page the connected keyboard has nothing for: say so, and offer what it has.
section(async () => {
  const ctx = await browser.newContext();
  const page = await ctx.newPage();
  page.on('pageerror', (e) => failures.push(`[missing page] pageerror: ${e.message}`));
  await page.goto(base, { waitUntil: 'networkidle' });
  await openDemo(page, 'QMK / VIA board');
  await page.waitForURL(/#\/overview/);
  await page.goto(base + '#/screen');
  await page.getByText('has nothing to change on this page').waitFor();
  if (await page.getByRole('button', { name: 'Connect keyboard' }).count())
    failures.push('A connected keyboard is asked to connect again');
  await page.locator('main nav').getByRole('link', { name: 'Keymap' }).click();
  await page.waitForURL(/#\/keymap/);
  await ctx.close();
});

// Phone width: no horizontal overflow, and the off-canvas navigation is out of the tab order when closed.
section(async () => {
  const ctx = await browser.newContext({
    viewport: { width: 390, height: 844 },
    hasTouch: true,
    isMobile: true,
  });
  const page = await ctx.newPage();
  page.on('pageerror', (e) => failures.push(`[mobile] pageerror: ${e.message}`));
  await page.goto(base, { waitUntil: 'networkidle' });
  await page.getByRole('button', { name: 'Try demo' }).first().click();
  await page.waitForURL(/#\/overview/);
  for (const r of [
    'overview',
    'keymap',
    'rgb',
    'macros',
    'screen',
    'settings-device',
    'backup',
    'profiles',
    'typing',
    'gallery',
    'tester',
    'latency',
    'lab',
    'compat',
    'doctor',
    'settings',
  ]) {
    await page.goto(base + '#/' + r);
    await page.locator('main h1').first().waitFor();
    const over = await page.evaluate(
      () => document.documentElement.scrollWidth - document.documentElement.clientWidth,
    );
    if (over > 0) failures.push(`[mobile] #/${r} overflows horizontally by ${over}px`);
  }
  const inertClosed = await page.locator('#side-nav').evaluate((el) => el.inert);
  await page.getByRole('button', { name: /navigation/i }).click();
  const inertOpen = await page.locator('#side-nav').evaluate((el) => el.inert);
  if (!(await page.locator('.content').evaluate((el) => el.inert)))
    failures.push('[mobile] Tab can leave the open navigation for the page under it');
  await page.keyboard.press('Escape');
  const inertAfter = await page.locator('#side-nav').evaluate((el) => el.inert);
  results.push(
    `mobile: nav inert closed=${inertClosed} open=${inertOpen} afterEscape=${inertAfter}`,
  );
  if (!(await page.locator('.nav-toggle').evaluate((el) => el === document.activeElement)))
    failures.push('[mobile] closing the navigation does not return focus to its button');
  if (!inertClosed || inertOpen || !inertAfter)
    failures.push('[mobile] navigation is reachable while hidden, or not while open');
  await ctx.close();
});

// Connection doctor: a keyboard granted with only its typing interface. The doctor must name the
// problem and the fix, and checking must send nothing. The model finder searches VIA's catalogue.
section(async () => {
  const ctx = await browser.newContext();
  const page = await ctx.newPage();
  page.on('pageerror', (e) => failures.push(`[doctor] pageerror: ${e.message}`));
  await page.addInitScript(() => {
    const sent = (window.__hidSends = []);
    const device = {
      vendorId: 0x258a,
      productId: 0x015e,
      productName: 'Gaming Keyboard',
      opened: false,
      collections: [
        {
          usagePage: 0x01,
          usage: 0x06,
          children: [],
          inputReports: [{ reportId: 0, items: [{ reportSize: 8, reportCount: 8 }] }],
          outputReports: [],
          featureReports: [],
        },
      ],
      open() {
        this.opened = true;
        return Promise.resolve();
      },
      close() {
        this.opened = false;
        return Promise.resolve();
      },
      sendReport: () => (sent.push('out'), Promise.resolve()),
      sendFeatureReport: () => (sent.push('feature'), Promise.resolve()),
      receiveFeatureReport: () => Promise.resolve(new DataView(new ArrayBuffer(8))),
      addEventListener() {},
      removeEventListener() {},
    };
    const hid = {
      requestDevice: () => Promise.resolve([device]),
      getDevices: () => Promise.resolve([device]),
      addEventListener() {},
      removeEventListener() {},
    };
    Object.defineProperty(Navigator.prototype, 'hid', { get: () => hid, configurable: true });
  });
  await page.goto(base + '#/doctor', { waitUntil: 'networkidle' });
  await page.getByRole('button', { name: 'Choose a keyboard to check' }).click();
  await page.getByText('Only the typing interface is available').waitFor();
  const fix = await page.locator('.doctor-item.st-fail .fix').first().textContent();
  const sends = await page.evaluate(() => window.__hidSends.length);
  results.push(
    `doctor: typing-only grant explained; fix shown: ${/other entry/.test(fix)}; reports sent: ${sends}`,
  );
  if (sends !== 0) failures.push(`the connection doctor sent ${sends} report(s)`);
  if (!/other entry/.test(fix)) failures.push('the doctor did not give the interface fix');

  await page.goto(base + '#/compat');
  await page.getByLabel('Search a model, e.g. RK61 or Keychron').fill('keychron q1');
  await page.getByText(/In VIA’s catalogue: \d+ of/).waitFor();
  results.push(`model finder: VIA catalogue search ok`);
  await ctx.close();
});

// Windows: a keyboard another program holds. The doctor names the vendor app, not permissions.
section(async () => {
  const ctx = await osContext('windows');
  const page = await ctx.newPage();
  page.on('pageerror', (e) => failures.push(`[windows-busy] pageerror: ${e.message}`));
  await page.addInitScript(() => {
    const device = {
      vendorId: 0x258a,
      productId: 0x010c,
      productName: 'Gaming Keyboard',
      opened: false,
      collections: [
        {
          usagePage: 0xff02,
          usage: 0x02,
          children: [],
          inputReports: [],
          outputReports: [],
          featureReports: [{ reportId: 6, items: [{ reportSize: 8, reportCount: 519 }] }],
        },
      ],
      open: () =>
        Promise.reject(new window.DOMException('Failed to open the device.', 'NotAllowedError')),
      close: () => Promise.resolve(),
      sendReport: () => Promise.resolve(),
      sendFeatureReport: () => Promise.resolve(),
      receiveFeatureReport: () => Promise.resolve(new DataView(new ArrayBuffer(8))),
      addEventListener() {},
      removeEventListener() {},
    };
    const hid = {
      requestDevice: () => Promise.resolve([device]),
      getDevices: () => Promise.resolve([device]),
      addEventListener() {},
      removeEventListener() {},
    };
    Object.defineProperty(Navigator.prototype, 'hid', { get: () => hid, configurable: true });
  });
  await page.goto(base + '#/doctor', { waitUntil: 'networkidle' });
  await page.getByRole('button', { name: 'Choose a keyboard to check' }).click();
  await page.getByText('Another program holds the keyboard').waitFor();
  results.push('windows (emulated): busy keyboard explained as a vendor app holding it');
  await ctx.close();
});

// Replay the K8 HE macOS descriptor with a chooser returning the joystick sibling.
section(async () => {
  const ctx = await osContext('mac');
  const page = await ctx.newPage();
  page.on('pageerror', (e) => failures.push(`[K8 HE WebHID] ${e.message}`));
  await installFixture(page, 'keychron-k8-he-3434-0e80.json');
  await page.goto(base, { waitUntil: 'networkidle' });
  await connect(page);
  await page.locator('nav a[href="#/actuation"]').first().click();
  await page.getByText(/K8 HE profile 1 of 3/).waitFor();
  if (await page.locator('nav a:is([href="#/keymap"],[href="#/macros"],[href="#/rgb"])').count())
    failures.push('K8 HE enabled VIA features without VIA');
  const sent = await page.evaluate(() => window.__hidSends);
  if (
    sent
      .slice(0, 3)
      .map((row) => row[0])
      .join() !== '1,1,160' ||
    sent.some((row) => row[0] === 0xa9 && ![1, 16, 18].includes(row[1]))
  )
    failures.push('Unexpected K8 HE probe or write');
  results.push(
    'macOS (emulated): K8 HE on FF60:0061 opened magnetic settings after two VIA timeouts',
  );
  await ctx.close();
});

// Issue #20. The consumer/FF01 sibling must stay closed and receiver consent alone must
// never enable lighting. Exercise the real provider, WebHID transport and write dialog.
section(async () => {
  const ctx = await browser.newContext();
  const page = await ctx.newPage();
  page.setDefaultTimeout(7000);
  page.on('pageerror', (e) => failures.push(`[crs] pageerror: ${e.message}`));
  await installFixture(page, 'crs-1a2c-8fff.json');
  await page.goto(base, { waitUntil: 'networkidle' });
  await connect(page);
  const allow = page.getByRole('button', { name: 'Identify my keyboard' });
  await allow.waitFor();
  const packets = () => page.evaluate(() => window.__hidSends);
  if ((await packets()).length) failures.push('CRS sent reports before consent');
  await allow.click();
  await page.locator('.battery-meter').getByText('65%').waitFor();
  if ((await packets()).length !== 1 || (await page.locator('nav a[href="#/rgb"]').count()))
    failures.push('CRS enabled lighting or sent extra reports before model confirmation');
  await page.getByRole('button', { name: 'Read battery' }).click();
  await page.getByRole('button', { name: /I have the/ }).click();
  await page.locator('nav a[href="#/rgb"]').first().click();
  await page.getByRole('radio', { name: 'Static', exact: true }).click();
  await page.getByRole('button', { name: /^#00ff00$/i }).click();
  await page.getByRole('button', { name: 'Apply', exact: true }).click();
  const dialog = page.getByRole('dialog');
  const write = dialog.getByRole('button', { name: 'Write', exact: true });
  if (!(await write.isDisabled())) failures.push('CRS skipped experimental opt-in');
  await dialog.getByLabel(/Enable experimental writes/).check();
  await write.click();
  await page.locator('.cb-saved-unverified').waitFor();
  const sent = await packets();
  if (sent.map((d) => d[4]).join() !== '14,14,14,7' || sent.at(-1)[5] !== 6 || sent.at(-1)[9] !== 1)
    failures.push('Unexpected CRS status or Static green sequence');
  await page.getByRole('tab', { name: 'Per-key colour' }).click();
  await page.locator('.kb-key:visible').first().waitFor();
  if ((await page.locator('.kb-key:visible').count()) !== 82) failures.push('Incorrect CRS layout');
  await page.getByRole('button', { name: /Rainbow wave/i }).click();
  await page.locator('#panel-perkey .changebar .primary').click();
  await write.click();
  await page.locator('#panel-perkey .cb-saved-unverified').waitFor();
  const preview = (await packets()).slice(sent.length).map((d) => d[4]);
  if (preview.join() !== '14,7,11,9,246,247,248,249,250,251')
    failures.push(`Unexpected CRS live preview: ${preview}`);
  results.push('CRS receiver: consent, battery, profile, colour and 82-key live preview');
  await ctx.close();
});

// A receiver (2.4 GHz) that answers nothing: OpenKey must say it is a wireless link and that
// configuration needs the cable, and send no write.
section(async () => {
  const ctx = await browser.newContext();
  const page = await ctx.newPage();
  page.on('pageerror', (e) => failures.push(`[receiver] pageerror: ${e.message}`));
  await page.addInitScript(() => {
    const sent = (window.__hidSends = []);
    const items = (n) => [{ reportSize: 8, reportCount: n }];
    const mk = (usagePage, usage, n) => ({
      usagePage,
      usage,
      children: [],
      inputReports: [{ reportId: 0, items: items(n) }],
      outputReports: [{ reportId: 0, items: items(n) }],
      featureReports: [],
    });
    const device = {
      vendorId: 0x05ac,
      productId: 0x024f,
      productName: 'AJAZZ AK820 MAX 2.4G',
      opened: false,
      collections: [mk(0x01, 0x06, 8), mk(0xff60, 0x61, 32)],
      open() {
        this.opened = true;
        return Promise.resolve();
      },
      close() {
        this.opened = false;
        return Promise.resolve();
      },
      sendReport: (id, d) => (
        sent.push([...new Uint8Array(d.buffer ?? d)].slice(0, 2)),
        Promise.resolve()
      ),
      sendFeatureReport: () => Promise.resolve(),
      receiveFeatureReport: () => Promise.resolve(new DataView(new ArrayBuffer(64))),
      addEventListener() {},
      removeEventListener() {},
    };
    const hid = {
      requestDevice: () => Promise.resolve([device]),
      getDevices: () => Promise.resolve([device]),
      addEventListener() {},
      removeEventListener() {},
    };
    Object.defineProperty(Navigator.prototype, 'hid', { get: () => hid, configurable: true });
  });
  await page.goto(base, { waitUntil: 'networkidle' });
  await connect(page);
  await page.waitForURL(/#\/overview/);
  await page.getByRole('heading', { name: 'Plug in the cable to change settings' }).waitFor();
  results.push('receiver: wireless link explained, cable needed for settings');
  await ctx.close();
});

// Bluetooth to cable: the guide, the wrong entry chosen again, the keyboard on its way, and the
// cable found without the list. Nothing may be sent over Bluetooth.
section(async () => {
  const ctx = await browser.newContext({ viewport: { width: 390, height: 844 } });
  const page = await ctx.newPage();
  page.on('pageerror', (e) => failures.push(`[cable] pageerror: ${e.message}`));
  await fakeHid(page, KEYBOARDS.bluetooth);
  await page.goto(base, { waitUntil: 'networkidle' });
  await connect(page);
  await page.getByRole('heading', { name: 'Plug in the cable to change settings' }).waitFor();
  await page.getByText(/is connected over Bluetooth/).waitFor();
  const steps = await page.locator('.cable-steps li').count();
  if (steps !== 3) failures.push(`cable guide shows ${steps} steps`);
  const problems = await a11yAudit(page);
  if (problems.length) failures.push(`a11y cable guide: ${problems.join('; ')}`);
  if (shots) await page.screenshot({ path: `${shots}/cable-guide.png`, fullPage: true });
  await page.getByRole('button', { name: 'Connect by cable' }).click();
  await page.getByText(/That was the same connection again \(Bluetooth\)/).waitFor();
  await page.evaluate(() => window.__unplug());
  await page.getByRole('heading', { name: 'Now choose the keyboard again' }).waitFor();
  if (await page.getByText(/That was the same connection/).count())
    failures.push('cable guide keeps an old message after the switch');
  await page.evaluate((k) => window.__plugIn(k, true), KEYBOARDS.cable);
  await page.getByText('AK820 MAX is plugged in and ready.').waitFor();
  const early = await page.evaluate(() => window.__hidSends.length);
  if (early) failures.push(`cable guide sent ${early} report(s) before the keyboard was opened`);
  await page.getByRole('button', { name: 'Open AK820 MAX', exact: true }).click();
  await page.locator('.statusbar').getByText('Connected · verified on this model').waitFor();
  results.push('Bluetooth to cable: guide, same entry, on its way, plugged in, opened: ok');
  await ctx.close();
});

// A keyboard that resembles two families and answers neither: each question comes once, then the page
// says so instead of asking for ever.
section(async () => {
  const ctx = await browser.newContext();
  const page = await ctx.newPage();
  page.on('pageerror', (e) => failures.push(`[two kinds] pageerror: ${e.message}`));
  await fakeHid(page, KEYBOARDS.twoKinds);
  await page.goto(base, { waitUntil: 'networkidle' });
  await page.evaluate(() => (window.__silent = true));
  await connect(page);
  await page.getByRole('button', { name: 'Identify my keyboard' }).click();
  await page.getByRole('heading', { name: 'One more question?' }).waitFor();
  await page.getByRole('button', { name: 'Ask the next question' }).click();
  await page.getByRole('heading', { name: /gave no answer OpenKey knows/ }).waitFor();
  // Awake now: the same questions once more, and it opens.
  await page.evaluate(() => (window.__silent = false));
  await page.getByRole('button', { name: 'Ask again' }).click();
  await page.locator('.statusbar').getByText('Connected · not yet tested on this model').waitFor();
  results.push('identification: two questions, no answer, asked again, connected: ok');
  await ctx.close();
});

// The browser's list without the keyboard, and a wired keyboard that offers only typing.
section(async () => {
  const ctx = await browser.newContext();
  const page = await ctx.newPage();
  page.on('pageerror', (e) => failures.push(`[pick] pageerror: ${e.message}`));
  await fakeHid(page, null);
  await page.goto(base, { waitUntil: 'networkidle' });
  await connect(page);
  await page.getByRole('heading', { name: 'Keyboard not listed?' }).waitFor();
  await page.evaluate((k) => window.__plugIn(k, false), KEYBOARDS.typing);
  await page.getByRole('button', { name: 'Open the list again' }).click();
  await page.waitForURL(/#\/overview/);
  await page.getByText(/The browser can see only typing from Plain Keyboard/).waitFor();
  await page.getByText('Already using the cable?').click();
  await page.getByText(/Some keyboards show a browser nothing but typing/).waitFor();
  results.push('keyboard missing from the list, then typing only: help shown');
  await ctx.close();
});

// Without WebHID, on a phone and over plain http, the page says where to go; the demos still work.
section(async () => {
  for (const [name, setup, text] of [
    ['browser', () => delete Navigator.prototype.hid, 'This browser cannot reach keyboards'],
    [
      'insecure',
      () => {
        delete Navigator.prototype.hid;
        Object.defineProperty(window, 'isSecureContext', { get: () => false });
      },
      'Open the secure address',
    ],
  ]) {
    const ctx = await osContext('mac');
    const page = await ctx.newPage();
    page.on('pageerror', (e) => failures.push(`[no-webhid ${name}] pageerror: ${e.message}`));
    await page.addInitScript(setup);
    await page.goto(base, { waitUntil: 'networkidle' });
    await page.locator('.browser-help').getByText(text).waitFor();
    if (await page.getByRole('button', { name: 'Connect keyboard' }).count())
      failures.push(`${name}: offers a connection that cannot work`);
    await page.getByRole('button', { name: 'Try demo' }).first().click();
    await page.waitForURL(/#\/overview/);
    await ctx.close();
  }
  results.push('no WebHID and plain http: explained, demo works');
});

// Offline analysis works without WebHID and without a device.
section(async () => {
  const ctx = await browser.newContext();
  const page = await ctx.newPage();
  page.on('pageerror', (e) => failures.push(`[offline-analysis] pageerror: ${e.message}`));
  await page.goto(base + '#/lab', { waitUntil: 'networkidle' });
  await page.getByRole('tab', { name: 'Offline analysis' }).click();
  for (const [sample, expected] of [
    ['2.4 Wireless Device (1A2C:8FFF)', 'Strong candidate, not confirmed'],
    ['Fixture A (258A:015E)', 'Strong candidate, not confirmed'],
    ['Fixture B (3151:6000)', 'Unknown device'],
    ['AK820 MAX PLUS descriptors', 'Strong candidate, not confirmed'],
  ]) {
    await page.getByRole('button', { name: sample }).click();
    // Files are previewed (sanitized summary) before analysis.
    await page.getByText(/Before analysing:/).waitFor();
    await page.getByRole('button', { name: 'Analyse', exact: true }).click();
    await page.locator('#verdict-h').waitFor();
    const kind = await page
      .locator(
        '.vd-' +
          (expected === 'Unknown device'
            ? 'unknown'
            : expected === 'Resembles a known family'
              ? 'family_candidate'
              : 'strong_candidate'),
      )
      .first()
      .textContent({ timeout: 5000 })
      .catch(() => null);
    results.push(`offline analysis ${sample}: ${kind}`);
    if (kind !== expected)
      failures.push(`offline analysis of ${sample} showed ${kind}, expected ${expected}`);
    if (shots)
      await page.screenshot({
        path: `${shots}/offline-${sample.replace(/\W+/g, '-')}.png`,
        fullPage: true,
      });
  }
  // Compare the last file with fixture B.
  await page.getByRole('button', { name: 'Fixture B (3151:6000)' }).click();
  await page.getByRole('button', { name: /Compare with/ }).click();
  await page.getByText(/Different HID descriptors/).waitFor();
  results.push('offline comparison: ok');
  await ctx.close();
});

// Real IndexedDB: cancellation, invalid files, rollback on abort and timestamp-preserving merge.
section(async () => {
  const ctx = await browser.newContext();
  const page = await ctx.newPage();
  page.on('pageerror', (e) => failures.push('[local data] ' + e.message));
  await page.goto(base + '#/settings');
  const upload = page.locator('input[type=file]');
  const record = {
    id: 'test-note',
    name: 'Test',
    kind: 'research-note',
    data: { text: 'Safe' },
    createdAt: '2025-03-02T00:00:00Z',
    updatedAt: '2025-04-05T00:00:00Z',
  };
  const send = async (records) =>
    upload.setInputFiles({
      name: 'openkey.json',
      mimeType: 'application/json',
      buffer: Buffer.from(
        JSON.stringify({
          format: 'openkey-local-data',
          version: 1,
          mirror: { test: 23 },
          records,
        }),
      ),
    });
  const confirm = page.getByRole('dialog').getByRole('button', { name: 'Import', exact: true });
  const snapshot = () =>
    page.evaluate(async () => {
      const result = (req) =>
        new Promise((resolve, reject) => {
          req.onsuccess = () => resolve(req.result);
          req.onerror = () => reject(req.error);
        });
      const db = await result(window.indexedDB.open('openkey'));
      const tx = db.transaction(['mirror', 'records']);
      const entries = await Promise.all([
        result(tx.objectStore('mirror').get('test')),
        result(tx.objectStore('records').get('test-note')),
      ]);
      db.close();
      return entries;
    });
  await send([record]);
  await page.getByRole('dialog').getByRole('button', { name: 'Cancel' }).click();
  if ((await snapshot()).some(Boolean)) failures.push('Cancelled import persisted data');
  await send([record, { ...record, id: 'broken', kind: 'profile' }]);
  await page.getByText('Import failed', { exact: true }).first().waitFor();
  if ((await snapshot()).some(Boolean)) failures.push('Invalid import persisted data');
  await page.evaluate(() => {
    const put = window.IDBObjectStore.prototype.put;
    window.IDBObjectStore.prototype.put = function (...args) {
      const request = put.apply(this, args);
      if (this.name === 'records') {
        window.IDBObjectStore.prototype.put = put;
        request.addEventListener('success', () => this.transaction.abort());
      }
      return request;
    };
  });
  await send([record]);
  await confirm.click();
  await page
    .getByText(/Storage transaction aborted/)
    .first()
    .waitFor({ state: 'attached' });
  if ((await snapshot()).some(Boolean)) failures.push('Aborted import persisted data');
  await send([record]);
  await confirm.click();
  await page.getByText(/Imported 1 records/).waitFor();
  const [value, note] = await snapshot();
  if (value !== 23 || note?.updatedAt !== record.updatedAt)
    failures.push('Local data did not round-trip');
  results.push('local data: cancel, malformed file, transaction rollback, retry and merge');
  await ctx.close();
});

// Link a static compatibility page to its exact device and exercise temporary storage.
section(async () => {
  const ctx = await browser.newContext();
  await ctx.addInitScript(() =>
    Object.defineProperty(window, 'indexedDB', { value: undefined, configurable: true }),
  );
  const page = await ctx.newPage();
  page.on('pageerror', (e) => failures.push('[temporary storage] ' + e.message));
  await page.goto(new URL('./keyboards/keychron-v1-max/', base).href);
  await page.getByRole('link', { name: 'View layout and demo' }).click();
  await page
    .getByText(/Browser storage is unavailable/)
    .first()
    .waitFor();
  const q = page.getByRole('searchbox', { name: /Search a model/ });
  if ((await q.inputValue()) !== '3434:0913')
    failures.push('Static device page did not select its USB ID');
  await page.getByRole('button', { name: 'Open demo', exact: true }).click();
  await page.waitForURL(/#\/keymap/);
  await page.locator('.kb-key').first().waitFor();
  results.push('static model page to live demo with temporary storage: ok');
  await ctx.close();
});

// Offline: after the service worker cached the app, the shell must load without the network.
section(async () => {
  const ctx = await browser.newContext();
  const page = await ctx.newPage();
  await page.goto(base, { waitUntil: 'networkidle' });
  const swReady = await page.evaluate(async () => {
    if (!('serviceWorker' in navigator)) return 'no-sw';
    const reg = await Promise.race([
      navigator.serviceWorker.ready,
      new Promise((r) => setTimeout(() => r(null), 8000)),
    ]);
    return reg ? 'ready' : 'timeout';
  });
  results.push(`service worker: ${swReady}`);
  if (swReady === 'ready') {
    await page.reload({ waitUntil: 'networkidle' });
    await ctx.setOffline(true);
    await page.reload();
    await page.getByRole('heading', { level: 1 }).first().waitFor({ timeout: 10000 });
    await openDemo(page, 'Keychron V1 Max');
    await page.waitForURL(/#\/overview/);
    await page.goto(base + '#/keymap');
    await page.locator('.kb-key').first().waitFor();
    if ((await page.locator('.kb-key').count()) !== 84) failures.push('Offline keyboard layout');
    const rules = await page.evaluate(async () => (await fetch('./linux/70-openkey.rules')).text());
    if (!rules.includes('hidraw')) failures.push('Offline Linux rules');
    const gif = await page.evaluate(async () => [
      ...new Uint8Array(await (await fetch('./gallery/earth.gif')).arrayBuffer()).slice(0, 3),
    ]);
    if (String.fromCharCode(...gif) !== 'GIF') failures.push('Offline gallery');
    results.push('offline reload, lazy keyboard editor and Linux rules: ok');
    await ctx.setOffline(false);
  } else failures.push('Service worker unavailable: ' + swReady);
  await ctx.close();
});

/** Three pages at a time: fast, and still light enough for a CI runner. */
async function work() {
  for (let run = sections.shift(); run; run = sections.shift())
    await run().catch((e) => failures.push(`exception: ${e.stack ?? e}`));
}

const only = process.env.E2E_ONLY;
if (only) sections.splice(0, sections.length, ...sections.filter((run) => `${run}`.includes(only)));

try {
  await Promise.all([work(), work(), work()]);
} finally {
  await browser.close();
  local?.server.close();
}

console.log(results.join('\n'));
if (failures.length) {
  console.error(`\nFAIL (${failures.length})\n${failures.join('\n')}`);
  process.exit(1);
}
console.log('\nPASS');
