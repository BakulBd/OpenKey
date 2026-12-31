import { MalformedResponseError, ProtocolError, TimeoutError, u16le } from '@openkey/core';
import type { HidTransport } from '@openkey/hid';
import {
  ALLOWED_SUBS,
  MACRO_BYTES,
  SDCX_ASYNC_LIGHT,
  SDCX_BULK_DATA_AT,
  SDCX_CHUNK_BYTES,
  SDCX_GROUP,
  SDCX_KEY_BYTES,
  SDCX_LIGHT_BLOCK_BYTES,
  SDCX_REPLY_MARK,
  SDCX_REPORT_BYTES,
  SDCX_RGB_BYTES,
  Sub,
} from './constants.js';

export const REPLY_MS = 1000;

export const le16 = (v: number): [lo: number, hi: number] => [v & 0xff, (v >> 8) & 0xff];

/** Device status returned by command 0x05; serial number bytes (21..42) are never read. */
export interface SdcxDeviceConfig {
  version: number;
  pid: number;
  firmware: number;
  workMode: number;
  linkStatus: number;
  battery: number;
  charge: number;
  profileCnt: number;
  profile: number;
  layerCnt: number;
  layer: number;
  /** Present only when the reply length byte is at least 16. */
  autoSleepTime?: number;
}

export function parseDeviceConfig(reply: Uint8Array): SdcxDeviceConfig {
  if (
    reply.length !== SDCX_REPORT_BYTES ||
    reply[0] !== SDCX_REPLY_MARK ||
    reply[1] !== Sub.GET_CONFIG
  ) {
    throw new MalformedResponseError('Unexpected reply header for SDCX device config.');
  }
  const len = reply[2]!;
  if (len < 14 || len > reply.length - 5) {
    throw new MalformedResponseError('Invalid keypad configuration length.');
  }
  const payload = reply.subarray(5, 43);
  if (payload[13]! >= payload[12]!) throw new MalformedResponseError('Invalid keypad layers.');
  if (payload[10] && payload[11]! >= payload[10]) {
    throw new MalformedResponseError('Invalid keypad profile.');
  }
  const hasSleep = len >= 16;
  return {
    version: u16le(payload, 0),
    pid: u16le(payload, 2),
    firmware: u16le(payload, 4),
    workMode: payload[6]!,
    linkStatus: payload[7]!,
    battery: payload[8]!,
    charge: payload[9]!,
    profileCnt: payload[10]!,
    profile: payload[11]!,
    layerCnt: payload[12]!,
    layer: payload[13]!,
    ...(hasSleep ? { autoSleepTime: u16le(payload, 14) } : {}),
  };
}

/**
 * Serialised 64-byte report-0 HID session for SDCX keypads.
 * One command is in flight at a time so multi-chunk writes wait for each 0xAA reply before sending
 * the next chunk, and unsolicited 0xAA 0xFA lighting notifications are skipped.
 */
export class SdcxSession {
  private queue: Promise<unknown> = Promise.resolve();
  private readonly timeoutMs: number;
  private readonly pending = new Set<number>();

  constructor(
    readonly transport: HidTransport,
    opts: { timeoutMs?: number } = {},
  ) {
    this.timeoutMs = opts.timeoutMs ?? REPLY_MS;
  }

  request(
    sub: number,
    payload: readonly number[] = [],
    group: number = SDCX_GROUP,
  ): Promise<Uint8Array> {
    if (group !== SDCX_GROUP || !ALLOWED_SUBS.has(sub)) {
      return Promise.reject(
        new ProtocolError(
          `OpenKey never sends command 0x${group.toString(16)}/0x${sub.toString(16)} to this keypad.`,
        ),
      );
    }
    if (payload.length > SDCX_REPORT_BYTES - 2) {
      return Promise.reject(new ProtocolError('Too much data for one 64-byte packet.'));
    }
    const run = async (): Promise<Uint8Array> => {
      // No sequence number. A failed exchange keeps its command quarantined.
      if (this.pending.has(sub)) throw new TimeoutError('Reconnect the keypad before retrying.');
      this.pending.add(sub);
      const out = new Uint8Array(SDCX_REPORT_BYTES);
      out[0] = group;
      out[1] = sub;
      out.set(payload, 2);
      // Drop any late reply from an earlier timed-out command before sending the next request.
      this.transport.drainInput();
      await this.transport.sendOutputReport(0, out);
      const deadline = Date.now() + this.timeoutMs;
      for (let left = this.timeoutMs; left > 0; left = deadline - Date.now()) {
        const reply = await this.transport.readInputReport(left);
        if (!reply) break;
        if (reply.length !== SDCX_REPORT_BYTES) {
          throw new MalformedResponseError('Expected a 64-byte keypad reply.');
        }
        if (reply[0] === SDCX_REPLY_MARK && reply[1] === SDCX_ASYNC_LIGHT) continue;
        if (reply[0] === SDCX_REPLY_MARK && reply[1] === sub) {
          this.pending.delete(sub);
          return reply;
        }
      }
      throw new TimeoutError('The keypad did not answer in time.');
    };
    const p = this.queue.then(run, run);
    this.queue = p.catch(() => undefined);
    return p;
  }

  async getConfig(): Promise<SdcxDeviceConfig> {
    return parseDeviceConfig(await this.request(Sub.GET_CONFIG));
  }

  async getLightBlock(): Promise<Uint8Array> {
    const r = await this.request(Sub.GET_LIGHT);
    if (r.length < 5 + SDCX_LIGHT_BLOCK_BYTES) {
      throw new MalformedResponseError('SDCX light config reply is too short.');
    }
    return r.slice(5, 5 + SDCX_LIGHT_BLOCK_BYTES);
  }

