import { describe, expect, it } from 'vitest';
import { applyBackup, collectBackup, Evidence, MemoryStateStore } from '@openkey/core';
import type { KeymapState, MacroEvent } from '@openkey/core';
import { connectKeyboard, createDefaultRegistry, ProtocolRegistry } from '@openkey/protocols';
import {
  allowed,
  crc,
  Gk6xSession,
  Gk6xSimulator,
  gk6xProtocol,
  lookup,
} from '../../packages/protocols/src/families/gk6x/index.js';
import models from '../../packages/protocols/src/families/gk6x/data.js';
import { skyloongGk104Simulator } from '../../packages/protocols/src/families/oem-direct/skyloong-gk104.js';

const registry = new ProtocolRegistry().register(gk6xProtocol);
const open = async (sim: Gk6xSimulator, store = new MemoryStateStore()) =>
  (
    await connectKeyboard(sim.device.group(), {
      registry,
      level: 'handshake',
      store,
      allowExperimental: true,
    })
  ).driver;
const detect = async (sim: Gk6xSimulator) =>
  (await registry.detect(sim.device.group(), { level: 'handshake' })).selected;
const sent = (sim: Gk6xSimulator) =>
  sim.device.traffic.filter((t) => t.op === 'output').map((t) => [...t.data]);
const map = (slots: KeymapState['slots'], layer: KeymapState['layer'] = 'base'): KeymapState => ({
  layer,
  provenance: 'mirror',
  slots,
});
const tap = (usage: number): MacroEvent[] => [
  { type: 'key', down: true, usage },
  { type: 'key', down: false, usage },
];
const A = { r: 1, g: 2, b: 3 };

