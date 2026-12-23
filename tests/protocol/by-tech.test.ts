import { readFileSync } from 'node:fs';
import path from 'node:path';
import { describe, expect, it } from 'vitest';
import {
  Evidence,
  FeatureStatus,
  MemoryStateStore,
  PacketLog,
  guardWrites,
  isOpenKeyError,
  toHex,
  writeDecision,
} from '@openkey/core';
import { MockHidDevice, stripFeatureReportId } from '@openkey/hid';
import { byTech, createDefaultRegistry, openDriver } from '@openkey/protocols';
import { ROOT, noSleep } from '../helpers.js';

const { ByTechSimulator, F75_PAGE, F99_IDENTITY, F99_PAGE, R75_IDENTITY } = byTech;
const R75 = { vendorId: 0x258a, productId: 0x015e, productName: 'Gaming Keyboard' };
const fast = { cmdDelayMs: 0, sleep: noSleep };

async function connect(
  sim: InstanceType<typeof ByTechSimulator>,
  consent: string[] = ['by-tech'],
  store = new MemoryStateStore(),
) {
  const registry = createDefaultRegistry();
  const group = sim.device.group();
  const detection = await registry.detect(group, { level: 'handshake', consent });
  const kb = await openDriver(group, detection, { registry, log: new PacketLog(), store, ...fast });
  return { ...kb, driver: kb.driver as InstanceType<typeof byTech.ByTechDriver>, store };
}

describe('BY Tech OEM protocol: frames', () => {
  it('builds the identity request exactly as the vendor driver does (06 82 01 00 01 00 06 00 …)', () => {
    const f = byTech.frame(0x82, 0x01, 1, 0, undefined, 6);
    expect(f.length).toBe(519);
    expect(toHex(f.subarray(0, 7))).toBe('82 01 00 01 00 06 00');
    expect(f.subarray(7).every((b) => b === 0)).toBe(true);
  });

  it('splits writes into 512-byte packages numbered from 0', () => {
    const frames = byTech.writeFrames(0x04, 0, new Uint8Array(600));
    expect(frames.map((f) => [f[3], f[4], f[5]! | (f[6]! << 8)])).toEqual([
      [2, 0, 512],
      [2, 1, 88],
    ]);
  });

  it('rejects a reply that does not echo the command', () => {
    const r = new Uint8Array(519);
    r[0] = 0x84;
    expect(() => byTech.replyData(r, 0x82, 6)).toThrow(/expected 0x82/);
  });
});

describe('BY Tech OEM protocol: detection', () => {
  it('identifies an AULA F75 on 258A:010C after consent', async () => {
    const sim = new ByTechSimulator();
    const before = await createDefaultRegistry().detect(sim.device.group(), { level: 'handshake' });
    expect(before.candidates.find((c) => c.protocol.id === 'by-tech')!.consent).toMatchObject({
      required: true,
    });
    expect(sim.device.traffic).toEqual([]);
    const r = await createDefaultRegistry().detect(sim.device.group(), {
      level: 'handshake',
      consent: ['by-tech'],
    });
    expect(r.selected).toMatchObject({ protocolId: 'by-tech', identification: 'identified' });
    expect(r.candidates.find((c) => c.protocol.id === 'by-tech')!.probe!.facts.model).toBe(
      'AULA F75',
    );
  });

  it('asks before the identity read on the RK R75 and sends nothing until allowed', async () => {
    const sim = new ByTechSimulator({ identity: R75, modelCode: R75_IDENTITY });
    const r = await createDefaultRegistry().detect(sim.device.group(), { level: 'handshake' });
    const cand = r.candidates.find((c) => c.protocol.id === 'by-tech')!;
    expect(cand.consent).toMatchObject({ required: true, granted: false });
    expect(r.selected?.identification ?? 'descriptor').toBe('descriptor');
    expect(sim.device.traffic).toEqual([]);
    const ok = await createDefaultRegistry().detect(sim.device.group(), {
      level: 'handshake',
      consent: ['by-tech'],
    });
    expect(ok.selected?.protocolId).toBe('by-tech');
    expect(ok.candidates.find((c) => c.protocol.id === 'by-tech')!.probe!.facts.model).toBe(
      'RK R75 RGB (wired)',
    );
    // Only the declared read: one SET (82 01) and one GET.
    expect(sim.device.traffic.map((t) => `${t.op}:${t.data[0]?.toString(16) ?? ''}`)).toEqual([
      'feature-set:82',
      'feature-get:82',
    ]);
  });

  it('offers the BY Tech adapter for the descriptor in the owner’s R75 support bundle', async () => {
    // openkey-diagnostics-258A-015E.json (2026-10-11): one interface, five collections.
    const col = (usagePage: number, usage: number, kind?: 'in' | 'feature', id = 0, size = 0) => ({
      usagePage,
      usage,
      inputReports: kind === 'in' ? [{ reportId: id, size }] : [],
      outputReports: [],
      featureReports: kind === 'feature' ? [{ reportId: id, size }] : [],
    });
    const dev = new MockHidDevice(R75, [
      {
        info: {
          collections: [
            col(0x0c, 0x01, 'in', 2, 2),
            col(0xff00, 0x01, 'in', 3, 3),
            col(0xff00, 0x01, 'feature', 5, 5),
            col(0xff00, 0x01, 'feature', 6, 519),
            col(0x01, 0x02),
          ],
        },
        behavior: {},
      },
    ]);
    const report = await createDefaultRegistry().detect(dev.group(), { level: 'handshake' });
    const c = report.candidates.find((x) => x.protocol.id === 'by-tech');
    expect(c?.match.applicable).toBe(true);
    expect(c?.consent).toMatchObject({ required: true, granted: false });
    expect(report.catalog?.model).toMatch(/R75/);
    expect(dev.traffic).toEqual([]);
  });

  it('never selects the family from descriptors alone', async () => {
    const sim = new ByTechSimulator({ identity: R75, modelCode: R75_IDENTITY });
    const r = await createDefaultRegistry().detect(sim.device.group(), { level: 'descriptor' });
    expect(r.candidates.find((c) => c.protocol.id === 'by-tech')!.probe?.identified).toBeFalsy();
  });
});

