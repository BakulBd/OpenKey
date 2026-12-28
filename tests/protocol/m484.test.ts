import { describe, expect, it } from 'vitest';
import {
  Evidence,
  FeatureStatus,
  MemoryStateStore,
  ReadbackMismatchError,
  SafetyLevel,
  travelScale,
} from '@openkey/core';
import type { KeyAction } from '@openkey/core';
import { connectKeyboard, createDefaultRegistry, ProtocolRegistry } from '@openkey/protocols';
import {
  boards,
  M484Simulator,
  m484Protocol,
  packet,
} from '../../packages/protocols/src/families/m484/index.js';
import type { M484Driver } from '../../packages/protocols/src/families/m484/index.js';

const registry = new ProtocolRegistry().register(m484Protocol);
async function open(sim: M484Simulator, store = new MemoryStateStore()) {
  const result = await connectKeyboard(sim.device.group(), {
    registry,
    store,
    sleep: async () => undefined,
  });
  return result.driver as M484Driver;
}

describe('M484', () => {
  it.each(['redragon', 'wraith'] as const)(
    'is chosen for the %s board although the AK820 MAX has the same USB number',
    async (board) => {
      const group = new M484Simulator(board).device.group();
      const found = await createDefaultRegistry().detect(group, { level: 'handshake' });
      expect(found.selected).toMatchObject({ protocolId: 'm484', identification: 'identified' });
    },
  );

  it('checks the collection, interface and report sizes before sending', () => {
    const group = new M484Simulator().device.group();
    const channel = group.interfaces[0]!;
    expect(m484Protocol.match(group).applicable).toBe(true);
    channel.interfaceNumber = 1;
    expect(m484Protocol.match(group).applicable).toBe(false);
    channel.interfaceNumber = 2;
    channel.collections[0]!.inputReports[0]!.size = 64;
    expect(m484Protocol.match(group).applicable).toBe(false);
  });

  it('rejects silence, bad pages and unrelated products', async () => {
    for (const fault of ['silent', 'length', 'product']) {
      const sim = new M484Simulator();
      if (fault === 'silent') sim.silent.add(13);
      if (fault === 'length')
        sim.device.inject({
          kind: 'corrupt',
          op: 'input',
          mutate: (b) => b.slice(1),
        });
      if (fault === 'product') sim.product = sim.product.replace('FR', 'ML');
      const report = await registry.detect(sim.device.group(), { level: 'handshake' });
      expect(report.selected).toBeNull();
      expect(sim.device.traffic.map((t) => [t.reportId, ...t.data])).toEqual([
        [1, 13, ...Array(62).fill(0)],
      ]);
    }
  });

  it('rejects unlisted operations and malformed magnetic selectors', () => {
    expect(() => packet([255])).toThrow();
    expect(() => packet([33, 0, 0, 0, 24, 255])).toThrow();
    expect(() => packet([33, 0, 0, 0, 24, 0])).toThrow();
    for (const op of [0x24, 0x25, 0x26]) expect(() => packet([op])).toThrow();
    expect(() => packet([0x21, 0, 0, 0, 24, 8, 0])).toThrow();
    for (const type of [4, 5]) {
      expect(() => packet([0x22, 0, 0, 0, 50, type, ...Array(49).fill(0)])).toThrow();
    }
  });

  it('keeps a different build read-only', async () => {
    const sim = new M484Simulator();
    sim.build = 'Aug 19 2024,13:42:29';
    const d = await open(sim);
    try {
      expect(Object.values(d.getCapabilities()).some((c) => c.write)).toBe(false);
      const caps = d.getCapabilities();
      for (const cap of [caps.deviceInfo, caps.rgb, caps.actuation, caps.rapidTrigger]) {
        expect(cap.status).toBe(FeatureStatus.READ_ONLY);
      }
      await expect(d.setPollingRate(1000)).rejects.toThrow();
    } finally {
      await d.disconnect();
    }
  });

  it('keeps unrelated settings after an optional timeout', async () => {
    const sim = new M484Simulator();
    sim.silent.add(10);
    const d = await open(sim);
    try {
      expect(d.getCapabilities().rgb.write).toBe(false);
      expect(await d.getPollingRate()).toBe(8000);
    } finally {
      await d.disconnect();
    }
  });

  it('retires the addressless reply after a lost switch answer', async () => {
    const sim = new M484Simulator();
    const d = await open(sim);
    try {
      sim.device.inject({ kind: 'timeout', op: 'input' });
      await expect(d.getActuations()).rejects.toThrow();
      const count = sim.device.traffic.length;
      await expect(d.getActuations()).rejects.toThrow();
      expect(sim.device.traffic).toHaveLength(count);
      expect(await d.getPollingRate()).toBe(8000);
    } finally {
      await d.disconnect();
    }
  });

  it('refuses invalid matrix bits, high precision and unexpected travel', async () => {
    const matrix = new M484Simulator();
    matrix.mask[0] = 64;
    await expect(open(matrix)).rejects.toThrow('Unexpected M484 matrix.');
    const precise = new M484Simulator();
    precise.highPrecision = true;
    await expect(open(precise)).rejects.toThrow('Unexpected M484 status or precision.');
    const travel = new M484Simulator();
    travel.steps = 39;
    await expect(open(travel)).rejects.toThrow('Invalid M484 value.');
  });

  for (const phase of ['connect', 'upload']) {
    it('sends no image if status times out during ' + phase, async () => {
      const sim = new M484Simulator();
      if (phase === 'connect') sim.silent.add(1);
      const d = await open(sim);
      try {
        const caps = d.getCapabilities();
        for (const cap of [caps.keymap, caps.fnLayer, caps.macros, caps.advancedKeys, caps.dks]) {
          expect(cap.write).toBe(phase === 'upload');
        }
        sim.silent.add(1);
        await expect(d.setMacros([])).rejects.toThrow();
        expect(sim.pages.size).toBe(0);
        expect(await d.getPollingRate()).toBe(8000);
      } finally {
        await d.disconnect();
      }
    });
  }

  it('checks switch readback and writes the original light register on mismatch', async () => {
    const sim = new M484Simulator();
    const d = await open(sim);
    try {
      sim.frozen.add(33);
      const { fromStep } = travelScale(d.travelMm);
      await expect(
        d.setActuations({
          46: { actuationPoint: fromStep(10), rtDown: 0, rtUp: 0, continuous: false },
        }),
      ).rejects.toThrow(ReadbackMismatchError);
      const old = sim.light.slice();
      sim.frozen.add(7);
      await expect(d.setRgbConfig({ ...(await d.getRgbConfig()), brightness: 2 })).rejects.toThrow(
        ReadbackMismatchError,
      );
      const writes = sim.device.traffic.filter((t) => t.data[0] === 7 && t.data[1] === 0);
      expect(writes).toHaveLength(2);
      expect(writes[0]!.data[6]).toBe(2);
      expect(writes[1]!.data.slice(5, 17)).toEqual(old);
      expect(sim.device.traffic.at(-1)?.data[1]).toBe(1);
    } finally {
      await d.disconnect();
    }
  });

  it('limits media, mouse, modifier combinations and rotary edits to Redragon', async () => {
    const slots: Record<number, KeyAction> = {
      16: { kind: 'keyboard', usage: 104, modifiers: 0 },
      17: { kind: 'mouse', action: 'wheel-up' },
      18: { kind: 'mouse', action: 'wheel-down' },
      29: { kind: 'keyboard', usage: 4, modifiers: 1 },
    };
    const mouse = ['left', 'right', 'middle', 'back', 'forward', 'wheel-up', 'wheel-down'] as const;
    for (const [i, action] of mouse.entries()) {
      slots[22 + i] = { kind: 'special', code: 0x10 + i };
      slots[44 + i] = { kind: 'mouse', action };
    }
    const sim = new M484Simulator();
    const d = await open(sim);
    try {
      await d.setKeymap({ layer: 'base', provenance: 'mirror', slots });
      const binding = (slot: number) => {
        const page = sim.pages.get('24/0/' + Math.floor(slot / 14))!;
        const offset = (slot % 14) * 4;
        return [...page.slice(offset, offset + 4)];
      };
      expect(binding(16)).toEqual([0, 104, 0, 0]);
      expect(binding(17)).toEqual([18, 1, 1, 0]);
      expect(binding(18)).toEqual([18, 1, 255, 0]);
      expect(binding(29)).toEqual([19, 224, 4, 0]);
      for (let i = 0; i < 7; i++) {
        expect(binding(22 + i)).toEqual([7, 0x10 + i, 0, 0]);
        expect(binding(44 + i)).toEqual(i < 5 ? [18, 0, 1 << i, 0] : binding(i + 12));
      }
    } finally {
      await d.disconnect();
    }

    const w75 = new M484Simulator('wraith');
    const w = await open(w75);
    try {
      for (const [slot, action] of Object.entries(slots)) {
        await expect(
          w.setKeymap({
            layer: 'base',
            provenance: 'mirror',
            slots: { [slot]: Number(slot) <= 18 ? slots[16]! : action },
          }),
        ).rejects.toThrow();
      }
      expect(w75.pages.size).toBe(0);
    } finally {
      await w.disconnect();
    }
  });

  for (const board of ['wraith', 'redragon'] as const) {
    it('configures ' + boards[board].name, async () => {
      const sim = new M484Simulator(board);
      const d = await open(sim);
      try {
        expect((await d.getDeviceInfo()).model).toBe(boards[board].name);
        expect(d.getLayout().keys).toHaveLength(81);
        expect(d.getCapabilities().actuation.confidence).toBe(Evidence.INFERRED);
        expect(d.getCapabilities().actuation.safety).toBe(SafetyLevel.SAFE_PERSISTENT);
        const { fromStep } = travelScale(d.travelMm);
        const a = {
          actuationPoint: fromStep(10),
          rtDown: fromStep(1),
          rtUp: fromStep(2),
          continuous: false,
          linked: false,
        };
        await d.setActuations({ 46: a });
        expect((await d.getActuations())[46]).toEqual(a);
        expect(
          sim.device.traffic.some(
            (t) =>
              t.data.join() ===
              [
                33,
                0,
                0,
                0,
                24,
                13,
                0,
                0,
                4,
                ...Array(19).fill(0),
                10,
                10,
                1,
                2,
                ...Array(31).fill(0),
              ].join(),
          ),
        ).toBe(true);
        await d.setActuations({ 46: { ...a, linked: true, rtDown: a.rtUp } });
        expect(sim.slots.get(46)?.[0]).toBe(12);
        await d.setActuations({
          46: {
            actuationPoint: a.actuationPoint,
            rtDown: a.rtDown,
            rtUp: a.rtUp,
            continuous: false,
          },
        });
        expect(sim.slots.get(46)?.slice(0, 5)).toEqual([13, 10, 10, 1, 2]);
        await d.setActuations({ 46: { ...a, linked: true, rtDown: a.rtUp } });
        await d.setActuations({ 46: { ...a, rtDown: 0, rtUp: 0 } });
        expect(sim.slots.get(46)?.slice(0, 5)).toEqual([0, 10, 10, 2, 2]);
        await expect(d.setActuations({ 1: a })).rejects.toThrow();
        await expect(d.setActuations({ 46: { ...a, linked: true } })).rejects.toThrow();
        await d.setSystemSettings({ pollingRateHz: 4000, keyResponseTime: 7 });
        expect(await d.getSystemSettings()).toEqual({ pollingRateHz: 4000, keyResponseTime: 7 });
        await expect(d.setPollingRate(500)).rejects.toThrow();
        sim.light[8] = 87;
        for (const e of d.getRgbEffects().effects) {
          await d.setRgbConfig({ ...(await d.getRgbConfig()), effect: e.id, brightness: 2 });
          expect((await d.getRgbConfig()).effect).toBe(e.id);
          expect(sim.light[8]).toBe(87);
        }
        sim.frozen.add(33);
        await expect(d.setPollingRate(2000)).rejects.toThrow(ReadbackMismatchError);
      } finally {
        await d.disconnect();
      }
    });

    it('uploads a complete host image for ' + board, async () => {
      const sim = new M484Simulator(board);
      const d = await open(sim);
      try {
        const caps = d.getCapabilities();
        for (const cap of [caps.keymap, caps.fnLayer, caps.macros, caps.advancedKeys, caps.dks]) {
          expect(cap).toMatchObject({
            read: 'mirror',
            write: true,
            confidence: Evidence.INFERRED,
            safety: SafetyLevel.HIGH_RISK,
            includeInBackup: false,
          });
        }
        await d.setMacros([
          {
            index: 0,
            events: [
              { type: 'key', usage: 4, down: true },
              { type: 'delay', ms: 300 },
              { type: 'key', usage: 4, down: false },
            ],
          },
        ]);
        await d.setKeymap({
          layer: 'base',
          provenance: 'mirror',
          slots: {
            74: { kind: 'macro', index: 0, mode: 'once', repeat: 1 },
            75: { kind: 'tap-hold', tap: 4, hold: 225, ms: 200 },
            76: { kind: 'key-toggle', usage: 225 },
            46: {
              kind: 'dynamic',
              depths: [0.1 + 0.2, 3, 3, 1],
              keys: [{ usage: 30, stages: ['tap', 'none', 'none', 'none'] }],
            },
          },
        });
        sim.mask[2] = 1;
        await expect(
          d.setFnLayer({ layer: 'fn', provenance: 'mirror', slots: { 2: { kind: 'disabled' } } }),
        ).rejects.toThrow();
        await d.setFnLayer({
          layer: 'fn',
          provenance: 'mirror',
          slots: { 74: { kind: 'keyboard', usage: 29, modifiers: 0 } },
        });
        expect((await d.getFnLayer()).provenance).toBe('mirror');
        expect((await d.getMacros())[0]?.events).toHaveLength(3);
        expect(sim.pages.size).toBe(110);
        expect([...sim.pages.get('24/2/5')!.slice(16, 20)]).toEqual([0, 29, 0, 0]);
        expect([...sim.pages.get('25/0/0')!.slice(0, 16)]).toEqual([
          0, 0, 0, 8, 0, 1, 0, 0, 4, 16, 1, 44, 4, 0, 0, 0,
        ]);
        expect([0, 1, 2].map((i) => sim.pages.get('34/' + i + '/0')![0])).toEqual([1, 2, 3]);
        expect(sim.pages.get('34/0/0')![1]).toBe(3);
        const page = sim.pages.get('24/0/1')!;
        expect(page[5]).toBe(board === 'wraith' ? 76 : 0);
        expect(page.slice(8, 32).some(Boolean)).toBe(board === 'redragon');
        sim.silent.add(25);
        await expect(d.setKeymap(await d.getKeymap())).rejects.toThrow();
        expect(sim.device.traffic.at(-1)?.data[0]).toBe(25);
        expect(d.getCapabilities().keymap.write).toBe(false);
      } finally {
        await d.disconnect();
      }
    });
  }
});
