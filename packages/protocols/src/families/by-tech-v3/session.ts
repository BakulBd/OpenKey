import { ProtocolError, TimeoutError } from '@openkey/core';
import type { Macro, Rgb } from '@openkey/core';
import type { HidTransport } from '@openkey/hid';
import {
  ASYNC_NOTIFY_CMDS,
  CMD_RETRIES,
  Cmd,
  DATA_MAX,
  DEFAULT_PRECISION_UM,
  FORBIDDEN_CMDS,
  HEADER_BYTES,
  InfoSub,
  ParamSub,
  REPLY_TIMEOUT_MS,
  REPORT_BYTES,
  REPORT_ID,
} from './constants.js';
import {
  buildFrame,
  decodeLightingPayload,
  encodeLightingPayload,
  encodeMacroBlob,
  verifyFrameChecksum,
} from './codec.js';
import type { LightingState } from './codec.js';

export interface ByTechV3SessionOptions {
  reportId?: number;
  timeoutMs?: number;
  retries?: number;
}

export interface KeyCodeEntry {
  pos: number;
  code: number;
}

export interface KeyRgbEntry {
  pos: number;
  color: Rgb;
}

export interface KeyDistanceEntry {
  pos: number;
  /** Raw firmware units (`um / precisionDistance`). */
  distanceRaw: number;
  global: number;
}

export interface KeyRtEntry {
  pos: number;
  enable: boolean;
  /** Raw firmware units (`um / precisionDistance`). */
  rtUpRaw: number;
  rtDownRaw: number;
  global: number;
}

const KEYS_PER_PACKET = 9; // 9 × 6 B = 54 B <= 56 B
const LIGHTS_PER_PACKET = 11; // 11 × 5 B = 55 B <= 56 B
const DIST_PER_PACKET = 11; // 11 × 5 B = 55 B <= 56 B
const RT_PER_PACKET = 6; // 6 × 8 B = 48 B <= 56 B

function chunk<T>(items: readonly T[], size: number): T[][] {
  const out: T[][] = [];
  for (let i = 0; i < items.length; i += size) out.push(items.slice(i, i + size));
  return out;
}

/**
 * Serialized BY Tech v3 wired HID session over Report ID 9 (63-byte Interrupt OUT/IN reports).
 * Every command carries a 1-byte one's-complement checksum; replies are matched by `(cmd, total, index)`
 * while skipping any unsolicited async notifications (`0xFE`, `0x94`, `0x98`).
 */
export class ByTechV3Session {
  private queue: Promise<unknown> = Promise.resolve();
  readonly reportId: number;
  private readonly timeoutMs: number;
  private readonly retries: number;

  constructor(
    readonly transport: HidTransport,
    opts: ByTechV3SessionOptions = {},
  ) {
    this.reportId = opts.reportId ?? REPORT_ID;
    this.timeoutMs = opts.timeoutMs ?? REPLY_TIMEOUT_MS;
    this.retries = opts.retries ?? CMD_RETRIES;
  }

