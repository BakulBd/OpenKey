import { beforeAll, describe, expect, it } from 'vitest';
import type { KeyAction } from '@openkey/core';
import { Evidence, MemoryStateStore, PacketLog, writeDecision } from '@openkey/core';
import { createDefaultRegistry, openDriver, royuan } from '@openkey/protocols';
import { noSleep } from '../helpers.js';

const { RoyuanSimulator, packet, isAnswer, speedToWire, speedFromWire } = royuan;

async function connect(sim: InstanceType<typeof RoyuanSimulator>) {
  const registry = createDefaultRegistry();
  const group = sim.device.group();
  const detection = await registry.detect(group, { level: 'handshake', consent: ['royuan'] });
  const kb = await openDriver(group, detection, {
    registry,
    log: new PacketLog(),
    store: new MemoryStateStore(),
    cmdDelayMs: 0,
    sleep: noSleep,
  });
  return { driver: kb.driver as InstanceType<typeof royuan.RoyuanDriver>, detection };
}

describe('ROYUAN packets', () => {
  it('puts the Bit7 and Bit8 checksums where the firmware checks them', () => {
    expect(packet([0x8f])[7]).toBe(0xff - 0x8f);
    const p = packet([0x07, 1, 2, 3, 0x07, 10, 20, 30], 'bit8');
    expect(p[8]).toBe(0xff - ((0x07 + 1 + 2 + 3 + 0x07 + 10 + 20 + 30) & 0xff));
  });

  it('refuses reset, erase and boot opcodes', () => {
    for (const op of royuan.FORBIDDEN) expect(() => packet([op])).toThrow(/never sends/);
  });

  it('does not take an echo of the request as an answer', () => {
    const req = packet([0x8f]);
    expect(isAnswer(req.slice(), req)).toBe(false);
    const r = req.slice();
    r[1] = 5;
    expect(isAnswer(r, req)).toBe(true);
  });

  it('maps speed per command set', () => {
    expect([0, 4].map((h) => speedToWire(h, 'yc500'))).toEqual([5, 1]);
    expect([0, 4].map((h) => speedToWire(h, 'gen2'))).toEqual([4, 0]);
    expect(speedFromWire(speedToWire(2, 'yc500'), 'yc500')).toBe(2);
  });
});

describe('ROYUAN driver (simulator)', () => {
  it('asks before identifying and sends nothing until allowed', async () => {
    const sim = new RoyuanSimulator();
    const r = await createDefaultRegistry().detect(sim.device.group(), { level: 'handshake' });
    expect(r.candidates.find((c) => c.protocol.id === 'royuan')!.consent).toMatchObject({
      required: true,
    });
    expect(sim.sent).toEqual([]);
  });

  it.each(['yc500', 'gen2'] as const)(
    'identifies a %s board, reads and writes lighting with read-back',
    async (family) => {
      const sim = new RoyuanSimulator(family, 3056);
      const { driver, detection } = await connect(sim);
      expect(detection.selected).toMatchObject({
        protocolId: 'royuan',
        identification: 'identified',
      });
      expect(driver.deviceId).toBe(3056);
      expect(driver.family).toBe(family);
      const cfg = await driver.getRgbConfig();
      expect(cfg.effect).toBe(4);
      await driver.setRgbConfig({
        ...cfg,
        effect: 2,
        brightness: 3,
        speed: 4,
        colorful: true,
        color: { r: 255, g: 255, b: 255 },
      });
      expect(sim.led).toEqual([2, speedToWire(4, family), 3, 0x08, 0xfa, 0xfa, 0xfa]);
      expect(
        sim.sent.every((op) => [0x8f, 0x80, 0x84, 0x85, 0x87, 0x07, 0x89, 0x8a, 0xe5].includes(op)),
      ).toBe(true);
    },
  );

  it('never sends a mode outside the safe list', async () => {
    const { driver } = await connect(new RoyuanSimulator());
    const cfg = await driver.getRgbConfig();
    await expect(driver.setRgbConfig({ ...cfg, effect: 13 })).rejects.toThrow(/not offered/);
    await expect(driver.setRgbConfig({ ...cfg, effect: 32 })).rejects.toThrow(/not offered/);
  });

  it('keeps writes experimental, and offers no macros for a board the app does not list', async () => {
    const { driver } = await connect(new RoyuanSimulator());
    const c = driver.getCapabilities();
    expect(c.rgb.confidence).toBe(Evidence.INFERRED);
    expect(writeDecision(c.rgb, { simulated: false, experimentalEnabled: false }).kind).toBe(
      'experimental',
    );
    expect(writeDecision(c.keymap, { simulated: false, experimentalEnabled: false }).kind).toBe(
      'experimental',
    );
    expect(c.macros.write).toBe(false);
  });
});

