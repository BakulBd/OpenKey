import { describe, expect, it } from 'vitest';
import {
  Evidence,
  guardWrites,
  MemoryStateStore,
  ProtocolError,
  ReadbackMismatchError,
  TimeoutError,
  travelScale,
  withGaps,
} from '@openkey/core';
import type { KeyAction, LayerId, LightZoneChange, Macro } from '@openkey/core';
import { connectKeyboard, createDefaultRegistry, xsyd } from '@openkey/protocols';
import { noSleep } from '../helpers.js';

const { COLS, EFFECT_OFF, Op, XSYD_IDS, XsydSession, XsydSimulator, bitStages, stageBits } = xsyd;
type Sim = InstanceType<typeof XsydSimulator>;

async function open(sim: Sim = new XsydSimulator()) {
  const res = await connectKeyboard(sim.device.group(), {
    registry: createDefaultRegistry(),
    level: 'handshake',
    store: new MemoryStateStore(),
    cmdDelayMs: 0,
    sleep: noSleep,
  });
  const driver = res.driver as xsyd.XsydDriver;
  const slot = (usage: number) => driver.getLayout().keys.find((k) => k.usage === usage)!.slot;
  const set = (key: number, action: KeyAction, layer: LayerId = 'base') =>
    driver.setKeymap({ layer, slots: { [key]: action }, provenance: 'device' });
  const get = async (key: number, layer: LayerId = 'base') =>
    (await driver.getKeymap(layer)).slots[key];
  return { sim, driver, res, slot, set, get };
}
const [A, B, C, D, S, W, SPACE] = [0x04, 0x05, 0x06, 0x07, 0x16, 0x1a, 0x2c];
const WRITES = [
  Op.SAVE,
  Op.SET_KEY,
  Op.SET_SWITCH,
  Op.SET_LIGHT,
  Op.SET_KEY_COLORS,
  Op.SET_RECORD,
  Op.SET_MACRO,
  Op.SET_STEPS,
] as number[];
/** Commands that change something, sent since `from`. */
const writes = (sim: Sim, from = 0) => sim.commands.slice(from).filter((c) => WRITES.includes(c));
const sent = (sim: Sim, op: number) =>
  sim.device.traffic
    .filter((t) => t.op === 'output' && t.data[0] === op >> 8 && t.data[1] === (op & 0xff))
    .map((t) => [...t.data]);

