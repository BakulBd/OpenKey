import { ProtocolError, clamp, modifierBitForUsage } from '@openkey/core';
import type { KeyAction, Macro, MacroPlayMode, MouseAction, Rgb } from '@openkey/core';
import {
  BRIGHTNESS_MAX,
  BRIGHTNESS_MIN,
  CHECKSUM_INDEX,
  DATA_MAX,
  DEFAULT_PRECISION_UM,
  HEADER_BYTES,
  MIX_COLOR_FLAG,
  REPORT_BYTES,
  REPORT_ID,
  SPEED_MAX,
  SPEED_MIN,
  TRAVEL_MAX_UM,
} from './constants.js';

/** Checksum of a 63-byte BY Tech v3 report: `255 - ((reportId + sum(bytes[0..61])) & 0xFF)`. */
export function frameChecksum(frame: Uint8Array, reportId = REPORT_ID): number {
  let sum = reportId;
  for (let i = 0; i < CHECKSUM_INDEX; i++) sum += frame[i] ?? 0;
  return (0xff - (sum & 0xff)) & 0xff;
}

export function verifyFrameChecksum(frame: Uint8Array, reportId = REPORT_ID): boolean {
  return frame.length >= REPORT_BYTES && frame[CHECKSUM_INDEX] === frameChecksum(frame, reportId);
}

export interface FrameParams {
  cmd: number;
  sub?: number;
  sub2?: number;
  total?: number;
  index?: number;
  data?: readonly number[] | Uint8Array;
  /** Explicit header byte[5] length field when it differs from `data.length` (e.g. GET_INFO UUID = 6). */
  lengthField?: number;
  reportId?: number;
}

/** Builds a 63-byte BY Tech v3 command frame with header and checksum. */
export function buildFrame({
  cmd,
  sub = 0,
  sub2 = 0,
  total = 1,
  index = 0,
  data = [],
  lengthField,
  reportId = REPORT_ID,
}: FrameParams): Uint8Array {
  if (data.length > DATA_MAX)
    throw new ProtocolError(`BY Tech v3 frame payload ${data.length} exceeds ${DATA_MAX} bytes.`);
  const out = new Uint8Array(REPORT_BYTES);
  out[0] = cmd & 0xff;
  out[1] = sub & 0xff;
  out[2] = sub2 & 0xff;
  out[3] = total & 0xff;
  out[4] = index & 0xff;
  out[5] = (lengthField ?? data.length) & 0xff;
  for (let i = 0; i < data.length; i++) out[HEADER_BYTES + i] = data[i]! & 0xff;
  out[CHECKSUM_INDEX] = frameChecksum(out, reportId);
  return out;
}

/** Six-byte identity as lowercase space-separated hex, e.g. `"11 00 00 00 00 1d"`. */
export function identityHex(id: Uint8Array): string {
  return [...id.subarray(0, 6)].map((b) => b.toString(16).padStart(2, '0')).join(' ');
}

/** Decodes 6-byte big-endian UUID to its unsigned 48-bit integer value. */
export function uuidNumber(id: Uint8Array): number {
  let n = 0;
  for (let i = 0; i < 6; i++) n = n * 256 + (id[i] ?? 0);
  return n;
}

export interface LightingState {
  mode: number;
  colorful: boolean;
  color: Rgb;
  brightness: number;
  speed: number;
}

export function encodeLightingPayload(s: LightingState): number[] {
  return [
    s.mode & 0xff,
    s.colorful ? MIX_COLOR_FLAG : 0,
    clamp(s.color.r, 0, 255),
    clamp(s.color.g, 0, 255),
    clamp(s.color.b, 0, 255),
    clamp(s.brightness, BRIGHTNESS_MIN, BRIGHTNESS_MAX),
    clamp(s.speed, SPEED_MIN, SPEED_MAX),
  ];
}

export function decodeLightingPayload(data: Uint8Array): LightingState {
  return {
    mode: data[0] ?? 0,
    colorful: (data[1] ?? 0) === MIX_COLOR_FLAG,
    color: { r: data[2] ?? 0, g: data[3] ?? 0, b: data[4] ?? 0 },
    brightness: clamp(data[5] ?? 0, BRIGHTNESS_MIN, BRIGHTNESS_MAX),
    speed: clamp(data[6] ?? 0, SPEED_MIN, SPEED_MAX),
  };
}

const KEY_TYPE = {
  KEYBOARD: 0x00,
  MOUSE: 0x01,
  MEDIA: 0x02,
  MACRO: 0x03,
  SPECIAL: 0x07,
  LIGHTING: 0x08,
  FN: 0x0d,
} as const;

