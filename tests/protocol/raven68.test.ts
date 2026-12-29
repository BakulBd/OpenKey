import { describe, expect, it } from 'vitest';
import {
  Evidence,
  MemoryStateStore,
  ProtocolError,
  ReadbackMismatchError,
  travelScale,
} from '@openkey/core';
import type { KeyAction, Macro } from '@openkey/core';
import { connectKeyboard, ProtocolRegistry } from '@openkey/protocols';
import {
  banks,
  CLOSE,
  OPEN,
  MODELS,
  Raven68Session,
  Raven68Simulator,
  raven68Protocol,
} from '../../packages/protocols/src/families/raven68/index.js';
import type { Raven68Driver } from '../../packages/protocols/src/families/raven68/index.js';

async function open(sim = new Raven68Simulator()) {
  const result = await connectKeyboard(sim.device.group(), {
    registry: new ProtocolRegistry().register(raven68Protocol),
    level: 'handshake',
    store: new MemoryStateStore(),
    cmdDelayMs: 0,
  });
  const d = result.driver as Raven68Driver;
  const set = (slot: number, a: KeyAction) =>
    d.setKeymap({ layer: 'base', provenance: 'device', slots: { [slot]: a } });
  return { sim, d, set };
}

describe('Raven68 USB', () => {
  it('checks firmware and factory keys before enabling edits', async () => {
    const { sim, d } = await open();
    expect(d.getLayout().keys).toHaveLength(68);
    expect(d.getCapabilities().keymap.confidence).toBe(Evidence.INFERRED);
    expect([...sim.sent[1]!.slice(0, 8)]).toEqual([85, 3, 0, 35, 35, 0, 0, 0]);
    expect(sim.sent.every((p) => [1, 2, 3, 7].includes(p[1]!))).toBe(true);
    const bad = new Raven68Simulator();
    bad.corrupt.add(3);
    await expect(open(bad)).rejects.toThrow();
    const wrong = new Raven68Simulator();
    wrong.memory.get('factory')!.fill(255, 0, 3);
    await expect(open(wrong)).rejects.toThrow();
    const other = new Raven68Simulator();
    other.memory.get('firmware')![0] = 0;
    await expect(open(other)).rejects.toThrow();
  });

  it('finds every key of a real Raven68 HE factory table', async () => {
    // The order recorded from a real keyboard (openraven): 72 places, three empty, one for a key it has not got.
    const FN = -1;
    // prettier-ignore
    const places = [
      20, 8, 28, 45, 76, 25, 55, FN, 0, 4, 7, 10, 18, 49, 6, 54, 135, 79,
      29, 21, 11, 19, 75, 27, 14, 229, 78, 30, 33, 36, 39, 53, 5, 230, 228, 0,
      225, 32, 23, 12, 42, 224, 13, 15, 40, 41, 31, 34, 37, 46, 226, 16, 56, 80,
      57, 22, 9, 24, 47, 0, 17, 51, 82, 43, 26, 35, 38, 48, 227, 44, 52, 81,
    ];
    const sim = new Raven68Simulator();
    const factory = sim.memory.get('factory')!.fill(255);
    places.forEach((usage, slot) => {
      const mod = usage >= 0xe0;
      const key =
        usage === FN ? [240, 255, 1] : [16, mod ? 1 << (usage - 0xe0) : 0, mod ? 0 : usage];
      factory.set(key, slot * 3);
    });
    const { d } = await open(sim);
    const { keys, width, height } = d.getLayout();
    expect([keys.length, width, height]).toEqual([68, 16, 5]);
    expect(keys.map((k) => k.label).slice(0, 2)).toEqual(['Esc', '1']);
    expect(keys.find((k) => k.usage === 0)?.slot).toBe(7);
    expect(keys.every((k) => k.usage === Math.max(0, places[k.slot]!))).toBe(true);
    expect(keys.some((k) => k.slot === places.indexOf(135))).toBe(false);
  });

  it.each(MODELS)('opens the $name with its own picture', async (model) => {
    const { d } = await open(new Raven68Simulator(model));
    const { keys, width } = d.getLayout();
    expect((await d.getDeviceInfo()).model).toBe(model.name);
    for (let y = 0; y < 5; y++) {
      const last = keys.filter((k) => k.y === y).at(-1)!;
      expect(last.x + last.w).toBe(width);
    }
  });

  it.each([OPEN, 3])('rejects a probe with no reply to command %i', async (cmd) => {
    const sim = new Raven68Simulator();
    sim.silent.add(cmd);
    await expect(open(sim)).rejects.toThrow();
    expect(sim.sent.some((frame) => frame[1] === cmd)).toBe(true);
  });

  it('requires matching reports when sizes are known', () => {
    const group = new Raven68Simulator().device.group();
    const port = group.interfaces[0]!;
    port.collections[0]!.inputReports = [];
    expect(raven68Protocol.match(group).applicable).toBe(false);
    port.sizesKnown = false;
    expect(raven68Protocol.match(group).applicable).toBe(true);
  });

  it('retries corrupt replies and preserves the first error if close times out', async () => {
    const sim = new Raven68Simulator();
    const g = sim.device.group();
    const s = new Raven68Session(await g.openInterface(g.interfaces[0]!), 0, 10);
    sim.corrupt.add(5);
    await expect(s.read('settings')).rejects.toBeInstanceOf(ProtocolError);
    sim.corrupt.clear();
    expect(await s.read('settings')).toHaveLength(32);
    sim.corrupt.add(5);
    sim.silent.add(CLOSE);
    await expect(s.read('settings')).rejects.toBeInstanceOf(ProtocolError);
    const count = sim.sent.length;
    sim.silent.clear();
    sim.corrupt.clear();
    await expect(s.read('settings')).rejects.toThrow('Reconnect');
    expect(sim.sent).toHaveLength(count);
  });

  it('blocks invalid commands, offsets, overflows and ambiguous retries', async () => {
    const sim = new Raven68Simulator();
    const g = sim.device.group();
    const s = new Raven68Session(await g.openInterface(g.interfaces[0]!), 0, 10);
    const allowed = [OPEN, CLOSE, ...Object.values(banks).flatMap(([get, set]) => [get, set])];
    for (const cmd of [0xa8, 0xa9, 0xee]) {
      expect(allowed).not.toContain(cmd);
      await expect(s.read(cmd as never)).rejects.toThrow();
      await expect(s['packet'](cmd)).rejects.toBeInstanceOf(ProtocolError);
      await expect(s['packet'](cmd, 0, 1, Uint8Array.of(1))).rejects.toBeInstanceOf(ProtocolError);
    }
    await expect(s['packet'](0xa3, 1007, 2, new Uint8Array(2))).rejects.toThrow();
    await expect(s['packet'](7, 1024, 1)).rejects.toBeInstanceOf(ProtocolError);
    await expect(s['packet'](8, 2048, 1)).rejects.toBeInstanceOf(ProtocolError);
    await expect(s['packet'](9, 2048, 1, Uint8Array.of(1))).rejects.toBeInstanceOf(ProtocolError);
    await expect(s['packet'](8, 0.5, 1)).rejects.toBeInstanceOf(ProtocolError);
    await expect(s['packet'](8, 0, 1.5)).rejects.toBeInstanceOf(ProtocolError);
    const big = new Uint8Array(1009);
    await expect(s.commit('dynamic', big, big)).rejects.toThrow();
    await expect(s.read('dynamic', 1)).rejects.toThrow();
    expect(sim.sent).toHaveLength(0);
    sim.silent.add(5);
    await expect(s.read('settings')).rejects.toThrow();
    sim.silent.clear();
    await expect(s.read('settings')).rejects.toThrow();
    expect(sim.sent.filter((p) => p[1] === 5)).toHaveLength(1);
    expect(await s.read('colors')).toHaveLength(384);
  });

  it('uses matrix addresses even when the factory table has gaps', async () => {
    const sim = new Raven68Simulator();
    for (const bank of ['factory', 'keys'] as const) {
      const b = sim.memory.get(bank)!;
      b.copyWithin(9, 3, 204);
      b.set([16, 0, 0, 0, 0, 0], 3);
    }
    const { d, set } = await open(sim);
    expect(d.getLayout().keys.find((k) => k.usage === 5)?.slot).toBe(3);
    expect((await d.getKeymap()).slots[1]).toBeUndefined();
    await set(68, { kind: 'disabled' });
    expect((await d.getKeymap()).slots[68]).toEqual({ kind: 'disabled' });
    await expect(set(1, { kind: 'disabled' })).rejects.toThrow();
    await expect(set(69, { kind: 'disabled' })).rejects.toThrow();
    await d.setSocdPair(4, 82, 'key-a');
    expect(await d.getSocdPairs()).toEqual([{ a: 4, b: 82, mode: 'key-a' }]);
    const color = { r: 1, g: 2, b: 3 };
    await d.setPerKeyRgb({ 69: color });
    expect((await d.getPerKeyRgb())[69]).toEqual(color);
    await expect(d.setPerKeyRgb({ 1: color })).rejects.toThrow();
    const values = await d.getActuations();
    expect(values).toHaveLength(128);
    for (const [slot, value] of values.entries()) {
      const present = d.getLayout().keys.some((k) => k.slot === slot);
      expect(value.locked).toBe(present ? undefined : true);
    }
    const v = values[3]!;
    await d.setActuations({ 69: v });
    expect((await d.getActuations())[69]).toEqual(v);
    await expect(d.setActuations({ 2: v })).rejects.toThrow();
  });

  it('round trips all extra layers and restores safe factory functions only', async () => {
    const { sim, d, set } = await open();
    const factory = sim.memory.get('factory')!;
    factory.set([240, 46, 0], 512);
    const states = await d.getFnLayers();
    expect(states.map((s) => s.layer)).toEqual(['fn', 'layer2', 'layer3']);
    const actions: KeyAction[] = [
      { kind: 'consumer', usage: 0x123 },
      { kind: 'layer', layer: 3, mode: 'momentary' },
      { kind: 'disabled' },
    ];
    for (const [i, state] of states.entries()) state.slots[0] = actions[i]!;
    await d.setFnLayers(states);
    expect((await d.getFnLayers()).map((s) => s.slots[0])).toEqual(actions);
    const fn = states[0]!;
    fn.slots[0] = { kind: 'default' };
    const start = sim.sent.length;
    await d.setFnLayers([fn]);
    expect(sim.sent.slice(start).filter((p) => p[1] === 7)).toHaveLength(7);
    expect((await d.getKeymap('fn')).slots[0]).toEqual({ kind: 'default' });
    expect([...sim.memory.get('keys')!.slice(512, 515)]).toEqual([240, 46, 0]);
    for (const code of [8, 254]) {
      factory.set([240, code, 0], 512);
      await expect(d.setFnLayers([fn])).rejects.toThrow();
    }
    await set(0, { kind: 'disabled' });
    await set(0, { kind: 'default' });
    expect((await d.getKeymap()).slots[0]).toEqual({ kind: 'default' });
  });

  it('reads and writes disabled padding in one-action DKS records', async () => {
    const { sim, d, set } = await open();
    const blank = [16, 0, 0, 0, 0];
    const record = [3, 30, 20, 10, 16, 0, 8, 1, 0, ...blank, ...blank, ...blank];
    const bank = sim.memory.get('dynamic')!;
    bank.set(record);
    sim.memory.get('keys')!.set([0x90, 0, 4]);
    const action: KeyAction = {
      kind: 'dynamic',
      depths: [0.3, 3, 2, 1],
      keys: [{ usage: 8, stages: ['tap', 'none', 'none', 'none'] }],
    };
    expect((await d.getKeymap()).slots[0]).toEqual(action);
    bank[9] = 0;
    expect((await d.getKeymap()).slots[0]).toEqual(action);
    await set(1, { ...action, depths: [0.1 + 0.2, 3, 2, 1] });
    expect([...bank.slice(24, 48)]).toEqual(record);
  });

  it('allocates across layers and preserves Fn and unused bytes', async () => {
    const { sim, d, set } = await open();
    sim.memory.get('keys')!.set([0x90, 0, 4], 1536);
    const actions: KeyAction[] = [
      { kind: 'keyboard', usage: 10, modifiers: 2 },
      { kind: 'tap-hold', ms: 200, tap: 7, hold: 224 },
      { kind: 'key-toggle', usage: 9 },
      {
        kind: 'dynamic',
        depths: [1, 3, 2, 1],
        keys: [{ usage: 8, stages: ['hold', 'hold', 'none', 'tap'] }],
      },
    ];
    for (const [i, action] of actions.entries()) {
      await set(i, action);
      expect((await d.getKeymap()).slots[i]).toEqual(action);
    }
    expect([...sim.memory.get('keys')!.slice(9, 12)]).toEqual([0x90, 1, 7]);
    const writes = sim.sent.filter((p) => p[1] === 0xa3);
    expect(writes).toHaveLength(18);
    expect([...writes[17]!.slice(0, 8)]).toEqual([85, 163, 0, 243, 56, 184, 3, 0]);
    await expect(set(67, { kind: 'disabled' })).rejects.toThrow();
    await expect(set(0, { kind: 'raw', bytes: [240, 8, 0] })).rejects.toThrow();
    await d.setSocdPair(4, 7, 'key-b');
    expect(await d.getSocdPairs()).toEqual([{ a: 4, b: 7, mode: 'key-b' }]);
    await d.setSocdPair(4, 7, 'off');
    expect(await d.getSocdPairs()).toEqual([]);
    await d.setSocdPair(4, 7, 'deeper');
    expect(d.socdModes).toEqual(['last-input', 'key-a', 'key-b']);
    expect(await d.getSocdPairs()).toEqual([]);
    const { slots } = await d.getKeymap();
    expect(slots[0]).toMatchObject({ kind: 'raw', label: 'Deeper key wins' });
    expect(slots[3]).toMatchObject({ kind: 'raw', label: 'Deeper key wins' });
    const keys = sim.memory.get('keys')!;
    keys.set([0x94, 0, 67], 0);
    keys.set([0x94, 1, 0], 67 * 3);
    expect(await d.getSocdPairs()).toEqual([]);
  });

  it('keeps precision and switch bits and limits travel', async () => {
    const { sim, d } = await open();
    const b = sim.memory.get('travel')!;
    b.set([179, 16, 69, 222, 0, 14, 0, 12]);
    const scale = travelScale(d.travelMm);
    const v = {
      actuationPoint: scale.fromStep(143),
      continuous: true,
      rtDown: 1,
      rtUp: scale.fromStep(100),
    };
    await d.setActuations({ 0: v });
    expect([...b.slice(0, 8)]).toEqual([179, 18, 142, 222, 0, 14, 99, 12]);
    expect((await d.getActuations())[0]).toEqual(v);
    await expect(d.setActuations({ 0: { ...v, rtUp: 255 } })).rejects.toThrow();
  });

  it('reads out-of-order vendor macros and allows clearing unbalanced keys', async () => {
    const { sim, d } = await open();
    const bank = sim.memory.get('macros')!;
    bank.fill(255, 64);
    bank.set([72, 0, 64, 0, 0, 0, 255, 255]);
    bank.fill(0, 8, 20);
    bank[8] = 76;
    bank.set([0, 0, 66, 4, 0, 0, 130, 4, 0, 0, 194, 5], 64);
    const macros = await d.getMacros();
    expect(macros.map((m) => m.index)).toEqual([0, 1]);
    expect(macros[0]?.events).toEqual([{ type: 'key', usage: 5, down: true }]);
    await d.setMacros([]);
    expect(await d.getMacros()).toEqual([]);
  });

  it('protects malformed macro banks from replacement', async () => {
    const { sim, d } = await open();
    const bank = sim.memory.get('macros')!;
    for (const [pointer, flags, value] of [
      [65, 194, 4],
      [64, 195, 4],
      [64, 193, 3],
      [64, 66, 4],
    ] as const) {
      bank.fill(0);
      bank[0] = pointer;
      bank.set([0, 0, flags, value], 64);
      expect(await d.getMacros()).toEqual([]);
      await expect(d.setMacros([])).rejects.toThrow();
    }
    expect(sim.sent.some((p) => p[1] === 13)).toBe(false);
  });

  it('clamps RGB readings and preserves unused controls', async () => {
    const { sim, d } = await open();
    const settings = sim.memory.get('settings')!;
    settings.set([1, 210, 8], 8);
    const cfg = await d.getRgbConfig();
    expect(cfg).toMatchObject({ brightness: 100, speed: 0 });
    await d.setRgbConfig({ ...cfg, effect: 255, brightness: 210, speed: -4 });
    expect([...settings.slice(8, 11)]).toEqual([255, 210, 8]);
    await expect(d.setRgbConfig({ ...cfg, speed: -4 })).rejects.toThrow();
  });

  it('preserves reserved macro bytes and reads back settings and colours', async () => {
    const { sim, d } = await open();
    const m: Macro = {
      index: 9,
      events: [
        { type: 'key', usage: 225, down: true },
        { type: 'delay', ms: 300 },
        { type: 'key', usage: 225, down: false },
      ],
    };
    const b = sim.memory.get('macros')!;
    b[30] = 77;
    await d.setMacros([m]);
    expect(await d.getMacros()).toEqual([m]);
    expect(b[30]).toBe(77);
    expect([...b.slice(64, 72)]).toEqual([44, 1, 65, 2, 0, 0, 129, 2]);
    sim.memory.get('settings')![11] = 89;
    const rgb = { ...(await d.getRgbConfig()), effect: 128, brightness: 76, speed: 1 };
    await d.setRgbConfig(rgb);
    expect(await d.getRgbConfig()).toEqual(rgb);
    await d.setPollingRate(8000);
    expect(await d.getPollingRate()).toBe(8000);
    expect(sim.memory.get('settings')![11]).toBe(89);
    await d.setPerKeyRgb({ 2: { r: 1, g: 2, b: 3 } });
    expect((await d.getPerKeyRgb())[2]).toEqual({ r: 1, g: 2, b: 3 });
    sim.frozen.add(6);
    await expect(d.setPollingRate(2000)).rejects.toBeInstanceOf(ReadbackMismatchError);
  });
});
