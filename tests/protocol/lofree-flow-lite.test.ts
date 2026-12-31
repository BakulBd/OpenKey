import { describe, expect, it } from 'vitest';
import { Evidence, ProtocolError, ReadbackMismatchError, TimeoutError } from '@openkey/core';
import type { Macro } from '@openkey/core';
import { ProtocolRegistry, connectKeyboard } from '@openkey/protocols';
import {
  FlowLiteSession,
  FlowLiteSimulator,
  ID,
  bank,
  editSlot,
  header,
  lofreeFlowLiteProtocol,
  packet,
  record,
} from '../../packages/protocols/src/families/lofree-flow-lite/index.js';

const registry = new ProtocolRegistry().register(lofreeFlowLiteProtocol);
const options = { registry, level: 'handshake', consent: [ID] } as const;
const open = async (sim: FlowLiteSimulator) =>
  (await connectKeyboard(sim.device.group(), options)).driver;
const writes = (sim: FlowLiteSimulator) =>
  sim.device.traffic.filter((t) => t.data[0] === 7).map((t) => t.data);

describe('Flow Lite 84', () => {
  it('requires consent and exact report sizes on the vendor collection', async () => {
    const sim = new FlowLiteSimulator();
    const g = sim.device.group();
    await expect(connectKeyboard(g, { registry })).rejects.toThrow();
    expect(sim.device.traffic).toHaveLength(0);
    const iface = g.interfaces[0]!;
    const c = iface.collections[0]!;
    const match = () => lofreeFlowLiteProtocol.match(g).applicable;
    expect(match()).toBe(true);
    c.usage++;
    expect(match()).toBe(false);
    c.usage--;
    iface.sizesKnown = false;
    expect(match()).toBe(false);
    iface.sizesKnown = true;
    c.inputReports[0]!.size++;
    expect(match()).toBe(false);
  });

  it('rejects silence, wrong model, wireless, other firmware and broken checksums', async () => {
    for (const change of [{ mute: true }, { model: 2 }, { link: 1 }, { minor: 0x67 }]) {
      const sim = Object.assign(new FlowLiteSimulator(), change);
      await expect(open(sim)).rejects.toThrow();
      expect(writes(sim)).toHaveLength(0);
    }
    const sim = new FlowLiteSimulator();
    sim.device.inject({
      kind: 'corrupt',
      op: 'input',
      mutate: (b) => {
        b[15] = b[15]! ^ 1;
        return b;
      },
    });
    await expect(open(sim)).rejects.toThrow();
  });

  it('frames version and polling reports and blocks other commands', async () => {
    expect([...packet(0x12, 0, 0)]).toEqual([18, 0, 0, 0, 128, ...Array(10).fill(0), 0xbb]);
    expect(() => packet(0xff, 0, 0)).toThrow(ProtocolError);
    const sim = new FlowLiteSimulator();
    const d = await open(sim);
    expect(d.getCapabilities().pollingRate.confidence).toBe(Evidence.INFERRED);
    await d.setPollingRate(250);
    expect([...writes(sim)[0]!]).toEqual([7, 0, 36, 192, 130, 4, 81, ...Array(8).fill(0), 139]);
    expect(await d.getPollingRate()).toBe(250);
    await expect(d.setPollingRate(2000)).rejects.toThrow();
    sim.frozen.add(9408);
    await expect(d.setPollingRate(500)).rejects.toThrow(ReadbackMismatchError);
  });

  it('isolates an expired read and still edits the remaining settings', async () => {
    const sim = new FlowLiteSimulator();
    sim.silent.add(9408);
    const d = await open(sim);
    expect(d.getCapabilities().pollingRate.write).toBe(false);
    expect(d.getCapabilities().rgb.write).toBe(true);
    const change = { sleepTime: 60, fnSwitch: 1, extra: { fnLock: 1, fullKeyLock: 1 } };
    await d.setSystemSettings(change);
    expect(await d.getSystemSettings()).toEqual(change);
    await expect(d.setSystemSettings({ sleepTime: 2 })).rejects.toThrow();
    sim.silent.clear();
    sim.silent.add(8500);
    await expect(d.getSystemSettings()).rejects.toThrow(TimeoutError);
    sim.silent.clear();
    await expect(d.getSystemSettings()).rejects.toThrow(TimeoutError);
  });

  it('reads sleep time 90 keeps it, and never writes it', async () => {
    const sim = new FlowLiteSimulator();
    sim.memory.set(record(90), 8500);
    const d = await open(sim);
    expect((await d.getSystemSettings()).sleepTime).toBe(90);
    // Shown as it is, and kept when another setting changes.
    expect(d.getSettingsSchema().sleepTime!.at(-1)).toEqual({ value: 90, label: '15 min' });
    await d.setSystemSettings({ sleepTime: 90 });
    expect(writes(sim)).toHaveLength(0);
    await d.setPollingRate(500);
    expect(sim.memory.slice(8500, 8502)).toEqual(record(90));
    await d.setSystemSettings({ sleepTime: 6 });
    await expect(d.setSystemSettings({ sleepTime: 90 })).rejects.toThrow(ProtocolError);
  });

  it('restores both factory base maps after a partial remap', async () => {
    const sim = new FlowLiteSimulator();
    const d = await open(sim);
    for (const [layer, start] of [
      ['base', 0],
      ['layer2', 1536],
    ] as const) {
      const before = sim.memory.slice(start, start + 512);
      const saved = await d.getKeymap(layer);
      expect(saved.slots[46]).toEqual({ kind: 'default' });
      if (layer === 'layer2') expect(saved.slots[87]?.kind).toBe('keyboard');
      await d.setKeymap({ ...saved, slots: { 46: { kind: 'disabled' } } });
      expect(sim.memory.slice(start + 184, start + 188)).toEqual(record(0, 0, 0));
      await d.setKeymap(saved);
      expect(sim.memory.slice(start, start + 512)).toEqual(before);
    }
  });

  it('skips only the silent Mac Fn map and macro slot', async () => {
    const sim = new FlowLiteSimulator();
    sim.silent.add(2048);
    sim.silent.add(bank(3));
    const d = await open(sim);
    expect(d.getLayerIds()).toEqual(['base', 'fn', 'layer2']);
    expect(d.getMacroLimits().unreadableSlots).toEqual([3]);
    sim.silent.clear();
    sim.device.traffic.length = 0;
    expect((await d.getFnLayers()).map((m) => m.layer)).toEqual(['fn', 'layer2']);
    await expect(d.getKeymap('layer3')).rejects.toThrow(ProtocolError);
    await expect(
      d.setKeymap({ layer: 'layer3', slots: { 46: { kind: 'disabled' } }, provenance: 'device' }),
    ).rejects.toThrow(ProtocolError);
    await d.setKeymap({
      layer: 'base',
      slots: { 46: { kind: 'disabled' } },
      provenance: 'device',
    });
    const m: Macro = {
      index: 4,
      name: 'Tap',
      events: [
        { type: 'key', usage: 4, down: true },
        { type: 'key', usage: 4, down: false },
      ],
    };
    await d.setMacros([m]);
    expect(await d.getMacros()).toEqual([m]);
    await expect(d.setMacros([{ ...m, index: 3 }])).rejects.toThrow(ProtocolError);
    for (const { data } of sim.device.traffic) {
      const at = data[2]! * 256 + data[3]!;
      expect(at >= 2048 && at < 2560).toBe(false);
      expect(at >= bank(3) && at < bank(4)).toBe(false);
    }
  });

  it('uses sparse physical slots and protects unknown records', async () => {
    const sim = new FlowLiteSimulator();
    sim.memory.set(record(99, 2, 1), 196);
    const d = await open(sim);
    expect(d.getLayout().keys).toHaveLength(84);
    for (const layer of d.getLayerIds()) {
      const action = { kind: 'keyboard', usage: 5, modifiers: 0 } as const;
      await d.setKeymap({ layer, provenance: 'device', slots: { 46: action } });
      expect((await d.getKeymap(layer)).slots[46]).toEqual(action);
    }
    expect([...sim.memory.slice(2232, 2236)]).toEqual([2, 5, 0, 78]);
    for (const slot of [14, 49])
      await expect(
        d.setKeymap({
          layer: 'base',
          provenance: 'device',
          slots: { [slot]: { kind: 'disabled' } },
        }),
      ).rejects.toThrow();
    expect([...sim.memory.slice(196, 200)]).toEqual([...record(99, 2, 1)]);
  });

  it('primes the effect and selects it atomically without touching its colour data', async () => {
    const sim = new FlowLiteSimulator();
    const at = header(8);
    sim.memory.set([...record(7, 1, 2), 123], at);
    const d = await open(sim);
    const config = { ...(await d.getRgbConfig()), effect: 8, speed: 4, brightness: 0 };
    await d.setRgbConfig(config);
    expect(await d.getRgbConfig()).toEqual(config);
    expect(writes(sim).map((b) => [...b.slice(5, 9)])).toEqual([
      [7, 4, 0, 74],
      [8, 77, 1, 84],
    ]);
    expect(sim.memory[at + 4]).toBe(123);
    await expect(d.setRgbConfig({ ...config, effect: 5 })).rejects.toThrow();
    await expect(d.setRgbConfig({ ...config, speed: 5 })).rejects.toThrow();
  });

  it('blocks a longer macro before any chunk can reuse a late acknowledgement', async () => {
    const sim = new FlowLiteSimulator();
    const group = sim.device.group();
    const t = await group.openInterface(group.interfaces[0]!);
    const s = new FlowLiteSession(t);
    await s.identify();
    const at = bank(0);
    const original = sim.memory.slice(at, at + 384);
    const short = editSlot({ index: 0, name: 'A', events: [] }, original);
    const read = t.readInputReport.bind(t);
    let late: Uint8Array | null = null;
    t.readInputReport = async (ms) => {
      const request = sim.device.traffic.at(-1)!.data;
      if (late && (request[0] === 8 || request[2]! * 256 + request[3]! === at + 30)) {
        const reply = late;
        late = null;
        return reply;
      }
      const reply = await read(ms);
      if (reply?.[0] === 7 && reply[4] === 0x83) {
        late = reply;
        return null;
      }
      return reply;
    };
    await expect(s.save(at, short)).rejects.toThrow(TimeoutError);
    expect(writes(sim)).toHaveLength(4);
    const longer = editSlot(
      {
        index: 0,
        name: 'Tap',
        events: [
          { type: 'key', usage: 4, down: true },
          { type: 'key', usage: 4, down: false },
        ],
      },
      original,
    );
    await expect(s.save(at, longer)).rejects.toThrow(TimeoutError);
    expect(writes(sim)).toHaveLength(4);
    expect(await s.read(at, 384)).toEqual(original);
    expect(late).toBeNull();
    await t.close();
  });

  it('round trips named balanced macros and keeps the slot tail', async () => {
    const sim = new FlowLiteSimulator();
    const d = await open(sim);
    const m: Macro = {
      index: 14,
      name: 'Tap',
      events: [
        { type: 'key', usage: 4, down: true },
        { type: 'delay', ms: 300 },
        { type: 'key', usage: 4, down: false },
      ],
    };
    await d.setMacros([m]);
    expect(await d.getMacros()).toEqual([m]);
    expect([...sim.memory.slice(bank(14) + 31, bank(14) + 37)]).toEqual([2, 130, 4, 0, 1, 44]);
    expect(sim.memory[bank(14) + 43]).toBe(255);
    await expect(d.setMacros([{ ...m, events: m.events.slice(0, 1) }])).rejects.toThrow();
    await expect(d.setMacros([{ ...m, name: 'é'.repeat(16) }])).rejects.toThrow();
    await d.setMacros([]);
    expect(await d.getMacros()).toEqual([]);
  });

  it('puts shortcuts and macros on keys the way the keyboard stores them', async () => {
    const sim = new FlowLiteSimulator();
    const driver = await open(sim);
    expect(driver.getKeyActionKinds('base')).toContain('macro');
    // The factory screenshot key of the Mac map is Shift + Command + 3: 07 0A 20.
    const shot = { kind: 'keyboard', usage: 0x20, modifiers: 0x0a } as const;
    const macro = { kind: 'macro', index: 14, mode: 'once', repeat: 1 } as const;
    expect(driver.canAssign(shot)).toBe(true);
    expect(driver.canAssign(macro)).toBe(true);
    expect(driver.canAssign({ kind: 'keyboard', usage: 224, modifiers: 1 })).toBe(false);

    await driver.setKeymap({ layer: 'base', slots: { 1: shot, 2: macro }, provenance: 'device' });
    for (const bad of [
      { ...macro, index: 15 },
      { ...macro, mode: 'toggle' as const },
    ])
      await expect(
        driver.setKeymap({ layer: 'base', slots: { 3: bad }, provenance: 'device' }),
      ).rejects.toThrow(/Unsupported/);
    expect([...sim.memory.slice(4, 7)]).toEqual([7, 0x0a, 0x20]);
    expect([...sim.memory.slice(8, 11)]).toEqual([8, 14, 1]);
    const { slots } = await driver.getKeymap('base');
    expect(slots[1]).toEqual(shot);
    expect(slots[2]).toEqual(macro);
    // Both can be changed back.
    await driver.setKeymap({
      layer: 'base',
      slots: { 1: { kind: 'default' }, 2: { kind: 'default' } },
      provenance: 'device',
    });
    expect((await driver.getKeymap('base')).slots[2]).toEqual({ kind: 'default' });
  });

  it('keeps a macro that repeats as it is', async () => {
    const sim = new FlowLiteSimulator();
    sim.memory.set(record(8, 3, 5), 4);
    const driver = await open(sim);
    expect((await driver.getKeymap('base')).slots[1]?.kind).toBe('raw');
    await expect(
      driver.setKeymap({ layer: 'base', slots: { 1: { kind: 'disabled' } }, provenance: 'device' }),
    ).rejects.toThrow(/protected/);
  });
});
