import { ProtocolError, TimeoutError } from '@openkey/core';
import type { HidTransport } from '@openkey/hid';
import { allowed, Cmd, sectionOf } from './constants.js';
import { LIGHTS, lookup } from './models.js';

/** The tool's own example stores two macros; how many more fit is not known. */
export const MACROS = 2;
export const MACRO_BYTES = 513;
/** A table of 32 effects, the header of the one that is used, and its colours. */
export const LIGHT_BYTES = 512 + 4 + LIGHTS * 4;

export function crc(bytes: Uint8Array): number {
  let value = 0xffff;
  for (const byte of bytes) {
    value ^= byte << 8;
    for (let bit = 0; bit < 8; bit++)
      value = ((value << 1) ^ (value & 0x8000 ? 0x1021 : 0)) & 0xffff;
  }
  return value;
}

export const view = (b: Uint8Array) => new DataView(b.buffer, b.byteOffset, b.byteLength);

export function seal(b: Uint8Array): Uint8Array {
  b.fill(0, 6, 8);
  view(b).setUint16(6, crc(b), true);
  return b;
}

export function valid(b: Uint8Array): boolean {
  return b.length === 64 && view(b).getUint16(6, true) === crc(b.slice().fill(0, 6, 8));
}

export class Gk6xSession {
  private failed = false;
  private count = 0;

  constructor(
    readonly transport: HidTransport,
    private readonly timeout = 1000,
  ) {}

  private async exchange(command: number, page: number, section = 0, data?: Uint8Array, at = 0) {
    if (this.failed || !allowed(command, page, section))
      throw new ProtocolError(
        this.failed
          ? 'The keyboard stopped answering. Unplug it, plug it in and connect again.'
          : 'OpenKey does not send this to a GK6X keyboard.',
      );
    const out = new Uint8Array(64);
    out.set([command, page, section]);
    if (data) {
      const chunk = data.subarray(at, at + 56);
      view(out).setUint16(2, at, true);
      out[command === Cmd.LIGHTS ? 5 : 4] = chunk.length;
      out.set(chunk, 8);
    }
    try {
      this.transport.drainInput();
      await this.transport.sendOutputReport(0, seal(out));
      const end = Date.now() + this.timeout;
      while (Date.now() < end) {
        const answer = await this.transport.readInputReport(Math.max(1, end - Date.now()));
        if (!answer) break;
        // The keyboard also reports by itself, for example when a layer is chosen on it.
        if (answer[0] !== command) continue;
        if (!valid(answer) || (command === Cmd.ASK && (answer[1] !== page || answer[2] !== 1)))
          throw new ProtocolError('The keyboard gave an answer that does not add up.');
        return answer.slice(8);
      }
      throw new TimeoutError(
        'The keyboard did not answer. Unplug it, plug it in and connect again.',
      );
    } catch (error) {
      // Replies to consecutive chunks have no reliable sequence number.
      this.failed = true;
      throw error;
    }
  }

  async identify() {
    const size = await this.exchange(Cmd.ASK, 9);
    const count = size[0]! * size[1]!;
    if (!count || count * 4 > 65535) throw new ProtocolError('Invalid key buffer.');
    const fw = await this.exchange(Cmd.ASK, 1);
    const firmware = view(fw).getUint32(0, true);
    if (!firmware || (!fw[4] && !fw[5])) throw new ProtocolError('No running firmware.');
    const reply = await this.exchange(Cmd.ASK, 8);
    if (crc(reply.slice(0, 6)) !== view(reply).getUint16(6, true))
      throw new ProtocolError('Invalid model checksum.');
    const id = view(reply).getUint32(0, true);
    const board = await lookup(id, firmware, count);
    this.count = count;
    return { ...board, count, version: fw[5]! + '.' + fw[4]! };
  }

  /** Stores one kind of data of a layer anew. The keyboard cannot be asked for it afterwards. */
  async replace(command: number, page: number, data: Uint8Array) {
    const section = sectionOf(command);
    const fits =
      command === Cmd.LIGHTS
        ? data.length === LIGHT_BYTES
        : command === Cmd.MACROS
          ? data.length % MACRO_BYTES === 0 && data.length <= MACRO_BYTES * MACROS
          : data.length === this.count * 4;
    if (!this.count || !section || !allowed(command, page) || !fits)
      throw new ProtocolError('Invalid GK6X section.');
    await this.exchange(Cmd.CLEAR, page, section);
    // Data that ends with a full packet is followed by an empty one.
    for (let at = 0; at <= data.length; at += 56) await this.exchange(command, page, 0, data, at);
  }

  /** Switches to the base layer, after which the keyboard uses what was just stored. */
  async refresh() {
    await this.exchange(Cmd.LAYER, 1);
  }
}
