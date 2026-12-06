import { ProtocolError, clamp } from '@openkey/core';
import type { Rgb } from '@openkey/core';

/**
 * Zuoya GMK87 LCD screen, clock, and underglow RGB protocol (320F:5055 wired & 320F:5088 2.4 GHz).
 *
 * Documented from the MIT-licensed `gmk87-tauri-app` specification (`docs/protocol.md`):
 * vendor HID usage page `0xFF1C`, report ID `0x04`, 63-byte payload (64 bytes including report ID).
 */
export const GMK87_PROTOCOL_ID = 'gmk87';
export const GMK87_VID = 0x320f;
export const GMK87_PID_WIRED = 0x5055;
export const GMK87_PID_WIRELESS = 0x5088;
export const GMK87_USAGE_PAGE = 0xff1c;
export const GMK87_REPORT_ID = 0x04;
export const GMK87_PAYLOAD_BYTES = 63; // 64 bytes on wire minus 1-byte report ID
export const GMK87_CHUNK_BYTES = 56;
export const GMK87_CONFIG_BYTES = 48;

export const GMK87_TFT_WIDTH = 240;
export const GMK87_TFT_HEIGHT = 135;
export const GMK87_FRAME_PIXELS_BYTES = GMK87_TFT_WIDTH * GMK87_TFT_HEIGHT * 2; // 64,800
export const GMK87_FRAME_STRIDE_BYTES = 65536; // 64 KiB padded slot per frame
export const GMK87_MAX_FRAMES = 36;
export const GMK87_MIN_DELAY_MS = 60;

export const GmkCmd = {
  INIT: 0x01,
  COMMIT: 0x02,
  CONFIG: 0x06,
  FRAME_DATA: 0x21,
  UPLOAD_START: 0x23,
} as const;

/** Hazardous commands never transmitted (`PREP_READ` resets the keyboard; `READ_CFG` echoes garbage). */
export const GMK87_FORBIDDEN_CMDS: readonly number[] = [0x03, 0x05];

/** Reference 48-byte default configuration snapshot (matches official GMK87 app capture). */
export function defaultGmk87Config(): Uint8Array {
  const b = new Uint8Array(GMK87_CONFIG_BYTES);
  b[2] = 9; // brightness max
  b[6] = 0xf8;
  b[7] = 0xff;
  b[8] = 0x00;
  b[43] = 0xff;
  b[44] = 0xff;
  b[46] = 0xff;
  return b;
}

/** Builds a 63-byte WebHID output payload for report ID `0x04` (64 bytes on wire with report ID). */
export function buildGmk87Packet(
  cmd: number,
  payload: ArrayLike<number> = [],
  position = 0,
): Uint8Array {
  if (GMK87_FORBIDDEN_CMDS.includes(cmd)) {
    throw new ProtocolError(`GMK87 command 0x${cmd.toString(16)} is unsafe and never sent.`);
  }
  if (payload.length > GMK87_CHUNK_BYTES) {
    throw new ProtocolError(`GMK87 chunk length ${payload.length} exceeds ${GMK87_CHUNK_BYTES}.`);
  }
  const out = new Uint8Array(GMK87_PAYLOAD_BYTES);
  out[2] = cmd & 0xff;
  out[3] = payload.length & 0xff;
  out[4] = position & 0xff;
  out[5] = (position >> 8) & 0xff;
  out[6] = (position >> 16) & 0xff;
  for (let i = 0; i < payload.length; i++) out[7 + i] = payload[i]! & 0xff;
  let sum = 0;
  for (let i = 2; i < GMK87_PAYLOAD_BYTES; i++) sum = (sum + out[i]!) & 0xffff;
  out[0] = sum & 0xff;
  out[1] = (sum >> 8) & 0xff;
  return out;
}

/** Encodes a decimal number 0..99 as packed BCD (e.g. 24 -> 0x24). */
export function toBcd(n: number): number {
  const v = clamp(n, 0, 99);
  return ((Math.floor(v / 10) & 0x0f) << 4) | ((v % 10) & 0x0f);
}

/** Patches BCD clock fields (offsets 35–41) into a 48-byte GMK87 configuration block. */
export function patchGmk87Clock(cfg: Uint8Array, date: Date): Uint8Array {
  const out = cfg.slice(0, GMK87_CONFIG_BYTES);
  out[35] = toBcd(date.getSeconds());
  out[36] = toBcd(date.getMinutes());
  out[37] = toBcd(date.getHours());
  out[38] = date.getDay() & 0x07; // raw weekday: 0 = Sunday .. 6 = Saturday
  out[39] = toBcd(date.getDate());
  out[40] = toBcd(date.getMonth() + 1);
  out[41] = toBcd(date.getFullYear() % 100);
  return out;
}

export function patchGmk87Light(
  cfg: Uint8Array,
  opts: { effect: number; brightness: number; speed: number; rainbow: boolean; color: Rgb },
): Uint8Array {
  const out = cfg.slice(0, GMK87_CONFIG_BYTES);
  out[1] = clamp(opts.effect, 0, 18);
  out[2] = clamp(opts.brightness, 0, 9);
  out[3] = clamp(opts.speed, 0, 9);
  out[5] = opts.rainbow ? 1 : 0;
  out[6] = clamp(opts.color.r, 0, 255);
  out[7] = clamp(opts.color.g, 0, 255);
  out[8] = clamp(opts.color.b, 0, 255);
  return out;
}

/** Converts little-endian RGB565 pixels (OpenKey TftFrame) to 64 KiB padded big-endian RGB565 for GMK87. */
export function encodeGmk87Frame(rgb565le: Uint8Array): Uint8Array {
  const out = new Uint8Array(GMK87_FRAME_STRIDE_BYTES);
  const n = Math.min(rgb565le.length, GMK87_FRAME_PIXELS_BYTES);
  for (let i = 0; i + 1 < n; i += 2) {
    out[i] = rgb565le[i + 1]!;
    out[i + 1] = rgb565le[i]!;
  }
  return out;
}
