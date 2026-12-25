import { ProtocolError, TimeoutError } from '@openkey/core';
import type { HidTransport } from '@openkey/hid';
import { ALLOWED, Cmd, DATA_AT, DATA_BYTES, REPORT_BYTES } from './constants.js';

export interface NuPhyU1SessionOptions {
  timeoutMs?: number;
  /** The 56 bytes a scramble key is taken from; random unless a test gives them. */
  random?: () => Uint8Array;
}

export interface Block {
  /** Mac or Windows mode, for the commands that take one. */
  mode?: number;
  /** Bytes per packet when a record must not be cut in two. */
  chunk?: number;
}

/** What the keyboard falls back to when the random byte is 0. */
const DEFAULT_KEY = 0xaa;
/** The byte of the random data both sides use as the key. */
const KEY_AT = 20;

/**
 * Packets of 64 bytes on report 0:
 *
 *   55 cc 00 ss  len lo hi mode  data …      ss = sum of the bytes from `len` on
 *   AA cc 00 ss  …               data …
 *
 * `len`, the address, the mode and the data are XORed with one byte the computer picks (command EE
 * sends 56 random bytes; the 21st is the key).
 */
export class NuPhyU1Session {
  private queue: Promise<unknown> = Promise.resolve();
  private key = 0;
  private readonly timeoutMs: number;
  private readonly random: () => Uint8Array;

  constructor(
    readonly transport: HidTransport,
    opts: NuPhyU1SessionOptions = {},
  ) {
    this.timeoutMs = opts.timeoutMs ?? 1000;
    this.random = opts.random ?? (() => crypto.getRandomValues(new Uint8Array(DATA_BYTES)));
  }

  private exchange(frame: Uint8Array): Promise<Uint8Array> {
    const cmd = frame[1]!;
    if (!ALLOWED.has(cmd))
      return Promise.reject(
        new ProtocolError(`NuPhy command 0x${cmd.toString(16)} is never sent by OpenKey.`),
      );
    const run = async (): Promise<Uint8Array> => {
      frame[3] = frame.subarray(4).reduce((sum, v) => sum + v, 0) & 0xff;
      this.transport.drainInput();
      await this.transport.sendOutputReport(0, frame);
      const deadline = Date.now() + this.timeoutMs;
      for (let left = this.timeoutMs; left > 0; left = deadline - Date.now()) {
        const r = await this.transport.readInputReport(left);
        // The keyboard also reports mode, lighting and sleep changes on its own.
        if (r && r.length >= DATA_AT && r[0] === 0xaa && r[1] === cmd) return r;
        if (!r) break;
      }
      throw new TimeoutError('The keyboard did not answer in time.');
    };
    const p = this.queue.then(run, run);
    this.queue = p.then(
      () => undefined,
      () => undefined,
    );
    return p;
  }

  /**
   * Agrees on a scramble key. Done again before each change: another program (NuPhyIO in a second
   * tab) may have picked its own in between, and the keyboard would then read the wrong address.
   */
  async handshake(): Promise<void> {
    const random = this.random();
    const frame = new Uint8Array(REPORT_BYTES);
    frame[0] = 0x55;
    frame[1] = Cmd.SECRET_KEY;
    frame.set(random.subarray(0, DATA_BYTES), DATA_AT);
    await this.exchange(frame);
    this.key = random[KEY_AT] || DEFAULT_KEY;
  }

  private packet(cmd: number, len: number, at: number, mode: number, data: Uint8Array) {
    const frame = new Uint8Array(REPORT_BYTES);
    frame[0] = 0x55;
    frame[1] = cmd;
    [len, at & 0xff, at >> 8, mode].forEach((v, i) => (frame[4 + i] = v ^ this.key));
    data.forEach((v, i) => (frame[DATA_AT + i] = v ^ this.key));
    return this.exchange(frame);
  }

  async read(
    cmd: number,
    at: number,
    bytes: number,
    { mode = 0, chunk = DATA_BYTES }: Block = {},
  ): Promise<Uint8Array> {
    const out = new Uint8Array(bytes);
    for (let off = 0; off < bytes; off += chunk) {
      const len = Math.min(chunk, bytes - off);
      const reply = await this.packet(cmd, len, at + off, mode, new Uint8Array(0));
      out.set(
        reply.subarray(DATA_AT, DATA_AT + len).map((v) => v ^ this.key),
        off,
      );
    }
    return out;
  }

  /** With `before`, only the packets that differ from it are sent. */
  async write(
    cmd: number,
    at: number,
    data: Uint8Array,
    { mode = 0, chunk = DATA_BYTES }: Block = {},
    before?: Uint8Array,
  ): Promise<void> {
    for (let off = 0; off < data.length; off += chunk) {
      const part = data.subarray(off, off + chunk);
      if (before && part.every((v, i) => v === before[off + i])) continue;
      await this.packet(cmd, part.length, at + off, mode, part);
    }
  }

  /** Bytes 5 on older firmware are plain zeros, which would otherwise read as the key itself. */
  async base(): Promise<{
    mode: number;
    layersPerMode: number;
    keyCount: number;
  }> {
    const b = await this.read(Cmd.GET_BASE, 0, 8);
    const [mode = 0, , layersPerMode = 0, rows = 0, cols = 0, more = 0] = b;
    const extra = more === this.key ? 0 : more;
    if (mode > 1 || !layersPerMode || layersPerMode > 8 || !rows || rows > 16 || !cols || cols > 32)
      throw new ProtocolError(
        'The keyboard’s answer makes no sense. Close other programs that set up the keyboard, plug it in again and retry.',
      );
    return { mode, layersPerMode, keyCount: rows * cols + (extra & 0x80 ? extra & 0x7f : 2) };
  }

  /** `1.0.16.6`: three numbers, and a fourth on newer firmware. */
  async firmware(): Promise<string> {
    const [c, b, a, mark, lo, hi] = await this.read(Cmd.GET_FIRMWARE, 0, 8);
    return `${a}.${b}.${c}${mark === 0xaa ? `.${lo! | (hi! << 8)}` : ''}`;
  }
}
