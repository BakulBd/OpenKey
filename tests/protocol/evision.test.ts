import { describe, expect, it } from 'vitest';
import { MemoryStateStore, PacketLog, runTransaction, usedRgbFields } from '@openkey/core';
import { createDefaultRegistry, evision, openDriver } from '@openkey/protocols';

const { EVisionSimulator, CUSTOM_MODE, packet } = evision;

async function connect(sim = new EVisionSimulator()) {
  const registry = createDefaultRegistry();
  const group = sim.device.group();
  const detection = await registry.detect(group, { level: 'handshake' });
  const kb = await openDriver(group, detection, {
    registry,
    log: new PacketLog(),
    store: new MemoryStateStore(),
  });
  return { sim, detection, driver: kb.driver as InstanceType<typeof evision.EVisionDriver> };
}

describe('EVision keyboards', () => {
  it('builds packets with the 16-bit sum checksum over bytes 3–63', () => {
    const p = packet(0x06, 8, 0, [6, 4, 2, 0, 0, 255, 0, 0]);
    expect([...p.subarray(2, 7)]).toEqual([0x06, 8, 0, 0, 0]);
    const sum = 0x06 + 8 + 6 + 4 + 2 + 255;
    expect([p[0], p[1]]).toEqual([sum & 0xff, sum >> 8]);
    expect(() => packet(0x07, 0, 0, [])).toThrow(/not sent/);
  });

  it('identifies a listed board without sending anything and sets an effect', async () => {
    const { detection, driver, sim } = await connect();
    expect(detection.selected).toMatchObject({
      protocolId: 'evision',
      identification: 'identified',
    });
    expect(sim.packets).toEqual([]);
    await driver.setRgbConfig({
      effect: 0x05,
      color: { r: 0, g: 0, b: 255 },
      colorful: false,
      brightness: 3,
      speed: 4,
      direction: 'right',
    });
    expect([...sim.params]).toEqual([0x05, 3, 1, 1, 0, 0, 0, 255]);
  });

  it('writes the 126-LED colour table and switches to custom mode', async () => {
    const { driver, sim } = await connect();
    const w = driver.getLayout().keys.find((k) => k.id === 'W')!;
    expect(w.light).toBe(44);
    await driver.setPerKeyRgb({ 44: { r: 9, g: 8, b: 7 } });
    expect([...sim.colors.subarray(44 * 3, 44 * 3 + 3)]).toEqual([9, 8, 7]);
    expect(sim.packets.filter((p) => p[2] === 0x11)).toHaveLength(7);
    expect(sim.params[0]).toBe(CUSTOM_MODE);
  });

  it('shows the AJAZZ AK820 wired RGB with its own 82-key map and knob', async () => {
    const { driver, sim } = await connect(
      new EVisionSimulator({ vendorId: 0x320f, productId: 0x505b, productName: 'USB KEYBOARD' }),
    );
    expect((await driver.getDeviceInfo()).model).toBe('AJAZZ AK820 (wired RGB)');
    const layout = driver.getLayout();
    expect(layout.keys).toHaveLength(82);
    expect(layout.extras?.map((e) => e.kind)).toEqual(['knob']);
    // Indices from the official driver's picture, where this board differs from the full-size map.
    const light = (label: string, y: number) =>
      layout.keys.find((k) => k.label === label && k.y === y)?.light;
    expect(light('Esc', 0)).toBe(0);
    expect(light('Del', 0)).toBe(56);
    expect(light('Enter', 3.25)).toBe(75);
    expect(light('↑', 4.25)).toBe(96);
    expect(light('Fn', 5.25)).toBe(110);
    expect(light('→', 5.25)).toBe(115);
    await driver.setPerKeyRgb({ 96: { r: 1, g: 2, b: 3 } });
    expect([...sim.colors.subarray(96 * 3, 96 * 3 + 3)]).toEqual([1, 2, 3]);
    expect(driver.getCapabilities().perKeyRgb.value).toMatch(/82 keys/);
  });
});

