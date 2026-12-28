import { describe, expect, it } from 'vitest';
import {
  Evidence,
  PermissionError,
  ProtocolError,
  ReadbackMismatchError,
  SafetyBlockedError,
  TimeoutError,
  TransportError,
} from '@openkey/core';
import type { KeyAction, KeymapState, LayerId } from '@openkey/core';
import { ProtocolRegistry, connectKeyboard } from '@openkey/protocols';
import { viaProtocol } from '../../packages/protocols/src/families/via/protocol.js';
import type { HhkbStudioDriver } from '../../packages/protocols/src/families/hhkb-studio/index.js';
import {
  HhkbStudioSimulator,
  JIS,
  US,
  allowed,
  hhkbStudioProtocol,
} from '../../packages/protocols/src/families/hhkb-studio/index.js';

async function open(sim: HhkbStudioSimulator, allowExperimental = true) {
  const registry = new ProtocolRegistry().register(hhkbStudioProtocol);
  const { driver } = await connectKeyboard(sim.device.group(), { registry, allowExperimental });
  return driver as HhkbStudioDriver;
}

const key = (usage: number): KeyAction => ({ kind: 'keyboard', usage, modifiers: 0 });
const edit = (action: KeyAction, layer: LayerId = 'base', slot = 0): KeymapState => ({
  layer,
  slots: { [slot]: action },
  provenance: 'device',
});
const packet = (...bytes: number[]) =>
  Uint8Array.from([...bytes, ...Array(32 - bytes.length).fill(0)]);

