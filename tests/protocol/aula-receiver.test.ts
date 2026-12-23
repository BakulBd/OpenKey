import { readFileSync } from 'node:fs';
import path from 'node:path';
import { describe, expect, it } from 'vitest';
import { FeatureStatus, MemoryStateStore, PacketLog, parseSupportBundle } from '@openkey/core';
import { lookupCatalog, protocolHints } from '@openkey/devices';
import { transportHintFromIdentity } from '@openkey/hid';
import { groupNodeHidDevices } from '@openkey/hid-node';
import {
  analyzeDiagnostic,
  aulaReceiver,
  byTech,
  createDefaultRegistry,
  openDriver,
} from '@openkey/protocols';
import { ROOT, noSleep } from '../helpers.js';

const {
  AulaBluetoothSimulator,
  AulaReceiverSession,
  AulaReceiverSimulator,
  Cmd,
  FORBIDDEN,
  buildWritePacket,
  isReply,
  modelFromProductName,
  parseReply,
  request,
} = aulaReceiver;

async function connect(
  sim: InstanceType<typeof AulaReceiverSimulator> | InstanceType<typeof AulaBluetoothSimulator>,
) {
  const registry = createDefaultRegistry();
  const group = sim.device.group();
  const detection = await registry.detect(group, {
    level: 'handshake',
    consent: ['aula-receiver'],
  });
  const kb = await openDriver(group, detection, {
    registry,
    log: new PacketLog(),
    store: new MemoryStateStore(),
    sleep: noSleep,
  });
  return { driver: kb.driver as InstanceType<typeof aulaReceiver.AulaReceiverDriver>, detection };
}

describe('AULA receiver & Bluetooth protocol (CDev3632 report 0x13)', () => {
  it('keeps concurrent lighting and battery requests on the same Bluetooth channel separate', async () => {
    const { driver } = await connect(new AulaBluetoothSimulator());
    const [rgb, perKey, battery] = await Promise.all([
      driver.getRgbConfig(),
      driver.getPerKeyRgb(),
      driver.getBattery(),
    ]);
    expect(rgb).toMatchObject({ effect: 1, brightness: 9, speed: 4 });
    expect(perKey[0]).toBeDefined();
    expect(battery?.level).toBe(92);
  });

  it('never overwrites other LEDs if the prerequisite read fails', async () => {
    const sim = new AulaBluetoothSimulator();
    const { driver } = await connect(sim);
    sim.device.inject({ kind: 'disconnect' });
    await expect(driver.setPerKeyRgb({ 0: { r: 1, g: 2, b: 3 } })).rejects.toThrow();
    expect(sim.sent).not.toContain(Cmd.SET_CUSTOM);
  });

  it('builds the identity request as published (13 05 01 00 … checksum)', () => {
    const r = request(0x05);
    expect(r.length).toBe(19);
    expect(Array.from(r.subarray(0, 4))).toEqual([0x05, 0x01, 0x00, 0x00]);
    expect(r[18]).toBe((0x13 + 0x05 + 0x01) & 0xff);
  });

  it('builds the CDev3632 profile/battery read request (13 4A 01 00 … checksum)', () => {
    const r = request(0x4a);
    expect(r.length).toBe(19);
    expect(Array.from(r.subarray(0, 4))).toEqual([0x4a, 0x01, 0x00, 0x00]);
    expect(r[18]).toBe((0x13 + 0x4a + 0x01) & 0xff);
  });

  it('refuses forbidden, factory-reset, radio keymap-write and unknown opcodes', () => {
    for (const op of [...FORBIDDEN, 0x02, 0x04, 0x06, 0x09, 0x88, 0x8e, 0xff])
      expect(() => request(op)).toThrow(/never sends/);
    for (const op of [...FORBIDDEN, 0x01, 0x03, 0x05, 0x06, 0x0b, 0x44, 0x88, 0xff])
      expect(() => buildWritePacket(op, 1, 0, 0, Uint8Array.of(0))).toThrow(/blocked|never sends/);
  });

  it('accepts only replies with the right length, command, checksum and no error flag', () => {
    const good = new Uint8Array(19);
    good.set([0x05, 1, 0, 10]);
    good[18] = (0x13 + 0x05 + 1 + 10) & 0xff;
    expect(isReply(good, 0x05)).toBe(true);
    expect(isReply(good.slice(0, 18), 0x05)).toBe(false);
    const bad = good.slice();
    bad[18] = bad[18]! ^ 1;
    expect(isReply(bad, 0x05)).toBe(false);
    expect(isReply(Uint8Array.of(0x05, 0), 0x05)).toBe(false);

    // Bit 7 in byte 1 is the firmware error flag; sub sits in high nibble of byte 3.
    const err = new Uint8Array(19);
    err.set([0x44, 0x81, 0, 0]);
    err[18] = (0x13 + 0x44 + 0x81) & 0xff;
    expect(parseReply(err, 0x44)?.error).toBe(true);
    expect(isReply(err, 0x44)).toBe(false);

    const subReply = new Uint8Array(19);
    subReply.set([0x41, 1, 0, 0x14, 0xaa, 0xbb, 0xcc, 0xdd]);
    subReply[18] = (0x13 + subReply.subarray(0, 18).reduce((a, b) => a + b, 0)) & 0xff;
    const parsed = parseReply(subReply, 0x41);
    expect(parsed).toMatchObject({ cmd: 0x41, total: 1, index: 0, error: false, sub: 1 });
    expect(Array.from(parsed!.data)).toEqual([0xaa, 0xbb, 0xcc, 0xdd]);
  });

  it('recognises 3554:FA07/FA08 as Bluetooth and 3554:FA09 as 2.4 GHz', () => {
    expect(transportHintFromIdentity(0x3554, 0xfa07, 'AULA-F99 5.0')).toBe('bluetooth');
    expect(transportHintFromIdentity(0x3554, 0xfa08, 'AULA-F99 3.0')).toBe('bluetooth');
    expect(transportHintFromIdentity(0x3554, 0xfa09, 'CX')).toBe('2.4ghz');
  });

  it('infers known AULA BY Tech models from Bluetooth names and refuses Max variants', () => {
    expect(modelFromProductName('AULA-F99 5.0')?.model).toBe('F99');
    expect(modelFromProductName('AULA-F99Pro 5.0')?.model).toBe('F99 Pro');
    expect(modelFromProductName('AULA-F75 5.0')?.model).toBe('F75');
    expect(modelFromProductName('AULA-F87 3.0')?.model).toBe('F87');
    expect(modelFromProductName('AULA-F99 Max 5.0')).toBeNull();
    expect(modelFromProductName('AULA-F75 Max 5.0')).toBeNull();
    expect(modelFromProductName('Generic BT Keyboard')).toBeNull();
  });
});

