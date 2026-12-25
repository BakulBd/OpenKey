import { ProtocolError, TimeoutError } from '@openkey/core';
import type { HidTransport } from '@openkey/hid';
import {
  DRUNKDEER_CHUNK_BYTES,
  DRUNKDEER_REPORT_BYTES,
  DRUNKDEER_REQ_PREFIX,
  DRUNKDEER_RES_PREFIX,
  DdCmd,
  FORBIDDEN_PREFIXES,
  FORBIDDEN_SUBCMDS,
} from './constants.js';

export interface DrunkDeerSessionOptions {
  timeoutMs?: number;
  writeDelayMs?: number;
  sleep?: (ms: number) => Promise<void>;
}

const defaultSleep = (ms: number) => new Promise<void>((r) => setTimeout(r, ms));

const lo = (v: number) => v & 0xff;
const hi = (v: number) => (v >> 8) & 0xff;

/**
 * Serialized 64-byte Interrupt OUT/IN command session for DrunkDeer Antler keyboards
 * (`0x55` request / `0xAA` response on report ID `0`).
 */
export class DrunkDeerSession {
  private queue: Promise<unknown> = Promise.resolve();
  private readonly timeoutMs: number;
  private readonly writeDelayMs: number;
  private readonly sleep: (ms: number) => Promise<void>;

  constructor(
    readonly transport: HidTransport,
    opts: DrunkDeerSessionOptions = {},
  ) {
    this.timeoutMs = opts.timeoutMs ?? 800;
    this.writeDelayMs = opts.writeDelayMs ?? 50;
    this.sleep = opts.sleep ?? defaultSleep;
  }

  /** Sends one 64-byte frame and waits for a non-async (`!== 0xA0`) response. */
  sendCommand(prefix: number, args: readonly number[] = []): Promise<Uint8Array> {
    if (FORBIDDEN_PREFIXES.has(prefix)) {
      return Promise.reject(
        new ProtocolError(
          `DrunkDeer bootloader/ROM prefix 0x${prefix.toString(16)} is never sent by OpenKey.`,
        ),
      );
    }
    if (prefix === DRUNKDEER_REQ_PREFIX && args.length > 0 && FORBIDDEN_SUBCMDS.has(args[0]!)) {
      return Promise.reject(
        new ProtocolError(
          `DrunkDeer calibration/reset command 0x${args[0]!.toString(16)} is never sent by OpenKey.`,
        ),
      );
    }
    if (prefix === 0x06 && args[0] === 0x0f && args[1] === 0xff) {
      return Promise.reject(new ProtocolError('DrunkDeer factory reset is never sent by OpenKey.'));
    }

    const run = async (): Promise<Uint8Array> => {
      const frame = new Uint8Array(DRUNKDEER_REPORT_BYTES);
      frame[0] = prefix & 0xff;
      for (let i = 0; i < Math.min(args.length, DRUNKDEER_REPORT_BYTES - 1); i++) {
        frame[1 + i] = args[i]! & 0xff;
      }
      this.transport.drainInput();
      await this.transport.sendOutputReport(0, frame);
      const deadline = Date.now() + this.timeoutMs;
      let reply: Uint8Array | null = null;
      for (;;) {
        const left = deadline - Date.now();
        if (left <= 0) break;
        const r = await this.transport.readInputReport(left);
        if (!r) break;
        // Key travel, profile and lighting reports arrive in between and are no answer.
        if (r.length >= 8 && r[0] === DRUNKDEER_RES_PREFIX && r[1] === args[0]) {
          reply = r;
          break;
        }
      }
      if (!reply) throw new TimeoutError('DrunkDeer keyboard did not answer in time.');
      return reply;
    };

    const p = this.queue.then(run, run);
    this.queue = p.then(
      () => undefined,
      () => undefined,
    );
    return p;
  }

  /** Reads a contiguous memory block in 56-byte chunks. */
  async readBlock(cmd: number, baseAddr: number, totalBytes: number): Promise<Uint8Array> {
    const out = new Uint8Array(totalBytes);
    for (let off = 0; off < totalBytes; off += DRUNKDEER_CHUNK_BYTES) {
      const len = Math.min(DRUNKDEER_CHUNK_BYTES, totalBytes - off);
      const addr = baseAddr + off;
      const sum = (lo(addr) + hi(addr) + len) & 0xff;
      const reply = await this.sendCommand(DRUNKDEER_REQ_PREFIX, [
        cmd,
        0x00,
        sum,
        len,
        lo(addr),
        hi(addr),
      ]);
      out.set(reply.subarray(8, 8 + len), off);
    }
    return out;
  }

  /**
   * Writes a contiguous memory block. With `before`, only the 56-byte packets that differ from it are
   * sent; the last one carries the mark that ends a write.
   */
  async writeBlock(
    cmd: number,
    baseAddr: number,
    data: Uint8Array,
    before?: Uint8Array,
  ): Promise<void> {
    const offsets: number[] = [];
    for (let off = 0; off < data.length; off += DRUNKDEER_CHUNK_BYTES)
      if (
        !before ||
        data.subarray(off, off + DRUNKDEER_CHUNK_BYTES).some((v, i) => v !== before[off + i])
      )
        offsets.push(off);
    for (const [n, off] of offsets.entries()) {
      const chunk = data.subarray(off, off + DRUNKDEER_CHUNK_BYTES);
      const addr = baseAddr + off;
      const body = [chunk.length, lo(addr), hi(addr), n === offsets.length - 1 ? 1 : 0, ...chunk];
      await this.sendCommand(DRUNKDEER_REQ_PREFIX, [
        cmd,
        0x00,
        body.reduce((sum, v) => sum + v, 0) & 0xff,
        ...body,
      ]);
    }
    if (offsets.length && this.writeDelayMs > 0) await this.sleep(this.writeDelayMs);
  }

  /** As the number is printed: firmware 102 is stored as 0102. */
  async getFirmwareVersion(): Promise<string> {
    const r = await this.sendCommand(DRUNKDEER_REQ_PREFIX, [DdCmd.GET_INFO, 0x00, 32, 32]);
    const payload = r.subarray(8);
    const ver = (payload[1]! << 8) | payload[0]!;
    return ver.toString(16).toUpperCase();
  }

  /** `offset`: where the block starts in the answer; 8 on NuPhy's first firmware. */
  async getActiveProfile(offset = 0): Promise<number> {
    const r = await this.sendCommand(DRUNKDEER_REQ_PREFIX, [DdCmd.GET_BASE, 0x00, 32, 32]);
    return r[8 + offset] ?? 0;
  }
}
