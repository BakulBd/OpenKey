import { describe, expect, it } from 'vitest';
import { MemoryStateStore, PacketLog } from '@openkey/core';
import {
  alienwareRgb,
  createDefaultRegistry,
  gmk87,
  logitech,
  logitechGled,
  madlions,
  openDriver,
  sparkLink,
} from '@openkey/protocols';

async function connectSim<T>(group: ReturnType<madlions.MadlionsSimulator['device']['group']>) {
  const registry = createDefaultRegistry();
  const detection = await registry.detect(group, { level: 'handshake' });
  const kb = await openDriver(group, detection, {
    registry,
    log: new PacketLog(),
    store: new MemoryStateStore(),
  });
  return { detection, driver: kb.driver as T };
}

describe('MADLIONS / FGG Hall-effect protocol (VID 0x373B)', () => {
  it('blocks forbidden bootloader / EEPROM-wipe commands (0x0B, 0x10)', () => {
    expect(() => madlions.buildMadPacket([0x0b])).toThrow(/not sent/);
    expect(() => madlions.buildMadPacket([0x10])).toThrow(/not sent/);
  });

  it('identifies MAD68 HE RGB (373B:1058) and configures actuation, RT, RGB, Per-Key RGB, keymap & settings', async () => {
    const sim = new madlions.MadlionsSimulator();
    const { detection, driver } = await connectSim<madlions.MadlionsDriver>(sim.device.group());
    expect(detection.selected).toMatchObject({
      protocolId: 'madlions',
      identification: 'identified',
    });

    const caps = driver.getCapabilities();
    expect(caps.actuation.write).toBe(true);
    expect(caps.rapidTrigger.write).toBe(true);
    expect(caps.rgb.write).toBe(true);
    expect(caps.perKeyRgb.write).toBe(true);
    expect(caps.keymap.write).toBe(true);
    expect(caps.winLock.write).toBe(true);
    expect(caps.gameMode.write).toBe(true);

    // Hall-effect actuation + Rapid Trigger with read-back
    const targetAct = madlions.madMmToScale255(0.4);
    const targetRt = madlions.madMmToScale255(0.15);
    await driver.setActuations({
      17: {
        actuationPoint: targetAct,
        rtDown: targetRt,
        rtUp: targetRt,
        continuous: false,
      },
    });
    const readBack = await driver.getActuations();
    const wKey = readBack[17];
    expect(wKey).toBeDefined();
    expect(Math.abs(wKey!.actuationPoint - targetAct)).toBeLessThanOrEqual(2);
    expect(Math.abs(wKey!.rtDown - targetRt)).toBeLessThanOrEqual(2);
    expect(Math.abs(wKey!.rtUp - targetRt)).toBeLessThanOrEqual(2);

    // Global RGB + persistent save
    await driver.setRgbConfig({
      effect: 4,
      brightness: 160,
      speed: 3,
      color: { r: 255, g: 64, b: 192 },
      colorful: false,
      direction: 'right',
    });
    const rgb = await driver.getRgbConfig();
    expect(rgb.effect).toBe(4);
    expect(rgb.color.r).toBeGreaterThan(200);

    // Per-Key RGB Pattern Studio
    await driver.setPerKeyRgb({
      0: { r: 0, g: 255, b: 128 },
      17: { r: 255, g: 0, b: 64 },
    });
    const perKey = await driver.getPerKeyRgb();
    expect(perKey[0]).toEqual({ r: 0, g: 255, b: 128 });
    expect(perKey[17]).toEqual({ r: 255, g: 0, b: 64 });

    // Keymap (base layer)
    const km = await driver.getKeymap('base');
    km.slots[0] = { kind: 'keyboard', usage: 0x05, modifiers: 0 };
    await driver.setKeymap(km);
    const km2 = await driver.getKeymap('base');
    expect(km2.slots[0]).toEqual({ kind: 'keyboard', usage: 0x05, modifiers: 0 });

    // System settings (Win lock + Game mode)
    await driver.setSystemSettings({ disableWinKey: true, gameMode: true });
    expect(await driver.getSystemSettings()).toMatchObject({ disableWinKey: true, gameMode: true });
  });
});