  /** Sends one 63-byte frame and waits for the matching reply frame. */
  exchange(
    frame: Uint8Array,
    expectCmd = frame[0]!,
    expectTotal = frame[3]!,
    expectIndex = frame[4]!,
    attempts = this.retries,
  ): Promise<Uint8Array> {
    const run = async (): Promise<Uint8Array> => {
      const cmd = frame[0]!;
      if (FORBIDDEN_CMDS.has(cmd))
        throw new ProtocolError(
          `BY Tech v3 command 0x${cmd.toString(16)} is a calibration/sensor command; OpenKey never sends it.`,
        );
      if (cmd === Cmd.RESET_LAYER && (frame[5] ?? 0) === 0)
        throw new ProtocolError('BY Tech v3 factory reset is never sent by OpenKey.');

      for (let attempt = 0; attempt < attempts; attempt++) {
        this.transport.drainInput();
        await this.transport.sendOutputReport(this.reportId, frame);
        const deadline = Date.now() + this.timeoutMs;
        for (;;) {
          const left = deadline - Date.now();
          if (left <= 0) break;
          const reply = await this.transport.readInputReport(left);
          if (!reply) break;
          if (reply.length < REPORT_BYTES) continue;
          const rCmd = reply[0]!;
          if (ASYNC_NOTIFY_CMDS.has(rCmd)) continue;
          if (rCmd !== expectCmd) continue;
          if (reply[3] !== expectTotal || reply[4] !== expectIndex) continue;
          if (!verifyFrameChecksum(reply, this.reportId))
            throw new ProtocolError(
              `BY Tech v3 reply checksum mismatch for command 0x${expectCmd.toString(16)}.`,
            );
          return reply;
        }
      }
      throw new TimeoutError(
        `No reply to BY Tech v3 command 0x${expectCmd.toString(16)} (sub 0x${frame[1]!.toString(16)}).`,
      );
    };

    const p = this.queue.then(run, run);
    this.queue = p.catch(() => undefined);
    return p;
  }

  /** `GET_INFO (82 01)`: reads the 6-byte device UUID. */
  async getUuid(): Promise<Uint8Array> {
    const f = buildFrame({
      cmd: Cmd.GET_INFO,
      sub: InfoSub.UUID,
      lengthField: 6,
      reportId: this.reportId,
    });
    const r = await this.exchange(f, Cmd.GET_INFO, 1, 0);
    return r.slice(HEADER_BYTES, HEADER_BYTES + 6);
  }

  /** `GET_INFO (82 02)`: reads the 16-bit little-endian firmware version. */
  async getFirmwareVersion(): Promise<number> {
    const f = buildFrame({
      cmd: Cmd.GET_INFO,
      sub: InfoSub.FIRMWARE_VERSION,
      lengthField: 1,
      reportId: this.reportId,
    });
    const r = await this.exchange(f, Cmd.GET_INFO, 1, 0);
    return (r[HEADER_BYTES]! | (r[HEADER_BYTES + 1]! << 8)) & 0xffff;
  }

  /** `GET_INFO (82 06 / 82 08)`: reads actuation / RT step precision in µm (default 10 µm). */
  async getPrecision(): Promise<{ distance: number; rt: number }> {
    const rtReply = await this.exchange(
      buildFrame({ cmd: Cmd.GET_INFO, sub: InfoSub.PRECISION_RT, reportId: this.reportId }),
      Cmd.GET_INFO,
      1,
      0,
    ).catch(() => null);
    const rt = rtReply?.[HEADER_BYTES] || DEFAULT_PRECISION_UM;
    const distReply = await this.exchange(
      buildFrame({ cmd: Cmd.GET_INFO, sub: InfoSub.PRECISION_DISTANCE, reportId: this.reportId }),
      Cmd.GET_INFO,
      1,
      0,
    ).catch(() => null);
    const rawDist = distReply?.[HEADER_BYTES] ?? 0;
    const distance = rawDist > 0 ? rawDist : rt;
    return { distance, rt };
  }

  /** `GET_PARAM (84 01)`: reads current lighting mode, color, mix flag, brightness, speed. */
  async getLighting(sub: number = ParamSub.LIGHTING): Promise<LightingState> {
    const f = buildFrame({
      cmd: Cmd.GET_PARAM,
      sub,
      reportId: this.reportId,
    });
    const r = await this.exchange(f, Cmd.GET_PARAM, 1, 0);
    return decodeLightingPayload(r.subarray(HEADER_BYTES));
  }

  /** `SET_PARAM (04 01)`: writes lighting mode, color, mix flag, brightness, speed. */
  async setLighting(state: LightingState, sub: number = ParamSub.LIGHTING): Promise<void> {
    const f = buildFrame({
      cmd: Cmd.SET_PARAM,
      sub,
      data: encodeLightingPayload(state),
      reportId: this.reportId,
    });
    await this.exchange(f, Cmd.SET_PARAM, 1, 0);
  }

