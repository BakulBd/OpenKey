import { describe, expect, it } from 'vitest';
import { MemoryStateStore, SafetyLevel, guardWrites, isOpenKeyError, toHex } from '@openkey/core';
import type { Rgb } from '@openkey/core';
import { getLayout } from '@openkey/devices';
import { connectKeyboard, createDefaultRegistry, sonixFeature } from '@openkey/protocols';
import capture from '../../fixtures/rgb/ak35i-v4-owner-rgb-captures.json' with { type: 'json' };
import { noSleep } from '../helpers.js';

const V4 = 'ajazz-ak35i-v4';
type Driver = InstanceType<typeof sonixFeature.SonixFeatureDriver>;

async function setup(store = new MemoryStateStore(), productName = 'USB KEYBOARD') {
  const sim = new sonixFeature.SonixFeatureSimulator({
    vendorId: 0x0c45,
    productId: 0x8009,
    productName,
  });
  const kb = await connectKeyboard(sim.device.group(), {
    registry: createDefaultRegistry(),
    level: 'handshake',
    consent: ['sonix-feature'],
    store,
    cmdDelayMs: 0,
    sleep: noSleep,
    allowExperimental: true,
  });
  sim.device.traffic.length = 0;
  return { sim, store, driver: kb.driver as unknown as Driver, detection: kb.detection };
}

async function chosen(store = new MemoryStateStore()) {
  const s = await setup(store);
  await s.driver.chooseModel(V4);
  return s;
}

type Sim = Awaited<ReturnType<typeof setup>>['sim'];
const sent = (sim: Sim) =>
  sim.device.traffic.filter((t) => t.op === 'feature-set').map((t) => toHex(t.data, ''));
const captured = (name: string) =>
  capture.transactions
    .find((t) => t.name === name)!
    .operations.filter((o) => o.operation === 'set')
    .map((o) => o.payload_hex);
const rgb = ([r, g, b]: number[]): Rgb => ({ r: r!, g: g!, b: b! });

