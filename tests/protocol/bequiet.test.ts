import { describe, expect, it } from 'vitest';
import {
  Evidence,
  MemoryStateStore,
  ProtocolError,
  ReadbackMismatchError,
  TimeoutError,
} from '@openkey/core';
import { ProtocolRegistry, connectKeyboard } from '@openkey/protocols';
import {
  BeQuietSession,
  BeQuietSimulator,
  Op,
  batches,
  beQuietProtocol,
  checkCommand,
  reports,
} from '../../packages/protocols/src/families/bequiet/index.js';
import { noSleep } from '../helpers.js';

const registry = new ProtocolRegistry().register(beQuietProtocol);
const orange = { r: 255, g: 42, b: 0 };

async function open(sim: BeQuietSimulator, sleep: (ms: number) => Promise<void> = noSleep) {
  const { driver } = await connectKeyboard(sim.device.group(), {
    registry,
    level: 'handshake',
    store: new MemoryStateStore(),
    sleep,
  });
  return driver;
}

describe('Light Mount', () => {
  it('encodes unnumbered reports with a little-endian CRC', () => {
    const expected = (prefix: number[], lo: number, hi: number) => {
      const bytes = new Uint8Array(64);
      bytes.set(prefix);
      bytes.set([lo, hi], 62);
      return bytes;
    };
    expect(reports(Op.identify, 0)).toEqual([expected([6, 0, 0, 0, 0, 3, 1], 0xb9, 0x17)]);
    expect(reports(Op.inspect, 1)).toEqual([expected([6, 0, 1, 0, 1, 16, 1], 5, 0x8d)]);
    expect(reports(Op.select, 2, [3])).toEqual([expected([7, 0, 1, 0, 2, 16, 2, 3], 0xf2, 0x30)]);
    const [one] = batches({ 46: orange }, new Set([46]));
    expect(reports(Op.paint, 4, one)).toEqual([
      expected([14, 0, 1, 0, 4, 16, 13, 2, 3, 46, 0, 255, 42, 0, 0], 0x2b, 0x86),
    ]);
    expect(() => checkCommand(0xffff)).toThrow(ProtocolError);
  });

  it('requires the USB identity and both collections before probing', async () => {
    const sim = new BeQuietSimulator();
    const group = sim.device.group();
    expect(beQuietProtocol.match(group).applicable).toBe(true);
    expect((await registry.detect(group)).selected?.identification).not.toBe('identified');
    expect(sim.device.traffic).toHaveLength(0);
    expect(
      beQuietProtocol.match({ ...group, interfaces: group.interfaces.slice(0, 1) }).applicable,
    ).toBe(false);
    group.interfaces[0]!.interfaceNumber = 3;
    expect(beQuietProtocol.match(group).applicable).toBe(false);
    group.interfaces[0]!.interfaceNumber = 2;
    group.identity.productId = 0;
    expect(beQuietProtocol.match(group).applicable).toBe(false);
  });

  it.each(['silent', 'version', 'crc', 'echo', 'short'])(
    'rejects a bad probe (%s)',
    async (fault) => {
      const sim = new BeQuietSimulator();
      if (fault === 'silent') sim.silent.add(Op.identify);
      else if (fault === 'version') sim.version[0] = 0;
      else
        sim.device.inject({
          op: 'input',
          kind: 'corrupt',
          mutate: (r) => {
            if (fault === 'short') return r.slice(0, 15);
            if (fault === 'echo') return reports(Op.identify, r[4]! + 1, sim.version)[0]!;
            r[63] = r[63]! ^ 1;
            return r;
          },
        });
      const result = await registry.detect(sim.device.group(), { level: 'handshake' });
      expect(result.selected).toBeNull();
      expect(sim.device.traffic.map((t) => [...t.data.slice(5, 7)])).toEqual([[3, 1]]);
    },
  );

  it('keeps device information when the mode query times out', async () => {
    const sim = new BeQuietSimulator();
    sim.silent.add(Op.inspect);
    const driver = await open(sim);
    expect((await driver.getDeviceInfo()).model).toBe('be quiet! Light Mount');
    expect(driver.getCapabilities().perKeyRgb.write).toBe(false);
    await expect(driver.setPerKeyRgb({ 0: orange })).rejects.toThrow();
  });

  it('accepts trailing mode data but requires the mode byte', async () => {
    const sim = new BeQuietSimulator();
    const transport = sim.device.transportFor(0xff00)!;
    await transport.open();
    const session = new BeQuietSession(transport, noSleep);
    const reply = (data: number[]) =>
      sim.device.inject({
        op: 'input',
        kind: 'corrupt',
        mutate: (r) => reports(Op.inspect, r[4]!, data)[0]!,
      });
    reply([3, 42, 0]);
    await expect(session.mode()).resolves.toBe(3);
    reply([]);
    await expect(session.mode()).rejects.toThrow(ProtocolError);
    await transport.close();
  });

  it('rejects unknown modes and checks the mode change before sending colours', async () => {
    const sim = new BeQuietSimulator();
    sim.mode = 255;
    await expect(open(sim)).rejects.toThrow();
    sim.mode = 1;
    sim.frozen = true;
    const driver = await open(sim);
    await expect(driver.setPerKeyRgb({ 0: orange })).rejects.toThrow(ReadbackMismatchError);
    expect(sim.colors).toEqual({});
    expect(await driver.getPerKeyRgb()).toEqual({});
  });

  it('ignores an expired reply even if it arrives after the next request', async () => {
    const sim = new BeQuietSimulator();
    const transport = sim.device.transportFor(0xff00)!;
    await transport.open();
    const session = new BeQuietSession(transport, noSleep, 20);
    sim.silent.add(Op.inspect);
    await expect(session.mode()).rejects.toThrow(TimeoutError);
    const old = sim.device.traffic[0]!.data[4]!;
    const result = session.mode();
    transport.queue.push(reports(Op.inspect, old, [3])[0]!);
    await expect(result).rejects.toThrow(TimeoutError);
  });

  it('never uses the number of an unanswered request again', async () => {
    const sim = new BeQuietSimulator();
    const transport = sim.device.transportFor(0xff00)!;
    await transport.open();
    sim.silent.add(Op.inspect);
    const session = new BeQuietSession(transport, noSleep, 0);
    for (let i = 0; i < 256; i++) await expect(session.mode()).rejects.toThrow(TimeoutError);
    expect(new Set(sim.device.traffic.map((t) => t.data[4])).size).toBe(256);
    await expect(session.mode()).rejects.toThrow(ProtocolError);
    expect(sim.device.traffic).toHaveLength(256);
    await transport.close();
  });

  it('numbers the keys as measured on both boards', async () => {
    const driver = await open(new BeQuietSimulator());
    const at = () => new Map(driver.getLayout().keys.map((k) => [k.light, k.label]));
    const iso = at();
    const label = (n: number) => iso.get(n);
    expect([0x2e, 0x3a, 0x3f, 0x56, 0x6c, 0x77, 0x78, 0x7e, 0x7f, 0x88].map(label)).toEqual([
      'Esc', 'F12', '²', 'A', 'Q', '*', 'Enter', '<', 'W', '!',
    ]); // prettier-ignore
    expect([0x53, 0x69, 0x79, 0x8f, 0x9c].map(label)).toEqual(['-', '+', '4', 'Ent', '0']);
    await driver.setKeyShape!('ansi-us');
    const ansi = at();
    expect([0x61, 0x62, 0x76, 0x78, 0x7f, 0x88].map((n) => ansi.get(n))).toEqual([
      ']', '\\', "'", 'Enter', 'Z', '/',
    ]); // prettier-ignore
    await driver.disconnect();
  });

  it('sends the solid colour exactly as the maker’s program does', () => {
    const hex = (r: Uint8Array) => Array.from(r, (n) => n.toString(16).padStart(2, '0')).join('');
    // Captured from IO Center: colour E63000 at 10 % brightness.
    const [report] = reports(Op.effect, 0x2f, [0, 0, 0, 10, 50, 0, 0xe6, 0x30, 0]);
    expect(hex(report!)).toMatch(/^0f0001002f10060000000a3200e63000(00)*ddf4$/);
  });

  it('stores a solid colour, shows single colours and goes back', async () => {
    const sim = new BeQuietSimulator();
    const driver = await open(sim);
    const start = await driver.getRgbConfig();
    expect(start.effect).toBe(0);
    await driver.setPerKeyRgb({ 46: orange });
    expect((await driver.getRgbConfig()).effect).toBe(2);
    const solid = { ...start, effect: 1, color: orange, brightness: 70 };
    await driver.setRgbConfig(solid);
    expect(sim.mode).toBe(1);
    expect(sim.stored).toEqual([0, 0, 0, 70, 50, 0, 255, 42, 0]);
    expect(await driver.getRgbConfig()).toEqual(solid);
    // Back to single colours: the keyboard has cleared them, so all are sent again.
    await driver.setRgbConfig({ ...start, effect: 2 });
    expect(sim.colors).toEqual({ 46: orange });
    await driver.setRgbConfig({ ...start, effect: 0 });
    expect(sim.mode).toBe(1);
    expect((await driver.getRgbConfig()).effect).toBe(0);
    for (const bad of [{ effect: 9 }, { brightness: 101 }, { color: { r: -1, g: 0, b: 0 } }])
      await expect(driver.setRgbConfig({ ...solid, ...bad })).rejects.toThrow(ProtocolError);
    sim.silent.add(Op.effect);
    await expect(driver.setRgbConfig({ ...solid, brightness: 5 })).rejects.toThrow(TimeoutError);
    expect((await driver.getRgbConfig()).brightness).toBe(70);
  });

  it('draws everything again after a write broke off or Fn changed the effect', async () => {
    const sim = new BeQuietSimulator();
    let interrupt = false;
    const driver = await open(sim, async (ms) => {
      if (interrupt && ms === 10) {
        interrupt = false;
        sim.device.inject({ op: 'output', kind: 'timeout' });
      }
    });
    const ids = driver.getLayout().keys.map((key) => key.slot);
    const initial = { [ids[42]!]: orange };
    await driver.setPerKeyRgb(initial);
    const many = Object.fromEntries(ids.slice(0, 41).map((id) => [id, orange]));
    interrupt = true;
    await expect(driver.setPerKeyRgb(many)).rejects.toThrow(TimeoutError);
    expect(await driver.getPerKeyRgb()).toEqual(initial);
    // Only the first 40 colours of the failed change arrived; none of them may show up now.
    const patch = { [ids[41]!]: orange };
    await driver.setPerKeyRgb(patch);
    expect(sim.colors).toEqual({ ...initial, ...patch });
    expect(await driver.getPerKeyRgb()).toEqual(sim.colors);

    sim.mode = 1;
    sim.colors = {};
    await driver.setPerKeyRgb({ [ids[43]!]: orange });
    expect(sim.colors).toEqual({ ...initial, ...patch, [ids[43]!]: orange });
    await driver.disconnect();

    // A new connection does not know the colours, so it starts from dark lights.
    const fresh = await open(sim);
    await fresh.setPerKeyRgb(patch);
    expect(sim.colors).toEqual(patch);
    expect(await fresh.getPerKeyRgb()).toEqual(patch);
    await fresh.disconnect();
  });

  it.each(['iso-fr', 'ansi-us'])(
    'updates all lights and preserves untouched LEDs on %s',
    async (id) => {
      const sim = new BeQuietSimulator();
      const driver = await open(sim);
      expect(driver.getCapabilities().perKeyRgb).toMatchObject({
        confidence: Evidence.INFERRED,
        read: 'mirror',
        write: true,
      });
      await driver.setKeyShape!(id);
      const ids = driver.getLayout().keys.map((k) => k.light!);
      expect(new Set(ids).size).toBe(id === 'iso-fr' ? 166 : 165);
      const absent = id === 'iso-fr' ? [0x62, 0x89] : [0x77, 0x7e, 0x89];
      const before = sim.device.traffic.length;
      for (const n of [...absent, 0xa8])
        await expect(driver.setPerKeyRgb({ [n]: orange })).rejects.toThrow(ProtocolError);
      await expect(driver.setPerKeyRgb({ 0: { ...orange, r: 256 } })).rejects.toThrow(
        ProtocolError,
      );
      expect(sim.device.traffic).toHaveLength(before);
      const colors = Object.fromEntries(ids.map((n) => [n, { ...orange, b: n }]));
      await driver.setPerKeyRgb(colors);
      expect(sim.colors).toEqual(colors);
      expect(await driver.getPerKeyRgb()).toEqual(colors);
      const sent = sim.device.traffic.slice(before);
      expect(sent.slice(0, 4).map((t) => t.data[6])).toEqual([1, 1, 2, 1]);
      expect(sent.slice(4, 9).map((t) => t.data[1])).toEqual([128, 129, 130, 131, 4]);
      expect(sent[4]!.data[7]).toBe(40);
      expect(sent.at(-1)!.data[7]).toBe(ids.length - 160 + 1);
      await driver.setPerKeyRgb({ 45: orange });
      expect(sim.colors).toEqual({ ...colors, 45: orange });
      expect(await driver.getPerKeyRgb()).toEqual(sim.colors);
      expect(sim.device.traffic.filter((t) => t.data[1] === 0 && t.data[6] === 2)).toHaveLength(1);
      await driver.disconnect();
    },
  );
});
