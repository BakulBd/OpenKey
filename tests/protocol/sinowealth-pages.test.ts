import { describe, expect, it, vi } from 'vitest';
import {
  Evidence,
  ProtocolError,
  ReadbackMismatchError,
  TimeoutError,
  UnsupportedFeatureError,
} from '@openkey/core';
import { MockHidDevice } from '@openkey/hid';
import type { MockInterfaceSpec } from '@openkey/hid';
import { ProtocolRegistry, connectKeyboard } from '@openkey/protocols';
import { byTechProtocol } from '../../packages/protocols/src/families/by-tech/protocol.js';
import { rkClassicProtocol } from '../../packages/protocols/src/families/rk-classic/protocol.js';
import {
  ID,
  SinoSession,
  SinowealthPagesSimulator,
  allowed,
  picture,
  sinowealthPagesProtocol,
} from '../../packages/protocols/src/families/sinowealth-pages/index.js';

const registry = new ProtocolRegistry().register(sinowealthPagesProtocol);
const color = { r: 19, g: 23, b: 41 };
const open = async (sim: SinowealthPagesSimulator, waits: number[] = []) =>
  (
    await connectKeyboard(sim.device.group(), {
      registry,
      consent: [ID],
      sleep: async (ms) => {
        waits.push(ms);
      },
    })
  ).driver;

