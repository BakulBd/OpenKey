import { ProtocolError, TimeoutError } from '@openkey/core';
import type { HidTransport } from '@openkey/hid';
import {
  ALLOWED,
  ALLOWED_SWITCHES,
  Cmd,
  PHOTONLINK_REPORT_BYTES,
  READ,
  Sub,
  Switch,
  WRITE,
} from './constants.js';

/** What the maker's app waits for an answer. */
export const REPLY_MS = 3000;
/** First byte of what the keyboard says by itself: a lighting key was pressed, a profile changed. */
const UNASKED = 0xff;

export const u16 = (b: ArrayLike<number>, at: number): number => (b[at]! << 8) | b[at + 1]!;
export const bytes16 = (v: number): [hi: number, lo: number] => [(v >> 8) & 0xff, v & 0xff];

/** What the keyboard says about itself. */
export interface PhotonLinkInfo {
  /** False while the keyboard waits for new firmware. */
  running: boolean;
  firmware: string;
  layers: number;
  rows: number;
  cols: number;
  profiles: number;
}

/**
 * 64-byte questions and answers without a report ID: `[session, command, sub-command, data …]`. Any
 * number from 1 to FE can be the session; the keyboard repeats it, so an answer that belongs to
 * another program, or to a question given up on, is told apart.
 */
export class PhotonLinkSession {
  private queue: Promise<unknown> = Promise.resolve();
  private id: number;

  constructor(
    readonly transport: HidTransport,
    private readonly opts: { timeoutMs?: number; id?: number } = {},
  ) {
    this.id = opts.id ?? 1 + Math.floor(Math.random() * 0xfe);
  }

  request(cmd: number, sub: number, ...args: number[]): Promise<Uint8Array> {
    const known = ALLOWED[cmd]?.includes(sub);
    if (!known || (cmd === Cmd.SWITCH && !ALLOWED_SWITCHES.has(args[1]!)))
      return Promise.reject(
        new ProtocolError(`OpenKey never sends command ${cmd}/${sub} to this keyboard.`),
      );
    if (args.length > PHOTONLINK_REPORT_BYTES - 3)
      return Promise.reject(new ProtocolError('Too much data for one packet.'));
    const run = async (): Promise<Uint8Array> => {
      const out = new Uint8Array(PHOTONLINK_REPORT_BYTES);
      out.set([this.id, cmd, sub, ...args]);
      this.transport.drainInput();
      await this.transport.sendOutputReport(0, out);
      const deadline = Date.now() + (this.opts.timeoutMs ?? REPLY_MS);
      for (let left = deadline - Date.now(); left > 0; left = deadline - Date.now()) {
        const r = await this.transport.readInputReport(left);
        if (!r) break;
        if (r[0] !== UNASKED && r[0] === this.id && r[1] === cmd && r[2] === sub) return r;
      }
      this.id = (this.id % 0xfe) + 1;
      throw new TimeoutError('The keyboard did not answer in time.');
    };
    const p = this.queue.then(run, run);
    this.queue = p.catch(() => undefined);
    return p;
  }

  async sync(): Promise<PhotonLinkInfo> {
    const r = await this.request(Cmd.SYSTEM, Sub.SYNC);
    return {
      running: r[43] !== 0,
      firmware: [...r.subarray(44, 48)].join('.'),
      layers: r[48]!,
      rows: r[49]!,
      cols: r[50]!,
      profiles: r[51]!,
    };
  }

  async getSwitch(what: number): Promise<number> {
    return (await this.request(Cmd.SWITCH, Sub.SWITCH, READ, what))[5]!;
  }
  /** Returns the value the keyboard took. */
  async setSwitch(what: number, value: number): Promise<number> {
    return (await this.request(Cmd.SWITCH, Sub.SWITCH, WRITE, what, value))[5]!;
  }
  async isMac(): Promise<boolean> {
    return (await this.getSwitch(Switch.SYSTEM)) !== 0;
  }
}
