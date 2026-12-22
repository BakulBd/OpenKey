import { readFileSync } from 'node:fs';
import { describe, expect, it } from 'vitest';
import { guardWrites, descriptorFingerprint, PacketLog, parseSupportBundle } from '@openkey/core';
import { VIA_PROFILES, viaProfileFor } from '@openkey/devices/catalog';
import { MockHidDevice } from '@openkey/hid';
import {
  analyzeDiagnostic,
  checkProbeTraffic,
  createDefaultRegistry,
  detectionVerdict,
  openDriver,
  via,
} from '@openkey/protocols';

const identity = { vendorId: 0x3434, productId: 0x0e80, productName: 'Keychron K8 HE' };
const profile = viaProfileFor(identity)!;
const registry = createDefaultRegistry();
const fixture = parseSupportBundle(
  readFileSync('fixtures/diagnostics/keychron-k8-he-3434-0e80.json', 'utf8'),
);
const he = () => ({ profile: 0, defaultLayer: 2, launcherOnly: true, version: 4, commandSet: 2 });
const edit = { actuationPoint: 96, rtDown: 13, rtUp: 19, continuous: false };
type Sim = InstanceType<typeof via.ViaSimulator>;

async function connect(sim: Sim) {
  const group = sim.device.group();
  const report = await registry.detect(group, { level: 'handshake' });
  expect(report.selected?.identification).toBe('identified');
  const opened = await openDriver(group, report, { registry, log: new PacketLog() });
  return opened.driver as InstanceType<typeof via.ViaDriver>;
}
const writes = (sim: Sim) =>
  sim.device.traffic.filter(({ data }) => data[0] === 0xa9 && [0x14, 0x1f].includes(data[1]!));

