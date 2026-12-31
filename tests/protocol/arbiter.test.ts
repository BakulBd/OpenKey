import { describe, expect, it } from 'vitest';
import { Evidence, ProtocolError, ReadbackMismatchError, travelScale } from '@openkey/core';
import { connectKeyboard, ProtocolRegistry } from '@openkey/protocols';
import {
  ALLOWED,
  ARBITER_MODELS,
  ArbiterDriver,
  ArbiterSession,
  ArbiterSimulator,
  arbiterProtocol,
  checksum,
  Op,
} from '../../packages/protocols/src/families/arbiter/index.js';

const registry = new ProtocolRegistry().register(arbiterProtocol);
async function open(sim: ArbiterSimulator) {
  const result = await connectKeyboard(sim.device.group(), { registry, level: 'handshake' });
  return result.driver as ArbiterDriver;
}

describe('Arbiter USB', () => {
  it.each(ARBITER_MODELS)('connects $name on $productId / $page', async (model) => {
    const sim = new ArbiterSimulator(model);
    const driver = await open(sim);
    expect((await driver.getDeviceInfo()).firmware.version).toBe('V0101');
    expect(driver.getLayout().keys).toHaveLength(model.keys);
    expect(driver.getLayerIds()).toHaveLength(model.layers);
    expect(driver.getCapabilities().actuation.confidence).toBe(Evidence.INFERRED);
    const traffic = sim.device.traffic;
    expect([...traffic[0]!.data]).toEqual([0, 2, 0, 0, ...Array(59).fill(0), 0x53]);
    const first = traffic.find((t) => t.data[1] === 0x41)!;
    expect([...first.data]).toEqual([0, 0x41, 0, 1, 0x30, ...Array(58).fill(0), 0xe3]);
    expect(traffic.every((t) => t.reportId === 0 && t.usagePage === model.page)).toBe(true);
    expect(traffic.filter((t) => t.data[1] === 0x5b)).toHaveLength(
      model.keys === 81 ? 6 : model.layers === 2 ? 5 : 3,
    );
    await driver.disconnect();
  });

  it('requires the exact collection even on the shared vendor', () => {
    const group = new ArbiterSimulator(ARBITER_MODELS[2]!).device.group();
    const c = group.interfaces[0]!.collections[0]!;
    const reject = () => {
      expect(arbiterProtocol.match(group).applicable).toBe(false);
      expect(arbiterProtocol.probePlan.autoConsent(group).auto).toBe(false);
    };
    c.usagePage = 0xff01;
    reject();
    c.usagePage = 0xff02;
    c.usage = 2;
    reject();
    c.usage = 1;
    c.inputReports[0]!.size = 32;
    reject();
    c.inputReports[0]!.size = 64;
    group.identity.productId = 0x2094;
    reject();
  });

  it('rejects bad echoes, status, lengths and checksums', async () => {
    for (const index of [1, 2, 3, 63]) {
      const sim = new ArbiterSimulator();
      sim.alter = (_, r) => {
        r[index] = 1;
        if (index !== 63) r[63] = checksum(r);
        return r;
      };
      await expect(open(sim)).rejects.toThrow();
      expect(sim.device.traffic).toHaveLength(1);
    }
  });

  it('rejects a silent probe', async () => {
    const sim = new ArbiterSimulator();
    sim.silent.add(Op.version);
    await expect(open(sim)).rejects.toThrow();
  });

  it('rejects another matrix size before writing', async () => {
    const sim = new ArbiterSimulator();
    sim.alter = (op, r) => {
      if (op === Op.distances) r[4] = 0x40;
      r[63] = checksum(r);
      return r;
    };
    await expect(open(sim)).rejects.toThrow(ProtocolError);
  });

  it('blocks unlisted commands before output', async () => {
    const sim = new ArbiterSimulator();
    const group = sim.device.group();
    const t = await group.openInterface(group.interfaces[0]!);
    const s = new ArbiterSession(t, sim.model);
    expect(ALLOWED.slice().sort((a, b) => a - b)).toEqual([2, 24, 25, 64, 65, 90, 91]);
    await expect(s['exchange'](255, new Uint8Array())).rejects.toThrow(ProtocolError);
    expect(sim.device.traffic).toHaveLength(0);
    await t.close();
  });

  it('drops only the missing table and discards its late reply', async () => {
    const sim = new ArbiterSimulator();
    const group = sim.device.group();
    const iface = group.interfaces[0]!;
    const driver = new ArbiterDriver(group, sim.model, () => group.openInterface(iface), 50);
    sim.silent.add(Op.distances);
    sim.alter = (op, r) => {
      if (op === Op.bindings) {
        const late = r.slice();
        late[1] = 1;
        late[63] = checksum(late);
        sim.device.transportFor(sim.model.page)!.queue.push(late);
      }
      return r;
    };
    await driver.connect();
    expect(driver.getCapabilities().actuation.write).toBe(false);
    expect(driver.getCapabilities().keymap.write).toBe(true);
    await expect(driver.getActuations()).rejects.toThrow();
    await driver.disconnect();
  });

  it('keeps the last travel pair and both layers on the 75 PRO', async () => {
    const sim = new ArbiterSimulator(ARBITER_MODELS.find((m) => m.productId === 0xa001)!);
    sim.distances.set([251, 252], 162);
    sim.bindings.set([88, 99], 0);
    const d = await open(sim);
    const { fromStep } = travelScale(d.travelMm);
    const v = {
      actuationPoint: fromStep(38),
      rtDown: fromStep(24),
      rtUp: fromStep(24),
      continuous: false,
    };
    await d.setActuations({ 80: v });
    expect([...sim.distances.slice(160)]).toEqual([38, 24, 251, 252]);
    expect((await d.getActuations())[80]).toEqual(v);
    await expect(d.setActuations({ 80: { ...v, actuationPoint: fromStep(39) } })).rejects.toThrow();
    await expect(d.setActuations({ 81: v })).rejects.toThrow();
    await expect(d.setActuations({ 0: { ...v, rtUp: 0, rtDown: 0 } })).rejects.toThrow();
    const action = { kind: 'keyboard', usage: 4, modifiers: 0 } as const;
    await d.setKeymap({ layer: 'fn', slots: { 80: action }, provenance: 'device' });
    expect([...sim.bindings.slice(-2)]).toEqual([65, 0]);
    expect([...sim.bindings.slice(0, 2)]).toEqual([88, 99]);
    expect((await d.getFnLayer()).slots[80]).toEqual(action);
    sim.frozen.add(Op.saveBindings);
    await expect(
      d.setKeymap({ layer: 'fn', slots: { 80: { kind: 'default' } }, provenance: 'device' }),
    ).rejects.toThrow(ReadbackMismatchError);
    sim.frozen.add(Op.saveDistances);
    await expect(d.setActuations({ 0: v })).rejects.toThrow(ReadbackMismatchError);
    await d.disconnect();
  });

  it('edits the ISO Delete key and refuses arbitrary codes', async () => {
    const sim = new ArbiterSimulator(ARBITER_MODELS.find((m) => m.productId === 0xa006)!);
    const d = await open(sim);
    expect(d.getLayout().keys[28]!.usage).toBe(76);
    const state = await d.getKeymap();
    state.slots[28] = { kind: 'consumer', usage: 0xcd };
    await d.setKeymap(state);
    expect(sim.bindings[56]).toBe(179);
    state.slots[28] = { kind: 'raw', bytes: [255, 0] };
    await expect(d.setKeymap(state)).rejects.toThrow(ProtocolError);
    state.slots[28] = { kind: 'default' };
    await d.setKeymap(state);
    expect(sim.bindings[56]).toBe(46);
    await d.disconnect();
  });

  it('preserves the palette and checks the full reply after a write', async () => {
    const sim = new ArbiterSimulator();
    sim.lighting[4] = 233;
    const tail = sim.lighting.slice(4);
    const d = await open(sim);
    const config = { ...(await d.getRgbConfig()), effect: 15, speed: 12 };
    await d.setRgbConfig(config);
    expect(await d.getRgbConfig()).toEqual(config);
    expect(sim.lighting.slice(4)).toEqual(tail);
    await expect(d.setRgbConfig({ ...config, effect: 16 })).rejects.toThrow();
    sim.frozen.add(Op.saveLighting);
    await expect(d.setRgbConfig({ ...config, effect: 3 })).rejects.toThrow(ReadbackMismatchError);
    await d.disconnect();
  });
});
