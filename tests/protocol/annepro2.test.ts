import { describe, expect, it } from 'vitest';
import { Evidence, ProtocolError, TimeoutError } from '@openkey/core';
import { ProtocolRegistry, connectKeyboard } from '@openkey/protocols';
import {
  AnnePro2Session,
  AnnePro2Simulator,
  annePro2Protocol,
  encodeFrame,
} from '../../packages/protocols/src/families/annepro2/index.js';

const registry = new ProtocolRegistry().register(annePro2Protocol);
const color = { r: 17, g: 34, b: 51 };

async function open(sim = new AnnePro2Simulator()) {
  const waits: number[][] = [];
  const { driver } = await connectKeyboard(sim.device.group(), {
    registry,
    level: 'handshake',
    sleep: async (ms) => {
      waits.push([sim.device.traffic.length, ms]);
    },
  });
  return { sim, driver, waits };
}

describe('Anne Pro 2', () => {
  it.each([
    [0x04d9, 0x8008],
    [0x04d9, 0xa292],
    [0x04d9, 0xa293],
    [0x3311, 0xa297],
  ])('connects without traffic for %i/%i', async (vendorId, productId) => {
    const { driver, sim } = await open(new AnnePro2Simulator({ vendorId, productId }));
    expect(driver.protocolId).toBe('annepro2');
    const caps = driver.getCapabilities();
    for (const cap of [caps.rgb, caps.perKeyRgb])
      expect(cap).toMatchObject({
        read: 'mirror',
        write: true,
        confidence: Evidence.INFERRED,
        acknowledged: false,
      });
    expect(caps.keymap.write).toBe(false);
    await driver.disconnect();
    expect(sim.device.traffic).toEqual([]);
  });

  it('connects when node-hid provides no report sizes and rejects ambiguous interfaces', async () => {
    const sim = new AnnePro2Simulator();
    const spec = sim.device.specs[0]!;
    spec.info.sizesKnown = false;
    spec.info.collections[0]!.outputReports = [];
    const { driver } = await open(sim);
    expect(driver.protocolId).toBe('annepro2');
    await driver.disconnect();
    sim.device.specs.push({ ...spec, info: { ...spec.info } });
    expect(annePro2Protocol.match(sim.device.group()).applicable).toBe(false);
    expect(sim.device.traffic).toEqual([]);
  });

  it('keeps the payload length fixed with a larger output report', async () => {
    const sim = new AnnePro2Simulator();
    sim.device.specs[0]!.info.collections[0]!.outputReports[0]!.size = 64;
    const { driver } = await open(sim);
    await driver.setPerKeyRgb({ 0: color });
    expect(sim.device.traffic.map((packet) => packet.data.length)).toEqual([63, 63, 63, 63, 63]);
    await driver.disconnect();
  });

  it('refuses a mismatched identity, interface or output descriptor', async () => {
    const wrong = new AnnePro2Simulator({ vendorId: 0x3311, productId: 0x8008 });
    await expect(open(wrong)).rejects.toThrow();
    const sim = new AnnePro2Simulator();
    const iface = sim.device.specs[0]!.info;
    iface.interfaceNumber = 0;
    await expect(open(sim)).rejects.toThrow();
    delete iface.interfaceNumber;
    await expect(open(sim)).rejects.toThrow();
    iface.interfaceNumber = 1;
    const report = iface.collections[0]!.outputReports[0]!;
    report.reportId = 1;
    await expect(open(sim)).rejects.toThrow();
    report.reportId = 0;
    report.size = 62;
    await expect(open(sim)).rejects.toThrow();
    expect(sim.device.traffic).toEqual([]);
  });

  it('sends all five parts in matrix order and waits across frame boundaries', async () => {
    const { sim, driver, waits } = await open();
    const keys = driver.getLayout().keys;
    const gaps = [41, 43, 55, 57, 60, 61, 63, 64, 69];
    const cells = Array.from({ length: 70 }, (_, i) => i).filter((i) => !gaps.includes(i));
    expect(keys.map((k) => k.light)).toEqual(cells);
    expect(keys.slice(-4).map((k) => k.id)).toEqual(['RAlt', 'Fn', 'Menu', 'RCtrl']);
    const colors = Object.fromEntries(cells.map((i) => [i, { ...color, r: i }]));
    await driver.setPerKeyRgb(colors);
    expect(await driver.getPerKeyRgb()).toEqual(colors);
    const bytes = new Uint8Array(210);
    for (const i of cells) bytes.set([i, 34, 51], i * 3);
    expect(sim.pixels).toEqual(bytes);
    expect(sim.device.traffic).toHaveLength(5);
    for (const [i, packet] of sim.device.traffic.entries()) {
      const expected = new Uint8Array(63);
      expected.set([123, 16, 65, 80 + i, i === 4 ? 10 : 55, 0, 0, 125, 32, 3, 255, 2]);
      expected.set(bytes.slice(i * 51, i * 51 + 51), 12);
      expect(packet).toMatchObject({ op: 'output', reportId: 0 });
      expect(packet.data).toEqual(expected);
    }
    const solid = { ...(await driver.getRgbConfig()), effect: 1, color };
    await driver.setRgbConfig(solid);
    expect(await driver.getRgbConfig()).toEqual(solid);
    for (const i of cells) bytes.set([17, 34, 51], i * 3);
    expect(sim.pixels).toEqual(bytes);
    expect(waits).toEqual(Array.from({ length: 10 }, (_, i) => [i + 1, 50]));
    await driver.disconnect();
    expect(sim.device.traffic).toHaveLength(10);
  });

  it('rejects invalid colours, holes and altered commands before sending', async () => {
    const { sim, driver } = await open();
    await expect(driver.setPerKeyRgb({ 41: color })).rejects.toThrow(ProtocolError);
    await expect(driver.setPerKeyRgb({ 0: { ...color, b: 256 } })).rejects.toThrow(ProtocolError);
    expect(() => encodeFrame([color])).toThrow(ProtocolError);
    const session = new AnnePro2Session(() => {
      throw new Error('Unexpected transport access');
    });
    for (const offset of [2, 3, 4, 8, 9, 10, 11]) {
      const parts = encodeFrame(Array(70).fill(color));
      parts[4]![offset] = 0;
      await expect(session.send(parts)).rejects.toThrow(ProtocolError);
    }
    expect(sim.device.traffic).toEqual([]);
    await driver.disconnect();
  });

  it('sends and remembers the colours as they were when the write began', async () => {
    const sent: number[][] = [];
    const parts = encodeFrame(Array(70).fill(color)).map((p) => Buffer.from(p));
    const expected = parts.map((p) => [...p]);
    const session = new AnnePro2Session(
      () =>
        ({ sendOutputReport: async (_: number, d: Uint8Array) => void sent.push([...d]) }) as never,
      async () => void parts[4]!.fill(9),
    );
    await session.send(parts);
    expect(sent).toEqual(expected);

    const { driver } = await open();
    const colors = { 0: { ...color } };
    const write = driver.setPerKeyRgb(colors);
    colors[0].r = 1;
    await write;
    expect(await driver.getPerKeyRgb()).toEqual({ 0: color });
    await driver.disconnect();
  });

  it('mirrors silent writes and preserves the previous mirror on transport failure', async () => {
    const { sim, driver } = await open();
    sim.silent = true;
    await driver.setPerKeyRgb({ 0: color });
    expect(sim.pixels).toEqual(new Uint8Array(210));
    sim.device.inject({ kind: 'timeout', op: 'output' });
    await expect(driver.setPerKeyRgb({})).rejects.toThrow(TimeoutError);
    expect(await driver.getPerKeyRgb()).toEqual({ 0: color });
    await driver.disconnect();
  });
});