describe('AJAZZ AK680 V3 and other XSYD Hub keyboards', () => {
  it('is found by its USB number, and its serial number stays private (issue #32)', async () => {
    const { driver, res } = await open();
    expect(res.detection.selected?.protocolId).toBe('xsyd');
    const info = await driver.getDeviceInfo();
    expect(info.model).toBe('AJAZZ AK680 V3');
    expect(info.firmware).toMatchObject({ version: '1.0.3.9', confidence: Evidence.OBSERVED });
    const log = JSON.stringify([info, res.detection, res.log.toJSON()]);
    expect(log).not.toMatch(/SECRET|83,69,67,82,69,84|53 45 43 52 45 54|534543524554/i);
    await driver.disconnect();
  });

  it('opens other keyboards of the list by their USB name, and leaves the wuque family alone', async () => {
    const sim = new XsydSimulator({ vendorId: 0x38a6, productId: 0x28d2, productName: 'Some 65' });
    const { driver } = await open(sim);
    expect((await driver.getDeviceInfo()).model).toBe('Some 65');
    const other = await open(
      new XsydSimulator({ vendorId: 0x1ca6, productId: 0x4d01, productName: '' }, 0xff80),
    );
    expect((await other.driver.getDeviceInfo()).model).toBe('Keyboard with magnetic switches');
    for (const id of [0x1b09, 0x1b10, 0x300a, 0x300d])
      expect(XSYD_IDS.get(0x1ca6)).not.toContain(id);
    const stranger = new XsydSimulator({ vendorId: 0x1ca6, productId: 1, productName: '?' });
    expect(xsyd.xsydProtocol.match(stranger.device.group()).applicable).toBe(false);
  });

  it('stops at a keyboard that waits for firmware', async () => {
    const sim = new XsydSimulator();
    sim.running = false;
    await expect(open(sim)).rejects.toThrow(/did not confirm|none passed/);
    expect(writes(sim)).toHaveLength(0);
  });

  it('draws the keys where the keyboard says they are', async () => {
    const { driver } = await open();
    const { keys, width, height } = driver.getLayout();
    expect(keys).toHaveLength(68);
    expect(new Set(keys.map((k) => k.slot)).size).toBe(68);
    expect([width, height]).toEqual([16, 5]);
    const key = (usage: number) => keys.find((k) => k.usage === usage)!;
    expect(key(0x29)).toMatchObject({ x: 0, y: 0, w: 1, label: 'Esc' });
    expect(key(SPACE)).toMatchObject({ x: 3.75, y: 4, w: 6.25 });
    expect(key(0x4f)).toMatchObject({ x: 15, y: 4 });
    expect(keys.filter((k) => k.label === 'Fn')).toHaveLength(1);
    // No two keys overlap.
    for (const a of keys)
      for (const b of keys)
        if (a !== b && a.y === b.y) expect(a.x + a.w <= b.x || b.x + b.w <= a.x).toBe(true);
  });

  it('draws tall Enter, knobs and a bare Space, and falls back to the matrix', () => {
    const shape = (row: number, col: number, size: number) => ({ row, col, size });
    const l = xsyd.xsydLayout(
      'x',
      'x',
      [shape(1, 0, 1), shape(1, 13.5, 11), shape(3, 4, 0), shape(0.75, 16, 12)],
      [0x29, 0x28, SPACE, 0],
    );
    expect(l.keys.map(({ x, y, w, h }) => [x, y, w, h])).toEqual([
      [0, 1, 1, 1],
      [13.75, 1, 1.25, 2],
      [4, 2, 5, 1],
    ]);
    expect(l.extras).toEqual([{ id: 'knob3', kind: 'knob', x: 16, y: 0.75, w: 1, h: 1 }]);
    const grid = xsyd.xsydLayout('x', 'x', null, [0, 0x29, ...Array(COLS).fill(0), 0x04]);
    expect(grid.keys.map(({ slot, x, y }) => [slot, x, y])).toEqual([
      [1, 0, 0],
      [23, 1, 1],
    ]);
  });

  it('works with firmware that knows only some of the commands', async () => {
    const sim = new XsydSimulator();
    for (const op of [
      Op.SHAPE,
      Op.FACTORY_ROW,
      Op.RECORD,
      Op.SWITCH,
      Op.POLLING,
      Op.MACRO_SPACE,
      Op.LIGHT_AREAS,
      Op.KEY_COLORS,
      Op.PROFILE,
      Op.SYSTEM,
    ])
      sim.silent.add(op);
    const { driver, set, get, slot } = await open(sim);
    const c = driver.getCapabilities();
    for (const f of [c.actuation, c.socd, c.macros, c.pollingRate, c.perKeyRgb, c.profiles])
      expect(f.read).toBe('none');
    expect(driver.getLayout().keys).toHaveLength(68);
    expect(await get(slot(A))).toEqual({ kind: 'keyboard', usage: A, modifiers: 0 });
    await set(slot(A), { kind: 'keyboard', usage: B, modifiers: 0 });
    expect(driver.getKeyActionKinds()).not.toContain('default');
    await expect(set(1, { kind: 'default' })).rejects.toThrow(ProtocolError);
  });

  it('never sends a command that is not on its list', async () => {
    const { sim } = await open();
    const s = new XsydSession(await sim.device.group().openInterface(sim.device.specs[0]!.info));
    const from = sim.commands.length;
    const refused: [op: number, args: number[]][] = [
      [0x0201, [0]],
      [0x0206, [0]],
      [0x0801, []],
      [Op.SAVE, [0]],
      [Op.SAVE, [1]],
      [Op.POLLING, [2, 7]],
      [Op.KEY_ROW, [4, 0]],
      [Op.SET_KEY, [0, 1, 1, 0x00, 0xf2]],
      [Op.SET_KEY, [0, 1, 1, 0x03, 0xf2]],
      [Op.SET_KEY, [0, 1, 1, 0x06, 0xf4]],
      [Op.SET_SWITCH, [1, 1, ...Array<number>(16).fill(0), 1, ...Array<number>(6).fill(0)]],
      [Op.SET_LIGHT, [0, 2, 1, 2, 3]],
      [Op.KEY, [0, 6, 0]],
    ];
    for (const [op, args] of refused) await expect(s.request(op, args)).rejects.toThrow(/never/);
    expect(sim.commands).toHaveLength(from);
  });

  it('gives up on a silent command and takes no answer meant for another key', async () => {
    const { sim } = await open();
    sim.silent.add(Op.SWITCH);
    sim.sayUnknown = false;
    const s = new XsydSession(await sim.device.group().openInterface(sim.device.specs[0]!.info), {
      timeoutMs: 20,
    });
    await expect(s.request(Op.SWITCH, [1, 1])).rejects.toThrow(TimeoutError);
    expect((await s.request(Op.KEY, [0, 1, 1]))[5]).toBe(0x1e);
  });
});