describe('Keychron K8 HE USB identification', () => {
  it('replays 0b8be206 offline and uses only FF60:0061 on a live handshake', async () => {
    const analysis = await analyzeDiagnostic(fixture, registry);
    expect(descriptorFingerprint(fixture.device!)).toBe('0b8be206');
    expect(analysis.detection.catalog).toMatchObject({
      model: 'K8 HE',
      status: 'community',
      hardware: { hallEffect: true },
    });
    expect(analysis.verdict.writeEligible).toBe(false);
    const device = new MockHidDevice(
      identity,
      analysis.group.interfaces.map((info, index) => ({
        info,
        behavior: {
          onOutput: (_id, data, ctx) => {
            expect(index).toBe(1);
            expect(data[0]).toBe(1);
            const reply = new Uint8Array(33);
            reply.set([1, 0, 12], 1);
            ctx.emitInput(reply);
          },
        },
      })),
    );
    await registry.detect(device.group(), { level: 'passive' });
    expect(device.traffic).toHaveLength(0);
    const d = await registry.detect(device.group(), { level: 'handshake' });
    expect(d.selected?.protocolId).toBe('qmk-via');
    expect(device.traffic).toHaveLength(1);
    expect(device.traffic[0]).toMatchObject({ usagePage: 0xff60, reportId: 0 });
  });

  it('retries only a timed-out VIA read on the K8 HE', async () => {
    const sim = await via.ViaSimulator.forProfile(profile);
    sim.device.inject({ kind: 'timeout', op: 'input' });
    const result = await registry.detect(sim.device.group(), { level: 'handshake' });
    expect(sim.commands).toEqual([1, 1]);
    expect(
      result.candidates.find((c) => c.protocol.id === 'qmk-via')?.probe?.steps.map((s) => s.status),
    ).toEqual(['info', 'pass']);
  });

  it('explains silence, keeps the device unconfirmed and never guesses the adapter', async () => {
    const sim = await via.ViaSimulator.forProfile(profile);
    for (let i = 0; i < 3; i++) sim.device.inject({ kind: 'timeout', op: 'input' });
    const group = { ...sim.device.group(), backend: 'webhid' as const };
    const result = await registry.detect(group, { level: 'handshake' });
    expect(sim.commands).toEqual([1, 1, 0xa0]);
    expect(result.selected).toBeNull();
    const verdict = detectionVerdict(result, registry);
    expect(verdict.writeEligible).toBe(false);
    expect(verdict.conflicts.join(' ')).toMatch(/Timed out.*Cable/);
    await expect(
      openDriver(group, result, { registry, log: new PacketLog(), protocolId: 'qmk-via' }),
    ).rejects.toThrow(/confirm/);
  });

  it.each([
    ['truncated', new Uint8Array(3), /length/],
    ['stale', new Uint8Array(32), /echoes/],
    ['echo-only', new Uint8Array([1, ...Array<number>(31).fill(0)]), /version/],
  ] as const)('does not mask a %s response with a Launcher probe', async (_name, bad, reason) => {
    const sim = await via.ViaSimulator.forProfile(profile);
    sim.device.inject({ kind: 'corrupt', op: 'input', mutate: () => bad });
    const result = await registry.detect(sim.device.group(), { level: 'handshake' });
    expect(result.selected).toBeNull();
    expect(sim.commands).toEqual([1]);
    expect(result.candidates.find((c) => c.protocol.id === 'qmk-via')?.probe?.summary).toMatch(
      reason,
    );
  });

  it('does not run vendor commands for unlisted boards, wireless links or Vial', async () => {
    for (const variant of ['pid', 'vid', 'vial', 'wireless']) {
      const sim = new via.ViaSimulator({
        identity: {
          ...identity,
          ...(variant === 'pid'
            ? { productId: 0x0e8f }
            : variant === 'vid'
              ? { vendorId: 0x3435 }
              : variant === 'vial'
                ? { serialNumber: via.VIAL_SERIAL_MAGIC }
                : {}),
        },
        he: he(),
      });
      const group = sim.device.group();
      if (variant === 'wireless') group.transportHint = 'bluetooth';
      expect((await registry.detect(group, { level: 'handshake' })).selected).toBeNull();
      expect(sim.commands).toEqual([1]);
    }
  });

  it('rejects incompatible Launcher replies and preserves normal VIA when HE is unavailable', async () => {
    for (const bad of [{ version: 5 }, { commandSet: 1 }, { profile: 3 }, { defaultLayer: 1 }]) {
      const sim = new via.ViaSimulator({ identity, he: { ...he(), ...bad } });
      expect(
        (await registry.detect(sim.device.group(), { level: 'handshake' })).selected,
      ).toBeNull();
      expect(writes(sim)).toHaveLength(0);
    }
    const standard = new via.ViaSimulator({
      identity,
      rows: 6,
      cols: 16,
      layers: 4,
      he: { ...he(), launcherOnly: false, version: 5 },
    });
    const driver = await connect(standard);
    expect(driver.getCapabilities().keymap.write).toBe(true);
    expect(driver.getCapabilities().actuation.write).toBe(false);
    await expect(driver.setActuations({ 49: edit })).rejects.toThrow(/confirmed/);
  });

  it('revalidates Launcher when reopening a probed device', async () => {
    const config = he();
    const sim = new via.ViaSimulator({ identity, he: config });
    const group = sim.device.group();
    const report = await registry.detect(group, { level: 'handshake' });
    expect(report.selected?.identification).toBe('identified');
    config.version = 3;
    await expect(openDriver(group, report, { registry, log: new PacketLog() })).rejects.toThrow(
      /analog matrix version/,
    );
    expect(writes(sim)).toHaveLength(0);
  });

  it.each([0, 2])(
    'rechecks command set %i on open and keeps unrelated VIA writes unavailable',
    async (commandSet) => {
      const sim = new via.ViaSimulator({ identity, he: { ...he(), commandSet } });
      const group = sim.device.group();
      const report = await registry.detect(group, { level: 'handshake' });
      expect(checkProbeTraffic(via.viaProtocol, sim.device.traffic, 'handshake')).toEqual([]);
      expect(sim.commands).toEqual([1, 0xa0, 0xa2, 0xa3, 0xa9, 0xa9]);
      const driver = (await openDriver(group, report, { registry, log: new PacketLog() })).driver;
      expect((await driver.getDeviceInfo()).protocol.name).toBe('Keychron Launcher');
      expect(driver.getLayout().keys).toHaveLength(87);
      expect(driver.getCapabilities().actuation.write).toBe(true);
      for (const key of ['keymap', 'rgb', 'macros', 'sleep'] as const)
        expect(driver.getCapabilities()[key].write).toBe(false);
      await expect(driver.getKeymap()).rejects.toThrow();
      await expect(driver.setMacros([])).rejects.toThrow();
      expect(sim.commands.slice(6)).toEqual([0xa0, 0xa2, 0xa3, 0xa9, 0xa9]);
    },
  );
});