const MOUSE_CODES: Partial<Record<MouseAction, number>> = {
  left: 1,
  right: 2,
  middle: 3,
  back: 4,
  forward: 5,
};

const MACRO_MODE_ENCODE: Record<MacroPlayMode, number> = {
  once: 4,
  repeat: 4,
  toggle: 1,
  'while-held': 2,
};

export const SPECIAL_ACTIONS: readonly { code: number; label: string }[] = [
  { code: 0x07000001, label: 'Win key lock' },
  { code: 0x0700000b, label: 'Lighting on / off' },
  { code: 0x08000100, label: 'Next lighting effect' },
  { code: 0x08000200, label: 'Previous lighting effect' },
  { code: 0x08030100, label: 'Brightness up' },
  { code: 0x08030200, label: 'Brightness down' },
  { code: 0x08040100, label: 'Lighting speed up' },
  { code: 0x08040200, label: 'Lighting speed down' },
];

const FN_LABELS: Record<number, string> = {
  0x0d000000: 'Fn',
  0x0d010000: 'Fn1',
};

/** True when a 32-bit keycode is a firmware Fn layer key (protected from accidental overwrite). */
export function isFnCode(code: number): boolean {
  return code >>> 24 === KEY_TYPE.FN;
}

/** Encodes a protocol-neutral KeyAction to a 32-bit big-endian BY Tech v3 keycode. */
export function encodeAction(a: KeyAction, current: number): number {
  switch (a.kind) {
    case 'disabled':
      return 0;
    case 'keyboard': {
      const mods = a.modifiers & 0xff;
      const bit = modifierBitForUsage(a.usage);
      if (bit !== undefined) return ((mods | bit) << 16) >>> 0;
      if (a.usage < 0 || a.usage > 0xff) throw new ProtocolError('Key usage out of range.');
      if (!a.usage && !mods) throw new ProtocolError('A key needs a key or a modifier.');
      return ((mods << 16) | a.usage) >>> 0;
    }
    case 'consumer':
      if (a.usage < 1 || a.usage > 0xffff) throw new ProtocolError('Media usage out of range.');
      return ((KEY_TYPE.MEDIA << 24) | a.usage) >>> 0;
    case 'mouse': {
      const n = MOUSE_CODES[a.action];
      if (!n) throw new ProtocolError(`This keyboard has no “${a.action}” mouse function.`);
      return ((KEY_TYPE.MOUSE << 24) | (n << 16) | 0x0100) >>> 0;
    }
    case 'macro': {
      if (a.index < 0 || a.index > 255) throw new ProtocolError('Macro index out of range.');
      const modeByte = MACRO_MODE_ENCODE[a.mode] ?? 4;
      const count = a.mode === 'once' ? 1 : clamp(a.repeat || 1, 1, 255);
      return ((KEY_TYPE.MACRO << 24) | (modeByte << 16) | (count << 8) | (a.index & 0xff)) >>> 0;
    }
    case 'special':
      if (!SPECIAL_ACTIONS.some((s) => s.code === a.code) && a.code !== current)
        throw new ProtocolError(`Function 0x${a.code.toString(16)} is not offered.`);
      return a.code >>> 0;
    case 'raw': {
      const code = a.bytes.reduce((v, b) => (v << 8) | (b & 0xff), 0) >>> 0;
      if (a.bytes.length !== 4 || code !== current)
        throw new ProtocolError('Only an unchanged keyboard code can be written back as raw.');
      return code;
    }
    default:
      throw new ProtocolError(`BY Tech v3 key maps cannot hold “${a.kind}”.`);
  }
}

/** Decodes a 32-bit big-endian BY Tech v3 keycode into a KeyAction. */
export function decodeAction(code: number): KeyAction {
  const u = code >>> 0;
  const type = u >>> 24;
  const b1 = (u >>> 16) & 0xff;
  const b2 = (u >>> 8) & 0xff;
  const b3 = u & 0xff;
  const low = u & 0xffff;

  if (u === 0) return { kind: 'disabled' };
  if (type === KEY_TYPE.KEYBOARD) {
    if (b2 === 0 && b3 === 0 && b1 !== 0) {
      const bit = b1 & -b1;
      return { kind: 'keyboard', usage: 0xe0 + Math.log2(bit), modifiers: b1 & ~bit };
    }
    if (b2 === 0) return { kind: 'keyboard', usage: b3, modifiers: b1 };
    // Dareu's combination presets place the key usage in byte 2 when byte 3 is 0 (e.g. 0x00010600 = LCtrl+C).
    if (b3 === 0) return { kind: 'keyboard', usage: b2, modifiers: b1 };
  }
  if (type === KEY_TYPE.MEDIA && b1 === 0) return { kind: 'consumer', usage: low };
  if (type === KEY_TYPE.MOUSE && low === 0x0100) {
    const entry = Object.entries(MOUSE_CODES).find(([, n]) => n === b1);
    if (entry) return { kind: 'mouse', action: entry[0] as MouseAction };
  }
  if (type === KEY_TYPE.MACRO) {
    const mode: MacroPlayMode =
      b1 === 1 ? 'toggle' : b1 === 2 ? 'while-held' : b2 <= 1 ? 'once' : 'repeat';
    return { kind: 'macro', index: b3, mode, repeat: Math.max(1, b2) };
  }
  const special = SPECIAL_ACTIONS.find((s) => s.code === u);
  if (special) return { kind: 'special', code: u, label: special.label };
  if (FN_LABELS[u]) return { kind: 'special', code: u, label: FN_LABELS[u] };
  return { kind: 'raw', bytes: [type, b1, b2, b3] };
}

