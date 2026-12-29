import { ReadbackMismatchError, TimeoutError } from '@openkey/core';
import type { HidTransport } from '@openkey/hid';
import { check, integer, regions } from './constants.js';
import type { Region } from './constants.js';

export function sum(b: Uint8Array) {
  return b.subarray(4, 8 + b[4]!).reduce((n, x) => n + x, 0) & 255;
}

export const equal = (a: Uint8Array, b: Uint8Array) =>
  a.length === b.length && a.every((x, i) => x === b[i]);

export class MchoseSession {
  private pending = Promise.resolve();
  private expired = new Set<number>();

  constructor(
    readonly io: HidTransport,
    private timeout = 1000,
  ) {}

  run<T>(job: () => Promise<T>) {
    const result = this.pending.then(job);
    this.pending = result.then(
      () => undefined,
      () => undefined,
    );
    return result;
  }

  private async exchange(cmd: number, offset: number, size: number, data?: Uint8Array) {
    check(cmd !== 0 && Object.values(regions).some((r) => cmd === (data ? r[1] : r[0])));
    check(!this.expired.has(cmd), 'Reconnect after a missing reply.');
    const q = new Uint8Array(64);
    q.set([85, cmd, 0, 0, size, offset & 255, offset >> 8]);
    if (data) q.set(data, 8);
    q[3] = sum(q);
    this.io.drainInput();
    try {
      await this.io.sendOutputReport(0, q);
      const end = Date.now() + this.timeout;
      while (Date.now() < end) {
        const b = await this.io.readInputReport(Math.max(1, end - Date.now()));
        if (!b) break;
        if (b[0] !== 170 || b[1] !== cmd || b[5] !== q[5] || b[6] !== q[6]) continue;
        const n = b[4]!;
        check(b.length === 64 && !b[2] && !b[7] && b[3] === sum(b));
        check(n === size || (cmd === 3 && (n === 22 || n === 31)));
        const payload = b.slice(8, 8 + n);
        check(!data || equal(data, payload), 'Incorrect write acknowledgement.');
        return payload;
      }
      throw new TimeoutError('No MCHOSE reply.');
    } catch (error) {
      // The wire has no sequence number. Never reuse an ambiguous command.
      this.expired.add(cmd);
      throw error;
    }
  }

  async read(region: Region, index = 0) {
    check(Object.hasOwn(regions, region));
    const [cmd, , length, count] = regions[region];
    const base = region === 'names' ? 336 : length * integer(index, count - 1);
    const bytes = new Uint8Array(length);
    for (let i = 0; i < length; i += 56) {
      const chunk = await this.exchange(cmd, base + i, Math.min(56, length - i));
      if (region === 'info') return chunk;
      bytes.set(chunk, i);
    }
    return bytes;
  }

  async saveKeys(
    area: 'map' | 'colors' | 'travel',
    index: number,
    before: Uint8Array,
    after: Uint8Array,
    slots: ReadonlySet<number>,
  ) {
    check(area === 'map' || area === 'colors' || area === 'travel');
    const [read, write, length, count] = regions[area];
    check(before.length === length && after.length === length && !this.expired.has(read));
    const base = length * integer(index, count - 1);
    const stride = area === 'travel' ? 8 : 3;
    for (const slot of slots) {
      const start = stride * integer(slot, 127);
      const data = after.slice(start, start + stride);
      if (equal(data, before.subarray(start, start + stride))) continue;
      await this.exchange(write, base + start, stride, data);
      if (!equal(data, await this.exchange(read, base + start, stride)))
        throw new ReadbackMismatchError('The keyboard did not retain the key setting.');
    }
  }

  async save(region: Region, index: number, before: Uint8Array, after: Uint8Array) {
    check(Object.hasOwn(regions, region));
    const [read, cmd, length, count] = regions[region];
    check(cmd && before.length === length && after.length === length);
    check(!this.expired.has(read));
    const base = region === 'names' ? 336 : length * integer(index, count - 1);
    if (equal(before, after)) return;
    // Writing the macro header can clear the rest of the bank.
    for (let i = 0; i < length; i += 56) {
      const start = Math.min(i, length - 56);
      const data = after.slice(start, start + 56);
      if (region !== 'macros' && equal(data, before.subarray(start, start + 56))) continue;
      await this.exchange(cmd, base + start, 56, data);
    }
    if (!equal(after, await this.read(region, index)))
      throw new ReadbackMismatchError('The keyboard did not retain the ' + region + ' data.');
  }
}