describe('PFU HHKB Studio', () => {
  it('selects Studio ahead of VIA at every detection level', async () => {
    const registry = new ProtocolRegistry().register(viaProtocol).register(hhkbStudioProtocol);
    for (const model of [US, JIS]) {
      const sim = new HhkbStudioSimulator(model);
      const group = sim.device.group();
      expect(viaProtocol.match(group).applicable).toBe(true);
      for (const level of ['descriptor', 'passive', 'handshake'] as const) {
        const report = await registry.detect(group, { level });
        expect(report.selected?.protocolId).toBe(hhkbStudioProtocol.id);
        expect(sim.device.traffic).toHaveLength(level === 'handshake' ? 1 : 0);
      }
    }
  });

  it('reports access errors separately from a model mismatch', async () => {
    const registry = new ProtocolRegistry().register(hhkbStudioProtocol);
    const sim = new HhkbStudioSimulator();
    const group = sim.device.group();
    const denied = async () => {
      throw new PermissionError('Access denied');
    };
    const blocked = { ...group, openInterface: denied };
    const report = await registry.detect(blocked, { level: 'handshake' });
    expect(report.candidates[0]?.probe).toMatchObject({
      status: 'error',
      facts: { errorCode: 'PERMISSION' },
    });
    sim.type = JIS.type;
    const mismatch = await registry.detect(group, { level: 'handshake' });
    expect(mismatch.candidates[0]?.probe).toMatchObject({
      status: 'fail',
      steps: [{ status: 'fail', detail: 'Unexpected HHKB Studio model.' }],
    });
  });

  it('keeps model information when the active profile times out', async () => {
    const sim = new HhkbStudioSimulator();
    sim.silentProfile = true;
    const d = await open(sim);
    expect((await d.getDeviceInfo()).model).toBe(US.name);
    expect(d.getCapabilities().deviceInfo.read).toBe('device');
    expect(d.getCapabilities().keymap.read).toBe('none');
    expect(d.getCapabilities().keymap.write).toBe(false);
    await d.disconnect();
  });

  it('requires the normal collection and unnumbered reports in both directions', () => {
    for (const model of [US, JIS]) {
      const group = new HhkbStudioSimulator(model).device.group();
      const c = group.interfaces[0]!.collections[0]!;
      expect(hhkbStudioProtocol.match(group).score).toBeGreaterThan(70);
      c.inputReports = [{ reportId: 1, size: 32 }];
      expect(hhkbStudioProtocol.match(group).applicable).toBe(false);
      c.inputReports = [{ reportId: 0, size: 32 }];
      c.usagePage = 0xff00;
      expect(hhkbStudioProtocol.match(group).applicable).toBe(false);
      expect(hhkbStudioProtocol.probePlan.autoConsent(group).auto).toBe(false);
    }
    const group = new HhkbStudioSimulator().device.group();
    group.identity.productId = 0x20;
    expect(hhkbStudioProtocol.match(group).applicable).toBe(false);
  });

  it('identifies JIS without enabling the US matrix', async () => {
    const sim = new HhkbStudioSimulator(JIS);
    const d = await open(sim);
    expect(d.getCapabilities().keymap.write).toBe(false);
    expect(d.getKeyActionKinds()).toEqual([]);
    await expect(d.setKeymap(edit(key(4)))).rejects.toThrow();
    expect(sim.device.traffic.every((t) => t.data[0] === 2 && t.data[1] === 16)).toBe(true);
    await d.disconnect();
  });

  it('rejects silence, truncated answers and the other model', async () => {
    const sim = new HhkbStudioSimulator();
    sim.silent = true;
    await expect(open(sim)).rejects.toThrow();
    sim.silent = false;
    sim.device.inject({ kind: 'corrupt', op: 'input', mutate: (b) => b.slice(0, 20) });
    await expect(open(sim)).rejects.toThrow();
    sim.type = JIS.type;
    await expect(open(sim)).rejects.toThrow();
  });

  it('preserves opaque cells and checks the complete profile after a sparse edit', async () => {
    const sim = new HhkbStudioSimulator();
    const d = await open(sim);
    expect(sim.device.traffic[0]!.data).toEqual(packet(2, 16, 5, 2, 0));
    expect(d.getCapabilities().keymap.confidence).toBe(Evidence.INFERRED);
    expect(d.getCapabilities().rgb.write).toBe(false);
    expect(d.getLayout().keys.find((k) => k.label === 'Fn')?.slot).toBe(59);
    const data = sim.maps[2]!;
    data.set([0xde, 0xad], 242);
    data.set([0xca, 0xfe], 324);
    const expected = data.slice();
    expected.set([0x51, 3], 240);
    await d.setKeymap(edit({ kind: 'special', code: 0x5103 }, 'fn'), 2);
    expect(data).toEqual(expected);
    expect(sim.active).toBe(0);
    const packets = sim.device.traffic.map((t) => t.data);
    expect(packets).toContainEqual(packet(3, 17, 1, 0, 2));
    expect(packets).toContainEqual(packet(0x12, 3, 0xa8, 24));
    expect(packets.filter((p) => p[0] === 0x13)).toEqual([
      packet(0x13, 0, 234, 26, 0, 0, 0, 0, 0, 0, 0x51, 3, 0xde, 0xad),
    ]);
    expect((await d.getKeymap('fn', 2)).slots[0]).toMatchObject({ code: 0x5103 });
    await d.disconnect();
  });

  it('serializes whole transactions and restores the profile on mismatch', async () => {
    const sim = new HhkbStudioSimulator();
    const d = await open(sim);
    await Promise.all([
      d.setKeymap(edit(key(4)), 1),
      d.setFnLayers([edit(key(5), 'layer2'), edit(key(6), 'layer3')], 3),
    ]);
    const switches = sim.device.traffic.filter((t) => t.data[0] === 3);
    expect(switches.map((t) => t.data[4])).toEqual([1, 0, 3, 0]);
    expect((await d.getKeymap('base', 1)).slots[0]).toEqual(key(4));
    const firstKeys = (await d.getFnLayers(3)).map((s) => s.slots[0]);
    expect(firstKeys).toEqual([{ kind: 'raw', bytes: [0, 0], label: 'Empty' }, key(5), key(6)]);
    sim.frozen = true;
    await expect(d.setKeymap(edit(key(7)), 1)).rejects.toThrow(ReadbackMismatchError);
    expect(sim.active).toBe(0);
    await d.disconnect();
  });

  it('only retains raw bytes on their original key', async () => {
    const sim = new HhkbStudioSimulator();
    const d = await open(sim);
    sim.maps[0]!.set([0xbe, 0xef], 240);
    const state = await d.getFnLayer();
    expect(state.slots[1]).toEqual({ kind: 'raw', bytes: [0, 0], label: 'Empty' });
    await d.setFnLayer(state);
    for (const action of [state.slots[0]!, key(0), key(4.5), { kind: 'disabled' } as const])
      await expect(d.setKeymap(edit(action, 'fn', 1))).rejects.toThrow(ProtocolError);
    await expect(d.setKeymap(edit(key(4), 'base', 42))).rejects.toThrow();
    await expect(d.getKeymap('layer4')).rejects.toThrow();
    await expect(d.getKeymap('base', 4)).rejects.toThrow();
    expect(sim.device.traffic.some((t) => t.data[0] === 0x13)).toBe(false);
    await d.disconnect();
  });

  it('preserves a mismatch if restoring the original profile also fails', async () => {
    for (const frozen of [true, false]) {
      const sim = new HhkbStudioSimulator();
      const d = await open(sim);
      sim.frozen = frozen;
      const transport = sim.device.transportFor(0xff60)!;
      const send = transport.sendOutputReport.bind(transport);
      transport.sendOutputReport = async (id, data) => {
        if (data[0] === 3 && data[4] === 0) throw new TransportError('Restore failed');
        await send(id, data);
      };
      const change = d.setKeymap(edit(key(4)), 1);
      await expect(change).rejects.toThrow(frozen ? ReadbackMismatchError : TransportError);
      await d.disconnect();
    }
  });

  it('rejects invalid edits before reading or switching profiles', async () => {
    const sim = new HhkbStudioSimulator();
    const d = await open(sim);
    const count = sim.device.traffic.length;
    for (const state of [
      edit(key(4), 'base', -1),
      edit(key(4), 'base', 42),
      edit(key(4), 'layer4'),
      edit(key(0)),
      edit({ kind: 'default' }),
      edit({ kind: 'disabled' }),
      edit({ kind: 'raw', bytes: [0] }),
    ]) {
      await expect(d.setKeymap(state, 1)).rejects.toThrow(ProtocolError);
    }
    const invalid = [edit(key(4), 'fn'), edit(key(0), 'layer2')];
    await expect(d.setFnLayers(invalid, 1)).rejects.toThrow(ProtocolError);
    expect(sim.device.traffic).toHaveLength(count);
    await d.disconnect();
  });

  it('blocks unrelated requests and retires a timed-out session', async () => {
    expect(allowed([0x0b, 2])).toBe(false);
    expect(allowed([2, 16, 7])).toBe(false);
    expect(allowed([3, 17, 1, 0, 4])).toBe(false);
    expect(allowed([0x12, 0, -26, 26])).toBe(false);
    expect(allowed([0x12, 0.5, -128, 26])).toBe(false);
    expect(allowed([0x13, 0, 0, 26, ...Array(26).fill(256)])).toBe(false);
    const sim = new HhkbStudioSimulator();
    const d = await open(sim, false);
    await expect(d.setKeymap(edit(key(5)))).rejects.toThrow(SafetyBlockedError);
    await expect(d.getKeymap('base', 1)).rejects.toThrow(SafetyBlockedError);
    sim.device.inject({ kind: 'timeout', op: 'input' });
    await expect(d.getKeymap()).rejects.toThrow(TimeoutError);
    const count = sim.device.traffic.length;
    await expect(d.getKeymap()).rejects.toThrow(ProtocolError);
    expect(sim.device.traffic).toHaveLength(count);
    await d.disconnect();
  });
});