describe('AULA 2.4 GHz receiver driver (simulator)', () => {
  it('asks before the identity read and sends nothing until allowed', async () => {
    const sim = new AulaReceiverSimulator();
    const r = await createDefaultRegistry().detect(sim.device.group(), { level: 'handshake' });
    expect(r.candidates.find((c) => c.protocol.id === 'aula-receiver')!.consent).toMatchObject({
      required: true,
    });
    expect(sim.sent).toEqual([]);
  });

  it('identifies an F99 Pro through the receiver, skipping other input reports', async () => {
    const { driver, detection } = await connect(new AulaReceiverSimulator());
    expect(detection.selected).toMatchObject({
      protocolId: 'aula-receiver',
      identification: 'identified',
    });
    expect(driver.model?.model).toBe('F99 Pro');
    expect(driver.getLayout().keys).toHaveLength(99);
    const info = await driver.getDeviceInfo();
    expect(info.model).toBe('AULA F99 Pro (2.4 GHz receiver)');
    expect(info.battery).toEqual({ level: 87, charging: false });
  });

  it('reads and writes RGB lighting, per-key RGB, sleep & Win lock with ACK + read-back, keeping keymaps read-only', async () => {
    const sim = new AulaReceiverSimulator();
    const { driver } = await connect(sim);
    expect(await driver.getRgbConfig()).toMatchObject({ effect: 1, brightness: 9, speed: 4 });
    expect(await driver.getSystemSettings()).toMatchObject({ sleepTime: 10, disableWinKey: false });

    const caps = driver.getCapabilities();
    expect(caps.rgb.write).toBe(true);
    expect(caps.perKeyRgb.write).toBe(true);
    expect(caps.sleep.write).toBe(true);
    expect(caps.winLock.write).toBe(true);
    expect(caps.keymap.status).toBe(FeatureStatus.READ_ONLY);
    expect(caps.keymap.write).toBe(false);

    // Write custom 24-bit RGB effect & verify read-back
    await driver.setRgbConfig({
      effect: 2,
      brightness: 7,
      speed: 3,
      color: { r: 24, g: 180, b: 255 },
      colorful: false,
      direction: 'right',
    });
    expect(await driver.getRgbConfig()).toMatchObject({
      effect: 2,
      brightness: 7,
      speed: 3,
      color: { r: 24, g: 180, b: 255 },
    });

    // Write sleep & Win lock and verify read-back
    await driver.setSystemSettings({ sleepTime: 6, disableWinKey: true });
    expect(await driver.getSystemSettings()).toEqual({ sleepTime: 6, disableWinKey: true });

    // Never sends factory reset (0x06) or keymap write (0x01)
    expect(sim.sent).not.toContain(0x06);
    expect(sim.sent).not.toContain(0x01);
  });

  it('names an F99 (model code A4) and an F75 (CD) by the same table as the cable adapter', async () => {
    for (const [code, name] of [
      [0xa4, 'F99'],
      [0xcd, 'F75'],
    ] as const) {
      const { driver } = await connect(
        new AulaReceiverSimulator(Uint8Array.of(3, 0, 0, 0, 0, code)),
      );
      expect(driver.model?.model).toBe(name);
    }
    expect(byTech.modelFor(Uint8Array.of(3, 0, 0, 0, 1, 0x58))?.model).toBe('F99 Pro');
  });

  it('never sends the 0x0B read to an RK board behind the shared 3554:FA09 receiver', async () => {
    // RK's L-series receivers use the same USB ID; on RK's platform 0x0B sets the screen clock.
    const sim = new AulaReceiverSimulator(Uint8Array.of(0x0a, 0, 0, 0, 0, 0));
    const { driver } = await connect(sim);
    expect(sim.sent).not.toContain(0x0b);
    expect(await driver.getBattery()).toBeNull();
    expect(sim.sent).not.toContain(0x0b);
  });
});

