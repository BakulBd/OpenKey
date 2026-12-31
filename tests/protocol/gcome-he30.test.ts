import { describe, expect, it } from 'vitest';
import {
  Evidence,
  MemoryStateStore,
  ReadbackMismatchError,
  runTransaction,
  travelScale,
  withGaps,
} from '@openkey/core';
import type { KeyAction, Macro } from '@openkey/core';
import { connectKeyboard, ProtocolRegistry } from '@openkey/protocols';
import {
  HE30_MODELS,
  Raven68Session,
  Raven68Simulator,
  raven68Protocol,
} from '../../packages/protocols/src/families/raven68/index.js';
import type { GComeDriver } from '../../packages/protocols/src/families/raven68/index.js';

const simulator = () => new Raven68Simulator(HE30_MODELS[0]);

async function connect(sim: Raven68Simulator) {
  const result = await connectKeyboard(sim.device.group(), {
    registry: new ProtocolRegistry().register(raven68Protocol),
    level: 'handshake',
    store: new MemoryStateStore(),
    cmdDelayMs: 0,
  });
  return result.driver as GComeDriver;
}

describe('HE30', () => {
  it.each(HE30_MODELS)('checks $productId and finds keys beyond gaps', async (model) => {
    const sim = new Raven68Simulator(model);
    const base = sim.memory.get('factory')!;
    base.copyWithin(300, 0, 3);
    base.fill(255, 0, 3);
    base.set([16, 0, 135], 90);
    const d = await connect(sim);
    expect(d.getLayout()).toMatchObject({ width: 7.25, height: 5 });
    expect(d.getLayout().keys).toHaveLength(29);
    expect(d.getLayout().keys[0]?.slot).toBe(100);
    expect(d.getCapabilities().keymap.confidence).toBe(Evidence.INFERRED);
    expect([...sim.sent[1]!.slice(0, 8)]).toEqual([85, 3, 0, 32, 32, 0, 0, 0]);
    expect(sim.sent.every((b) => [1, 2, 3, 4, 7].includes(b[1]!))).toBe(true);
    expect(sim.sent.some((b) => b[1] === 7 && b[5] === 248 && b[6] === 1 && b[4] === 8)).toBe(true);
    await expect(d.setPerKeyRgb({ 30: { r: 1, g: 2, b: 3 } })).rejects.toThrow();
  });

  it('rejects unknown layouts, wrong identity and bad replies', async () => {
    for (const pid of [0xfb5c, 0xfb79]) {
      const group = simulator().device.group();
      group.identity.productId = pid;
      expect(raven68Protocol.match(group).applicable).toBe(false);
    }
    const wrong = simulator();
    wrong.memory.get('identity')![2] = 0;
    await expect(connect(wrong)).rejects.toThrow();
    const bad = simulator();
    bad.corrupt.add(4);
    await expect(connect(bad)).rejects.toThrow();
    const missing = simulator();
    missing.memory.get('factory')!.fill(0, 0, 3);
    await expect(connect(missing)).rejects.toThrow();
  });

  it('bounds packets and refuses a late identity or a changed profile', async () => {
    const sim = simulator();
    const g = sim.device.group();
    const s = new Raven68Session(await g.openInterface(g.interfaces[0]!), 0, 20, sim.model);
    for (const cmd of [14, 168, 169, 238])
      await expect(s['packet'](cmd, 0, 1, Uint8Array.of(0))).rejects.toThrow();
    await expect(s.read('keys', 4)).rejects.toThrow();
    await expect(s.read('settings', 0, 3)).rejects.toThrow();
    expect(sim.sent).toHaveLength(0);
    const view = await s.active();
    const old = await view.read('settings');
    sim.memory.get('identity')![8] = 2;
    await expect(view.commit('settings', old, old.slice().fill(1))).rejects.toThrow();
    expect(sim.sent.some((b) => b[1] === 6)).toBe(false);
    sim.silent.add(4);
    await expect(s.active()).rejects.toThrow();
    sim.silent.clear();
    await expect(s.active()).rejects.toThrow('Reconnect');
  });

  it.each([false, true])('handles a lost second write reply, HE30 = %s', async (he) => {
    const sim = he ? simulator() : new Raven68Simulator();
    const g = sim.device.group();
    const io = await g.openInterface(g.interfaces[0]!);
    const read = io.readInputReport.bind(io);
    io.readInputReport = async (timeout) => {
      const reply = await read(timeout);
      return reply?.[1] === 11 && reply[5] === 56 ? null : reply;
    };
    const s = new Raven68Session(io, 0, 20, sim.model);
    const view = await s.active();
    const old = await view.read('colors');
    const next = old.slice();
    next[4] = 1;
    await expect(view.commit('colors', old, next)).rejects.toThrow('did not answer');
    const writes = () => sim.sent.filter((b) => b[1] === 11).map((b) => b[5]);
    expect(writes()).toEqual([0, 56]);
    const before = sim.memory.get('colors')!.slice();
    const current = await view.read('colors');
    expect(current).toEqual(next);
    await expect(view.commit('colors', current, old)).rejects.toThrow('Reconnect');
    expect(writes()).toEqual(he ? [0, 56] : [0, 56, 0]);
    if (he) expect(sim.memory.get('colors')).toEqual(before);
    await io.close();
  });

  it('echoes the write header and payload with a valid checksum', async () => {
    const g = simulator().device.group();
    const io = await g.openInterface(g.interfaces[0]!);
    const frame = new Uint8Array(64);
    frame.set([85, 1]);
    await io.sendOutputReport(0, frame);
    await io.readInputReport(50);
    frame.set([85, 6, 0, 70, 2, 64, 0, 0, 1, 3]);
    await io.sendOutputReport(0, frame);
    frame[0] = 170;
    expect(await io.readInputReport(50)).toEqual(frame);
    await io.close();
  });

  it('accepts new editor objects after rereading each part', async () => {
    const sim = simulator();
    const d = await connect(sim);
    const map = await d.getKeymap();
    const travel = await d.getActuations();
    const colors = await d.getPerKeyRgb();
    const rgb = await d.getRgbConfig();
    const fn = await d.getFnLayers();
    const macros = await d.getMacros();
    await d.getPollingRate();
    sim.memory.get('identity')![8] = 1;
    const error = 'Read the keyboard again';
    await expect(d.setKeymap({ ...map })).rejects.toThrow(error);
    await expect(d.setFnLayers([...fn])).rejects.toThrow(error);
    await expect(d.setMacros([...macros])).rejects.toThrow(error);
    await expect(d.setPerKeyRgb({ ...colors })).rejects.toThrow(error);
    await expect(d.setRgbConfig({ ...rgb })).rejects.toThrow(error);
    const fresh = await d.getKeymap();
    await d.setKeymap({ ...fresh, slots: { ...fresh.slots, 0: { kind: 'disabled' } } });
    await expect(d.setActuations({ 8: { ...travel[8]! } })).rejects.toThrow(error);
    const limit = travelScale(d.travelMm).fromStep(143);
    await d.setActuations({ 8: { ...(await d.getActuations())[8]!, rtUp: limit, rtDown: limit } });
    expect((await d.getActuations())[8]?.rtDown).toBe(limit);
    await d.setRgbConfig({ ...(await d.getRgbConfig()), effect: 3 });
    await expect(d.setPollingRate(4000)).rejects.toThrow(error);
    await d.getPollingRate();
    await d.setPollingRate(4000);
    await d.setPerKeyRgb({ ...(await d.getPerKeyRgb()), 8: { r: 1, g: 2, b: 3 } });
    await d.setFnLayers((await d.getFnLayers()).map((v) => ({ ...v })));
    await d.setMacros([...(await d.getMacros())]);
    expect((await d.getKeymap()).slots[0]).toEqual({ kind: 'disabled' });
  });

  it('limits new RT distances to the editor range', async () => {
    const d = await connect(simulator());
    const scale = travelScale(d.travelMm);
    expect(scale.max).toBe(143);
    expect(d.travelMm.rtMax).toBe(2.86);
    expect(scale.rtMax).toBe(143);
    expect(scale.toStep(255)).toBe(190);
    expect(scale.mm(190)).toBe(3.8);
    expect(scale.fromStep(190)).toBe(255);
    const key = (await d.getActuations())[8]!;
    for (const field of ['rtUp', 'rtDown']) {
      await expect(
        d.setActuations({ 8: { ...key, [field]: scale.fromStep(144) } }),
      ).rejects.toThrow('Distance outside');
    }
  });

  it('locks unknown travel modes and preserves the entire record', async () => {
    const sim = simulator();
    const d = await connect(sim);
    const record = sim.memory.get('travel')!.subarray(64, 72);
    record.set([0xa1, 0xb3, 69, 0x1e, 91, 0x81, 9, 0x40]);
    const before = record.slice();
    const keys = await d.getActuations();
    expect(keys[8]).toMatchObject({ locked: true, rtDown: 0, rtUp: 0 });
    await expect(d.setActuations({ 8: { ...keys[8]!, actuationPoint: 1 } })).rejects.toThrow(
      'Unknown travel mode',
    );
    await d.setActuations({ 0: { ...keys[0]!, actuationPoint: 1 } });
    expect(record).toEqual(before);
  });

  it.each([144, 230, 348, 511])(
    'keeps a stored %i-step threshold during RT edits',
    async (steps) => {
      const sim = simulator();
      const d = await connect(sim);
      const key = sim.memory.get('travel')!.subarray(64, 72);
      key.set([0xa1, steps - 1, 0x1e | ((steps - 1) >> 8), 91, 0x81, 9, 0x40], 1);
      const before = key.slice();
      const current = (await d.getActuations())[8]!;
      const scale = travelScale(d.travelMm);
      expect(current.actuationPoint).toBe(scale.fromStep(steps));
      const edit = { ...current, rtUp: scale.fromStep(20) };
      await d.setActuations({ 8: edit });
      before[6] = 19;
      expect(key).toEqual(before);
      expect((await d.getActuations())[8]).toEqual(edit);
      await expect(
        d.setActuations({ 8: { ...edit, actuationPoint: scale.fromStep(150) } }),
      ).rejects.toThrow('Distance outside');
      expect(key).toEqual(before);
    },
  );

  it('leaves both kinds of pair and their shared records alone', async () => {
    const sim = simulator();
    const d = await connect(sim);
    expect('socdPairs' in d).toBe(false);
    expect('setSocdPair' in d).toBe(false);
    expect('getSocdPairs' in d).toBe(false);
    const keys = sim.memory.get('keys')!;
    keys.set([147, 0, 1, 147, 1, 0, 148, 2, 3, 148, 3, 2]);
    const pairs = sim.memory.get('pairs')!;
    pairs.fill(99, 0, 24);
    const map = await d.getKeymap();
    for (const i of [0, 1, 2, 3])
      expect(map.slots[i]).toMatchObject({ kind: 'raw', label: 'Unknown action' });
    const before = keys.slice(0, 12);
    map.slots[4] = { kind: 'tap-hold', tap: 4, hold: 225, ms: 200 };
    await d.setKeymap(map);
    expect(keys.slice(0, 12)).toEqual(before);
    expect(pairs.slice(0, 24)).toEqual(new Uint8Array(24).fill(99));

    // Their Rapid Trigger mode and priority belong to the pair.
    const travel = sim.memory.get('travel')!;
    travel[2 * 8 + 1] = 0x11;
    travel[3 * 8 + 1] = 0x21;
    const values = await d.getActuations();
    expect([0, 1, 2, 3, 4].map((i) => !!values[i]!.locked)).toEqual([
      true,
      true,
      true,
      true,
      false,
    ]);
    const paired = travel.slice(0, 32);
    await expect(d.setActuations({ 2: { ...values[2]!, rtDown: 0, rtUp: 0 } })).rejects.toThrow(
      'key pair',
    );
    await d.setActuations({ 4: { ...values[4]!, actuationPoint: 100 } });
    expect(travel.slice(0, 32)).toEqual(paired);
  });

  it('keeps unreadable chains while editing mouse and keyboard macros', async () => {
    const sim = simulator();
    const d = await connect(sim);
    const bank = sim.memory.get('macros')!;
    bank.set([68, 0, 76, 0, 84, 0]);
    bank.set([5, 0, 67, 1, 0, 0, 131, 1, 7, 0, 71, 9, 0, 0, 135, 9], 68);
    bank.set([0, 0, 66, 4, 0, 0, 130, 4], 84);
    const original = bank.slice(68, 84);
    const list = await d.getMacros();
    expect(list[0]?.events[0]).toEqual({ type: 'mouse', button: 'left', down: true });
    expect(d.getMacroLimits().unreadableSlots).toEqual([1]);
    expect(list.map((m) => m.index)).toEqual([0, 2]);
    const previous = list.filter((m) => m.events.length);
    list[1] = { index: 2, events: [true, false].map((down) => ({ type: 'key', usage: 5, down })) };
    const next = list.filter((m) => m.events.length).map((m) => withGaps(m));
    const result = await runTransaction<Macro[]>(
      {
        label: 'Upload macros',
        acknowledged: true,
        apply: (ms) => d.setMacros(ms),
        readbackFromDevice: () => d.getMacros(),
        normalize: (ms) =>
          ms.map((m) => ({ ...m, events: m.events.filter((e) => e.type !== 'delay' || e.ms > 0) })),
      },
      previous,
      next,
    );
    expect(result.outcome).toBe('VERIFIED');
    expect(d.getMacroLimits().unreadableSlots).toEqual([1]);
    expect(bank.slice(68, 84)).toEqual(original);
    expect(await d.getMacros()).toEqual(list);
    await d.setMacros([
      {
        index: 2,
        events: [true, false].map((down) => ({
          type: 'mouse',
          button: 'right',
          down,
        })),
      },
    ]);
    expect(bank.slice(76, 84)).toEqual(original.slice(8));
    expect(bank[2]).toBe(76);
    expect(bank[4]).toBe(84);
    expect([...bank.slice(84, 92)]).toEqual([0, 0, 67, 2, 0, 0, 131, 2]);
  });

  it('keeps out-of-order allocations on both sides of an unreadable macro', async () => {
    const sim = simulator();
    const d = await connect(sim);
    const bank = sim.memory.get('macros')!;
    bank.set([40, 4, 68, 0, 36, 4]);
    for (let at = 68; at < 1060; at += 8) bank.set([0, 0, 66, 4, 0, 0, 2, 4], at);
    bank[1058] = 130;
    bank.set([7, 0, 135, 9, 0, 0, 66, 5, 0, 0, 130, 5], 1060);
    const before = bank.slice(0, 1064);
    const list = await d.getMacros();
    expect(d.getMacroLimits().unreadableSlots).toEqual([2]);
    expect(list[1]?.events).toHaveLength(248);
    list[0] = { index: 0, events: [true, false].map((down) => ({ type: 'key', usage: 6, down })) };
    await d.setMacros(list);
    expect(bank.slice(0, 1064)).toEqual(before);
    expect([...bank.slice(1064, 1072)]).toEqual([0, 0, 66, 6, 0, 0, 130, 6]);
    expect(await d.getMacros()).toEqual(list);
  });

  it('edits only the middle profile across all writable banks', async () => {
    const sim = simulator();
    const d = await connect(sim);
    sim.memory.get('identity')![8] = 1;
    expect(await d.getActiveProfile()).toBe(1);
    const cfg = sim.memory.get('settings')!;
    cfg[68] = 0x23;
    cfg[127] = 91;
    const snapshot = [...sim.memory].map(([bank, bytes]) => ({ bank, bytes, old: bytes.slice() }));
    await d.setPollingRate(4000);
    expect(await d.getPollingRate()).toBe(4000);
    expect(cfg[68]).toBe(0x21);
    const first = sim.sent.find((b) => b[1] === 6)!;
    expect([...first.slice(0, 13)]).toEqual([85, 6, 0, 153, 56, 64, 0, 0, 0, 0, 0, 0, 33]);
    const color = { r: 3, g: 4, b: 5 };
    const rgb = { ...(await d.getRgbConfig()), effect: 4, brightness: 70, speed: 2, color };
    await d.setRgbConfig(rgb);
    expect(await d.getRgbConfig()).toEqual(rgb);
    expect(cfg[127]).toBe(91);
    await d.setPerKeyRgb({ 8: color });
    expect((await d.getPerKeyRgb())[8]).toEqual(color);
    expect(sim.memory.get('colors')![536]).toBe(3);
    const macro: Macro = {
      index: 31,
      events: [
        { type: 'key', usage: 224, down: true },
        { type: 'delay', ms: 30 },
        { type: 'key', usage: 224, down: false },
      ],
    };
    await d.setMacros([macro]);
    expect(await d.getMacros()).toEqual([macro]);
    expect([...sim.memory.get('macros')!.slice(2110, 2122)]).toEqual([
      68, 0, 0, 0, 128, 0, 30, 0, 65, 1, 0, 0,
    ]);
    const actions: KeyAction[] = [
      {
        kind: 'dynamic',
        depths: [1, 3, 3, 1],
        keys: [{ usage: 5, stages: ['hold', 'hold', 'hold', 'none'] }],
      },
      { kind: 'tap-hold', tap: 4, hold: 225, ms: 200 },
      { kind: 'key-toggle', usage: 7 },
      { kind: 'macro', index: 31, mode: 'repeat', repeat: 3 },
    ];
    for (const [i, layer] of d.getLayerIds().entries()) {
      await d.setKeymap({ layer, provenance: 'device', slots: { 0: actions[i]! } });
      expect((await d.getKeymap(layer)).slots[0]).toEqual(actions[i]);
    }
    expect([...sim.memory.get('dynamic')!.slice(1024, 1033)]).toEqual([
      10, 30, 30, 10, 16, 0, 5, 255, 0,
    ]);
    expect([...sim.memory.get('keys')!.slice(3584, 3587)]).toEqual([112, 31, 3]);
    expect(sim.memory.get('toggle')![130]).toBe(7);
    expect(sim.memory.get('pairs')![258]).toBe(4);
    const scale = travelScale(d.travelMm);
    const v = { actuationPoint: scale.fromStep(100), rtDown: 1, rtUp: 1, continuous: true };
    await d.setActuations({ 8: v });
    expect((await d.getActuations())[8]).toEqual(v);
    expect(sim.memory.get('travel')![1090]).toBe(99);
    for (const { bank, bytes, old } of snapshot) {
      if (['factory', 'firmware', 'identity'].includes(bank)) continue;
      const size = old.length / 3;
      expect(bytes.slice(0, size)).toEqual(old.slice(0, size));
      expect(bytes.slice(2 * size)).toEqual(old.slice(2 * size));
    }
    sim.frozen.add(6);
    await expect(d.setPollingRate(8000)).rejects.toBeInstanceOf(ReadbackMismatchError);
    await expect(d.setPollingRate(500)).rejects.toThrow();
  });
});
