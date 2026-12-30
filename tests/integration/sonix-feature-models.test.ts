import { describe, expect, it } from 'vitest';
import { readFileSync } from 'node:fs';
import {
  Evidence,
  MemoryStateStore,
  collectBackup,
  planRestore,
  validateBackup,
} from '@openkey/core';
import { MockHidDevice } from '@openkey/hid';
import type { Direction, PhysicalKey } from '@openkey/core';
import { SONIX_BOARDS, getLayout, sonixBoard } from '@openkey/devices';
import { connectKeyboard, createDefaultRegistry, sonixFeature } from '@openkey/protocols';
import { noSleep } from '../helpers.js';

type Driver = InstanceType<typeof sonixFeature.SonixFeatureDriver>;

async function setup(productName: string, vendorId = 0x0c45, productId = 0x8009, model?: string) {
  const sim = new sonixFeature.SonixFeatureSimulator({ vendorId, productId, productName });
  const kb = await connectKeyboard(sim.device.group(), {
    registry: createDefaultRegistry(),
    level: 'handshake',
    consent: productName === 'USB KEYBOARD' ? ['sonix-feature'] : [],
    store: new MemoryStateStore(),
    cmdDelayMs: 0,
    sleep: noSleep,
    allowExperimental: true,
  });
  const driver = kb.driver as unknown as Driver;
  if (model) await driver.chooseModel(model);
  sim.device.traffic.length = 0;
  return { sim, driver };
}
type Sim = Awaited<ReturnType<typeof setup>>['sim'];
const sent = (sim: Sim) =>
  sim.device.traffic.filter((t) => t.op === 'feature-set').map((t) => [...t.data]);
const EVERYTHING = [
  'keymap',
  'fnLayer',
  'macros',
  'rgb',
  'perKeyRgb',
  'realtimeRgb',
  'sleep',
  'altLocks',
] as const;

const zeros = (n: number): number[] => new Array<number>(n).fill(0);
type HidShape = {
  collections: {
    usagePage: string;
    usage: string;
    inputReports: { reportId: number; size: number }[];
    outputReports: { reportId: number; size: number }[];
    featureReports: { reportId: number; size: number }[];
  }[];
};
const NOT_ON_ENDORFY: readonly string[] = ['fnLayer', 'realtimeRgb', 'sleep', 'altLocks'];

describe('AJAZZ AK980 V2', () => {
  it('draws 97 keys without overlaps, with the key numbers of the vendor driver', () => {
    const { keys, width, height } = getLayout('ajazz-ak980-v2');
    expect(keys).toHaveLength(97);
    expect(new Set(keys.map((k) => k.light)).size).toBe(97);
    keys.forEach((a, i) => {
      expect(a.x + a.w <= width && a.y + a.h <= height, a.label).toBe(true);
      for (const b of keys.slice(i + 1))
        expect(
          a.x < b.x + b.w && b.x < a.x + a.w && a.y < b.y + b.h && b.y < a.y + a.h,
          `${a.label} overlaps ${b.label}`,
        ).toBe(false);
    });
  });

  it('offers everything of the family once its owner names it', async () => {
    const { driver } = await setup('USB KEYBOARD', 0x0c45, 0x8009, 'ajazz-ak980-v2');
    const caps = driver.getCapabilities();
    for (const f of ['keymap', 'fnLayer', 'macros', 'rgb', 'perKeyRgb', 'tft', 'sleep'] as const)
      expect(caps[f].write, f).toBe(true);
    expect(await driver.getTftInfo()).toMatchObject({ width: 240, height: 135, maxFrames: 140 });
  });
});

describe('AJAZZ AK650', () => {
  it('is recognised by its product string on the cable and offers what its vendor driver does', async () => {
    const { driver } = await setup('AK650', 0x05ac, 0x024f);
    expect((await driver.getDeviceInfo()).model).toBe('AJAZZ AK650 / AK650 Pro');
    expect(driver.transport).toBe('usb');
    expect(await driver.getTftInfo()).toMatchObject({ width: 128, height: 128, maxFrames: 192 });
    expect(driver.getLayout().keys).toHaveLength(66);
    const caps = driver.getCapabilities();
    for (const f of EVERYTHING) expect(caps[f].write, f).toBe(true);
    for (const f of ['tft', 'tftGif', 'tftClock'] as const) expect(caps[f].write, f).toBe(true);
  });

  it('sets the clock with the packets of its vendor driver', async () => {
    const { sim, driver } = await setup('AK650', 0x05ac, 0x024f);
    await driver.syncClock(new Date(2026, 9, 28, 13, 5, 9)); // a Wednesday
    const packets = sent(sim);
    expect(packets.map((p) => p.slice(0, 2))).toEqual([
      [0x04, 0x18],
      [0x04, 0x28],
      [0x00, 0x01],
      [0x04, 0x02],
    ]);
    expect(packets[1]![8]).toBe(1);
    expect(packets[2]!.slice(2, 11)).toEqual([0x5a, 26, 10, 28, 13, 5, 9, 0, 3]);
    expect(packets[2]!.slice(62)).toEqual([0xaa, 0x55]);
  });
});