describe('XSYD keys', () => {
  it('reads an untouched keyboard as factory keys on every layer', async () => {
    const { driver, slot } = await open();
    for (const layer of driver.getLayerIds()) {
      const { slots, factory } = await driver.getKeymap(layer);
      expect(Object.values(slots).every((a) => a.kind === 'default')).toBe(true);
      if (layer === 'fn') expect(factory![slot(0x1e)]).toMatchObject({ usage: 0x3a });
    }
  });

  it('compares with the Mac keys when the keyboard is set to Mac', async () => {
    const sim = new XsydSimulator();
    sim.mac = 1;
    sim.codes.set([226, 227], 5 * COLS + 1);
    const { driver } = await open(sim);
    const { slots } = await driver.getKeymap();
    expect(Object.values(slots).every((a) => a.kind === 'default')).toBe(true);
  });

  it('writes every kind of key and reads it back the same', async () => {
    const { sim, get, set, slot } = await open();
    const all: KeyAction[] = [
      { kind: 'keyboard', usage: B, modifiers: 0 },
      { kind: 'keyboard', usage: 0x29, modifiers: 3 },
      { kind: 'keyboard', usage: 0xe1, modifiers: 0 },
      { kind: 'keyboard', usage: 0, modifiers: 5 },
      { kind: 'disabled' },
      { kind: 'consumer', usage: 0xcd },
      { kind: 'consumer', usage: 0x192 },
      { kind: 'mouse', action: 'back' },
      { kind: 'mouse', action: 'wheel-down' },
      { kind: 'special', code: 0xf206, label: 'Profile 2' },
      { kind: 'tap-hold', tap: A, hold: 0xe0, ms: 200 },
      { kind: 'key-toggle', usage: W },
      {
        kind: 'dynamic',
        depths: [1.5, 3, 3, 1.5],
        keys: [
          { usage: W, stages: ['hold', 'hold', 'hold', 'none'] },
          { usage: 0xe1, stages: ['none', 'hold', 'none', 'tap'] },
        ],
      },
      { kind: 'macro', index: 2, mode: 'repeat', repeat: 5 },
      { kind: 'macro', index: 2, mode: 'toggle', repeat: 1 },
      { kind: 'macro', index: 2, mode: 'while-held', repeat: 1 },
      { kind: 'macro', index: 2, mode: 'once', repeat: 1 },
    ];
    for (const a of all) {
      await set(slot(A), a);
      expect(await get(slot(A)), a.kind).toEqual(a);
    }
    await set(slot(A), { kind: 'default' });
    expect(await get(slot(A))).toEqual({ kind: 'default' });
    // Ctrl+Shift+Esc has the code the maker's app calls "task manager".
    await set(slot(A), all[1]!);
    expect(sim.codes[slot(A)]).toBe(0x1329);
  });

  it('puts the bytes of tap or hold and dynamic keys where the app puts them', async () => {
    const { sim, set, slot } = await open();
    await set(slot(A), { kind: 'tap-hold', tap: B, hold: 0xe0, ms: 200 });
    expect(sent(sim, Op.SET_RECORD).at(-1)!.slice(0, 11)).toEqual([
      ...[6, 2, 3, 1, 3],
      ...[B, 0, 0xe0, 0, 200, 0],
    ]);
    await set(slot(A), {
      kind: 'dynamic',
      depths: [1.5, 3, 3, 1.5],
      keys: [{ usage: B, stages: ['tap', 'hold', 'none', 'tap'] }],
    });
    // The record before it is taken off first.
    expect(sent(sim, Op.SET_RECORD).at(-2)!.slice(0, 6)).toEqual([6, 2, 3, 1, 0, 0]);
    expect(sent(sim, Op.SET_RECORD).at(-1)!.slice(4, 21)).toEqual([
      ...[1, B, 0, 0, 0, 0, 0, 0, 0],
      ...[0x01 | 0x18 | 0x80, 0, 0, 0],
      ...[1500 & 255, 1500 >> 8, 3000 & 255, 3000 >> 8],
    ]);
    expect(sim.commands.filter((c) => c === Op.SAVE).length).toBe(2);
  });

  it('reads every pattern of a dynamic key back, and knows those it cannot show', () => {
    const kinds = ['none', 'tap', 'hold'] as const;
    for (const a of kinds)
      for (const b of kinds)
        for (const c of kinds)
          for (const d of ['none', 'tap'] as const)
            expect(bitStages(stageBits([a, b, c, d]))).toEqual([a, b, c, d]);
    // Half of the stretch at the bottom.
    expect(bitStages(0x08)).toBeNull();
    expect(() => stageBits(['none', 'none', 'none', 'hold'])).toThrow(ProtocolError);
  });

  it('refuses what a key cannot hold and sends nothing', async () => {
    const { sim, set, slot, driver } = await open();
    const from = sim.commands.length;
    const bad: [KeyAction, LayerId?][] = [
      [{ kind: 'keyboard', usage: 0x90, modifiers: 0 }],
      [{ kind: 'keyboard', usage: A, modifiers: 0x10 }],
      [{ kind: 'consumer', usage: 0x221 }],
      [{ kind: 'mouse', action: 'left+right' }],
      [{ kind: 'tap-hold', tap: A, hold: B, ms: 5000 }],
      [{ kind: 'tap-hold', tap: A, hold: B, ms: 200 }, 'fn'],
      [{ kind: 'macro', index: 16, mode: 'once', repeat: 1 }],
      [{ kind: 'special', code: 0xf200 }],
      [{ kind: 'raw', bytes: [0x03, 0xf2] }],
      [{ kind: 'raw', bytes: [9, 1, 2, 3] }],
      [{ kind: 'layer', layer: 1, mode: 'momentary' }],
      [
        {
          kind: 'dynamic',
          depths: [1, 2, 2.5, 1],
          keys: [{ usage: A, stages: ['tap', 'none', 'none', 'none'] }],
        },
      ],
      [
        {
          kind: 'dynamic',
          depths: [1, 9, 9, 1],
          keys: [{ usage: A, stages: ['tap', 'none', 'none', 'none'] }],
        },
      ],
    ];
    for (const [a, layer] of bad)
      await expect(set(slot(A), a, layer), JSON.stringify(a)).rejects.toThrow(ProtocolError);
    await expect(set(3, { kind: 'disabled' })).rejects.toThrow(/no key 3/);
    await expect(
      driver.setKeymap({
        layer: 'base',
        slots: {
          [slot(A)]: { kind: 'macro', index: 0, mode: 'once', repeat: 1 },
          [slot(B)]: { kind: 'macro', index: 0, mode: 'toggle', repeat: 1 },
        },
        provenance: 'device',
      }),
    ).rejects.toThrow(/play it differently/);
    // Fn layers are checked together before the first of them is written.
    await expect(
      driver.setFnLayers([
        { layer: 'fn', slots: { [slot(A)]: { kind: 'disabled' } }, provenance: 'device' },
        {
          layer: 'layer2',
          slots: { [slot(A)]: { kind: 'keyboard', usage: 0x90, modifiers: 0 } },
          provenance: 'device',
        },
      ]),
    ).rejects.toThrow(ProtocolError);
    expect(writes(sim, from)).toEqual([]);
  });

  it('keeps a reset key that a keyboard already has, and never makes one', async () => {
    const sim = new XsydSimulator();
    const { driver, slot, set } = await open(sim);
    sim.codes[126 + slot(B)] = 0xf200;
    const state = await driver.getKeymap('fn');
    expect(state.slots[slot(B)]).toMatchObject({ kind: 'raw', label: 'Factory reset' });
    state.slots[slot(A)] = { kind: 'consumer', usage: 0xe2 };
    await driver.setKeymap(state);
    expect(sent(sim, Op.SET_KEY)).toHaveLength(1);
    await expect(set(slot(C), state.slots[slot(B)]!, 'fn')).rejects.toThrow(/does not put/);
  });

  it('says so when the keyboard does not keep a key', async () => {
    const { sim, set, slot } = await open();
    sim.frozen.add(Op.SET_KEY);
    await expect(set(slot(A), { kind: 'disabled' })).rejects.toThrow(ReadbackMismatchError);
  });

  it('works when the keyboard does not answer the save command', async () => {
    const { sim, set, get, slot } = await open();
    sim.silent.add(Op.SAVE);
    await set(slot(A), { kind: 'disabled' });
    expect(await get(slot(A))).toEqual({ kind: 'disabled' });
  });
});

