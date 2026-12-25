import { describe, expect, it } from 'vitest';
import { Evidence, MemoryStateStore, ProtocolError, ReadbackMismatchError } from '@openkey/core';
import type { KeyAction, Macro } from '@openkey/core';
import { connectKeyboard, createDefaultRegistry, nuPhyU1 } from '@openkey/protocols';
import { noSleep } from '../helpers.js';

const {
  CUSTOM_EFFECT,
  Cmd,
  FIRST_SHAPE,
  NUPHY_U1_MODELS,
  NUPHY_U1_PROTOCOL_ID,
  NuPhyU1Session,
  NuPhyU1Simulator,
  VENDOR,
  hasFeature,
} = nuPhyU1;

async function open(sim = new NuPhyU1Simulator()) {
  const res = await connectKeyboard(sim.device.group(), {
    registry: createDefaultRegistry(),
    level: 'handshake',
    store: new MemoryStateStore(),
    cmdDelayMs: 0,
    sleep: noSleep,
  });
  const driver = res.driver as nuPhyU1.NuPhyU1Driver;
  const slot = (usage: number) => driver.getLayout().keys.find((k) => k.usage === usage)!.slot;
  const named = (label: string) => driver.getLayout().keys.find((k) => k.label === label)!.slot;
  const set = (key: number, action: KeyAction, layer: 'base' | 'fn' = 'base') =>
    driver.setKeymap({ layer, slots: { [key]: action }, provenance: 'device' });
  const get = async (key: number, layer: 'base' | 'fn' = 'base') =>
    (await driver.getKeymap(layer)).slots[key];
  return { sim, driver, res, slot, named, set, get };
}
const board = (productId: number, firmware?: string) =>
  new NuPhyU1Simulator({ vendorId: VENDOR, productId, productName: 'NuPhy' }, firmware);
const [A, D, S, W] = [0x04, 0x07, 0x16, 0x1a];
/** Two bytes a key; the simulated keyboard is in Windows mode, which starts at layer 4. */
const code = (sim: nuPhyU1.NuPhyU1Simulator, slot: number, layer = 4) => {
  const at = (layer * 128 + slot) * 2;
  return (sim.keymap[at]! << 8) | sim.keymap[at + 1]!;
};

