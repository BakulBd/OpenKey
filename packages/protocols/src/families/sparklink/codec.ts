import { ProtocolError, clamp } from '@openkey/core';
import type { Rgb } from '@openkey/core';
import {
  Kb2Cmd,
  SPARKLINK_CHECKSUM_SEED,
  SPARKLINK_FORBIDDEN_CMDS,
  SPARKLINK_FORBIDDEN_ORDERS,
  SPARKLINK_HEADER,
  SPARKLINK_POLLING_RATES,
  SPARKLINK_REPORT_SIZE,
} from './constants.js';

/** Computes the SparkLink KB2 8-bit checksum (`53 + header + len + cmd + lastPayloadByte`). */
export function sparkLinkChecksum(pkt: Uint8Array): number {
  const len = pkt[1] ?? 0;
  let sum = SPARKLINK_CHECKSUM_SEED + (pkt[0] ?? 0) + len + (pkt[2] ?? 0);
  if (len > 0 && len <= 60) sum += pkt[4 + len - 1] ?? 0;
  return sum & 0xff;
}

/** Builds a 64-byte SparkLink KB2 command packet with header `0x5C` and checksum. */
export function buildSparkLinkPacket(cmd: number, payload: ArrayLike<number>): Uint8Array {
  if (SPARKLINK_FORBIDDEN_CMDS.includes(cmd)) {
    throw new ProtocolError(`SparkLink command 0x${cmd.toString(16)} is not sent by OpenKey.`);
  }
  if (
    cmd === Kb2Cmd.CMD &&
    payload.length > 0 &&
    SPARKLINK_FORBIDDEN_ORDERS.includes(payload[0]!)
  ) {
    throw new ProtocolError(`SparkLink order ${payload[0]} is not sent by OpenKey.`);
  }
  if (payload.length > SPARKLINK_REPORT_SIZE - 4) {
    throw new ProtocolError(`SparkLink payload length ${payload.length} exceeds 60 bytes.`);
  }
  const pkt = new Uint8Array(SPARKLINK_REPORT_SIZE);
  pkt[0] = SPARKLINK_HEADER;
  pkt[1] = payload.length;
  pkt[2] = cmd & 0xff;
  for (let i = 0; i < payload.length; i++) pkt[4 + i] = payload[i]! & 0xff;
  pkt[3] = sparkLinkChecksum(pkt);
  return pkt;
}

export interface SparkLinkReply {
  cmd: number;
  errCode: number;
  /** Payload bytes starting at offset 4 (`data[0]` is `errCode`). */
  data: Uint8Array;
}

/** Parses a 64-byte SparkLink KB2 reply (`pkt[0] === 0x5C`, `pkt[2] === cmd | 0x80`). */
export function parseSparkLinkReply(pkt: Uint8Array): SparkLinkReply | null {
  if (pkt.length < 5 || pkt[0] !== SPARKLINK_HEADER) return null;
  const len = pkt[1]!;
  if (4 + len > pkt.length || len < 1) return null;
  const rawCmd = pkt[2]!;
  if ((rawCmd & 0x80) === 0) return null;
  return {
    cmd: rawCmd & 0x7f,
    errCode: pkt[4]!,
    data: pkt.slice(4, 4 + len),
  };
}

export interface SparkLinkSyncInfo {
  boardId: number;
  kbLayout: number;
  axisType: number;
  runMode: number;
  hwVersion: string;
  serial: string;
  fwVersion: string;
}

const UTF8 = new TextDecoder('utf-8');
const cleanAscii = (bytes: Uint8Array): string =>
  UTF8.decode(bytes)
    .replace(/\0.*$/, '')
    .replace(/[^\x20-\x7e]/g, '')
    .trim();

export function decodeSparkLinkSync(data: Uint8Array): SparkLinkSyncInfo {
  const view = new DataView(data.buffer, data.byteOffset, data.byteLength);
  const boardId = data.length >= 5 ? view.getUint32(1, true) : 0;
  const axisType = data[3] ?? 0;
  const kbLayout = data[4] ?? 0;
  const hwRaw = data.length >= 7 ? (data[6]! << 8) | data[5]! : 0;
  const runMode = data[7] ?? 0;
  const hwVersion =
    hwRaw > 0 && hwRaw < 1000
      ? `V${Math.floor(hwRaw / 100)}.${Math.floor((hwRaw % 100) / 10)}.${hwRaw % 10}`
      : hwRaw >= 1000
        ? `${Math.round((hwRaw * 256) / 1024)}KB`
        : '';
  const serial = data.length >= 25 ? cleanAscii(data.subarray(9, 25)) : '';
  const fwSlice =
    data.length >= 36 ? data.subarray(26, Math.min(54, data.length)) : new Uint8Array();
  const fwVersion = cleanAscii(fwSlice.subarray(0, 11));
  return { boardId, kbLayout, axisType, runMode, hwVersion, serial, fwVersion };
}

export interface SparkLinkGlobalDb {
  /** Global actuation distance in millimetres (wire unit is always microns = mm * 1000). */
  globalTouchTravelMm: number;
  pressDeadMm: number;
  releaseDeadMm: number;
}

