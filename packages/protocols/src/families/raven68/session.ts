import { ProtocolError, ReadbackMismatchError, TimeoutError } from '@openkey/core';
import type { HidTransport } from '@openkey/hid';
import { CHUNK, CLOSE, OPEN, ravenMemory, region, STRIDE } from './constants.js';
import type { Bank } from './constants.js';
import { VENDOR_ID } from './models.js';
import type { RavenModel } from './models.js';

export const checksum = (b: Uint8Array) => b.subarray(4).reduce((a, v) => a + v, 0) & 255;

export class Raven68Session {
  private queue = Promise.resolve();
  private readonly expired = new Set<string>();

  constructor(
    readonly io: HidTransport,
    private readonly delay = 2,
    private readonly timeout = 2000,
    private readonly model?: RavenModel,
  ) {}

  get memory() {
    return this.model?.memory ?? ravenMemory;
  }

  private checkTag(cmd: number, address: number, length: number) {
    const tag = [cmd, address, length].join('/');
    if (this.expired.has(tag)) throw new TimeoutError('Reconnect to retry this request.');
    return tag;
  }

  private async packet(cmd: number, address = 0, length = 0, data?: Uint8Array) {
    const allowed =
      cmd === OPEN || cmd === CLOSE
        ? address === 0 && length === 0 && !data
        : Number.isInteger(address) &&
          Number.isInteger(length) &&
          address >= 0 &&
          length > 0 &&
          length <= CHUNK &&
          (!data || data.length === length) &&
          (Object.keys(this.memory.banks) as Bank[]).some((bank) => {
            const r = region(this.memory, bank)!;
            const offset = address % r.stride;
            return (
              (data ? r.set : r.get) === cmd &&
              address < r.stride * r.profiles &&
              (r.layers > 1 ? offset % STRIDE : offset) + length <= r.size
            );
          });
    if (!allowed) throw new ProtocolError('Invalid Raven68 packet.');
    // An identical late reply has no sequence number to distinguish it.
    const tag = this.checkTag(cmd, address, length);
    const frame = new Uint8Array(64);
    frame.set([0x55, cmd, 0, 0, length, address, address >> 8]);
    if (data) frame.set(data, 8);
    frame[3] = checksum(frame);
    this.io.drainInput();
    await this.io.sendOutputReport(0, frame);
    const until = Date.now() + (data ? 10000 : this.timeout);
    while (Date.now() < until) {
      const r = await this.io.readInputReport(Math.max(1, until - Date.now()));
      if (!r) break;
      if (r[0] !== 0xaa || r[1] !== cmd || r[5] !== frame[5] || r[6] !== frame[6]) continue;
      if (r.length !== 64 || r[2] || r[7] || r[4] !== length || checksum(r) !== r[3])
        throw new ProtocolError('Invalid Raven68 reply.');
      if (this.delay) await new Promise<void>((resolve) => setTimeout(resolve, this.delay));
      return r.subarray(8, 8 + length);
    }
    this.expired.add(tag);
    throw new TimeoutError('Raven68 did not answer.');
  }

  private async transfer(cmd: number, start: number, size: number, data?: Uint8Array) {
    this.checkTag(CLOSE, 0, 0);
    // The queued comparison read already covers every verification tag.
    if (data && this.memory.profiles > 1) {
      for (let i = 0; i < size; i += CHUNK)
        this.checkTag(cmd, start + i, Math.min(CHUNK, size - i));
    }
    const result = new Uint8Array(size);
    await this.packet(OPEN);
    try {
      for (let i = 0; i < size; i += CHUNK) {
        const n = Math.min(CHUNK, size - i);
        result.set(await this.packet(cmd, start + i, n, data?.subarray(i, i + n)), i);
      }
    } catch (error) {
      await this.packet(CLOSE).catch(() => undefined);
      throw error;
    }
    await this.packet(CLOSE);
    return result;
  }

  private run<T>(job: () => Promise<T>): Promise<T> {
    const result = this.queue.then(job);
    this.queue = result.then(
      () => undefined,
      () => undefined,
    );
    return result;
  }

  private range(bank: Bank, layer: number, profile: number) {
    const r = region(this.memory, bank);
    if (
      !r ||
      !Number.isInteger(layer) ||
      layer < 0 ||
      layer >= r.layers ||
      !Number.isInteger(profile) ||
      profile < 0 ||
      profile >= r.profiles
    )
      throw new ProtocolError('Invalid bank, profile or layer.');
    return { ...r, start: profile * r.stride + layer * STRIDE };
  }

  private async currentProfile() {
    if (this.memory.profiles === 1) return 0;
    const { get, size } = this.range('identity', 0, 0);
    const b = await this.transfer(get, 0, size);
    if (
      b[0]! + 256 * b[1]! !== VENDOR_ID ||
      b[2]! + 256 * b[3]! !== this.model!.productId ||
      b[8]! >= this.memory.profiles
    )
      throw new ProtocolError('Unexpected keyboard or profile.');
    return b[8]!;
  }

  // Bind all banks in one edit to the same profile, even if Fn is used mid-edit.
  async active() {
    const profile = await this.run(() => this.currentProfile());
    return {
      profile,
      memory: this.memory,
      read: (bank: Bank, layer = 0) => this.read(bank, layer, profile),
      commit: (bank: Bank, old: Uint8Array, next: Uint8Array, layer = 0) =>
        this.commit(bank, old, next, layer, profile),
    };
  }

  async read(bank: Bank, layer = 0, profile = 0) {
    const { start, get, size } = this.range(bank, layer, profile);
    return this.run(() => this.transfer(get, start, size));
  }

  async commit(bank: Bank, before: Uint8Array, next: Uint8Array, layer = 0, profile = 0) {
    const { start, get, set, size } = this.range(bank, layer, profile);
    if (set === null || before.length !== size || next.length !== size)
      throw new ProtocolError('Invalid Raven68 write.');
    const old = before.slice();
    const bytes = next.slice();
    if (bytes.every((v, i) => v === old[i])) return;
    await this.run(async () => {
      const current = await this.transfer(get, start, size);
      if (current.some((v, i) => v !== old[i])) throw new ProtocolError('Reload changed settings.');
      if (profile !== (await this.currentProfile()))
        throw new ProtocolError('Profile changed. Read the keyboard again.');
      await this.transfer(set, start, size, bytes);
      const stored = await this.transfer(get, start, size);
      if (stored.some((v, i) => v !== bytes[i]))
        throw new ReadbackMismatchError('Raven68 did not keep the change.');
    });
  }
}
