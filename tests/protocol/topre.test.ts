import { describe, expect, it } from 'vitest';
import {
  Evidence,
  ProtocolError,
  ReadbackMismatchError,
  SafetyLevel,
  TimeoutError,
} from '@openkey/core';
import { ProtocolRegistry, connectKeyboard } from '@openkey/protocols';
import {
  Read,
  TOPRE_MODELS,
  TopreSession,
  TopreSimulator,
  topreProtocol,
} from '../../packages/protocols/src/families/topre/index.js';

const registry = new ProtocolRegistry().register(topreProtocol);
const open = (sim: TopreSimulator) =>
  connectKeyboard(sim.device.group(), { registry, level: 'handshake' });

async function session(sim: TopreSimulator) {
  const t = await sim.device.group().openInterface(sim.device.specs[0]!.info);
  return new TopreSession(t, sim.model, 20);
}

describe('Topre USB', () => {
  it.each([...TOPRE_MODELS])(
    'identifies $productId through its settings channel',
    async (model) => {
      const sim = new TopreSimulator(model);
      const { detection, driver } = await open(sim);
      expect(detection.selected?.protocolId).toBe('topre');
      const info = await driver.getDeviceInfo();
      const rc = model.vendorId === 0x0853;
      expect(info.firmware.version).toBe(rc ? 'A0.12' : 'A2.49');
      expect(info.fields.filter((f) => f.key.startsWith('dip'))).toHaveLength(rc ? 0 : 6);
      expect(driver.getCapabilities().keymap.read).toBe(model.productId === 34 ? 'device' : 'none');
      expect(driver.getCapabilities().keymap.write).toBe(model.productId === 34);
      if (model.productId !== 34) {
        expect(driver.getKeyActionKinds()).toEqual([]);
        await expect(
          driver.setKeymap({ layer: 'base', slots: {}, provenance: 'device' }),
        ).rejects.toThrow();
      }
      const first = sim.device.traffic[0]!;
      expect(first.reportId).toBe(0);
      expect([...first.data]).toEqual([170, 170, 2, ...Array(61).fill(0)]);
      if (rc)
        expect([...sim.device.traffic[1]!.data.slice(0, 6)]).toEqual([170, 170, 193, 0, 1, 0]);
      await driver.disconnect();
    },
  );

  it('requires both the USB pair and report layout', () => {
    const group = new TopreSimulator().device.group();
    const other = { ...group, identity: { ...group.identity, vendorId: 0 } };
    expect(topreProtocol.match(other).applicable).toBe(false);
    group.interfaces[0]!.collections[0]!.outputReports = [];
    expect(topreProtocol.match(group).applicable).toBe(false);
    expect(topreProtocol.probePlan.autoConsent(group).auto).toBe(false);
  });

  it('reads both JIS layers and keeps opaque assignments', async () => {
    const sim = new TopreSimulator();
    sim.switches[0] = sim.mode = 1;
    sim.layers[0]![57] = 0xaa;
    sim.layers[2]![58] = 9;
    const { driver } = await open(sim);
    expect((await driver.getDeviceInfo()).fields).toContainEqual(
      expect.objectContaining({ key: 'dip1', value: 'On' }),
    );
    expect(driver.getLayout().keys.map((k) => k.slot)).toEqual(
      Array.from({ length: 69 }, (_, i) => 69 - i),
    );
    const base = await driver.getKeymap();
    expect(base.slots[57]).toEqual({ kind: 'raw', bytes: [170] });
    expect(base.slots[58]).toMatchObject({ kind: 'raw', bytes: [45, 9] });
    expect(base.slots[68]).toMatchObject({ usage: 30 });
    expect((await driver.getFnLayer()).slots[68]).toMatchObject({ usage: 58 });
    expect(sim.device.traffic.slice(-2).map((t) => [...t.data.slice(0, 7)])).toEqual([
      [170, 170, 135, 0, 2, 1, 1],
      [170, 170, 135, 0, 2, 17, 1],
    ]);
    sim.layers[0]![68] = 4;
    expect((await driver.getKeymap()).slots[68]).toMatchObject({ usage: 4 });
    expect(driver.getCapabilities().fnLayer.write).toBe(true);
    await driver.setKeymap(base);
    expect(sim.layers[0]![68]).toBe(30);
    expect(sim.layers[0]![57]).toBe(0xaa);
    await expect(driver.getKeymap('layer2')).rejects.toThrow();
    await driver.disconnect();
  });

  it('denies unlisted bytes and invalid layer arguments before sending', async () => {
    const sim = new TopreSimulator();
    const s = await session(sim);
    for (let op = 0; op <= 255; op++) {
      if (![2, 5, 6, 9].includes(op)) await expect(s.request(op)).rejects.toThrow(ProtocolError);
    }
    await expect(s.request(Read.layer, 32, 0)).rejects.toThrow(ProtocolError);
    await expect(s.request(Read.layer, 0, 2)).rejects.toThrow(ProtocolError);
    expect(sim.device.traffic).toHaveLength(0);
    await s.transport.close();
  });

  it.each([0, 2, 3, 4, 5, 6, 62])('rejects a bad identity byte at %i', async (index) => {
    const sim = new TopreSimulator();
    sim.corrupt = (r) => {
      r[index] = r[index]! ^ 255;
    };
    await expect(open(sim)).rejects.toThrow();
  });

  it('rejects a refused RC1 ROM read, an invalid profile and broken chunks', async () => {
    const rc = new TopreSimulator(TOPRE_MODELS[3]);
    rc.corrupt = (r) => {
      if (r[2] === Read.romBlock) r[3] = 1;
    };
    await expect(open(rc)).rejects.toThrow();
    const sim = new TopreSimulator();
    sim.mode = 16;
    await expect(open(sim)).rejects.toThrow();
    sim.mode = 0;
    sim.corrupt = (r) => {
      if (r[4] === 0x82) r[5] = 57;
    };
    await expect(open(sim)).rejects.toThrow();
  });

  it('does not retry an ambiguous layer after silence', async () => {
    const sim = new TopreSimulator();
    sim.silent.add(Read.layer);
    const s = await session(sim);
    await expect(s.request(Read.layer, 0, 0)).rejects.toThrow(TimeoutError);
    sim.silent.clear();
    await expect(s.request(Read.layer, 0, 1)).rejects.toThrow(ProtocolError);
    sim.late = new Uint8Array(64);
    sim.late.set([0x55, 0x55, Read.layer, 0, 0x41, 58]);
    expect(await s.profile()).toBe(0);
    expect(sim.device.traffic).toHaveLength(2);
    await s.transport.close();
  });

  it('rejects a malformed late report even for a retired opcode', async () => {
    const sim = new TopreSimulator();
    const s = await session(sim);
    sim.silent.add(Read.switches);
    await expect(s.request(Read.switches)).rejects.toThrow(TimeoutError);
    sim.late = new Uint8Array(64);
    sim.late[2] = Read.switches;
    await expect(s.profile()).rejects.toThrow(ProtocolError);
    await s.transport.close();
  });

  it('keeps both visible layers read-only without shortcut support', async () => {
    const sim = new TopreSimulator();
    sim.shortcuts = false;
    const { driver } = await open(sim);
    expect((await driver.getKeymap()).slots[68]).toMatchObject({ usage: 30 });
    expect((await driver.getFnLayer()).slots[68]).toMatchObject({ usage: 58 });
    expect(driver.getCapabilities().keymap.write).toBe(false);
    await expect(driver.setFnLayer(await driver.getFnLayer())).rejects.toThrow();
    await driver.disconnect();
  });

  it.each(['base' as const, 'fn' as const])(
    'applies and verifies the JIS %s layer',
    async (layer) => {
      const sim = new TopreSimulator();
      sim.mode = 15;
      sim.switches[2] = 1;
      for (const data of sim.layers) {
        data[0] = 93;
        data.fill(173, 70);
      }
      sim.layers[2]![58] = 9;
      sim.layers[3]![69] = 3;
      const { driver } = await open(sim);
      const caps = driver.getCapabilities();
      for (const cap of [caps.keymap, caps.fnLayer])
        expect(cap).toMatchObject({
          write: true,
          confidence: Evidence.INFERRED,
          safety: SafetyLevel.SAFE_PERSISTENT,
        });
      expect(driver.getKeyActionKinds(layer)).toEqual(['keyboard']);
      const expected = sim.layers.map((data) => data.slice());
      expected[layer === 'fn' ? 1 : 0]![68] = 4;
      const key = { kind: 'keyboard', usage: 4, modifiers: 0 } as const;
      await driver.setKeymap({ layer, slots: { 68: key }, provenance: 'device' });
      expect(sim.layers).toEqual(expected);
      expect(sim.switches[2]).toBe(1);
      const packets = sim.device.traffic.map((t) => [...t.data]);
      const start = packets.findIndex((p) => p[2] === 1);
      const packet = (...bytes: number[]) => [
        170,
        170,
        ...bytes,
        ...Array(62 - bytes.length).fill(0),
      ];
      const writes = expected.flatMap((data, i) => [
        packet(134, 65, 59, i < 2 ? 15 : 31, i % 2, ...data.slice(0, 57)),
        packet(134, 130, 59, ...data.slice(57, 116)),
        packet(134, 195, 12, ...data.slice(116)),
      ]);
      expect(packets.slice(start)).toEqual([
        packet(1, 0, 1, 0),
        packet(2),
        packet(5),
        ...writes,
        packet(8, 0, 1, 60),
        packet(4),
        packet(7, 0, 1, 15),
        packet(1, 0, 1, 1),
        packet(6),
        packet(9),
        packet(5),
        packet(135, 0, 2, 15, 0),
        packet(135, 0, 2, 15, 1),
        packet(135, 0, 2, 31, 0),
        packet(135, 0, 2, 31, 1),
      ]);
      expect((await driver.getKeymap(layer)).slots[68]).toEqual(key);
      await driver.disconnect();
    },
  );

  it('refuses locked, uncharted and unsafe edits before starting an apply', async () => {
    const sim = new TopreSimulator();
    sim.layers[3]![54] = 1;
    const { driver } = await open(sim);
    const edit = (slot: number, usage = 4, modifiers = 0) =>
      driver.setKeymap({
        layer: 'fn',
        provenance: 'device',
        slots: { [slot]: { kind: 'keyboard', usage, modifiers } },
      });
    for (const slot of [0, 13, 53, 54, 70, 127])
      await expect(edit(slot)).rejects.toThrow(ProtocolError);
    for (const usage of [0, 2, 4.5, 102, 120, 170, 199, 208, 232, 260])
      await expect(edit(68, usage)).rejects.toThrow(ProtocolError);
    await expect(edit(68, 4, 1)).rejects.toThrow(ProtocolError);
    expect(sim.device.traffic.some((t) => t.data[2] === 1)).toBe(false);
    await driver.disconnect();
  });

  it('reports a changed shortcut byte after an acknowledged commit', async () => {
    const sim = new TopreSimulator();
    const { driver } = await open(sim);
    sim.corrupt = (r) => {
      if (r[2] === 4) sim.layers[3]![127] = 1;
    };
    await expect(
      driver.setKeymap({
        layer: 'base',
        provenance: 'device',
        slots: { 68: { kind: 'keyboard', usage: 4, modifiers: 0 } },
      }),
    ).rejects.toThrow(ReadbackMismatchError);
    await driver.disconnect();
  });

  it('drops only missing DIP information', async () => {
    const sim = new TopreSimulator();
    sim.silent.add(Read.switches);
    const { driver } = await open(sim);
    expect((await driver.getDeviceInfo()).fields.some((f) => f.key.startsWith('dip'))).toBe(false);
    expect(driver.getCapabilities().keymap.read).toBe('device');
    await driver.disconnect();
  });

  it('cannot identify a silent keyboard', async () => {
    const sim = new TopreSimulator();
    sim.silent.add(Read.identity);
    await expect(open(sim)).rejects.toThrow();
  });
});