describe('NuPhy keyboards with ordinary switches', () => {
  it('finds the keyboard and reads its firmware', async () => {
    const { driver, res } = await open();
    expect(res.detection.selected?.protocolId).toBe(NUPHY_U1_PROTOCOL_ID);
    const info = await driver.getDeviceInfo();
    expect(info.model).toBe('NuPhy Air75 V3');
    expect(info.firmware).toMatchObject({ version: '1.0.18.6', confidence: Evidence.OBSERVED });
    expect(info.fields?.[0]?.value).toBe('Windows');
    await driver.disconnect();
  });

  it('scrambles packets with the byte it sent, and never with 0', async () => {
    for (const byte of [0x5c, 0]) {
      const sim = new NuPhyU1Simulator();
      const frames: Uint8Array[] = [];
      const t = await sim.device.group().openInterface(sim.device.group().interfaces[0]!);
      const send = t.sendOutputReport.bind(t);
      t.sendOutputReport = (id, data) => {
        frames.push(data.slice());
        return send(id, data);
      };
      const s = new NuPhyU1Session(t, { random: () => new Uint8Array(56).fill(byte) });
      await s.handshake();
      expect(await s.firmware()).toBe('1.0.18.6');
      const key = byte || 0xaa;
      expect([...frames[1]!.subarray(0, 8)]).toEqual([
        0x55,
        0xa1,
        0,
        ((8 ^ key) + key * 3) & 0xff,
        8 ^ key,
        key,
        key,
        key,
      ]);
      await t.close();
    }
  });

  it('refuses commands that reset or flash the keyboard', async () => {
    const sim = new NuPhyU1Simulator();
    const t = await sim.device.group().openInterface(sim.device.group().interfaces[0]!);
    const s = new NuPhyU1Session(t);
    for (const cmd of [0xb4, 0xf1, 0xef, 0x81])
      await expect(s.write(cmd, 0, new Uint8Array(1))).rejects.toThrow(ProtocolError);
    expect(sim.commands).toEqual([]);
    await t.close();
  });

  it('works out key and light numbers for every model', async () => {
    for (const m of NUPHY_U1_MODELS) {
      const { driver } = await open(board(m.productId));
      const { keys } = driver.getLayout();
      expect(
        keys.filter((k) => k.slot < 0).map((k) => k.label),
        m.model,
      ).toEqual([]);
      const slots = keys.map((k) => k.slot);
      expect(new Set(slots).size, m.model).toBe(slots.length);
      const lights = keys.flatMap((k) => (k.light === null ? [] : [k.light]));
      expect(new Set(lights).size, m.model).toBe(lights.length);
      expect(lights.length, m.model).toBeGreaterThan(60);
      await driver.disconnect();
    }
  });

  it('changes keys of the active mode only', async () => {
    const { sim, slot, set, get, driver } = await open();
    const [a, w] = [slot(A), slot(W)];
    const actions: KeyAction[] = [
      { kind: 'keyboard', usage: 0x29, modifiers: 0 },
      { kind: 'keyboard', usage: 0xe4, modifiers: 0 },
      { kind: 'consumer', usage: 0xcd },
      { kind: 'mouse', action: 'back' },
      { kind: 'macro', index: 3, mode: 'once', repeat: 0 },
      { kind: 'layer', layer: 2, mode: 'momentary' },
      { kind: 'special', code: 0x7e1e, label: 'Win key lock' },
      { kind: 'tap-hold', tap: A, hold: 0xe1, ms: 180 },
      { kind: 'key-toggle', usage: W },
      { kind: 'disabled' },
      { kind: 'default' },
    ];
    for (const action of actions) {
      await set(a, action);
      expect(await get(a), action.kind).toEqual(action);
      await set(w, action, 'fn');
      expect(await get(w, 'fn'), action.kind).toEqual(action);
    }
    expect(code(sim, a)).toBe(A);
    expect([...sim.keymap.subarray(0, 1024)]).toEqual([...sim.factory.subarray(0, 1024)]);
    sim.mode = 0;
    await set(a, { kind: 'disabled' });
    expect(code(sim, a, 0)).toBe(0);
    expect(code(sim, a)).toBe(A);
    await driver.disconnect();
  });

  it('refuses what a key cannot hold', async () => {
    const { slot, set, driver } = await open();
    const a = slot(A);
    const no: KeyAction[] = [
      { kind: 'keyboard', usage: 6, modifiers: 1 },
      { kind: 'layer', layer: 1, mode: 'toggle' },
      { kind: 'macro', index: 0, mode: 'repeat', repeat: 3 },
      { kind: 'special', code: 0x7e13, label: 'Reset' },
      { kind: 'raw', bytes: [0x7e, 0x00] },
      { kind: 'raw', bytes: [0x7c, 0x00] },
      { kind: 'raw', bytes: [0x7f, 0x01] },
      { kind: 'tap-hold', tap: 4, hold: 5, ms: 2000 },
    ];
    for (const action of no) await expect(set(a, action), action.kind).rejects.toThrow();
    await driver.disconnect();
  });

  it('gives each tap-and-hold key a record and frees it again', async () => {
    const { sim, driver, set, slot } = await open();
    const keys = driver.getLayout().keys.filter((k) => k.usage >= 4 && k.usage <= 0x27);
    const tap = (k: { usage: number }): KeyAction => ({
      kind: 'tap-hold',
      tap: k.usage,
      hold: 0xe0,
      ms: 200,
    });
    const slots = Object.fromEntries(keys.slice(0, 32).map((k) => [k.slot, tap(k)]));
    await driver.setKeymap({ layer: 'base', slots, provenance: 'device' });
    expect(new Set(keys.slice(0, 32).map((k) => code(sim, k.slot))).size).toBe(32);
    await expect(set(keys[33]!.slot, tap(keys[33]!))).rejects.toThrow('in use');
    await set(slot(A), { kind: 'default' });
    await set(keys[33]!.slot, tap(keys[33]!));
    // Record: A on one tap and on two, left Ctrl held, 200 ms; high bytes first.
    const id = (code(sim, keys[33]!.slot) & 0x3f) * 8 + 256;
    const u = keys[33]!.usage;
    expect([...sim.tapHold.subarray(id, id + 8)]).toEqual([0, u, 0, u, 0, 0xe0, 0, 200]);
    await driver.disconnect();
  });

  it('pairs two keys and lets them go again', async () => {
    const { sim, driver, slot, set, get } = await open();
    for (const mode of ['last-input', 'neutral', 'key-a', 'key-b'] as const) {
      await driver.setSocdPair(A, D, mode);
      expect(await driver.getSocdPairs()).toEqual([{ a: A, b: D, mode }]);
    }
    await driver.setSocdPair(W, S, 'last-input');
    expect(await driver.getSocdPairs()).toHaveLength(2);
    expect(await get(slot(A))).toMatchObject({ kind: 'raw', label: 'Key pair A + D' });
    // One key of a pair gets another job: its partner is an ordinary key again.
    await set(slot(A), { kind: 'disabled' });
    expect(code(sim, slot(D))).toBe(D);
    await driver.setSocdPair(W, S, 'off');
    expect(await driver.getSocdPairs()).toEqual([]);
    expect([code(sim, slot(W)), code(sim, slot(S))]).toEqual([W, S]);
    await driver.disconnect();
  });

  it('remaps the knob', async () => {
    const { named, set, get, driver } = await open();
    expect(driver.getCapabilities().encoder.write).toBe(true);
    for (const part of ['↺', '●', '↻']) {
      await set(named(part), { kind: 'mouse', action: 'wheel-up' });
      expect(await get(named(part))).toEqual({ kind: 'mouse', action: 'wheel-up' });
    }
    await driver.disconnect();
  });

  it('keeps macros with keys, mouse buttons and waits', async () => {
    const { sim, driver } = await open();
    const macros: Macro[] = [
      {
        index: 0,
        name: 'Copy',
        events: [
          { type: 'key', usage: 0xe0, down: true },
          { type: 'delay', ms: 300 },
          { type: 'key', usage: 6, down: true },
          { type: 'delay', ms: 10 },
          { type: 'key', usage: 6, down: false },
          { type: 'delay', ms: 10 },
          { type: 'key', usage: 0xe0, down: false },
          { type: 'delay', ms: 10 },
        ],
      },
      {
        index: 31,
        events: [
          { type: 'mouse', button: 'right', down: true },
          { type: 'delay', ms: 50 },
          { type: 'mouse', button: 'right', down: false },
          { type: 'delay', ms: 10 },
        ],
      },
    ];
    await driver.setMacros(macros);
    expect(await driver.getMacros()).toEqual(macros);
    expect([...sim.macros.subarray(2048 + 64, 2048 + 68)]).toEqual([300 & 0xff, 1, 0x40, 0xe0]);
    await driver.setMacros([]);
    expect(await driver.getMacros()).toEqual([]);
    await driver.disconnect();
  });

  it('sets every effect, the drawn shapes among them', async () => {
    const { sim, driver } = await open();
    const before = await driver.getRgbConfig();
    expect(before).toMatchObject({ effect: 6, brightness: 50, speed: 2, colorful: true });
    for (const e of driver.getRgbEffects().effects) {
      const config = {
        effect: e.id,
        brightness: 80,
        speed: 1,
        direction: e.controls.direction[1] ?? ('right' as const),
        colorful: false,
        color: { r: 1, g: 2, b: 3 },
      };
      await driver.setRgbConfig(config);
      const now = await driver.getRgbConfig();
      expect(now.effect).toBe(e.id);
      if (e.controls.speed) expect(now.speed).toBe(1);
      if (e.controls.color) expect(now.color).toEqual(config.color);
      if (e.controls.direction.length) expect(now.direction).toBe(config.direction);
    }
    await driver.setRgbConfig({ ...before, effect: FIRST_SHAPE + 3 });
    expect([sim.light[1]![0], sim.light[1]![17]]).toEqual([22, 3]);
    // Mac mode keeps its own lighting.
    expect(sim.light[0]![0]).toBe(6);
    await driver.disconnect();
  });

  it('colours single keys and the side light', async () => {
    const { sim, driver } = await open();
    const [first, second] = driver.getLayout().keys.map((k) => k.light!) as [number, number];
    await driver.setPerKeyRgb({ [first]: { r: 9, g: 8, b: 7 }, [second]: { r: 1, g: 2, b: 3 } });
    expect(sim.light[1]![0]).toBe(CUSTOM_EFFECT);
    const colors = await driver.getPerKeyRgb();
    expect([colors[first], colors[second]]).toEqual([
      { r: 9, g: 8, b: 7 },
      { r: 1, g: 2, b: 3 },
    ]);
    await driver.setLightZones([{ id: 'side', color: { r: 5, g: 6, b: 7 } }]);
    expect((await driver.getLightZones())[0]?.color).toEqual({ r: 5, g: 6, b: 7 });
    expect(sim.light[1]![12]).toBe(0);
    await driver.disconnect();
  });

  it('offers what the model and its firmware have', async () => {
    const old = await open(board(0x1026, '4.0.1.5'));
    expect(old.driver.getCapabilities().perKeyRgb.write).toBe(false);
    expect(old.driver.getKeyActionKinds()).not.toContain('tap-hold');
    expect(old.driver.getRgbEffects().effects).toHaveLength(20);
    const halo = await open(board(0x102c, '1.0.6.6'));
    const effects = halo.driver.getRgbEffects().effects.map((e) => [e.id, e.name]);
    expect(effects.at(-1)).toEqual([19, 'Diagonal']);
    const node = await open(board(0x1030, '1.0.8.6'));
    expect(node.driver.getCapabilities().lightZones.write).toBe(false);
    expect(hasFeature({ from: '1.0.1.5', until: '0.0.10.6' }, '0.0.9.6')).toBe(true);
    expect(hasFeature({ from: '1.0.1.5', until: '0.0.10.6' }, '1.0.0.9')).toBe(false);
    for (const { driver } of [old, halo, node]) await driver.disconnect();
  });

  it('keeps settings, and never lets deep sleep come before sleep', async () => {
    const { sim, driver } = await open();
    const s = {
      keyResponseTime: 3,
      disableWinKey: true,
      disableAltF4: false,
      disableAltTab: true,
      sleepTime: 60,
    };
    await driver.setSystemSettings(s);
    expect(await driver.getSystemSettings()).toEqual(s);
    expect([...sim.sleep]).toEqual([1, 60, 60, 0]);
    await driver.setSystemSettings({ sleepTime: 0 });
    expect(await driver.getSystemSettings()).toEqual({ ...s, sleepTime: 0 });
    expect([...sim.func[0]!]).toEqual([2, 0, 0, 0]);
    await expect(driver.setSystemSettings({ keyResponseTime: 9 })).rejects.toThrow(ProtocolError);
    await driver.disconnect();
  });

  it('says so when the keyboard does not keep a change', async () => {
    const { sim, driver, set, slot } = await open();
    sim.frozen = new Set([sim.keymap, sim.light[1]!, sim.colors, sim.func[1]!, sim.macros]);
    await expect(set(slot(A), { kind: 'disabled' })).rejects.toThrow(ReadbackMismatchError);
    await expect(
      driver.setRgbConfig({ ...(await driver.getRgbConfig()), effect: 3 }),
    ).rejects.toThrow(ReadbackMismatchError);
    await expect(driver.setSystemSettings({ disableWinKey: true })).rejects.toThrow(
      ReadbackMismatchError,
    );
    await driver.disconnect();
  });

  it('agrees on a new key before each change, in case another program took over', async () => {
    const { sim, set, get, slot, driver } = await open();
    sim.key = 0x33;
    await set(slot(A), { kind: 'disabled' });
    expect(await get(slot(A))).toEqual({ kind: 'disabled' });
    expect(sim.commands.filter((c) => c === Cmd.SECRET_KEY).length).toBeGreaterThan(2);
    await driver.disconnect();
  });
});
