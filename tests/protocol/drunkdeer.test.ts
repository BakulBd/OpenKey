import { describe, expect, it } from 'vitest';
import {
  Evidence,
  MemoryStateStore,
  ProtocolError,
  ReadbackMismatchError,
  travelScale,
} from '@openkey/core';
import type { KeyAction, Macro } from '@openkey/core';
import { connectKeyboard, createDefaultRegistry, drunkDeer } from '@openkey/protocols';
import { noSleep } from '../helpers.js';

const {
  DRUNKDEER_MODELS,
  DRUNKDEER_PROTOCOL_ID,
  DRUNKDEER_REQ_PREFIX,
  DdCmd,
  DrunkDeerSession,
  DrunkDeerSimulator,
  UPDATE_MODE_IDS,
  drunkDeerProtocol,
} = drunkDeer;

const A75_PRO = { vendorId: 0x19f5, productId: 0xfb5c, productName: 'A75 Pro' };
const AIR60 = { vendorId: 0x19f5, productId: 0xfee0, productName: 'Air60 HE' };

async function open(sim = new DrunkDeerSimulator(A75_PRO, '102')) {
  const res = await connectKeyboard(sim.device.group(), {
    registry: createDefaultRegistry(),
    level: 'handshake',
    store: new MemoryStateStore(),
    cmdDelayMs: 0,
    sleep: noSleep,
  });
  const driver = res.driver as drunkDeer.DrunkDeerDriver;
  const slot = (usage: number) => driver.getLayout().keys.find((k) => k.usage === usage)!.slot;
  const set = (key: number, action: KeyAction, layer: 'base' | 'fn' | 'layer3' = 'base') =>
    driver.setKeymap({ layer, slots: { [key]: action }, provenance: 'device' });
  const get = async (key: number, layer: 'base' | 'fn' | 'layer3' = 'base') =>
    (await driver.getKeymap(layer)).slots[key];
  return { sim, driver, res, slot, set, get };
}
const [A, B, C, D, S, W] = [0x04, 0x05, 0x06, 0x07, 0x16, 0x1a];

