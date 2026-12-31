import { describe, expect, it } from 'vitest';
import { Evidence, ProtocolError, ReadbackMismatchError, TimeoutError } from '@openkey/core';
import { connectKeyboard, ProtocolRegistry } from '@openkey/protocols';
import {
  checkOutput,
  NIZ_MODELS,
  NizSession,
  NizSimulator,
  nizProtocol,
  Op,
} from '../../packages/protocols/src/families/niz/index.js';

const registry = new ProtocolRegistry().register(nizProtocol);
const open = async (sim: NizSimulator) =>
  (
    await connectKeyboard(sim.device.group(), {
      registry,
      level: 'handshake',
      sleep: async () => undefined,
    })
  ).driver;
const key = { kind: 'keyboard', usage: 4, modifiers: 0 } as const;
const packets = (sim: NizSimulator, op: number) =>
  sim.device.traffic.map((t) => t.data).filter((p) => p[1] === op);

describe('NiZ EC', () => {
  for (const m of NIZ_MODELS) {
    it('identifies ' + m.model + ' and checks its report sizes', async () => {
      for (const pid of m.products) {
        const sim = new NizSimulator(m, pid);
        const driver = await open(sim);
        expect(driver.getLayout().keys).toHaveLength(m.size);
        expect(driver.getLayerIds()).toEqual(['base', 'fn', 'layer2']);
        expect(driver.getCapabilities().keymap.confidence).toBe(Evidence.INFERRED);
        expect(sim.device.traffic[0]!.data).toEqual(Uint8Array.of(0, 249, ...Array(62).fill(0)));
        await driver.disconnect();
        const group = sim.device.group();
        group.interfaces[0]!.collections[0]!.inputReports[0]!.size = 63;
        expect(nizProtocol.match(group).applicable).toBe(false);
      }
    });
  }

  it('rejects a wrong model, short reply and missing key', async () => {
    const sim = new NizSimulator();
    sim.version = '68EC(S);';
    const detect = () => registry.detect(sim.device.group(), { level: 'handshake' });
    expect((await detect()).selected).toBeNull();
    sim.version = '66EC(S);';
    sim.device.inject({ kind: 'corrupt', op: 'input', mutate: (b) => b.slice(0, 20) });
    expect((await detect()).selected).toBeNull();
    sim.frames.pop();
    await expect(open(sim)).rejects.toThrow(ProtocolError);
  });

  it('blocks unlisted output and retires a silent request', async () => {
    expect(() => checkOutput(new Uint8Array(64))).toThrow(ProtocolError);
    const sim = new NizSimulator();
    const group = sim.device.group();
    const io = await group.openInterface(group.interfaces[0]!);
    const s = new NizSession(io, sim.model, undefined, 5);
    sim.silent.add(Op.identify);
    await expect(s.identify()).rejects.toThrow(TimeoutError);
    sim.silent.clear();
    await expect(s.identify()).rejects.toThrow(ProtocolError);
    expect(sim.device.traffic).toHaveLength(1);
  });

  it('rejects an unsupported record format before transfer', async () => {
    const sim = new NizSimulator();
    sim.frames[5]![4] = 5;
    await expect(open(sim)).rejects.toThrow(ProtocolError);
    expect(packets(sim, Op.start)).toHaveLength(0);
    expect(packets(sim, Op.paint)).toHaveLength(0);
  });

  it('protects an unrelated edit from stale layer and lighting writes', async () => {
    const sim = new NizSimulator();
    const driver = await open(sim);
    const base = await driver.getKeymap();
    base.slots[1] = key;
    sim.frames[5]![6] = 255;
    await expect(driver.setKeymap(base)).rejects.toThrow(ProtocolError);
    await expect(driver.setPerKeyRgb({ 0: { r: 1, g: 2, b: 3 } })).rejects.toThrow(ProtocolError);
    expect(sim.frames[5]![6]).toBe(255);
    expect(packets(sim, Op.start)).toHaveLength(0);
    expect(packets(sim, Op.paint)).toHaveLength(0);
  });

  it('refuses to overwrite externally changed colours', async () => {
    const sim = new NizSimulator();
    const driver = await open(sim);
    const colors = await driver.getPerKeyRgb();
    sim.colors[9] = 17;
    colors[0] = { r: 1, g: 2, b: 3 };
    await expect(driver.setPerKeyRgb(colors)).rejects.toThrow(ProtocolError);
    expect(packets(sim, Op.paint)).toHaveLength(0);
  });

  it('keeps colours read-only and counters available when F2 is silent', async () => {
    const sim = new NizSimulator();
    sim.silent.add(Op.fetch);
    sim.counts[0] = 8;
    const driver = await open(sim);
    expect(driver.getCapabilities().perKeyRgb.write).toBe(false);
    expect((await driver.getDeviceInfo()).fields[0]?.value).toBe('8');
    expect((await driver.getPerKeyRgb())[0]).toEqual({ r: 0, g: 0, b: 0 });
    await expect(driver.setPerKeyRgb({ 0: { r: 1, g: 2, b: 3 } })).rejects.toThrow(ProtocolError);
    expect(packets(sim, Op.paint)).toHaveLength(0);
  });

  it('discards late F2 records arriving after the E2 request', async () => {
    const sim = new NizSimulator();
    sim.silent.add(Op.fetch);
    sim.colors[0] = 42;
    const behavior = sim.device.specs[0]!.behavior;
    const respond = behavior.onOutput!;
    behavior.onOutput = (id, p, ctx) => {
      if (p[1] === Op.colors) {
        ctx.emitInput(sim.frames[0]!.slice());
        ctx.emitInput(new Uint8Array(64).fill(Op.finish));
      }
      return respond(id, p, ctx);
    };
    const group = sim.device.group();
    const io = await group.openInterface(group.interfaces[0]!);
    const s = new NizSession(io, sim.model, undefined, 5);
    await expect(s.table()).rejects.toThrow(TimeoutError);
    expect(await s.data(true)).toEqual(sim.colors);
  });

  it('requires both end markers when E2 overlaps E3', async () => {
    for (const lateEnd of [true, false]) {
      const sim = new NizSimulator();
      sim.silent.add(Op.colors);
      sim.counts[0] = 19;
      const behavior = sim.device.specs[0]!.behavior;
      const respond = behavior.onOutput!;
      behavior.onOutput = (id, p, ctx) => {
        if (p[1] === Op.counts) {
          ctx.emitInput(Uint8Array.of(0, Op.block, 1, 42, ...Array(60).fill(0)));
          if (lateEnd) ctx.emitInput(new Uint8Array(64).fill(Op.end));
        }
        return respond(id, p, ctx);
      };
      const group = sim.device.group();
      const io = await group.openInterface(group.interfaces[0]!);
      const s = new NizSession(io, sim.model, undefined, 5);
      await expect(s.data(true)).rejects.toThrow(TimeoutError);
      if (lateEnd) expect(await s.data(false)).toEqual(sim.counts);
      else await expect(s.data(false)).rejects.toThrow(TimeoutError);
    }
  });

  it('retains opaque groups, unknown actions and padding across edits', async () => {
    const sim = new NizSimulator(NIZ_MODELS[1]!, 0x5032, 6);
    sim.frames[0]![6] = 255;
    sim.frames[1]![63] = 42;
    sim.frames[407]![63] = 99;
    const driver = await open(sim);
    const before = sim.frames.map((b) => b.slice());
    const base = await driver.getKeymap();
    expect(base.slots[0]?.kind).toBe('raw');
    base.slots[1] = key;
    await driver.setKeymap(base);
    expect(sim.frames[0]).toEqual(before[0]);
    expect(sim.frames[407]).toEqual(before[407]);
    expect(sim.frames[1]![63]).toBe(42);
    expect([...sim.frames[1]!.slice(0, 7)]).toEqual([0, 240, 1, 2, 0, 1, 43]);
    expect(packets(sim, 241)).toHaveLength(1);
    expect(packets(sim, 246)[0]).toEqual(Uint8Array.of(0, ...Array(63).fill(246)));
    expect(sim.device.traffic.at(-1)!.data[1]).toBe(242);
    await driver.setFnLayers(
      ['fn', 'layer2'].map((layer) => ({
        layer: layer as 'fn' | 'layer2',
        slots: { 2: key },
        provenance: 'device',
      })),
    );
    for (const state of await driver.getFnLayers()) expect(state.slots[2]).toEqual(key);
  });

  it('round trips a split macro and detects missed writes', async () => {
    const sim = new NizSimulator();
    const driver = await open(sim);
    const tap = (down: boolean) => ({ type: 'key' as const, usage: 4, down });
    const events = Array.from({ length: 15 }, () => [
      tap(true),
      tap(false),
      { type: 'delay' as const, ms: 258 },
    ])
      .flat()
      .slice(0, -1);
    const macro = { index: 0, events };
    await driver.setMacros([macro]);
    expect([...sim.frames[0]!.slice(0, 15)]).toEqual([
      0, 240, 1, 1, 2, 1, 1, 0, 0, 0, 57, 43, 200, 1, 2,
    ]);
    expect(await driver.getMacros()).toEqual([macro]);
    await expect(driver.setMacros([{ index: 1, events: [tap(true)] }])).rejects.toThrow();
    sim.frozen = true;
    await expect(driver.setMacros([{ index: 0, events: [] }])).rejects.toThrow(
      ReadbackMismatchError,
    );
    await expect(
      driver.setKeymap({ layer: 'base', slots: { 1: key }, provenance: 'device' }),
    ).rejects.toThrow(ReadbackMismatchError);
  });

  it('reads little-endian counters and checks RGB writes', async () => {
    const sim = new NizSimulator();
    sim.counts.set([1, 2]);
    sim.colors[197] = 37;
    const driver = await open(sim);
    expect((await driver.getDeviceInfo()).fields[0]?.value).toBe('513');
    const color = { r: 7, g: 8, b: 9 };
    await driver.setPerKeyRgb({ 0: color });
    expect([...packets(sim, 224)[0]!.slice(0, 6)]).toEqual([0, 224, 61, 7, 8, 9]);
    expect(packets(sim, 230)[0]).toEqual(new Uint8Array(64).fill(230));
    expect((await driver.getPerKeyRgb())[0]).toEqual(color);
    expect(sim.colors[197]).toBe(37);
    await expect(driver.setPerKeyRgb({ 1: { ...color, r: 256 } })).rejects.toThrow();
    sim.frozen = true;
    await expect(driver.setPerKeyRgb({ 1: color })).rejects.toThrow(ReadbackMismatchError);
  });
});
