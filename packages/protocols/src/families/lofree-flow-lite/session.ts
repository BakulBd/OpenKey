import { ProtocolError, ReadbackMismatchError, TimeoutError } from '@openkey/core';
import type { HidTransport } from '@openkey/hid';
import { ALLOWED, MAPS, MODES, OPTIONS, REPORT, bank, checkByte, header } from './constants.js';
import { physical } from './models.js';

function permitted(at: number, size: number, write: boolean): boolean {
  if (!Number.isInteger(at) || !Number.isInteger(size) || size < 1) return false;
  if (Object.values(OPTIONS).some((o) => at === o.at && size === 2)) return true;
  if (at === 8496 && size === 4) return true;
  for (const mode of MODES.keys()) if (at === header(mode) && size === 4) return true;
  for (const start of Object.values(MAPS)) {
    if (!write && start === at && size === 512) return true;
    if (size === 4 && physical.has((at - start) / 4)) return true;
  }
  return (
    at >= bank(0) &&
    at < bank(15) &&
    (at - bank(0)) % 384 === 0 &&
    (write ? size >= 33 && size <= 383 && (size - 33) % 5 === 0 : size === 384)
  );
}

export function packet(op: number, at: number, n: number, body?: Uint8Array): Uint8Array {
  if (
    !ALLOWED.some((x) => x === op) ||
    !Number.isInteger(n) ||
    n < 0 ||
    n > 10 ||
    !Number.isInteger(at) ||
    at < 0 ||
    at > 0xffff ||
    (body && body.length !== n)
  )
    throw new ProtocolError('Invalid Flow Lite request.');
  const q = new Uint8Array(16);
  q.set([op, 0, at >> 8, at & 255, 128 | n]);
  if (body) q.set(body, 5);
  q[15] = checkByte(q, REPORT);
  return q;
}

export class FlowLiteSession {
  private tail = Promise.resolve();
  private ready = false;
  private expired = new Set<string>();

  constructor(readonly transport: HidTransport) {}

  private queued<T>(run: () => Promise<T>): Promise<T> {
    const result = this.tail.then(run);
    this.tail = result.then(
      () => undefined,
      () => undefined,
    );
    return result;
  }

  private tag(q: Uint8Array) {
    // Write acknowledgements need not echo the chunk length.
    if (q[0] === 8) return [8, q[2], q[3], q[4]! & 127].join('.');
    if (q[0] === 7) return [7, q[2], q[3]].join('.');
    return String(q[0]);
  }

  private async exchange(q: Uint8Array): Promise<Uint8Array> {
    const tag = this.tag(q);
    if (this.expired.has(tag)) throw new TimeoutError('Reconnect before trying this again.');
    this.transport.drainInput();
    await this.transport.sendOutputReport(REPORT, q);
    const end = Date.now() + 200;
    while (Date.now() < end) {
      const r = await this.transport.readInputReport(Math.max(1, end - Date.now()));
      if (!r) break;
      if (r.length === 16 && !r[1] && !checkByte(r, REPORT) && this.tag(r) === tag) return r;
    }
    this.expired.add(tag);
    throw new TimeoutError('No matching Flow Lite reply.');
  }

  identify(): Promise<void> {
    return this.queued(() => this.identifyDevice());
  }

  private async identifyDevice(): Promise<void> {
    this.ready = false;
    const nonce = crypto.getRandomValues(new Uint8Array(8));
    const id = await this.exchange(packet(1, 0, 8, nonce));
    if (id[9] !== 1 || id[10] !== 1 || (id[11] !== 2 && id[11] !== 3))
      throw new ProtocolError('Expected a wired Flow Lite 84.');
    const version = await this.exchange(packet(0x12, 0, 0));
    if (version[5] !== 1 || version[6] !== 0x66)
      throw new ProtocolError('Only firmware v1.66 is supported.');
    this.ready = true;
  }

  private async transfer(at: number, size: number, data?: Uint8Array): Promise<Uint8Array> {
    if (!this.ready || !permitted(at, size, !!data))
      throw new ProtocolError('Unsupported Flow Lite storage request.');
    if (data && this.expired.size) {
      // A retry must not change the prefix before reaching an expired chunk.
      const span = at >= bank(0) ? 384 : size;
      for (let i = 0; i < span; i += 10) {
        const n = Math.min(span - i, 10);
        if (
          this.expired.has(this.tag(packet(7, at + i, n))) ||
          this.expired.has(this.tag(packet(8, at + i, n)))
        )
          throw new TimeoutError('Reconnect before writing.');
      }
    }
    const out = new Uint8Array(size);
    for (let i = 0; i < size; i += 10) {
      const n = Math.min(size - i, 10);
      const r = await this.exchange(packet(data ? 7 : 8, at + i, n, data?.slice(i, i + n)));
      out.set(r.subarray(5, 5 + n), i);
    }
    return out;
  }

  read(at: number, size: number): Promise<Uint8Array> {
    return this.queued(() => this.transfer(at, size));
  }

  async save(at: number, bytes: Uint8Array): Promise<void> {
    const expected = bytes.slice();
    await this.queued(async () => {
      await this.transfer(at, expected.length, expected);
      const actual = await this.transfer(at, at >= bank(0) ? 384 : expected.length);
      if (expected.some((v, i) => actual[i] !== v))
        throw new ReadbackMismatchError('The Flow Lite did not keep the change.', { at });
    });
  }
}