describe('GK6X', () => {
  it('finds the keyboard by its model number and only asks while connecting', async () => {
    const sim = new Gk6xSimulator();
    const driver = await open(sim);
    expect((await driver.getDeviceInfo()).model).toBe('GK61 RGB');
    expect(driver.getLayout().keys).toHaveLength(61);
    expect(driver.getLayerIds()).toHaveLength(7);
    expect(driver.getCapabilities().keymap).toMatchObject({
      confidence: Evidence.INFERRED,
      read: 'mirror',
      write: true,
    });
    const asked = sent(sim);
    expect(asked[0]).toEqual([1, 9, 0, 0, 0, 0, 0x94, 0x84, ...Array(56).fill(0)]);
    expect(asked.every((d) => d[0] === 1)).toBe(true);
  });

  it('leaves the GK104 Pro, which has the same USB number, to its own family', async () => {
    const gk104 = skyloongGk104Simulator().device.group();
    expect(gk6xProtocol.match(gk104).applicable).toBe(false);
    const found = await createDefaultRegistry().detect(gk104, { level: 'handshake' });
    expect(found.selected?.protocolId).not.toBe('gk6x');
  });

  it.each(['short', 'echo', 'crc', 'model', 'status', 'silent', 'unknown', 'firmware', 'size'])(
    'refuses a keyboard with a wrong answer: %s',
    async (fault) => {
      const sim = new Gk6xSimulator();
      sim.fault = fault;
      sim.silent = fault === 'silent';
      if (fault === 'unknown') sim.model++;
      if (fault === 'firmware') sim.firmware++;
      if (fault === 'size') sim.dimensions = [2, 8];
      expect(await detect(sim)).toBeNull();
    },
  );

  it('is not confused by reports the keyboard sends by itself', async () => {
    const sim = new Gk6xSimulator();
    sim.chatty = true;
    const driver = await open(sim);
    await driver.setKeymap(map({ 10: { kind: 'disabled' } }));
    expect(sim.sections.get('1/1')!.slice(40, 44)).toEqual([0, 0, 0, 2]);
  });

  it('has a usable picture for every model on record', async () => {
    for (const [id, name, firmware] of models.models as [number, string, number, number][]) {
      const { layout, twins } = await lookup(id, firmware, 256);
      const slots = layout.keys.map((k) => k.slot).filter((s) => s >= 0);
      const lights = layout.keys.flatMap((k) =>
        k.light === null ? [] : [k.light!, ...(twins.get(k.light!) ?? [])],
      );
      expect(new Set(slots).size, name).toBe(slots.length);
      expect(new Set(layout.keys.map((k) => k.id)).size, name).toBe(layout.keys.length);
      expect(new Set(layout.keys.map((k) => k.light)).size, name).toBeGreaterThan(0);
      expect(Math.max(...lights, 0), name).toBeLessThan(176);
      for (const k of layout.keys)
        expect(k.x >= 0 && k.y >= 0 && k.w > 0 && k.h > 0, `${name} ${k.id}`).toBe(true);
    }
  });

  it('stores a layer with the changed keys only and makes the keyboard use it', async () => {
    const sim = new Gk6xSimulator();
    const driver = await open(sim);
    const before = sent(sim).length;
    await driver.setKeymap(
      map({
        10: { kind: 'keyboard', usage: 5, modifiers: 1 },
        11: { kind: 'consumer', usage: 0xe9 },
        12: { kind: 'mouse', action: 'back' },
        13: { kind: 'keyboard', usage: 0xe1, modifiers: 0 },
      }),
    );
    const data = sim.sections.get('1/1')!;
    expect(data).toHaveLength(8 * 16 * 4);
    const expected = Array<number>(512).fill(255);
    expected.splice(40, 16, 1, 5, 0, 2, 0xe9, 0, 0, 3, 8, 0, 1, 1, 2, 0, 0, 2);
    expect(data).toEqual(expected);
    const packets = sent(sim).slice(before);
    expect(packets[0]!.slice(0, 3)).toEqual([0x21, 1, 1]);
    expect(packets.slice(1, -1).every((d) => d[0] === 0x22 && d[1] === 1)).toBe(true);
    expect(packets.at(-1)!.slice(0, 3)).toEqual([0x0b, 1, 0]);
  });

  it('keeps earlier changes, also after connecting again without a serial number', async () => {
    const sim = new Gk6xSimulator();
    const store = new MemoryStateStore();
    const driver = await open(sim, store);
    await driver.setKeymap(map({ 10: { kind: 'keyboard', usage: 5, modifiers: 0 } }));
    await driver.disconnect();
    const again = await open(sim, store);
    await again.setKeymap(map({ 12: { kind: 'disabled' } }));
    expect(sim.sections.get('1/1')!.slice(40, 52)).toEqual([
      0, 5, 0, 2, 255, 255, 255, 255, 0, 0, 0, 2,
    ]);
    await again.setKeymap(map({ 10: { kind: 'default' } }));
    expect(sim.sections.get('1/1')!.slice(40, 44)).toEqual([255, 255, 255, 255]);
    expect((await again.getKeymap()).slots).toEqual({ 12: { kind: 'disabled' } });
  });

  it('remembers two keyboards of one model apart by their serial numbers', async () => {
    const store = new MemoryStateStore();
    const [a, b] = ['first', 'second'].map((serial) => {
      const sim = new Gk6xSimulator();
      sim.device.identity.serialNumber = serial;
      return sim;
    });
    await (await open(a!, store)).setKeymap(map({ 10: { kind: 'disabled' } }));
    expect((await (await open(b!, store)).getKeymap()).provenance).toBe('assumed-default');
    expect((await (await open(a!, store)).getKeymap()).provenance).toBe('mirror');
  });

  it('stores the Fn keys of layers 1 to 3, never those of the base layer', async () => {
    const sim = new Gk6xSimulator();
    const driver = await open(sim);
    await driver.setFnLayer(map({ 10: { kind: 'disabled' } }));
    await driver.setKeymap(map({ 11: { kind: 'disabled' } }, 'layer6'));
    expect([...sim.sections.keys()]).toEqual(['2/7', '4/7']);
    expect(sim.sections.get('2/7')!.slice(40, 44)).toEqual([0, 0, 0, 2]);
    expect(await driver.getFnLayers()).toHaveLength(3);
    expect(allowed(0x31, 1)).toBe(false);
    expect(allowed(0x21, 1, 7)).toBe(false);
  });

  it('has no way to send a restart, a driver mode or a firmware command', () => {
    for (let command = 0; command < 256; command++)
      for (const page of [0, 1, 2, 3, 4, 5, 8, 9])
        if (allowed(command, page)) expect([0x01, 0x0b, 0x22, 0x25, 0x27, 0x31]).toContain(command);
    expect([0, 2, 3, 4, 5].some((page) => allowed(0x0b, page))).toBe(false);
  });

  it('locks the Fn key and places without a key', async () => {
    const driver = await open(new Gk6xSimulator());
    const fn = driver.getLayout().keys.filter((k) => k.label === 'Fn');
    expect(fn).toHaveLength(1);
    expect(fn[0]!.slot).toBe(-1);
    for (const slot of [-1, 0, 200])
      await expect(driver.setKeymap(map({ [slot]: { kind: 'disabled' } }))).rejects.toThrow();
  });

  it('stores macros for all layers in the format of the program', async () => {
    const sim = new Gk6xSimulator();
    const driver = await open(sim);
    await driver.setMacros([
      {
        index: 0,
        events: [
          { type: 'key', down: true, usage: 4 },
          { type: 'delay', ms: 20 },
          { type: 'delay', ms: 5 },
          { type: 'key', down: false, usage: 4 },
        ],
      },
      { index: 1, events: tap(0xe0) },
    ]);
    const data = sim.sections.get('4/4')!;
    expect(data).toHaveLength(2 * 513);
    expect(data.slice(0, 20)).toEqual([
      170, 85, 0x96, 0x3b, 3, 0, 1, 1, 4, 0, 1, 1, 25, 0, 0, 3, 4, 0, 2, 1,
    ]);
    const second = data.slice(513);
    expect(second.slice(4, 20)).toEqual([3, 1, 1, 1, 0, 1, 1, 1, 0, 0, 0, 3, 0, 1, 2, 1]);
    expect(second[2]! | (second[3]! << 8)).toBe(crc(Uint8Array.from(second.slice(8, 20))));
    expect([...sim.sections.keys()]).toEqual(['1/4', '2/4', '3/4', '4/4']);
    expect(sim.layers).toEqual([1]);
    await driver.setKeymap(map({ 10: { kind: 'macro', index: 1, mode: 'once', repeat: 1 } }));
    expect(sim.sections.get('1/1')!.slice(40, 44)).toEqual([1, 0, 1, 10]);
  });

  it('removes the last macro, but sends nothing when there never was one', async () => {
    const sim = new Gk6xSimulator();
    const driver = await open(sim);
    await driver.setMacros([]);
    expect(sim.sections.size).toBe(0);
    await driver.setMacros([{ index: 0, events: tap(4) }]);
    await driver.setMacros([]);
    expect(sim.sections.get('1/4')).toEqual([]);
    expect(await driver.getMacros()).toEqual([]);
  });

  it('says what is wrong with a macro before anything is sent', async () => {
    const sim = new Gk6xSimulator();
    const driver = await open(sim);
    const set = (events: MacroEvent[], index = 0) => driver.setMacros([{ index, events }]);
    await expect(set([{ type: 'delay', ms: 5 }, ...tap(4)])).rejects.toThrow(/start with a key/);
    await expect(set(Array.from({ length: 32 }, () => tap(4)).flat())).rejects.toThrow(/too long/);
    await expect(set(tap(4), 2)).rejects.toThrow(/slot/);
    await expect(set(tap(4), 0.5)).rejects.toThrow(/slot/);
    await expect(driver.setPerKeyRgb({ 67: { r: 300, g: 1, b: 2 } })).rejects.toThrow();
    await expect(driver.setPerKeyRgb({ 175: A })).rejects.toThrow();
    expect(sim.sections.size).toBe(0);
  });

  it('colours each key, and all lights of a key alike', async () => {
    const sim = new Gk6xSimulator();
    const driver = await open(sim);
    await driver.setPerKeyRgb({ 67: A });
    const data = sim.sections.get('1/6')!;
    expect(data.slice(0, 16)).toEqual([0, 2, 0, 0, 1, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0]);
    expect(data.slice(512, 516)).toEqual([0, 0, 192, 2]);
    expect(data.slice(784, 788)).toEqual([1, 2, 3, 255]);
    await driver.setPerKeyRgb({ 67: { r: 0, g: 0, b: 0 } });
    expect(sim.sections.get('1/6')!.slice(784, 788)).toEqual([0, 0, 0, 0]);

    for (const [id, , firmware] of models.models as [number, string, number, number][]) {
      const { twins } = await lookup(id, firmware, 256);
      const [main, more] = [...twins][0] ?? [];
      if (main === undefined) continue;
      const other = new Gk6xSimulator();
      other.model = id;
      other.firmware = firmware;
      other.dimensions = [16, 16];
      await (await open(other)).setPerKeyRgb({ [main]: A });
      for (const light of [main, ...more!])
        expect(other.sections.get('1/6')!.slice(516 + 4 * light, 520 + 4 * light)).toEqual([
          1, 2, 3, 255,
        ]);
      return;
    }
    throw new Error('No model with a second light');
  });

  it('checks the switch for experimental changes before every part', async () => {
    const sim = new Gk6xSimulator();
    let on = false;
    const { driver } = await connectKeyboard(sim.device.group(), {
      registry,
      level: 'handshake',
      allowExperimental: () => on,
    });
    const before = sim.device.traffic.length;
    await expect(driver.setKeymap(map({ 10: { kind: 'disabled' } }))).rejects.toThrow(
      /experiment/i,
    );
    await expect(driver.setPerKeyRgb({ 67: A })).rejects.toThrow(/experiment/i);
    await expect(driver.setMacros([{ index: 0, events: tap(4) }])).rejects.toThrow(/experiment/i);
    expect(sim.device.traffic).toHaveLength(before);
    on = true;
    await driver.setKeymap(map({ 10: { kind: 'disabled' } }));
    expect(sim.sections.has('1/1')).toBe(true);
  });

  it('stores what was passed in, even if the caller changes it meanwhile', async () => {
    const sim = new Gk6xSimulator();
    const driver = await open(sim);
    const macros = [{ index: 0, events: tap(4) }];
    const keys = map({ 10: { kind: 'disabled' } });
    const writes = [driver.setMacros(macros), driver.setKeymap(keys)];
    macros.length = 0;
    keys.slots = {};
    await Promise.all(writes);
    expect(sim.sections.get('4/4')!.slice(8, 12)).toEqual([4, 0, 1, 1]);
    expect(await driver.getMacros()).toEqual([{ index: 0, events: tap(4) }]);
    expect((await driver.getKeymap()).slots).toEqual({ 10: { kind: 'disabled' } });
  });

  it('stops after a lost answer and does not record the change', async () => {
    const sim = new Gk6xSimulator();
    const driver = await open(sim);
    sim.silent = true;
    await expect(driver.setKeymap(map({ 10: { kind: 'disabled' } }))).rejects.toThrow(/Unplug/);
    sim.silent = false;
    await expect(driver.setKeymap(map({ 10: { kind: 'disabled' } }))).rejects.toThrow(/Unplug/);
    expect((await driver.getKeymap()).slots).toEqual({});
  });

  it('stores a change that was cut off again together with the next one', async () => {
    const sim = new Gk6xSimulator();
    const store = new MemoryStateStore();
    let driver = await open(sim, store);
    await driver.setKeymap(map({ 10: { kind: 'disabled' } }));
    await driver.setPerKeyRgb({ 67: A });
    // The keyboard clears the layer, takes two packets and is gone.
    sim.packets = 3;
    await expect(driver.setKeymap(map({ 11: { kind: 'disabled' } }))).rejects.toThrow(/Unplug/);
    expect(sim.sections.get('1/1')).toHaveLength(112);
    await driver.disconnect();
    sim.packets = Infinity;

    driver = await open(sim, store);
    expect((await driver.getKeymap()).slots).toEqual({ 10: { kind: 'disabled' } });
    await driver.setPerKeyRgb({ 67: { r: 9, g: 9, b: 9 } });
    const keys = sim.sections.get('1/1')!;
    expect(keys).toHaveLength(512);
    expect(keys.slice(40, 48)).toEqual([0, 0, 0, 2, 255, 255, 255, 255]);
    expect(sim.sections.get('1/6')!.slice(784, 788)).toEqual([9, 9, 9, 255]);
    const before = sent(sim).length;
    await driver.setPerKeyRgb({ 67: A });
    expect(
      sent(sim)
        .slice(before)
        .some((d) => d[0] === 0x22),
    ).toBe(false);
  });

  it('can clear macros whose very first change was cut off', async () => {
    const sim = new Gk6xSimulator();
    const store = new MemoryStateStore();
    const first = await open(sim, store);
    sim.packets = 4;
    await expect(first.setMacros([{ index: 0, events: tap(4) }])).rejects.toThrow(/Unplug/);
    await first.disconnect();
    sim.packets = Infinity;
    const driver = await open(sim, store);
    // Another change leaves them alone: nothing is known to put there.
    await driver.setKeymap(map({ 10: { kind: 'disabled' } }));
    expect(sim.sections.get('1/4')).toHaveLength(168);
    await driver.setMacros([]);
    expect(sim.sections.get('1/4')).toEqual([]);
    expect(sim.sections.get('4/4')).toEqual([]);
  });

  it('checks all Fn layers first and stops at the one that fails', async () => {
    const sim = new Gk6xSimulator();
    const driver = await open(sim);
    const good = map({ 10: { kind: 'disabled' } }, 'fn');
    const bad = map({ 200: { kind: 'disabled' } }, 'layer4');
    await expect(driver.setFnLayers!([good, bad])).rejects.toThrow();
    await expect(driver.setFnLayers!([good, map({}, 'layer3')])).rejects.toThrow(/Fn/);
    expect(sim.sections.size).toBe(0);
    sim.packets = 0;
    const other = map({ 10: { kind: 'disabled' } }, 'layer6');
    await expect(driver.setFnLayers!([good, other])).rejects.toThrow(/Unplug/);
    expect(sent(sim).filter((d) => d[0] === 0x21)).toHaveLength(1);
  });

  it('names a key as the maker does where the position means another key', async () => {
    const names = async (id: number) => {
      const [, , firmware] = models.models.find((m) => m[0] === id) as [number, string, number];
      const { layout } = await lookup(id, firmware, 256);
      return (slot: number) => {
        const key = layout.keys.find((k) => k.slot === slot)!;
        return [key.label, key.usage];
      };
    };
    expect((await names(656802042))(1)).toEqual(['RCtrl', 0xe4]);
    const swapped = await names(900000002);
    expect([swapped(4), swapped(5)]).toEqual([
      ['Win', 0xe3],
      ['Alt', 0xe2],
    ]);
    // Two keys in place of a long Backspace, and never a Backspace that is called Space.
    const all = await Promise.all(
      (models.models as [number, string, number, number][]).map((m) => lookup(m[0], m[2], 256)),
    );
    const right = all.flatMap((b) => b.layout.keys.filter((k) => k.slot === 116 && k.usage));
    expect(right.map((k) => k.label)).toContain('Bksp');
    expect(right.map((k) => k.label)).not.toContain('Space');
  });

  it('restores a backup on a freshly connected keyboard', async () => {
    const first = await open(new Gk6xSimulator());
    await first.setMacros([{ index: 0, events: tap(4) }]);
    await first.setKeymap(map({ 10: { kind: 'macro', index: 0, mode: 'once', repeat: 1 } }));
    await first.setPerKeyRgb({ 67: A });
    const backup = await collectBackup(first);
    const sim = new Gk6xSimulator();
    const second = await open(sim);
    expect(await applyBackup(second, backup)).toEqual(
      expect.arrayContaining(['keymap', 'macros', 'perKeyRgb']),
    );
    expect(sim.sections.get('1/1')!.slice(40, 44)).toEqual([0, 0, 1, 10]);
    expect(await second.getMacros()).toEqual(await first.getMacros());
  });

  it('refuses data of the wrong size', async () => {
    const sim = new Gk6xSimulator();
    const group = sim.device.group();
    const transport = await group.openInterface(group.interfaces[0]!);
    const session = new Gk6xSession(transport, 10);
    await expect(session.replace(0x22, 1, new Uint8Array(512))).rejects.toThrow();
    await session.identify();
    await expect(session.replace(3, 1, new Uint8Array(512))).rejects.toThrow();
    await expect(session.replace(0x31, 1, new Uint8Array(512))).rejects.toThrow();
    await expect(session.replace(0x22, 1, new Uint8Array(508))).rejects.toThrow();
    await expect(session.replace(0x25, 1, new Uint8Array(3 * 513))).rejects.toThrow();
    expect(sim.sections.size).toBe(0);
    await transport.close();
  });
});