describe('Keychron and Lemokey HE boards of every matrix size', () => {
  const boards = VIA_PROFILES.filter((p) => p.magnetic);

  it('covers the reviewed HE firmware and leaves the P3 HE travel units alone', () => {
    expect(boards).toHaveLength(34);
    expect(new Set(boards.map((p) => `${p.rows}×${p.cols}`))).toEqual(
      new Set(['5×14', '5×15', '6×5', '6×15', '6×16', '6×19', '6×21']),
    );
    const p3 = VIA_PROFILES.filter((p) => p.hallEffect && !p.magnetic);
    expect(p3.map((p) => p.name)).toEqual(['Lemokey P3 HE']);
  });

  it('sends no analog matrix command to a P3 HE', async () => {
    const p3 = viaProfileFor({ vendorId: 0x362d, productId: 0x0630 })!;
    const sim = await via.ViaSimulator.forProfile(p3);
    const driver = await connect(sim);
    expect(driver.getCapabilities().actuation.write).toBe(false);
    expect(driver.getCapabilities().keymap.write).toBe(true);
    expect(driver.getRgbEffects().effects).toHaveLength(23);
    expect(sim.commands.some((c) => c >= 0xa0)).toBe(false);
  });

  it.each(boards)('edits the first and last key of the $name ($id)', async (p) => {
    const sim = await via.ViaSimulator.forProfile(p);
    const driver = await connect(sim);
    const slots = driver.getLayout().keys.map((k) => k.slot);
    const inMatrix = slots.filter((s) => s < p.rows * p.cols);
    const [first, last] = [Math.min(...inMatrix), Math.max(...inMatrix)];
    const before = await driver.getActuations();
    expect(before).toHaveLength(p.rows * p.cols);
    // Matrix holes are locked, real keys are not.
    for (let s = 0; s < before.length; s++)
      expect(!!before[s]!.locked, `slot ${s}`).toBe(!inMatrix.includes(s));
    await driver.setActuations({ [first]: edit, [last]: edit });
    const [travel, save] = writes(sim).map((t) => t.data);
    expect(writes(sim)).toHaveLength(2);
    expect(save![1]).toBe(0x1f);
    // One 24-bit little-endian column mask per row, low column first.
    const masks = Array.from({ length: p.rows }, (_, r) => {
      const at = 8 + 3 * r;
      return travel![at]! | (travel![at + 1]! << 8) | (travel![at + 2]! << 16);
    });
    const wanted = Array<number>(p.rows).fill(0);
    for (const s of [first, last]) wanted[Math.floor(s / p.cols)]! |= 1 << (s % p.cols);
    expect(masks).toEqual(wanted);
    expect([...travel!.slice(8 + 3 * p.rows)].every((b) => b === 0)).toBe(true);
    const after = await driver.getActuations();
    expect(after[first]).toEqual(edit);
    expect(after[last]).toEqual(edit);
    expect(after.filter((v, i) => i !== first && i !== last)).toEqual(
      before.filter((v, i) => i !== first && i !== last),
    );
  });

  it('refuses a profile whose reported size belongs to another matrix', async () => {
    const k10 = viaProfileFor({ vendorId: 0x3434, productId: 0x0ea0 })!;
    const sim = new via.ViaSimulator({
      identity: { vendorId: 0x3434, productId: 0x0ea0, productName: k10.name },
      rows: 6,
      cols: 16,
      he: { profile: 0, defaultLayer: 2, launcherOnly: true },
    });
    const report = await registry.detect(sim.device.group(), { level: 'handshake' });
    expect(report.selected).toBeNull();
    expect(writes(sim)).toHaveLength(0);
  });

  it('refuses mask bits past the last column', async () => {
    const q4 = viaProfileFor({ vendorId: 0x3434, productId: 0x0b40 })!;
    const sim = await via.ViaSimulator.forProfile(q4);
    const group = sim.device.group();
    const s = via.ViaSession.forDevice(await group.openInterface(group.interfaces[0]!), group);
    const travel = (...mask: number[]) => [
      0xa9,
      0x14,
      0,
      1,
      20,
      0,
      0,
      0,
      ...mask,
      ...Array<number>(12).fill(0),
    ];
    for (const bad of [travel(0, 0x40, 0), travel(0, 0, 1), travel(0, 0, 0)])
      await expect(s.command(bad)).rejects.toThrow(/Unrecognized/);
    expect(await s.command(travel(0, 0x20, 0))).not.toBeNull();
  });
});

