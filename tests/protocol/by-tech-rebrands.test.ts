import { describe, expect, it, vi } from 'vitest';
import { Evidence, MemoryStateStore, PacketLog } from '@openkey/core';
import { ProtocolRegistry, openDriver } from '@openkey/protocols';
import {
  AULA_LAYOUT,
  ByTechSession,
  ByTechSimulator,
  F75_IDENTITY,
  aulaTables,
  byTechProtocol,
  modelFor,
} from '../../packages/protocols/src/families/by-tech/index.js';
import type { ByTechDriver } from '../../packages/protocols/src/families/by-tech/index.js';

const exact = Uint8Array.of(3, 0, 0, 0, 1, 0x20);
// Synthetic prefixes exercise suffix matching independently of observed identities.
const sample = (last: number) => Uint8Array.of(9, 8, 7, 6, 5, last);

async function connect(sim: ByTechSimulator, store = new MemoryStateStore()) {
  const registry = new ProtocolRegistry().register(byTechProtocol);
  const group = sim.device.group();
  const detection = await registry.detect(group, { level: 'handshake', consent: ['by-tech'] });
  const { driver } = await openDriver(group, detection, {
    registry,
    store,
    log: new PacketLog(),
    cmdDelayMs: 0,
  });
  return driver as ByTechDriver;
}

async function board(modelCode: Uint8Array, table = 'f75-fn59') {
  const [aula] = await aulaTables([table]);
  return new ByTechSimulator({ modelCode, aula: aula! });
}