describe('BY Tech OEM protocol: AULA lighting', () => {
  it('decodes the settings page of an F75', async () => {
    const { driver } = await connect(new ByTechSimulator());
    expect(driver.displayName).toBe('AULA F75');
    expect(await driver.getRgbConfig()).toMatchObject({
      effect: 1,
      brightness: 9,
      speed: 4,
      colorful: false,
      color: { r: 255, g: 0, b: 0 },
    });
    expect(driver.getRgbEffects().effects.find((e) => e.id === 0)?.name).toBe('Off');
    expect((await driver.getSystemSettings()).sleepTime).toBe(10);
  });

  it('patches only the changed bytes and reads them back', async () => {
    const sim = new ByTechSimulator();
    const { driver } = await connect(sim);
    const cfg = await driver.getRgbConfig();
    await driver.setRgbConfig({ ...cfg, effect: 2, brightness: 5, speed: 2, colorful: true });
    expect(sim.writes).toHaveLength(1);
    expect(byTech.diffPages(F75_PAGE, sim.page).map((d) => d.offset)).toEqual([0x0a, 0x3c, 0x3d]);
    expect(sim.page[0x3c]).toBe(5);
    expect(sim.page[0x3d]).toBe(0x27);
    expect(await driver.getRgbConfig()).toMatchObject({
      effect: 2,
      brightness: 5,
      speed: 2,
      colorful: true,
    });
  });

  it('does not write when nothing changed, and never without the 5A A5 marker', async () => {
    const sim = new ByTechSimulator();
    const { driver } = await connect(sim);
    await driver.setRgbConfig(await driver.getRgbConfig());
    expect(sim.writes).toHaveLength(0);
    const config = await driver.getRgbConfig();
    sim.page[127] = 0; // the keyboard's end marker is gone: the page must not be written back
    await expect(driver.setRgbConfig({ ...config, brightness: 2 })).rejects.toThrow(/5A A5/);
    expect(sim.writes).toHaveLength(0);
  });

  it('reports a read-back mismatch when the keyboard does not keep the page', async () => {
    const sim = new ByTechSimulator();
    const { driver } = await connect(sim);
    const original = sim.page.slice();
    // Firmware that acknowledges but discards writes.
    const orig = sim.writes.push.bind(sim.writes);
    sim.writes.push = (...p: Uint8Array[]) => {
      queueMicrotask(() => (sim.page = original.slice()));
      return orig(...p);
    };
    await expect(
      driver.setRgbConfig({ ...(await driver.getRgbConfig()), brightness: 3 }),
    ).rejects.toSatisfy((e) => isOpenKeyError(e) && e.code === 'READBACK_MISMATCH');
  });

  it('keeps lighting writes behind the experimental opt-in (third-party evidence only)', async () => {
    const { driver } = await connect(new ByTechSimulator());
    const caps = driver.getCapabilities();
    expect(caps.rgb.confidence).toBe(Evidence.INFERRED);
    expect(writeDecision(caps.rgb, { simulated: false, experimentalEnabled: false }).kind).toBe(
      'experimental',
    );
    const guarded = guardWrites(driver, () => ({ simulated: false, experimentalEnabled: false }));
    await expect(guarded.setRgbConfig(await driver.getRgbConfig())).rejects.toSatisfy(
      (e) => isOpenKeyError(e) && e.code === 'SAFETY_BLOCKED',
    );
    for (const f of ['keymap', 'perKeyRgb', 'macros'] as const)
      expect(caps[f].status).toBe(FeatureStatus.NOT_YET_REVERSE_ENGINEERED);
  });
});

/** A BY Tech board whose model code is in no table: its page layout is unknown. */
const UNKNOWN_CODE = Uint8Array.of(0x07, 0, 0, 0, 0, 0x99);

