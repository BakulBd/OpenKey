import type { DeviceIdentity } from '@openkey/core';
import { MockHidDevice } from '@openkey/hid';
import type { MockContext } from '@openkey/hid';
import {
  Cmd,
  PHOTONLINK_REPORT_BYTES,
  PHOTONLINK_USAGE,
  PHOTONLINK_USAGE_PAGE,
  Sub,
  Switch,
} from './constants.js';
import { KeyCode, KeyType, usageCode } from './keys.js';
import { FN, WIN60_SE } from './models.js';
import type { PhotonLinkModel } from './models.js';
import { bytes16, u16 } from './session.js';

const LAYERS = 4;
const MACROS = 16;
const STEPS = 80;
const PLACES = 128;
/** Where the simulated keyboard has something on Fn: F1 to F12, and brightness on the arrows' row. */
const FN_KEYS: [row: number, col: number, code: number][] = [
  ...Array.from({ length: 12 }, (_, i): [number, number, number] => [0, i + 1, 0x103a + i]),
  [1, 11, 0xf807],
  [1, 12, 0xf808],
  [2, 1, 0xf805],
];

/**
 * A simulated WIN 60 SE. It keeps a plain code and an optional record for every key, gives a pair to
 * both of its keys, and says things nobody asked for in between, as the maker's app expects.
 */
export class PhotonLinkSimulator {
  readonly device: MockHidDevice;
  readonly codes = new Uint16Array(LAYERS * PLACES);
  readonly records = new Map<number, number[]>();
  readonly switches = new Uint8Array(PLACES * 32);
  readonly settings = new Uint8Array(16);
  readonly macroInfo = Array.from({ length: MACROS }, () => [0, 0, 0, 0, 1]);
  readonly macroSteps = new Uint8Array(MACROS * STEPS * 4);
  readonly global = Uint8Array.from([0, 0, 0, 2, 0, 5]);
  readonly effect = Uint8Array.from([1, 1, 0, 80, 60]);
  palette = [255, 60, 30, 30, 120, 255];
  /** Colours of single lights by row, column and position. */
  readonly leds = new Map<string, number[]>();
  /** Every command the host sent, as `command/sub-command`. */
  readonly commands: string[] = [];
  running = true;
  /** Commands (`command/sub-command`) this firmware does not know. */
  readonly silent = new Set<string>();
  /** Writes (`command/sub-command`) the keyboard answers and does not keep. */
  readonly frozen = new Set<string>();

