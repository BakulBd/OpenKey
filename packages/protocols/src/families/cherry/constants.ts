import type { EffectDescriptor } from '@openkey/core';

export const CHERRY_PROTOCOL_ID = 'cherry-rgb';
export const CHERRY_VENDOR_ID = 0x046a;
export const CHERRY_USAGE_PAGE = 0xff1c;
export const CHERRY_REPORT_ID = 0x04;
export const CHERRY_REPORT_BYTES = 63;
export const CHERRY_COLOR_CHUNK = 0x36; // 54 bytes (18 RGB triplets)
export const CHERRY_MATRIX_CELLS = 126; // 6 × 21 matrix
export const CHERRY_COLOR_BYTES = CHERRY_MATRIX_CELLS * 3; // 378 bytes

export const CherryCmd = {
  BEGIN: 0x01,
  END: 0x02,
  SET_PARAMETER: 0x06,
  WRITE_CUSTOM_COLOR: 0x0b,
  READ_CUSTOM_COLOR: 0x1b,
} as const;

export const CherryParam = {
  MODE_EX: 0x00,
  BRIGHTNESS: 0x01,
  SPEED: 0x02,
  DIRECTION: 0x03,
  RANDOM_COLOR: 0x04,
  MODE_COLOR: 0x05,
  POLLING_RATE: 0x0f,
} as const;

export const CHERRY_CUSTOM_MODE = 0x08;
export const CHERRY_BRIGHTNESS_MIN = 0;
export const CHERRY_BRIGHTNESS_MAX = 4;
export const CHERRY_SPEED_MIN = 0;
export const CHERRY_SPEED_MAX = 4;

export const CHERRY_POLLING_RATES: readonly { hz: number; code: number }[] = [
  { hz: 125, code: 0x00 },
  { hz: 250, code: 0x01 },
  { hz: 500, code: 0x02 },
  { hz: 1000, code: 0x03 },
];

export const CHERRY_EFFECTS: readonly EffectDescriptor[] = [
  {
    id: 0x00,
    name: 'Wave',
    controls: {
      color: true,
      colorful: true,
      brightness: true,
      speed: true,
      direction: ['left', 'right'],
    },
  },
  {
    id: 0x01,
    name: 'Spectrum',
    controls: { color: false, colorful: false, brightness: true, speed: true, direction: [] },
  },
  {
    id: 0x02,
    name: 'Breathing',
    controls: { color: true, colorful: true, brightness: true, speed: true, direction: [] },
  },
  {
    id: 0x03,
    name: 'Static',
    controls: { color: true, colorful: false, brightness: true, speed: false, direction: [] },
  },
  {
    id: 0x04,
    name: 'Radar',
    controls: { color: true, colorful: true, brightness: true, speed: true, direction: [] },
  },
  {
    id: 0x05,
    name: 'Vortex',
    controls: { color: true, colorful: true, brightness: true, speed: true, direction: [] },
  },
  {
    id: 0x06,
    name: 'Fire',
    controls: { color: true, colorful: true, brightness: true, speed: true, direction: [] },
  },
  {
    id: 0x07,
    name: 'Stars',
    controls: { color: false, colorful: true, brightness: true, speed: true, direction: [] },
  },
  {
    id: CHERRY_CUSTOM_MODE,
    name: 'Custom (per-key)',
    controls: { color: false, colorful: false, brightness: true, speed: false, direction: [] },
  },
  {
    id: 0x0a,
    name: 'Rolling',
    controls: { color: true, colorful: true, brightness: true, speed: true, direction: [] },
  },
  {
    id: 0x0b,
    name: 'Rain',
    controls: { color: true, colorful: true, brightness: true, speed: true, direction: [] },
  },
  {
    id: 0x0c,
    name: 'Curve',
    controls: { color: true, colorful: true, brightness: true, speed: true, direction: [] },
  },
  {
    id: 0x0e,
    name: 'Wave Mid',
    controls: { color: true, colorful: true, brightness: true, speed: true, direction: [] },
  },
  {
    id: 0x0f,
    name: 'Scan',
    controls: { color: true, colorful: true, brightness: true, speed: true, direction: [] },
  },
  {
    id: 0x12,
    name: 'Radiation',
    controls: { color: true, colorful: true, brightness: true, speed: true, direction: [] },
  },
  {
    id: 0x13,
    name: 'Ripples',
    controls: { color: true, colorful: true, brightness: true, speed: true, direction: [] },
  },
  {
    id: 0x15,
    name: 'Single Key',
    controls: { color: true, colorful: true, brightness: true, speed: true, direction: [] },
  },
];

/**
 * Column-major 6 × 21 LED index map for Cherry keyboards (OpenRGB CherryKeyboardController, facts only).
 * Cell index = col * 6 + row.
 */
export const CHERRY_LED_INDEX: Readonly<Record<string, number>> = {
  Esc: 0,
  F1: 12,
  F2: 18,
  F3: 24,
  F4: 30,
  F5: 36,
  F6: 42,
  F7: 48,
  F8: 54,
  F9: 60,
  F10: 66,
  F11: 72,
  F12: 78,
  PrtSc: 84,
  ScrLk: 90,
  Pause: 96,
  '`': 1,
  '1': 7,
  '2': 13,
  '3': 19,
  '4': 25,
  '5': 31,
  '6': 37,
  '7': 43,
  '8': 49,
  '9': 55,
  '0': 61,
  '-': 67,
  '=': 73,
  Backspace: 79,
  Ins: 85,
  Home: 91,
  PgUp: 97,
  Tab: 2,
  Q: 8,
  W: 14,
  E: 20,
  R: 26,
  T: 32,
  Y: 38,
  U: 44,
  I: 50,
  O: 56,
  P: 62,
  '[': 68,
  ']': 74,
  '\\': 80,
  Del: 86,
  End: 92,
  PgDn: 98,
  Caps: 3,
  A: 9,
  S: 15,
  D: 21,
  F: 27,
  G: 33,
  H: 39,
  J: 45,
  K: 51,
  L: 57,
  ';': 63,
  "'": 69,
  Enter: 81,
  LShift: 4,
  Z: 10,
  X: 16,
  C: 22,
  V: 28,
  B: 34,
  N: 40,
  M: 46,
  ',': 52,
  '.': 58,
  '/': 64,
  RShift: 82,
  Up: 94,
  LCtrl: 5,
  LWin: 11,
  LAlt: 17,
  Space: 41,
  RAlt: 65,
  Fn: 71,
  Menu: 77,
  RCtrl: 83,
  Left: 89,
  Down: 95,
  Right: 101,
};

/** Computes Cherry's 16-bit little-endian checksum over payload bytes [2..62] into bytes [0..1]. */
export function cherryPacket(cmd: number, body?: Uint8Array | number[]): Uint8Array {
  const p = new Uint8Array(CHERRY_REPORT_BYTES);
  p[2] = cmd & 0xff;
  if (body) p.set(body.slice(0, CHERRY_REPORT_BYTES - 3), 3);
  let sum = 0;
  for (let i = 2; i < CHERRY_REPORT_BYTES; i++) sum = (sum + p[i]!) & 0xffff;
  p[0] = sum & 0xff;
  p[1] = (sum >> 8) & 0xff;
  return p;
}