describe('BY Tech OEM protocol: RK R75 and learning the layout', () => {
  it('keeps an unknown model read-only until the layout is confirmed', async () => {
    const sim = new ByTechSimulator({ identity: R75, modelCode: UNKNOWN_CODE });
    const { driver } = await connect(sim, ['by-tech']);
    expect(driver.model).toBeNull();
    expect(driver.getCapabilities().rgb.status).toBe(FeatureStatus.NOT_YET_REVERSE_ENGINEERED);
    await expect(driver.getRgbConfig()).rejects.toThrow(/not confirmed/);
    expect(sim.writes).toHaveLength(0);
  });

  it('learns the layout from the keyboard’s own shortcuts, writing nothing', async () => {
    const sim = new ByTechSimulator({ identity: R75, modelCode: UNKNOWN_CODE });
    const { driver, store } = await connect(sim, ['by-tech']);
    const p0 = await driver.readSettingsPage();
    sim.pressNextEffect();
    const p1 = await driver.readSettingsPage();
    sim.pressBrightnessUp();
    const p2 = await driver.readSettingsPage();
    const a = byTech.singleChange(p0, p1);
    const b = byTech.singleChange(p1, p2);
    const result = byTech.inferLayout(a, b, p2[a.ok ? a.offset : 0]!);
    expect(result).toEqual({ ok: true, layout: { effect: 0x0a, sleep: null, effectTable: 0x3a } });
    expect(sim.writes).toHaveLength(0);
    await driver.learnLayout((result as { layout: byTech.PageLayout }).layout);
    expect(driver.getCapabilities().rgb.confidence).toBe(Evidence.OBSERVED);
    // Remembered for the next connection.
    const again = await connect(sim, ['by-tech'], store);
    expect(again.driver.layoutLearned).toBe(true);
    expect((await again.driver.getRgbConfig()).effect).toBe(2);
  });

  it('shows the R75’s own keyboard and the controls its configuration gives each effect', async () => {
    const sim = new ByTechSimulator({ identity: R75, modelCode: R75_IDENTITY });
    const { driver } = await connect(sim, ['by-tech']);
    const layout = driver.getLayout();
    expect(layout.id).toBe('rk-r75');
    expect(layout.keys).toHaveLength(80);
    expect(layout.extras?.map((e) => e.kind)).toEqual(['knob']);
    // KB.ini matrix indices: Esc 0, Fn 65, Right 95; the R75 has no End key.
    const byLabel = (l: string) => layout.keys.filter((k) => k.label === l).map((k) => k.slot);
    expect(byLabel('Esc')).toEqual([0]);
    expect(byLabel('Fn')).toEqual([65]);
    expect(byLabel('→')).toEqual([95]);
    expect(byLabel('End')).toEqual([]);
    const effects = driver.getRgbEffects().effects;
    // LedOpt1–17, 19 and 20 (18 is absent).
    expect(effects.map((e) => e.id)).toEqual([
      1, 2, 3, 4, 5, 6, 7, 8, 9, 10, 11, 12, 13, 14, 15, 16, 17, 19, 20,
    ]);
    expect(effects[0]!.controls).toMatchObject({ speed: false, brightness: true, color: true });
    expect(effects[2]!.controls).toMatchObject({ speed: true, color: false, colorful: false });
    expect(effects.find((e) => e.id === 10)?.name).toBe('Retro snake (default)');
    expect(effects[0]!.name).toBe('Fixed on');
    expect(driver.getRgbEffects().customEffect).toBe(18);
    expect(effects.at(-1)!.controls).toMatchObject({ brightness: false, speed: false });
    expect(driver.getSettingsSchema()).toEqual({});
    expect(sim.writes).toHaveLength(0);
  });

  it('refuses ambiguous observations', () => {
    const a = F75_PAGE.slice();
    const b = F75_PAGE.slice();
    expect(byTech.singleChange(a, b)).toMatchObject({ ok: false, reason: 'nothing-changed' });
    b[1] = 9;
    b[2] = 9;
    expect(byTech.singleChange(a, b)).toMatchObject({ ok: false, reason: 'too-many-changes' });
  });
});

describe('BY Tech OEM protocol: R75 key map and per-key colours (RK web driver)', () => {
  const r75 = () => new ByTechSimulator({ identity: R75, modelCode: R75_IDENTITY });
  const word = (m: Uint8Array, i: number) => new DataView(m.buffer, m.byteOffset).getUint32(i * 4);

  it('reads and writes lighting with the documented page layout, no teaching needed', async () => {
    const sim = r75();
    const { driver } = await connect(sim);
    expect(driver.displayName).toBe('RK R75 RGB (wired)');
    const caps = driver.getCapabilities();
    expect(caps.rgb).toMatchObject({ read: 'device', write: true, confidence: Evidence.INFERRED });
    expect(caps.rgb.source).toMatch(/RK’s own web driver/);
    await driver.setRgbConfig({
      effect: 11,
      brightness: 3,
      speed: 2,
      color: { r: 0, g: 0, b: 255 },
      colorful: false,
      direction: 'right',
    });
    expect(sim.page[0x0a]).toBe(11);
    expect([sim.page[0x38 + 22], sim.page[0x38 + 23]]).toEqual([3, 0x22]);
  });

  it('reads a layer, changes a key, writes the whole layer and reads it back', async () => {
    const sim = r75();
    const base = new Uint8Array(504);
    const v = new DataView(base.buffer);
    v.setUint32(0, 0x29); // Esc
    v.setUint32(3 * 4, 0x39); // Caps
    v.setUint32(4 * 4, 0x20000); // Left Shift
    v.setUint32(65 * 4, 0x0d000000); // Fn
    sim.matrices.set(0, base);
    const { driver } = await connect(sim);
    const caps = driver.getCapabilities();
    expect([caps.keymap.write, caps.fnLayer.write, caps.keymap.read]).toEqual([
      true,
      true,
      'device',
    ]);
    expect(driver.getLayerIds()).toEqual(['base', 'fn', 'layer2']);
    const km = await driver.getKeymap('base');
    expect(km.provenance).toBe('device');
    // Esc and left Shift hold their own function, as RK's key table has it.
    expect(km.slots[0]).toEqual({ kind: 'default' });
    expect(km.slots[4]).toEqual({ kind: 'default' });
    expect(km.slots[65]).toEqual({ kind: 'default' }); // Fn
    await driver.setKeymap({
      layer: 'base',
      slots: {
        3: { kind: 'keyboard', usage: 0x06, modifiers: 0x01 },
        0: { kind: 'consumer', usage: 0xe9 },
        1: { kind: 'mouse', action: 'back' },
      },
      provenance: 'device',
    });
    const w = sim.matrixWrites.at(-1)!;
    expect(w.parameter).toBe(0);
    expect(word(w.data, 3)).toBe(0x00010006);
    expect(word(w.data, 0)).toBe(0x020000e9);
    expect(word(w.data, 1)).toBe(0x01040100);
    expect(word(w.data, 65)).toBe(0x0d000000);
    // FN2 layer: parameter 2.
    await driver.setKeymap({
      layer: 'layer2',
      slots: { 9: { kind: 'keyboard', usage: 0x04, modifiers: 0 } },
      provenance: 'device',
    });
    expect(sim.matrixWrites.at(-1)!.parameter).toBe(2);
    // "Default" on the base layer is the key's factory usage from RK's key table.
    await driver.setKeymap({
      layer: 'base',
      slots: { 3: { kind: 'default' } },
      provenance: 'device',
    });
    expect(word(sim.matrixWrites.at(-1)!.data, 3)).toBe(0x39);
  });

  it('never changes Fn, refuses unknown FN-layer defaults, and catches a keyboard that ignored a write', async () => {
    const sim = r75();
    const base = new Uint8Array(504);
    new DataView(base.buffer).setUint32(65 * 4, 0x0d000000);
    sim.matrices.set(0, base);
    const { driver } = await connect(sim);
    await expect(
      driver.setKeymap({
        layer: 'base',
        slots: { 65: { kind: 'keyboard', usage: 0x04, modifiers: 0 } },
        provenance: 'device',
      }),
    ).rejects.toThrow(/Fn keys are not changed/);
    await expect(
      driver.setKeymap({ layer: 'fn', slots: { 5: { kind: 'default' } }, provenance: 'device' }),
    ).rejects.toThrow(/factory function of this key on this FN layer/);
    expect(sim.matrixWrites).toEqual([]);
    sim.keepsWrites = false;
    await expect(
      driver.setKeymap({
        layer: 'base',
        slots: { 0: { kind: 'keyboard', usage: 0x05, modifiers: 0 } },
        provenance: 'device',
      }),
    ).rejects.toSatisfy((e) => isOpenKeyError(e) && e.code === 'READBACK_MISMATCH');
  });

  it('runs reads one after another, so two editors loading together each get their own answer', async () => {
    const sim = r75();
    const { driver } = await connect(sim);
    const [rgb, colors, keys] = await Promise.all([
      driver.getRgbConfig(),
      driver.getPerKeyRgb(),
      driver.getKeymap('base'),
    ]);
    expect(rgb.effect).toBe(1);
    expect(Object.keys(colors).length).toBeGreaterThan(70);
    expect(keys.provenance).toBe('device');
  });

  it('writes per-key colours as three planes, reads them back, then selects the Custom effect', async () => {
    const sim = r75();
    const { driver } = await connect(sim);
    expect(driver.getCapabilities().perKeyRgb).toMatchObject({ read: 'device', write: true });
    await driver.setPerKeyRgb({ 0: { r: 255, g: 1, b: 2 }, 95: { r: 3, g: 4, b: 255 } });
    const c = sim.colorWrites.at(-1)!;
    expect([c[0], c[126], c[252]]).toEqual([255, 1, 2]);
    expect([c[95], c[95 + 126], c[95 + 252]]).toEqual([3, 4, 255]);
    expect(sim.page[0x0a]).toBe(18);
    const back = await driver.getPerKeyRgb();
    expect(back[95]).toEqual({ r: 3, g: 4, b: 255 });
  });
});

