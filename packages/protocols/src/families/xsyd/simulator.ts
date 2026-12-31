import type { DeviceIdentity } from '@openkey/core';
import { MockHidDevice } from '@openkey/hid';
import type { MockContext } from '@openkey/hid';
import { COLS, HZ, LAYERS, Op, REPORT_BYTES, ROWS, SIDE_AREA } from './constants.js';
import { AK680_V3 } from './models.js';
import { bytes16, u16 } from './session.js';

const PLACES = ROWS * COLS;
const SWITCH_BYTES = 23;
const MACROS = 16;
const STEPS = 960;
/** Sizes by width in quarters of a key. */
const SIZE: Record<number, number> = { 4: 1, 5: 2, 6: 3, 7: 4, 8: 5, 9: 6, 10: 7, 11: 8, 25: 9 };
/**
 * A 65% keyboard with arrow keys, as `[usage, width in quarters]`. The simulated
 * keyboard describes itself with these; the places of a real AK680 V3 may be others.
 */
const BOARD: (readonly [code: number, width?: number])[][] = [
  [],
  [
    [41],
    ...[30, 31, 32, 33, 34, 35, 36, 37, 38, 39, 45, 46].map((k) => [k] as const),
    [42, 8],
    [74],
  ],
  [
    [43, 6],
    ...[20, 26, 8, 21, 23, 28, 24, 12, 18, 19, 47, 48].map((k) => [k] as const),
    [49, 6],
    [75],
  ],
  [[57, 7], ...[4, 22, 7, 9, 10, 11, 13, 14, 15, 51, 52].map((k) => [k] as const), [40, 9], [78]],
  [
    [225, 9],
    ...[29, 27, 6, 25, 5, 17, 16, 54, 55, 56].map((k) => [k] as const),
    [229, 7],
    [82],
    [77],
  ],
  [[224, 5], [227, 5], [226, 5], [44, 25], [230], [0xf101], [228], [80], [81], [79]],
];
/** What the simulated keyboard has on Fn: F1 to F12, brightness, and effects. */
const FN_KEYS: [row: number, col: number, code: number][] = [
  ...Array.from({ length: 12 }, (_, i): [number, number, number] => [1, i + 1, 0x3a + i]),
  [4, 13, 0xf302],
  [5, 13, 0xf300],
];

/**
 * A simulated AK680 V3: it tells its own layout and factory keys, keeps four layers, a record and
 * switch settings for every key, colours, and macros in one shared store.
 */
export class XsydSimulator {
  readonly device: MockHidDevice;
  readonly shapes = new Uint16Array(PLACES);
  readonly factory = new Uint16Array(LAYERS * PLACES);
  readonly codes: Uint16Array;
  readonly records = new Map<number, number[]>();
  readonly switches = new Uint8Array(PLACES * SWITCH_BYTES);
  /** On, effect, brightness, speed, direction, colour. */
  readonly effect = Uint8Array.from([1, 1, 80, 50, 0, 0]);
  readonly palette = Uint8Array.from(
    [0, 0, 255, 0, 255, 0, 255, 0].flatMap((v, i) => [v, 255 - v, (i * 36) & 0xff, 7]),
  );
  /** The side light has both tables for itself. */
  readonly side = {
    effect: Uint8Array.from([1, 1, 80, 80, 0, 2]),
    palette: Uint8Array.from(
      Array.from({ length: 8 }, (_, i) => [i * 30, 200 - i * 20, i * 11 + 5, 9]).flat(),
    ),
  };
  /**
   * What it says of its lights: how many areas, then number, effects, rows and columns of each. The
   * size of the side light is made up. With one area the keyboard has no side light.
   */
  areas: number[] = [1, 0, 19, ROWS, COLS];
  /** Firmware that names the side light and does not answer for it. */
  sideSilent = false;
  readonly colors = new Uint8Array(9 * 60);
  readonly macros = Array.from({ length: MACROS }, () => [0, 0, 0, 1, 0, 0]);
  readonly steps = Array.from({ length: MACROS }, () => new Uint8Array(STEPS * 4));
  rate = 3;
  /** Smallest distance the keyboard names, in thousandths of a millimetre. */
  precision = 10;
  mac = 0;
  running = true;
  /** 1, 3 or 5 lights below Space, as the keyboard numbers it: 0, 1, 2. */
  spaceLights = 0;
  /** Commands the host sent, in order. */
  readonly commands: number[] = [];
  /** Commands this firmware does not know, and whether it says so. */
  readonly silent = new Set<number>();
  sayUnknown = true;
  /** Writes the keyboard answers and does not keep. */
  readonly frozen = new Set<number>();
  /** Firmware that stores the press point as release point. */
  releaseFollows = false;

  constructor(
    identity: DeviceIdentity = {
      vendorId: AK680_V3.vendorId,
      productId: AK680_V3.productId,
      productName: 'AK680 V3',
    },
    usagePage = 0xffb0,
  ) {
    if (identity.vendorId === AK680_V3.vendorId && identity.productId === AK680_V3.productId)
      this.areas = [2, 0, 19, ROWS, COLS, 1, 6, 3, 22];
    BOARD.forEach((keys, row) => {
      let x = 0;
      let col = 0;
      for (const [code, width = 4] of keys) {
        if (code === 0x2c) col += 2;
        this.shapes[row * COLS + col] = ((row * 4) << 11) | (x << 4) | SIZE[width]!;
        this.factory[row * COLS + col] = code;
        // 1.2 mm, dead zones of 0.1 and 0.2 mm, Rapid Trigger off, a switch of 3.5 mm.
        const mm = [1200, 1200, 1000, 300, 300, 100, 200].flatMap(bytes16);
        this.switches.set(
          [0, ...mm, 2, 2, ...[4128, 3500, 900].flatMap(bytes16)],
          (row * COLS + col) * SWITCH_BYTES,
        );
        x += width;
        col += code === 0x2c ? 3 : 1;
      }
    });
    this.factory.fill(1, PLACES);
    for (const [row, col, code] of FN_KEYS) this.factory[PLACES + row * COLS + col] = code;
    this.codes = this.factory.slice();

    const report = { reportId: 0, size: REPORT_BYTES };
    this.device = new MockHidDevice(identity, [
      {
        info: {
          collections: [
            {
              usagePage,
              usage: 1,
              inputReports: [report],
              outputReports: [report],
              featureReports: [],
            },
          ],
        },
        behavior: { onOutput: (_id, data, ctx) => this.answer(data, ctx) },
      },
    ]);
  }