  /** `GET_CUSTOM_LIGHT (86)`: reads per-key RGB colours for the given firmware positions. */
  async getCustomLight(positions: readonly number[]): Promise<Map<number, Rgb>> {
    const out = new Map<number, Rgb>();
    for (const batch of chunk(positions, LIGHTS_PER_PACKET)) {
      const data: number[] = [];
      for (const pos of batch) data.push((pos >> 8) & 0xff, pos & 0xff);
      const f = buildFrame({
        cmd: Cmd.GET_CUSTOM_LIGHT,
        data,
        reportId: this.reportId,
      });
      const r = await this.exchange(f, Cmd.GET_CUSTOM_LIGHT, 1, 0);
      for (let i = 0; i < batch.length; i++) {
        const off = HEADER_BYTES + i * 5;
        if (off + 5 > CHECKSUM_BOUND) break;
        const pos = (r[off]! << 8) | r[off + 1]!;
        out.set(pos, { r: r[off + 2]!, g: r[off + 3]!, b: r[off + 4]! });
      }
    }
    return out;
  }

  /** `SET_CUSTOM_LIGHT (06)`: writes per-key RGB colours in 11-key (55-byte) packets. */
  async setCustomLight(entries: readonly KeyRgbEntry[]): Promise<void> {
    if (entries.length === 0) return;
    const batches = chunk(entries, LIGHTS_PER_PACKET);
    const total = batches.length;
    for (let idx = 0; idx < total; idx++) {
      const data: number[] = [];
      for (const e of batches[idx]!) {
        data.push(
          (e.pos >> 8) & 0xff,
          e.pos & 0xff,
          e.color.r & 0xff,
          e.color.g & 0xff,
          e.color.b & 0xff,
        );
      }
      const f = buildFrame({
        cmd: Cmd.SET_CUSTOM_LIGHT,
        total,
        index: idx,
        data,
        reportId: this.reportId,
      });
      await this.exchange(f, Cmd.SET_CUSTOM_LIGHT, total, idx);
    }
  }

  /** `GET_KEYS (83)`: reads 32-bit keycodes for the given layer and firmware positions. */
  async getKeys(layer: number, positions: readonly number[]): Promise<Map<number, number>> {
    const out = new Map<number, number>();
    for (const batch of chunk(positions, KEYS_PER_PACKET)) {
      const data: number[] = [];
      for (const pos of batch) data.push((pos >> 8) & 0xff, pos & 0xff);
      const f = buildFrame({
        cmd: Cmd.GET_KEYS,
        sub: layer,
        data,
        reportId: this.reportId,
      });
      const r = await this.exchange(f, Cmd.GET_KEYS, 1, 0);
      for (let i = 0; i < batch.length; i++) {
        const off = HEADER_BYTES + i * 6;
        if (off + 6 > CHECKSUM_BOUND) break;
        const pos = (r[off]! << 8) | r[off + 1]!;
        const code =
          ((r[off + 2]! << 24) | (r[off + 3]! << 16) | (r[off + 4]! << 8) | r[off + 5]!) >>> 0;
        out.set(pos, code);
      }
    }
    return out;
  }

  /** `SET_KEYS (03)`: writes 32-bit keycodes in 9-key (54-byte) packets for the given layer. */
  async setKeys(layer: number, entries: readonly KeyCodeEntry[]): Promise<void> {
    for (const batch of chunk(entries, KEYS_PER_PACKET)) {
      const data: number[] = [];
      for (const e of batch) {
        const c = e.code >>> 0;
        data.push(
          (e.pos >> 8) & 0xff,
          e.pos & 0xff,
          (c >>> 24) & 0xff,
          (c >>> 16) & 0xff,
          (c >>> 8) & 0xff,
          c & 0xff,
        );
      }
      const f = buildFrame({
        cmd: Cmd.SET_KEYS,
        sub: layer,
        data,
        reportId: this.reportId,
      });
      await this.exchange(f, Cmd.SET_KEYS, 1, 0);
    }
  }