describe('ROYUAN key maps (simulator)', () => {
  it('labels slots by what the base layer types and reads both layers on yc500', async () => {
    const { driver } = await connect(new RoyuanSimulator('yc500'));
    expect(driver.profile).toBe(1);
    const layout = driver.getLayout();
    expect(layout.keys).toHaveLength(31);
    expect(layout.keys[0]).toMatchObject({ slot: 0, label: 'A' });
    const base = await driver.getKeymap('base');
    expect(base.slots[30]).toEqual({ kind: 'consumer', usage: 0xe9 });
    expect((await driver.getKeymap('fn')).slots[0]).toEqual({ kind: 'default' });
    expect(driver.getLayerIds()).toEqual(['base', 'fn']);
  });

  it('writes only the changed key on yc500 and reads it back', async () => {
    const sim = new RoyuanSimulator('yc500');
    const { driver } = await connect(sim);
    const base = await driver.getKeymap('base');
    sim.sent.length = 0;
    await driver.setKeymap({
      ...base,
      slots: { ...base.slots, 2: { kind: 'keyboard', usage: 0x68, modifiers: 0 } },
    });
    expect(sim.sent.filter((op) => op === 0x13)).toHaveLength(1);
    expect(Array.from(sim.base.subarray(8, 12))).toEqual([0, 0, 0x68, 0]);
  });

  it('reports firmware that ignores single-key writes instead of claiming success', async () => {
    const sim = new RoyuanSimulator('yc500');
    sim.dropSlotWrites = true;
    const { driver } = await connect(sim);
    const base = await driver.getKeymap('base');
    await expect(
      driver.setKeymap({
        ...base,
        slots: { ...base.slots, 2: { kind: 'keyboard', usage: 0x68, modifiers: 0 } },
      }),
    ).rejects.toThrow(/did not keep 1 key/);
  });

  it('writes a gen2 layer as RK’s web driver does: nine packets, the last flagged, then a read-back', async () => {
    const sim = new RoyuanSimulator('gen2');
    const { driver } = await connect(sim);
    expect(driver.getCapabilities().keymap.write).toBe(true);
    expect(driver.getLayerIds()).toEqual(['base']);
    await driver.setKeymap({
      layer: 'base',
      slots: {
        0: { kind: 'keyboard', usage: 0x1d, modifiers: 0x01 },
        1: { kind: 'consumer', usage: 0xe9 },
      },
      provenance: 'device',
    });
    expect(sim.gen2Writes).toHaveLength(9);
    const first = sim.gen2Writes[0]!;
    expect([...first.subarray(0, 7)]).toEqual([0x0a, 1, 0xff, 0, 56, 0, 0]);
    expect(first[7]).toBe(0xff - (first.subarray(0, 7).reduce((x, y) => x + y, 0) & 0xff));
    expect([...first.subarray(8, 16)]).toEqual([0, 0, 0xe0, 0x1d, 0x03, 0, 0xe9, 0]);
    const last = sim.gen2Writes[8]!;
    expect([last[3], last[4], last[5]]).toEqual([8, 504 - 8 * 56, 1]);
    // Unchanged slots are written back as read.
    expect([...last.subarray(8, 12)]).toEqual([...sim.base.subarray(448, 452)]);
    expect((await driver.getKeymap('base')).slots[0]).toEqual({
      kind: 'keyboard',
      usage: 0x1d,
      modifiers: 0x01,
    });
  });

  it('reports a gen2 keyboard that did not keep the layer', async () => {
    const sim = new RoyuanSimulator('gen2');
    sim.dropSlotWrites = true;
    const { driver } = await connect(sim);
    await expect(
      driver.setKeymap({
        layer: 'base',
        slots: { 2: { kind: 'keyboard', usage: 0x05, modifiers: 0 } },
        provenance: 'device',
      }),
    ).rejects.toSatisfy((e) => e instanceof Error && /did not keep/.test(e.message));
  });

  it('keeps unknown slot encodings byte-for-byte', () => {
    expect(royuan.decodeSlot([0x0d, 9, 9, 0], false)).toEqual({
      kind: 'raw',
      bytes: [0x0d, 9, 9, 0],
      label: 'Keyboard function',
    });
    expect(royuan.encodeSlot({ kind: 'raw', bytes: [9, 7, 2, 0] }, false)).toEqual([9, 7, 2, 0]);
  });

  it.each<[KeyAction, number[]]>([
    [{ kind: 'keyboard', usage: 0x04, modifiers: 0 }, [0, 0, 0x04, 0]],
    [{ kind: 'keyboard', usage: 0xe4, modifiers: 0 }, [0, 0, 0xe4, 0]],
    [{ kind: 'keyboard', usage: 0x1d, modifiers: 0x01 }, [0, 0, 0xe0, 0x1d]],
    [{ kind: 'keyboard', usage: 0x04, modifiers: 0x05 }, [0, 0xe0, 0xe2, 0x04]],
    [{ kind: 'consumer', usage: 0x192 }, [3, 0, 0x92, 0x01]],
    [{ kind: 'system', usage: 0x82 }, [2, 0x82, 0, 0]],
    [{ kind: 'mouse', action: 'back' }, [1, 0, 0xf3, 0]],
    [{ kind: 'mouse', action: 'wheel-down' }, [1, 0, 0xf5, 0xff]],
    [{ kind: 'macro', index: 3, mode: 'while-held', repeat: 1 }, [9, 2, 3, 0]],
    [{ kind: 'macro', index: 3, mode: 'once', repeat: 1 }, [9, 0, 3, 0]],
  ])('writes %o as the app does and reads it back', (action, bytes) => {
    expect(royuan.encodeSlot(action, false)).toEqual(bytes);
    expect(royuan.decodeSlot(bytes, false)).toEqual(action);
  });

  it('refuses what a key cannot hold', () => {
    const combo = (modifiers: number, usage = 4) =>
      royuan.encodeSlot({ kind: 'keyboard', usage, modifiers }, false);
    expect(() => combo(0x07)).toThrow(/one or two modifiers/);
    expect(() => combo(0x01, 0)).toThrow(/one or two modifiers/);
    expect(() => combo(0x30)).toThrow(/left side/);
    expect(() => royuan.encodeSlot({ kind: 'disabled' }, true)).toThrow(/falls through/);
  });
});

