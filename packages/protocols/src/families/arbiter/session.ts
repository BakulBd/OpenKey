import { ProtocolError, ReadbackMismatchError, TimeoutError } from '@openkey/core';
import type { HidTransport } from '@openkey/hid';
import { ALLOWED, FRAME_BYTES, Op, PAGE_BYTES } from './constants.js';
import type { ArbiterModel } from './models.js';

export function checksum(packet: Uint8Array) {
  return packet.subarray(0, 63).reduce((sum, byte) => sum - byte, 85) & 255;
}

export type Section = 'distances' | 'bindings' | 'lighting';
const save = { distances: Op.saveDistances, bindings: Op.saveBindings, lighting: Op.saveLighting };

export class ArbiterSession {
  private queue: Promise<unknown> = Promise.resolve();
  private retired = new Set<number>();
  private stopped = false;

  constructor(
    readonly transport: HidTransport,
    private model: ArbiterModel,
    private ms = 3000,
  ) {}

  private serial<T>(work: () => Promise<T>) {
    const result = this.queue.then(work);
    this.queue = result.catch(() => undefined);
    return result;
  }

  private async exchange(op: number, bytes: Uint8Array) {
    if (!ALLOWED.includes(op) || bytes.length > 59 || this.stopped || this.retired.has(op & 63))
      throw new ProtocolError('Unavailable Arbiter request.');
    const packet = new Uint8Array(FRAME_BYTES);
    packet.set([0, op, 0, bytes.length]);
    packet.set(bytes, 4);
    packet[63] = checksum(packet);
    try {
      this.transport.drainInput();
      await this.transport.sendOutputReport(0, packet);
      const end = Date.now() + this.ms;
      while (Date.now() < end) {
        const r = await this.transport.readInputReport(Math.max(1, end - Date.now()));
        if (!r) break;
        if (r.length !== FRAME_BYTES || r[0] !== 0 || checksum(r) !== r[63])
          throw new ProtocolError('Invalid Arbiter report.');
        const id = r[1]! & 63;
        if (this.retired.has(id)) continue;
        const length = r[3] === 255 ? 0 : r[3]!;
        if (id !== (op & 63) || r[2] !== 0 || length > 59)
          throw new ProtocolError('Unexpected Arbiter reply.');
        return r.slice(4, 4 + length);
      }
      throw new TimeoutError('Arbiter did not reply.');
    } catch (error) {
      // A late reply has no sequence number. Never reuse its ID on this connection.
      if (error instanceof TimeoutError && (op === Op.version || op & 1)) this.retired.add(op & 63);
      else this.stopped = true;
      throw error;
    }
  }

  firmware() {
    return this.serial(async () => {
      const data = await this.exchange(Op.version, new Uint8Array());
      if (data.length < 8) throw new ProtocolError('Incomplete firmware version.');
      return 'V' + [data[7]!, data[0]!].map((v) => v.toString(16).padStart(2, '0')).join('');
    });
  }

  private async transfer(part: Section, write?: Uint8Array) {
    const { keys, layers, travel } = this.model;
    const short = part === 'lighting';
    const size = short ? 26 : 2 * (part === 'bindings' ? keys * layers : travel);
    const result = new Uint8Array(size);
    const pages = Math.ceil(size / PAGE_BYTES);
    for (let n = 0; n < pages; n++) {
      const offset = n * PAGE_BYTES;
      const header = short ? [] : [(pages << 4) | n];
      const chunk = write?.subarray(offset, offset + PAGE_BYTES);
      const body = Uint8Array.from([...header, ...(chunk ?? [])]);
      const reply = await this.exchange(write ? save[part] : Op[part], body);
      if (write) continue;
      const count = Math.min(size - offset, PAGE_BYTES);
      if (reply.length !== count + header.length || (!short && reply[0] !== header[0]))
        throw new ProtocolError('Unexpected Arbiter table size or page.');
      result.set(reply.subarray(header.length), offset);
    }
    return result;
  }

  read(part: Section) {
    return this.serial(() => this.transfer(part));
  }

  change(part: Section, edit: (data: Uint8Array) => void) {
    return this.serial(async () => {
      const before = await this.transfer(part);
      const next = before.slice();
      edit(next);
      if (before.every((v, i) => v === next[i])) return;
      await this.transfer(part, next);
      const actual = await this.transfer(part);
      if (!next.every((v, i) => v === actual[i]))
        throw new ReadbackMismatchError('The keyboard did not keep the ' + part + '.');
    });
  }
}
