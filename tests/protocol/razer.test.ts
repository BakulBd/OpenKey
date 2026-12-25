import { describe, expect, it } from 'vitest';
import { Evidence, MemoryStateStore, PacketLog } from '@openkey/core';
import { createDefaultRegistry, openDriver, razer } from '@openkey/protocols';
import { noSleep } from '../helpers.js';

const { RazerSimulator, Effect, encode, crc } = razer;

async function connect(sim = new RazerSimulator(), sleep: (ms: number) => Promise<void> = noSleep) {
  const registry = createDefaultRegistry();
  const group = sim.device.group();
  const detection = await registry.detect(group, { level: 'handshake' });
  const kb = await openDriver(group, detection, {
    registry,
    log: new PacketLog(),
    store: new MemoryStateStore(),
    sleep,
  });
  return { sim, detection, driver: kb.driver as InstanceType<typeof razer.RazerDriver> };
}

const cfg = (
  effect: number,
  extra: Partial<Parameters<InstanceType<typeof razer.RazerDriver>['setRgbConfig']>[0]> = {},
) => ({
  effect,
  color: { r: 255, g: 0, b: 0 },
  colorful: false,
  brightness: 128,
  speed: 2,
  direction: 'right' as const,
  ...extra,
});

describe('Razer Chroma', () => {
  it('builds reports with the transaction id, size, class, command and XOR checksum', () => {
    const r = encode(0x3f, { cls: 0x0f, id: 0x04, args: [1, 5, 0x80] });
    expect([...r.subarray(0, 11)]).toEqual([0, 0x3f, 0, 0, 0, 3, 0x0f, 0x04, 1, 5, 0x80]);
    expect(r[88]).toBe(crc(r));
    expect(r).toHaveLength(90);
  });

  it('identifies a BlackWidow V3 by its firmware read, waiting through a busy answer', async () => {
    const { detection, driver } = await connect();
    expect(detection.selected).toMatchObject({
      protocolId: 'razer-chroma',
      identification: 'identified',
    });
    expect(driver.firmware).toBe('1.4');
    expect((await driver.getDeviceInfo()).firmware.confidence).toBe(Evidence.OBSERVED);
    expect(driver.model.set).toBe('ext');
    expect(driver.getLayout().keys).toHaveLength(6 * 22);
    await expect(driver.getBattery()).rejects.toThrow(/battery/i);
    expect((await driver.getDeviceInfo()).battery).toBeNull();
  });

  it('sets a stored static effect in the extended command set and reads brightness back', async () => {
    const { driver, sim } = await connect();
    await driver.setRgbConfig(cfg(Effect.STATIC));
    expect(sim.effect).toEqual([1, 5, 1, 0, 0, 1, 255, 0, 0]);
    expect(sim.brightness).toBe(128);
    expect(await driver.getRgbConfig()).toMatchObject({ effect: Effect.STATIC, brightness: 128 });
    await driver.setRgbConfig(cfg(Effect.WAVE, { direction: 'left' }));
    expect(sim.effect).toEqual([1, 5, 4, 2, 0x28, 0]);
  });

  it('uses the standard command set on older boards, and does not offer starlight there', async () => {
    const { driver, sim } = await connect(
      new RazerSimulator({
        vendorId: 0x1532,
        productId: 0x0203,
        productName: 'Razer BlackWidow Chroma',
      }),
    );
    await driver.setRgbConfig(cfg(Effect.BREATHING, { colorful: true }));
    expect(sim.effect).toEqual([3, 3, 0, 0, 0, 0, 0, 0]);
    expect(sim.commands.some((c) => c[6] === 0x03 && c[7] === 0x03)).toBe(true);
    expect(driver.getRgbEffects().effects.some((e) => e.id === Effect.STARLIGHT)).toBe(false);
    await expect(driver.setRgbConfig(cfg(Effect.STARLIGHT))).rejects.toThrow(/not offered/);
  });

  it('paints the LED matrix row by row and switches to the custom frame', async () => {
    const { driver, sim } = await connect();
    await driver.setPerKeyRgb({ 23: { r: 1, g: 2, b: 3 } });
    expect(sim.frame.size).toBe(6);
    expect(sim.frame.get(1)!.slice(3, 6)).toEqual([1, 2, 3]);
    expect(sim.effect.slice(0, 3)).toEqual([0, 0, 8]);
  });

  const board = (productId: number) =>
    new RazerSimulator({ vendorId: 0x1532, productId, productName: 'Razer' });
  const header = (d: Uint8Array) => [d[1], d[5], d[6], d[7]];

  it.each([0x0203, 0x0257])('preserves legacy reports for %i', async (pid) => {
    const { driver, sim } = await connect(board(pid));
    const ext = pid === 0x0257;
    const packet = (cls: number, id: number, ...args: number[]) => {
      const d = new Uint8Array(90);
      d.set([0, 0x3f, 0, 0, 0, args.length, cls, id, ...args]);
      d[88] = args.reduce((x, v) => x ^ v, args.length ^ cls ^ id);
      return d;
    };
    const brightness = [
      ext ? packet(15, 4, 1, 5, 128) : packet(3, 3, 1, 5, 128),
      ext ? packet(15, 132, 1, 5, 0) : packet(3, 131, 1, 5, 0),
    ];
    sim.commands.length = 0;
    await driver.setRgbConfig(cfg(Effect.STATIC));
    await driver.setRgbConfig(cfg(Effect.WAVE));
    await driver.setPerKeyRgb({ 0: { r: 1, g: 2, b: 3 } });
    const rows = Array.from({ length: ext ? 5 : 6 }, (_, i) => {
      const rgb = Array<number>(ext ? 45 : 66).fill(0);
      if (!i) rgb.splice(0, 3, 1, 2, 3);
      return ext ? packet(15, 3, 0, 0, i, 0, 14, ...rgb) : packet(3, 11, 255, i, 0, 21, ...rgb);
    });
    expect(sim.commands).toEqual([
      ext ? packet(15, 2, 1, 5, 1, 0, 0, 1, 255, 0, 0) : packet(3, 10, 6, 255, 0, 0),
      ...brightness,
      ext ? packet(15, 2, 1, 5, 4, 1, 40, 0) : packet(3, 10, 1, 1),
      ...brightness,
      ...rows,
      ext ? packet(15, 2, 0, 0, 8, 0, 0, 0, 0, 0, 0, 0, 0, 0) : packet(3, 10, 5, 0),
    ]);
  });

  it.each([
    [0x02b0, 5, 15],
    [0x02cf, 6, 22],
    [0x02ea, 6, 22],
    [0x02b9, 5, 14],
    [0x02ba, 5, 14],
    [0x02cd, 6, 16],
    [0x0269, 5, 15],
    [0x0235, 0, 0],
    [0x0237, 6, 22],
    [0x021f, 6, 22],
    [0x022c, 6, 22],
    [0x0204, 1, 12],
    [0x02e3, 5, 16],
    [0x0214, 6, 22],
    [0x0217, 6, 22],
  ] as [number, number, number][])('connects and checks power for %i', async (pid, rows, cols) => {
    const waits: number[] = [];
    const { driver, sim, detection } = await connect(board(pid), async (ms) => {
      waits.push(ms);
    });
    expect(detection.selected?.protocolId).toBe('razer-chroma');
    expect(driver.model).toMatchObject({ rows, cols });
    expect(sim.commands.every((d) => d[7] === 0x83 || d[7] === 0x84)).toBe(true);
    if (pid === 0x02ba) expect(waits).toContain(4.9);
    sim.commands.length = 0;
    sim.battery = 153;
    sim.charging = true;
    const info = await driver.getDeviceInfo();
    expect(info.firmware).toMatchObject({ version: null, confidence: Evidence.UNKNOWN });
    if ([0x02b9, 0x02ba, 0x02cd].includes(pid)) {
      const tid = pid === 0x02ba ? 0x9f : 0x1f;
      expect(sim.commands.map(header)).toEqual([
        [tid, 2, 7, 0x80],
        [tid, 2, 7, 0x84],
      ]);
      expect(info.battery).toEqual({ level: 60, charging: true });
      expect(driver.getCapabilities().battery.read).toBe('device');
      sim.battery = null;
      expect((await driver.getDeviceInfo()).battery).toBeNull();
    } else {
      expect(info.battery).toBeNull();
      expect(sim.commands).toHaveLength(0);
    }
  });

  it.each([0x02cf, 0x02ea])('queries storage once for both writes on %i', async (pid) => {
    const { driver, sim } = await connect(board(pid));
    for (const profile of [3, null]) {
      sim.activeProfile = profile;
      sim.commands.length = 0;
      await driver.setRgbConfig(cfg(Effect.STATIC));
      expect(sim.commands.map(header)).toEqual([
        [31, 1, 5, 132],
        [31, 9, 15, 2],
        [31, 3, 15, 4],
        [255, 3, 3, 131],
      ]);
      expect(sim.commands.map((d) => d[8])).toEqual([0, profile ?? 1, profile ?? 1, 1]);
    }
    sim.commands.length = 0;
    await driver.setPerKeyRgb({});
    expect(sim.commands.some((d) => d[6] === 5)).toBe(false);
    expect(sim.effect.slice(0, 3)).toEqual([0, 0, 8]);
  });

  it.each([0x02b0, 0x0269, 0x021f, 0x022c])('uses zero-based waves for %i', async (pid) => {
    const { driver, sim } = await connect(board(pid));
    await driver.setRgbConfig(cfg(Effect.WAVE));
    expect(sim.effect[3]).toBe(0);
    if (pid === 0x02b0) expect(header(sim.commands.at(-1)!)).toEqual([255, 3, 3, 131]);
    await driver.setRgbConfig(cfg(Effect.WAVE, { direction: 'left' }));
    expect(sim.effect[3]).toBe(1);
  });

  it.each([0x0237, 0x02e3])('routes individual effects and frames for %i', async (pid) => {
    const { driver, sim } = await connect(board(pid));
    const essential = pid === 0x0237;
    for (const { id } of driver.getRgbEffects().effects) {
      sim.commands.length = 0;
      await driver.setRgbConfig(cfg(id));
      const cmd = sim.commands.at(-3)!;
      const standard = essential && [3, 5, 6, 7].includes(id);
      const tid = essential ? 63 : id === Effect.STATIC || id === Effect.REACTIVE ? 63 : 31;
      expect([cmd[1], cmd[6], cmd[7]]).toEqual(standard ? [255, 3, 10] : [tid, 15, 2]);
      if (id === Effect.CUSTOM)
        expect(header(sim.commands[0]!)).toEqual(essential ? [255, 70, 3, 11] : [31, 71, 15, 3]);
    }
  });

  it.each([0x0214, 0x0217, 0x0237])(
    'rejects undocumented standard starlight without sending a report on %i',
    async (pid) => {
      const { driver, sim } = await connect(board(pid));
      expect(driver.getRgbEffects().effects.map((e) => e.id)).not.toContain(Effect.STARLIGHT);
      sim.commands.length = 0;
      await expect(driver.setRgbConfig(cfg(Effect.STARLIGHT))).rejects.toThrow(/not offered/);
      expect(sim.commands).toHaveLength(0);
    },
  );

  it('writes one linear DeathStalker frame', async () => {
    const { driver, sim } = await connect(board(0x0204));
    sim.commands.length = 0;
    await driver.setPerKeyRgb({ 11: { r: 1, g: 2, b: 3 } });
    expect(sim.commands.map(header)).toEqual([
      [255, 50, 3, 12],
      [255, 2, 3, 10],
    ]);
    expect([...sim.commands[0]!.slice(8, 10)]).toEqual([0, 11]);
    expect(sim.frame.get(0)?.slice(33)).toEqual([1, 2, 3]);
  });

  it('sends every Joro row and selector without reading', async () => {
    const { driver, sim } = await connect(board(0x02cd));
    expect(driver.getCapabilities().perKeyRgb.acknowledged).toBe(false);
    const reads = sim.reads;
    sim.commands.length = 0;
    await driver.setPerKeyRgb({});
    expect(sim.reads).toBe(reads);
    expect(sim.frame.size).toBe(6);
    expect(sim.commands.map(header)).toEqual([
      ...Array.from({ length: 6 }, () => [31, 71, 15, 3]),
      [31, 12, 15, 2],
    ]);
  });

  it('limits the Lite to three effects and rejects custom writes', async () => {
    const { driver, sim } = await connect(board(0x0235));
    const catalog = driver.getRgbEffects();
    expect(catalog.effects.map((e) => e.id)).toEqual([Effect.STATIC, Effect.BREATHING, Effect.OFF]);
    expect(catalog.customEffect).toBeUndefined();
    expect(driver.getCapabilities().perKeyRgb.write).toBe(false);
    sim.commands.length = 0;
    await expect(driver.setPerKeyRgb({})).rejects.toThrow();
    await expect(driver.setRgbConfig(cfg(Effect.CUSTOM))).rejects.toThrow();
    expect(sim.commands).toHaveLength(0);
  });

  it('asks before probing a Razer device it does not list', async () => {
    const sim = new RazerSimulator({
      vendorId: 0x1532,
      productId: 0x0084,
      productName: 'Razer DeathAdder',
    });
    await createDefaultRegistry().detect(sim.device.group(), { level: 'handshake' });
    expect(sim.commands).toEqual([]);
  });
});
