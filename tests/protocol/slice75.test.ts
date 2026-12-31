import { describe, expect, it } from 'vitest';
import {
  applyBackup,
  collectBackup,
  Evidence,
  FeatureStatus,
  ReadbackMismatchError,
} from '@openkey/core';
import type { KeyAction, KeymapState, LayerId } from '@openkey/core';
import { connectKeyboard, ProtocolRegistry } from '@openkey/protocols';
import type { Slice75Driver } from '../../packages/protocols/src/families/sparklink/index.js';
import {
  Kb2Cmd,
  Slice75Simulator,
  slicePicture,
  SliceSession,
  sparkLinkProtocol,
} from '../../packages/protocols/src/families/sparklink/index.js';

const registry = new ProtocolRegistry().register(sparkLinkProtocol);
async function connect(sim = new Slice75Simulator()) {
  const { driver } = await connectKeyboard(sim.device.group(), {
    registry,
    level: 'handshake',
    allowExperimental: true,
  });
  return { sim, driver: driver as Slice75Driver };
}
const map = (slots: Record<number, KeyAction>, layer: LayerId = 'base'): KeymapState => ({
  layer,
  provenance: 'mirror',
  slots,
});
const session = async (sim: Slice75Simulator, timeout?: number) => {
  const group = sim.device.group();
  return new SliceSession(await group.openInterface(group.interfaces[1]!), timeout);
};
const outputs = (sim: Slice75Simulator) =>
  sim.device.traffic.filter((t) => t.op === 'output').map((t) => [...t.data]);
const A = 4;
const COLOR = { r: 9, g: 7, b: 4 };

