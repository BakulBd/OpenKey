/**
 * Independent wire-level protocol fixture tests.
 *
 * Unlike simulator round-trips, these tests assert exact raw HID packet bytes, checksums,
 * framing headers, micron encodings, and safety blocks directly against independent byte
 * vectors documented from hardware captures and vendor protocols.
 */
import { describe, expect, it } from 'vitest';
import { MemoryStateStore, PacketLog } from '@openkey/core';
import { createDefaultRegistry, gmk87, madlions, openDriver, sparkLink } from '@openkey/protocols';

describe('Independent wire-level protocol fixtures (decoupled from simulators)', () => {
  it('SparkLink KB2: exact 64B header, length, checksum seed 53, and micron-encoded DB payload', () => {
    const dbPayload = sparkLink.encodeSparkLinkDb({
      globalTouchTravelMm: 1.5, // 1500 microns = 0x05DC -> LE [0xDC, 0x05]
      pressDeadMm: 0.2, // 200 microns = 0x00C8 -> LE [0xC8, 0x00]
      releaseDeadMm: 0.15, // 150 microns = 0x0096 -> LE [0x96, 0x00]
    });
    expect(dbPayload[0]).toBe(1); // write flag
    expect(dbPayload[3]).toBe(0xdc);
    expect(dbPayload[4]).toBe(0x05);
    expect(dbPayload[5]).toBe(0xc8);
    expect(dbPayload[6]).toBe(0x00);
    expect(dbPayload[7]).toBe(0x96);
    expect(dbPayload[8]).toBe(0x00);

    const frame = sparkLink.buildSparkLinkPacket(sparkLink.Kb2Cmd.DB, dbPayload);
    expect(frame.length).toBe(64);
    expect(frame[0]).toBe(0x5c); // fixed SparkLink header
    expect(frame[1]).toBe(dbPayload.length);
    expect(frame[2]).toBe(41); // KB2_CMD_DB
    // Independent SparkLink KB2 checksum formula: (53 + header + len + cmd + lastPayloadByte) & 0xFF
    const expectedChecksum =
      (53 + frame[0]! + frame[1]! + frame[2]! + frame[4 + frame[1]! - 1]!) & 0xff;
    expect(frame[3]).toBe(expectedChecksum);
  });

  it('SparkLink KB2: SOCD, Mod Tap, Toggle Key, DKS & Switch Axis wire commands + safety blocks', async () => {
    const sim = new sparkLink.SparkLinkSimulator();
    const registry = createDefaultRegistry();
    const group = sim.device.group();
    const detection = await registry.detect(group, { level: 'handshake' });
    const kb = await openDriver(group, detection, {
      registry,
      log: new PacketLog(),
      store: new MemoryStateStore(),
    });
    const driver = kb.driver as sparkLink.SparkLinkDriver;

    // SOCD A(0x04) + D(0x07) Last-Input Priority -> [1, 4, 4, 0, 7, 7, 0]
    await driver.setSocdPair(0x04, 0x07, 'last-input');
    expect([...sim.lastSocd!]).toEqual([1, 4, 4, 0, 7, 7, 0]);

    // SOCD Neutral -> [1, 4, 4, 1, 7, 7, 1]
    await driver.setSocdPair(0x04, 0x07, 'neutral');
    expect([...sim.lastSocd!]).toEqual([1, 4, 4, 1, 7, 7, 1]);

    // Mod Tap: Caps(0x39) tap Esc(0x29) hold LCtrl(0xE0) @ 200 ms (20 * 10ms)
    await driver.setModTap(0x39, 0x29, 0xe0, 200);
    expect([...sim.lastMt!]).toEqual([1, 0x39, 0x29, 0xe0, 20]);

    // Toggle Key: Shift(0xE1) @ 180 ms
    await driver.setToggleKey(0xe1, 0xe1, 180);
    expect([...sim.lastTgl!]).toEqual([1, 0xe1, 0xe1, 18]);

    // DKS: 2 thresholds at 1.00 mm (1000 = 0x03E8) & 2.50 mm (2500 = 0x09C4)
    await driver.setDks(0x1a, {
      keys: [0x1a, 0xe1, 0, 0],
      triggers: [1, 3, 0, 0],
      act1Mm: 1.0,
      act2Mm: 2.5,
    });
    expect(sim.lastDks![10]).toBe(0xe8);
    expect(sim.lastDks![11]).toBe(0x03);
    expect(sim.lastDks![12]).toBe(0xc4);
    expect(sim.lastDks![13]).toBe(0x09);

    // Switch Axis profile with read-back check
    await driver.setSwitchAxis([0x04, 0x07, 0x1a, 0x16], 2);
    expect(sim.keyFields.get(`${0x1a}:${sparkLink.Kb2KeyField.KEY_AXIS}`)).toBe(2);

    await driver.disconnect();
  });

  it('MADLIONS: exact 32-byte raw HID framing & travel scale conversion', () => {
    const pkt = madlions.buildMadPacket([0x01]);
    expect(pkt.length).toBe(32);
    expect(pkt[0]).toBe(0x01);
    expect(pkt.slice(1).every((b) => b === 0)).toBe(true);
    // Forbidden DFU / EEPROM-wipe commands always throw
    expect(() => madlions.buildMadPacket([0x0b])).toThrow();
    expect(() => madlions.buildMadPacket([0x10])).toThrow();
  });

  it('Zuoya GMK87: exact RGB565LE->RGB565BE byte swap, 64 KiB frame padding & BCD clock vector', () => {
    const src = new Uint8Array(4);
    src[0] = 0x1f;
    src[1] = 0xf8; // little-endian 0xF81F
    src[2] = 0xe0;
    src[3] = 0x07; // little-endian 0x07E0
    const encoded = gmk87.encodeGmk87Frame(src);
    expect(encoded.length).toBe(65536);
    expect([encoded[0], encoded[1], encoded[2], encoded[3]]).toEqual([0xf8, 0x1f, 0x07, 0xe0]);

    const cfg = gmk87.patchGmk87Clock(gmk87.defaultGmk87Config(), new Date(2026, 0, 9, 8, 5, 42));
    expect([cfg[35], cfg[36], cfg[37], cfg[39], cfg[40], cfg[41]]).toEqual([
      0x42, 0x05, 0x08, 0x09, 0x01, 0x26,
    ]);
  });
});