describe('AJAZZ AK35i V4', () => {
  it('has the vendor driver’s 105 LEDs in its order, on a German ISO layout without overlaps', () => {
    const { keys, width, height } = getLayout('ajazz-ak35i-v4-iso-de');
    expect(keys.map((k) => k.light)).toEqual(capture.led_map.entries.map((e) => e.light_index));
    expect(new Set(keys.map((k) => k.light)).size).toBe(105);
    expect(new Set(keys.map((k) => k.id)).size).toBe(105);
    keys.forEach((a, i) => {
      expect(a.x + a.w).toBeLessThanOrEqual(width);
      expect(a.y + a.h).toBeLessThanOrEqual(height);
      for (const b of keys.slice(i + 1))
        expect(
          a.x < b.x + b.w && b.x < a.x + a.w && a.y < b.y + b.h && b.y < a.y + a.h,
          `${a.label} overlaps ${b.label}`,
        ).toBe(false);
    });
    const at = (usage: number) => keys.find((k) => k.usage === usage)!;
    expect([0x1c, 0x1d, 0x64, 0x2d, 0x33].map((u) => at(u).label)).toEqual([
      'Z',
      'Y',
      '<',
      'ß',
      'Ö',
    ]);
    expect(at(0x28)).toMatchObject({ light: 85, h: 2 });
  });

  it('is never recognised by itself: the owner names it, and naming it sends nothing', async () => {
    const { driver, sim, store } = await setup();
    expect(await driver.getDeviceInfo()).toMatchObject({
      model: 'Unrecognised AK820-family keyboard "USB KEYBOARD"',
      chosenModel: null,
    });
    expect((await driver.getDeviceInfo()).modelChoices).toContainEqual({
      id: V4,
      model: 'AJAZZ AK35i V4 (ISO)',
    });
    await driver.chooseModel(V4);
    expect(await driver.getDeviceInfo()).toMatchObject({
      model: 'AJAZZ AK35i V4 (ISO)',
      chosenModel: V4,
    });
    expect(driver.getLayout().keys).toHaveLength(105);
    expect(sim.device.traffic).toEqual([]);

    const again = await setup(store);
    expect((await again.driver.getDeviceInfo()).chosenModel).toBe(V4);
    await again.driver.chooseModel(null);
    expect((await again.driver.getDeviceInfo()).chosenModel).toBeNull();
    expect(again.driver.getLayout().keys).toHaveLength(81);
    await expect(again.driver.chooseModel('ak820-max-plus')).rejects.toThrow(/unknown model/);
  });

  it('leaves keyboards that report their model alone', async () => {
    const { driver } = await setup(undefined, 'AK820 MAX');
    expect((await driver.getDeviceInfo()).modelChoices).toBeUndefined();
    await expect(driver.chooseModel(V4)).rejects.toThrow(/reports its model/);
  });

  it('keeps its remembered lighting apart from the generic profile', async () => {
    const { driver } = await setup();
    const generic = await driver.getRgbConfig();
    await driver.setRgbConfig({ ...generic, effect: 7 });
    await driver.chooseModel(V4);
    expect((await driver.getRgbConfig()).effect).toBe(11);
    await driver.setRgbConfig({ ...generic, effect: 3 });
    await driver.chooseModel(null);
    expect((await driver.getRgbConfig()).effect).toBe(7);
  });

  it('sends global lighting byte for byte like the vendor software', async () => {
    const { driver, sim } = await chosen();
    await driver.setRgbConfig({
      effect: 1,
      color: { r: 0, g: 0, b: 255 },
      colorful: false,
      brightness: 2,
      speed: 3,
      direction: 'right',
    });
    // The capture reads the colours back right afterwards; that read is compared below.
    expect(sent(sim)).toEqual(captured('global-blue-brightness2').slice(0, -1));
    expect(driver.getRgbEffects().brightness.max).toBe(6);
    expect(driver.getRgbEffects().speed.max).toBe(6);
  });

  it('writes per-key colours byte for byte like the vendor software', async () => {
    const { driver, sim } = await chosen();
    await driver.setPerKeyRgb({ 1: { r: 255, g: 0, b: 0 } });
    expect(sent(sim)).toEqual(captured('persistent-esc-red'));
    expect(await driver.getPerKeyRgb()).toEqual({ 1: { r: 255, g: 0, b: 0 } });
  });

  it.each(['direct-frame', 'direct-frame-next'])(
    'streams %s byte for byte like the vendor software',
    async (name) => {
      const { driver, sim } = await chosen();
      const input = capture.transactions.find((t) => t.name === name)!.input_nonzero_leds!;
      await driver.streamRealtime(
        Object.entries(input).map(([led, c]): [number, Rgb] => [Number(led), rgb(c as number[])]),
      );
      expect(sent(sim)).toEqual(captured(name));
    },
  );

  it('reads the shown colours with F5 alone, without the SAVE of the AK820', async () => {
    const { driver, sim } = await chosen();
    const reads = capture.transactions
      .find((t) => t.name === 'f5-readback')!
      .operations.filter((o) => o.operation === 'get')
      .slice(1);
    sim.state.perKey = Uint8Array.from(
      Buffer.from(reads.map((o) => o.payload_hex).join(''), 'hex'),
    );
    const colors = await driver.getPerKeyRgb();
    expect(sent(sim)).toEqual(captured('f5-readback'));
    expect(Object.keys(colors)).toHaveLength(105);
    expect(new Set(Object.values(colors).map((c) => `${c.r},${c.g},${c.b}`))).toEqual(
      new Set(['0,0,95']),
    );
  });

  it('refuses LEDs it does not have before sending anything', async () => {
    const { driver, sim } = await chosen();
    await expect(driver.setPerKeyRgb({ 14: { r: 1, g: 1, b: 1 } })).rejects.toThrow(/no LED 14/);
    await expect(driver.streamRealtime([[200, { r: 1, g: 1, b: 1 }]])).rejects.toThrow(/no LED/);
    expect(sent(sim)).toEqual([]);
  });

  it('blocks every command that was not captured, whatever the opt-in', async () => {
    const { driver, sim } = await chosen();
    const caps = driver.getCapabilities();
    const frame = { width: 240, height: 135, delayMs: 0, data: new Uint8Array(240 * 135 * 2) };
    const attempts: Promise<unknown>[] = [
      driver.setKeymap({ layer: 'base', slots: {}, provenance: 'mirror' }),
      driver.setFnLayer({ layer: 'fn', slots: {}, provenance: 'mirror' }),
      driver.setMacros([]),
      driver.setSystemSettings({}),
      driver.syncClock(),
      driver.setTftGeometry('240x135'),
      driver.uploadTftImage(frame as never),
      driver.restoreDefaults('lighting'),
    ];
    for (const a of attempts)
      await expect(a).rejects.toSatisfy((e) => isOpenKeyError(e) && e.code === 'SAFETY_BLOCKED');
    expect(sim.device.traffic).toEqual([]);
    for (const f of ['keymap', 'macros', 'tft', 'tftClock', 'sleep', 'factoryDefaults'] as const)
      expect(caps[f]).toMatchObject({ status: 'NOT_YET_REVERSE_ENGINEERED', write: false });
    expect(caps.rgb).toMatchObject({ write: true, safety: SafetyLevel.CAUTION });
  });

  it('needs the experimental opt-in for its lighting', async () => {
    const { driver, sim } = await chosen();
    const guarded = guardWrites(driver, () => ({ simulated: false, experimentalEnabled: false }));
    await expect(guarded.setPerKeyRgb({})).rejects.toThrow(/experimental/);
    expect(sent(sim)).toEqual([]);
  });
});