  /** `SET_MACRO (05)`: writes the binary macro blob in 56-byte chunks. */
  async setMacros(macros: readonly Macro[]): Promise<void> {
    const blob = encodeMacroBlob(macros);
    if (blob.length === 0) return;
    const packets: Uint8Array[] = [];
    for (let off = 0; off < blob.length; off += DATA_MAX)
      packets.push(blob.subarray(off, Math.min(off + DATA_MAX, blob.length)));
    const total = packets.length;
    for (let idx = 0; idx < total; idx++) {
      const f = buildFrame({
        cmd: Cmd.SET_MACRO,
        total,
        index: idx,
        data: packets[idx]!,
        reportId: this.reportId,
      });
      await this.exchange(f, Cmd.SET_MACRO, total, idx);
    }
  }

  /** `GET_PARAM (84 15)` / `SET_PARAM (04 15)`: Win key lock. */
  async getWinLock(): Promise<boolean> {
    const f = buildFrame({ cmd: Cmd.GET_PARAM, sub: ParamSub.WIN_LOCK, reportId: this.reportId });
    const r = await this.exchange(f, Cmd.GET_PARAM, 1, 0);
    return r[HEADER_BYTES] === 1;
  }

  async setWinLock(locked: boolean): Promise<void> {
    const f = buildFrame({
      cmd: Cmd.SET_PARAM,
      sub: ParamSub.WIN_LOCK,
      data: [locked ? 1 : 0],
      reportId: this.reportId,
    });
    await this.exchange(f, Cmd.SET_PARAM, 1, 0);
  }

  /** `GET_PARAM (84 11)` / `SET_PARAM (04 11)`: OS mode (false = Windows, true = Mac). */
  async getOsMode(): Promise<boolean> {
    const f = buildFrame({ cmd: Cmd.GET_PARAM, sub: ParamSub.OS_MODE, reportId: this.reportId });
    const r = await this.exchange(f, Cmd.GET_PARAM, 1, 0);
    return r[HEADER_BYTES] === 1;
  }

  async setOsMode(mac: boolean): Promise<void> {
    const f = buildFrame({
      cmd: Cmd.SET_PARAM,
      sub: ParamSub.OS_MODE,
      data: [mac ? 1 : 0],
      reportId: this.reportId,
    });
    await this.exchange(f, Cmd.SET_PARAM, 1, 0);
  }

  /** `GET_PARAM (84 17)` / `SET_PARAM (04 17)`: polling rate level (0=1k, 6=2k, 5=4k, 4=8k). */
  async getPollingLevel(): Promise<number> {
    const f = buildFrame({
      cmd: Cmd.GET_PARAM,
      sub: ParamSub.POLLING_LEVEL,
      lengthField: 1,
      reportId: this.reportId,
    });
    const r = await this.exchange(f, Cmd.GET_PARAM, 1, 0);
    return r[HEADER_BYTES] ?? 0;
  }

  async setPollingLevel(level: number, attempts?: number): Promise<void> {
    const f = buildFrame({
      cmd: Cmd.SET_PARAM,
      sub: ParamSub.POLLING_LEVEL,
      data: [level & 0xff],
      reportId: this.reportId,
    });
    await this.exchange(f, Cmd.SET_PARAM, 1, 0, attempts);
  }

  /** `GET_DISTANCE (93)`: reads actuation distance for the given firmware positions. */
  async getActuation(positions: readonly number[]): Promise<Map<number, KeyDistanceEntry>> {
    const out = new Map<number, KeyDistanceEntry>();
    for (const batch of chunk(positions, DIST_PER_PACKET)) {
      const data: number[] = [];
      for (const pos of batch) data.push((pos >> 8) & 0xff, pos & 0xff);
      const f = buildFrame({
        cmd: Cmd.GET_DISTANCE,
        data,
        reportId: this.reportId,
      });
      const r = await this.exchange(f, Cmd.GET_DISTANCE, 1, 0);
      for (let i = 0; i < batch.length; i++) {
        const off = HEADER_BYTES + i * 5;
        if (off + 5 > CHECKSUM_BOUND) break;
        const pos = (r[off]! << 8) | r[off + 1]!;
        const distanceRaw = (r[off + 2]! << 8) | r[off + 3]!;
        const global = r[off + 4]!;
        out.set(pos, { pos, distanceRaw, global });
      }
    }
    return out;
  }

