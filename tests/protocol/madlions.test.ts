import { describe, expect, it } from 'vitest';
import { MemoryStateStore, PacketLog } from '@openkey/core';
import type { MockHidDevice } from '@openkey/hid';
import { createDefaultRegistry, madlions, openDriver, via } from '@openkey/protocols';

const registry = createDefaultRegistry();
async function connect(device: MockHidDevice) {
  const group = device.group();
  const detection = await registry.detect(group, { level: 'handshake' });
  const kb = await openDriver(group, detection, {
    registry,
    log: new PacketLog(),
    store: new MemoryStateStore(),
    allowExperimental: true,
  });
  return kb.driver as madlions.MadlionsDriver;
}
async function mad68() {
  const sim = new madlions.MadlionsSimulator();
  return { sim, driver: await connect(sim.device) };
}
const slot = (d: madlions.MadlionsDriver, id: string) =>
  d.getLayout().keys.find((k) => k.id === id)!.slot;

/**
 * Facts from madlions-control (MIT), read from a real MAD68 HE RGB: the matrix is 5 × 15, and
 * (2,12) (3,1) (4,3) (4,4) (4,5) (4,7) (4,8) have no key.
 */
describe('MADLIONS keys', () => {
  it('puts the 68 keys where the matrix has them', async () => {
    const { driver } = await mad68();
    const { keys } = driver.getLayout();
    const at = (row: number, column: number) => row * 15 + column;
    expect(keys).toHaveLength(68);
    expect(new Set(keys.map((k) => k.slot)).size).toBe(68);
    const empty = [at(2, 12), at(3, 1), at(4, 3), at(4, 4), at(4, 5), at(4, 7), at(4, 8)];
    for (const s of empty) expect(keys.some((k) => k.slot === s)).toBe(false);
    expect(slot(driver, 'Z')).toBe(at(3, 2));
    expect(slot(driver, 'Enter')).toBe(at(2, 13));
    expect(slot(driver, 'Space')).toBe(at(4, 6));
    expect(slot(driver, 'Up')).toBe(at(3, 13));
    expect(slot(driver, 'Right')).toBe(at(4, 14));
  });

  it('shows a new keyboard as unchanged, Fn included', async () => {
    const { driver } = await mad68();
    const { slots } = await driver.getKeymap('base');
    expect(Object.values(slots).filter((a) => a.kind !== 'default')).toEqual([]);
  });

  it('remaps Z, keeps shortcuts and layer keys, and gives Fn back', async () => {
    const { sim, driver } = await mad68();
    const [z, fn] = [slot(driver, 'Z'), slot(driver, 'Fn')];
    const write = (slots: Parameters<typeof driver.setKeymap>[0]['slots']) =>
      driver.setKeymap({ layer: 'base', slots, provenance: 'device' });
    await write({ [z]: { kind: 'keyboard', usage: 6, modifiers: 1 }, [fn]: { kind: 'disabled' } });
    expect(sim.keymap.get('0:3:2')).toBe(0x0106);
    expect((await driver.getKeymap('base')).slots[z]).toEqual({
      kind: 'keyboard',
      usage: 6,
      modifiers: 1,
    });
    await write({ [z]: { kind: 'default' }, [fn]: { kind: 'default' } });
    expect([sim.keymap.get('0:3:2'), sim.keymap.get('0:4:10')]).toEqual([29, 0x5221]);
  });

  it('writes nothing when one of the keys does not exist', async () => {
    const { sim, driver } = await mad68();
    const sent = sim.device.traffic.length;
    const a = { kind: 'keyboard', usage: 5, modifiers: 0 } as const;
    await expect(
      driver.setKeymap({ layer: 'base', slots: { 0: a, 46: a }, provenance: 'device' }),
    ).rejects.toThrow(/no key at place 46/);
    await expect(
      driver.setKeymap({ layer: 'fn', slots: { 0: { kind: 'default' } }, provenance: 'device' }),
    ).rejects.toThrow(/not known/);
    expect(sim.device.traffic).toHaveLength(sent);
  });

  it('does not guess the matrix of a board it does not know', async () => {
    for (const productId of [0xffff, 0x107d]) {
      const { device } = new madlions.MadlionsSimulator({
        vendorId: 0x373b,
        productId,
        productName: 'Keyboard',
      });
      expect(via.viaProtocol.match(device.group()).applicable).toBe(true);
      const report = await registry.detect(device.group(), { level: 'handshake' });
      expect(report.selected?.protocolId).not.toBe('madlions');
    }
  });

  it('passes over a late answer about another key', async () => {
    const { sim, driver } = await mad68();
    sim.device.inject({
      kind: 'corrupt',
      op: 'input',
      mutate: (r) => {
        r[3] = 9;
        return r;
      },
    });
    await expect(driver.getKeymap('base')).rejects.toThrow(/did not answer/);
  });
});

