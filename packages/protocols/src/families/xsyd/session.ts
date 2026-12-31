import { ProtocolError, TimeoutError } from '@openkey/core';
import type { HidTransport } from '@openkey/hid';
import { COLS, HZ, LAYERS, Op, REPORT_BYTES, ROWS, SAVE_PART } from './constants.js';
import { mayWriteCode } from './keys.js';

/** What the maker's app waits for an answer. */
const REPLY_MS = 1000;
/** Second byte of the answer to a command the keyboard does not know. */
const UNKNOWN = 0xff;

export const u16 = (b: ArrayLike<number>, at: number): number => b[at]! | (b[at + 1]! << 8);
export const bytes16 = (v: number): [lo: number, hi: number] => [v & 0xff, (v >> 8) & 0xff];

const key = (row: number, col: number) => row < ROWS && col < COLS;
const parts = new Set(Object.values(SAVE_PART));

/**
 * The commands OpenKey sends, each with the number of address bytes its answer repeats and what
 * those bytes may be. Group 08 (firmware), 02 01 (factory reset) and 02 06 (calibration) are not here.
 */
const ALLOWED: Record<number, [echo: number, ok: (a: readonly number[]) => boolean]> = {
  [Op.VERSION]: [0, (a) => !a.length],
  [Op.INFO]: [0, (a) => !a.length],
  [Op.FEATURES]: [0, (a) => !a.length],
  [Op.SAVE]: [0, (a) => a.length === 1 && parts.has(a[0]!)],
  [Op.PROFILE]: [1, (a) => a[0]! < 3],
  [Op.SYSTEM]: [1, (a) => a[0] === 1 || (a[0] === 2 && a[1]! < 2)],
  [Op.POLLING]: [1, (a) => a[0]! < 2 || (a[0] === 2 && a[1]! < HZ.length)],
  [Op.LIGHT_AREAS]: [1, (a) => a[0] === 0],
  [Op.SPACE_LIGHTS]: [1, (a) => a[0] === 0],
  [Op.PRECISION]: [1, (a) => a[0] === 0],
  [Op.MACRO_SPACE]: [1, (a) => a[0] === 0],
  [Op.KEY_ROW]: [2, ([layer, row]) => layer! < LAYERS && row! < ROWS],
  [Op.KEY]: [3, ([layer, row, col]) => layer! < LAYERS && key(row!, col!)],
  [Op.SET_KEY]: [
    3,
    (a) => a.length === 5 && a[0]! < LAYERS && key(a[1]!, a[2]!) && mayWriteCode(u16(a, 3)),
  ],
  [Op.SHAPE]: [1, ([row]) => row! < ROWS],
  [Op.FACTORY_ROW]: [2, ([layer, row]) => (layer! & 0x0f) < LAYERS && layer! < 32 && row! < ROWS],
  [Op.SWITCH]: [2, ([row, col]) => key(row!, col!)],
  // Byte 18 starts a calibration.
  [Op.SET_SWITCH]: [2, (a) => a.length === 25 && key(a[0]!, a[1]!) && a[18] === 0],
  [Op.LIGHT]: [2, ([area, table]) => area === 0 && table! < 2],
  [Op.SET_LIGHT]: [2, ([area, table]) => area === 0 && table! < 2],
  [Op.KEY_COLORS]: [2, ([area, pack]) => area === 0 && pack! < 9],
  [Op.SET_KEY_COLORS]: [2, ([area, pack]) => area === 0 && pack! < 9],
  [Op.RECORD]: [2, ([row, col]) => key(row!, col!)],
  [Op.SET_RECORD]: [2, ([row, col]) => key(row!, col!)],
  [Op.MACRO]: [1, ([n]) => n! < 16],
  [Op.SET_MACRO]: [1, ([n]) => n! < 16],
  [Op.STEPS]: [2, ([n]) => n! < 16],
  [Op.SET_STEPS]: [2, ([n]) => n! < 16],
};
const WRITES = new Set<number>([
  Op.SET_KEY,
  Op.SET_SWITCH,
  Op.SET_LIGHT,
  Op.SET_KEY_COLORS,
  Op.SET_RECORD,
  Op.SET_MACRO,
  Op.SET_STEPS,
]);

export interface XsydInfo {
  protocol: string;
  firmware: string;
  /** Number of the board, for reports. */
  board: string;
  rgb: boolean;
}

/**
 * 64-byte questions and answers without a report ID: `[group, command, address …, data …]`, numbers
 * with the low byte first. The answer repeats group, command and address.
 */
export class XsydSession {
  private queue: Promise<unknown> = Promise.resolve();

  constructor(
    readonly transport: HidTransport,
    private readonly opts: { timeoutMs?: number; quiet?: HidTransport } = {},
  ) {}

  /** `quiet` is for the one answer with the serial number in it, which no log may hold. */
  request(op: number, args: readonly number[] = [], quiet = false): Promise<Uint8Array> {
    const rule = ALLOWED[op];
    const bytes = args.every((n) => Number.isInteger(n) && n >= 0 && n <= 0xff);
    if (!rule || !bytes || args.length > REPORT_BYTES - 2 || !rule[1](args))
      return Promise.reject(
        new ProtocolError(
          `OpenKey never sends command ${op.toString(16).padStart(4, '0')} like this.`,
        ),
      );
    const io = quiet && this.opts.quiet ? this.opts.quiet : this.transport;
    const run = async (): Promise<Uint8Array> => {
      const out = new Uint8Array(REPORT_BYTES);
      out.set([op >> 8, op & 0xff, ...args]);
      // Some firmware answers a write with nothing but the command.
      const echo = 2 + (WRITES.has(op) ? 0 : rule[0]);
      io.drainInput();
      await io.sendOutputReport(0, out);
      const deadline = Date.now() + (this.opts.timeoutMs ?? REPLY_MS);
      for (let left = deadline - Date.now(); left > 0; left = deadline - Date.now()) {
        const r = await io.readInputReport(left);
        if (!r || (r[0] === out[0] && r[1] === UNKNOWN)) break;
        if (r.length === REPORT_BYTES && out.subarray(0, echo).every((v, i) => r[i] === v))
          return r;
      }
      throw new TimeoutError('The keyboard did not answer this command.');
    };
    const p = this.queue.then(run, run);
    this.queue = p.catch(() => undefined);
    return p;
  }

  /** Keeps what the commands of a group changed. The changes are read back, so silence is no error. */
  async save(group: number): Promise<void> {
    await this.request(Op.SAVE, [SAVE_PART[group]!]).catch((e: unknown) => {
      if (!(e instanceof TimeoutError)) throw e;
    });
  }

  async identify(): Promise<XsydInfo> {
    const version = await this.request(Op.VERSION);
    const info = await this.request(Op.INFO, [], true);
    const features = await this.request(Op.FEATURES);
    if (info[2] !== 1 || !(features[2]! & 2))
      throw new ProtocolError('This is not a keyboard with magnetic switches.');
    if (info[16] !== 0)
      throw new ProtocolError(
        'The keyboard is waiting for new firmware. Plug it in again to leave this mode.',
      );
    return {
      protocol: [...version.subarray(2, 6)].join('.'),
      firmware: [...info.subarray(8, 12)].join('.'),
      board: [...info.subarray(4, 8)].map((b) => b.toString(16).padStart(2, '0')).join(''),
      rgb: (features[4]! & 1) !== 0,
    };
  }
}