describe('Keychron analog matrix v4', () => {
  it('checks both ends of the K8 HE range and preserves unchanged inherited settings', async () => {
    const sim = await via.ViaSimulator.forProfile(profile);
    const driver = await connect(sim);
    const settings = await driver.getActuations();
    await driver.setActuations({ 49: settings[49]! });
    expect(writes(sim)).toHaveLength(0);
    for (const actuationPoint of [6, 249])
      await expect(driver.setActuations({ 49: { ...edit, actuationPoint } })).rejects.toThrow(
        /0.2–3.8/,
      );
    await driver.setActuations({
      49: { ...edit, actuationPoint: 13 },
      50: { ...edit, actuationPoint: 242 },
    });
    const back = await driver.getActuations();
    expect(back[49]?.actuationPoint).toBe(13);
    expect(back[50]?.actuationPoint).toBe(242);
  });

  it('offers only the original RGB effects on legacy firmware', async () => {
    const sim = new via.ViaSimulator({
      identity,
      rows: 6,
      cols: 16,
      layers: 4,
      he: { ...he(), commandSet: 0, launcherOnly: false },
    });
    const driver = await connect(sim);
    expect(driver.getRgbEffects().effects).toHaveLength(23);
    expect(driver.getCapabilities().actuation.write).toBe(true);
  });

  it.each([false, true])(
    'applies a masked batch with independent press and release distances (Launcher only %s)',
    async (launcherOnly) => {
      const sim = new via.ViaSimulator({
        identity,
        rows: 6,
        cols: 16,
        layers: 4,
        he: { ...he(), profile: 2, launcherOnly },
      });
      const driver = await connect(sim);
      expect(driver.initialLayer).toBe('layer2');
      expect(driver.analogProfile).toBe(3);
      const guarded = guardWrites(driver, () => ({ simulated: false, experimentalEnabled: false }));
      const before = await guarded.getActuations();
      expect(before[49]).toEqual({ actuationPoint: 128, rtDown: 0, rtUp: 0, continuous: false });
      await expect(guarded.setActuations({ 49: edit })).rejects.toThrow(/experimental/);
      expect(writes(sim)).toHaveLength(0);
      await driver.setActuations({
        49: edit,
        50: edit,
        86: edit,
        10: { ...edit, rtDown: 64, rtUp: 96 },
      });
      const packets = writes(sim).map((t) => t.data);
      expect(packets.map((p) => p[1])).toEqual([0x14, 0x14, 0x1f]);
      const batch = packets.find((p) => p[5] === 2)!;
      expect([...batch.slice(0, 8)]).toEqual([0xa9, 0x14, 2, 2, 15, 2, 3, 0]);
      expect(batch[8 + 3 * 3]).toBe(6);
      expect(batch[8 + 5 * 3]).toBe(64);
      expect(sim.heSaves).toBe(1);
      const after = await driver.getActuations();
      expect(after[10]).toEqual({ ...edit, rtDown: 64, rtUp: 96 });
      for (const slot of [49, 50, 86]) expect(after[slot]).toEqual(edit);
      expect(after[51]).toEqual(before[51]);
      await driver.setActuations({ 49: edit });
      expect(sim.heSaves).toBe(1);
      await driver.disconnect();
      await expect(driver.setActuations({ 49: edit })).rejects.toThrow();
    },
  );

  it('protects matrix holes, advanced bindings, inherited values, malformed data and switched profiles', async () => {
    const config = he();
    const sim = new via.ViaSimulator({ identity, he: config });
    sim.heRecords[4 * (50 + 1) + 2] = 0x30;
    sim.heRecords[0] = 82;
    const driver = await connect(sim);
    await expect(driver.setActuations({ 49: edit })).rejects.toThrow(/Read/);
    const values = await driver.getActuations();
    expect(values[49]).toEqual({ actuationPoint: 128, rtDown: 26, rtUp: 26, continuous: false });
    expect(values[50]?.locked).toBe(true);
    const hole = values.findIndex((v, i) => v.locked && i !== 50);
    expect(hole).toBeGreaterThanOrEqual(0);
    const invalidChanges: Record<number, typeof edit>[] = [
      { 50: edit },
      { [hole]: edit },
      { 51: { ...edit, continuous: true } },
      { 51: { ...edit, actuationPoint: 255 } },
      { 51: { ...edit, rtUp: 0 } },
    ];
    for (const invalid of invalidChanges)
      await expect(driver.setActuations({ 49: edit, ...invalid })).rejects.toThrow();
    sim.heRecords[0] = 81;
    await expect(driver.setActuations({ 49: edit })).rejects.toThrow(/changed/);
    await driver.getActuations();
    config.profile = 1;
    await expect(driver.setActuations({ 49: edit })).rejects.toThrow(/profile changed/);
    expect(writes(sim)).toHaveLength(0);
  });

  it('stops before saving if the staged key differs and blocks reset, calibration and unsupported raw commands', async () => {
    const sim = new via.ViaSimulator({ identity, he: he() });
    const driver = await connect(sim);
    await driver.getActuations();
    for (let i = 0; i < 19; i++)
      sim.device.inject({ kind: 'corrupt', op: 'input', mutate: (b) => b });
    sim.device.inject({
      kind: 'corrupt',
      op: 'input',
      mutate: (b) => {
        b[6] = 0;
        return b;
      },
    });
    await expect(driver.setActuations({ 49: edit })).rejects.toThrow(/readback/);
    expect(sim.heSaves).toBe(0);
    const group = sim.device.group();
    const s = via.ViaSession.forDevice(await group.openInterface(group.interfaces[0]!), group);
    for (const op of [
      [0xa9, 0x1e, 0],
      [0xa9, 0x40],
      [0xa9, 0x11, 0],
      [0xa9, 0x12, 0, 0, 0, 27],
      [0xa9, 0x14, 0, 1, 20, 0, 0, 1],
      [0xaa],
      [0xab],
    ])
      await expect(s.command(op)).rejects.toThrow(/Unrecognized/);
  });
});