describe('XSYD key pairs', () => {
  it('writes both keys as the app does', async () => {
    const { sim, driver, slot, get } = await open();
    await driver.setSocdPair(A, D, 'key-a');
    const [a, d] = [
      [Math.floor(slot(A) / COLS), slot(A) % COLS],
      [Math.floor(slot(D) / COLS), slot(D) % COLS],
    ];
    expect(sent(sim, Op.SET_RECORD).map((x) => x.slice(2, 14))).toEqual([
      [...a!, 6, ...d!, A, 0, D, 0, 0, 0, 1],
      [...d!, 6, ...a!, D, 0, A, 0, 0, 0, 2],
    ]);
    expect(await driver.getSocdPairs()).toEqual([{ a: A, b: D, mode: 'key-a' }]);
    expect(await get(slot(A))).toMatchObject({
      kind: 'raw',
      label: 'Key pair A + D (first key wins)',
    });
    for (const mode of ['last-input', 'key-b', 'neutral'] as const) {
      await driver.setSocdPair(A, D, mode);
      expect(await driver.getSocdPairs()).toEqual([{ a: A, b: D, mode }]);
    }
    await driver.setSocdPair(A, D, 'off');
    expect(sim.records.size).toBe(0);
    expect(await get(slot(A))).toEqual({ kind: 'default' });
  });

  it('frees the old partner when a key joins another pair or becomes an ordinary key', async () => {
    const { sim, driver, slot, set, get } = await open();
    await driver.setSocdPair(A, D, 'neutral');
    await driver.setSocdPair(W, S, 'neutral');
    await driver.setSocdPair(A, S, 'neutral');
    expect(await driver.getSocdPairs()).toEqual([{ a: A, b: S, mode: 'neutral' }]);
    expect([...sim.records.keys()].sort()).toEqual([slot(A), slot(S)].sort());
    await set(slot(A), { kind: 'keyboard', usage: B, modifiers: 0 });
    expect(sim.records.size).toBe(0);
    expect(await get(slot(S))).toEqual({ kind: 'default' });
  });

  it('restores a pair from a backup and refuses to copy one key of it', async () => {
    const { driver, slot, set } = await open();
    await driver.setSocdPair(A, D, 'key-b');
    const saved = await driver.getKeymap();
    await driver.setSocdPair(A, D, 'off');
    await expect(set(slot(B), saved.slots[slot(A)]!)).rejects.toThrow(/cannot be copied/);
    await driver.setKeymap(saved);
    expect(await driver.getSocdPairs()).toEqual([{ a: A, b: D, mode: 'key-b' }]);
  });
});

describe('XSYD macros', () => {
  const key = (usage: number, down: boolean) => ({ type: 'key', usage, down }) as const;
  const wait = (ms: number) => ({ type: 'delay', ms }) as const;
  const long = (index: number, n: number): Macro => ({
    index,
    events: Array.from({ length: n }, (_, i) => [key(A, i % 2 === 0), wait(12)]).flat(),
  });

  it('writes macros in packets of 15 steps and reads them back', async () => {
    const { sim, driver } = await open();
    const macros: Macro[] = [
      {
        index: 0,
        name: 'Hi',
        events: [
          key(0xe1, true),
          wait(20),
          key(B, true),
          key(B, false),
          wait(5000),
          key(0xe1, false),
        ],
      },
      { ...long(3, 40) },
      {
        index: 15,
        events: [
          { type: 'mouse', button: 'left', down: true },
          wait(30),
          { type: 'mouse', button: 'left', down: false },
        ],
      },
    ];
    await driver.setMacros(macros);
    const gap = driver.getMacroLimits().gapMs;
    expect(await driver.getMacros()).toEqual(macros.map((m) => withGaps(m, gap)));
    expect(sent(sim, Op.SET_STEPS).filter((x) => x[2] === 3)).toHaveLength(3);
    const hi = (op: number) => sent(sim, op).find((x) => x[2] === 0)!;
    expect(hi(Op.SET_STEPS).slice(2, 12)).toEqual([0, 0, 0xe1, 0, 20, 128, B, 0, 10, 128]);
    expect(hi(Op.SET_MACRO).slice(2, 9)).toEqual([0, 1, 4, 0, 1, 0, 0]);
    const from = sim.commands.length;
    await driver.setMacros(await driver.getMacros());
    expect(writes(sim, from)).toEqual([]);
    await driver.setMacros([]);
    expect(await driver.getMacros()).toEqual([]);
  });

  it('counts the room all macros share, and makes it before using it', async () => {
    const { sim, driver } = await open();
    await expect(driver.setMacros([long(0, 500), long(1, 500)])).rejects.toThrow(/1000.*960/);
    expect(writes(sim)).toEqual([]);
    await driver.setMacros([long(5, 900)]);
    const from = sent(sim, Op.SET_MACRO).length;
    await driver.setMacros([long(1, 900)]);
    expect(
      sent(sim, Op.SET_MACRO)
        .slice(from)
        .map((x) => x[2]),
    ).toEqual([5, 1]);
  });

  it('leaves a macro alone that it cannot show', async () => {
    const sim = new XsydSimulator();
    sim.macros[4] = [1, 1, 0, 1, 0, 0];
    sim.steps[4]!.set([0x00, 0x46, 10, 0]);
    const { driver } = await open(sim);
    expect(await driver.getMacros()).toEqual([]);
    await driver.setMacros([long(0, 4)]);
    expect([...sim.steps[4]!.subarray(0, 4)]).toEqual([0x00, 0x46, 10, 0]);
    await expect(driver.setMacros([long(4, 4)])).rejects.toThrow(/cannot show/);
  });
});

