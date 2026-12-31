import { describe, expect, it } from 'vitest';
import { MemoryStateStore, PacketLog } from '@openkey/core';
import { createDefaultRegistry, openDriver, sparkLink } from '@openkey/protocols';

const {
  Kb2Cmd,
  SparkLinkSimulator,
  buildSparkLinkPacket,
  decodeSparkLinkDb,
  encodeSparkLinkDb,
  sparkLinkMmToScale255,
  scale255ToSparkLinkMm,
} = sparkLink;

async function connect(sim = new SparkLinkSimulator()) {
  const registry = createDefaultRegistry();
  const group = sim.device.group();
  const detection = await registry.detect(group, { level: 'handshake' });
  const kb = await openDriver(group, detection, {
    registry,
    log: new PacketLog(),
    store: new MemoryStateStore(),
  });
  return { sim, detection, driver: kb.driver as InstanceType<typeof sparkLink.SparkLinkDriver> };
}

describe('SparkLink KB2 protocol (Royal Kludge C87 HE & C/M/X HE series)', () => {
  it('blocks forbidden bootloader, calibration, and factory-reset commands', () => {
    expect(() => buildSparkLinkPacket(8, [0])).toThrow(/not sent/);
    expect(() => buildSparkLinkPacket(9, [0])).toThrow(/not sent/);
    expect(() => buildSparkLinkPacket(Kb2Cmd.CMD, [17, 0xff, 0xff, 0xff])).toThrow(/not sent/);
    expect(() => buildSparkLinkPacket(Kb2Cmd.CMD, [12, 0xff, 0xff, 0xff])).toThrow(/not sent/);
  });

  it('encodes global actuation in exact microns (mm × 1000), immune to RK web-driver scaling bug', () => {
    const raw = encodeSparkLinkDb({
      globalTouchTravelMm: 2.0,
      pressDeadMm: 0.2,
      releaseDeadMm: 0.15,
    });
    // 2.0 mm = 2000 = 0x07D0 (LE: 0xD0, 0x07) — NOT 200 or 20!
    expect(raw[3]! | (raw[4]! << 8)).toBe(2000);
    expect(raw[5]! | (raw[6]! << 8)).toBe(200);
    expect(raw[7]! | (raw[8]! << 8)).toBe(150);
    expect(decodeSparkLinkDb(raw)).toEqual({
      globalTouchTravelMm: 2.0,
      pressDeadMm: 0.2,
      releaseDeadMm: 0.15,
    });
  });

  it('identifies RK C87 HE (1CA2:1607) and runs Hall-effect actuation, RT, RGB, Per-Key RGB, keymap, polling rate & profiles', async () => {
    const { sim, detection, driver } = await connect();
    expect(detection.selected).toMatchObject({
      protocolId: 'sparklink',
      identification: 'identified',
    });

    const caps = driver.getCapabilities();
    expect(caps.actuation.write).toBe(true);
    expect(caps.rapidTrigger.write).toBe(true);
    expect(caps.rgb.write).toBe(true);
    expect(caps.perKeyRgb.write).toBe(true);
    expect(caps.keymap.write).toBe(true);
    expect(caps.fnLayer.write).toBe(true);
    expect(caps.pollingRate.write).toBe(true);
    expect(caps.profiles.write).toBe(true);

    // Global actuation + deadzone in exact microns
    await driver.setGlobalDb({ globalTouchTravelMm: 1.4, pressDeadMm: 0.15, releaseDeadMm: 0.15 });
    expect(await driver.getGlobalDb()).toEqual({
      globalTouchTravelMm: 1.4,
      pressDeadMm: 0.15,
      releaseDeadMm: 0.15,
    });

    // Per-key actuation + Rapid Trigger with read-back
    const actPoint = sparkLinkMmToScale255(0.4);
    const rtDown = sparkLinkMmToScale255(0.15);
    const rtUp = sparkLinkMmToScale255(0.2);
    await driver.setActuations({
      26: { actuationPoint: actPoint, rtDown, rtUp, continuous: false }, // W key (HID usage 26)
      4: { actuationPoint: sparkLinkMmToScale255(1.8), rtDown: 0, rtUp: 0, continuous: false }, // A key
    });
    const afterAct = await driver.getActuations();
    expect(scale255ToSparkLinkMm(afterAct[26]!.actuationPoint)).toBeCloseTo(0.4, 1);
    expect(scale255ToSparkLinkMm(afterAct[26]!.rtDown)).toBeCloseTo(0.15, 1);
    expect(scale255ToSparkLinkMm(afterAct[26]!.rtUp)).toBeCloseTo(0.2, 1);
    expect(afterAct[4]!.rtDown).toBe(0);

    // Uniform global update across all layout keys syncs KB2_CMD_DB too
    const allUpdates: Record<
      number,
      { actuationPoint: number; rtDown: number; rtUp: number; continuous: boolean }
    > = {};
    for (const k of driver.getLayout().keys) {
      if (k.slot > 0) {
        allUpdates[k.slot] = {
          actuationPoint: sparkLinkMmToScale255(1.6),
          rtDown: 0,
          rtUp: 0,
          continuous: false,
        };
      }
    }
    // A key left out has no distance of its own here: the keyboard-wide one must stay.
    const keys = driver.getLayout().keys.filter((k) => k.slot > 0);
    const { [keys[1]!.slot]: _left, ...allButOne } = allUpdates;
    const before = await driver.getActuations();
    await driver.setActuations(allButOne);
    expect(sim.db.globalTouchTravelMm).toBe(1.4);
    expect(await driver.getActuations()).toEqual(
      before.map((v, slot) => (allButOne as typeof allUpdates)[slot] ?? v),
    );
    await driver.setActuations(allUpdates);
    expect(sim.db.globalTouchTravelMm).toBeCloseTo(1.6, 1);
    // Entries without a key do not change with it, or the editor would report a mismatch.
    expect(await driver.getActuations()).toEqual(before.map((v, slot) => allUpdates[slot] ?? v));

    // Polling rate (125–8000 Hz)
    for (const hz of [4000, 1000, 8000]) {
      await driver.setPollingRate(hz);
      expect(await driver.getPollingRate()).toBe(hz);
    }

    // Profiles (0..3)
    await driver.setProfile(2);
    expect(await driver.getProfile()).toBe(2);

    // Global RGB
    await driver.setRgbConfig({
      effect: 3,
      color: { r: 0, g: 220, b: 255 },
      colorful: false,
      brightness: 5,
      speed: 4,
      direction: 'left',
    });
    const rgb = await driver.getRgbConfig();
    expect(rgb.effect).toBe(3);
    expect(rgb.brightness).toBe(5);
    expect(rgb.color).toEqual({ r: 0, g: 220, b: 255 });

    // Per-Key RGB
    await driver.setPerKeyRgb({
      26: { r: 255, g: 40, b: 80 },
      4: { r: 10, g: 255, b: 120 },
    });
    const perKey = await driver.getPerKeyRgb();
    expect(perKey[26]).toEqual({ r: 255, g: 40, b: 80 });
    expect(perKey[4]).toEqual({ r: 10, g: 255, b: 120 });

    // Base & Fn keymap
    await driver.setKeymap({
      layer: 'base',
      slots: { 4: { kind: 'keyboard', usage: 5, modifiers: 0 } }, // A -> B
      provenance: 'mirror',
    });
    const baseMap = await driver.getKeymap('base');
    expect(baseMap.slots[4]).toEqual({ kind: 'keyboard', usage: 5, modifiers: 0 });

    await driver.disconnect();
  });

  it('refuses a key with Ctrl, and keeps a code it does not know when another key changes', async () => {
    const { sim, driver } = await connect();
    const shortcut = { kind: 'keyboard', usage: 6, modifiers: 1 } as const;
    expect(driver.canAssign(shortcut)).toBe(false);
    await expect(
      driver.setKeymap({ layer: 'base', slots: { 4: shortcut }, provenance: 'mirror' }),
    ).rejects.toThrow('without Ctrl');

    sim.keyFields.set('5:0', 0xf001);
    const map = await driver.getKeymap('base');
    expect(map.slots[5]).toEqual({ kind: 'raw', bytes: [0x01, 0xf0] });
    await driver.setKeymap({
      ...map,
      slots: { ...map.slots, 4: { kind: 'keyboard', usage: 9, modifiers: 0 } },
    });
    expect(sim.keyFields.get('4:0')).toBe(9);
    expect(sim.keyFields.get('5:0')).toBe(0xf001);
    await driver.disconnect();
  });
});