  /** `SET_DISTANCE (13)`: writes actuation distance in 11-key (55-byte) packets. */
  async setActuation(entries: readonly KeyDistanceEntry[], profile = 0): Promise<void> {
    for (const batch of chunk(entries, DIST_PER_PACKET)) {
      const data: number[] = [];
      for (const e of batch) {
        data.push(
          (e.pos >> 8) & 0xff,
          e.pos & 0xff,
          (e.distanceRaw >> 8) & 0xff,
          e.distanceRaw & 0xff,
          e.global & 0xff,
        );
      }
      const f = buildFrame({
        cmd: Cmd.SET_DISTANCE,
        sub: profile,
        data,
        reportId: this.reportId,
      });
      await this.exchange(f, Cmd.SET_DISTANCE, 1, 0);
    }
  }

  /** `GET_RT (99)`: reads Rapid Trigger settings for the given firmware positions. */
  async getRapidTrigger(positions: readonly number[]): Promise<Map<number, KeyRtEntry>> {
    const out = new Map<number, KeyRtEntry>();
    for (const batch of chunk(positions, RT_PER_PACKET)) {
      const data: number[] = [];
      for (const pos of batch) data.push((pos >> 8) & 0xff, pos & 0xff);
      const f = buildFrame({
        cmd: Cmd.GET_RT,
        data,
        reportId: this.reportId,
      });
      const r = await this.exchange(f, Cmd.GET_RT, 1, 0);
      for (let i = 0; i < batch.length; i++) {
        const off = HEADER_BYTES + i * 8;
        if (off + 8 > CHECKSUM_BOUND) break;
        const pos = (r[off]! << 8) | r[off + 1]!;
        const enable = r[off + 2]! !== 0;
        const rtUpRaw = (r[off + 3]! << 8) | r[off + 4]!;
        const rtDownRaw = (r[off + 5]! << 8) | r[off + 6]!;
        const global = r[off + 7]!;
        out.set(pos, { pos, enable, rtUpRaw, rtDownRaw, global });
      }
    }
    return out;
  }

  /** `SET_RT (19)`: writes Rapid Trigger settings in 6-key (48-byte) packets. */
  async setRapidTrigger(entries: readonly KeyRtEntry[], profile = 0): Promise<void> {
    for (const batch of chunk(entries, RT_PER_PACKET)) {
      const data: number[] = [];
      for (const e of batch) {
        data.push(
          (e.pos >> 8) & 0xff,
          e.pos & 0xff,
          e.enable ? 1 : 0,
          (e.rtUpRaw >> 8) & 0xff,
          e.rtUpRaw & 0xff,
          (e.rtDownRaw >> 8) & 0xff,
          e.rtDownRaw & 0xff,
          e.global & 0xff,
        );
      }
      const f = buildFrame({
        cmd: Cmd.SET_RT,
        sub: profile,
        data,
        reportId: this.reportId,
      });
      await this.exchange(f, Cmd.SET_RT, 1, 0);
    }
  }

  /** `RESET_LAYER (11 <layer> 00 01 00 01 01)`: restores one keymap layer to factory defaults. */
  async resetLayer(layer: number): Promise<void> {
    const f = buildFrame({
      cmd: Cmd.RESET_LAYER,
      sub: layer & 0xff,
      data: [1],
      reportId: this.reportId,
    });
    await this.exchange(f, Cmd.RESET_LAYER, 1, 0);
  }
}

const CHECKSUM_BOUND = HEADER_BYTES + DATA_MAX;
