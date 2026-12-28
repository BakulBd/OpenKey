import { TimeoutError } from '@openkey/core';
import type { HidTransport } from '@openkey/hid';
import { check, packet } from './constants.js';
import { identify } from './models.js';

const timeout = () => new TimeoutError('No M484 reply. Reconnect before retrying.');

// The driver serializes whole transactions. Retire an unanswered reply type even
// during discovery, since a late switch reply has no coordinates.
export class M484Session {
  private retired = new Set<string>();
  private stopped = false;

  constructor(
    readonly io: HidTransport,
    private readonly ms = 1000,
  ) {}

  stop() {
    this.stopped = true;
  }

  private async exchange(q: number[], type: string, accept?: (r: Uint8Array) => boolean) {
    const data = packet(q);
    check(!this.stopped && !this.retired.has(type), 'Reconnect the keyboard.');
    const limit = type === 'upload' ? Math.min(this.ms, 250) : this.ms;
    const end = Date.now() + limit;
    this.io.drainInput();
    let timer: ReturnType<typeof setTimeout> | undefined;
    try {
      const send = this.io.sendOutputReport(1, data);
      void send.catch(() => undefined);
      await Promise.race([
        send,
        new Promise<never>((_, reject) => {
          timer = setTimeout(() => reject(timeout()), limit);
        }),
      ]);
    } catch (e) {
      this.stop();
      throw e;
    } finally {
      clearTimeout(timer);
    }
    if (!accept) return data;
    try {
      while (Date.now() < end) {
        const r = await this.io.readInputReport(Math.max(1, end - Date.now()));
        if (!r) break;
        if (r.length === 63 && r[0] === q[0] && !r[1] && !r[2] && accept(r)) return r;
      }
      throw timeout();
    } catch (e) {
      this.retired.add(type);
      throw e;
    }
  }

  async identity() {
    const pages = new Map<number, string>();
    await this.exchange([13], 'identity', (r) => {
      const page = r[3]!;
      check(page <= 1 && !pages.has(page) && r[4] === 50);
      const body = r.slice(5, 55);
      const end = body.indexOf(0);
      pages.set(page, String.fromCharCode(...body.slice(0, end < 0 ? 50 : end)));
      return pages.size === 2;
    });
    return identify(pages.get(0)!, pages.get(1)!);
  }

  async read(op: number) {
    const r = await this.exchange(
      op === 7 ? [7, 1] : [op],
      String(op),
      (b) => b[3] === 0 && b[4]! <= 58,
    );
    return r;
  }

  async mask() {
    const r = await this.read(14);
    const columns = r.slice(5, 27);
    check(r[4] === 22 && columns.every((v) => v < 64), 'Unexpected M484 matrix.');
    return columns;
  }

  async magnetic(sub: number, ...args: number[]) {
    return this.exchange(
      [33, 0, 0, 0, sub === 9 ? 1 : 24, sub, ...args],
      'm' + sub,
      (b) => !b[3] && b[4] === (sub === 5 ? 4 : 2) && b[5] === sub,
    );
  }

  async write(q: number[]) {
    if (q[0] === 33 && q.length === 36) {
      await this.exchange(q, 'switch', (b) => !b[3] && b[4] === 1 && !b[5]);
    } else if (q[0] === 7 || q[0] === 33) {
      await this.exchange(q, 'setting');
    } else {
      await this.exchange(q, 'upload', (b) => b.subarray(1).every((v) => !v));
    }
  }
}
