import { readFileSync } from 'node:fs';
import path from 'node:path';
import { afterEach, describe, expect, it, vi } from 'vitest';
import {
  collectBackup,
  evidenceRank,
  descriptorFingerprint,
  parseSupportBundle,
  runTransaction,
  writeDecision,
} from '@openkey/core';
import { getLayout, lookupCatalog, protocolHints } from '@openkey/devices';
import { groupNodeHidDevices } from '@openkey/hid-node';
import { mockCorruptions, transportHintFromIdentity } from '@openkey/hid';
import {
  analyzeDiagnostic,
  connectKeyboard,
  createDefaultRegistry,
  crs,
  detectionVerdict,
} from '@openkey/protocols';
import { ROOT, noSleep } from '../helpers.js';

const registry = createDefaultRegistry();
const id = crs.crsProtocol.id;
const consent = [id];
const profile = 'ak820-max-crs';
const connect = (sim: crs.CrsSimulator, enabled = () => true) =>
  connectKeyboard(
    { ...sim.device.group(), backend: 'webhid' },
    {
      registry,
      consent,
      sleep: noSleep,
      allowExperimental: enabled,
    },
  );
const opcodes = (sim: crs.CrsSimulator) => sim.device.traffic.map((x) => x.data[4]);

afterEach(() => vi.useRealTimers());