describe('BY Tech OEM protocol: RK screen boards', () => {
  const M87 = { vendorId: 0x258a, productId: 0x01a2, productName: 'SINO WEALTH Gaming Keyboard' };
  const M87_CODE = Uint8Array.of(0x06, 0, 0, 0, 0, 0x23);

  it('identifies the RK M87 by its model code on its own USB ID and sets the screen clock', async () => {
    const sim = new ByTechSimulator({ identity: M87, modelCode: M87_CODE, reportId: 9 });
    const { driver } = await connect(sim);
    expect(driver.displayName).toBe('RK M87 (screen)');
    // RK web driver's M87 effect list, with off (0); no key map (its matrix positions are not known).
    const effects = driver.getRgbEffects();
    expect(effects.effects.map((e) => e.id)).toEqual([
      1, 2, 3, 4, 5, 6, 7, 8, 9, 10, 11, 12, 13, 17, 0,
    ]);
    expect(effects.offEffect).toBe(0);
    // Key maps from RK's web driver: its factory tables number the M87's keys by the matrix.
    expect(driver.getCapabilities().keymap.write).toBe(true);
    const layout = driver.getLayout();
    expect(layout.keys.find((k) => k.label === 'Esc')).toMatchObject({ slot: 0, light: 0 });
    expect(layout.keys.find((k) => k.id === 'F1')).toMatchObject({ slot: 6 });
    expect(layout.keys.find((k) => k.id === 'Fn')!.slot).toBe(-1);
    expect(layout.keys.filter((k) => k.id.startsWith('m')).map((k) => k.label)).toEqual(
      expect.arrayContaining(['Stop', 'Prev', 'Play', 'Next']),
    );
    expect(driver.getCapabilities().tftClock).toMatchObject({ write: true, read: 'none' });
    await driver.syncClock(new Date(2026, 2, 10, 14, 30, 45));
    // Volume/CPU/memory unknown in a browser, then 2026-03-10 14:30:45, Tuesday.
    expect([...sim.screenParams[0]!]).toEqual([0, 0, 0, 0xea, 0x07, 3, 10, 14, 30, 45, 2, 0, 0, 0]);
    expect(sim.writes).toEqual([]);
  });

  it('does not trust an RK model code on another USB ID', async () => {
    // 258A:0163 is the RK M75 in RK's web driver: known by its USB ID, never as an M87.
    const sim = new ByTechSimulator({
      identity: { ...M87, productId: 0x0163 },
      modelCode: M87_CODE,
      reportId: 9,
    });
    const { driver } = await connect(sim);
    expect(driver.model?.model).toBe('M75');
    await expect(driver.syncClock()).rejects.toThrow(/no screen clock/);
    const other = new ByTechSimulator({
      identity: { ...M87, productId: 0x0999 },
      modelCode: M87_CODE,
      reportId: 9,
    });
    expect((await connect(other)).driver.model).toBeNull();
  });

  it('knows every RK board of RK’s web driver by its USB ID, with factory tables for every layer', async () => {
    const sim = new ByTechSimulator({
      identity: { vendorId: 0x258a, productId: 0x020c, productName: 'RK Keyboard' },
      modelCode: Uint8Array.of(0x0a, 0, 0, 0, 0, 0),
    });
    const fn1 = new Uint8Array(504);
    sim.matrices.set(1, fn1);
    const { driver } = await connect(sim);
    expect(driver.displayName).toBe('RK R98PRO');
    expect(driver.getLayerIds()).toEqual(['base', 'fn', 'layer2']);
    expect(driver.getCapabilities().perKeyRgb.write).toBe(true);
    expect(driver.getRgbEffects().brightness.max).toBe(19);
    // "Default" on FN1 writes the factory function RK's web driver lists for that position.
    const board = (await byTech.rkWebBoard(0x020c))!;
    const slot = board.tables[1]!.findIndex((c, i) => c !== 0 && c !== board.tables[0]![i]);
    await driver.setKeymap({
      layer: 'fn',
      slots: { [slot]: { kind: 'default' } },
      provenance: 'device',
    });
    const w = sim.matrixWrites.at(-1)!;
    expect(w.parameter).toBe(1);
    expect(new DataView(w.data.buffer).getUint32(slot * 4)).toBe(board.tables[1]![slot]);
  });
});

