import { describe, expect, it } from 'vitest';
import {
  Evidence,
  FeatureStatus,
  MemoryStateStore,
  PacketLog,
  ProtocolError,
  ReadbackMismatchError,
  TimeoutError,
  UnsupportedProtocolError,
} from '@openkey/core';
import {
  checkManifest,
  checkMatchPurity,
  checkProbeTraffic,
  connectKeyboard,
  ProtocolRegistry,
} from '@openkey/protocols';
import type { WuqueDriver } from '../../packages/protocols/src/families/wuque/index.js';
import {
  WuqueSession,
  WuqueSimulator,
  WUQUE_MODELS,
  wuqueProtocol,
} from '../../packages/protocols/src/families/wuque/index.js';

async function open(sim = new WuqueSimulator(), allowExperimental = true) {
  const registry = new ProtocolRegistry().register(wuqueProtocol);
  const result = await connectKeyboard(sim.device.group(), { registry, allowExperimental });
  return { sim, driver: result.driver as WuqueDriver };
}

function frame(...bytes: number[]) {
  const b = new Uint8Array(64);
  b.set(bytes);
  return b;
}

describe('Wuque Studio', () => {
  const legacy = WUQUE_MODELS.filter((m) => !m.ae64);
  const everglide = WUQUE_MODELS.filter((m) => m.ae64);

  it.each(legacy)('identifies $model', async (model) => {
    const { driver, sim } = await open(new WuqueSimulator(model, 0xff80));
    expect((await driver.getDeviceInfo()).model).toBe(model.model);
    expect(sim.device.traffic[0]!.data).toEqual(frame(1, 1));
    expect(driver.getCapabilities().keymap.confidence).toBe(Evidence.INFERRED);
    if (!model.board) {
      const { keymap } = driver.getCapabilities();
      expect(keymap).toMatchObject({
        status: FeatureStatus.READ_ONLY,
        read: 'device',
        write: false,
      });
      expect(keymap.safety).toBeUndefined();
    }
    await driver.disconnect();
  });

  it('requires a matching interface, revision and operating mode', async () => {
    expect(wuqueProtocol.match(new WuqueSimulator(undefined, 1).device.group()).applicable).toBe(
      false,
    );
    const sim = new WuqueSimulator();
    sim.damage = (r) => {
      r[2] = 0;
      return r;
    };
    await expect(open(sim)).rejects.toThrow();
    delete sim.damage;
    sim.running = false;
    await expect(open(sim)).rejects.toThrow(UnsupportedProtocolError);
  });

  it('refuses extra columns and truncated rows', async () => {
    const sim = new WuqueSimulator();
    sim.damage = (r) => {
      if (r[0] === 3) r[46] = 4;
      return r;
    };
    await expect(open(sim)).rejects.toThrow(ProtocolError);
    sim.damage = (r) => (r[0] === 3 ? r.slice(0, 45) : r);
    await expect(open(sim)).rejects.toThrow(ProtocolError);
  });

  it('rejects unlisted requests and retires a silent command', async () => {
    const sim = new WuqueSimulator();
    const group = sim.device.group();
    const session = new WuqueSession(await group.openInterface(group.interfaces[0]!), 20);
    await expect(session.ask(255, 255)).rejects.toThrow(ProtocolError);
    await expect(session.ask(2, 5, 3)).rejects.toThrow(ProtocolError);
    sim.silent.add(0x0101);
    await expect(session.identify()).rejects.toThrow(TimeoutError);
    sim.silent.clear();
    await expect(session.identify()).rejects.toThrow(TimeoutError);
    expect(sim.device.traffic).toHaveLength(1);
  });

  it('keeps polling when lighting does not answer', async () => {
    const sim = new WuqueSimulator();
    sim.silent.add(0x0501);
    const { driver } = await open(sim);
    expect(driver.getCapabilities().rgb.write).toBe(false);
    expect(await driver.getPollingRate()).toBe(1000);
  });

  it('writes one layer and checks the actual key', async () => {
    const { driver, sim } = await open();
    const set = (usage: number) =>
      driver.setKeymap({
        layer: 'layer2',
        provenance: 'device',
        slots: { 23: { kind: 'keyboard', usage, modifiers: 0 } },
      });
    await set(7);
    expect(sim.device.traffic.at(-2)!.data).toEqual(frame(3, 4, 2, 1, 2, 7, 0));
    expect((await driver.getKeymap('layer2')).slots[23]).toMatchObject({ usage: 7 });
    await expect(set(65535)).rejects.toThrow(ProtocolError);
    sim.frozen.add(0x0304);
    await expect(set(8)).rejects.toThrow(ReadbackMismatchError);
  });

  it('edits distances without changing mode, release or axis data', async () => {
    const { sim, driver } = await open();
    sim.tuning[0] = 9;
    sim.tuning[3] = 80;
    sim.tuning[22] = 87;
    const mm = { press: 1.2, rtDown: 0.1, rtUp: 0.2, pressDead: 0.05, releaseDead: 0.3 };
    await driver.setTravel(0, mm);
    expect(sim.device.traffic.at(-2)!.data).toEqual(
      frame(
        4,
        2,
        0,
        0,
        9,
        176,
        4,
        80,
        0,
        0,
        0,
        100,
        0,
        200,
        0,
        50,
        0,
        44,
        1,
        0,
        0,
        0,
        0,
        0,
        0,
        0,
        87,
      ),
    );
    expect(await driver.getTravel(0)).toMatchObject({ mode: 9, mm });
    await expect(driver.setTravel(0, { rtDown: 0.001 })).rejects.toThrow(ProtocolError);
    await expect(driver.setTravel(2, mm)).rejects.toThrow(ProtocolError);
  });

  it('checks polling against the advertised list and the readback', async () => {
    const { driver, sim } = await open();
    await driver.setPollingRate(8000);
    expect(sim.device.traffic.at(-2)!.data).toEqual(frame(2, 5, 2, 0));
    expect(await driver.getPollingRate()).toBe(8000);
    await expect(driver.setPollingRate(125)).rejects.toThrow(ProtocolError);
    sim.frozen.add(0x0205);
    await expect(driver.setPollingRate(500)).rejects.toThrow(ReadbackMismatchError);
    await expect((await open(undefined, false)).driver.setPollingRate(500)).rejects.toThrow();
  });

  it('keeps the effect and decodes native macro events', async () => {
    const { driver, sim } = await open();
    await driver.setRgbConfig({ ...(await driver.getRgbConfig()), brightness: 60 });
    expect(sim.device.traffic.at(-2)!.data).toEqual(frame(5, 2, 0, 0, 1, 17, 60, 40, 0, 7));
    expect((await driver.getRgbConfig()).brightness).toBe(60);
    expect((await driver.getMacroRecord(0)).events).toEqual([{ code: 4, flag: 1, delay: 10 }]);
  });

  it('round trips advanced assignments and refuses unsafe codes', async () => {
    const { driver, sim } = await open();
    await driver.setAdvanced(1, 3, [4, 225], [44, 1]);
    expect(sim.device.traffic.at(-2)!.data).toEqual(frame(6, 2, 0, 1, 3, 4, 0, 225, 0, 44, 1));
    expect(await driver.getAdvanced(1)).toEqual({ mode: 3, data: [4, 0, 225, 0, 44, 1] });
    await expect(driver.setAdvanced(1, 3, [4, 65535], [0, 0])).rejects.toThrow(ProtocolError);
  });

  it('accepts the captured application reply and cleans up a failed direct connect', async () => {
    const sim = new WuqueSimulator();
    const driver = await wuqueProtocol.createDriver(sim.device.group(), {
      log: new PacketLog(),
      store: new MemoryStateStore(),
    });
    sim.running = false;
    await expect(driver.connect()).rejects.toThrow(ProtocolError);
    sim.damage = (r) =>
      r[0] === 1 && r[1] === 2 ? frame(1, 2, 1, 0, 0, 27, 0, 16, 2, 1, 1, 0, 1, 0, 0, 0, 0, 54) : r;
    await driver.connect();
    expect((await driver.getDeviceInfo()).firmware.version).toBe('2.1.1.0');
    await driver.disconnect();
  });

  it('limits detection to declared reads and retail interfaces', async () => {
    expect(checkManifest(wuqueProtocol)).toEqual([]);
    const registry = new ProtocolRegistry().register(wuqueProtocol);
    for (const model of WUQUE_MODELS) {
      const sim = new WuqueSimulator(model);
      const group = sim.device.group();
      expect(checkMatchPurity(wuqueProtocol, group)).toEqual([]);
      await registry.detect(group, { level: 'handshake' });
      expect(checkProbeTraffic(wuqueProtocol, sim.device.traffic, 'handshake')).toEqual([]);
    }
    for (const [vendorId, productId] of [
      [0x1ca6, 0x1b0a],
      [0x36b5, 0x75d2],
    ] as const) {
      const sim = new WuqueSimulator({ ...legacy[0]!, vendorId, productId });
      expect(wuqueProtocol.match(sim.device.group()).applicable).toBe(false);
    }
  });

  it('blocks dangerous requests even on an identified board', async () => {
    const sim = new WuqueSimulator();
    const group = sim.device.group();
    const s = new WuqueSession(await group.openInterface(group.interfaces[0]!), 20, legacy[0]);
    await s.identify();
    const count = sim.device.traffic.length;
    for (const q of [
      [2, 1, 0],
      [2, 6, 0],
      [8, 1],
      [2, 2, 1],
      [16, 1],
    ])
      await expect(s.ask(...q)).rejects.toThrow(ProtocolError);
    for (const code of [0xf200, 0xf203, 0xf406])
      await expect(s.ask(3, 4, 0, 0, 0, code & 255, code >> 8)).rejects.toThrow(ProtocolError);
    expect(sim.device.traffic).toHaveLength(count);
  });

  it('leaves opaque Fn entries alone and validates every edit before writing', async () => {
    const { sim, driver } = await open();
    sim.keys[1]![1] = 0xf209;
    const state = await driver.getKeymap('fn');
    state.slots[0] = { kind: 'keyboard', usage: 7, modifiers: 0 };
    await driver.setKeymap(state);
    expect(await driver.getKeymap('fn')).toEqual(state);
    state.slots[0] = { kind: 'keyboard', usage: 8, modifiers: 0 };
    state.slots[23] = { kind: 'raw', bytes: [0, 242] };
    await expect(driver.setKeymap(state)).rejects.toThrow(ProtocolError);
    expect(sim.device.traffic.filter(({ data: d }) => d[0] === 3 && d[1] === 4)).toHaveLength(1);
  });

  it('keeps exact distances, mode and sensor bytes across editor updates', async () => {
    const sim = new WuqueSimulator();
    sim.tuning.set([9, 232, 3, 81, 0, 0, 0, 101, 0, 101, 0]);
    sim.tuning.set([7, 1, 12, 0, 160, 15, 87, 0], 15);
    const { driver } = await open(sim);
    const points = await driver.getActuations();
    expect(points[2]?.locked).toBe(true);
    expect(driver.getCapabilities().advancedKeys.write).toBe(false);
    expect(driver.getCapabilities().rapidTrigger.write).toBe(true);
    await driver.setActuations({ 0: { ...points[0]!, actuationPoint: 128 } });
    expect(sim.device.traffic.at(-2)!.data[20]).toBe(0);
    expect((await driver.getActuations())[0]?.actuationPoint).toBe(128);
    await driver.setGlobalDb({ pressDeadMm: 0.123, releaseDeadMm: 0.321 });
    expect(await driver.getGlobalDb()).toMatchObject({ pressDeadMm: 0.123, releaseDeadMm: 0.321 });
    expect(await driver.getTravel(0)).toMatchObject({
      mode: 9,
      mm: { press: 2, release: 0.081, rtDown: 0.101 },
    });
    expect([...sim.tuning.slice(17, 23)]).toEqual([12, 0, 160, 15, 87, 0]);
    await expect(driver.setActuations({ 0: { ...points[0]!, rtDown: 256 } })).rejects.toThrow();
  });

  it.each(everglide)('switches Rapid Trigger of $model on and off', async (model) => {
    for (const minor of [2, 3]) {
      const sim = new WuqueSimulator(model);
      sim.protocol = [1, minor, 0, 0];
      const { driver } = await open(sim);
      const slot = driver.getLayout().keys[0]!.slot;
      const read = async () => (await driver.getActuations())[slot]!;
      const mode = () => sim.tuning[slot * 23];
      expect(driver.continuousRt).toBe(minor === 3);

      const off = { ...(await read()), actuationPoint: 128, rtDown: 0, rtUp: 0, continuous: false };
      await driver.setActuations({ [slot]: off });
      expect([mode(), await read()]).toEqual([0, off]);

      const on = { ...off, actuationPoint: 64, rtDown: 13, rtUp: 26 };
      await driver.setActuations({ [slot]: on });
      expect([mode(), await read()]).toEqual([minor === 3 ? 2 : 1, on]);

      const toTheTop = { ...on, continuous: true };
      if (minor === 3) {
        await driver.setActuations({ [slot]: toTheTop });
        expect([mode(), await read()]).toEqual([1, toTheTop]);
      } else
        await expect(driver.setActuations({ [slot]: toTheTop })).rejects.toThrow(ProtocolError);
    }
  });

  it('clears an assignment and detects stale advanced, travel and lighting data', async () => {
    const { sim, driver } = await open();
    await driver.setAdvanced(0, 4, [4], [1, 0]);
    await driver.setAdvanced(0, 0, [], []);
    expect(sim.device.traffic.at(-2)!.data).toEqual(frame(6, 2, 0, 0, 0));
    expect(await driver.getAdvanced(0)).toEqual({ mode: 0, data: [] });
    sim.light[1] = 7;
    const rgb = await driver.getRgbConfig();
    expect(driver.getRgbEffects().effects[0]?.id).toBe(7);
    await driver.setRgbConfig({ ...rgb, speed: 30 });
    for (const op of [0x0402, 0x0502, 0x0602]) sim.frozen.add(op);
    await expect(driver.setTravel(0, { press: 1 })).rejects.toThrow(ReadbackMismatchError);
    await expect(driver.setRgbConfig(rgb)).rejects.toThrow(ReadbackMismatchError);
    await expect(driver.setAdvanced(0, 4, [4], [1, 0])).rejects.toThrow(ReadbackMismatchError);
  });

  it.each(everglide)('rejects receivers and mismatched boards for $model', async (model) => {
    const receiver = new WuqueSimulator(model, 0xff80);
    expect(wuqueProtocol.match(receiver.device.group()).applicable).toBe(false);
    const sim = new WuqueSimulator(model);
    sim.damage = (r) => {
      if (r[0] === 1 && r[1] === 2) r[7] = model.productId === 0x300a ? 13 : 10;
      return r;
    };
    await expect(open(sim)).rejects.toThrow();
    expect(sim.device.traffic.map((t) => t.data)).toEqual([frame(1, 2)]);
  });

  it.each(everglide)('allows a retry after sensor validation fails on $model', async (model) => {
    const sim = new WuqueSimulator(model);
    const group = sim.device.group();
    const io = await group.openInterface(group.interfaces[0]!);
    const session = new WuqueSession(io, 20, model);
    await session.identify();
    const record = await session.ask(4, 1, 1, 0);
    const changed = record.slice();
    changed[20] = 0;
    const count = sim.device.traffic.length;
    await expect(session.replace([changed])).rejects.toThrow('Sensor settings changed.');
    expect(sim.device.traffic).toHaveLength(count);
    await session.replace([record]);
    expect([...sim.device.traffic.at(-3)!.data.slice(0, 4)]).toEqual([4, 2, 1, 0]);
    await io.close();
  });

  it.each(everglide)('commits each group before checking $model', async (model) => {
    const { sim, driver } = await open(new WuqueSimulator(model));
    const keys = driver.getLayout().keys;
    expect(keys).toHaveLength(64);
    expect(keys.find((k) => k.slot === 111)).toMatchObject({ w: 6.25, x: 3.75, y: 4 });
    const state = await driver.getKeymap('fn');
    state.slots[21] = state.slots[22] = { kind: 'keyboard', usage: 6, modifiers: 0 };
    await driver.setKeymap(state);
    expect(sim.device.traffic.at(-3)!.data).toEqual(frame(2, 2, 4));
    sim.tuning[21 * 23 + 16] = 1;
    await driver.setTravel(21, { press: 1 });
    expect(sim.device.traffic.at(-3)!.data[20]).toBe(1);
    expect(sim.device.traffic.at(-2)!.data).toEqual(frame(2, 2, 2));
    await expect(driver.setTravel(21, { press: 4.001 })).rejects.toThrow();
    await driver.setRgbConfig({ ...(await driver.getRgbConfig()), speed: 30 });
    expect(sim.device.traffic.at(-2)!.data).toEqual(frame(2, 2, 3));
    await driver.setAdvanced(21, 0, [], []);
    expect(sim.device.traffic.at(-2)!.data).toEqual(frame(2, 2, 5));
    sim.frozen.add(0x0202);
    await expect(driver.setTravel(21, { press: 2 })).rejects.toThrow(ReadbackMismatchError);
  });

  it.each(everglide)(
    'chooses a known effect on the $model and keeps its colours',
    async (model) => {
      const { driver } = await open(new WuqueSimulator(model));
      const now = await driver.getRgbConfig();
      const { effects, brightness } = driver.getRgbEffects();
      expect(effects.find((e) => e.id === 7)?.name).toBe('Breathing');
      expect(brightness).toEqual({ min: 0, max: 100 });
      await driver.setRgbConfig({ ...now, effect: 7, brightness: 100 });
      expect(await driver.getRgbConfig()).toMatchObject({
        effect: 7,
        brightness: 100,
        speed: now.speed,
      });
      await expect(driver.setRgbConfig({ ...now, effect: 5 })).rejects.toThrow('Invalid');
      await expect(driver.setRgbConfig({ ...now, brightness: 101 })).rejects.toThrow('Invalid');
    },
  );

  it('changes only the current effect of a BABAO60 HE, whose effects have no known names', async () => {
    const { driver } = await open();
    const now = await driver.getRgbConfig();
    expect(driver.getRgbEffects().effects.map((e) => e.id)).toEqual([now.effect]);
    await expect(driver.setRgbConfig({ ...now, effect: now.effect + 1 })).rejects.toThrow(
      'Invalid',
    );
  });

  it.each(everglide)(
    'changes the press point of the $model, which moves its release point',
    async (model) => {
      const { sim, driver } = await open(new WuqueSimulator(model));
      expect(
        driver
          .getLayout()
          .keys.map((k) => k.label)
          .slice(0, 2),
      ).toEqual(['Esc', '1']);
      expect(await driver.getTravel(21)).toMatchObject({ mm: { press: 2, release: 2 } });
      await driver.setTravel(21, { press: 1.5 });
      expect(await driver.getTravel(21)).toMatchObject({
        mm: { press: 1.5, release: 1.5, rtDown: 0.8 },
      });
      expect([...sim.tuning.slice(21 * 23 + 15, 22 * 23)]).toEqual([
        0, 1, 144, 48, 238, 12, 20, 80,
      ]);
    },
  );
});