describe('Zuoya GMK87 LCD & underglow RGB protocol (320F:5055 / 5088)', () => {
  it('blocks unsafe GMK87 read commands (0x03 PREP_READ, 0x05 READ_CFG) and computes u16 LE checksum', () => {
    expect(() => gmk87.buildGmk87Packet(0x03)).toThrow(/unsafe and never sent/);
    expect(() => gmk87.buildGmk87Packet(0x05)).toThrow(/unsafe and never sent/);

    const pkt = gmk87.buildGmk87Packet(gmk87.GmkCmd.COMMIT);
    expect(pkt.length).toBe(gmk87.GMK87_PAYLOAD_BYTES);
    expect(pkt[2]).toBe(gmk87.GmkCmd.COMMIT);
    let sum = 0;
    for (let i = 2; i < pkt.length; i++) sum = (sum + pkt[i]!) & 0xffff;
    expect(pkt[0]! | (pkt[1]! << 8)).toBe(sum);
  });

  it('identifies wired GMK87 (320F:5055), uploads 240x135 RGB565BE screen frames, syncs BCD clock & sets RGB', async () => {
    const sim = new gmk87.Gmk87Simulator();
    const { detection, driver } = await connectSim<gmk87.Gmk87Driver>(sim.device.group());
    expect(detection.selected).toMatchObject({
      protocolId: 'gmk87',
      identification: 'identified',
    });

    const tft = await driver.getTftInfo();
    expect(tft.width).toBe(240);
    expect(tft.height).toBe(135);
    expect(tft.maxFrames).toBe(36);

    // Sync BCD clock (offsets 35..41: sec, min, hr, weekday, day, month, year)
    const dt = new Date(2026, 11, 7, 14, 35, 52);
    await driver.syncClock(dt);
    expect(sim.lastConfig).not.toBeNull();
    expect(sim.lastConfig![35]).toBe(gmk87.toBcd(52));
    expect(sim.lastConfig![36]).toBe(gmk87.toBcd(35));
    expect(sim.lastConfig![37]).toBe(gmk87.toBcd(14));
    expect(sim.lastConfig![38]).toBe(dt.getDay());
    expect(sim.lastConfig![39]).toBe(gmk87.toBcd(7));
    expect(sim.lastConfig![40]).toBe(gmk87.toBcd(12));
    expect(sim.lastConfig![41]).toBe(gmk87.toBcd(26));

    // Underglow RGB & Win Lock
    await driver.setRgbConfig({
      effect: 6,
      brightness: 7,
      speed: 5,
      color: { r: 0, g: 180, b: 255 },
      colorful: false,
      direction: 'right',
    });
    expect(await driver.getRgbConfig()).toMatchObject({ effect: 6, brightness: 7, speed: 5 });

    await driver.setSystemSettings({ disableWinKey: true });
    expect(await driver.getSystemSettings()).toMatchObject({ disableWinKey: true });

    // Upload 2-frame animation (240x135 RGB565LE input -> byte-swapped RGB565BE padded 64 KiB frames)
    const frameBytes = new Uint8Array(gmk87.GMK87_FRAME_PIXELS_BYTES);
    frameBytes[0] = 0x1f;
    frameBytes[1] = 0xf8;
    let lastPhase = '';
    await driver.uploadTftGif(
      [
        { pixels: frameBytes, delayMs: 80 },
        { pixels: frameBytes, delayMs: 80 },
      ],
      (p) => {
        lastPhase = p.phase;
      },
    );
    expect(lastPhase).toBe('done');
    expect(sim.frameBytesReceived).toBe(2 * gmk87.GMK87_FRAME_STRIDE_BYTES);
  });
});

