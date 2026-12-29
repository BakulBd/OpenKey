import { describe, expect, it } from 'vitest';
import { Evidence, MemoryStateStore, ReadbackMismatchError, travelScale } from '@openkey/core';
import { connectKeyboard, ProtocolRegistry } from '@openkey/protocols';
import {
  allBoards,
  GlwDriver,
  glwBoards,
  mchoseProtocol,
  MchoseSession,
  MchoseSimulator,
} from '../../packages/protocols/src/families/mchose/index.js';

const registry = new ProtocolRegistry().register(mchoseProtocol);
const board = (pid: number) => glwBoards.find((b) => b.productId === pid)!;

/** Factory layer 0 of a real Jet 75 II, 80 places of 3 bytes (open-he-mchose, facts only). */
const realJet =
  '10001410000810001c10002d10002810003f10000610003710005010004c10000410000710000a10001210004b' +
  '10003e10001b10003610005210004a10001d10001510000b10001310004e10003d10000510000e102000100051' +
  '10001e100021100024100027100031100040100019f0ff0110100010004f10003510002010001710000c10002a' +
  '10004110010010000d10000f10004510002910001f10002210002510002e10003c100400100010100038100044' +
  '10003910001610000910001810003010003a10020010001110003310004210002b10001a10002310002610002f' +
  '10003b10080010002c100034100043';

async function open(sim: MchoseSimulator) {
  const { driver } = await connectKeyboard(sim.device.group(), {
    registry,
    level: 'handshake',
    store: new MemoryStateStore(),
  });
  expect(driver).toBeInstanceOf(GlwDriver);
  return driver as GlwDriver;
}