describe('Chilkey Slice75 HE', () => {
  it('is told apart from the other keyboards with its USB numbers', async () => {
    const at = (vendorId: number, productId: number, productName: string) =>
      new Slice75Simulator({ vendorId, productId, productName });
    for (const name of ['Slice75 HE', 'Chilkey', ''])
      expect(sparkLinkProtocol.match(at(0x1ca3, 0x0701, name).device.group()).applicable).toBe(
        true,
      );
    for (const name of ['Epomaker MagForce 75', 'GATERON GT60 Pro', 'Gaming Keyboard Pro'])
      expect(sparkLinkProtocol.match(at(0x1ca3, 0x0701, name).device.group()).applicable).toBe(
        false,
      );
    expect(sparkLinkProtocol.match(at(0x1ca3, 0x0702, 'x').device.group()).applicable).toBe(false);
    const { driver } = await connect(at(0x1ca5, 0x0701, 'Slice75 HE'));
    expect((await driver.getDeviceInfo()).model).toBe('Chilkey Slice75 HE');
    expect((await driver.getDeviceInfo()).firmware.version).toBe('App V1.1.7');
  });

  it.each(['silent', 'layout', 'updater'])('refuses a keyboard that is %s', async (fault) => {
    const sim = new Slice75Simulator();
    if (fault === 'silent') sim.silent.add(Kb2Cmd.SYNC);
    if (fault === 'layout') sim.layoutNumber = 30;
    if (fault === 'updater') sim.runMode = 255;
    const found = await registry.detect(sim.device.group(), { level: 'handshake' });
    expect(found.selected?.identification).not.toBe('identified');
    expect(sim.writes).toEqual([]);
  });

  it('asks like the program it was learned from and changes nothing while connecting', async () => {
    const { sim } = await connect();
    expect(outputs(sim)[0]!.slice(0, 10)).toEqual([0x5c, 6, 1, 0x97, 1, 2, 3, 4, 0xff, 0xff]);
    const sent = (cmd: number) => sim.packets.filter((p) => p.cmd === cmd).map((p) => p.data);
    expect(sent(Kb2Cmd.CMD)).toEqual([
      [1, 0xff, 0xff],
      [37, 0xff, 0xff],
    ]);
    expect(sent(Kb2Cmd.DEFKEY)).toEqual([
      [0, 0, 1],
      [0, 2, 3],
      [0, 4, 5],
    ]);
    expect(sim.writes).toEqual([]);
  });

  it('draws the keys the keyboard has, and locks Fn', async () => {
    const { driver } = await connect();
    const { keys, width, height } = driver.getLayout();
    expect([width, height, keys.length]).toEqual([16, 6, 82]);
    const at = (label: string) => keys.find((k) => k.label === label)!;
    expect(at('Fn').slot).toBe(-1);
    expect(at('Fn').light).toBe(1);
    expect(at('A')).toMatchObject({ slot: 4, x: 1.75, y: 3 });
    for (const y of [0, 1, 2, 3, 4, 5]) {
      const row = keys.filter((k) => k.y === y).sort((a, b) => a.x - b.x);
      row.slice(1).forEach((k, i) => expect(k.x).toBeGreaterThanOrEqual(row[i]!.x + row[i]!.w));
      expect(row.at(-1)!.x + row.at(-1)!.w).toBe(16);
    }
    const iso = slicePicture([[], [], [], [0x39, 0x32, 0x28], [0xe1, 0x64, 0x1d], []]);
    expect(iso.keys.map((k) => k.w)).toEqual([1.75, 1, 1.25, 1.25, 1, 1]);
  });

  it('does not connect without the places of the keys', async () => {
    const sim = new Slice75Simulator();
    sim.silent.add(Kb2Cmd.DEFKEY);
    await expect(connect(sim)).rejects.toThrow();
    expect(sim.writes).toEqual([]);
  });

  it('changes keys on four layers and reads them back', async () => {
    const { driver, sim } = await connect();
    expect(driver.getLayerIds()).toEqual(['base', 'fn', 'layer2', 'layer3']);
    const actions: KeyAction[] = [
      { kind: 'keyboard', usage: 0xe4, modifiers: 0 },
      { kind: 'consumer', usage: 0xe9 },
      { kind: 'mouse', action: 'wheel-down' },
      { kind: 'layer', layer: 2, mode: 'momentary' },
      { kind: 'disabled' },
      { kind: 'special', code: 0xf317, label: 'Lighting on or off' },
    ];
    const codes = [0xe4, 0x10e9, 0x7309, 0xf002, 0, 0xf317];
    for (const [field, layer] of driver.getLayerIds().entries()) {
      const slots = Object.fromEntries(actions.map((a, i) => [A + i, a]));
      await driver.setKeymap(map(slots, layer));
      codes.forEach((code, i) => expect(sim.keyFields.get(`${A + i}:${field}`) ?? 0).toBe(code));
      expect((await driver.getKeymap(layer)).slots).toMatchObject(slots);
    }
    await driver.setKeymap(map({ [A]: { kind: 'default' } }));
    expect(sim.keyFields.get('4:0')).toBe(4);
    await driver.setKeymap(map({ [A]: { kind: 'default' } }, 'fn'));
    expect(sim.keyFields.get('4:1')).toBe(0);
    // What the user did not touch is not sent again.
    const before = sim.writes.length;
    await driver.setKeymap(await driver.getKeymap('layer2'));
    expect(sim.writes).toHaveLength(before);
  });

  it('fills up packets like the maker’s page', async () => {
    const { driver, sim } = await connect();
    sim.packets.length = 0;
    await driver.setKeymap(map({ [A]: { kind: 'disabled' } }, 'fn'));
    const key = sim.packets.filter((p) => p.cmd === Kb2Cmd.KEY).map((p) => p.data);
    const write = key.find((d) => d[0] === 1)!;
    expect(write).toBeUndefined();
    await driver.setKeymap(map({ [A]: { kind: 'keyboard', usage: 5, modifiers: 0 } }, 'fn'));
    const packets = sim.packets.filter((p) => p.cmd === Kb2Cmd.KEY).map((p) => p.data);
    expect(packets.find((d) => d[0] === 1)).toEqual([1, 4, 1, 5, 0, ...Array(52).fill(0)]);
    const read = packets.at(-1)!;
    expect(read.slice(0, 9)).toEqual([0, 4, 1, 0, 0, 0xff, 0xff, 0xff, 0]);
    expect(read).toHaveLength(57);
    await driver.setPerKeyRgb({ [A]: COLOR });
    const colors = outputs(sim).find((d) => d[2] === Kb2Cmd.KRGB && d[4] === 1)!;
    expect(colors.slice(1, 3)).toEqual([5, Kb2Cmd.KRGB]);
    expect(colors.slice(4)).toEqual([1, 4, 9, 7, 4, ...Array(55).fill(0xff)]);
  });

  it('never puts factory reset or calibration on a key, or sends such an order', async () => {
    const { driver, sim } = await connect();
    const before = sim.device.traffic.length;
    const set = (a: KeyAction) => driver.setKeymap(map({ [A]: a }));
    await expect(set({ kind: 'special', code: 0xf100 })).rejects.toThrow();
    await expect(set({ kind: 'raw', bytes: [0, 0xf1] })).rejects.toThrow();
    expect(
      outputs(sim)
        .slice(before)
        .every((d) => d[4] === 0),
    ).toBe(true);
    const io = await session(sim);
    const sent = outputs(sim).length;
    for (const field of [0, 1, 2, 3])
      await expect(io.request(Kb2Cmd.KEY, [1, 4, field, 3, 0xf1])).rejects.toThrow(/reset/);
    for (const order of [4, 12, 13, 17]) await expect(io.order(order)).rejects.toThrow();
    await expect(io.request(8, [0])).rejects.toThrow();
    expect(outputs(sim)).toHaveLength(sent);
    expect(sim.writes).toEqual([]);
  });

  it('checks a whole layer before the first key changes', async () => {
    const { driver, sim } = await connect();
    const good: KeyAction = { kind: 'disabled' };
    const bad: KeyAction[] = [
      { kind: 'keyboard', usage: 5, modifiers: 1 },
      { kind: 'keyboard', usage: 0xf0, modifiers: 0 },
      { kind: 'mouse', action: 'back' },
      { kind: 'layer', layer: 1, mode: 'toggle' },
      { kind: 'tap-hold', tap: 4, hold: 0, ms: 200 },
      { kind: 'tap-hold', tap: 4, hold: 5, ms: 9000 },
    ];
    for (const action of bad)
      await expect(driver.setKeymap(map({ 5: good, 6: action }))).rejects.toThrow();
    await expect(driver.setKeymap(map({ 5: good, [-1]: good }))).rejects.toThrow();
    await expect(
      driver.setKeymap(map({ 6: { kind: 'key-toggle', usage: 5 } }, 'fn')),
    ).rejects.toThrow();
    expect(sim.writes).toEqual([]);
  });

  it('sets tap or hold and on/off keys, and takes them away again', async () => {
    const { driver, sim } = await connect();
    sim.keyFields.set('4:8', 0x20);
    const keys: Record<number, KeyAction> = {
      4: { kind: 'tap-hold', tap: 5, hold: 0xe1, ms: 200 },
      5: { kind: 'key-toggle', usage: 6 },
    };
    await driver.setKeymap(map(keys));
    expect(sim.packets.find((p) => p.cmd === Kb2Cmd.MT)!.data).toEqual([1, 4, 0xe1, 0, 5, 0, 20]);
    expect(sim.packets.find((p) => p.cmd === Kb2Cmd.TGL)!.data).toEqual([1, 5, 6, 0, 20]);
    expect((await driver.getKeymap()).slots).toMatchObject(keys);
    expect(sim.keyFields.get('4:8')).toBe(0x23);
    await driver.setKeymap(map({ 4: { kind: 'default' }, 5: { kind: 'disabled' } }));
    expect(sim.keyFields.get('4:8')).toBe(0x20);
    expect((await driver.getKeymap()).slots).toMatchObject({
      4: { kind: 'default' },
      5: { kind: 'disabled' },
    });
  });

  it('shows other advanced keys by name and leaves key pairs alone', async () => {
    const { driver, sim } = await connect();
    sim.keyFields.set('4:8', 1);
    sim.keyFields.set('5:8', 8);
    const { slots } = await driver.getKeymap();
    expect(slots[4]).toMatchObject({ kind: 'raw', label: 'Dynamic keystroke' });
    expect(slots[5]).toMatchObject({ kind: 'raw', label: 'Key pair (SOCD)' });
    await expect(driver.setKeymap(map({ 5: { kind: 'disabled' } }))).rejects.toThrow(/key pair/);
    await driver.setKeymap({ ...map(slots), slots: { ...slots, 6: { kind: 'disabled' } } });
    expect(sim.keyFields.get('4:8')).toBe(1);
    await driver.setKeymap(map({ 4: { kind: 'default' } }));
    expect(sim.keyFields.get('4:8')).toBe(0);
  });

  it('writes only the switch values that change, to the micrometre', async () => {
    const { driver, sim } = await connect();
    const field = (key: number, f: number) => sim.keyFields.get(`${key}:${f}`);
    // This key has its own depth, which is not on OpenKey's scale.
    sim.keyFields.set('4:8', 0x13);
    sim.keyFields.set('4:4', 1230);
    let all = await driver.getActuations();
    expect(driver.travelMm).toEqual({ full: 4, min: 0.1, max: 4, step: 0.02 });
    expect(all[5]!.actuationPoint).toBe(Math.round((1.5 * 255) / 4));
    const step = (mm: number) => Math.round((mm * 255) / 4);
    await driver.setActuations({ 4: { ...all[4]!, rtDown: step(0.2), rtUp: step(0.4) } });
    expect([field(4, 8), field(4, 4), field(4, 20), field(4, 21)]).toEqual([0x23, 1230, 200, 400]);
    // Rapid Trigger stays on when only the depth moves.
    all = await driver.getActuations();
    await driver.setActuations({ 4: { ...all[4]!, actuationPoint: step(2) } });
    expect([field(4, 8), field(4, 4), field(4, 20), field(4, 21)]).toEqual([0x23, 2000, 200, 400]);
    await driver.setActuations({ 4: { ...all[4]!, actuationPoint: step(2), rtDown: 0, rtUp: 0 } });
    expect([field(4, 8), field(4, 4)]).toEqual([0x13, 2000]);
    // A key that follows the common depth keeps it when it gets Rapid Trigger.
    sim.keyFields.set('5:4', 777);
    all = await driver.getActuations();
    await driver.setActuations({ 5: { ...all[5]!, rtDown: step(0.1), rtUp: 0 } });
    expect([field(5, 8), field(5, 4), field(5, 20), field(5, 21)]).toEqual([0x20, 1500, 100, 100]);
    const before = sim.writes.length;
    await driver.setActuations(Object.fromEntries([4, 5, 6].map((k) => [k, all[k]!])));
    all = await driver.getActuations();
    const count = sim.writes.length;
    expect(count).toBeGreaterThan(before);
    await driver.setActuations(Object.fromEntries([4, 5, 6].map((k) => [k, all[k]!])));
    expect(sim.writes).toHaveLength(count);
  });

  it('locks a key with an unknown switch mode instead of failing', async () => {
    const { driver, sim } = await connect();
    sim.keyFields.set('4:8', 0x50);
    const all = await driver.getActuations();
    expect(all[4]!.locked).toBe(true);
    expect(all[5]!.locked).toBeUndefined();
    await expect(driver.setActuations({ 4: { ...all[5]! } })).rejects.toThrow();
  });

  it('keeps the light settings it does not show', async () => {
    const { driver, sim } = await connect();
    const effects = driver.getRgbEffects();
    expect([effects.brightness.max, effects.speed.max]).toEqual([4, 4]);
    sim.prgb.staticLightMode = 7;
    const now = { ...(await driver.getRgbConfig()), effect: 0, brightness: 2 };
    await driver.setRgbConfig(now);
    expect(sim.prgb).toMatchObject({ mode: 0, brightness: 2, superResponse: true, sleepDelay: 2 });
    expect(sim.prgb.staticLightMode).toBe(7);
    await driver.setRgbConfig({ ...now, color: COLOR });
    expect(sim.prgb.staticLightMode).toBe(0);
    expect((await driver.getRgbConfig()).color).toEqual(COLOR);
    await driver.setPerKeyRgb({ 1: COLOR, 4: COLOR });
    expect((await driver.getPerKeyRgb())[1]).toEqual(COLOR);
    expect(sim.prgb.mode).toBe(21);
  });

  it('notices when the keyboard forgets a change', async () => {
    const { driver, sim } = await connect();
    const all = await driver.getActuations();
    sim.forgetful = true;
    const failing = [
      () => driver.setKeymap(map({ 4: { kind: 'disabled' } })),
      () => driver.setActuations({ 4: { ...all[4]!, actuationPoint: 200 } }),
      () => driver.setPerKeyRgb({ 4: COLOR }),
      () => driver.setGlobalDb({ globalTouchTravelMm: 3, pressDeadMm: 0, releaseDeadMm: 0 }),
    ];
    for (const run of failing) await expect(run()).rejects.toThrow(ReadbackMismatchError);
  });

  it('keeps the fields of a key in one packet', async () => {
    const { driver, sim } = await connect();
    await driver.setToggleKey(0x07, 0x39);
    const keys = driver.getLayout().keys.filter((k) => k.slot > 1 && k.slot !== 0x07);
    sim.packets.length = 0;
    // Thirteen plain keys, then one whose old function has to go first.
    const changed = [...keys.slice(0, 13).map((k) => k.slot), 0x07];
    const off = { kind: 'disabled' } as const;
    await driver.setKeymap({
      layer: 'base',
      provenance: 'mirror',
      slots: Object.fromEntries(changed.map((k) => [k, off])),
    });
    const writes = sim.packets.filter((p) => p.cmd === Kb2Cmd.KEY && p.data[0] === 1);
    const packetsOf = (key: number) =>
      writes.filter((p) => p.data.some((b, i) => i % 4 === 1 && b === key)).length;
    expect(writes.length).toBe(2);
    for (const key of changed) expect(packetsOf(key)).toBe(1);
  });

  it('refuses a cut answer instead of writing zeroes back', async () => {
    const { driver, sim } = await connect();
    const db = await driver.getGlobalDb();
    const light = await driver.getRgbConfig();
    sim.cut = new Set([Kb2Cmd.PRGB, Kb2Cmd.DB]);
    const before = sim.packets.length;
    await expect(driver.setRgbConfig({ ...light, brightness: 1 })).rejects.toThrow('cut short');
    await expect(driver.getActuations()).rejects.toThrow('cut short');
    expect(sim.packets.slice(before).every((p) => p.data[0] === 0)).toBe(true);
    sim.cut.clear();
    await expect(driver.setGlobalDb({ ...db, globalTouchTravelMm: 0.05 })).rejects.toThrow('0.1');
    expect((await driver.getGlobalDb()).globalTouchTravelMm).toBe(db.globalTouchTravelMm);
  });

  it('does not connect without the version', async () => {
    const sim = new Slice75Simulator();
    sim.noVersion = true;
    await expect(connect(sim)).rejects.toThrow();
  });

  it('does not take a late answer for the one it waits for', async () => {
    const sim = new Slice75Simulator();
    const io = await session(sim, 40);
    sim.silent.add(Kb2Cmd.KEY);
    await expect(io.request(Kb2Cmd.KEY, [0, 4, 0, 0, 0])).rejects.toThrow();
    sim.silent.clear();
    const transport = io.transport;
    const read = transport.readInputReport.bind(transport);
    let late: Uint8Array | null = Uint8Array.from([0x5c, 5, 0xa3, 0, 0, 4, 0, 99, 0]);
    transport.readInputReport = async (ms) => {
      const first = late;
      late = null;
      return first ?? read(ms);
    };
    const { data } = await io.request(Kb2Cmd.KEY, [0, 5, 0, 0, 0]);
    expect([...data.subarray(1, 5)]).toEqual([5, 0, 5, 0]);
  });

  it('has the polling rate and the four profiles, and offers nothing it cannot do', async () => {
    const { driver, sim } = await connect();
    await driver.setPollingRate(1000);
    expect(sim.pollingRateCode).toBe(3);
    await driver.setProfile(2);
    expect(sim.profile).toBe(2);
    const caps = driver.getCapabilities();
    expect(caps.keymap).toMatchObject({ read: 'device', confidence: Evidence.INFERRED });
    expect(caps.keymap.source).toContain('slice75he-native');
    expect(caps.macros.status).toBe(FeatureStatus.UNKNOWN);
    expect(driver.socdPairs).toBe(false);
    for (const refused of [driver.setDks(), driver.setSocdPair(), driver.setSwitchAxis()])
      await expect(refused).rejects.toThrow();
  });

  it('restores a backup', async () => {
    const { driver } = await connect();
    await driver.setKeymap(map({ 4: { kind: 'tap-hold', tap: 5, hold: 0xe0, ms: 150 } }));
    await driver.setKeymap(map({ 6: { kind: 'consumer', usage: 0xcd } }, 'layer3'));
    const backup = await collectBackup(driver);
    const other = await connect();
    await applyBackup(other.driver, backup);
    expect((await other.driver.getKeymap()).slots[4]).toMatchObject({ kind: 'tap-hold', ms: 150 });
    expect((await other.driver.getKeymap('layer3')).slots[6]).toMatchObject({ usage: 0xcd });
  });
});