describe('AJAZZ AK832 Pro', () => {
  const pro = () => setup('Gaming Keyboard', 0x05ac, 0x024f, 'ajazz-ak832-pro');

  it('is offered first to the owner of a “Gaming Keyboard”, and never assumed', async () => {
    const { driver } = await setup('Gaming Keyboard', 0x05ac, 0x024f);
    const info = await driver.getDeviceInfo();
    expect(info.modelChoices?.[0]).toEqual({ id: 'ajazz-ak832-pro', model: 'AJAZZ AK832 Pro' });
    expect(info.chosenModel).toBeNull();
  });

  it('has a 160 × 96 screen, 81 keys and every setting of its vendor driver', async () => {
    const { driver } = await pro();
    expect(await driver.getTftInfo()).toMatchObject({
      width: 160,
      height: 96,
      maxFrames: 255,
      minDelayMs: 30,
    });
    const caps = driver.getCapabilities();
    for (const f of [...EVERYTHING, 'tft', 'tftClock', 'keyResponse', 'winLock'] as const)
      expect(caps[f].write, f).toBe(true);
    expect(driver.getLayout().keys).toHaveLength(81);
  });

  it('writes its settings as its own software does', async () => {
    const { sim, driver } = await pro();
    expect(await driver.getSystemSettings()).toMatchObject({ sleepTime: 2, keyResponseTime: 2 });
    await driver.setSystemSettings({ sleepTime: 3 });
    // No key is locked, so the lock flag (byte 1) stays off.
    expect(sent(sim)[2]!.slice(0, 9)).toEqual([0, 0, 0, 0, 0, 0, 3, 0, 2]);
    sim.device.traffic.length = 0;
    await driver.setSystemSettings({ disableWinKey: true });
    expect(sent(sim)[2]!.slice(0, 9)).toEqual([0, 1, 0, 0, 1, 0, 3, 0, 2]);
  });

  it('sends the per-key effect with the levels its vendor driver sends', async () => {
    const { sim, driver } = await pro();
    await driver.setPerKeyRgb({ 56: { r: 1, g: 2, b: 3 } });
    const packets = sent(sim);
    expect(packets[1]!.slice(0, 2)).toEqual([0x04, 0x13]);
    expect(packets[2]!.slice(0, 16)).toEqual([
      0x80, 0, 0, 0, 0, 0, 0, 0, 0, 5, 5, 0, 0, 0, 0xaa, 0x55,
    ]);
  });
});