describe('BY Tech 258A:010C rebrands', () => {
  it('refuses commands outside the session allow-list before sending', async () => {
    const sim = new ByTechSimulator();
    const group = sim.device.group();
    const transport = await group.openInterface(group.interfaces[1]!);
    const session = new ByTechSession(transport, 6, { delayMs: 0 });
    await expect(session.write(0xff, 0, Uint8Array.of(1))).rejects.toThrow(/refused/);
    await expect(session.read(0x04, 0, 128)).rejects.toThrow(/refused/);
    expect(sim.order).toEqual([]);
    await transport.close();
  });
  it('distinguishes exact codes from product-specific suffixes', () => {
    expect(modelFor(F75_IDENTITY, 0x010c)?.model).toBe('F75');
    expect(modelFor(exact, 0x010c)?.model).toBe('K686 Eisa Pro');
    expect(modelFor(sample(0x20), 0x010c)).toBeUndefined();
    expect(modelFor(sample(0xbe), 0x010c)?.model).toBe('Swarm');
    expect(modelFor(sample(0xa3), 0x010c)?.model).toBe('Hi75C Pro');
    for (const last of [0xbe, 0xa3, 0x05]) {
      expect(modelFor(sample(last), 0x015e)).toBeUndefined();
      expect(modelFor(sample(last))).toBeUndefined();
      expect(modelFor(Uint8Array.of(last), 0x010c)).toBeUndefined();
    }
  });

  it.each([0xbe, 0x99])('reads one marked layer and recognises a unique fit (%i)', async (last) => {
    const sim = await board(sample(last));
    const block = sim.matrices.get(0)!;
    block[504] = 42;
    const reads = vi.spyOn(ByTechSession.prototype, 'read');
    const driver = await connect(sim);
    const requests = reads.mock.calls.filter(([cmd]) => cmd === 0x83);
    reads.mockRestore();
    expect(requests).toEqual([[0x83, 0, 512]]);
    expect(driver.keyShape).toBe('f75-fn59');
    const caps = driver.getCapabilities();
    expect(caps.keymap.note).toMatch(/recognised/);
    for (const cap of [caps.keymap, caps.fnLayer, caps.macros, caps.perKeyRgb])
      expect(cap).toMatchObject({ confidence: Evidence.INFERRED, write: true });
    expect(caps.rgb.write).toBe(false);
    const key = { kind: 'keyboard' as const, usage: 5, modifiers: 0 };
    await driver.setKeymap({ layer: 'base', slots: { 9: key }, provenance: 'device' });
    expect((await driver.getKeymap()).slots[9]).toEqual(key);
    expect(sim.matrices.get(0)!.slice(504)).toEqual(block.slice(504));
    const events = [true, false].map((down) => ({ type: 'key' as const, usage: 4, down }));
    const macros = [{ index: 0, name: 'A', events }];
    await driver.setMacros(macros);
    expect(await driver.getMacros()).toEqual(macros);
    sim.keepsWrites = false;
    await expect(driver.setPerKeyRgb({ 9: { r: 1, g: 2, b: 3 } })).rejects.toThrow(/keep/);
  });

  it('leaves ties, missing layers and bad markers alone', async () => {
    const bad = await board(sample(0xbe));
    bad.matrices.get(0)![511] = 0;
    const tied = await board(sample(0xa3), 'f87');
    for (const sim of [bad, tied, new ByTechSimulator({ modelCode: sample(0x99) })]) {
      const driver = await connect(sim);
      expect(driver.keyShape).toBeUndefined();
      expect(driver.getCapabilities().keymap.write).toBe(false);
      expect(driver.getCapabilities().macros.write).toBe(false);
      expect(sim.order).toEqual([]);
    }
  });

  for (const code of [exact, sample(0x05)]) {
    it(`never writes to a K686, also after teaching and reconnecting (${code[5]})`, async () => {
      const sim = await board(code);
      const store = new MemoryStateStore();
      const first = await connect(sim, store);
      expect(first.displayName).toBe('Redragon K686 Eisa Pro');
      expect(first.getCapabilities().rgb.note).toMatch(/unplugged/);
      await first.learnLayout(AULA_LAYOUT);
      await first.disconnect();
      const driver = await connect(sim, store);
      const caps = driver.getCapabilities();
      const { rgb: light, sleep, keyResponse, winLock, keymap, fnLayer, macros, perKeyRgb } = caps;
      for (const cap of [light, sleep, keyResponse, winLock, keymap, fnLayer, macros, perKeyRgb])
        expect(cap.write).toBe(false);
      const rgb = await driver.getRgbConfig();
      await expect(driver.setRgbConfig({ ...rgb, effect: 2 })).rejects.toThrow(/only reads/);
      await expect(driver.setSystemSettings({ sleepTime: 2 })).rejects.toThrow(/only reads/);
      await expect(driver.setPerKeyRgb({ 9: { r: 1, g: 2, b: 3 } })).rejects.toThrow(/only reads/);
      const map = await driver.getKeymap();
      map.slots[9] = { kind: 'keyboard', usage: 5, modifiers: 0 };
      await expect(driver.setKeymap(map)).rejects.toThrow(/only reads/);
      const events = [true, false].map((down) => ({ type: 'key' as const, usage: 4, down }));
      const macro = [{ index: 0, name: 'A', events }];
      await expect(driver.setMacros(macro)).rejects.toThrow(/only reads/);
      expect(sim.order).toEqual([]);
    });
  }

  it('recognises the Hive picture only with the complete five-row pattern', async () => {
    const sim = await board(sample(0x99), 'f87');
    const block = sim.matrices.get(0)!;
    const original = new DataView(block.slice().buffer);
    const view = new DataView(block.buffer);
    block.fill(0, 0, 504);
    for (let i = 2; i <= 82; i++) if (i % 6) view.setUint32(i * 4, original.getUint32(i * 4));
    for (const [to, from] of [
      [1, 0],
      [65, 83],
      [83, 89],
      [88, 94],
      [89, 95],
      [91, 91],
      [92, 86],
      [93, 97],
      [94, 98],
      [95, 101],
    ] as const)
      view.setUint32(to * 4, original.getUint32(from * 4));
    const driver = await connect(sim);
    const picture = driver.getLayout();
    expect(picture.keys).toHaveLength(68);
    expect(picture.keys.find((k) => k.light === 1)?.label).toBe('Esc');
    expect(picture.keys.find((k) => k.light === 59)?.slot).toBe(-1);
    expect(driver.getCapabilities().keymap.write).toBe(false);
    await driver.disconnect();
    view.setUint32(0, 0x29);
    expect((await connect(sim)).getLayout().id).not.toBe(picture.id);
  });
});
