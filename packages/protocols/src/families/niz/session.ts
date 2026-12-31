import { ProtocolError, TimeoutError } from '@openkey/core';
import type { HidTransport } from '@openkey/hid';
import { check, checkOutput, LIMIT, Op, packet } from './constants.js';
import { unpack } from './codec.js';
import type { NizModel } from './models.js';
import { supportsRgb } from './models.js';

export class NizSession {
  // There is no transaction number. Never retry an interrupted stream on this handle.
  private blocked = new Set<number>();
  private pendingEnds = 0;

  constructor(
    readonly io: HidTransport,
    readonly model: NizModel,
    private sleep = (ms: number) => new Promise<void>((resolve) => setTimeout(resolve, ms)),
    private timeout = 2500,
  ) {}

  private async send(p: Uint8Array) {
    checkOutput(p);
    await this.io.sendOutputReport(0, p);
  }

  private async read<T>(op: number, parse: (take: () => Promise<Uint8Array>) => Promise<T>) {
    if (this.blocked.has(op)) throw new ProtocolError('Reconnect to read this NiZ setting.');
    this.blocked.add(op);
    // Keep queued markers while a previous data stream still owes an end.
    if (!this.pendingEnds) this.io.drainInput();
    if (op === Op.colors || op === Op.counts) this.pendingEnds++;
    await this.send(packet(op));
    const deadline = Date.now() + 30000;
    const result = await parse(async () => {
      for (;;) {
        const left = deadline - Date.now();
        const p = left > 0 ? await this.io.readInputReport(Math.min(this.timeout, left)) : null;
        if (!p) throw new TimeoutError('No NiZ reply.');
        check(p.length === 64);
        const code = p[1];
        if (
          op !== Op.fetch &&
          this.blocked.has(Op.fetch) &&
          (p[0] === Op.finish || code === Op.entry)
        )
          continue;
        if (op !== Op.identify && this.blocked.has(Op.identify) && code === Op.identify) continue;
        if (op !== Op.colors && this.blocked.has(Op.colors) && code === Op.block) continue;
        if (op !== Op.counts && this.blocked.has(Op.counts) && code === Op.counts) continue;
        if (code === Op.end && this.pendingEnds) {
          // E2 and E3 share E6. A single marker cannot settle both requests.
          this.pendingEnds--;
          if (this.pendingEnds || (op !== Op.colors && op !== Op.counts)) continue;
        }
        return p;
      }
    });
    this.blocked.delete(op);
    return result;
  }

  identify() {
    return this.read(Op.identify, async (take) => {
      const p = await take();
      check(p[0] === 0 && p[1] === Op.identify);
      const end = p.indexOf(0, 2);
      const version = new TextDecoder().decode(p.slice(2, end < 0 ? 64 : end));
      check(/^[ -~]+$/.test(version));
      return { version, rgb: supportsRgb(this.model, version) };
    });
  }

  table() {
    return this.read(Op.fetch, async (take) => {
      const frames: Uint8Array[] = [];
      for (;;) {
        const p = await take();
        if (p[0] === Op.finish) return unpack(this.model, frames);
        check(!p[0] && p[1] === Op.entry && frames.length < LIMIT);
        frames.push(p);
      }
    });
  }

  data(colors: boolean) {
    return this.read(colors ? Op.colors : Op.counts, async (take) => {
      const out = new Uint8Array(this.model.size * (colors ? 3 : 4));
      let used = 0;
      for (let i = 0; i < 64; i++) {
        const p = await take();
        if (p[1] === Op.end) {
          check(used === out.length);
          return out;
        }
        const n = p[2]!;
        check(!p[0] && p[1] === (colors ? Op.block : Op.counts));
        check(n >= 1 && n <= 61 && used + n <= out.length);
        out.set(p.subarray(3, 3 + n), used);
        used += n;
      }
      throw new ProtocolError('Missing NiZ end marker.');
    });
  }

  async transfer(body: Uint8Array[], colors: boolean) {
    const end = new Uint8Array(64).fill(colors ? Op.end : Op.finish);
    if (!colors) end[0] = 0;
    for (const b of body) {
      checkOutput(b);
      check(b[1] === (colors ? Op.block : Op.entry));
    }
    await this.send(packet(colors ? Op.paint : Op.start));
    for (const b of body) {
      await this.send(b);
      await this.sleep(3);
    }
    await this.send(end);
    await this.sleep(300);
  }
}