  async setLightBlock(block: Uint8Array): Promise<void> {
    if (block.length !== SDCX_LIGHT_BLOCK_BYTES) {
      throw new ProtocolError(`Expected ${SDCX_LIGHT_BLOCK_BYTES}-byte lighting block.`);
    }
    await this.request(Sub.SET_LIGHT, [SDCX_LIGHT_BLOCK_BYTES, 0, 0, ...block]);
  }

  async getModeDefaults(mode: number): Promise<Uint8Array> {
    if (!Number.isInteger(mode) || mode < 0 || mode > 255) {
      throw new ProtocolError('Invalid lighting mode.');
    }
    const r = await this.request(Sub.GET_MODE_DEFAULTS, [0, 0, 0, 1, 0, mode]);
    if (r.length < 5 + SDCX_LIGHT_BLOCK_BYTES) {
      throw new MalformedResponseError('SDCX mode defaults reply is too short.');
    }
    return r.slice(5, 5 + SDCX_LIGHT_BLOCK_BYTES);
  }

  async readKeymap(layer: number, keyIndexMax: number): Promise<Uint8Array> {
    const total = keyIndexMax * SDCX_KEY_BYTES;
    const out = new Uint8Array(total);
    for (let off = 0; off < total; off += SDCX_CHUNK_BYTES) {
      const take = Math.min(SDCX_CHUNK_BYTES, total - off);
      const r = await this.request(Sub.GET_KEYMAP, [58, ...le16(off), 0, layer]);
      if (r.length < SDCX_BULK_DATA_AT + take) {
        throw new MalformedResponseError('SDCX keymap reply is too short.');
      }
      out.set(r.subarray(SDCX_BULK_DATA_AT, SDCX_BULK_DATA_AT + take), off);
    }
    return out;
  }

  async writeKeymapBulk(layer: number, data: Uint8Array): Promise<void> {
    for (let off = 0; off < data.length; off += SDCX_CHUNK_BYTES) {
      const part = data.subarray(off, Math.min(off + SDCX_CHUNK_BYTES, data.length));
      // Wire byte 2 holds chunk length + 3 (59 for full 56-byte chunks, (total % 56) + 3 at end).
      await this.request(Sub.SET_KEYMAP_BULK, [
        part.length + 3,
        ...le16(off),
        0,
        layer,
        0,
        ...part,
      ]);
    }
  }

  async writeSingleKey(layer: number, index: number, entry: readonly number[]): Promise<void> {
    if (entry.length !== SDCX_KEY_BYTES) {
      throw new ProtocolError(`Expected ${SDCX_KEY_BYTES}-byte keymap entry.`);
    }
    await this.request(Sub.SET_KEY_SINGLE, [
      7,
      ...le16(index * SDCX_KEY_BYTES),
      0,
      layer,
      0,
      ...entry,
    ]);
  }

  async readPerKeyRgb(keyIndexMax: number): Promise<Uint8Array> {
    const total = keyIndexMax * SDCX_RGB_BYTES;
    const out = new Uint8Array(total);
    for (let off = 0; off < total; off += SDCX_CHUNK_BYTES) {
      const take = Math.min(SDCX_CHUNK_BYTES, total - off);
      const r = await this.request(Sub.GET_PER_KEY_RGB, [58, ...le16(off)]);
      if (r.length < SDCX_BULK_DATA_AT + take) {
        throw new MalformedResponseError('SDCX per-key RGB reply is too short.');
      }
      out.set(r.subarray(SDCX_BULK_DATA_AT, SDCX_BULK_DATA_AT + take), off);
    }
    return out;
  }

  async writePerKeyRgbBulk(data: Uint8Array): Promise<void> {
    for (let off = 0; off < data.length; off += SDCX_CHUNK_BYTES) {
      const part = data.subarray(off, Math.min(off + SDCX_CHUNK_BYTES, data.length));
      await this.request(Sub.SET_PER_KEY_RGB_BULK, [
        part.length + 3,
        ...le16(off),
        0,
        0,
        0,
        ...part,
      ]);
    }
  }

  async writeSingleKeyRgb(index: number, r: number, g: number, b: number): Promise<void> {
    await this.request(Sub.SET_PER_KEY_RGB_SINGLE, [
      3,
      ...le16(index * SDCX_RGB_BYTES),
      0,
      0,
      0,
      r & 0xff,
      g & 0xff,
      b & 0xff,
    ]);
  }

  async readArea(sub: typeof Sub.GET_FACTORY | typeof Sub.GET_MACROS): Promise<Uint8Array> {
    const out = new Uint8Array(sub === Sub.GET_FACTORY ? 576 : MACRO_BYTES);
    for (let off = 0; off < out.length; off += SDCX_CHUNK_BYTES) {
      const count = Math.min(SDCX_CHUNK_BYTES, out.length - off);
      const length = sub === Sub.GET_FACTORY ? SDCX_CHUNK_BYTES : count;
      const reply = await this.request(sub, [length, ...le16(off)]);
      out.set(reply.subarray(SDCX_BULK_DATA_AT, SDCX_BULK_DATA_AT + count), off);
    }
    return out;
  }

  async writeMacros(area: Uint8Array): Promise<void> {
    if (area.length !== MACRO_BYTES) throw new ProtocolError('Invalid macro area size.');
    for (let off = 0; off < area.length; off += 59) {
      const part = area.subarray(off, off + 59);
      await this.request(Sub.SET_MACROS, [part.length, ...le16(off), ...part]);
    }
  }

  async setAutoSleep(seconds: number): Promise<void> {
    await this.request(Sub.SET_AUTO_SLEEP, [2, 0, 0, ...le16(seconds)]);
  }
}