describe('issue #20 – shared CRS 2.4 GHz receiver', () => {
  it('reproduces the fingerprint, separates overlapping FF02 families and stays offline', async () => {
    const bundle = parseSupportBundle(
      readFileSync(path.join(ROOT, crs.crsProtocol.manifest.fixtures[0]!), 'utf8'),
    );
    expect(descriptorFingerprint(bundle.device!)).toBe('ae7a2a2f');
    expect(protocolHints(bundle.device!).map((h) => h.id)).toEqual([id]);
    const a = await analyzeDiagnostic(bundle, registry);
    expect(a.verdict).toMatchObject({
      kind: 'STRONG_CANDIDATE',
      writeEligible: false,
      next: { kind: 'connect-device' },
    });
    expect(a.detection.possibleFamilies.map((p) => p.id)).toEqual([id]);
    expect(lookupCatalog(a.group.identity)).toBeUndefined();
    expect(a.group.interfaces).toEqual(new crs.CrsSimulator().device.group().interfaces);
    expect(transportHintFromIdentity(0x1a2c, 0x8fff, '')).toBe('2.4ghz');
    expect(transportHintFromIdentity(0x1a2c, 0xa036, 'AK820')).toBe('usb');
    expect(transportHintFromIdentity(0x1a2c, 0xa036, 'AK820 MAX5.0')).toBe('bluetooth');
  });

  it('requires handshake permission and an exact bidirectional channel, even when forced', async () => {
    const sim = new crs.CrsSimulator();
    const group = { ...sim.device.group(), backend: 'webhid' as const };
    const result = await registry.detect(group, { level: 'handshake' });
    expect(detectionVerdict(result, registry)).toMatchObject({
      writeEligible: false,
      next: { kind: 'consent-probe', adapterId: id },
    });
    await expect(connectKeyboard(group, { registry })).rejects.toMatchObject({
      details: { awaitingConsent: true },
    });
    const iface = group.interfaces[1]!;
    const c = iface.collections[0]!;
    for (const mutation of [
      { usage: 1 },
      { usagePage: 0xff01 },
      { inputReports: [] },
      { outputReports: [] },
      { inputReports: [{ reportId: 1, size: 64 }] },
      { outputReports: [{ reportId: 0, size: 63 }] },
    ]) {
      const wrong = { ...group, interfaces: [{ collections: [{ ...c, ...mutation }] }] };
      await expect(connectKeyboard(wrong, { registry, protocolId: id })).rejects.toMatchObject({
        code: 'UNSUPPORTED_PROTOCOL',
      });
    }
    for (const wrong of [
      { ...group, interfaces: [iface, iface] },
      { ...group, transportHint: 'bluetooth' as const },
      { ...group, identity: { ...group.identity, productId: 0x9605 } },
      { ...group, identity: { ...group.identity, vendorId: 0x1234 } },
    ])
      expect(crs.crsProtocol.match(wrong).applicable).toBe(false);
    expect(sim.device.traffic).toEqual([]);
  });

  it('requires the same status handshake when hidapi omits report sizes', async () => {
    const sim = new crs.CrsSimulator();
    const [group] = groupNodeHidDevices([
      {
        vendorId: 0x1a2c,
        productId: 0x8fff,
        product: '2.4 Wireless Device',
        usagePage: 0xff02,
        usage: 2,
        path: 'mock',
        interface: 1,
      },
    ]);
    expect(crs.crsProtocol.match({ ...group!, backend: 'webhid' }).applicable).toBe(false);
    const mock = sim.device.group();
    const detected = await registry.detect(
      { ...group!, openInterface: () => mock.openInterface(mock.interfaces[1]!) },
      { level: 'handshake', consent },
    );
    expect(detected.selected?.protocolId).toBe(id);
    expect(opcodes(sim)).toEqual([14]);
  });

  it('has evidence for every command and backs up only a restorable lighting mode', async () => {
    const sim = new crs.CrsSimulator(false);
    const { driver } = await connect(sim);
    const caps = driver.getCapabilities();
    const commands = crs.CRS_LEDGER.filter((x) => x.implemented);
    expect(commands.map((x) => x.name).sort()).toEqual(Object.keys(crs.CrsOp).sort());
    for (const e of commands)
      for (const f of e.usedBy)
        expect(evidenceRank(caps[f].confidence)).toBeLessThanOrEqual(evidenceRank(e.evidence));
    expect((await collectBackup(driver)).provenance).toEqual({});
    await driver.setPerKeyRgb({ 15: { r: 1, g: 2, b: 3 } });
    expect((await collectBackup(driver)).provenance).toEqual({ perKeyRgb: 'mirror' });
    await driver.setRgbConfig({ ...(await driver.getRgbConfig()), effect: 2 });
    expect((await collectBackup(driver)).provenance).toEqual({ rgb: 'mirror' });
    await driver.disconnect();
  });

  it('stops a live frame when permission is revoked during the delay', async () => {
    const sim = new crs.CrsSimulator(false);
    let enabled = true;
    const { driver } = await connectKeyboard(sim.device.group(), {
      registry,
      consent,
      allowExperimental: () => enabled,
      sleep: async () => {
        enabled = false;
      },
    });
    await expect(driver.setPerKeyRgb({ 15: { r: 1, g: 2, b: 3 } })).rejects.toMatchObject({
      code: 'SAFETY_BLOCKED',
    });
    expect(opcodes(sim)).toEqual([14, 14, 7]);
    await driver.disconnect();
  });

  it('uses only the command collection, accepts 0%, refreshes battery and requires a separate profile choice', async () => {
    const sim = new crs.CrsSimulator();
    sim.battery = 0;
    const { driver, detection } = await connect(sim);
    expect(detectionVerdict(detection, registry)).toMatchObject({
      kind: 'FIRMWARE_UNVERIFIED',
      confidence: 'HIGH',
    });
    expect(sim.device.traffic).toEqual([
      {
        op: 'output',
        usagePage: 0xff02,
        reportId: 0,
        data: Uint8Array.of(0xaa, 0x55, 0xcc, 0x33, 0x0e, ...new Array(59).fill(0)),
      },
    ]);
    expect(await driver.getDeviceInfo()).toMatchObject({
      transport: '2.4ghz',
      profileChoice: { id: profile },
      battery: { level: 0, charging: null },
    });
    expect(driver.getCapabilities().rgb.write).toBe(false);
    expect(driver.getLayout().keys).toEqual([]);
    expect(() => driver.confirmProfile!('wrong')).toThrow();
    await expect(driver.setPerKeyRgb({ 15: { r: 1, g: 2, b: 3 } })).rejects.toMatchObject({
      code: 'SAFETY_BLOCKED',
    });
    expect(opcodes(sim)).toEqual([14]);
    sim.battery = 100;
    expect(await driver.getBattery()).toEqual({ level: 100, charging: null });
    driver.confirmProfile!(profile);
    expect((await driver.getDeviceInfo()).profileId).toBe(profile);
    expect(
      writeDecision(driver.getCapabilities().rgb, { simulated: false, experimentalEnabled: false })
        .kind,
    ).toBe('experimental');
    await driver.disconnect();
    expect(driver.getCapabilities().rgb.write).toBe(false);
  });

  it.each([
    [
      'echo',
      (r: Uint8Array) => {
        r.fill(0, 5);
        return r;
      },
    ],
    ['bad magic', mockCorruptions.flipByte(0)],
    ['wrong opcode', mockCorruptions.flipByte(4)],
    [
      'wrong link',
      (r: Uint8Array) => {
        r[6] = 3;
        return r;
      },
    ],
    ['invalid percent', mockCorruptions.flipByte(5)],
    ['truncated', mockCorruptions.truncate(7)],
    ['extra report ID', mockCorruptions.prependByte(0)],
  ] as const)('rejects %s with no further traffic', async (_, mutate) => {
    const sim = new crs.CrsSimulator();
    sim.device.inject({ kind: 'corrupt', op: 'input', mutate });
    await expect(connect(sim)).rejects.toMatchObject({ code: 'UNSUPPORTED_PROTOCOL' });
    expect(opcodes(sim)).toEqual([14]);
  });

  it('rejects a silent receiver and closes the probe channel', async () => {
    vi.useFakeTimers();
    const sim = new crs.CrsSimulator();
    sim.device.inject({ kind: 'timeout', op: 'input' });
    const failed = expect(connect(sim)).rejects.toMatchObject({ code: 'UNSUPPORTED_PROTOCOL' });
    await vi.advanceTimersByTimeAsync(800);
    await failed;
    expect(sim.device.transportFor(0xff02)?.opened).toBe(false);
    expect(opcodes(sim)).toEqual([14]);
  });

  it('wired status selects the cable layout and honors changes to write consent', async () => {
    const sim = new crs.CrsSimulator(false);
    let enabled = false;
    const { driver } = await connect(sim, () => enabled);
    expect(driver.transport).toBe('usb');
    expect(driver.getLayout().id).toBe(profile);
    const config = {
      ...(await driver.getRgbConfig()),
      effect: 9,
      colorful: false,
      color: { r: 0, g: 255, b: 0 },
      direction: 'right' as const,
    };
    await expect(driver.setRgbConfig(config)).rejects.toMatchObject({ code: 'SAFETY_BLOCKED' });
    enabled = true;
    expect(driver.getRgbEffects().effects).toHaveLength(19);
    for (const effect of [-1, 19, 23, NaN, 1.2])
      await expect(driver.setRgbConfig({ ...config, effect })).rejects.toThrow();
    expect(opcodes(sim)).toEqual([14]);
    await driver.setRgbConfig(config);
    expect([...sim.device.traffic.at(-1)!.data.slice(4, 11)]).toEqual([7, 9, 4, 2, 1, 1, 2]);
    expect(await driver.getRgbConfig()).toEqual(config);
    enabled = false;
    await expect(driver.setRgbConfig(config)).rejects.toMatchObject({ code: 'SAFETY_BLOCKED' });
    expect(opcodes(sim)).toEqual([14, 14, 7]);
    await driver.disconnect();
  });

  it('maps 82 keys to their wire positions and preserves the Sonix layout', () => {
    const keys = getLayout(profile).keys;
    expect(keys).toHaveLength(82);
    expect(new Set(keys.map((k) => k.light)).size).toBe(82);
    expect(Object.fromEntries(keys.map((k) => [k.id, k.light]))).toMatchObject({
      Esc: 15,
      F12: 3,
      Del: 43,
      Home: 31,
      PgUp: 32,
      PgDn: 41,
      End: 42,
      Tab: 57,
      Q: 56,
      A: 59,
      Enter: 70,
      Z: 89,
      Space: 94,
      Fn: 97,
      Right: 101,
    });
    expect(getLayout('ak820-max').keys[0]!.light).toBe(1);
  });

  it('sends the six bounded frames in order, keeps them live and stops on mode change or disconnect', async () => {
    vi.useFakeTimers();
    const sim = new crs.CrsSimulator();
    const { driver } = await connect(sim);
    driver.confirmProfile!(profile);
    await expect(driver.setPerKeyRgb({ 0: { r: 255, g: 0, b: 0 } })).rejects.toThrow();
    await expect(driver.setPerKeyRgb({ 15: { r: 256, g: 0, b: 0 } })).rejects.toThrow();
    const colors = { 15: { r: 255, g: 0, b: 1 }, 101: { r: 0, g: 25, b: 255 } };
    const result = await runTransaction(
      { label: 'CRS', acknowledged: false, apply: (c) => driver.setPerKeyRgb(c) },
      undefined,
      colors,
    );
    expect(result.outcome).toBe('SENT_UNVERIFIED');
    expect(opcodes(sim)).toEqual([14, 14, 7, 11, 9, 246, 247, 248, 249, 250, 251]);
    expect([...sim.device.traffic[2]!.data.slice(5, 11)]).toEqual([23, 4, 3, 0, 7, 0]);
    expect([...sim.leds.slice(45, 48)]).toEqual([254, 0, 1]);
    expect([...sim.leds.slice(303, 306)]).toEqual([0, 25, 254]);
    expect(sim.leds.filter(Boolean)).toHaveLength(4);
    expect(sim.device.traffic.every((x) => x.usagePage === 0xff02 && x.data.length === 64)).toBe(
      true,
    );
    await vi.advanceTimersByTimeAsync(6100);
    expect(opcodes(sim).slice(11)).toEqual([14, 14]);
    await driver.setRgbConfig({ ...(await driver.getRgbConfig()), effect: 6 });
    await vi.advanceTimersByTimeAsync(6100);
    expect(opcodes(sim).at(-1)).toBe(7);
    await driver.setPerKeyRgb(colors);
    await driver.disconnect();
    await vi.advanceTimersByTimeAsync(6100);
    expect(opcodes(sim).at(-1)).toBe(251);
    expect(opcodes(sim)).not.toContain(10);
  });

  it('queues an edit behind status, stops polling after link loss and never replays a frame', async () => {
    vi.useFakeTimers();
    const sim = new crs.CrsSimulator(false);
    const { driver } = await connect(sim);
    await Promise.all([driver.getBattery(), driver.setPerKeyRgb({ 15: { r: 1, g: 2, b: 3 } })]);
    expect(opcodes(sim).slice(0, 4)).toEqual([14, 14, 14, 7]);
    const n = sim.device.traffic.length;
    sim.mode = 0;
    await vi.advanceTimersByTimeAsync(6100);
    expect(opcodes(sim).slice(n)).toEqual([14]);
    sim.mode = 3;
    await driver.getBattery();
    await vi.advanceTimersByTimeAsync(6100);
    expect(opcodes(sim).slice(n)).toEqual([14, 14]);
    await driver.disconnect();
  });

  it('aborts before a write if the link changed, and does not resume after disconnect', async () => {
    const sim = new crs.CrsSimulator(false);
    const { driver } = await connect(sim);
    sim.mode = 1;
    const config = await driver.getRgbConfig();
    await expect(driver.setRgbConfig(config)).rejects.toMatchObject({ code: 'MALFORMED_RESPONSE' });
    sim.device.disconnect();
    await expect(driver.setRgbConfig(config)).rejects.toMatchObject({ code: 'TRANSPORT' });
    expect(opcodes(sim)).toEqual([14, 14]);
    await driver.disconnect();
  });
});