describe('ROYUAN macros', () => {
  const macro = {
    index: 4,
    events: [
      { type: 'key', usage: 0x04, down: true },
      { type: 'delay', ms: 30 },
      { type: 'key', usage: 0x04, down: false },
      { type: 'delay', ms: 500 },
      { type: 'mouse', button: 'left', down: true },
      { type: 'delay', ms: 10 },
      { type: 'mouse', button: 'left', down: false },
      { type: 'delay', ms: 10 },
    ],
  } satisfies Parameters<typeof royuan.encodeMacro>[0];

  it('keeps short waits in the event and long ones after it', () => {
    const bytes = royuan.encodeMacro(macro, 2);
    expect([...bytes]).toEqual([
      2,
      0,
      0x04,
      0x80 | 30,
      0x04,
      0,
      0xf4,
      0x01,
      0xf0,
      0x80 | 10,
      0xf0,
      10,
      0,
      0,
      0,
      0,
    ]);
    const full = new Uint8Array(royuan.MACRO_BYTES);
    full.set(bytes);
    expect(royuan.decodeMacro(full, 4)).toEqual({ macro, runs: 2, complete: true });
  });

  it('takes an empty or never written record as no macro', () => {
    expect(royuan.decodeMacro(new Uint8Array(256), 0)).toBeNull();
    expect(royuan.decodeMacro(new Uint8Array(256).fill(0xff), 0)).toBeNull();
  });

  it('refuses a macro that does not fit', () => {
    const events = Array.from({ length: 200 }, (_, i) => ({
      type: 'key' as const,
      usage: 4,
      down: i % 2 === 0,
    }));
    expect(() => royuan.encodeMacro({ index: 0, events })).toThrow(/has room for/);
  });
});