describe('MADLIONS switches', () => {
  it('stores distances for the keys edited and leaves the others as they were', async () => {
    const { sim, driver } = await mad68();
    const w = slot(driver, 'W');
    sim.actuation[w + 1] = 155; // between two steps of the editor
    const before = await driver.getActuations();
    const v = { ...before[w]!, actuationPoint: 26, rtDown: 10, rtUp: 13 };
    await driver.setActuations({ [w]: v });
    expect([sim.actuation[w], sim.rtPress[w], sim.rtRelease[w]]).toEqual([40, 16, 20]);
    expect(sim.actuation[w + 1]).toBe(155);
    expect(sim.stored.has(`${madlions.MadSub.BULK_RT}:${w}`)).toBe(true);
    expect(await driver.getActuations()).toEqual(before.map((x, i) => (i === w ? v : x)));
    // Off keeps the distances for the next time.
    await driver.setActuations({ [w]: { ...v, rtDown: 0, rtUp: 0 } });
    expect([sim.rtEnabled[w], sim.rtPress[w]]).toEqual([0, 16]);
  });

  it('notices a key that did not keep its distance', async () => {
    const { sim, driver } = await mad68();
    const v = { actuationPoint: 40, rtDown: 0, rtUp: 0, continuous: false };
    Object.defineProperty(sim, 'actuation', { get: () => new Uint16Array(75).fill(150) });
    await expect(driver.setActuations({ 1: v })).rejects.toThrow(/did not keep/);
    await expect(driver.setActuations({ 1.5: v })).rejects.toThrow(/no key/);
  });

  it('reads and writes the dead zones', async () => {
    const { sim, driver } = await mad68();
    expect(await driver.getGlobalDb()).toMatchObject({ pressDeadMm: 0.1, releaseDeadMm: 0.1 });
    await driver.setGlobalDb({ pressDeadMm: 0.25, releaseDeadMm: 9 });
    expect(sim.deadBand).toEqual([0, 25, 0, 50]);
  });
});

describe('MADLIONS lighting', () => {
  const red = { r: 200, g: 40, b: 0 };
  it('offers the effects of the firmware, and shows the colour that was sent', async () => {
    const { sim, driver } = await mad68();
    const { effects, customEffect } = driver.getRgbEffects();
    expect(effects.map((e) => e.id)).toContain(39);
    expect(customEffect).toBe(1);
    const config = { ...(await driver.getRgbConfig()), effect: 6, speed: 200, color: red };
    await driver.setRgbConfig(config);
    expect(sim.light).toMatchObject({ effect: 6, speed: 200, ...red });
    // The keyboard itself answers with a darker colour.
    expect(await driver.getRgbConfig()).toEqual(config);
    sim.light.g = 220;
    expect((await driver.getRgbConfig()).color).not.toEqual(red);
  });

  it('keeps colour and brightness chosen together with Off', async () => {
    const { sim, driver } = await mad68();
    const off = { ...(await driver.getRgbConfig()), effect: 0, color: red, brightness: 90 };
    await driver.setRgbConfig(off);
    expect(sim.light).toMatchObject({ effect: 0, brightness: 90, ...red });
  });

  it('paints one key without darkening its neighbours, and shows the colours', async () => {
    const { sim, driver } = await mad68();
    await driver.setPerKeyRgb({ 1: red, 2: { r: 9, g: 100, b: 250 } });
    await driver.setPerKeyRgb({ 1: { r: 1, g: 2, b: 3 } });
    expect(sim.perKey.get(2)).toEqual([9, 100, 250]);
    expect(sim.light.effect).toBe(1);
    expect((await driver.getPerKeyRgb())[2]).toEqual({ r: 9, g: 100, b: 250 });
    await expect(driver.setPerKeyRgb({ 75: red })).rejects.toThrow(/does not have/);
  });
});

it('MADLIONS Win lock leaves Mac mode and the other switches alone', async () => {
  const { sim, driver } = await mad68();
  expect(await driver.getSystemSettings()).toEqual({ disableWinKey: false, gameMode: false });
  await driver.setSystemSettings({ disableWinKey: true, gameMode: true });
  expect(sim.features).toEqual([1, 0, 1, 1, 1]);
  expect(await driver.getSystemSettings()).toEqual({ disableWinKey: true, gameMode: true });
});