describe('BY Tech OEM protocol: Issue #19 AULA F99 wired (258A:010C) & macOS WebHID framing', () => {
  it('stripFeatureReportId strips numbered report IDs even on short macOS replies while preserving unnumbered 0x00 payloads', () => {
    // macOS IOHIDDeviceGetReport short GET_INFO reply (14 B: 0x06 + 7-byte header + 6-byte F99 code)
    const shortInfo = Uint8Array.from([
      0x06, 0x82, 0x01, 0x00, 0x01, 0x00, 0x06, 0x00, 0x03, 0x00, 0x00, 0x00, 0x00, 0xa4,
    ]);
    const strippedInfo = stripFeatureReportId(shortInfo, 6, 519);
    expect(strippedInfo.length).toBe(13);
    expect(strippedInfo[0]).toBe(0x82);
    expect(toHex(strippedInfo.subarray(7, 13))).toBe('03 00 00 00 00 a4');

    // macOS short GET_LED reply (136 B: 0x06 + 7-byte header + 128-byte settings page)
    const shortLed = new Uint8Array(136);
    shortLed[0] = 0x06;
    shortLed[1] = 0x84;
    expect(stripFeatureReportId(shortLed, 6, 519).length).toBe(135);
    expect(stripFeatureReportId(shortLed, 6, 519)[0]).toBe(0x84);

    // Full 520-byte reply still strips report ID
    const full = new Uint8Array(520);
    full[0] = 0x06;
    full[1] = 0x83;
    expect(stripFeatureReportId(full, 6, 519).length).toBe(519);
    expect(stripFeatureReportId(full, 6, 519)[0]).toBe(0x83);

    // Already-stripped 519-byte reply is untouched
    const raw = new Uint8Array(519);
    raw[0] = 0x82;
    expect(stripFeatureReportId(raw, 6, 519)).toEqual(raw);

    // Unnumbered report (reportId=0): strips 65-byte Windows prefix, keeps 64-byte payload starting with 0x00
    const winPadded = new Uint8Array(65);
    winPadded[0] = 0x00;
    winPadded[1] = 0xaa;
    expect(stripFeatureReportId(winPadded, 0, 64).length).toBe(64);
    expect(stripFeatureReportId(winPadded, 0, 64)[0]).toBe(0xaa);

    const razerStatus = new Uint8Array(64);
    razerStatus[0] = 0x00;
    razerStatus[1] = 0x1f;
    expect(stripFeatureReportId(razerStatus, 0, 64).length).toBe(64);
    expect(stripFeatureReportId(razerStatus, 0, 64)[0]).toBe(0x00);
  });

  it('replyData defense-in-depth handles prefixed short replies and still rejects wrong commands', () => {
    const prefixed = Uint8Array.from([
      0x06, 0x82, 0x01, 0x00, 0x01, 0x00, 0x06, 0x00, 0x03, 0x00, 0x00, 0x00, 0x00, 0xa4,
    ]);
    expect(toHex(byTech.replyData(prefixed, 0x82, 6, 6))).toBe('03 00 00 00 00 a4');

    const wrongCmd = Uint8Array.from([
      0x06, 0x84, 0x01, 0x00, 0x01, 0x00, 0x06, 0x00, 0x03, 0x00, 0x00, 0x00, 0x00, 0xa4,
    ]);
    expect(() => byTech.replyData(wrongCmd, 0x82, 6, 6)).toThrow(/expected 0x82/);
  });

  it('identifies and configures AULA F99 wired (258A:010C) with short macOS report-ID-prefixed frames, debounce & battery', async () => {
    const sim = new ByTechSimulator({
      modelCode: F99_IDENTITY,
      page: F99_PAGE,
      battery: 88,
      shortReplies: true,
      prefixReportId: true,
    });
    const { driver } = await connect(sim);
    expect(driver.displayName).toBe('AULA F99');
    expect(driver.getLayout().keys).toHaveLength(99);

    const info = await driver.getDeviceInfo();
    expect(info.battery).toEqual({ level: 88, charging: null });
    expect(await driver.getBattery()).toEqual(info.battery);

    const caps = driver.getCapabilities();
    expect(caps.rgb.write).toBe(true);
    expect(caps.sleep.write).toBe(true);
    expect(caps.keyResponse.write).toBe(true);
    expect(caps.battery.read).toBe('device');

    const cfg = await driver.getRgbConfig();
    expect(cfg.brightness).toBe(4);
    await driver.setRgbConfig({
      ...cfg,
      effect: 11,
      brightness: 3,
      speed: 2,
      colorful: true,
    });
    expect(await driver.getRgbConfig()).toMatchObject({
      effect: 11,
      brightness: 3,
      speed: 2,
      colorful: true,
    });

    const sys = await driver.getSystemSettings();
    expect(sys).toEqual({ sleepTime: 10, keyResponseTime: 1, disableWinKey: false });
    await driver.setSystemSettings({ sleepTime: 20, keyResponseTime: 3 });
    expect(sim.page[0x18]).toBe(20);
    expect(sim.page[0x03]).toBe(3);
    expect(await driver.getSystemSettings()).toMatchObject({ sleepTime: 20, keyResponseTime: 3 });
    await expect(driver.setSystemSettings({ keyResponseTime: 9 })).rejects.toThrow(/debounce/);
  });

  it('retries GET_LED when a transient read lacks the 5A A5 marker', async () => {
    const sim = new ByTechSimulator({ modelCode: F99_IDENTITY, page: F99_PAGE });
    const { driver } = await connect(sim);
    sim.transientBadLedReads = 2;
    const cfg = await driver.getRgbConfig();
    expect(cfg.effect).toBe(1);
    expect(sim.transientBadLedReads).toBe(0);
  });
});