describe('the boards of ROYUAN’s app', () => {
  let boards: royuan.RoyuanModel[];
  beforeAll(async () => {
    boards = await royuan.allRoyuanBoards();
  });

  it('have one entry per device number and one key per slot', () => {
    expect(boards.length).toBeGreaterThan(1200);
    expect(new Set(boards.map((b) => b.id)).size).toBe(boards.length);
    const wrong = boards.filter((b) => {
      const slots = b.keys.map(([slot]) => slot).filter((slot) => slot >= 0);
      return new Set(slots).size !== slots.length || slots.some((slot) => slot >= 126);
    });
    expect(wrong.map((b) => b.name)).toEqual([]);
  });

  it('have distances, effects and times a keyboard can take', () => {
    // Collected first: one `expect` for each of 80,000 numbers takes seconds on a busy machine.
    const wrong: string[] = [];
    const check = (b: royuan.RoyuanModel, what: string, ok: boolean) => {
      if (!ok) wrong.push(`${b.name}: ${what}`);
    };
    for (const b of boards) {
      if (b.travel) {
        const [max, step, rtMin, rtMax] = b.travel;
        check(b, `travel ${max}`, max > 1 && max <= 4);
        check(b, `step ${step}`, step >= (b.gen2 ? 0.01 : 0.1));
        check(b, `Rapid Trigger from ${rtMin} to ${rtMax}`, rtMin < rtMax);
      }
      for (const [mode, , brightness] of b.effects) {
        // 20, 21, 22 and 25 are fed by a program on the computer.
        check(b, `effect ${mode}`, mode > 0 && mode <= 24 && ![20, 21, 22, 25].includes(mode));
        check(b, `brightness ${brightness}`, brightness > 0);
      }
      check(b, `debounce ${b.debounce}`, (b.debounce ?? 1) > 0);
    }
    expect(wrong).toEqual([]);
  });

  /** The first listed board with these features, on a simulator. */
  const open = async (want: (b: royuan.RoyuanModel) => unknown) => {
    const board = boards.find((b) => want(b))!;
    const sim = RoyuanSimulator.of(board);
    const { driver } = await connect(sim);
    sim.writes.length = 0;
    return { board, sim, driver };
  };
  const plain = (b: royuan.RoyuanModel) =>
    !b.ownKeys && b.fn.size > 0 && b.effects.some(([id]) => id === 13);

  it.each([
    ['yc500', (b: royuan.RoyuanModel) => plain(b) && !b.gen2],
    ['gen2', (b: royuan.RoyuanModel) => plain(b) && b.gen2],
  ] as const)('gives a %s board its name, drawing and factory layers', async (family, want) => {
    const { board, driver } = await open(want);
    expect(driver.family).toBe(family);
    expect((await driver.getDeviceInfo()).model).toBe(royuan.royuanName(board));
    expect(driver.getLayout().keys).toHaveLength(board.keys.length);
    const base = await driver.getKeymap('base');
    expect(new Set(Object.values(base.slots).map((a) => a.kind))).toEqual(new Set(['default']));
    const fn = await driver.getKeymap('fn');
    const [slot] = [...board.fn].find(([s, code]) => fn.slots[s] && code)!;
    expect(fn.slots[slot]).toEqual({ kind: 'default' });
    expect(fn.factory?.[slot]).toBeDefined();
    const c = driver.getCapabilities();
    for (const f of ['rgb', 'keymap', 'fnLayer', 'macros', 'perKeyRgb'] as const)
      expect(writeDecision(c[f], { simulated: false, experimentalEnabled: false }).kind, f).toBe(
        'experimental',
      );
  });

  it('writes an Fn key to the layer itself, not to the profile’s number', async () => {
    const key: KeyAction = { kind: 'consumer', usage: 0xe9 };
    const slot = (b: royuan.RoyuanModel) =>
      [...b.base.keys()].find((s) => !royuan.isFnCode(b.base.get(s)!) && !b.fn.get(s))!;
    const yc = await open((b) => plain(b) && !b.gen2 && b.fnLayers === 2);
    expect(yc.driver.profile).toBe(1);
    expect(yc.driver.getLayerIds()).toEqual(['base', 'fn', 'layer2']);
    const a = slot(yc.board);
    await yc.driver.setKeymap({ layer: 'layer2', slots: { [a]: key }, provenance: 'device' });
    expect(yc.sim.writes.map((w) => [...w.subarray(0, 3)])).toEqual([[0x15, 1, a]]);
    expect([...yc.sim.fnLayer(0, 1).subarray(a * 4, a * 4 + 4)]).toEqual([3, 0, 0xe9, 0]);

    const gen2 = await open((b) => plain(b) && b.gen2 && b.fnMac.size && b.fnLayers === 1);
    expect(gen2.driver.getLayerIds()).toEqual(['base', 'fn', 'layer2']);
    expect(gen2.driver.getLayerLabel('layer2')).toMatch(/Mac/);
    const g = [...gen2.board.base.keys()].find(
      (s) => !royuan.isFnCode(gen2.board.base.get(s)!) && !gen2.board.fnMac.get(s),
    )!;
    await gen2.driver.setKeymap({ layer: 'layer2', slots: { [g]: key }, provenance: 'device' });
    expect(gen2.sim.writes).toHaveLength(9);
    expect([...gen2.sim.writes[8]!.subarray(0, 7)]).toEqual([0x10, 1, 0, 0xff, 8, 56, 1]);
    expect([...gen2.sim.fnLayer(1, 0).subarray(g * 4, g * 4 + 4)]).toEqual([3, 0, 0xe9, 0]);
  });

  it('puts a key back to what it did from the factory, and never replaces Fn', async () => {
    const { board, sim, driver } = await open((b) => plain(b) && !b.gen2);
    const slot = [...board.fn.keys()].find((s) =>
      driver.getLayout().keys.some((k) => k.slot === s),
    )!;
    const factory = [...sim.fn.subarray(slot * 4, slot * 4 + 4)];
    const set = (action: KeyAction) =>
      driver.setKeymap({ layer: 'fn', slots: { [slot]: action }, provenance: 'device' });
    await set({ kind: 'keyboard', usage: 0x04, modifiers: 0 });
    expect((await driver.getKeymap('fn')).slots[slot]).toMatchObject({ usage: 0x04 });
    await set({ kind: 'default' });
    expect([...sim.fn.subarray(slot * 4, slot * 4 + 4)]).toEqual(factory);
    const fnKey = [...board.base].find(([, code]) => royuan.isFnCode(code))![0];
    await expect(
      driver.setKeymap({
        layer: 'base',
        slots: { [fnKey]: { kind: 'keyboard', usage: 4, modifiers: 0 } },
        provenance: 'device',
      }),
    ).rejects.toThrow(/Fn keys are not changed/);
  });

  it.each([
    ['yc500', 0x16],
    ['gen2', 0x0b],
  ] as const)('writes, repeats and removes macros on %s', async (family, opcode) => {
    const { board, sim, driver } = await open((b) => plain(b) && !!b.gen2 === (family === 'gen2'));
    const macro = {
      index: 2,
      name: 'Hello',
      events: Array.from({ length: 40 }, (_, i) => [
        { type: 'key' as const, usage: 4 + (i >> 1), down: i % 2 === 0 },
        { type: 'delay' as const, ms: 20 },
      ]).flat(),
    };
    await driver.setMacros([macro]);
    expect(sim.writes.map((w) => [...w.subarray(0, 5)])).toEqual([
      [opcode, 2, 0, 56, 0],
      [opcode, 2, 1, 56, 1],
    ]);
    expect(await driver.getMacros()).toEqual([macro]);
    sim.writes.length = 0;
    await driver.setMacros([macro]);
    expect(sim.writes).toHaveLength(0);

    // The keyboard keeps the repeat count with the macro.
    const [a, b] = [...board.base].filter(([, code]) => !royuan.isFnCode(code)).map(([s]) => s);
    const repeat: KeyAction = { kind: 'macro', index: 2, mode: 'repeat', repeat: 3 };
    await driver.setKeymap({ layer: 'base', slots: { [a!]: repeat }, provenance: 'device' });
    expect(sim.macros.get(2)![0]).toBe(3);
    expect((await driver.getKeymap('base')).slots[a!]).toEqual(repeat);
    await expect(
      driver.setKeymap({
        layer: 'base',
        slots: { [a!]: repeat, [b!]: { ...repeat, mode: 'once', repeat: 1 } },
        provenance: 'device',
      }),
    ).rejects.toThrow(/different repeat counts/);

    await driver.setMacros([]);
    expect(await driver.getMacros()).toEqual([]);
  });

  it.each([
    ['yc500', [0x0c, 0, 0x80, 0x01, 6]],
    ['gen2', [0x0c, 0, 0xff, 6, 42, 1]],
  ] as const)('writes per-key colours on %s and shows them', async (family, last) => {
    const { sim, driver } = await open((b) => plain(b) && !!b.gen2 === (family === 'gen2'));
    const colors = await driver.getPerKeyRgb();
    const first = Number(Object.keys(colors)[0]);
    await driver.setPerKeyRgb({ [first]: { r: 1, g: 2, b: 3 } });
    expect(sim.writes).toHaveLength(7);
    expect([...sim.writes[6]!.subarray(0, last.length)]).toEqual(last);
    expect([...sim.picture.subarray(first * 3, first * 3 + 3)]).toEqual([1, 2, 3]);
    expect(sim.led[0]).toBe(13);
    expect((await driver.getPerKeyRgb())[first]).toEqual({ r: 1, g: 2, b: 3 });
  });

  it('uses the board’s own effects, colour flags and speed range', async () => {
    const swapped = await open((b) => b.flags?.[0] === 8);
    const cfg = await swapped.driver.getRgbConfig();
    await swapped.driver.setRgbConfig({ ...cfg, effect: 1, colorful: false });
    expect(swapped.sim.led[3]! & 0x0f).toBe(8);

    const { board, sim, driver } = await open((b) => !b.gen2 && b.effects.some((e) => e[4]));
    const { effects, speed } = driver.getRgbEffects();
    expect(effects.map((e) => e.id)).toEqual([0, ...board.effects.map((e) => e[0])]);
    const wave = effects.find((e) => e.id === 4)!;
    const direction = wave.controls.direction.at(-1)!;
    await driver.setRgbConfig({
      ...(await driver.getRgbConfig()),
      effect: 4,
      speed: speed.max,
      direction,
    });
    expect(sim.led[1]).toBe(4 - speed.max);
    expect((await driver.getRgbConfig()).direction).toBe(direction);
    await driver.setRgbConfig({ ...(await driver.getRgbConfig()), effect: 0 });
    expect(sim.led[0]).toBe(0);
  });

  it.each(['yc500', 'gen2'] as const)('sets sleep and debounce times on %s', async (family) => {
    const { sim, driver } = await open(
      (b) => b.sleep && b.debounce && !!b.gen2 === (family === 'gen2'),
    );
    expect(await driver.getSystemSettings()).toEqual({ sleepTime: 1800, keyResponseTime: 5 });
    await driver.setSystemSettings({ sleepTime: 1200, keyResponseTime: 3 });
    // The lights went off after 10 minutes already.
    expect(sim.sleep).toEqual([600, 600, 1200, 1200]);
    expect(sim.debounce).toBe(3);
    await expect(driver.setSystemSettings({ sleepTime: 7 })).rejects.toThrow(/not a sleep time/);
    await expect(driver.setSystemSettings({ keyResponseTime: 200 })).rejects.toThrow(/debounce/);
  });

  it('leaves alone what the app writes with other commands', async () => {
    const keys = await open((b) => b.ownKeys);
    const c = keys.driver.getCapabilities();
    expect([c.keymap.write, c.macros.write, c.perKeyRgb.write]).toEqual([false, false, false]);
    await expect(keys.driver.getKeymap('base')).rejects.toThrow(/other key commands/);
    const travel = await open((b) => b.travelCode);
    expect(travel.driver.getCapabilities().actuation.write).toBe(false);
    await expect(travel.driver.getActuations()).rejects.toThrow();
  });
});