describe('Logitech G-Series Wired RGB protocol (logitech-gled) & HID++ isolation', () => {
  it('identifies G810 (046D:C331), writes native effects & per-key RGB with commit, and leaves G915 on logitech-hidpp', async () => {
    const sim = new logitechGled.LogitechGledSimulator({
      vendorId: 0x046d,
      productId: 0xc331,
      productName: 'G810 Orion Spectrum',
      manufacturer: 'Logitech',
    });
    const { detection, driver } = await connectSim<logitechGled.LogitechGledDriver>(
      sim.device.group(),
    );
    expect(detection.selected).toMatchObject({
      protocolId: 'logitech-gled',
      identification: 'identified',
    });
    expect(driver.getCapabilities().perKeyRgb.write).toBe(true);

    await driver.setRgbConfig({
      effect: 2,
      brightness: 100,
      speed: 3,
      color: { r: 20, g: 220, b: 255 },
      colorful: false,
      direction: 'right',
    });
    expect(await driver.getRgbConfig()).toMatchObject({ effect: 2 });

    await driver.setPerKeyRgb({
      0: { r: 255, g: 0, b: 0 },
      1: { r: 0, g: 255, b: 0 },
    });
    expect(sim.packets.some((p) => p.reportId === 0x11 && p.data[2] === 0x5a)).toBe(true);

    // G213 (046D:C336) has no per-key LED matrix
    const g213Sim = new logitechGled.LogitechGledSimulator({
      vendorId: 0x046d,
      productId: 0xc336,
      productName: 'G213 Prodigy',
      manufacturer: 'Logitech',
    });
    const g213 = await connectSim<logitechGled.LogitechGledDriver>(g213Sim.device.group());
    expect(g213.detection.selected?.protocolId).toBe('logitech-gled');
    expect(g213.driver.getCapabilities().perKeyRgb.write).toBe(false);

    // Existing Logitech G915 wireless HID++ remains completely untouched on logitech-hidpp
    const g915Sim = new logitech.LogitechSimulator();
    const registry = createDefaultRegistry();
    const g915Det = await registry.detect(g915Sim.device.group(), { level: 'handshake' });
    expect(g915Det.selected?.protocolId).toBe('logitech-hidpp');
  });
});

describe('Alienware AW410K / AW510K RGB protocol (alienware-rgb)', () => {
  it('identifies AW410K (04F2:1968), configures effects & Per-Key RGB Pattern Studio', async () => {
    const sim = new alienwareRgb.AlienwareSimulator({
      vendorId: 0x04f2,
      productId: 0x1968,
      productName: 'Alienware AW410K',
      manufacturer: 'Alienware',
    });
    const { detection, driver } = await connectSim<alienwareRgb.AlienwareRgbDriver>(
      sim.device.group(),
    );
    expect(detection.selected).toMatchObject({
      protocolId: 'alienware-rgb',
      identification: 'identified',
    });

    await driver.setRgbConfig({
      effect: 3,
      brightness: 80,
      speed: 4,
      color: { r: 0, g: 255, b: 210 },
      colorful: false,
      direction: 'right',
    });
    expect(await driver.getRgbConfig()).toMatchObject({ effect: 3, brightness: 80 });

    await driver.setPerKeyRgb({
      0: { r: 100, g: 150, b: 255 },
      10: { r: 255, g: 80, b: 120 },
    });
    expect(sim.outputs.length).toBeGreaterThan(0);
    expect(sim.features.length).toBeGreaterThan(0);
  });
});

describe('Royal Kludge drive2.rkgaming.com SparkLink KB2 expansion', () => {
  it('covers all 27 SparkLink KB2 PIDs (1CA2:1601..161B) and blocks screen-bootloader commands', () => {
    for (let pid = 0x1601; pid <= 0x161b; pid++) {
      expect(sparkLink.sparkLinkModel(0x1ca2, pid)).toBeDefined();
    }
    for (const forbidden of [13, 50, 51, 52]) {
      expect(() => sparkLink.buildSparkLinkPacket(forbidden, [0])).toThrow(/not sent/);
    }
  });
});
