import { describe, expect, it } from 'vitest';
import {
  Evidence,
  MemoryStateStore,
  PacketLog,
  collectBackup,
  restoreBackup,
  runTransaction,
  writeDecision,
} from '@openkey/core';
import type { KeyAction, Macro } from '@openkey/core';
import { createDefaultRegistry, evision, openDriver } from '@openkey/protocols';
import {
  AK992_COLOUR_SET_BYTES,
  AK992_COMMANDS,
  AK992_CUSTOM,
  AK992_PROFILE_BYTES,
} from '../../packages/protocols/src/families/evision/v2-ak992.js';

const { V2Cmd } = evision.v2;
type Driver = InstanceType<typeof evision.v2.Ak992RgbDriver>;
type Simulator = InstanceType<typeof evision.EVisionV2Simulator>;

const WIRED = { vendorId: 0x320f, productId: 0x50c2, model: 'USB Gaming Keyboard ' };
const RECEIVER = { vendorId: 0x320f, productId: 0x50c3, model: 'USB Gaming Keyboard ' };

async function connect(
  board = WIRED,
  prepare: (sim: Simulator) => void = () => undefined,
  store = new MemoryStateStore(),
) {
  const sim = new evision.EVisionV2Simulator(board);
  prepare(sim);
  const registry = createDefaultRegistry();
  const group = sim.device.group();
  const detection = await registry.detect(group, { level: 'handshake' });
  const kb = await openDriver(group, detection, { registry, log: new PacketLog(), store });
  const driver = kb.driver as Driver;
  const key = (id: string) => driver.getLayout().keys.find((k) => k.id === id)!;
  return { sim, detection, driver, key, store };
}