  private answer(q: Uint8Array, ctx: MockContext): void {
    const op = (q[0]! << 8) | q[1]!;
    this.commands.push(op);
    const r = q.slice();
    const silent =
      this.silent.has(op) || (this.sideSilent && op === Op.LIGHT && q[2] === SIDE_AREA);
    if (silent) {
      if (!this.sayUnknown) return;
      r[1] = 0xff;
    } else if (!this.frozen.has(op)) this.store(r, op);
    if (!silent) this.fill(r, op);
    ctx.emitInput(r);
  }

  private store(q: Uint8Array, op: number): void {
    const [a, b, c] = [q[2]!, q[3]!, q[4]!];
    const slot = a * COLS + b;
    if (op === Op.POLLING && a === 2) this.rate = b;
    if (op === Op.SET_KEY) this.codes[a * PLACES + b * COLS + c] = u16(q, 5);
    if (op === Op.SET_SWITCH) {
      this.switches.set(q.subarray(4, 4 + SWITCH_BYTES), slot * SWITCH_BYTES);
      const at = slot * SWITCH_BYTES;
      if (this.releaseFollows) this.switches.copyWithin(at + 3, at + 1, at + 3);
    }
    const light = a === SIDE_AREA ? this.side : this;
    if (op === Op.SET_LIGHT && b === 0) light.effect.set(q.subarray(4, 10));
    if (op === Op.SET_LIGHT && b === 1) light.palette.set(q.subarray(4, 36));
    if (op === Op.SET_KEY_COLORS) this.colors.set(q.subarray(4), b * 60);
    if (op === Op.SET_RECORD) {
      if (c) this.records.set(slot, [...q.subarray(4)]);
      else this.records.delete(slot);
    }
    if (op === Op.SET_MACRO) this.macros[a] = [...q.subarray(3, 9)];
    if (op === Op.SET_STEPS) this.steps[a]!.set(q.subarray(4), b * 60);
  }

  private fill(r: Uint8Array, op: number): void {
    const [a, b, c] = [r[2]!, r[3]!, r[4]!];
    const slot = a * COLS + b;
    const row = (codes: Uint16Array, from: number, at: number) => {
      for (let col = 0; col < COLS; col++) r.set(bytes16(codes[from + col]!), at + col * 2);
    };
    switch (op) {
      case Op.VERSION:
        return r.set([2, 0, 1, 0], 2);
      case Op.INFO:
        // Type, board, firmware, circuit board, mode, and a serial number no log may show.
        return r.set(
          [
            1,
            2,
            0,
            0x54,
            0,
            0x07,
            1,
            0,
            3,
            9,
            1,
            0,
            0,
            0,
            this.running ? 0 : 255,
            ...'SECRET123456',
          ].map((v) => (typeof v === 'string' ? v.charCodeAt(0) : v)),
          2,
        );
      case Op.FEATURES:
        return r.set([2, 1, 1, 0], 2);
      case Op.PROFILE:
        r[3] = a === 0 ? 4 : 0;
        return;
      case Op.SYSTEM:
        r[3] = this.mac;
        return;
      case Op.POLLING:
        if (a === 0) r.set([HZ.length, ...HZ.keys()], 3);
        else r[3] = this.rate;
        return;
      case Op.LIGHT_AREAS:
        return r.set(this.areas, 3);
      case Op.SPACE_LIGHTS:
        r[3] = this.spaceLights;
        return;
      case Op.PRECISION:
        r[3] = this.precision;
        return;
      case Op.MACRO_SPACE:
        return r.set([MACROS, ...bytes16(STEPS)], 3);
      case Op.KEY_ROW:
        return row(this.codes, a * PLACES + b * COLS, 4);
      case Op.KEY:
        return r.set(bytes16(this.codes[a * PLACES + b * COLS + c]!), 5);
      case Op.SHAPE:
        return row(this.shapes, a * COLS, 3);
      case Op.FACTORY_ROW:
        row(this.factory, (a & 15) * PLACES + b * COLS, 4);
        // On a Mac the keys beside Space trade places.
        if (a === 0x10 && b === 5) r.set([...bytes16(226), ...bytes16(227)], 6);
        return;
      case Op.SWITCH:
        return r.set(this.switches.subarray(slot * SWITCH_BYTES, (slot + 1) * SWITCH_BYTES), 4);
      case Op.LIGHT: {
        const light = a === SIDE_AREA ? this.side : this;
        return r.set(b ? light.palette : light.effect, 4);
      }
      case Op.KEY_COLORS:
        return r.set(this.colors.subarray(b * 60, b * 60 + 60), 4);
      case Op.RECORD:
        return r.set(this.records.get(slot) ?? [0], 4);
      case Op.MACRO:
        return r.set(this.macros[a]!, 3);
      case Op.STEPS:
        return r.set(this.steps[a]!.subarray(b * 60, b * 60 + 60), 4);
    }
  }
}
