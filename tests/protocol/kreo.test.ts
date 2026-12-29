import { describe, expect, it } from 'vitest';
import { Evidence, MemoryStateStore, PacketLog } from '@openkey/core';
import { ProtocolRegistry } from '../../packages/protocols/src/registry.js';
import { EVisionV2Simulator, v2 } from '../../packages/protocols/src/families/evision/index.js';
import { HIVE_LINK } from '../../packages/protocols/src/families/evision/constants.js';
import { V2Session } from '../../packages/protocols/src/families/evision/v2-session.js';
import { gmk87Protocol } from '../../packages/protocols/src/families/gmk87/index.js';

const protocol = v2.evisionV2Protocol;
const registry = new ProtocolRegistry().register(protocol);
const board = { vendorId: 0x320f, productId: 0x5055, model: 'Evision Kreo Hive RGB' };
const options = () => ({ log: new PacketLog(), store: new MemoryStateStore() });
const rgb = {
  effect: 1,
  brightness: 3,
  speed: 4,
  direction: 'left' as const,
  colorful: true,
  color: { r: 10, g: 20, b: 30 },
};

async function open() {
  const sim = new EVisionV2Simulator(board);
  const group = sim.device.group();
  const report = await registry.detect(group, { level: 'handshake' });
  expect(report.selected?.protocolId).toBe(protocol.id);
  expect(sim.device.traffic[0]).toMatchObject({ reportId: 4, usagePage: 0xff1c });
  expect([...sim.device.traffic[0]!.data]).toEqual([10, 0, 3, 7, ...new Uint8Array(59)]);
  const driver = await protocol.createDriver(group, options());
  await driver.connect();
  return { sim, driver };
}