/**
 * Decodes `Kb2Cmd.DB` (cmd 41) reply.
 * Wire bytes [3..4], [5..6], [7..8] are unsigned 16-bit little-endian microns (`mm * 1000`).
 */
export function decodeSparkLinkDb(data: Uint8Array): SparkLinkGlobalDb {
  const g = ((data[4] ?? 0) << 8) | (data[3] ?? 0);
  const pd = ((data[6] ?? 0) << 8) | (data[5] ?? 0);
  const rd = ((data[8] ?? 0) << 8) | (data[7] ?? 0);
  return {
    globalTouchTravelMm: g / 1000,
    pressDeadMm: pd / 1000,
    releaseDeadMm: rd / 1000,
  };
}

/**
 * Encodes `Kb2Cmd.DB` (cmd 41) write payload (15 bytes).
 *
 * Always writes microns (`Math.round(mm * 1000)`), fixing the scaling bug in Royal Kludge's own
 * web driver (`drive.rkgaming.com`), which multiplied by `10 ** decimalPlace` instead of `1000`
 * and sent 10×/100× too small values to the keyboard firmware.
 */
export function encodeSparkLinkDb(db: SparkLinkGlobalDb): Uint8Array {
  const out = new Uint8Array(15);
  const g = clamp(
    Math.round(Math.max(0.05, Math.min(4.0, db.globalTouchTravelMm)) * 1000),
    50,
    4000,
  );
  const pd = clamp(Math.round(Math.max(0, Math.min(1.0, db.pressDeadMm)) * 1000), 0, 1000);
  const rd = clamp(Math.round(Math.max(0, Math.min(1.0, db.releaseDeadMm)) * 1000), 0, 1000);
  out[0] = 1; // Write
  out[3] = g & 0xff;
  out[4] = (g >> 8) & 0xff;
  out[5] = pd & 0xff;
  out[6] = (pd >> 8) & 0xff;
  out[7] = rd & 0xff;
  out[8] = (rd >> 8) & 0xff;
  return out;
}

export interface SparkLinkPrgb {
  colors: Rgb[];
  lightSwitch: boolean;
  forward: boolean;
  superResponse: boolean;
  brightness: number;
  mode: number;
  speed: number;
  sleepDelay: number;
  staticLightMode: number;
}

export function decodeSparkLinkPrgb(data: Uint8Array): SparkLinkPrgb {
  const colors: Rgb[] = [];
  for (let i = 0; i < 7; i++) {
    const off = 5 + i * 4;
    colors.push({
      b: data[off] ?? 0,
      g: data[off + 1] ?? 0,
      r: data[off + 2] ?? 0,
    });
  }
  const flags = data[37] ?? 0;
  return {
    colors,
    lightSwitch: (flags & 1) !== 0,
    forward: (flags & 2) !== 0,
    superResponse: (flags & 16) !== 0,
    brightness: data[38] ?? 0,
    mode: data[39] ?? 0,
    speed: data[40] ?? 0,
    sleepDelay: data[41] ?? 0,
    staticLightMode: data[42] ?? 0,
  };
}

export function encodeSparkLinkPrgb(p: SparkLinkPrgb): Uint8Array {
  const out = new Uint8Array(43);
  out[0] = 1; // Write
  for (let i = 0; i < 7; i++) {
    const c = p.colors[i] ?? { r: 255, g: 255, b: 255 };
    const off = 5 + i * 4;
    out[off] = clamp(c.b, 0, 255);
    out[off + 1] = clamp(c.g, 0, 255);
    out[off + 2] = clamp(c.r, 0, 255);
    out[off + 3] = 0xff;
  }
  out[37] = (p.lightSwitch ? 1 : 0) | (p.forward ? 2 : 0) | (p.superResponse ? 16 : 0);
  out[38] = clamp(p.brightness, 0, 5);
  out[39] = clamp(p.mode, 0, 99);
  out[40] = clamp(p.speed, 0, 5);
  out[41] = clamp(p.sleepDelay, 0, 255);
  out[42] = clamp(p.staticLightMode, 0, 255);
  return out;
}

export function sparkLinkCodeToHz(code: number): number | undefined {
  return SPARKLINK_POLLING_RATES.find((r) => r.code === code)?.hz;
}

export function sparkLinkHzToCode(hz: number): number | undefined {
  return SPARKLINK_POLLING_RATES.find((r) => r.hz === hz)?.code;
}

/** Converts millimetres (0..4.0 mm) to the 0..255 ActuationStudio scale. */
export function sparkLinkMmToScale255(mm: number): number {
  if (mm <= 0) return 0;
  const bounded = Math.max(0, Math.min(4.0, mm));
  return clamp(Math.round((bounded * 255) / 4.0), 1, 255);
}

/** Converts 0..255 ActuationStudio scale to millimetres (rounded to 0.01 mm). */
export function scale255ToSparkLinkMm(v: number): number {
  if (v <= 0) return 0;
  const bounded = Math.max(0, Math.min(255, v));
  return Math.round(((bounded * 4.0) / 255) * 100) / 100;
}

export interface SparkLinkActuation {
  actuationPoint: number;
  rtDown: number;
  rtUp: number;
  continuous: boolean;
}