describe('XSYD lighting', () => {
  it('sets effect, levels, way and colour, and keeps the other colours', async () => {
    const { sim, driver } = await open();
    const first = await driver.getRgbConfig();
    expect(first).toMatchObject({ effect: 1, brightness: 80, speed: 50, colorful: true });
    const names = driver.getRgbEffects().effects.map((e) => e.name);
    expect(names).toHaveLength(20);
    expect(names.slice(0, 2)).toEqual(['Static', 'Horizontal wave']);
    const before = [...sim.palette];
    const want = {
      ...first,
      effect: 4,
      brightness: 33,
      speed: 100,
      colorful: false,
      color: { r: 1, g: 2, b: 3 },
      direction: 'anticlockwise' as const,
    };
    await driver.setRgbConfig(want);
    expect(await driver.getRgbConfig()).toEqual(want);
    expect([...sim.effect]).toEqual([1, 4, 33, 100, 1, 1]);
    expect([...sim.palette.subarray(4, 8)]).toEqual([3, 2, 1, before[7]]);
    expect([...sim.palette.subarray(8)]).toEqual(before.slice(8));
    await driver.setRgbConfig({ ...want, effect: EFFECT_OFF });
    expect([...sim.effect]).toEqual([0, 4, 33, 100, 1, 1]);
    expect((await driver.getRgbConfig()).effect).toBe(EFFECT_OFF);
  });

  it('sets colours of single keys, and black shows the effect again', async () => {
    const { sim, driver, slot } = await open();
    expect(await driver.getPerKeyRgb()).toEqual({});
    await driver.setPerKeyRgb({ [slot(A)]: { r: 9, g: 8, b: 7 }, [slot(W)]: { r: 1, g: 1, b: 1 } });
    expect(await driver.getPerKeyRgb()).toEqual({
      [slot(A)]: { r: 9, g: 8, b: 7 },
      [slot(W)]: { r: 1, g: 1, b: 1 },
    });
    expect([...sim.colors.subarray(slot(A) * 4, slot(A) * 4 + 4)]).toEqual([7, 8, 9, 255]);
    // Only the packets that changed go out.
    expect(sent(sim, Op.SET_KEY_COLORS).length).toBeLessThan(4);
    await driver.setPerKeyRgb({ [slot(A)]: { r: 0, g: 0, b: 0 } });
    expect(await driver.getPerKeyRgb()).toEqual({ [slot(W)]: { r: 1, g: 1, b: 1 } });
  });

  it('lights Space with all of its lights', async () => {
    const sim = new XsydSimulator();
    sim.spaceLights = 1;
    const { driver, slot } = await open(sim);
    await driver.setPerKeyRgb({ [slot(SPACE)]: { r: 5, g: 6, b: 7 } });
    const lit = Array.from({ length: 126 }, (_, i) => i).filter((i) => sim.colors[i * 4 + 3]);
    expect(lit).toEqual([-2, -1, 0, 1, 2].map((d) => slot(SPACE) + d));
  });

  it('says so when the lighting is not kept', async () => {
    const { sim, driver, slot } = await open();
    sim.frozen.add(Op.SET_LIGHT).add(Op.SET_KEY_COLORS);
    const now = await driver.getRgbConfig();
    await expect(driver.setRgbConfig({ ...now, brightness: 1 })).rejects.toThrow(/did not keep/);
    await expect(driver.setPerKeyRgb({ [slot(A)]: { r: 1, g: 2, b: 3 } })).rejects.toThrow(
      /did not keep/,
    );
  });
});