describe('DrunkDeer and NuPhy keyboards with magnetic switches', () => {
  it('finds the A75 Pro as its owner’s diagnostics describe it (issue #25)', async () => {
    const { driver, res } = await open();
    expect(res.detection.selected?.protocolId).toBe(DRUNKDEER_PROTOCOL_ID);
    const info = await driver.getDeviceInfo();
    expect(info.model).toBe('DrunkDeer A75 Pro');
    expect(info.firmware).toMatchObject({ version: '102', confidence: Evidence.OBSERVED });
    await driver.disconnect();
  });

  it('counts the owner’s test for the A75 Pro and for what they named', async () => {
    const level = async (sim?: InstanceType<typeof DrunkDeerSimulator>) => {
      const { driver } = await open(sim);
      const { keymap, rgb, actuation, macros } = driver.getCapabilities();
      await driver.disconnect();
      return [keymap, rgb, actuation, macros].map((c) => c.confidence);
    };
    const { VERIFIED, INFERRED } = Evidence;
    expect(await level()).toEqual([VERIFIED, VERIFIED, INFERRED, INFERRED]);
    expect(await level(new DrunkDeerSimulator(AIR60, '116'))).toEqual(Array(4).fill(INFERRED));
  });

  it('works out the key numbers from the keyboard, for every model', async () => {
    for (const m of DRUNKDEER_MODELS) {
      const sim = new DrunkDeerSimulator(
        { vendorId: m.vendorId, productId: m.productId, productName: m.model },
        '300',
      );
      const { driver } = await open(sim);
      const { keys } = driver.getLayout();
      expect(keys.length, m.model).toBeGreaterThanOrEqual(60);
      const slots = keys.map((k) => k.slot);
      expect(Math.min(...slots), m.model).toBeGreaterThanOrEqual(0);
      expect(new Set(slots).size, m.model).toBe(slots.length);
      for (const [i, a] of keys.entries())
        for (const b of keys.slice(i + 1)) {
          if (a.angle || b.angle) continue;
          const overlap =
            a.x < b.x + b.w - 0.02 &&
            b.x < a.x + a.w - 0.02 &&
            a.y < b.y + b.h - 0.02 &&
            b.y < a.y + a.h - 0.02;
          expect(overlap, `${m.model}: ${a.label} overlaps ${b.label}`).toBe(false);
        }
      const base = await driver.getKeymap();
      expect(Object.values(base.slots).every((a) => a.kind === 'default')).toBe(true);
      await driver.disconnect();
    }
  });

  it('asks only listed keyboards, and none that waits for new firmware', () => {
    const plan = drunkDeerProtocol.probePlan;
    const group = (productId: number) =>
      new DrunkDeerSimulator({ vendorId: 0x19f5, productId, productName: '?' }).device.group();
    expect(plan.autoConsent(group(0xfb5c)).auto).toBe(true);
    for (const id of [0x9999, ...UPDATE_MODE_IDS]) {
      expect(plan.autoConsent(group(id)).auto).toBe(false);
      expect(drunkDeerProtocol.match(group(id)).applicable).toBe(false);
    }
  });

  it('stores every kind of key on every layer and puts the factory key back', async () => {
    const { driver, slot, set, get, sim } = await open();
    const before = sim.keymap.slice();
    const actions: KeyAction[] = [
      { kind: 'keyboard', usage: B, modifiers: 0 },
      { kind: 'keyboard', usage: C, modifiers: 0x05 },
      { kind: 'keyboard', usage: 0xe4, modifiers: 0 },
      { kind: 'disabled' },
      { kind: 'consumer', usage: 0x0192 },
      { kind: 'system', usage: 0x82 },
      { kind: 'mouse', action: 'back' },
      { kind: 'mouse', action: 'wheel-down' },
      { kind: 'layer', layer: 3, mode: 'momentary' },
      { kind: 'macro', index: 2, mode: 'repeat', repeat: 5 },
      { kind: 'tap-hold', tap: A, hold: 0xe0, ms: 200 },
      { kind: 'key-toggle', usage: W },
      {
        kind: 'dynamic',
        depths: [1.2, 3, 2.8, 1],
        keys: [
          { usage: W, stages: ['hold', 'none', 'none', 'none'] },
          { usage: 0xe1, stages: ['none', 'hold', 'hold', 'tap'] },
        ],
      },
      ...driver.getSpecialActions('fn').map((a) => ({ kind: 'special' as const, ...a })),
    ];
    for (const layer of ['base', 'fn', 'layer3'] as const) {
      for (const action of actions) {
        await set(slot(A), action, layer);
        // On the other layers a key does nothing from the factory.
        const factory = layer !== 'base' && action.kind === 'disabled';
        expect(await get(slot(A), layer)).toEqual(factory ? { kind: 'default' } : action);
      }
      await set(slot(A), { kind: 'default' }, layer);
    }
    expect(sim.keymap).toEqual(before);
    await driver.disconnect();
  });

  it('never puts firmware update or reset on a key', async () => {
    const { driver, slot, set } = await open();
    for (const code of [7, 8]) {
      await expect(set(slot(A), { kind: 'raw', bytes: [0xf0, code, 0] })).rejects.toThrow();
      expect(driver.getSpecialActions('fn').some((a) => (a.code >> 8) % 256 === code)).toBe(false);
    }
    await driver.disconnect();
  });

  it('leaves settings of other keys and other profiles alone', async () => {
    const sim = new DrunkDeerSimulator(A75_PRO, '102');
    sim.profile = 2;
    const { driver, slot, set, get } = await open(sim);
    const [keymap, func, triggers] = [sim.keymap.slice(), sim.func.slice(), sim.triggers.slice()];
    await set(slot(A), { kind: 'tap-hold', tap: A, hold: 0xe1, ms: 150 });
    await set(slot(S), { kind: 'tap-hold', tap: S, hold: 0xe2, ms: 150 });
    // The first key gives its record back; the second keeps its own.
    await set(slot(A), { kind: 'keyboard', usage: B, modifiers: 0 });
    await set(slot(D), { kind: 'tap-hold', tap: D, hold: 0xe3, ms: 300 });
    expect(await get(slot(S))).toEqual({ kind: 'tap-hold', tap: S, hold: 0xe2, ms: 150 });
    await driver.setSystemSettings({ disableWinKey: true });
    await driver.setActuations({
      [slot(A)]: { ...(await driver.getActuations())[slot(A)]!, actuationPoint: 60 },
    });
    const changed = (now: Uint8Array, was: Uint8Array) =>
      [...now.keys()].filter((i) => now[i] !== was[i]);
    expect(changed(sim.keymap, keymap).every((i) => i >= 4096 && i < 4096 + 512)).toBe(true);
    expect(changed(sim.func, func)).toEqual([2 * 64 + 6]);
    const at = 2 * 1024 + slot(A) * 8;
    expect(changed(sim.triggers, triggers).every((i) => i >= at && i < at + 8)).toBe(true);
    await driver.disconnect();
  });

  it('refuses a 33rd tap-and-hold key without writing anything', async () => {
    const { driver, set, sim } = await open();
    const slots = driver.getLayout().keys.map((k) => k.slot);
    const act: KeyAction = { kind: 'tap-hold', tap: A, hold: 0xe1, ms: 150 };
    await driver.setKeymap({
      layer: 'base',
      slots: Object.fromEntries(slots.slice(0, 32).map((s) => [s, act])),
      provenance: 'device',
    });
    const before = sim.keymap.slice();
    await expect(set(slots[40]!, act)).rejects.toThrow(/All 32/);
    expect(sim.keymap).toEqual(before);
    await driver.disconnect();
  });

  it('sets up key pairs in all four ways and takes them apart again', async () => {
    const { driver, sim, slot, set, get } = await open();
    for (const mode of ['last-input', 'neutral', 'key-a', 'key-b'] as const) {
      await driver.setSocdPair(A, D, mode);
      const [pair] = await driver.getSocdPairs();
      const same = { a: A, b: D, mode };
      const mirrored = mode === 'key-a' ? 'key-b' : mode === 'key-b' ? 'key-a' : mode;
      expect([same, { a: D, b: A, mode: mirrored }]).toContainEqual(pair);
    }
    expect(await get(slot(A))).toMatchObject({ kind: 'raw', label: expect.stringMatching(/SOCD/) });
    // Giving one of the two another job frees its partner.
    await set(slot(A), { kind: 'keyboard', usage: B, modifiers: 0 });
    expect(await get(slot(D))).toEqual({ kind: 'default' });
    expect(sim.triggers[slot(D) * 8 + 1]! >> 4).toBe(0);

    await driver.setSocdPair(W, S, 'neutral');
    await driver.setSocdPair(W, S, 'off');
    expect(await driver.getSocdPairs()).toEqual([]);
    expect(await get(slot(W))).toEqual({ kind: 'default' });
    await expect(driver.setSocdPair(A, 0x73, 'neutral')).rejects.toThrow(ProtocolError);
    await driver.disconnect();
  });

  it('keeps macros with their waits, and refuses what would be lost', async () => {
    const { driver, sim } = await open();
    const macros: Macro[] = [
      {
        index: 0,
        name: 'Copy',
        events: [
          { type: 'key', usage: 0xe0, down: true },
          { type: 'delay', ms: 30 },
          { type: 'key', usage: C, down: true },
          { type: 'delay', ms: 500 },
          { type: 'key', usage: C, down: false },
          { type: 'delay', ms: 30 },
          { type: 'key', usage: 0xe0, down: false },
          { type: 'delay', ms: 10 },
        ],
      },
      {
        index: 5,
        events: [
          { type: 'key', usage: A, down: true },
          { type: 'delay', ms: 10 },
          { type: 'key', usage: A, down: false },
          { type: 'delay', ms: 10 },
        ],
      },
    ];
    await driver.setMacros(macros);
    expect(await driver.getMacros()).toEqual(macros);
    // Wait 30 ms, modifier down, left Ctrl.
    expect([...sim.macros.subarray(64, 68)]).toEqual([30, 0, 0x41, 1]);
    await expect(
      driver.setMacros([
        { index: 0, events: [{ type: 'mouse', button: 'left', down: true }] } as Macro,
      ]),
    ).rejects.toThrow(ProtocolError);
    // A mouse click the maker's app recorded with a button OpenKey does not know.
    sim.macros.set([0, 0, 0xc3, 0x40], 64);
    await expect(driver.setMacros([])).rejects.toThrow(/maker’s app/);
    await driver.disconnect();
  });

  it('sets effects, colours of single keys and the lights of the case', async () => {
    const { driver, sim } = await open(
      new DrunkDeerSimulator({ vendorId: 0x19f5, productId: 0xfb7b, productName: 'A75 Air' }),
    );
    const { effects, brightness } = driver.getRgbEffects();
    expect(brightness.max).toBe(4);
    for (const e of effects) {
      const config = {
        effect: e.id,
        color: { r: 20, g: 180, b: 255 },
        colorful: false,
        brightness: 3,
        speed: 4,
        direction: e.controls.direction.at(-1) ?? ('right' as const),
      };
      await driver.setRgbConfig(config);
      const now = await driver.getRgbConfig();
      expect(now.effect).toBe(e.id);
      if (e.controls.color) expect(now).toMatchObject({ color: config.color, colorful: false });
      if (e.controls.speed) expect(now.speed).toBe(4);
      if (e.controls.direction.length) expect(now.direction).toBe(config.direction);
    }
    await expect(
      driver.setRgbConfig({ ...(await driver.getRgbConfig()), effect: 99 }),
    ).rejects.toThrow(ProtocolError);

    await driver.setRgbConfig({ ...(await driver.getRgbConfig()), effect: 6 });
    const [first, second] = driver.getLayout().keys.map((k) => k.light!);
    await driver.setPerKeyRgb({ [first!]: { r: 255, g: 0, b: 64 } });
    expect(sim.func[8]).toBe(0);
    const keys = await driver.getPerKeyRgb();
    expect(keys[first!]).toEqual({ r: 255, g: 0, b: 64 });
    expect(keys[second!]).toEqual({ r: 255, g: 255, b: 255 });

    const zones = await driver.getLightZones();
    expect(zones.map((z) => z.id)).toEqual(['logo', 'side']);
    await driver.setLightZones([{ id: 'side', color: { r: 1, g: 2, b: 3 } }]);
    expect((await driver.getLightZones())[1]!.color).toEqual({ r: 1, g: 2, b: 3 });
    expect((await driver.getLightZones())[0]).toEqual(zones[0]);
    await driver.disconnect();
  });

  it('sets polling rate, locks, fast mode, key response and Windows or Mac', async () => {
    const { driver } = await open();
    for (const hz of [2000, 4000, 8000, 1000]) {
      await driver.setPollingRate(hz);
      expect(await driver.getPollingRate()).toBe(hz);
    }
    await expect(driver.setPollingRate(125)).rejects.toThrow(ProtocolError);
    const settings = {
      disableWinKey: true,
      disableAltTab: true,
      disableAltF4: false,
      gameMode: true,
      keyResponseTime: 5,
      fnSwitch: 1 as const,
      pollingRateHz: 8000,
    };
    await driver.setSystemSettings(settings);
    expect(await driver.getSystemSettings()).toEqual(settings);
    expect(driver.getSettingsSchema().sleepTime).toBeUndefined();
    await expect(driver.setSystemSettings({ keyResponseTime: 8 })).rejects.toThrow(ProtocolError);
    await driver.disconnect();
  });

  it('sets actuation, Rapid Trigger and dead zones of each key', async () => {
    const { driver, sim, slot } = await open();
    const { fromStep } = travelScale(driver.travelMm);
    const dist = (mm: number) => fromStep(Math.round(mm / driver.travelMm.step));
    const before = await driver.getActuations();
    expect(before[slot(A)]).toEqual({
      actuationPoint: dist(2),
      rtDown: 0,
      rtUp: 0,
      continuous: false,
    });
    for (const [point, down, up, continuous] of [
      [0.1, 0.02, 0.3, false],
      [4, 1, 2.6, true],
      [1.26, 0.1, 0.1, false],
    ] as const) {
      const want = {
        actuationPoint: dist(point),
        rtDown: dist(down),
        rtUp: dist(up),
        continuous,
      };
      await driver.setActuations({ [slot(A)]: want });
      const now = await driver.getActuations();
      expect(now[slot(A)]).toEqual(want);
      expect(now[slot(S)]).toEqual(before[slot(S)]);
    }
    // 1.26 mm is stored as 125 steps of 0.01 mm after the first.
    expect(sim.triggers[slot(A) * 8 + 2]).toBe(125);

    await driver.setGlobalDb({ pressDeadMm: 0.2, releaseDeadMm: 0.3 });
    expect(await driver.getGlobalDb()).toMatchObject({ pressDeadMm: 0.2, releaseDeadMm: 0.3 });
    await expect(driver.setGlobalDb({ pressDeadMm: 2, releaseDeadMm: 0 })).rejects.toThrow(
      ProtocolError,
    );
    await driver.disconnect();
  });

  it('keeps finer distances of the maker’s app until they are changed', async () => {
    const { driver, sim, slot } = await open();
    // Pressing in steps of 0.001 mm (bits 3–4 on DrunkDeer), letting go in steps of 0.01 mm.
    const at = slot(A) * 8;
    sim.triggers.set([0xa0, 1, 199, 2 << 3, 104, 20, 19, 20], at);
    const k = (await driver.getActuations())[slot(A)]!;
    await driver.setActuations({ [slot(A)]: { ...k, actuationPoint: k.actuationPoint + 10 } });
    expect([...sim.triggers.subarray(at + 4, at + 8)]).toEqual([104, 20, 19, 20]);
    expect(sim.triggers[at + 3]! >> 3).toBe(2);
    await driver.disconnect();
  });

  it('notices when the keyboard keeps nothing of a write', async () => {
    const { driver, sim, slot, set } = await open();
    sim.frozen = new Set([sim.func, sim.keymap, sim.triggers, sim.macros, sim.keyColors]);
    const k = (await driver.getActuations())[slot(A)]!;
    for (const attempt of [
      () => driver.setSystemSettings({ disableWinKey: true }),
      () => set(slot(A), { kind: 'disabled' }),
      () => driver.setActuations({ [slot(A)]: { ...k, actuationPoint: 200 } }),
      () => driver.setPerKeyRgb({ [slot(A)]: { r: 1, g: 2, b: 3 } }),
    ])
      await expect(attempt()).rejects.toThrow(ReadbackMismatchError);
    await driver.disconnect();
  });

  it('blocks firmware, calibration and factory-reset commands', async () => {
    const sim = new DrunkDeerSimulator();
    const t = await sim.device.group().openInterface(sim.device.group().interfaces[0]!);
    const session = new DrunkDeerSession(t, { sleep: noSleep });
    for (const [prefix, args] of [
      [0x5f, [6, 0, 82]],
      [0x80, [1]],
      [0x81, [7]],
      [DRUNKDEER_REQ_PREFIX, [DdCmd.START_CALIBRATION, 0, 0]],
      [DRUNKDEER_REQ_PREFIX, [DdCmd.END_CALIBRATION, 0, 0]],
      [DRUNKDEER_REQ_PREFIX, [DdCmd.RESET, 0, 0]],
      [0x06, [0x0f, 0xff]],
    ] as const)
      await expect(session.sendCommand(prefix, args)).rejects.toThrow(ProtocolError);
    expect(sim.commands).toEqual([]);
    await t.close();
  });

  describe('NuPhy', () => {
    it('uses its own effects, brightness, modes and sleep time', async () => {
      const { driver, sim } = await open(new DrunkDeerSimulator(AIR60, '115'));
      const info = await driver.getDeviceInfo();
      expect(info.model).toBe('NuPhy Air60 HE');
      expect(info.fields?.[0]?.value).toBe('Gaming');
      expect(driver.getRgbEffects().brightness.max).toBe(100);
      await driver.setSystemSettings({ sleepTime: 15 });
      expect(sim.func[5]).toBe(0x80 | 15);
      await driver.setSystemSettings({ sleepTime: 0 });
      expect((await driver.getSystemSettings()).sleepTime).toBe(0);
      await expect(driver.setSystemSettings({ sleepTime: 200 })).rejects.toThrow(ProtocolError);
      expect((await driver.getLightZones()).map((z) => z.id)).toEqual(['side']);
      await driver.disconnect();
    });

    it('stores Rapid Trigger steps the other way round than DrunkDeer', async () => {
      const { driver, sim, slot } = await open(new DrunkDeerSimulator(AIR60, '115'));
      sim.triggers.set([0xa0, 1, 199, 2 << 1, 99, 20, 19, 20], slot(A) * 8);
      const k = (await driver.getActuations())[slot(A)]!;
      // 0.10 mm to press, 0.20 mm to let go.
      expect(k.rtUp).toBeGreaterThan(k.rtDown);
      await driver.disconnect();
    });

    it('follows the rules of the first firmware', async () => {
      const sim = new DrunkDeerSimulator(AIR60, '109');
      sim.profile = 1;
      const { driver, slot, set } = await open(sim);
      expect((await driver.getDeviceInfo()).fields?.[0]?.value).toBe('Windows');
      expect(driver.getSettingsSchema().sleepTime).toBeUndefined();
      const k = (await driver.getActuations())[slot(A)]!;
      await driver.setActuations({ [slot(A)]: { ...k, actuationPoint: 60 } });
      expect(sim.triggers[1024 + slot(A) * 8]).toBe(0);
      await expect(
        set(slot(A), { kind: 'macro', index: 0, mode: 'repeat', repeat: 3 }),
      ).rejects.toThrow(/once/);
      await driver.disconnect();
    });
  });
});