describe('boards of the same vendor program', () => {
  const overlaps = (a: PhysicalKey, b: PhysicalKey) =>
    a.x < b.x + b.w && b.x < a.x + a.w && a.y < b.y + b.h && b.y < a.y + a.h;

  it('gives every USB identity one board, and every board its own keys', () => {
    const seen = new Set<string>();
    for (const b of SONIX_BOARDS)
      for (const n of b.names) {
        const id = `${b.vendorId}:${b.productId}:${n}`;
        expect(seen.has(id), id).toBe(false);
        seen.add(id);
        expect(sonixBoard(b.vendorId, b.productId, ` ${n} `)).toBe(b);
      }
    expect(sonixBoard(0x0c45, 0x1234, 'AKS075')).toBeUndefined();
  });

  it.each([
    'ajazz-ak650',
    'ajazz-ak832-pro',
    ...new Set(SONIX_BOARDS.map((b) => b.layout ?? b.id)),
  ])('draws %s without overlaps, one number per key', (id) => {
    const { keys, width, height, extras = [] } = getLayout(id);
    expect(new Set(keys.map((k) => k.slot)).size).toBe(keys.length);
    expect(new Set(keys.map((k) => k.id)).size).toBe(keys.length);
    keys.forEach((a, i) => {
      // Slot 143 is the trailer of the key table.
      expect(a.slot >= 1 && a.slot < 143 && a.light === a.slot, a.label).toBe(true);
      expect(a.x + a.w <= width && a.y + a.h <= height, a.label).toBe(true);
      for (const b of keys.slice(i + 1))
        expect(overlaps(a, b), `${a.label}/${b.label}`).toBe(false);
      for (const e of extras)
        expect(overlaps(a, { ...a, ...e, id: a.id } as PhysicalKey), `${a.label}/${e.kind}`).toBe(
          false,
        );
    });
  });

  it('numbers a key as the hardware-verified AK820 MAX PLUS and the F108 Pro do', () => {
    const verified = new Map(getLayout('ak820-max').keys.map((k) => [k.usage, k.slot]));
    const f108 = new Map(getLayout('aula-f108-pro').keys.map((k) => [k.usage, k.slot]));
    for (const b of SONIX_BOARDS)
      for (const k of getLayout(b.layout ?? b.id).keys) {
        // The right half of the AKS075's split space bar has a number of its own.
        if (!k.usage || (k.usage === 0x2c && k.slot === 86)) continue;
        expect(verified.get(k.usage) ?? k.slot, `${b.id} ${k.label}`).toBe(k.slot);
        expect(f108.get(k.usage) ?? k.slot, `${b.id} ${k.label}`).toBe(k.slot);
      }
  });

  it.each(SONIX_BOARDS.filter((b) => !b.ask))(
    'recognises the $brand $model without asking and offers what it has',
    async (b) => {
      for (const name of b.names) {
        const { sim, driver } = await setup(name, b.vendorId, b.productId);
        expect(sonixFeature.sonixFeatureProbePlan.autoConsent?.(sim.device.group()).auto).toBe(
          true,
        );
        const info = await driver.getDeviceInfo();
        expect(info.model).toBe(`${b.brand} ${b.model}`);
        expect(info.modelChoices).toBeUndefined();
        const caps = driver.getCapabilities();
        for (const f of EVERYTHING)
          expect(caps[f].write, f).toBe(!b.endorfy || !NOT_ON_ENDORFY.includes(f));
        for (const f of ['tft', 'tftGif', 'tftClock'] as const)
          expect(caps[f].status === 'NOT_SUPPORTED', f).toBe(!b.screen);
        if (b.screen) {
          const [width, height, maxFrames] = b.screen;
          const tft = await driver.getTftInfo();
          expect(tft).toMatchObject({ width, height, maxFrames });
          expect(tft.geometryChoices).toBeUndefined();
        } else await expect(driver.getTftInfo()).rejects.toThrow('no screen');
        expect(driver.getRgbEffects().brightness.max).toBe(b.levels ?? 5);
      }
    },
  );

  it('tells boards that share a name apart by their USB ID', async () => {
    const f75 = async (pid: number) =>
      (await setup('AULA F75Max', 0x0c45, pid)).driver.getLayout().keys.map((k) => k.label);
    expect(await f75(0x800a)).toContain('\\');
    expect(await f75(0x80b1)).toContain('Ü');
  });

  it('asks the owner which AK870 V2 a shared “AJAZZ KEYBOARD” name stands for', async () => {
    const { driver } = await setup('AJAZZ KEYBOARD', 0x0c45, 0x8009);
    const { model, modelChoices } = await driver.getDeviceInfo();
    expect(model).toContain('Unrecognised');
    expect(modelChoices?.[0]?.id).toBe('ajazz-ak870-v2-screen');
    await driver.chooseModel('ajazz-ak870-v2-screen');
    expect(await driver.getTftInfo()).toMatchObject({ width: 240, height: 135, maxFrames: 141 });
  });

  it('writes a key at the number of its vendor table', async () => {
    const { sim, driver } = await setup('Epomaker TH108', 0x05ac, 0x024f);
    const f13 = { kind: 'keyboard', usage: 0x68, modifiers: 0 } as const;
    await driver.setKeymap({ layer: 'base', slots: { 106: f13 }, provenance: 'mirror' });
    const table = sent(sim).slice(2, 11).flat();
    expect(table.slice(106 * 4, 107 * 4)).toEqual([2, 0, 0x68, 0]);
    expect(table.slice(-2)).toEqual([0xaa, 0x55]);
  });

  it('leaves out the key response setting where the vendor program has none', async () => {
    const { sim, driver } = await setup('KW75', 0x05ac, 0x0256);
    expect(driver.getCapabilities().keyResponse).toMatchObject({
      write: false,
      status: 'NOT_SUPPORTED',
    });
    await driver.setSystemSettings({ sleepTime: 1 });
    expect(sent(sim)[2]!.slice(0, 9)).toEqual([0, 0, 0, 0, 0, 0, 1, 0, 0]);
  });
});