describe('second-generation EVision keyboards', () => {
  const { V2_BOARDS } = evision.v2;
  const effect = {
    effect: 0x02,
    color: { r: 10, g: 20, b: 30 },
    colorful: false,
    brightness: 3,
    speed: 4,
    direction: 'right' as const,
  };

  async function connectV2(sim = new evision.EVisionV2Simulator(V2_BOARDS[2])) {
    const registry = createDefaultRegistry();
    const group = sim.device.group();
    const detection = await registry.detect(group, { level: 'handshake' });
    const kb = await openDriver(group, detection, {
      registry,
      log: new PacketLog(),
      store: new MemoryStateStore(),
    });
    return { sim, detection, driver: kb.driver };
  }

  it('is identified by its own answer, not by its USB ID', async () => {
    const { detection } = await connectV2();
    expect(detection.selected).toMatchObject({
      protocolId: 'evision-v2',
      identification: 'identified',
    });
    const silent = new evision.EVisionV2Simulator(V2_BOARDS[2], 0);
    const other = await createDefaultRegistry().detect(silent.device.group(), {
      level: 'handshake',
    });
    expect(other.selected).toBeFalsy();
  });

  it('writes an effect to the active profile and reads the same values back', async () => {
    const { sim, driver } = await connectV2();
    await driver.setRgbConfig(effect);
    // Profile 1 starts at 0x41: mode, brightness, speed (0 is fastest), direction, random, R, G, B.
    expect([...sim.config.subarray(0x41, 0x49)]).toEqual([0x02, 3, 1, 0, 0, 10, 20, 30]);
    expect(await driver.getRgbConfig()).toEqual(effect);
    expect(sim.config[0x01], 'other profiles are untouched').toBe(0x04);
    expect(sim.open).toBe(false);
    await driver.setRgbConfig({ ...effect, effect: 0x0c, direction: 'up', colorful: true });
    expect(await driver.getRgbConfig()).toMatchObject({ direction: 'up', colorful: true });
  });

  it('keeps bytes it does not know, and the colour of the Surmount effect', async () => {
    const { sim, driver } = await connectV2();
    sim.config.set([0x11, 4, 3, 0, 0, 0, 0, 0, 0, 7, 7], 0x41);
    sim.config[0x41 + 0x11] = 2;
    await driver.setRgbConfig({ ...effect, effect: 0x11 });
    expect([sim.config[0x41 + 9], sim.config[0x41 + 0x11]]).toEqual([7, 2]);
    await driver.setRgbConfig(effect);
    expect([sim.config[0x41 + 9], sim.config[0x41 + 0x11]]).toEqual([7, 0]);
  });

  it('stores per-key colours in the current set and leaves the logo LEDs alone', async () => {
    const { sim, driver } = await connectV2();
    const set = 512 * 2;
    sim.colours.set([1, 2, 3], set + 6 * 3); // slot 6 has no key
    const w = driver.getLayout().keys.find((k) => k.label === 'W')!.light!;
    await driver.setPerKeyRgb({ [w]: { r: 9, g: 8, b: 7 } });
    expect([...sim.colours.subarray(set + w * 3, set + w * 3 + 3)]).toEqual([9, 8, 7]);
    expect([...sim.colours.subarray(set + 18, set + 21)]).toEqual([1, 2, 3]);
    expect([sim.config[0x41], sim.config[0x41 + 0x19]]).toEqual([0x14, 2]);
    expect((await driver.getPerKeyRgb())[w]).toEqual({ r: 9, g: 8, b: 7 });
  });

  it('reports a refused write and still ends the transaction', async () => {
    const { sim, driver } = await connectV2();
    sim.failWrite = 3;
    await expect(driver.setRgbConfig(effect)).rejects.toThrow(/refused command 6 \(code 3\)/);
    expect(sim.open).toBe(false);
    expect(sim.config[0x41]).toBe(0x04);
  });

  it('ends the transaction when the answer to begin is lost', async () => {
    const { sim, driver } = await connectV2();
    sim.mute = evision.v2.V2Cmd.BEGIN;
    await expect(driver.setRgbConfig(effect)).rejects.toThrow(/did not answer command 1/);
    expect(sim.open).toBe(false);
    expect(sim.commands.at(-1)).toBe(evision.v2.V2Cmd.END);
  });

  it('does not call a change stored when the keyboard keeps another effect', async () => {
    const { sim, driver } = await connectV2();
    sim.keepEffect = true;
    await expect(driver.setPerKeyRgb({})).rejects.toThrow(/kept another effect/);
  });

  it('finishes a running change before it disconnects', async () => {
    const { sim, driver } = await connectV2();
    const change = driver.setRgbConfig(effect);
    await driver.disconnect();
    await change;
    expect(sim.open).toBe(false);
    expect(sim.config[0x41]).toBe(effect.effect);
  });

  it('repairs an invalid profile selector and refuses an impossible LED count', async () => {
    const { sim, driver } = await connectV2();
    sim.config[0] = 0xff;
    await driver.setRgbConfig(effect);
    expect([sim.config[0], sim.config[1]]).toEqual([0, effect.effect]);
    const wide = new evision.EVisionV2Simulator(V2_BOARDS[2], 171);
    const found = await createDefaultRegistry().detect(wide.device.group(), { level: 'handshake' });
    expect(found.selected).toBeFalsy();
  });

  it('compares only the settings an effect uses', async () => {
    const { driver } = await connectV2();
    const still = { ...effect, effect: 0x06, direction: 'up' as const };
    const r = await runTransaction(
      {
        label: 'Lighting',
        acknowledged: true,
        normalize: (c) => usedRgbFields(c, driver.getRgbEffects()),
        apply: (c) => driver.setRgbConfig(c),
        readbackFromDevice: () => driver.getRgbConfig(),
      },
      undefined,
      still,
    );
    expect(r.outcome).toBe('VERIFIED');
  });

  it.each(V2_BOARDS.map((b) => [b.model, b] as const))('draws the %s', async (_name, board) => {
    const { driver } = await connectV2(new evision.EVisionV2Simulator(board));
    const { keys, width, height } = driver.getLayout();
    const count = { 0x0012: 104, 0x5041: 105, 0x50f6: 82 }[board.productId];
    expect(keys).toHaveLength(count!);
    expect(new Set(keys.map((k) => k.light)).size).toBe(keys.length);
    expect(new Set(keys.map((k) => k.id)).size).toBe(keys.length);
    for (const k of keys) {
      expect(k.x + k.w).toBeLessThanOrEqual(width + 0.01);
      expect(k.y + k.h).toBeLessThanOrEqual(height + 0.01);
    }
  });
});