describe('SinoWealth lighting', () => {
  it('leaves the RK-G68 and incomplete or unrelated descriptors alone', () => {
    const group = new SinowealthPagesSimulator().device.group();
    const match = () => sinowealthPagesProtocol.match(group).applicable;
    expect(match()).toBe(true);
    group.identity.productId++;
    expect(match()).toBe(false);
    group.identity.productId--;
    const iface = group.interfaces[0]!;
    iface.interfaceNumber = 0;
    expect(match()).toBe(false);
    delete iface.interfaceNumber;
    expect(match()).toBe(true);
    const c = iface.collections[0]!;
    c.featureReports.pop();
    expect(match()).toBe(false);
    c.featureReports = [{ reportId: 10, size: 64 }];
    expect(match()).toBe(false);
    expect(rkClassicProtocol.match(group)).toMatchObject({ applicable: true, score: 60 });
  });

  it('routes the shared USB identity by descriptor', async () => {
    const combined = new ProtocolRegistry()
      .register(rkClassicProtocol)
      .register(byTechProtocol)
      .register(sinowealthPagesProtocol);
    const group = new SinowealthPagesSimulator().device.group();
    const c = group.interfaces[0]!.collections[0]!;
    const winner = async (device = group) => (await combined.detect(device)).selected?.protocolId;
    expect(await winner()).toBe(ID);
    expect(await winner(new SinowealthPagesSimulator('stream').device.group())).toBe(ID);
    c.featureReports[1]!.size = 519;
    expect(await winner()).toBe('by-tech');
    expect(sinowealthPagesProtocol.match(group).applicable).toBe(false);
    c.featureReports = [{ reportId: 10, size: 64 }];
    expect(await winner()).toBe('rk-classic');
  });

  it('uses one handle for two collections on interface 1', async () => {
    const group = new SinowealthPagesSimulator().device.group();
    const iface = group.interfaces[0]!;
    const c = iface.collections[0]!;
    iface.collections = c.featureReports.map((report) => ({ ...c, featureReports: [report] }));
    const openInterface = vi.spyOn(group, 'openInterface');
    const { driver } = await connectKeyboard(group, { registry, consent: [ID] });
    expect(openInterface).toHaveBeenCalledTimes(2);
    await driver.disconnect();
  });

  it('routes each report to its own WebHID collection', async () => {
    const { device } = new SinowealthPagesSimulator();
    const { info, behavior } = device.specs[0]!;
    const c = info.collections[0]!;
    const split = new MockHidDevice(
      device.identity,
      c.featureReports.map<MockInterfaceSpec>((report) => ({
        info: { collections: [{ ...c, featureReports: [report] }] },
        behavior: {
          onFeatureSet(id, data, ctx) {
            expect(id).toBe(report.reportId);
            return behavior.onFeatureSet!(id, data, ctx);
          },
          onFeatureGet(id, length, ctx) {
            expect(id).toBe(report.reportId);
            return behavior.onFeatureGet!(id, length, ctx);
          },
        },
      })),
    );
    const group = split.group();
    const openInterface = vi.spyOn(group, 'openInterface');
    const { driver } = await connectKeyboard(group, {
      registry,
      consent: [ID],
      sleep: async () => {},
    });
    await driver.setRgbConfig({ ...(await driver.getRgbConfig()), brightness: 1 });
    await driver.disconnect();
    expect(openInterface).toHaveBeenCalledTimes(4);
    for (const result of openInterface.mock.results) {
      expect((await result.value).opened).toBe(false);
    }
    group.interfaces[0]!.interfaceNumber = 1;
    expect(sinowealthPagesProtocol.match(group).applicable).toBe(false);
  });

  it('blocks unsafe report 5 payloads before transport', async () => {
    const { device } = new SinowealthPagesSimulator();
    const group = device.group();
    const session = new SinoSession(await group.openInterface(group.interfaces[0]!), 'pages');
    for (const opcode of [0x75, 0x45]) {
      const data = Uint8Array.of(opcode, 0, 0, 0, 0);
      await expect(session['send'](5, data)).rejects.toThrow(ProtocolError);
    }
    expect(device.traffic).toHaveLength(0);
    await session.close();
  });

  it('disables lighting after a settings timeout on reconnect', async () => {
    const sim = new SinowealthPagesSimulator();
    const d = await open(sim);
    const config = await d.getRgbConfig();
    await d.chooseModel!('k617');
    await d.disconnect();
    sim.silent.add('settings');
    await d.connect();
    const before = sim.device.traffic.length;
    expect(d.getCapabilities().rgb.write).toBe(false);
    expect(d.getCapabilities().perKeyRgb.write).toBe(false);
    expect(() => d.getRgbEffects()).toThrow(UnsupportedFeatureError);
    await expect(d.getRgbConfig()).rejects.toThrow(UnsupportedFeatureError);
    await expect(d.setRgbConfig(config)).rejects.toThrow(UnsupportedFeatureError);
    await expect(d.getPerKeyRgb()).rejects.toThrow(UnsupportedFeatureError);
    await expect(d.setPerKeyRgb({ 21: color })).rejects.toThrow(UnsupportedFeatureError);
    expect(sim.device.traffic).toHaveLength(before);
    await d.disconnect();
  });

  it('accepts only exact page requests, including reserved bytes', () => {
    for (const bytes of [
      [131, 182, 0, 0, 0],
      [136, 184, 0, 0, 0],
      [137, 188, 0, 64, 0],
    ]) {
      const data = Uint8Array.from(bytes);
      expect(allowed('pages', 5, data)).toBe(true);
      expect(allowed('stream', 5, data)).toBe(false);
      for (let i = 0; i < 5; i++) {
        const bad = data.slice();
        bad[i] = bad[i]! ^ 1;
        expect(allowed('pages', 5, bad)).toBe(false);
      }
      expect(allowed('pages', 5, data.slice(0, 4))).toBe(false);
    }
    expect(allowed('pages', 6, new Uint8Array(1031))).toBe(false);
  });

  it('requires consent for the settings read and rejects silence and malformed answers', async () => {
    const sim = new SinowealthPagesSimulator();
    await registry.detect(sim.device.group(), { level: 'handshake' });
    expect(sim.device.traffic).toHaveLength(0);
    sim.silent.add('settings');
    await expect(open(sim)).rejects.toThrow();
    sim.silent.clear();
    sim.device.inject({ kind: 'corrupt', op: 'feature-get', mutate: (b) => b.slice(1) });
    await expect(open(sim)).rejects.toThrow();
    const invalid = [
      [14, 0],
      [21, 21],
      [38, 90],
      [78, 0],
    ] as const;
    for (const [offset, value] of invalid) {
      const old = sim.settings[offset]!;
      sim.settings[offset] = value;
      await expect(open(sim)).rejects.toThrow();
      sim.settings[offset] = old;
    }
    for (const t of sim.device.traffic.filter((t) => t.op === 'feature-set'))
      expect([t.reportId, ...t.data]).toEqual([5, 131, 182, 0, 0, 0]);
  });

  it('changes only the selected swatch and effect, then activates and checks both pages', async () => {
    const sim = new SinowealthPagesSimulator();
    sim.settings[38] = 0xa3;
    sim.settings[1000] = 77;
    sim.palette[1020] = 88;
    const waits: number[] = [];
    const d = await open(sim, waits);
    expect(d.getCapabilities().rgb.confidence).toBe(Evidence.INFERRED);
    expect(d.getCapabilities().perKeyRgb.write).toBe(false);
    const c = { ...(await d.getRgbConfig()), speed: 4, brightness: 1, color };
    await d.setRgbConfig(c);
    expect(await d.getRgbConfig()).toEqual(c);
    expect(waits).toEqual([200, 200]);
    const sent = sim.device.traffic.filter((t) => t.op === 'feature-set' && t.reportId === 6);
    expect(sent.map((t) => [6, ...t.data.slice(0, 7)])).toEqual([
      [6, 8, 184, 0, 64, 0, 0, 0],
      [6, 3, 182, 0, 0, 0, 0, 0],
    ]);
    expect([...sim.palette.slice(38, 41)]).toEqual([19, 23, 41]);
    expect([...sim.settings.slice(38, 40)]).toEqual([0xa3, 0x41]);
    expect([sim.settings[1000], sim.palette[1020]]).toEqual([77, 88]);
    await d.setRgbConfig({ ...c, colorful: true });
    expect(sim.settings[38]).toBe(0xa7);
    for (const bad of [
      { brightness: 5 },
      { speed: 0 },
      { effect: 21 },
      { color: { ...color, r: -1 } },
    ])
      await expect(d.setRgbConfig({ ...c, ...bad })).rejects.toThrow(ProtocolError);
    sim.frozen.add('settings');
    await expect(d.setRgbConfig({ ...c, effect: 0 })).rejects.toThrow(ReadbackMismatchError);
    await d.disconnect();
  });

  it('keeps sparse key planes and refuses edits after a mode change', async () => {
    const sim = new SinowealthPagesSimulator();
    sim.keys[900] = 91;
    const d = await open(sim);
    await expect(d.setPerKeyRgb({ 21: color })).rejects.toThrow();
    await d.chooseModel!('k617');
    expect(d.getLayout().keys).toHaveLength(61);
    await expect(d.setPerKeyRgb({ 85: color })).rejects.toThrow();
    sim.silent.add('keys');
    await expect(d.getPerKeyRgb()).rejects.toThrow(TimeoutError);
    sim.silent.clear();
    await d.setPerKeyRgb({ 21: color });
    const sent = sim.device.traffic.find((t) => t.op === 'feature-set' && t.reportId === 6)!;
    expect([sent.reportId, ...sent.data.slice(0, 7)]).toEqual([6, 9, 0xbc, 0, 0x40, 0, 0, 0]);
    expect((await d.getPerKeyRgb())[21]).toEqual(color);
    expect([sim.keys[29], sim.keys[155], sim.keys[281], sim.keys[900]]).toEqual([41, 23, 19, 91]);
    expect([...sim.settings.slice(20, 22)]).toEqual([1, 21]);
    expect(sim.settings[78]).toBe(90);
    await d.chooseModel!('ks82-b');
    expect(d.getLayout().keys).toHaveLength(104);
    sim.frozen.add('keys');
    await expect(d.setPerKeyRgb({ 124: color })).rejects.toThrow(ReadbackMismatchError);
    sim.settings[14] = 0;
    await expect(d.setPerKeyRgb({ 0: color })).rejects.toThrow(ProtocolError);
    await d.disconnect();
  });

  it('streams a mirrored picture only after Apply and stops on disconnect', async () => {
    vi.useFakeTimers();
    try {
      const sim = new SinowealthPagesSimulator('stream');
      const { driver: d } = await connectKeyboard(sim.device.group(), { registry });
      expect(sim.device.traffic).toHaveLength(0);
      expect(d.getCapabilities().rgb).toMatchObject({ read: 'mirror', acknowledged: false });
      await d.setRgbConfig({ ...(await d.getRgbConfig()), color });
      expect([...sim.frame.slice(-3)]).toEqual([19, 23, 41]);
      await d.chooseModel!('k500');
      expect(picture('stream', 'k500').keys.find((k) => k.label === 'Ñ')?.light).toBe(63);
      await d.setPerKeyRgb({ 63: { ...color, b: 99 } });
      expect(sim.frame[3 + 63 * 3 + 2]).toBe(99);
      expect((await d.getPerKeyRgb())[63]?.b).toBe(99);
      await vi.advanceTimersByTimeAsync(1000);
      expect(sim.device.traffic).toHaveLength(3);
      for (const t of sim.device.traffic) {
        expect(t.data).toHaveLength(381);
        expect([t.reportId, ...t.data.slice(0, 6)]).toEqual([8, 10, 122, 1, 19, 23, 41]);
      }
      await d.disconnect();
      await vi.advanceTimersByTimeAsync(2000);
      expect(sim.device.traffic).toHaveLength(3);
    } finally {
      vi.useRealTimers();
    }
  });
});