describe('AK680 V3 side light (issue #32)', () => {
  const side = { id: 'side', color: { r: 27, g: 160, b: 60 } };
  const mainOf = (sim: Sim) => [...sim.effect, ...sim.palette, ...sim.colors];
  const areaOf = (sim: Sim, area: number) =>
    [Op.LIGHT, Op.SET_LIGHT, Op.KEY_COLORS, Op.SET_KEY_COLORS]
      .flatMap((op) => sent(sim, op))
      .filter((q) => q[2] === area);

  it('is read on connecting, without a write', async () => {
    const { sim, driver } = await open();
    expect(driver.getCapabilities().lightZones).toMatchObject({
      read: 'device',
      write: true,
      confidence: Evidence.INFERRED,
    });
    expect(await driver.getLightZones()).toEqual([
      {
        id: 'side',
        name: 'Side light',
        color: { r: 27, g: 160, b: 60 },
        colorful: false,
        on: true,
        mode: 1,
        modes: 6,
        brightness: 80,
        speed: 80,
      },
    ]);
    expect(writes(sim)).toEqual([]);
  });

  it('requires experimental writes outside the simulator', async () => {
    const { sim, driver } = await open();
    const guarded = guardWrites(driver, () => ({ simulated: false, experimentalEnabled: false }));
    await expect(guarded.setLightZones([{ ...side, on: false }])).rejects.toThrow(/experimental/i);
    expect(writes(sim)).toEqual([]);
  });

  it('changes one setting at a time and nothing else', async () => {
    const sim = new XsydSimulator();
    sim.side.effect[4] = 3;
    const { driver } = await open(sim);
    const [main, palette] = [mainOf(sim), [...sim.side.palette]];
    const steps: [Partial<LightZoneChange>, number[]][] = [
      [{ mode: 5 }, [1, 5, 80, 80, 3, 2]],
      [{ brightness: 0 }, [1, 5, 0, 80, 3, 2]],
      [{ speed: 100 }, [1, 5, 0, 100, 3, 2]],
      [{ on: false }, [0, 5, 0, 100, 3, 2]],
      [{ mode: 0 }, [0, 0, 0, 100, 3, 2]],
      [{ on: true, brightness: 100 }, [1, 0, 100, 100, 3, 2]],
    ];
    for (const [change, effect] of steps) {
      const from = sim.commands.length;
      await driver.setLightZones([{ ...side, ...change }]);
      expect(writes(sim, from)).toEqual([Op.SET_LIGHT, Op.SAVE]);
      expect(sent(sim, Op.SET_LIGHT).at(-1)!.slice(2, 10)).toEqual([1, 0, ...effect]);
      expect([...sim.side.effect]).toEqual(effect);
      expect((await driver.getLightZones())[0]).toMatchObject(change);
    }
    expect([...sim.side.palette]).toEqual(palette);
    expect(mainOf(sim)).toEqual(main);
  });

  it('puts a colour in the slot in use, or in slot 1 after the rainbow', async () => {
    const sim = new XsydSimulator();
    const { driver } = await open(sim);
    const main = mainOf(sim);
    const expected = [...sim.side.palette];
    await driver.setLightZones([{ id: 'side', color: { r: 1, g: 2, b: 3 } }]);
    expected.splice(2 * 4, 3, 3, 2, 1);
    expect([...sim.side.palette]).toEqual(expected);
    expect(sent(sim, Op.SET_LIGHT).map((q) => q.slice(2, 36))).toEqual([[1, 1, ...expected]]);

    sim.side.effect[5] = 0;
    const [zone] = await driver.getLightZones();
    expect(zone).toMatchObject({ colorful: true, color: { r: 16, g: 180, b: 30 } });
    await driver.setLightZones([{ ...zone!, brightness: 10 }]);
    expect([...sim.side.effect]).toEqual([1, 1, 10, 80, 0, 0]);
    await driver.setLightZones([{ ...zone!, speed: 20 }]);
    expect([...sim.side.effect]).toEqual([1, 1, 80, 20, 0, 0]);
    await driver.setLightZones([{ id: 'side', color: { r: 7, g: 8, b: 9 } }]);
    expected.splice(1 * 4, 3, 9, 8, 7);
    expect([...sim.side.palette]).toEqual(expected);
    expect([...sim.side.effect]).toEqual([1, 1, 80, 20, 0, 1]);
    // A zone read earlier goes back as it was, rainbow and all.
    await driver.setLightZones([zone!]);
    expect(await driver.getLightZones()).toEqual([zone]);
    expect(mainOf(sim)).toEqual(main);
  });

  it('sends nothing for no change or for a value it does not take', async () => {
    const { sim, driver } = await open();
    for (const pick of [2, 0]) {
      sim.side.effect[5] = pick;
      await driver.setLightZones(await driver.getLightZones());
    }
    await driver.setLightZones([]);
    const bad: Partial<LightZoneChange>[] = [
      { id: 'knob' },
      { mode: 6 },
      { mode: -1 },
      { mode: 1.5 },
      { brightness: 101 },
      { speed: Number.NaN },
      { on: 1 as unknown as boolean },
      { color: { r: 256, g: 0, b: 0 } },
      { color: { r: 0, g: 0 } as { r: number; g: number; b: number } },
    ];
    for (const change of bad)
      await expect(
        // The good change before it must not go out, either.
        driver.setLightZones([
          { ...side, brightness: 5 },
          { ...side, ...change },
        ]),
        JSON.stringify(change),
      ).rejects.toThrow(ProtocolError);
    expect(writes(sim)).toEqual([]);
  });

  it('says so when the keyboard does not keep a change', async () => {
    const { sim, driver } = await open();
    sim.frozen.add(Op.SET_LIGHT);
    for (const change of [{ mode: 3 }, { on: false }, { color: { r: 1, g: 2, b: 3 } }])
      await expect(driver.setLightZones([{ ...side, ...change }])).rejects.toThrow(
        ReadbackMismatchError,
      );
  });

  it('is not offered without the known model and description, and the rest still works', async () => {
    const other = { vendorId: 0x1ca6, productId: 0x4d01, productName: 'AK680 V3' };
    const both = [2, 0, 19, 6, 21, 1, 6, 3, 22];
    type Case = [name: string, change: (sim: Sim) => void, asked?: boolean, id?: typeof other];
    const closed: Case[] = [
      ['no answer', (sim) => sim.silent.add(Op.LIGHT_AREAS)],
      ['another model', (sim) => (sim.areas = both), false, other],
      ...[
        [1, 0, 19, 6, 21],
        [3, ...both.slice(1), 2, 6, 1, 1],
        [2, 1, 19, 6, 21, 0, 6, 3, 22],
        [2, 0, 19, 6, 21, 2, 6, 3, 22],
        [2, 0, 19, 6, 21, 1, 5, 3, 22],
        [2, 0, 19, 6, 21, 1, 6, 0, 22],
        [2, 0, 19, 6, 21, 1, 6, 3, 255],
        [2, 0, 19, 0, 21, 1, 6, 3, 22],
      ].map((areas): Case => [areas.join(' '), (sim) => (sim.areas = areas)]),
      ['silent side light', (sim) => (sim.sideSilent = true), true],
      ['unknown effect', (sim) => sim.side.effect.set([1, 6]), true],
      ['unknown level', (sim) => sim.side.effect.set([1, 1, 255]), true],
      ['unknown colour', (sim) => sim.side.effect.set([8], 5), true],
    ];
    for (const [name, change, asked = false, id] of closed) {
      const sim = new XsydSimulator(id);
      change(sim);
      const { driver } = await open(sim);
      const c = driver.getCapabilities();
      expect([c.lightZones.read, c.lightZones.write], name).toEqual(['none', false]);
      expect([c.keymap.write, c.rgb.write, c.perKeyRgb.write], name).toEqual([true, true, true]);
      await expect(driver.getLightZones(), name).rejects.toThrow();
      await expect(driver.setLightZones([{ ...side, mode: 2 }]), name).rejects.toThrow();
      expect(areaOf(sim, 1).length > 0, name).toBe(asked);
      expect(writes(sim), name).toEqual([]);
      await driver.setRgbConfig({ ...(await driver.getRgbConfig()), brightness: 12 });
      expect(sim.effect[2], name).toBe(12);
    }
  });

  it('is never touched by the other lighting', async () => {
    const { sim, driver, slot } = await open();
    const before = areaOf(sim, 1).length;
    await driver.setRgbConfig({
      ...(await driver.getRgbConfig()),
      colorful: false,
      color: { r: 1, g: 2, b: 3 },
    });
    await driver.setPerKeyRgb({ [slot(A)]: { r: 9, g: 8, b: 7 } });
    expect(areaOf(sim, 1)).toHaveLength(before);
  });

  it('opens two tables of its area to the session and nothing more', async () => {
    const { sim } = await open();
    const group = sim.device.group();
    const s = new XsydSession(await group.openInterface(sim.device.specs[0]!.info));
    const effect = [1, 0, 1, 5, 100, 100, 3, 7];
    const palette = [1, 1, ...Array<number>(32).fill(1)];
    const good: [op: number, args: number[]][] = [
      [Op.LIGHT, [1, 0]],
      [Op.LIGHT, [1, 1]],
      [Op.SET_LIGHT, effect],
      [Op.SET_LIGHT, palette],
    ];
    const never = async (list: [op: number, args: number[]][]) => {
      const from = sim.commands.length;
      for (const [op, args] of list)
        await expect(s.request(op, args), `${op} ${args.join(' ')}`).rejects.toThrow(/never/);
      expect(sim.commands).toHaveLength(from);
    };
    await never(good);
    const other = await s.lightAreas({ ...group.identity, productId: 0x5406 });
    expect(other.side).toBe(false);
    await never(good);
    expect((await s.lightAreas(group.identity)).side).toBe(true);
    for (const [op, args] of good) await s.request(op, args);
    const wrong = (at: number, v: number) => effect.map((x, i) => (i === at ? v : x));
    await never([
      [Op.LIGHT, [1, 2]],
      [Op.LIGHT, [2, 0]],
      [Op.KEY_COLORS, [1, 0]],
      [Op.SET_KEY_COLORS, [1, 0, 1, 2, 3, 255]],
      [Op.SET_LIGHT, effect.slice(0, 7)],
      [Op.SET_LIGHT, [...effect, 0]],
      [Op.SET_LIGHT, wrong(1, 2)],
      [Op.SET_LIGHT, wrong(2, 2)],
      [Op.SET_LIGHT, wrong(3, 6)],
      [Op.SET_LIGHT, wrong(4, 101)],
      [Op.SET_LIGHT, wrong(5, 101)],
      [Op.SET_LIGHT, wrong(7, 8)],
      [Op.SET_LIGHT, palette.slice(0, 33)],
      [Op.SET_LIGHT, [...palette, 0]],
    ]);
    sim.areas = [1, 0, 19, 6, 21];
    expect((await s.lightAreas(group.identity)).side).toBe(false);
    await never(good);
  });
});