describe('BY Tech OEM protocol: AULA and AJAZZ key maps, colours and macros', () => {
  const code = (...tail: number[]) => Uint8Array.of(3, 0, 0, 0, ...tail);
  const word = (b: Uint8Array, slot: number) =>
    new DataView(b.buffer, b.byteOffset).getUint32(slot * 4);

  async function board(table: string, modelCode: Uint8Array, page = F99_PAGE) {
    const [aula] = await byTech.aulaTables([table]);
    const sim = new ByTechSimulator({ modelCode, page, aula: aula! });
    return { sim, ...(await connect(sim)) };
  }

  it('knows every model by its code, and draws each with as many keys as its table has', async () => {
    const boards = [
      ['f75', code(0, 0xcd), 'AULA F75', 80],
      ['f75', code(0, 0xe1), 'AULA F75 Wired', 80],
      ['f75-kr', code(1, 0x91), 'AULA F75 KR', 80],
      ['f87', code(0, 0x8f), 'AULA F87', 87],
      ['f87', code(1, 0x0b), 'AULA F87 PRO', 87],
      ['f99', code(0, 0xa4), 'AULA F99', 99],
      ['f99-pro', code(1, 0x58), 'AULA F99 Pro', 99],
      ['f108', code(1, 0xba), 'AULA F108', 108],
      ['ak870-v2', code(3, 0x4d), 'AJAZZ AK870 V2 (wired)', 87],
    ] as const;
    for (const [table, id, name, keys] of boards) {
      const { driver } = await board(table, id);
      expect(driver.displayName).toBe(name);
      const layout = driver.getLayout();
      expect(layout.keys, name).toHaveLength(keys);
      expect(new Set(layout.keys.map((k) => k.light)).size, name).toBe(keys);
      expect(
        layout.keys.filter((k) => k.slot < 0).map((k) => k.label),
        name,
      ).toEqual(['Fn']);
      expect(driver.getCapabilities().keymap.write, name).toBe(true);
      const { slots } = await driver.getKeymap('base');
      // The Korean board's language key has no code in the vendor's file.
      const other = Object.entries(slots).filter(([, a]) => a.kind !== 'default');
      expect(
        other.map(([slot]) => slot),
        name,
      ).toEqual(table === 'f75-kr' ? ['59'] : []);
    }
  });

  it('fits a stock F75: every key at its factory function on both layers', async () => {
    const { layers } = JSON.parse(
      readFileSync(path.join(ROOT, 'fixtures/keymap/aula-f75-stock.json'), 'utf8'),
    ) as { layers: string[] };
    const sim = new ByTechSimulator({ modelCode: code(0, 0xcd) });
    layers.forEach((hex, layer) => {
      const block = new Uint8Array(512);
      block.set(Buffer.from(hex, 'hex'));
      block.set([0x5a, 0xa5], 510);
      sim.matrices.set(layer, block);
    });
    const { driver, store } = await connect(sim);
    // This one has Alt and Fn right of the space bar, where the vendor's file has Fn and Ctrl.
    expect(driver.keyShape).toBe('f75-fn59');
    const layout = driver.getLayout();
    expect(layout.keys.find((k) => k.light === 53)!.label).toBe('Alt');
    expect(layout.keys.find((k) => k.light === 59)!.label).toBe('Fn');
    for (const layer of ['base', 'fn'] as const) {
      const { slots } = await driver.getKeymap(layer);
      const changed = Object.entries(slots).filter(([, a]) => a.kind !== 'default');
      expect(changed, layer).toEqual([]);
    }
    // Its firmware also holds the ISO keys, so the owner names the shape; it is remembered.
    expect(driver.getKeyShapes().map((s) => s.shape)).toEqual(['ansi', 'iso']);
    await driver.setKeyShape('f75-iso');
    expect(driver.getLayout().keys).toHaveLength(81);
    const iso = Object.values((await driver.getKeymap('base')).slots);
    expect(iso.every((a) => a.kind === 'default')).toBe(true);
    expect((await connect(sim, ['by-tech'], store)).driver.keyShape).toBe('f75-iso');
    expect(sim.order).toEqual([]);
  });

  it('follows the Fn key when the vendor’s file and the keyboard differ', async () => {
    const { driver } = await board('f75', code(0, 0xcd));
    expect(driver.keyShape).toBe('f75');
    expect(driver.getLayout().keys.find((k) => k.label === 'Fn')!.light).toBe(53);
    expect(driver.getKeyShapes()).toEqual([]);
  });

  it('offers no key map when the keyboard holds other keys than its table, or no end marker', async () => {
    // An F108's keys behind an F75's model code.
    const wrong = await board('f108', code(0, 0xcd));
    expect(wrong.driver.getCapabilities().keymap).toMatchObject({ write: false });
    expect(wrong.driver.getCapabilities().rgb.write).toBe(true);
    await expect(wrong.driver.getKeymap()).rejects.toThrow(/not available/);
    const [aula] = await byTech.aulaTables(['f75']);
    const sim = new ByTechSimulator({ aula: aula! });
    sim.matrices.get(0)!.fill(0, 508);
    expect((await connect(sim)).driver.getCapabilities().keymap.write).toBe(false);
  });

  it('changes one key, keeps the rest of the 512-byte block, and gives the factory key back', async () => {
    const { sim, driver } = await board('f75', code(0, 0xcd), F75_PAGE);
    sim.matrices.get(0)![126 * 4] = 0x77;
    const before = sim.matrices.get(0)!.slice();
    const set = (slot: number, action: Parameters<typeof driver.setKeymap>[0]['slots'][number]) =>
      driver.setKeymap({ layer: 'base', slots: { [slot]: action }, provenance: 'device' });
    await set(3, { kind: 'keyboard', usage: 0x29, modifiers: 0 });
    const w = sim.matrixWrites.at(-1)!;
    expect(w.parameter).toBe(0);
    expect(w.data).toHaveLength(512);
    expect(word(w.data, 3)).toBe(0x29);
    expect([...w.data].flatMap((v, i) => (v === before[i] ? [] : [i]))).toEqual([15]);
    await set(3, { kind: 'default' });
    expect(sim.matrices.get(0)).toEqual(before);
    await expect(set(53, { kind: 'keyboard', usage: 4, modifiers: 0 })).rejects.toThrow(/Fn keys/);
  });

  it('shows an empty Fn entry as the plain key, and never writes “off” there', async () => {
    const { sim, driver } = await board('f75', code(0, 0xcd), F75_PAGE);
    expect(driver.getLayerIds()).toEqual(['base', 'fn']);
    const fn = await driver.getKeymap('fn');
    expect(fn.slots[9]).toEqual({ kind: 'default' }); // A
    expect(fn.slots[7]).toEqual({ kind: 'default' }); // 1
    expect(fn.factory![7]).toMatchObject({ kind: 'special', label: 'Bluetooth 1' });
    expect(fn.factory![9]).toBeUndefined();
    const set = (slot: number, action: Parameters<typeof driver.setKeymap>[0]['slots'][number]) =>
      driver.setKeymap({ layer: 'fn', slots: { [slot]: action }, provenance: 'device' });
    await set(9, { kind: 'consumer', usage: 0xcd });
    expect(sim.matrixWrites.at(-1)!.parameter).toBe(1);
    expect(word(sim.matrices.get(1)!, 9)).toBe(0x020000cd);
    await set(9, { kind: 'default' });
    expect(word(sim.matrices.get(1)!, 9)).toBe(0);
    await set(7, { kind: 'consumer', usage: 0xcd });
    await set(7, { kind: 'default' });
    expect(word(sim.matrices.get(1)!, 7)).toBe(0x07000005);
    await expect(set(9, { kind: 'disabled' })).rejects.toThrow(/cannot be switched off/);
    expect(driver.getKeyActionKinds('fn')).not.toContain('disabled');
    expect(driver.getKeyActionKinds('base')).toContain('disabled');
    // Emptied by another program: not the factory function, and kept as it is.
    sim.matrices.get(1)!.fill(0, 7 * 4, 8 * 4);
    const emptied = (await driver.getKeymap('fn')).slots;
    expect(emptied[7]).toMatchObject({ kind: 'raw', label: 'Same as without Fn' });
    const writes = sim.matrixWrites.length;
    await driver.setKeymap({ layer: 'fn', slots: emptied, provenance: 'device' });
    expect(sim.matrixWrites).toHaveLength(writes);
  });

  it('reads the older F99 file the same way as its sister models', async () => {
    const [f99, f87] = await byTech.aulaTables(['f99', 'f87']);
    const a = byTech.rkFactory(f99!.keys, 1);
    const b = byTech.rkFactory(f87!.keys, 1);
    // F1 (6 on the F99, 12 on the F87) … F12, then the keys both have at the same place.
    for (let i = 0; i < 12; i++) expect(a.get(6 + i * 6), `F${i + 1}`).toBe(b.get(12 + i * 6));
    for (const i of [0, 1, 7, 13, 19, 8, 14, 20, 26, 33, 34, 11]) expect(a.get(i)).toBe(b.get(i));
  });

  it('chooses the per-key effect first and sends the colours after it', async () => {
    const { sim, driver } = await board('f87', code(1, 0x0b));
    const cat = driver.getRgbEffects();
    expect(cat.customEffect).toBe(21);
    expect(cat.offEffect).toBe(0);
    await driver.setPerKeyRgb({ 9: { r: 1, g: 2, b: 3 } });
    expect(sim.order).toEqual([0x04, 0x06]);
    expect([sim.page[0x09], sim.page[0x0a], sim.page[0x0b]]).toEqual([1, 21, 0x20]);
    expect((await driver.getPerKeyRgb())[9]).toEqual({ r: 1, g: 2, b: 3 });
    // Any other effect clears the per-key flag again.
    await driver.setRgbConfig({ ...(await driver.getRgbConfig()), effect: 2, colorful: true });
    expect([sim.page[0x09], sim.page[0x0a]]).toEqual([0, 2]);
    await driver.setRgbConfig({ ...(await driver.getRgbConfig()), effect: 0 });
    expect(sim.page[0x0a]).toBe(0);
  });

  it('leaves out the effects the vendor hides for the model', async () => {
    const ids = async (table: string, id: Uint8Array) =>
      (await board(table, id)).driver.getRgbEffects().effects.map((e) => e.id);
    expect(await ids('f87', code(1, 0x0b))).toEqual([
      1, 2, 3, 4, 5, 7, 8, 10, 11, 12, 13, 15, 16, 17, 0,
    ]);
    expect(await ids('f99-pro', code(1, 0x58))).toContain(6);
  });

  it('shows any colour by storing it in the effect’s own colour list', async () => {
    const { sim, driver } = await board('f75', code(0, 0xcd), F75_PAGE);
    expect(driver.getRgbEffects().palette).toBeUndefined();
    const now = await driver.getRgbConfig();
    const orange = { r: 255, g: 96, b: 0 };
    const other = sim.palette!.slice();
    await driver.setRgbConfig({ ...now, effect: 2, color: orange, colorful: false });
    expect(sim.order).toEqual([0x0a, 0x04]);
    expect(await driver.getRgbConfig()).toMatchObject({ effect: 2, color: orange });
    expect([...sim.palette!].filter((v, i) => v !== other[i]).length).toBe(1);
    // Red, the colour it stood in for, comes back when it is chosen again.
    await driver.setRgbConfig({
      ...now,
      effect: 2,
      color: { r: 255, g: 0, b: 0 },
      colorful: false,
    });
    expect(sim.palette).toEqual(other);
    // Without a colour page only the firmware's seven colours are offered.
    const plain = await connect(new ByTechSimulator());
    expect(plain.driver.getRgbEffects().palette).toHaveLength(7);
  });

  it('locks the Win key with one byte', async () => {
    const { sim, driver } = await board('f75', code(0, 0xcd), F75_PAGE);
    expect((await driver.getSystemSettings()).disableWinKey).toBe(false);
    await driver.setSystemSettings({ disableWinKey: true });
    expect(byTech.diffPages(F75_PAGE, sim.page)).toEqual([{ offset: 0x0f, before: 0, after: 1 }]);
    expect((await driver.getSystemSettings()).disableWinKey).toBe(true);
  });

  it('builds the macro store: table, UTF-16 name, events with the wait after them', () => {
    const store = byTech.encodeMacros([
      {
        index: 1,
        name: 'Hi',
        events: [
          { type: 'key', usage: 0xe1, down: true },
          { type: 'delay', ms: 20 },
          { type: 'key', usage: 0x0b, down: true },
          { type: 'key', usage: 0x0b, down: false },
          { type: 'delay', ms: 70000 },
          { type: 'key', usage: 0xe1, down: false },
          { type: 'mouse', button: 'right', down: true },
          { type: 'mouse', button: 'right', down: false },
        ],
      },
    ]);
    expect(toHex(store)).toBe(
      [
        '08 00 01 00 09 00 1d 00', // number 0 is empty, number 1 has 29 bytes from 9
        '00',
        '04 48 00 69 00',
        '10 00 14 e1 00 00 0a 0b 81 11 70 0b 90 00 0a e1',
        '20 00 0a 02 a0 00 0a 02',
      ].join(' '),
    );
  });

  it('keeps every macro clear of the two bytes the firmware uses itself', () => {
    const events = Array.from({ length: 10 }, (_, i) => ({
      type: 'key' as const,
      usage: 4,
      down: i % 2 === 0,
    }));
    const store = byTech.encodeMacros(
      Array.from({ length: 16 }, (_, index) => ({ index, name: `m${index}`, events })),
    );
    const v = new DataView(store.buffer);
    for (let i = 0; i < 16; i++) {
      const [at, size] = [v.getUint16(i * 4, true), v.getUint16(i * 4 + 2, true)];
      expect(at >= 128 || at + size <= 126, `macro ${i}`).toBe(true);
      expect(at + size).toBeLessThanOrEqual(store.length);
    }
  });

  it('writes macros, reads them back, and puts one on a key', async () => {
    const { sim, driver } = await board('f75', code(0, 0xcd), F75_PAGE);
    const macro = {
      index: 0,
      name: 'Copy',
      events: Array.from({ length: 160 }, (_, i) => ({
        type: 'key' as const,
        usage: 0x06,
        down: i % 2 === 0,
      })),
    };
    await driver.setMacros([macro]);
    expect(sim.order).toEqual([0x05, 0x05]); // 653 bytes: two packages
    expect(await driver.getMacros()).toEqual([macro]);
    await driver.setKeymap({
      layer: 'base',
      slots: {
        9: { kind: 'macro', index: 0, mode: 'repeat', repeat: 3 },
        15: { kind: 'macro', index: 0, mode: 'while-held', repeat: 1 },
        21: { kind: 'macro', index: 0, mode: 'toggle', repeat: 1 },
      },
      provenance: 'device',
    });
    const b = sim.matrices.get(0)!;
    expect([word(b, 9), word(b, 15), word(b, 21)]).toEqual([0x03010300, 0x03020100, 0x03040100]);
    expect((await driver.getKeymap()).slots[9]).toEqual({
      kind: 'macro',
      index: 0,
      mode: 'repeat',
      repeat: 3,
    });
    sim.keepsWrites = false;
    await expect(driver.setMacros([{ ...macro, name: 'Cut' }])).rejects.toSatisfy(
      (e) => isOpenKeyError(e) && e.code === 'READBACK_MISMATCH',
    );
  });
});
