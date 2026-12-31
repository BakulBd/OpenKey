import { describe, expect, it, vi } from 'vitest';
import { Evidence, MemoryStateStore } from '@openkey/core';
import { connectKeyboard, ProtocolRegistry } from '@openkey/protocols';
import * as ansi from '../../packages/protocols/src/families/evision/ansi.js';
import {
  EVisionSimulator,
  evisionProtocol,
  frame,
} from '../../packages/protocols/src/families/evision/index.js';

async function open(
  sim = new EVisionSimulator(),
  allowExperimental: boolean | (() => boolean) = true,
  store = new MemoryStateStore(),
  confirm = true,
) {
  const registry = new ProtocolRegistry().register(evisionProtocol);
  const { driver } = await connectKeyboard(sim.device.group(), {
    registry,
    level: 'handshake',
    allowExperimental,
    store,
  });
  const choice = (await driver.getDeviceInfo()).profileChoice;
  if (confirm && choice) driver.confirmProfile!(choice.id);
  return { driver, sim };
}

describe('EVision ANSI tables', () => {
  it('uses the factory image including the short report and its checksum tail', async () => {
    const { driver, sim } = await open();
    expect(sim.packets).toEqual([]);
    expect(driver.getCapabilities().keymap).toMatchObject({
      confidence: Evidence.INFERRED,
      read: 'mirror',
      write: true,
    });
    expect((await driver.getKeymap()).provenance).toBe('assumed-default');
    await driver.restoreDefaults('keymap');
    expect(sim.packets.map((p) => [...p.slice(0, 6)])).toEqual([
      [1, 0, 1, 0, 0, 0],
      [0x2a, 1, 10, 16, 0, 0],
      [0xcd, 7, 8, 56, 0, 0],
      [0x8b, 4, 8, 56, 56, 0],
      [0x2c, 4, 8, 56, 112, 0],
      [0x2a, 4, 8, 56, 168, 0],
      [0x11, 5, 8, 56, 224, 0],
      [0xdf, 6, 8, 56, 24, 1],
      [0xd7, 7, 8, 21, 80, 1],
      [2, 0, 2, 0, 0, 0],
    ]);
    expect([...sim.maps[0]!.slice(0, 6)]).toEqual([5, 162, 162, 2, 2, 41]);
    expect([...sim.maps[0]!.slice(267, 270)]).toEqual([2, 2, 0x2c]);
    expect([...sim.maps[0]!.slice(-6)]).toEqual([2, 2, 87, 3, 226, 0]);
  });

  it('isolates identical USB identities and reuses only a known device mirror', async () => {
    const store = new MemoryStateStore();
    const board = (serialNumber?: string) =>
      new EVisionSimulator({
        vendorId: 0x0c45,
        productId: 0x5004,
        productName: 'Keyboard',
        serialNumber,
      });
    const slots = { 1: { kind: 'keyboard', usage: 4, modifiers: 0 } } as const;
    for (const serial of [undefined, 'one']) {
      const first = await open(board(serial), true, store);
      await first.driver.setKeymap({ layer: 'base', slots, provenance: 'mirror' });
      expect((await first.driver.getKeymap()).slots).toEqual(slots);
      const second = await open(board(serial && 'two'), true, store);
      expect(await second.driver.getKeymap()).toMatchObject({
        slots: {},
        provenance: 'assumed-default',
      });
      const again = await open(board(serial), true, store);
      expect((await again.driver.getKeymap()).slots).toEqual(serial ? slots : {});
    }
  });

  it('splits actions across reports and isolates profile mirrors', async () => {
    const { driver, sim } = await open();
    const keys = driver.getLayout().keys;
    expect(keys.find((k) => k.id === 'W')).toMatchObject({ slot: 37, light: 44 });
    const slots = {
      18: { kind: 'keyboard', usage: 4, modifiers: 0 },
      37: { kind: 'consumer', usage: 0x192 },
    } as const;
    await driver.setKeymap({ layer: 'layer3', slots, provenance: 'mirror' });
    expect([...sim.packets[2]!.slice(-2)]).toEqual([2, 2]);
    expect(sim.packets[3]![7]).toBe(4);
    expect(sim.packets[3]![62]).toBe(3);
    expect([...sim.packets[4]!.slice(7, 9)]).toEqual([0x92, 1]);
    expect([...sim.maps[2]!.slice(273, 276)]).toEqual([5, 2, 2]);
    expect(await driver.getKeymap('layer3')).toMatchObject({ slots, provenance: 'mirror' });
    expect((await driver.getKeymap()).slots).toEqual({});
  });

  it('refuses a malformed key map instead of resetting the profile', async () => {
    const { driver, sim } = await open();
    const good = { 1: { kind: 'keyboard', usage: 4, modifiers: 0 } } as const;
    await driver.setKeymap({ layer: 'base', slots: good, provenance: 'mirror' });
    const sent = sim.packets.length;
    for (const slots of [false, 0, null, [], new Map(), 'x', { 1: null }, { 1: {} }])
      await expect(
        driver.setKeymap({ layer: 'base', slots: slots as never, provenance: 'mirror' }),
      ).rejects.toThrow();
    expect(sim.packets).toHaveLength(sent);
    expect((await driver.getKeymap()).slots).toEqual(good);
  });

  it('forgets the remembered map when a write stops halfway, not when it never began', async () => {
    const store = new MemoryStateStore();
    const identity = {
      vendorId: 0x0c45,
      productId: 0x5004,
      productName: 'Keyboard',
      serialNumber: 'one',
    };
    const slots = { 1: { kind: 'keyboard', usage: 4, modifiers: 0 } } as const;
    const first = await open(new EVisionSimulator(identity), true, store);
    await first.driver.setKeymap({ layer: 'base', slots, provenance: 'mirror' });
    const read = async () =>
      (await open(new EVisionSimulator(identity), true, store)).driver.getKeymap();
    const early = new EVisionSimulator(identity);
    early.silent = 1;
    await expect(
      (await open(early, true, store)).driver.restoreDefaults('keymap'),
    ).rejects.toThrow();
    expect((await read()).slots).toEqual(slots);
    const late = new EVisionSimulator(identity);
    late.silent = 2;
    await expect(
      (await open(late, true, store)).driver.restoreDefaults('keymap'),
    ).rejects.toThrow();
    expect(await read()).toMatchObject({ slots: {}, provenance: 'assumed-default' });
  });

  it('checks the active profile and reads back only the changed rate', async () => {
    const { driver, sim } = await open();
    sim.active = 1;
    sim.settings[56] = 77;
    await driver.setPollingRate(1000);
    expect([...sim.packets[3]!.slice(0, 8)]).toEqual([0x43, 0, 6, 1, 57, 0, 0, 3]);
    expect(sim.settings[56]).toBe(77);
    expect(await driver.getPollingRate()).toBe(1000);
    sim.ignoreRate = true;
    await expect(driver.setPollingRate(500)).rejects.toThrow(/did not change/);
  });

  it('rejects unsafe edits before sending', async () => {
    const { driver, sim } = await open();
    await expect(driver.setPollingRate(8000)).rejects.toThrow();
    await expect(
      driver.setKeymap({
        layer: 'base',
        slots: { 1: { kind: 'raw', bytes: [1] } },
        provenance: 'mirror',
      }),
    ).rejects.toThrow();
    await expect(
      driver.setKeymap({
        layer: 'base',
        slots: { 1: { kind: 'keyboard', usage: 0x2c, modifiers: 0 } },
        provenance: 'mirror',
      }),
    ).rejects.toThrow(/Space/);
    const codec = vi.spyOn(ansi, 'ansiPackets').mockReturnValueOnce([frame(0x11, 0, 0, [])]);
    try {
      await expect(driver.restoreDefaults('keymap')).rejects.toThrow(/command not allowed/);
    } finally {
      codec.mockRestore();
    }
    expect(sim.packets).toEqual([]);
  });

  it('requires consent and excludes untested identities', async () => {
    const { driver, sim } = await open(undefined, false);
    await expect(driver.restoreDefaults('keymap')).rejects.toThrow(/experimental/);
    await expect(driver.setPollingRate(500)).rejects.toThrow(/experimental/);
    expect(sim.packets).toEqual([]);
    const other = await open(
      new EVisionSimulator({
        vendorId: 0x0c45,
        productId: 0x8520,
        productName: 'Keyboard',
      }),
    );
    expect(other.driver.getCapabilities().keymap.write).toBe(false);
    await expect(other.driver.setPollingRate(500)).rejects.toThrow();
    expect(other.sim.packets).toEqual([]);
  });

  it('requires session confirmation for generic boards and excludes ISO', async () => {
    const board = (productName: string) =>
      new EVisionSimulator({ vendorId: 0x0c45, productId: 0x652f, productName });
    const generic = await open(board('USB DEVICE'), true, undefined, false);
    const iso = await open(board('Tecware Phantom ISO'), true, undefined, false);
    const choice = (await generic.driver.getDeviceInfo()).profileChoice!;
    expect(choice.model).toContain('ANSI');
    expect((await iso.driver.getDeviceInfo()).profileChoice).toBeUndefined();
    expect(() => iso.driver.confirmProfile!(choice.id)).toThrow();
    for (const { driver, sim } of [generic, iso]) {
      expect(driver.getCapabilities().keymap.write).toBe(false);
      expect(driver.getCapabilities().factoryDefaults.write).toBe(false);
      await expect(
        driver.setKeymap({ layer: 'base', slots: {}, provenance: 'mirror' }),
      ).rejects.toThrow();
      await expect(driver.restoreDefaults('keymap')).rejects.toThrow();
      expect(sim.packets).toEqual([]);
    }
    const { driver, sim } = generic;
    driver.confirmProfile!(choice.id);
    expect(sim.packets).toEqual([]);
    await driver.restoreDefaults('keymap');
    expect(sim.packets.filter((p) => p[2] === 8)).toHaveLength(7);
    await driver.disconnect();
    await driver.connect();
    await expect(driver.restoreDefaults('keymap')).rejects.toThrow();
  });

  it('blocks configuration after a late lighting reply until reconnect', async () => {
    const { driver, sim } = await open();
    const transport = sim.device.transportFor(0xff1c)!;
    sim.active = 1;
    sim.silent = 6;
    vi.useFakeTimers();
    try {
      const lighting = driver.setRgbConfig(await driver.getRgbConfig());
      setTimeout(() => transport.queue.push(new Uint8Array(63)), 250);
      await vi.advanceTimersByTimeAsync(200);
      await lighting;
      await expect(driver.setPollingRate(500)).rejects.toThrow(/Reconnect/);
      await vi.advanceTimersByTimeAsync(50);
      await expect(driver.restoreDefaults('keymap')).rejects.toThrow();
      expect(sim.packets.map((p) => p[2])).toEqual([6]);
      await driver.disconnect();
      await driver.connect();
      expect(await driver.getPollingRate()).toBe(125);
    } finally {
      vi.useRealTimers();
    }
  });

  it('invalidates configuration when lighting transport fails', async () => {
    const { driver, sim } = await open();
    sim.device.inject({ kind: 'timeout', op: 'output' });
    await expect(driver.setRgbConfig(await driver.getRgbConfig())).rejects.toThrow();
    await expect(driver.getPollingRate()).rejects.toThrow(/Reconnect/);
    expect(sim.packets).toEqual([]);
  });

  it('checks consent again after the start acknowledgement for both writes', async () => {
    for (const rate of [false, true]) {
      const sim = new EVisionSimulator();
      const { driver } = await open(sim, () => !sim.packets.some((p) => p[2] === 1));
      const write = rate ? driver.setPollingRate(500) : driver.restoreDefaults('keymap');
      await expect(write).rejects.toThrow(/experimental/);
      expect(sim.packets.map((p) => p[2])).toEqual(rate ? [3, 5, 1, 2] : [1, 2]);
    }
  });

  it('reads documented fields without relying on a response header', async () => {
    const { driver, sim } = await open();
    const profile = new Uint8Array(63);
    profile[17] = 2;
    const settings = new Uint8Array(63);
    settings[22] = 1;
    for (const reply of [profile, settings]) {
      sim.device.inject({ kind: 'corrupt', op: 'input', mutate: () => reply });
    }
    expect(await driver.getPollingRate()).toBe(250);
    expect(sim.packets[1]![4]).toBe(84);
  });

  it('rejects a wrong descriptor without a probe packet', async () => {
    const sim = new EVisionSimulator();
    const group = sim.device.group();
    const registry = new ProtocolRegistry().register(evisionProtocol);
    const result = await registry.detect({ ...group, interfaces: [] }, { level: 'handshake' });
    expect(result.selected).toBeFalsy();
    expect(sim.packets).toEqual([]);
  });

  it.each(['silent', 'corrupt'] as const)('stops after a %s reply', async (fault) => {
    const { driver, sim } = await open();
    sim[fault] = 8;
    await expect(driver.restoreDefaults('keymap')).rejects.toThrow();
    expect(sim.packets.map((p) => p[2])).toEqual([1, 10, 8, 2]);
    await expect(driver.getPollingRate()).rejects.toThrow(/Reconnect/);
    expect((await driver.getKeymap()).provenance).toBe('assumed-default');
  });
});