/**
 * Encodes OpenKey macros into the BY Tech v3 binary macro blob (cmd 0x05):
 * - Header table: N × 4 bytes `[offset_lo, offset_hi, len_lo, len_hi]`
 * - Records: `[nameLen, ...nameUtf8, ...events]`
 * - Each event is 4 bytes: `[(flag & 0xF0) | ((dur >> 16) & 0x0F), (dur >> 8) & 0xFF, dur & 0xFF, code]`
 *   where keyboard down/up = 0x00/0x80, modifier (0xE0..0xE7) down/up = 0x10/0x90, mouse down/up = 0x20/0xA0.
 */
const MACRO_MOUSE_MASK: Record<'left' | 'right' | 'middle', number> = {
  left: 1,
  right: 2,
  middle: 4,
};

export function encodeMacroBlob(macros: readonly Macro[]): Uint8Array {
  const sorted = [...macros].sort((a, b) => a.index - b.index);
  if (sorted.length === 0) return new Uint8Array(0);
  const encoder = new TextEncoder();
  const records: number[][] = [];

  for (const m of sorted) {
    const nameBytes = encoder.encode(m.name || `Macro ${m.index + 1}`);
    const rec: number[] = [nameBytes.length & 0xff, ...nameBytes];
    for (let i = 0; i < m.events.length; i++) {
      const ev = m.events[i]!;
      if (ev.type === 'delay') continue;
      // Consume immediately following delay event(s) as this event's duration.
      let duration = 10;
      if (m.events[i + 1]?.type === 'delay') {
        duration = 0;
        while (m.events[i + 1]?.type === 'delay') {
          duration += (m.events[i + 1] as { type: 'delay'; ms: number }).ms;
          i++;
        }
      }
      const d = clamp(duration, 0, 0x0fffff);
      let flag: number;
      let code: number;
      if (ev.type === 'key') {
        const isMod = ev.usage >= 0xe0 && ev.usage <= 0xe7;
        flag = isMod ? (ev.down ? 0x10 : 0x90) : ev.down ? 0x00 : 0x80;
        code = ev.usage & 0xff;
      } else {
        flag = ev.down ? 0x20 : 0xa0;
        code = MACRO_MOUSE_MASK[ev.button];
      }
      rec.push((flag & 0xf0) | ((d >>> 16) & 0x0f), (d >>> 8) & 0xff, d & 0xff, code);
    }
    records.push(rec);
  }

  let offset = records.length * 4;
  const out: number[] = [];
  for (const rec of records) {
    out.push(offset & 0xff, (offset >>> 8) & 0xff, rec.length & 0xff, (rec.length >>> 8) & 0xff);
    offset += rec.length;
  }
  for (const rec of records) out.push(...rec);
  return Uint8Array.from(out);
}

/**
 * Converts OpenKey's 0–255 actuation scale (0–100% of 4.0 mm travel) to BY Tech v3 raw units
 * (`um / precision`, e.g. 0..400 at 10 µm precision) and back. At default 10 µm precision (400 steps),
 * every integer 0..255 round-trips without loss.
 */
export function scale255ToRaw(v255: number, precisionUm = DEFAULT_PRECISION_UM): number {
  const p = Math.max(1, precisionUm);
  const maxRaw = Math.round(TRAVEL_MAX_UM / p);
  return clamp(Math.round((clamp(v255, 0, 255) * maxRaw) / 255), 0, maxRaw);
}

export function rawToScale255(raw: number, precisionUm = DEFAULT_PRECISION_UM): number {
  const p = Math.max(1, precisionUm);
  const maxRaw = Math.round(TRAVEL_MAX_UM / p);
  return clamp(Math.round((clamp(raw, 0, maxRaw) * 255) / maxRaw), 0, 255);
}