describe('AJAZZ AK992 RGB (EVision v2)', () => {
  it('detects 320F:50C2 wired via handshake, draws 99 keys + knob, and fixes Del/Home LED swap', async () => {
    const { sim, detection, driver, key } = await connect();
    expect(detection.selected).toMatchObject({
      protocolId: 'evision-v2',
      identification: 'identified',
    });
    const info = await driver.getDeviceInfo();
    expect(info.model).toBe('AJAZZ AK992 RGB');
    expect(info.transport).toBe('usb');
    expect(info.battery).toEqual({ level: 100, charging: null });

    const { keys, width, height, extras } = driver.getLayout();
    expect(keys).toHaveLength(99);
    expect(extras?.map((e) => e.kind)).toEqual(['knob']);
    // Firmware reports Del (slot 101) -> LED 102 and Home (slot 102) -> LED 101; driver corrects it.
    expect(sim.leds[101]).toBe(102);
    expect(sim.leds[102]).toBe(101);
    expect(key('Del')).toMatchObject({ slot: 101, light: 101 });
    expect(key('Home')).toMatchObject({ slot: 102, light: 102 });
    expect(key('PrtSc')).toMatchObject({ slot: 13, light: 13 });
    expect(key('W')).toMatchObject({ slot: 30, light: 30 });
    expect(key('Fn')).toMatchObject({ slot: -1, light: 80 });

    expect(new Set(keys.map((k) => k.light)).size).toBe(99);
    expect(keys.filter((k) => k.slot >= 0)).toHaveLength(98);
    for (const k of keys) {
      expect(k.x + k.w).toBeLessThanOrEqual(width + 0.01);
      expect(k.y + k.h).toBeLessThanOrEqual(height + 0.01);
    }

    const caps = driver.getCapabilities();
    expect(caps.rgb.confidence).toBe(Evidence.OBSERVED);
    expect(caps.perKeyRgb.confidence).toBe(Evidence.OBSERVED);
    expect(caps.pollingRate.confidence).toBe(Evidence.OBSERVED);
    expect(caps.battery.confidence).toBe(Evidence.OBSERVED);
    expect(caps.keymap.confidence).toBe(Evidence.OBSERVED);
    expect(caps.macros.confidence).toBe(Evidence.OBSERVED);
    // Writes remain behind OpenKey's experimental opt-in on real hardware.
    expect(writeDecision(caps.rgb, { simulated: false, experimentalEnabled: false }).kind).toBe(
      'experimental',
    );
    expect(
      writeDecision(caps.perKeyRgb, { simulated: false, experimentalEnabled: false }).kind,
    ).toBe('experimental');
    expect(sim.open).toBe(false);
  });

  it('writes full 29-byte profile blocks and reads back RGB effects identically', async () => {
    const { sim, driver } = await connect();
    const initial = await driver.getRgbConfig();
    expect(initial).toEqual({
      effect: 8,
      brightness: 4,
      speed: 3,
      direction: 'left',
      colorful: true,
      color: { r: 255, g: 0, b: 0 },
    });

    const next = {
      effect: 2,
      brightness: 3,
      speed: 4,
      direction: 'right' as const,
      colorful: false,
      color: { r: 10, g: 20, b: 30 },
    };
    await driver.setRgbConfig(next);
    // Whole 29-byte profile block at offset 0: profile=0, mode=2, bright=3, speed=4-4=0, dir=0, multi=0, RGB
    expect([...sim.config.subarray(0, 9)]).toEqual([0, 2, 3, 0, 0, 0, 10, 20, 30]);
    expect(sim.config[AK992_PROFILE_BYTES], 'profile 1 byte 29 untouched').toBe(0xff);
    expect(await driver.getRgbConfig()).toEqual(next);

    // Every WRITE_CONFIG packet must target offset 0 with 29 bytes (no partial offset-1 writes).
    const configWrites = sim.device.traffic.filter((p) => p.data[2] === V2Cmd.WRITE_CONFIG);
    expect(configWrites.length).toBeGreaterThan(0);
    for (const pkt of configWrites) {
      expect(pkt.data[3]).toBe(AK992_PROFILE_BYTES);
      expect(pkt.data[4]! | (pkt.data[5]! << 8)).toBe(0);
    }

    // AK992 firmware stalls its LED engine if READ_CONFIG (0x05) is sent inside BEGIN..END.
    expect(sim.readInsideTx).toEqual([]);
    const writeStart = sim.commands.indexOf(V2Cmd.WRITE_CONFIG);
    expect(sim.commands[writeStart - 1]).toBe(V2Cmd.BEGIN);
    expect(sim.commands[writeStart + 1]).toBe(V2Cmd.END);
  });

  it('reads factory WASD red and paints per-key RGB using custom mode 0x13 and colour set byte 25', async () => {
    const { sim, driver, key } = await connect();
    const factoryColors = await driver.getPerKeyRgb();
    expect(factoryColors[key('W').light!]).toEqual({ r: 255, g: 0, b: 0 });
    expect(factoryColors[key('A').light!]).toEqual({ r: 255, g: 0, b: 0 });
    expect(factoryColors[key('Esc').light!]).toEqual({ r: 0, g: 0, b: 0 });

    const esc = key('Esc').light!;
    const del = key('Del').light!;
    const home = key('Home').light!;
    const paint = {
      [esc]: { r: 0, g: 255, b: 0 },
      [del]: { r: 0, g: 0, b: 255 },
      [home]: { r: 255, g: 255, b: 0 },
    };
    await driver.setPerKeyRgb(paint);
    expect(sim.config[1]).toBe(AK992_CUSTOM);
    expect(sim.config[25]).toBe(0);
    expect(sim.readInsideTx).toEqual([]);
    // WRITE_COLOURS (0x0B) runs outside BEGIN..END before the 0x01 -> 0x06 -> 0x02 config write.
    const lastColWrite = sim.commands.lastIndexOf(V2Cmd.WRITE_COLOURS);
    const lastBegin = sim.commands.lastIndexOf(V2Cmd.BEGIN);
    const lastCfgWrite = sim.commands.lastIndexOf(V2Cmd.WRITE_CONFIG);
    expect(lastColWrite).toBeGreaterThan(-1);
    expect(lastColWrite).toBeLessThan(lastBegin);
    expect(lastBegin).toBeLessThan(lastCfgWrite);

    const stored = await driver.getPerKeyRgb();
    expect(stored[esc]).toEqual({ r: 0, g: 255, b: 0 });
    expect(stored[del]).toEqual({ r: 0, g: 0, b: 255 });
    expect(stored[home]).toEqual({ r: 255, g: 255, b: 0 });
    expect(stored[key('W').light!]).toEqual({ r: 0, g: 0, b: 0 });

    // Non-zero custom colour-set index uses 0x180 (384 B) stride matching the official driver.
    sim.config[25] = 2;
    await driver.setPerKeyRgb({ [esc]: { r: 12, g: 34, b: 56 } });
    const set2Writes = sim.device.traffic.filter(
      (p) =>
        p.data[2] === V2Cmd.WRITE_COLOURS &&
        (p.data[4]! | (p.data[5]! << 8)) >= AK992_COLOUR_SET_BYTES,
    );
    expect(set2Writes[0]!.data[4]! | (set2Writes[0]!.data[5]! << 8)).toBe(
      2 * AK992_COLOUR_SET_BYTES,
    );
    expect([
      ...sim.colours.subarray(2 * AK992_COLOUR_SET_BYTES, 2 * AK992_COLOUR_SET_BYTES + 3),
    ]).toEqual([12, 34, 56]);

    await expect(driver.setPerKeyRgb({ 127: { r: 1, g: 2, b: 3 } })).rejects.toThrow(/Unknown key/);
  });

  it('reads and updates polling rate, Win lock, NKRO and arrow swap in the 29-byte block', async () => {
    const { sim, driver } = await connect();
    expect(await driver.getSystemSettings()).toEqual({
      disableWinKey: false,
      nKeyRollover: true,
      swapArrows: false,
      pollingRateHz: 1000,
    });
    await driver.setSystemSettings({
      disableWinKey: true,
      nKeyRollover: false,
      swapArrows: true,
      pollingRateHz: 500,
    });
    expect([...sim.config.subarray(19, 23)]).toEqual([1, 0, 1, 1]);
    expect(await driver.getSystemSettings()).toEqual({
      disableWinKey: true,
      nKeyRollover: false,
      swapArrows: true,
      pollingRateHz: 500,
    });
    expect(sim.readInsideTx).toEqual([]);
    await expect(driver.setPollingRate(8000)).rejects.toThrow(/not a setting/);
  });

  it('remaps keys and stores macros up to 3072 bytes while protecting Fn', async () => {
    const { sim, driver, key } = await connect();
    const ctrlC: KeyAction = { kind: 'keyboard', usage: 0x06, modifiers: 0x01 };
    const caps = key('Caps').slot;
    await driver.setKeymap({ layer: 'base', slots: { [caps]: ctrlC }, provenance: 'mirror' });
    expect([...sim.keys.subarray(caps * 3, caps * 3 + 3)]).toEqual([0x20, 1, 6]);
    expect((await driver.getKeymap()).slots[caps]).toEqual(ctrlC);
    await expect(
      driver.setKeymap({ layer: 'base', slots: { 80: ctrlC }, provenance: 'mirror' }),
    ).rejects.toThrow(/cannot be changed/);

    expect(driver.getMacroLimits().storageBytes).toBe(3072);
    const macro: Macro = {
      index: 0,
      events: [
        { type: 'key', usage: 0x04, down: true },
        { type: 'delay', ms: 25 },
        { type: 'key', usage: 0x04, down: false },
      ],
    };
    await driver.setMacros([macro]);
    expect([...sim.macros.subarray(0, 2)]).toEqual([0xaa, 0x55]);
    expect(await driver.getMacros()).toEqual([macro]);
  });

  it('uses 24-byte chunks and community/observed confidence on the 320F:50C3 2.4 GHz receiver', async () => {
    const store = new MemoryStateStore();
    const { sim, driver, key } = await connect(RECEIVER, undefined, store);
    expect(driver.transport).toBe('2.4ghz');
    expect(driver.getCapabilities().rgb.confidence).toBe(Evidence.OBSERVED);
    await driver.setPerKeyRgb({ [key('W').light!]: { r: 1, g: 2, b: 3 } });
    expect(Math.max(...sim.sizes.map(([, size]) => size))).toBe(24);
    expect((await driver.getPerKeyRgb())[key('W').light!]).toEqual({ r: 1, g: 2, b: 3 });
  });

  it('round-trips backup/restore and never sends commands outside the AK992 allow-list', async () => {
    const { sim, driver, key } = await connect();
    const backup = await collectBackup(driver);
    await driver.setPerKeyRgb({ [key('Esc').light!]: { r: 0, g: 255, b: 0 } });
    await driver.setWinLock(true);
    const tx = await runTransaction(
      {
        label: 'Polling rate',
        acknowledged: true,
        apply: (hz: number) => driver.setPollingRate(hz),
        readbackFromDevice: () => driver.getPollingRate(),
      },
      1000,
      250,
    );
    expect(tx.outcome).toBe('VERIFIED');
    const restored = await restoreBackup(driver, backup);
    expect(restored.filter((r) => r.result.outcome === 'FAILED')).toEqual([]);
    expect(await driver.getRgbConfig()).toEqual(backup.rgb);
    expect(await driver.getSystemSettings()).toEqual(backup.settings);
    expect(sim.readInsideTx).toEqual([]);
    expect(sim.commands.filter((c) => !AK992_COMMANDS.has(c))).toEqual([]);
  });
});