describe('Kreo Hive 75', () => {
  it.each(['KREO', 'Evision Kreo Hive RGB', 'Zuoya GMK87', ''])('routes "%s"', async (model) => {
    const group = new EVisionV2Simulator({ ...board, model }).device.group();
    const hive = model === 'KREO' || model === board.model;
    expect(protocol.match(group).applicable).toBe(hive);
    expect(protocol.probePlan.autoConsent(group).auto).toBe(hive);
    expect(gmk87Protocol.match(group).applicable).toBe(!hive);
    expect(gmk87Protocol.probePlan.autoConsent(group).auto).toBe(!hive);
    const other = hive ? gmk87Protocol : protocol;
    await expect(other.createDriver(group, options())).rejects.toThrow();
  });

  it('rejects silence and the wrong matrix', async () => {
    for (const slots of [128, 171]) {
      const sim = new EVisionV2Simulator(board, slots);
      if (slots === 128) sim.mute = 3;
      const report = await registry.detect(sim.device.group(), { level: 'handshake' });
      expect(report.selected).toBeFalsy();
    }
  });

  it('sends no command that the notes do not show on a Hive', async () => {
    const sim = new EVisionV2Simulator(board);
    const group = sim.device.group();
    const session = new V2Session(await group.openInterface(group.interfaces[0]!), HIVE_LINK);
    for (const cmd of [0x07, 0x08, 0x09, 0x0d, 0x12, 0x15, 0x1a, 0xaa, 0xb3])
      await expect(session.ask(cmd)).rejects.toThrow(/not known/);
    expect(sim.commands).toEqual([]);
  });

  it('opens a keyboard with damaged settings and repairs the profile number on a write', async () => {
    const { sim, driver } = await open();
    sim.config[0] = 9;
    sim.config.set([0x13, 7, 9, 3, 1], 1);
    expect(await driver.getRgbConfig()).toMatchObject({ effect: 0x13, brightness: 4, speed: 0 });
    await driver.setRgbConfig(rgb);
    expect(sim.config[0]).toBe(0);
    expect(await driver.getRgbConfig()).toEqual(rgb);
    await driver.disconnect();
  });

  it('lights the keys again when they are painted after "off"', async () => {
    const { sim, driver } = await open();
    await driver.setRgbConfig({ ...rgb, effect: driver.getRgbEffects().offEffect! });
    await driver.setPerKeyRgb({ 29: rgb.color });
    expect([...sim.config.slice(65, 67)]).toEqual([0x14, 4]);
    await driver.disconnect();
  });

  it('writes the RGB settings supplied before the caller edits them', async () => {
    const { sim, driver } = await open();
    const config = { ...rgb, color: { ...rgb.color } };
    const pending = driver.setRgbConfig(config);
    Object.assign(config, {
      effect: 19,
      brightness: 0,
      speed: 0,
      direction: 'right',
      colorful: false,
    });
    config.color.r = 255;
    await pending;
    expect([...sim.config.slice(65, 73)]).toEqual([1, 3, 1, 1, 255, 10, 20, 30]);
    await driver.disconnect();
  });

  it('writes only the LED slots and components supplied at call time', async () => {
    const { sim, driver } = await open();
    sim.colours.fill(42);
    const colors = { 122: { ...rgb.color } };
    const pending = driver.setPerKeyRgb(colors);
    colors[122].g = 255;
    Object.assign(colors, { 127: rgb.color });
    await pending;
    const expected = new Uint8Array(sim.colours.length).fill(42);
    expected.set([10, 20, 30], 1024 + 122 * 3);
    expect(sim.colours).toEqual(expected);
    await driver.disconnect();
  });

  it('changes only the lighting fields and represents off with Normal', async () => {
    const { sim, driver } = await open();
    const caps = driver.getCapabilities();
    expect(caps.rgb.confidence).toBe(Evidence.INFERRED);
    expect(caps.perKeyRgb.confidence).toBe(Evidence.INFERRED);
    expect(caps.keymap.write || caps.macros.write).toBe(false);
    sim.config.fill(7, 0x49, 0x53);
    await driver.setRgbConfig(rgb);
    expect(await driver.getRgbConfig()).toEqual(rgb);
    const write = sim.device.traffic.find((p) => p.data[2] === 6)!;
    expect([...write.data.slice(2, 25)]).toEqual([
      6,
      18,
      65,
      0,
      0,
      1,
      3,
      1,
      1,
      255,
      10,
      20,
      30,
      ...new Uint8Array(10).fill(7),
    ]);
    const roll = { ...rgb, effect: 12, direction: 'up' as const, colorful: false };
    await driver.setRgbConfig(roll);
    expect(await driver.getRgbConfig()).toEqual(roll);
    const off = driver.getRgbEffects().offEffect!;
    await driver.setRgbConfig({ ...rgb, effect: off });
    expect([...sim.config.slice(65, 67)]).toEqual([6, 0]);
    expect((await driver.getRgbConfig()).effect).toBe(off);
  });

  it('paints all six Space lights and preserves gaps and other sets', async () => {
    const { sim, driver } = await open();
    const { keys, extras } = driver.getLayout();
    expect(keys).toHaveLength(82);
    expect(new Set(keys.map((k) => k.light)).size).toBe(keys.length);
    expect(extras?.[0]?.kind).toBe('knob');
    expect(keys.find((k) => k.id === 'Del')).toMatchObject({ light: 104, y: 0 });
    sim.colours.fill(42);
    await driver.setPerKeyRgb({ 29: rgb.color, 122: rgb.color });
    expect((await driver.getPerKeyRgb())[122]).toEqual(rgb.color);
    expect(sim.config[65]).toBe(20);
    const expected = new Uint8Array(sim.colours.length).fill(42);
    for (const slot of [29, 37, 45, 53, 61, 69, 122]) expected.set([10, 20, 30], 1024 + slot * 3);
    expect(sim.colours).toEqual(expected);
  });

  it('refuses invalid values and detects a discarded write', async () => {
    const { sim, driver } = await open();
    await expect(driver.setRgbConfig({ ...rgb, effect: 19 })).rejects.toThrow();
    await expect(driver.setRgbConfig({ ...rgb, speed: 6 })).rejects.toThrow();
    await expect(driver.setPerKeyRgb({ 127: rgb.color })).rejects.toThrow();
    expect(sim.commands).not.toContain(6);
    sim.keepEffect = true;
    await expect(driver.setRgbConfig(rgb)).rejects.toThrow(/kept another effect/);
  });
});