describe('GLW factory positions', () => {
  it.each<[number, number, number]>([
    [0x2101, 61, 3],
    [0x3002, 62, 9],
    [0x2116, 68, 17],
    [0x211a, 80, 31],
    [0x2015, 87, 65],
    [0x2020, 99, 97],
  ])('maps product %i through its factory table', async (pid, count, slot) => {
    const sim = new MchoseSimulator(board(pid), slot, pid === 0x2015);
    const travel = sim.memory.get('travel')!.subarray(8 * slot, 8 * slot + 8);
    travel.set([163, 33, 39, 224, 29, 12, 29, 10]);
    const d = await open(sim);
    const keys = d.getLayout().keys;
    expect(keys).toHaveLength(count);
    expect(keys.find((k) => k.usage === 41)).toMatchObject({ slot, light: slot });
    expect([...sim.traffic[0]!]).toEqual([85, 3, 0, 56, 56, 0, 0, 0, ...Array(56).fill(0)]);
    expect(sim.traffic.every((q) => [3, 4, 5, 7, 8, 10, 160].includes(q[1]!))).toBe(true);
    const caps = d.getCapabilities();
    expect(caps.pollingRate.write).toBe(false);
    for (const c of [caps.keymap, caps.actuation, caps.perKeyRgb])
      expect(c).toMatchObject({ write: true, confidence: Evidence.INFERRED });

    const action = { kind: 'keyboard', usage: 4, modifiers: 1 } as const;
    await d.setKeymap({ layer: 'base', provenance: 'device', slots: { [slot]: action } });
    expect((await d.getKeymap()).slots[slot]).toEqual(action);
    const color = { r: 255, g: 0, b: 0 };
    await d.setPerKeyRgb({ [slot]: color });
    expect((await d.getPerKeyRgb())[slot]).toEqual(color);
    if (slot === 3)
      expect([...sim.traffic.find((q) => q[1] === 11)!]).toEqual([
        85,
        11,
        0,
        11,
        3,
        9,
        0,
        0,
        255,
        ...Array(55).fill(0),
      ]);
    await d.setKeyTravel(slot, { actuationMm: 1.5 });
    expect([...travel]).toEqual([163, 33, pid === 0x2101 ? 74 : 149, 224, 29, 12, 29, 10]);
    expect((await d.getKeyTravel(slot)).actuationMm).toBe(1.5);
    await expect(d.setKeyTravel(slot, { actuationMm: 3.32 })).rejects.toThrow();
    await expect(d.setKeyTravel(slot, { actuationMm: 1.505 })).rejects.toThrow();
    const unused = pid === 0x211a ? 80 : slot - 1;
    await expect(d.setPerKeyRgb({ [unused]: color })).rejects.toThrow();
    await d.disconnect();
  });

  it('restores the absolute Fn layer after switching profiles', async () => {
    const sim = new MchoseSimulator(board(0x211a), 31);
    const d = await open(sim);
    const slot = d.getLayout().keys.find((k) => k.id === 'Fn')!.slot;
    sim.memory.get('profiles')![0] = 1;
    const initial = await d.getKeymap();
    expect(initial.slots[slot]).toEqual({ kind: 'default' });
    expect(initial.factory[slot]).toMatchObject({ bytes: [240, 255, 5] });
    await d.setKeymap({
      ...initial,
      slots: { [slot]: { kind: 'keyboard', usage: 4, modifiers: 0 } },
    });
    await d.setKeymap(initial);
    const writes = sim.traffic.filter((q) => q[1] === 9);
    expect(writes.map((q) => [...q.slice(8, 11)])).toEqual([
      [16, 0, 4],
      [240, 255, 5],
    ]);
    for (const q of writes) expect(q[5]! + 256 * q[6]!).toBe(2048 + 3 * slot);
    expect((await d.getKeymap()).slots[slot]).toEqual({ kind: 'default' });
    await d.disconnect();
  });

  it('uses the Jet75-II switch type at each trigger position', async () => {
    const sim = new MchoseSimulator({ ...board(0x211a), model: 'Jet75-II' });
    const travel = sim.memory.get('travel')!;
    const limits = [341, 341, 341, 341, 341, 341, 341, 341, 351, 331, 331];
    for (const i of limits.keys()) travel[8 * i] = 160 + i;
    const d = await open(sim);
    expect(d.travelMm).toMatchObject({ full: 3.5, max: 3.5, step: 0.02 });
    const scale = travelScale(d.travelMm);
    await d.setKeyTravel(0, { actuationMm: 3.4 });
    expect([...travel.slice(2, 4)]).toEqual([83, 1]);
    expect(await d.getKeyTravel(0)).toEqual({ actuationMm: 3.4 });
    const points = await d.getActuations();
    expect(scale.mm(scale.toStep(points[0]!.actuationPoint))).toBe(3.4);
    for (const [i, limit] of limits.entries()) {
      const actuationPoint = scale.fromStep(Math.floor(limit / 2));
      const displayed = scale.mm(scale.toStep(actuationPoint));
      await d.setActuations({ [i]: { ...points[i]!, actuationPoint } });
      const offset = 8 * i + 2;
      const encoded = travel[offset]! + 256 * (travel[offset + 1]! & 1);
      expect((encoded + 1) / 100).toBe(displayed);
      expect(displayed).toBe((limit - 1) / 100);
      if (limit < 351)
        await expect(
          d.setActuations({ [i]: { ...points[i]!, actuationPoint: 255 } }),
        ).rejects.toThrow();
      await d.setKeyTravel(i, { actuationMm: limit / 100 });
      expect((await d.getKeyTravel(i)).actuationMm).toBe(limit / 100);
      await expect(d.setKeyTravel(i, { actuationMm: (limit + 1) / 100 })).rejects.toThrow();
    }
    await d.setKeyTravel(0, { actuationMm: 1.5 });
    await d.setActuations({ 0: points[0]! });
    expect((await d.getKeyTravel(0)).actuationMm).toBe(3.4);
    await d.disconnect();
  });

  it('invalidates every feature on profile changes and reconnects', async () => {
    const sim = new MchoseSimulator(board(0x211a));
    const d = await open(sim);
    const map = await d.getKeymap();
    const colors = await d.getPerKeyRgb();
    const points = await d.getActuations();
    const slot = d.getLayout().keys.find((k) => k.usage === 41)!.slot;
    const saveMap = () =>
      d.setKeymap({
        ...map,
        slots: { [slot]: { kind: 'keyboard', usage: 4, modifiers: 0 } },
      });
    const color = { r: 1, g: 2, b: 3 };
    sim.memory.get('profiles')![0] = 1;
    await expect(saveMap()).rejects.toThrow(/Refresh/);
    await expect(d.setPerKeyRgb({ ...colors, [slot]: color })).rejects.toThrow(/Refresh/);
    await expect(
      d.setActuations({ [slot]: { ...points[slot]!, actuationPoint: 100 } }),
    ).rejects.toThrow(/Refresh/);
    sim.memory.get('profiles')![0] = 0;
    await d.getPerKeyRgb();
    await expect(saveMap()).rejects.toThrow(/Refresh/);
    await expect(d.setKeyTravel(slot, { actuationMm: 1 })).rejects.toThrow(/Refresh/);
    await d.connect();
    await expect(d.setPerKeyRgb({ [slot]: color })).rejects.toThrow(/Refresh/);
    expect(sim.traffic.filter((q) => [9, 11, 161].includes(q[1]!))).toHaveLength(0);
    await d.getPerKeyRgb();
    await d.setPerKeyRgb({ [slot]: color });
    expect((await d.getPerKeyRgb())[slot]).toEqual(color);
    await d.disconnect();
  });

  it('checks mode and keeps the active profile separate', async () => {
    const sim = new MchoseSimulator(board(0x211a));
    sim.memory.get('profiles')![0] = 1;
    const d = await open(sim);
    await d.setPerKeyRgb({ 0: { r: 9, g: 0, b: 0 } });
    const colors = sim.memory.get('colors')!;
    expect([colors[0], colors[512]]).toEqual([0, 9]);
    // Fn held during a save sets bit 0. Mac mode is 2 more; its keys are on another layer.
    sim.memory.get('config')![65] = 5;
    await d.setPerKeyRgb({ 0: { r: 8, g: 0, b: 0 } });
    sim.memory.get('config')![65] = 6;
    await d.setPerKeyRgb({ 0: { r: 7, g: 0, b: 0 } });
    expect(colors[512]).toBe(7);
    const map = await d.getKeymap();
    await expect(
      d.setKeymap({ ...map, slots: { 0: { kind: 'keyboard', usage: 4, modifiers: 0 } } }),
    ).rejects.toThrow(/Windows mode/);
    sim.memory.get('config')![65] = 8;
    await expect(d.setPerKeyRgb({ 0: { r: 1, g: 0, b: 0 } })).rejects.toThrow(/mode/);
    await d.disconnect();
    // In a mode OpenKey does not know, the keyboard still opens, without changes.
    const locked = await open(sim);
    expect(Object.values(locked.getCapabilities()).some((c) => c.write)).toBe(false);
    expect((await locked.getDeviceInfo()).fields[0]?.value).toMatch(/Read only.*mode/);
    await locked.disconnect();
  });

  it('opens a keyboard with the factory table of a real Jet 75 II', async () => {
    const sim = new MchoseSimulator(board(0x211a));
    const factory = sim.memory.get('original')!;
    factory.fill(240);
    factory.set(realJet.match(/../g)!.map((v) => parseInt(v, 16)));
    const d = await open(sim);
    const { keys } = d.getLayout();
    expect(keys).toHaveLength(80);
    const at = (id: string) => keys.find((k) => k.id === id)?.slot;
    expect([at('W'), at('A'), at('S'), at('D'), at('Esc')]).toEqual([71, 10, 61, 11, 50]);
    expect(d.getCapabilities().keymap.write).toBe(true);
    await d.disconnect();
  });

  it('leaves out entries that are not keys, and a key found at two places', async () => {
    for (const [entry, missing] of [
      [[240, 0, 0], 1],
      [[16, 0, 41], 2],
      [[16, 0, 88], 1],
      [[255, 255, 255], 1],
    ] as const) {
      const sim = new MchoseSimulator(board(0x2118));
      sim.memory.get('original')!.set(entry, 3);
      const d = await open(sim);
      expect(d.getLayout().keys).toHaveLength(80 - missing);
      expect(d.getLayout().keys.some((k) => k.slot === 1)).toBe(false);
      await expect(d.setPerKeyRgb({ 1: { r: 1, g: 2, b: 3 } })).rejects.toThrow();
      await d.disconnect();
    }
  });

  it('shows and changes Rapid Trigger, and keeps what it does not change', async () => {
    const sim = new MchoseSimulator(board(0x211a));
    const travel = sim.memory.get('travel')!;
    // The entry recorded on a real Jet 75 II: 1.50 mm, Rapid Trigger 0.30 mm both ways.
    travel.set([0xa0, 1, 0x95, 0, 0x1d, 0, 0x1d, 0], 0);
    // Mode 2 with another function in the high half, finer steps (0.005 mm) and dead zones.
    travel.set([0xa0, 0x32, 0x95, 0x0a, 0x1d, 0x0c, 0x3b, 0x0a], 8);
    travel.set([0xa0, 0, 0x95, 0, 0x1d, 0, 0x1d, 0], 16);
    const d = await open(sim);
    expect(d.getCapabilities().rapidTrigger.write).toBe(true);
    const scale = travelScale(d.travelMm);
    const mm = (v: number) => scale.mm(scale.toStep(v));
    const [a, b, c] = await d.getActuations();
    expect([a, b, c].map((p) => [p!.actuationPoint, p!.rtDown, p!.rtUp].map(mm))).toEqual([
      [1.5, 0.3, 0.3],
      [1.5, 0.16, 0.3],
      [1.5, 0, 0],
    ]);
    const kept = travel.slice(0, 24);
    await d.setActuations({ 0: a!, 1: b!, 2: c! });
    expect(travel.slice(0, 24)).toEqual(kept);
    await d.setActuations({ 1: { ...b!, actuationPoint: scale.fromStep(50) } });
    expect([...travel.slice(8, 16)]).toEqual([0xa0, 0x32, 99, 0x0a, 0x1d, 0x0c, 0x3b, 0x0a]);
    await d.setActuations({ 1: { ...b!, rtUp: scale.fromStep(20) } });
    expect([...travel.slice(12, 16)]).toEqual([0x1d, 0x0c, 79, 0x0a]);
    await d.setActuations({ 2: { ...c!, rtDown: scale.fromStep(10), rtUp: 0 } });
    expect([...travel.slice(16, 24)]).toEqual([0xa0, 1, 0x95, 0, 19, 0, 19, 0]);
    await d.setActuations({ 0: { ...a!, rtDown: 0, rtUp: 0 } });
    expect([...travel.slice(0, 8)]).toEqual([0xa0, 0, 0x95, 0, 0x1d, 0, 0x1d, 0]);
    await d.disconnect();
  });

  it('does not take one key for a fresh view of all keys', async () => {
    const sim = new MchoseSimulator(board(0x211a));
    const d = await open(sim);
    const points = await d.getActuations();
    sim.memory.get('profiles')![0] = 1;
    await d.getKeyTravel(0);
    const next = { ...points[1]!, actuationPoint: 100 };
    await expect(d.setActuations({ 1: next })).rejects.toThrow(/Refresh/);
    expect(sim.traffic.some((q) => q[1] === 161)).toBe(false);
    await d.getActuations();
    await d.setActuations({ 1: next });
    await d.disconnect();
  });

  it('stays read only when the picture does not fit the keys', async () => {
    const sim = new MchoseSimulator(board(0x2118));
    sim.memory.get('original')!.fill(240, 60, 90);
    const d = await open(sim);
    expect(Object.values(d.getCapabilities()).some((c) => c.write)).toBe(false);
    expect((await d.getDeviceInfo()).fields[0]?.value).toMatch(/Read only/);
    await expect(d.setKeymap({ layer: 'base', provenance: 'device', slots: {} })).rejects.toThrow();
    await d.disconnect();
  });

  it('rejects an unlisted product or a short report', () => {
    expect(allBoards).toHaveLength(25);
    const g = new MchoseSimulator(board(0x2020)).device.group();
    for (const productId of [0x2025, 0x2023, 0x3033, 0x3040, 0x301d, 0x302d, 0x3020, 0x3008])
      expect(
        mchoseProtocol.match({ ...g, identity: { ...g.identity, productId } }).applicable,
      ).toBe(false);
    g.interfaces[0]!.collections[0]!.outputReports[0]!.size = 63;
    expect(mchoseProtocol.match(g).applicable).toBe(false);
  });

  it('checks the probe and refuses unknown commands', async () => {
    const sim = new MchoseSimulator(board(0x2114));
    const g = sim.device.group();
    const io = await g.openInterface(g.interfaces[0]!);
    await expect(new MchoseSession(io).read('unknown' as never)).rejects.toThrow();
    await io.close();
    expect(sim.traffic).toHaveLength(0);
    sim.corrupt = (b) => {
      b[3] = b[3]! ^ 1;
      return b;
    };
    expect((await registry.detect(g, { level: 'handshake' })).candidates[0]?.probe?.status).toBe(
      'fail',
    );
  });

  it('isolates a silent table and detects an ignored write', async () => {
    const sim = new MchoseSimulator(board(0x2114));
    sim.silent.add(8);
    sim.frozen.add(11);
    const d = await open(sim);
    expect(d.getCapabilities().keymap.write).toBe(false);
    await expect(d.setPerKeyRgb({ 0: { r: 1, g: 2, b: 3 } })).rejects.toThrow(
      ReadbackMismatchError,
    );
    await d.disconnect();
  });
});