  constructor(
    identity: DeviceIdentity = {
      vendorId: WIN60_SE.vendorId,
      productId: WIN60_SE.productId,
      productName: 'WIN 60 SE',
    },
    readonly model: PhotonLinkModel = WIN60_SE,
  ) {
    this.codes.fill(KeyCode.BELOW);
    model.matrix.win.forEach((usages, row) =>
      usages.forEach((usage, col) => {
        this.codes[row * 16 + col] =
          usage === FN ? KeyCode.FN : usage ? usageCode(usage) : KeyCode.NONE;
        // Axis 3, 1.2 mm, dead zones 0.1 mm at the top and 0.2 mm at the bottom, Rapid Trigger off.
        const values = [3, 1200, 100, 200, 0, 0, 1000, 300, 300, 3400, 900];
        this.switches.set([0, ...values.flatMap(bytes16), 7], (row * 16 + col) * 32);
      }),
    );
    for (const [row, col, code] of FN_KEYS) this.codes[PLACES + row * 16 + col] = code;
    this.settings[Switch.POLLING] = 3;

    const report = { reportId: 0, size: PHOTONLINK_REPORT_BYTES };
    this.device = new MockHidDevice(identity, [
      {
        info: {
          collections: [
            {
              usagePage: PHOTONLINK_USAGE_PAGE,
              usage: PHOTONLINK_USAGE,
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
    const command = `${q[1]}/${q[2]}`;
    this.commands.push(command);
    // A lighting key was pressed while the question was under way.
    if (this.commands.length % 7 === 0) ctx.emitInput(Uint8Array.from([0xff, 6, 2, 0, 1]));
    if (this.silent.has(command)) return;
    const r = new Uint8Array(PHOTONLINK_REPORT_BYTES);
    r.set(q);
    if (q[1] === Cmd.SYSTEM && q[2] === Sub.SYNC) this.identify(r);
    else if (!this.running) return;
    else if (q[1] === Cmd.QUERY) this.query(r);
    else if (q[1] === Cmd.KEY && q[2] === Sub.KEY_DEFINE) this.key(r);
    else if (q[1] === Cmd.KEY && q[2] === Sub.KEY_MACRO) this.macro(r);
    else if (q[1] === Cmd.KEY && q[2] === Sub.KEY_SWITCH)
      this.keep(r, 5, 6, this.switches.subarray((q[3]! * 16 + q[4]!) * 32).subarray(0, 24));
    else if (q[1] === Cmd.LIGHT_QUERY) this.lights(r);
    else if (q[1] === Cmd.LIGHT) this.light(r);
    else if (q[1] === Cmd.SWITCH) this.keep(r, 3, 5, this.settings.subarray(q[4]!, q[4]! + 1));
    else return;
    ctx.emitInput(r);
  }

  private isFrozen(r: Uint8Array): boolean {
    return this.frozen.has(`${r[1]}/${r[2]}`);
  }

  /** Reads or writes `memory`, whose bytes are at `at` in both directions; `rw` says which. */
  private keep(r: Uint8Array, rw: number, at: number, memory: Uint8Array): void {
    if (r[rw] && !this.isFrozen(r)) memory.set(r.subarray(at, at + memory.length));
    r.set(memory, at);
  }

  private identify(r: Uint8Array): void {
    r.set([1, 2, 3, 4, 5, 6, 7, 8], 3);
    r[43] = Number(this.running);
    r.set([1, 0, 4, 2], 44);
    if (this.running) r.set([LAYERS, this.model.rows, this.model.cols, 4, 4, 4], 48);
  }

  private query(r: Uint8Array): void {
    if (r[2] === Sub.SHORTEST_TRAVEL) r.set(bytes16(100), 3);
    if (r[2] !== Sub.KEY_CODES) return;
    for (let col = 0; col < this.model.cols; col++) {
      const code = this.codes[r[3]! * PLACES + r[4]! * 16 + col]!;
      // Macros are written as F5 nn and reported as E9 nn.
      r.set(bytes16(code >> 8 === 0xf5 ? 0xe900 | (code & 0xff) : code), 5 + col * 2);
    }
  }

  private key(r: Uint8Array): void {
    const [layer, row, col, write, type] = r.subarray(3, 8) as unknown as number[];
    const at = layer! * PLACES + row! * 16 + col!;
    if (write && !this.isFrozen(r)) {
      if (type === KeyType.REMOVE) this.records.delete(at);
      else if (type === KeyType.PLAIN) this.codes[at] = u16(r, 8);
      else {
        const bytes = [...r.subarray(7)];
        this.records.set(at, bytes);
        if ([0xe2, 0xea, 0xf1, 0xf3].includes(type!)) this.records.set(r[10]! * 16 + r[11]!, bytes);
      }
    }
    r.fill(0, 7);
    r.set(this.records.get(at) ?? [KeyType.PLAIN, ...bytes16(this.codes[at]!)], 7);
  }

  private macro(r: Uint8Array): void {
    const [write, what, n] = r.subarray(3, 6) as unknown as [number, number, number];
    if (what === 0) r.set([1, MACROS, ...bytes16(STEPS)], 5);
    if (what === 1) {
      if (write && !this.isFrozen(r)) this.macroInfo[n] = [...r.subarray(6, 11)];
      r.set(this.macroInfo[n]!, 6);
    }
    if (what === 2) {
      const at = (n * STEPS + r[6]! * 14) * 4;
      const end = Math.min(at + 56, (n + 1) * STEPS * 4);
      this.keep(r, 3, 7, this.macroSteps.subarray(at, end));
    }
  }

  private lights(r: Uint8Array): void {
    if (r[2] === Sub.LIGHT_AREAS) r.set([1, 0, 1, this.model.rows, this.model.cols, 20, 0], 3);
    if (r[2] !== Sub.LIGHT_POSITIONS) return;
    this.model.matrix.win[r[4]!]!.forEach((usage, col) => {
      const space = r[4] === this.model.rows - 1 && this.model.spaceLights.includes(col);
      // One light above the middle of each key, and two more below Space.
      r[5 + col] = usage ? 1 : space && col % 4 === 0 ? 2 : 0;
    });
  }

  private light(r: Uint8Array): void {
    if (r[2] === Sub.LIGHT_GLOBAL) this.keep(r, 4, 5, this.global);
    if (r[2] === Sub.LIGHT_EFFECT) this.keep(r, 4, 5, this.effect);
    if (r[2] === Sub.LIGHT_COLORS) {
      if (r[4] && !this.isFrozen(r)) this.palette = [...r.subarray(8, 8 + r[7]! * 3)];
      r.set([0, 1, this.palette.length / 3, ...this.palette], 5);
    }
    if (r[2] === Sub.LIGHT_SINGLE)
      for (let at = 5; at + 6 <= r.length; at += 6) {
        const [row, col, position, ...rgb] = r.subarray(at, at + 6);
        if (position) this.leds.set(`${row}/${col}/${position}`, rgb);
      }
  }
}