describe('ROYUAN magnetic switches', () => {
  const u16 = (a: Uint8Array, i: number) => a[i * 2]! | (a[i * 2 + 1]! << 8);
  const { MagParam } = royuan;

  it('writes gen2 distances in hundredths of a millimetre, on an unlisted board too', async () => {
    const sim = new RoyuanSimulator(
      'gen2',
      0xfffff,
      { vendorId: 0x3151, productId: 0x502f, productName: 'New magnetic board' },
      true,
    );
    const { driver } = await connect(sim);
    const caps = driver.getCapabilities();
    expect([caps.actuation.write, caps.rapidTrigger.write]).toEqual([true, true]);
    const before = await driver.getActuations();
    // 1.8 mm of the 4 mm that 255 stands for.
    expect(before[0]).toMatchObject({ actuationPoint: Math.round((1.8 / 4) * 255), rtDown: 0 });
    // This key has a dynamic keystroke: bit 7 is added to it.
    sim.mag.get(MagParam.KEY_MODE)![0] = 2;
    const mm = (v: number) => Math.round((v / 4) * 255);
    sim.writes.length = 0;
    await driver.setActuations({
      0: { actuationPoint: mm(0.5), rtDown: mm(0.2), rtUp: mm(0.4), continuous: false },
    });
    expect(u16(sim.mag.get(MagParam.ACTUATION)!, 0)).toBe(50);
    expect(u16(sim.mag.get(MagParam.RELEASE)!, 0)).toBe(50);
    expect(u16(sim.mag.get(MagParam.RT_PRESS)!, 0)).toBe(20);
    expect(u16(sim.mag.get(MagParam.RT_RELEASE)!, 0)).toBe(40);
    expect(sim.mag.get(MagParam.KEY_MODE)![0]).toBe(0x82);
    expect(u16(sim.mag.get(MagParam.ACTUATION)!, 1)).toBe(180);
    // One packet per array, the last one flagged.
    expect(sim.writes.map((w) => [...w.subarray(0, 5)])).toEqual(
      [0, 1, 2, 3, 7].map((param) => [0x65, param, 1, 0, param === 7 ? 1 : 0]),
    );
    expect((await driver.getActuations())[0]).toEqual({
      actuationPoint: mm(0.5),
      rtDown: mm(0.2),
      rtUp: mm(0.4),
      continuous: false,
    });
  });

  it('writes yc500 distances in tenths counted from 0.1 mm, and stays in the board’s range', async () => {
    const board = (await royuan.allRoyuanBoards()).find((b) => b.travel && !b.gen2)!;
    const sim = RoyuanSimulator.of(board);
    const { driver } = await connect(sim);
    expect(driver.travelMm).toMatchObject({ max: 3.7, step: 0.1, rtMax: 2.5 });
    await driver.setActuations({
      0: { actuationPoint: 32, rtDown: 1, rtUp: 255, continuous: false },
      60: { actuationPoint: 255, rtDown: 0, rtUp: 0, continuous: false },
    });
    // 0.5 mm; Rapid Trigger 0.2 to 2.5 mm; at most 3.7 mm.
    expect(sim.mag.get(MagParam.ACTUATION)![0]).toBe(4);
    expect(sim.mag.get(MagParam.RT_PRESS)![0]).toBe(2);
    expect(sim.mag.get(MagParam.RT_RELEASE)![0]).toBe(25);
    expect(sim.mag.get(MagParam.ACTUATION)![60]).toBe(36);
    expect(sim.mag.get(MagParam.ACTUATION)![1]).toBe(17);
  });

  it('keeps an exact distance the editor can only show rounded', async () => {
    const sim = new RoyuanSimulator('gen2', 0xfffff, undefined, true);
    sim.mag.get(MagParam.ACTUATION)!.set([125, 0], 0);
    const { driver } = await connect(sim);
    const [first] = await driver.getActuations();
    await driver.setActuations({ 0: { ...first!, rtDown: 32, rtUp: 32 } });
    expect(u16(sim.mag.get(MagParam.ACTUATION)!, 0)).toBe(125);
  });

  it('keeps actuation off on boards without magnetic switches', async () => {
    for (const family of ['yc500', 'gen2'] as const) {
      const { driver } = await connect(new RoyuanSimulator(family, 3056));
      const caps = driver.getCapabilities();
      expect(caps.actuation.write).toBe(false);
      expect(caps.rapidTrigger.write).toBe(false);
    }
  });
});
