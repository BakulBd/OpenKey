import { describe, expect, it } from 'vitest';
import {
  Evidence,
  MemoryStateStore,
  ProtocolError,
  ReadbackMismatchError,
  TimeoutError,
} from '@openkey/core';
import type { KeyAction, Macro } from '@openkey/core';
import { connectKeyboard, ProtocolRegistry } from '@openkey/protocols';
import {
  boards,
  mchoseProtocol,
  MchoseDriver,
  MchoseSession,
  MchoseSimulator,
  sum,
} from '../../packages/protocols/src/families/mchose/index.js';

const registry = new ProtocolRegistry().register(mchoseProtocol);
async function open(sim: MchoseSimulator) {
  const result = await connectKeyboard(sim.device.group(), {
    registry,
    level: 'handshake',
    store: new MemoryStateStore(),
  });
  expect(result.driver).toBeInstanceOf(MchoseDriver);
  return result.driver as MchoseDriver;
}

describe('MCHOSE USB', () => {
  it.each(boards)('identifies $model with reads only', async (board) => {
    const sim = new MchoseSimulator(board);
    const driver = await open(sim);
    expect(driver.getLayout().keys).toHaveLength(board.productId === 0x300d ? 90 : 68);
    expect([...sim.traffic[0]!]).toEqual([85, 3, 0, 56, 56, 0, 0, 0, ...Array(56).fill(0)]);
    expect([...sim.traffic[3]!.slice(0, 8)]).toEqual([85, 7, 0, 168, 56, 112, 0, 0]);
    expect(
      sim.traffic.every((q) => [3, 4, 5, 7, 8, 10, 12, 160, 162, 164, 166, 241].includes(q[1]!)),
    ).toBe(true);
    for (const c of Object.values(driver.getCapabilities()))
      if (c.write) expect(c.confidence).toBe(Evidence.INFERRED);
    await driver.disconnect();
  });

  it.each([22, 31])('accepts V2 info without a controller in %i bytes', async (length) => {
    const sim = new MchoseSimulator(boards[1]!);
    sim.memory.get('info')!.fill(0, 22);
    sim.corrupt = (b) => {
      if (b[1] === 3) {
        b[4] = length;
        b[3] = sum(b);
      }
      return b;
    };
    const d = await open(sim);
    expect(d.getLayout().name).toBe('Ace 68 V2 III');
    await d.disconnect();
  });

  it('rejects an unexpected controller', async () => {
    const sim = new MchoseSimulator(boards[1]!);
    sim.memory.get('info')![22] = 88;
    await expect(open(sim)).rejects.toThrow();
  });

  it('rejects a different interface, product, checksum, matrix or mode', async () => {
    const sim = new MchoseSimulator();
    const g = sim.device.group();
    expect(mchoseProtocol.match({ ...g, interfaces: [] }).applicable).toBe(false);
    expect(
      mchoseProtocol.match({ ...g, identity: { ...g.identity, productId: 0 } }).applicable,
    ).toBe(false);
    sim.corrupt = (b) => {
      b[3] = b[3]! ^ 1;
      return b;
    };
    const report = await registry.detect(g, { level: 'handshake' });
    expect(report.candidates[0]?.probe?.status).toBe('fail');
    sim.corrupt = undefined;
    sim.memory.get('original')!.fill(0);
    await expect(open(sim)).rejects.toThrow();
    const bad = new MchoseSimulator();
    // Bit 0 only means that Fn was held during a save (seen on a real Jet 75 II); 8 is another profile.
    bad.memory.get('config')![1] = 1;
    await (await open(bad)).disconnect();
    bad.memory.get('config')![1] = 8;
    await expect(open(bad)).rejects.toThrow();
  });

  it.each(boards)(
    'opens the $model when its factory table has more than its keys',
    async (board) => {
      const sim = new MchoseSimulator(board);
      const factory = sim.memory.get('original')!;
      const free = Array.from({ length: 128 }, (_, slot) => slot).filter((slot) =>
        factory.subarray(slot * 3, slot * 3 + 3).every((v) => !v),
      );
      // A second Esc behind the real one, a key only a sister model has, an empty place and a filler as on other boards of this kind.
      const extra = [
        [16, 0, 135],
        [16, 0, 41],
        [255, 255, 255],
        [16, 0, 0],
      ];
      extra.forEach((entry, i) => factory.set(entry, free.at(-1 - i)! * 3));
      const d = await open(sim);
      const slots = d.getLayout().keys.map((k) => k.slot);
      expect(slots).toHaveLength(board.productId === 0x300d ? 90 : 68);
      expect(slots.some((slot) => free.includes(slot))).toBe(false);
    },
  );

  it('blocks unlisted commands and never reuses a timed-out request', async () => {
    const sim = new MchoseSimulator();
    const g = sim.device.group();
    const io = await g.openInterface(g.interfaces[0]!);
    const s = new MchoseSession(io, 20);
    await expect(s.read(255 as never)).rejects.toThrow(ProtocolError);
    await expect(s.save('original', 0, new Uint8Array(512), new Uint8Array(512))).rejects.toThrow();
    expect(sim.traffic).toHaveLength(0);
    sim.silent.add(3);
    await expect(s.read('info')).rejects.toThrow(TimeoutError);
    sim.silent.clear();
    await expect(s.read('info')).rejects.toThrow(ProtocolError);
    expect(sim.traffic).toHaveLength(1);
    await io.close();
  });

  it('keeps other features when colours time out', async () => {
    const sim = new MchoseSimulator();
    sim.silent.add(10);
    const d = await open(sim);
    expect(d.getCapabilities().perKeyRgb.write).toBe(false);
    expect(await d.getPollingRate()).toBe(8000);
  });

  it('checks settings, lighting, names and active profile against device memory', async () => {
    const sim = new MchoseSimulator();
    const config = sim.memory.get('config')!;
    config[4] = 161;
    config[13] = 99;
    const d = await open(sim);
    await d.setPollingRate(4000);
    expect(config[4]).toBe(162);
    await d.setSystemSettings({ disableAltTab: true, disableWinKey: true });
    expect(await d.getWinLock()).toBe(true);
    await d.setRgbConfig({ ...(await d.getRgbConfig()), brightness: 33, speed: 3 });
    expect(config[13]).toBe(99);
    expect((await d.getRgbConfig()).brightness).toBe(33);
    const color = { r: 3, g: 5, b: 8 };
    await d.setPerKeyRgb({ 81: color });
    expect((await d.getPerKeyRgb())[81]).toEqual(color);
    await d.setProfileName(1, 'Work');
    expect((await d.getProfileNames())[1]).toBe('Work');
    await d.setProfile(1);
    expect((await d.getProfiles()).active).toBe(1);
    await expect(d.setProfile(3)).rejects.toThrow();
    await expect(d.setPollingRate(125)).rejects.toThrow();
    sim.frozen.add(6);
    await expect(d.setPollingRate(1000)).rejects.toThrow(ReadbackMismatchError);
  });

  it.each([0, 255])('ignores stale frames after name terminator %i', async (end) => {
    const sim = new MchoseSimulator();
    const b = sim.memory.get('names')!;
    b[b.indexOf(255)] = end;
    b[56] = 123;
    const d = await open(sim);
    expect((await d.getProfileNames())[0]).toBe('One');
    await d.setProfileName(0, 'A');
    expect(b[56]).toBe(123);
    b[0] = 123;
    await expect(d.getProfileNames()).rejects.toThrow(ProtocolError);
    await d.disconnect();
  });

  it('isolates malformed names at connect', async () => {
    const sim = new MchoseSimulator();
    sim.memory.get('names')![0] = 254;
    const d = await open(sim);
    expect(() => d.getProfileNames()).toThrow(ProtocolError);
    expect(await d.getPollingRate()).toBe(8000);
    await d.disconnect();
  });

  it('keeps switch, priority, precision and reserved bits', async () => {
    const sim = new MchoseSimulator();
    const b = sim.memory.get('travel')!;
    b.set([163, 34, 149, 168, 9, 0, 9, 0]);
    const d = await open(sim);
    await d.setActuations({ 0: { actuationPoint: 225, rtDown: 15, rtUp: 30, continuous: false } });
    await d.setGlobalDb({ pressDeadMm: 0.1, releaseDeadMm: 0.2 });
    expect([...b.slice(0, 8)]).toEqual([163, 34, 43, 169, 39, 20, 39, 40]);
    expect((await d.getActuations())[0]?.rtDown).toBe(15);
    await d.setKeyTravel(0, { mode: 1, downMm: 0.015, pressDeadMm: 0.3 });
    expect(await d.getKeyTravel(0)).toMatchObject({ mode: 1, downMm: 0.015, pressDeadMm: 0.3 });
    expect((await d.getGlobalDb()).pressDeadMm).toBe(0.1);
    await expect(d.setGlobalDb({ pressDeadMm: 1, releaseDeadMm: 0 })).rejects.toThrow();
  });

  it('restores the Mix function key and keeps arrows one unit wide', async () => {
    const sim = new MchoseSimulator(boards[2]!);
    const d = await open(sim);
    const arrows = d.getLayout().keys.filter((k) => [79, 80, 81, 82].includes(k.usage));
    expect(arrows.map((k) => k.w)).toEqual([1, 1, 1, 1]);
    const set = (action: KeyAction) =>
      d.setKeymap({ layer: 'base', provenance: 'device', slots: { 92: action } });
    const bytes = sim.memory.get('map')!.subarray(276, 279);
    await set({ kind: 'disabled' });
    expect([...bytes]).toEqual([16, 0, 0]);
    await set({ kind: 'default' });
    expect([...bytes]).toEqual([240, 0, 0]);
    expect((await d.getKeymap()).slots[92]).toEqual({ kind: 'default' });
    await d.disconnect();
  });

  it('refuses a factory reset shortcut on Fn', async () => {
    const sim = new MchoseSimulator();
    sim.memory.get('original')!.set([240, 8, 0], 512 + 81 * 3);
    const d = await open(sim);
    await expect(
      d.setKeymap({ layer: 'fn', provenance: 'device', slots: { 81: { kind: 'default' } } }),
    ).rejects.toThrow(ProtocolError);
    expect(sim.traffic.some((q) => q[1] === 9)).toBe(false);
    await d.disconnect();
  });

  it('round trips modifier usages through the mask byte', async () => {
    const sim = new MchoseSimulator();
    const d = await open(sim);
    const set = (usage: number, modifiers = 0) =>
      d.setKeymap({
        layer: 'base',
        provenance: 'device',
        slots: { 81: { kind: 'keyboard', usage, modifiers } },
      });
    const bytes = sim.memory.get('map')!.subarray(243, 246);
    await set(224);
    expect([...bytes]).toEqual([16, 1, 0]);
    expect((await d.getKeymap()).slots[81]).toEqual({ kind: 'keyboard', usage: 224, modifiers: 0 });
    await set(231, 1);
    expect([...bytes]).toEqual([16, 129, 0]);
    await expect(set(0)).rejects.toThrow(ProtocolError);
    await d.disconnect();
  });

  it('round trips four layers and shared records', async () => {
    const d = await open(new MchoseSimulator());
    const actions: KeyAction[] = [
      { kind: 'keyboard', usage: 7, modifiers: 1 },
      { kind: 'tap-hold', tap: 4, hold: 224, ms: 200 },
      { kind: 'key-toggle', usage: 8 },
      {
        kind: 'dynamic',
        depths: [1, 3, 3, 1],
        keys: [{ usage: 5, stages: ['hold', 'hold', 'hold', 'none'] }],
      },
    ];
    for (const [i, layer] of d.getLayerIds().entries()) {
      await d.setKeymap({ layer, slots: { 81: actions[i]! }, provenance: 'device' });
      expect((await d.getKeymap(layer)).slots[81]).toEqual(actions[i]);
    }
    await d.setSocdPair(4, 7, 'key-a');
    expect(await d.getSocdPairs()).toEqual([{ a: 4, b: 7, mode: 'key-a' }]);
    await d.setSocdPair(4, 7, 'snap');
    expect((await d.getKeymap()).slots[81]).toMatchObject({ kind: 'raw', bytes: [147, 1, 82] });
    await d.setSocdPair(4, 7, 'off');
    expect(await d.getSocdPairs()).toEqual([]);
    await expect(
      d.setKeymap({
        layer: 'base',
        provenance: 'device',
        slots: { 81: { kind: 'raw', bytes: [1, 2, 3] } },
      }),
    ).rejects.toThrow();
  });

  it('writes the last macro with a modifier, preserving the reserved header', async () => {
    const sim = new MchoseSimulator();
    const bank = sim.memory.get('macros')!;
    bank[55] = 123;
    const d = await open(sim);
    const m: Macro = {
      index: 15,
      events: [
        { type: 'key', usage: 225, down: true },
        { type: 'delay', ms: 300 },
        { type: 'key', usage: 225, down: false },
      ],
    };
    await d.setMacros([m]);
    expect(await d.getMacros()).toEqual([m]);
    expect([...bank.slice(68, 76)]).toEqual([44, 1, 65, 2, 4, 0, 129, 2]);
    expect(bank[55]).toBe(123);
  });
});