describe('XSYD switches and settings', () => {
  it('changes actuation and Rapid Trigger of the keys given and nothing else', async () => {
    const { sim, driver, slot } = await open();
    const scale = travelScale(driver.travelMm);
    expect(driver.travelMm).toMatchObject({ full: 3.5, min: 0.01, max: 3.5, step: 0.01 });
    const v = (mm: number) => scale.fromStep(Math.round(mm / 0.01));
    const all = await driver.getActuations();
    expect(all).toHaveLength(126);
    expect(all.filter((a) => !a.locked)).toHaveLength(68);
    expect(all[slot(A)]).toEqual({
      actuationPoint: v(1.2),
      rtDown: 0,
      rtUp: 0,
      continuous: false,
    });
    const others = [...sim.switches];
    const next = { actuationPoint: v(0.5), rtDown: v(0.1), rtUp: v(0.2), continuous: false };
    await driver.setActuations({ [slot(A)]: next });
    expect((await driver.getActuations())[slot(A)]).toEqual(next);
    expect(sent(sim, Op.SET_SWITCH)).toHaveLength(1);
    const q = sent(sim, Op.SET_SWITCH)[0]!;
    const word = (at: number) => q[at]! + 256 * q[at + 1]!;
    expect([q[4], word(5), word(7), word(9), word(11), word(13)]).toEqual([
      1, 500, 500, 500, 100, 200,
    ]);
    // Dead zones and what the keyboard knows about the switch stay; no calibration starts.
    expect([word(15), word(17), q[19], q[20], word(21), word(23), word(25)]).toEqual([
      100, 200, 2, 0, 4128, 3500, 900,
    ]);
    const at = slot(A) * 23;
    expect([...sim.switches].filter((x, i) => (i < at || i >= at + 23) && x !== others[i])).toEqual(
      [],
    );
    await driver.setActuations({ [slot(A)]: { ...next, rtDown: 0, rtUp: 0 } });
    expect((await driver.getActuations())[slot(A)]).toMatchObject({
      actuationPoint: next.actuationPoint,
      rtDown: 0,
    });
  });

  it('sets every 0.01 mm of the AK680 V3 and reads it back (issue #32)', async () => {
    const { sim, driver, slot } = await open();
    const { fromStep, max, rtMax } = travelScale(driver.travelMm);
    expect([max, rtMax]).toEqual([350, 175]);
    /** Mode, press, release, and the start, press and release of Rapid Trigger, as stored. */
    const stored = (key: number) => {
      const b = sim.switches.subarray(key * 23);
      return [b[0], ...[1, 3, 5, 7, 9].map((at) => b[at]! + 256 * b[at + 1]!)];
    };
    const slots = driver.getLayout().keys.map((k) => k.slot);
    for (let from = 1; from <= max; from += slots.length) {
      const steps = slots.map((key, i) => [key, from + i] as const).filter(([, n]) => n <= max);
      const next = steps.map(([key, n]) => {
        const rt = fromStep(Math.min(n, rtMax));
        const v = { actuationPoint: fromStep(n), rtDown: rt, rtUp: rt, continuous: false };
        return [key, v] as const;
      });
      await driver.setActuations(Object.fromEntries(next));
      const now = await driver.getActuations();
      for (const [key, v] of next) expect(now[key]).toEqual(v);
      for (const [key, n] of steps) {
        const rt = Math.min(n, rtMax) * 10;
        expect(stored(key)).toEqual([1, n * 10, n * 10, n * 10, rt, rt]);
      }
    }

    // A no-op save must preserve a raw distance between two slider steps.
    sim.switches.set([1205 & 255, 1205 >> 8], slot(A) * 23 + 5);
    const start = sim.commands.length;
    await driver.setActuations(await driver.getActuations());
    expect(writes(sim, start)).toEqual([]);

    // The whole numbers of older profiles are the same distances, and 0 is off.
    const old = { actuationPoint: 1, rtDown: 1, rtUp: 0.5, continuous: false };
    await driver.setActuations({ [slot(A)]: old });
    expect(stored(slot(A))).toEqual([1, 20, 20, 20, 20, 10]);
    await driver.setActuations({ [slot(A)]: { ...old, rtDown: 0, rtUp: 0 } });
    expect(stored(slot(A))[0]).toBe(0);
    expect((await driver.getActuations())[slot(A)]).toEqual({ ...old, rtDown: 0, rtUp: 0 });
  });

  it('requires the AK680 V3 USB ID, 0.01 mm precision and 1–4 mm travel for fine steps', async () => {
    const travel = async (precision: number, full: number, productId = 0x5407) => {
      const sim = new XsydSimulator({ vendorId: 0x1ca6, productId, productName: 'AK680 V3' });
      sim.precision = precision;
      for (let at = 19; at < sim.switches.length; at += 23)
        sim.switches.set([full & 255, full >> 8], at);
      return (await open(sim)).driver.travelMm;
    };
    for (const full of [1000, 3550, 4000])
      expect(await travel(10, full)).toEqual({
        full: full / 1000,
        min: 0.01,
        max: full / 1000,
        step: 0.01,
        halfSteps: true,
        rtMin: 0.01,
      });
    const before = { full: 3.5, min: 0.1, max: 3.5, step: 0.02, halfSteps: false };
    expect(await travel(10, 3500, 0x5406)).toEqual({ ...before, rtMin: 0.02 });
    for (const precision of [0, 1, 5, 20, 100])
      expect(await travel(precision, 3500)).toEqual({
        ...before,
        rtMin: Math.max(20, precision) / 1000,
      });
    for (const full of [0, 999, 4001, 6000, 7000]) {
      const t = await travel(10, full);
      expect(t).toMatchObject({ min: 0.1, halfSteps: false, rtMin: 0.02 });
      expect(t.step).toBeGreaterThanOrEqual(0.02);
    }
  });

  it('keeps the second kind of Rapid Trigger, and firmware that ties the release point', async () => {
    const sim = new XsydSimulator();
    sim.releaseFollows = true;
    const { driver, slot } = await open(sim);
    sim.switches[slot(A) * 23] = 2;
    const now = (await driver.getActuations())[slot(A)]!;
    expect(now.rtDown).toBeGreaterThan(0);
    await driver.setActuations({ [slot(A)]: { ...now, rtDown: now.rtDown + 20 } });
    expect(sim.switches[slot(A) * 23]).toBe(2);
  });

  it('sets the dead zones of all keys', async () => {
    const { sim, driver } = await open();
    expect(await driver.getGlobalDb()).toEqual({
      globalTouchTravelMm: 1.2,
      pressDeadMm: 0.1,
      releaseDeadMm: 0.2,
    });
    await driver.setGlobalDb({ pressDeadMm: 0.3, releaseDeadMm: 0 });
    expect(await driver.getGlobalDb()).toMatchObject({ pressDeadMm: 0.3, releaseDeadMm: 0 });
    expect(sent(sim, Op.SET_SWITCH)).toHaveLength(68);
    await expect(driver.setGlobalDb({ pressDeadMm: 2, releaseDeadMm: 0 })).rejects.toThrow(/1 mm/);
    sim.frozen.add(Op.SET_SWITCH);
    await expect(driver.setGlobalDb({ pressDeadMm: 0.5, releaseDeadMm: 0 })).rejects.toThrow(
      ReadbackMismatchError,
    );
  });

  it('sets the polling rates the keyboard names', async () => {
    const { sim, driver } = await open();
    expect(await driver.getPollingRate()).toBe(1000);
    await driver.setPollingRate(8000);
    expect(sim.rate).toBe(0);
    expect(await driver.getSystemSettings()).toEqual({ pollingRateHz: 8000 });
    await expect(driver.setPollingRate(3000)).rejects.toThrow(ProtocolError);
  });
});