describe('ENDORFY Thock Wireless', () => {
  const thock = (name = 'Thock 75% Wireless Keyboard', pid = 0x009e) => setup(name, 0x3299, pid);

  it('is recognised from the diagnostics of issue #26, by its exact USB identity only', async () => {
    const bundle = JSON.parse(
      readFileSync('fixtures/diagnostics/endorfy-thock-75-wireless-3299-009e.json', 'utf8'),
    ) as { device: { productName: string; interfaces: HidShape[] } };
    const group = (productId: number, productName = bundle.device.productName) =>
      new MockHidDevice(
        { vendorId: 0x3299, productId, productName },
        bundle.device.interfaces.map((i, n) => ({
          info: {
            interfaceNumber: n,
            collections: i.collections.map((c) => ({
              ...c,
              usagePage: Number(c.usagePage),
              usage: Number(c.usage),
            })),
          },
          behavior: {},
        })),
      ).group();
    const { match } = sonixFeature.sonixFeatureProtocol;
    expect(match(group(0x009e))).toMatchObject({ applicable: true, rejections: [] });
    // The keyboard interface alone proves nothing: another ID or name is not asked.
    expect(match(group(0x1234)).applicable).toBe(false);
    expect(match(group(0x009e, 'Another keyboard')).applicable).toBe(false);
  });

  it('draws the Italian board with its keys, letters and knob', async () => {
    const { driver } = await thock();
    const layout = driver.getLayout();
    expect(layout.keys).toHaveLength(84);
    const label = (slot: number) => layout.keys.find((k) => k.slot === slot)?.label;
    expect([label(48), label(65), label(66), label(110), label(111)]).toEqual([
      'È',
      'Ò',
      'À',
      'Ù',
      '<',
    ]);
    expect(label(16)).toBe('Mute');
    expect((await driver.getDeviceInfo()).model).toBe('ENDORFY Thock 75% Wireless (Italian)');
    expect(driver.getLayerIds()).toEqual(['base']);
  });

  it('writes lighting and per-key colours as its own program does', async () => {
    const { sim, driver } = await thock();
    expect(driver.getRgbEffects().effects.map((e) => e.id)).toEqual(
      Array.from({ length: 19 }, (_, i) => i + 1),
    );
    await driver.setRgbConfig({
      effect: 11,
      color: { r: 1, g: 2, b: 3 },
      colorful: true,
      brightness: 4,
      speed: 2,
      direction: 'left',
    });
    expect(sent(sim).map((p) => p.slice(0, 16))).toEqual([
      [0x04, 0x18, ...zeros(14)],
      [0x04, 0x13, 0, 0, 0, 0, 0, 0, 1, ...zeros(7)],
      [11, 1, 2, 3, 0, 0, 0, 0, 1, 4, 2, 1, 0, 0, 0xaa, 0x55],
      [0x04, 0x02, ...zeros(14)],
      [0x04, 0xf0, ...zeros(14)],
    ]);
    sim.device.traffic.length = 0;
    await driver.setPerKeyRgb({ 56: { r: 9, g: 8, b: 7 } });
    const packets = sent(sim);
    // The brightness in use travels with the per-key effect; the speed is zero.
    expect(packets[2]!.slice(0, 16)).toEqual([0x80, ...zeros(8), 4, 0, 0, 0, 0, 0xaa, 0x55]);
    expect(packets[6]!.slice(0, 9)).toEqual([0x04, 0x23, 0, 0, 0, 0, 0, 0, 9]);
    expect(packets.slice(7, 16).flat().slice(224, 228)).toEqual([56, 9, 8, 7]);
    expect((await driver.getPerKeyRgb())[56]).toEqual({ r: 9, g: 8, b: 7 });
  });

  it('moves and names the effects as the owner of a Thock 75% saw them (issue #26)', async () => {
    const { sim, driver } = await thock();
    const config = await driver.getRgbConfig();
    const byte = async (effect: number, direction: Direction) => {
      await driver.setRgbConfig({ ...config, effect, direction });
      return sim.state.lighting![11];
    };
    expect([await byte(11, 'right'), await byte(11, 'left')]).toEqual([0, 1]);
    // Scrolling has one switch in ENDORFY's program: "To bottom" is 0, "To top" is 1.
    expect([await byte(10, 'down'), await byte(10, 'up')]).toEqual([0, 1]);
    const { effects, capsLockTurnsWhite } = driver.getRgbEffects();
    const effect = (id: number) => effects.find((e) => e.id === id)!;
    expect([13, 14, 15].map((id) => effect(id).name)).toEqual(['Launch', 'Ripples', 'Explode']);
    expect(effect(12)).toMatchObject({ runs: 'anticlockwise', controls: { direction: [] } });
    expect(capsLockTurnsWhite).toBe(true);
  });

  it.each([
    ['Italian', 0x009e, true],
    ['German', 0x0081, undefined],
  ])(
    'preserves Flowing direction and the Launch preview for the %s Thock 75%',
    async (_, pid, rowOnly) => {
      const { sim, driver } = await thock(undefined, pid);
      const effect = (id: number) => driver.getRgbEffects().effects.find((e) => e.id === id)!;
      expect(effect(16).controls.direction).toEqual(['right', 'left']);
      expect(effect(16).runs).toBeUndefined();
      expect(effect(13).name).toBe('Launch');
      expect(effect(13).rowOnly).toBe(rowOnly);

      const saved = { ...(await driver.getRgbConfig()), effect: 16, direction: 'left' as const };
      await driver.setRgbConfig(saved);
      expect(sim.state.lighting![11]).toBe(1);
      await driver.setRgbConfig({ ...saved, direction: 'right' });
      expect(sim.state.lighting![11]).toBe(0);
    },
  );

  it('counts the owner’s test for the keyboard it was made on, and for nothing else', async () => {
    const level = async (...board: Parameters<typeof thock>) => {
      const caps = (await thock(...board)).driver.getCapabilities();
      return [caps.keymap, caps.rgb, caps.macros, caps.perKeyRgb].map((c) => c.confidence);
    };
    const { VERIFIED, OBSERVED } = Evidence;
    expect(await level()).toEqual([VERIFIED, VERIFIED, OBSERVED, OBSERVED]);
    // The German board of the same series.
    expect(await level('Thock 75% Wireless Keyboard', 0x0081)).toEqual(Array(4).fill(OBSERVED));
  });

  it('writes its own settings packet', async () => {
    const { sim, driver } = await thock();
    expect(driver.getSettingsSchema().pollingRateHz?.map((o) => o.value)).toEqual([
      1000, 500, 250, 125,
    ]);
    await driver.setSystemSettings({
      pollingRateHz: 500,
      disableWinKey: true,
      nKeyRollover: false,
      swapArrows: true,
    });
    const [start, command, data, save, ...rest] = sent(sim);
    expect([start, command, save].map((p) => p!.slice(0, 9))).toEqual([
      [0x04, 0x18, ...zeros(7)],
      [0x04, 0x17, 1, 0, 0, 0, 0, 0, 1],
      [0x04, 0x02, ...zeros(7)],
    ]);
    expect(rest).toEqual([]);
    expect(data).toEqual([0, 1, 0, 0, 1, 0, 0, 0, 2, 1, 1, ...zeros(51), 0xaa, 0x55]);
    await expect(driver.setSystemSettings({ pollingRateHz: 8000 })).rejects.toThrow('8000');
  });

  it('never sends a command its program does not have', async () => {
    const { sim, driver } = await thock('Thock Compact Keyboard', 0x0037);
    const caps = driver.getCapabilities();
    for (const f of ['fnLayer', 'realtimeRgb', 'arrowSwap', 'sleep', 'tftClock'] as const)
      expect(caps[f].write, f).toBe(false);
    await expect(
      driver.setKeymap({ layer: 'fn', slots: {}, provenance: 'mirror' }),
    ).rejects.toThrow();
    await expect(driver.restoreDefaults('fnLayer')).rejects.toThrow();
    await expect(driver.streamRealtime([])).rejects.toThrow();
    expect(sent(sim)).toEqual([]);
  });

  it('keeps its settings in a backup, although it has no sleep timer', async () => {
    const { driver } = await thock();
    await driver.setSystemSettings({ pollingRateHz: 250 });
    const backup = await collectBackup(driver);
    expect(backup.settings).toMatchObject({ pollingRateHz: 250, nKeyRollover: true });
    expect(validateBackup(backup).errors).toEqual([]);
    const plan = planRestore(backup, await driver.getDeviceInfo(), driver.getCapabilities());
    expect(plan.sections).toContain('settings');
  });
});
