import { describe, expect, it } from 'vitest';
import { MemoryStateStore, PacketLog } from '@openkey/core';
import { createDefaultRegistry, openDriver, semico } from '@openkey/protocols';

async function connect(
  sim = new semico.SemicoSimulator(),
  sleep: (ms: number) => Promise<void> = async () => undefined,
) {
  const registry = createDefaultRegistry();
  const group = sim.device.group();
  const detection = await registry.detect(group, { level: 'handshake' });
  const kb = await openDriver(group, detection, {
    registry,
    log: new PacketLog(),
    store: new MemoryStateStore(),
    sleep,
  });
  return { sim, detection, driver: kb.driver as InstanceType<typeof semico.SemicoDriver> };
}

const cfg = (effect: number, brightness = 5, speed = 4) => ({
  effect,
  color: { r: 0, g: 0, b: 0 },
  colorful: false,
  brightness,
  speed,
  direction: 'right' as const,
});

describe('SEMICO firmware (AJAZZ AK992)', () => {
  it('identifies the AK992 from the vendor model list without sending anything', async () => {
    const { detection, sim } = await connect();
    expect(detection.selected).toMatchObject({
      protocolId: 'semico-lighting',
      identification: 'identified',
    });
    expect(sim.device.traffic).toEqual([]);
  });

  it('sends the vendor mode packet and remembers what it wrote', async () => {
    const { driver, sim } = await connect();
    await driver.setRgbConfig(cfg(3, 5, 4));
    expect([...sim.packets[0]!]).toEqual([0xff, 0xff, 0x02, 0x04, 0x03, 0x00, 0x00]);
    expect((await driver.getRgbConfig()).effect).toBe(3);
  });

  it('waits a second between mode changes to spare the keyboard’s memory', async () => {
    const waits: number[] = [];
    const { driver } = await connect(undefined, async (ms: number) => void waits.push(ms));
    await driver.setRgbConfig(cfg(1));
    await driver.setRgbConfig(cfg(5));
    expect(waits).toHaveLength(1);
    expect(waits[0]).toBeGreaterThan(900);
  });

  it('refuses modes the firmware does not have', async () => {
    const { driver, sim } = await connect();
    await expect(driver.setRgbConfig(cfg(21))).rejects.toThrow(/not one of/);
    expect(sim.packets).toEqual([]);
  });
});

describe('SEMICO firmware (AJAZZ AK820, wired single colour)', () => {
  const ak820 = () => connect(new semico.SemicoSimulator(semico.AK820));

  it('is identified from its USB ID and offers its own 19 effects', async () => {
    const { detection, sim, driver } = await ak820();
    expect(detection.selected?.protocolId).toBe('semico-lighting');
    expect(sim.device.traffic).toEqual([]);
    expect(driver.model).toBe('AJAZZ AK820 (wired, single colour)');
    const { effects, brightness, customEffect } = driver.getRgbEffects();
    expect(effects).toHaveLength(19);
    expect(effects.some((e) => e.id === 2)).toBe(false);
    expect(brightness).toEqual({ min: 0, max: 4 });
    expect(customEffect).toBeUndefined();
    // The factory lighting its source found, until something is written.
    expect(await driver.getRgbConfig()).toMatchObject({ effect: 5, brightness: 4, speed: 4 });
  });

  it('sends the brightness itself, with 0 for off', async () => {
    const { driver, sim } = await ak820();
    await driver.setRgbConfig(cfg(5, 4, 4));
    await driver.setRgbConfig(cfg(5, 0, 4));
    expect(sim.packets.map((p) => [...p])).toEqual([
      [0xff, 0xff, 0x04, 0x04, 0x03, 0x00, 0x00],
      [0xff, 0xff, 0x04, 0x00, 0x03, 0x00, 0x00],
    ]);
    await expect(driver.setRgbConfig(cfg(2))).rejects.toThrow(/not one of/);
  });
});

describe('SEMICO firmware (keyboards known from their Windows drivers)', () => {
  it.each([
    [semico.AK832, 5, 'ff ff 04 04 03 00 00'],
    [semico.F75, 5, 'ff ff 04 04 03 00 00'],
    [semico.AK870, 6, 'ff ff 04 05 03 00 00'],
  ] as const)('sends the driver’s own packet: $model', async (model, brightest, packet) => {
    const { detection, driver, sim } = await connect(new semico.SemicoSimulator(model));
    expect(detection.selected?.protocolId).toBe('semico-lighting');
    expect(sim.packets).toEqual([]);
    expect(driver.getRgbEffects().brightness.max).toBe(brightest);
    await driver.setRgbConfig(cfg(5, brightest, 4));
    expect(Buffer.from(sim.packets[0]!).toString('hex')).toBe(packet.replaceAll(' ', ''));
    await expect(driver.setRgbConfig(cfg(5, brightest + 1, 4))).resolves.toBeUndefined();
    expect(sim.packets[1]![3]).toBe(brightest - 1);
    expect(driver.getLayout().keys.length).toBeGreaterThan(80);
  });
});

describe('SEMICO firmware (AULA F2067)', () => {
  it('sends the report of its source as an output report, with three speeds', async () => {
    const { detection, driver, sim } = await connect(new semico.SemicoSimulator(semico.F2067));
    expect(detection.selected?.protocolId).toBe('semico-lighting');
    const { brightness, speed, effects } = driver.getRgbEffects();
    expect([brightness, speed, effects.length]).toEqual([
      { min: 0, max: 5 },
      { min: 1, max: 3 },
      20,
    ]);
    expect(effects.filter((e) => !e.controls.speed).map((e) => e.name)).toEqual(['Steady']);
    await driver.setRgbConfig(cfg(8, 5, 2));
    await driver.setRgbConfig(cfg(12, 0, 5));
    expect(sim.packets).toEqual([]);
    expect(sim.outputs.map((p) => Buffer.from(p).toString('hex'))).toEqual([
      'ffff0705010000',
      'ffff0b00020000',
    ]);
  });
});