describe('AULA-F99 5.0 over Bluetooth 5.0 (0x3554:0xFA07, issue #18)', () => {
  it('catalogues AULA-F99 5.0 and provides protocol hints for the issue #18 fixture', async () => {
    expect(
      lookupCatalog({ vendorId: 0x3554, productId: 0xfa07, productName: 'AULA-F99 5.0' }),
    ).toMatchObject({
      brand: 'AULA',
      model: 'F99 (Bluetooth 5.0)',
      link: 'bluetooth',
      family: 'aula-receiver',
    });

    const bundle = parseSupportBundle(
      readFileSync(path.join(ROOT, 'fixtures/diagnostics/aula-f99-5.0-3554-fa07.json'), 'utf8'),
    );
    const [hint] = protocolHints(bundle.device!);
    expect(hint).toMatchObject({ id: 'aula-receiver', basis: 'identity' });

    const analysis = await analyzeDiagnostic(bundle, createDefaultRegistry());
    expect(analysis.detection.selected).toMatchObject({
      protocolId: 'aula-receiver',
      identification: 'descriptor',
    });
    expect(analysis.verdict.writeEligible).toBe(false);
  });

  it('identifies AULA-F99 5.0 via 0x4A and supports full lighting, 24-bit palettes, Per-Key RGB, settings, live color & keymap read', async () => {
    const page = byTech.F75_PAGE.slice();
    page[0x0f] = 1; // Win lock on
    const sim = new AulaBluetoothSimulator({ page, battery: 92 });
    const { driver, detection } = await connect(sim);

    expect(detection.selected).toMatchObject({
      protocolId: 'aula-receiver',
      identification: 'identified',
    });
    expect(sim.sent).toEqual([0x4a]);
    expect(sim.sent).not.toContain(0x0b);
    expect(driver.transport).toBe('bluetooth');
    expect(driver.model?.model).toBe('F99');
    expect(driver.getLayout().id).toBe('aula-f99');
    expect(driver.getLayout().keys).toHaveLength(99);

    const info = await driver.getDeviceInfo();
    expect(info.model).toBe('AULA F99 (Bluetooth 5.0)');
    expect(info.transport).toBe('bluetooth');
    expect(info.battery).toEqual({ level: 92, charging: false });

    // Read lighting, settings & battery
    expect(await driver.getRgbConfig()).toMatchObject({ effect: 1, brightness: 9, speed: 4 });
    expect(await driver.getSystemSettings()).toEqual({ sleepTime: 10, disableWinKey: true });
    expect(await driver.getBattery()).toEqual({ level: 92, charging: false });

    // Write custom RGB effect + 24-bit palette color over Bluetooth with ACK per packet
    await driver.setRgbConfig({
      effect: 6,
      brightness: 8,
      speed: 2,
      color: { r: 120, g: 40, b: 255 },
      colorful: false,
      direction: 'right',
    });
    expect(await driver.getRgbConfig()).toMatchObject({
      effect: 6,
      brightness: 8,
      speed: 2,
      color: { r: 120, g: 40, b: 255 },
    });
    // Factory 6-byte model tail in palette (bytes 483..488) stayed intact
    expect(Array.from(sim.state.palette.slice(483, 489))).toEqual([
      0x03, 0x00, 0x00, 0x00, 0x00, 0xa4,
    ]);

    // Write Per-Key RGB (planar 0x02 + auto-switch to effect 32) & verify read-back
    await driver.setPerKeyRgb({
      0: { r: 255, g: 64, b: 128 },
      10: { r: 0, g: 220, b: 255 },
    });
    const perKey = await driver.getPerKeyRgb();
    expect(perKey[0]).toEqual({ r: 255, g: 64, b: 128 });
    expect(perKey[10]).toEqual({ r: 0, g: 220, b: 255 });
    expect(sim.state.page[10]).toBe(32);

    // Toggle Win lock & sleep timer
    await driver.setSystemSettings({ disableWinKey: false, sleepTime: 0 });
    expect(await driver.getSystemSettings()).toEqual({ disableWinKey: false, sleepTime: 0 });

    // Read Base & Fn keymaps (read-only over Bluetooth)
    const baseKm = await driver.getKeymap('base');
    expect(baseKm.layer).toBe('base');
    expect(Object.keys(baseKm.slots).length).toBe(98); // every key but Fn
    const fnKm = await driver.getFnLayer();
    expect(fnKm.layer).toBe('fn');

    // Volatile live solid color preview (0x88)
    await driver.setLiveSolidColor({ r: 10, g: 240, b: 160 });
    expect(sim.state.liveFrames).toBe(1);

    // Never sends 0x0B, 0x06 (reset), or 0x01 (keymap write)
    expect(sim.sent).not.toContain(Cmd.VERSION);
    expect(sim.sent).not.toContain(0x06);
    expect(sim.sent).not.toContain(0x01);
  });

  it('recovers complete multi-packet 0x44 and 0x49 replies across Bluetooth packet loss', async () => {
    const sim = new AulaBluetoothSimulator({ packetLoss: 'alternating', battery: 76 });
    const { driver } = await connect(sim);

    // Every single burst drops half the packets; phase-shifted retry reassembly merges odd + even chunks.
    expect(await driver.getRgbConfig()).toMatchObject({ effect: 1, brightness: 9, speed: 4 });
    expect(sim.sent.filter((c) => c === 0x44).length).toBeGreaterThanOrEqual(2);

    // 0x49 palette table tail also carries the 6-byte F99 model code (03 00 00 00 00 a4).
    const iface = sim.device.group().interfaces[0]!;
    const session = new AulaReceiverSession(await sim.device.group().openInterface(iface), {
      bluetooth: true,
      timeoutMs: 20,
      sleep: noSleep,
    });
    const id = await session.paletteIdentity();
    expect(Array.from(id!)).toEqual([0x03, 0x00, 0x00, 0x00, 0x00, 0xa4]);
    await session.transport.close();
  });

  it('reports a clear Bluetooth hint when multi-packet bursts stay incomplete, while keeping battery & info working', async () => {
    const sim = new AulaBluetoothSimulator({ packetLoss: 'macos-stuck', battery: 80 });
    const { driver } = await connect(sim);
    expect((await driver.getDeviceInfo()).battery).toEqual({ level: 80, charging: false });
    await expect(driver.getRgbConfig()).rejects.toThrow(/Bluetooth/i);
  });

  it('matches 3554:FA07 over node-hid when report sizes are omitted (sizesKnown: false)', () => {
    const [group] = groupNodeHidDevices([
      {
        vendorId: 0x3554,
        productId: 0xfa07,
        product: 'AULA-F99 5.0',
        usagePage: 0xff02,
        usage: 0x0002,
        path: '/dev/hidraw9',
        interface: 0,
      },
    ]);
    const match = aulaReceiver.aulaReceiverProtocol.match(group!);
    expect(match.applicable).toBe(true);
    expect(match.score).toBeGreaterThanOrEqual(55);
  });
});
