import type { AnsiSize } from '@openkey/devices';

export const CORSAIR_VID = 0x1b1c;
export const CORSAIR_CUE_USAGE_PAGE = 0xffc2;
export const CORSAIR_BRAGI_USAGE_PAGE = 0xff42;

export type CorsairCueKind = 'normal' | 'k70-mk2' | 'k70-lux' | 'k68' | 'k95' | 'k95-plat' | 'k55';

export interface CorsairCueModel {
  productId: number;
  model: string;
  size: AnsiSize;
  kind: CorsairCueKind;
}

/**
 * Corsair legacy CUE keyboards (`VID 0x1B1C`, usage page `0xFFC2`, 64-byte reports),
 * from ckb-next / OpenRGB CorsairPeripheralController (facts only).
 */
export const CORSAIR_CUE_MODELS: readonly CorsairCueModel[] = [
  { productId: 0x1b13, model: 'K70 RGB', size: 'full', kind: 'normal' },
  { productId: 0x1b33, model: 'K70 LUX RGB', size: 'full', kind: 'k70-lux' },
  { productId: 0x1b36, model: 'K70 LUX', size: 'full', kind: 'normal' },
  { productId: 0x1b38, model: 'K70 RGB Rapidfire', size: 'full', kind: 'k70-mk2' },
  { productId: 0x1b49, model: 'K70 RGB MK.2', size: 'full', kind: 'k70-mk2' },
  { productId: 0x1b6b, model: 'K70 RGB MK.2 SE', size: 'full', kind: 'k70-mk2' },
  { productId: 0x1b55, model: 'K70 RGB MK.2 Low Profile', size: 'full', kind: 'k70-mk2' },
  { productId: 0x1bc6, model: 'K70 RGB PRO Optomechanical', size: 'full', kind: 'normal' },
  { productId: 0x1b11, model: 'K95 RGB', size: 'full', kind: 'k95' },
  { productId: 0x1b2d, model: 'K95 RGB Platinum', size: 'full', kind: 'k95-plat' },
  { productId: 0x1b82, model: 'K95 RGB Platinum SE', size: 'full', kind: 'k95-plat' },
  { productId: 0x1b17, model: 'K65 RGB', size: 'tkl', kind: 'normal' },
  { productId: 0x1b37, model: 'K65 LUX RGB', size: 'tkl', kind: 'normal' },
  { productId: 0x1b39, model: 'K65 RGB Rapidfire', size: 'tkl', kind: 'normal' },
  { productId: 0x1b4f, model: 'K68 RGB', size: 'full', kind: 'k68' },
  { productId: 0x1b3f, model: 'K68 Red', size: 'full', kind: 'normal' },
  { productId: 0x1ba5, model: 'K68 Red Shadow', size: 'full', kind: 'normal' },
  { productId: 0x1b20, model: 'Strafe RGB', size: 'full', kind: 'normal' },
  { productId: 0x1b44, model: 'Strafe Red', size: 'full', kind: 'normal' },
  { productId: 0x1b48, model: 'Strafe RGB MK.2', size: 'full', kind: 'k70-mk2' },
  { productId: 0x1b3d, model: 'K55 RGB', size: 'full', kind: 'k55' },
];

export interface CorsairBragiModel {
  productId: number;
  model: string;
  size: AnsiSize;
  /** Payload bytes per output report (64, 128, or 1024; excludes 1-byte HID report ID). */
  payloadBytes: number;
  /** Lighting control register read on take-control (`0x5F` or `0x6E`). */
  lightCtrlReg: number;
  /** Endpoint mode: `0x22` = RGB triplets prefixed by `0x0012`; `0x01` = planar R/G/B blocks. */
  lightCtrl: 0x01 | 0x22;
  /** Write command byte (`0x08` standard wired, `0x80` K57 wired). */
  writeCmd?: number;
  /** True on K57 Wired, which does not answer Bragi reads. */
  skipReads?: boolean;
}

/**
 * Corsair V2 Bragi / AXON keyboards (`VID 0x1B1C`, usage page `0xFF42`),
 * from OpenRGB CorsairPeripheralV2Controller (facts only).
 */
export const CORSAIR_BRAGI_MODELS: readonly CorsairBragiModel[] = [
  {
    productId: 0x1b7c,
    model: 'K100 RGB Optical',
    size: 'full',
    payloadBytes: 1024,
    lightCtrlReg: 0x5f,
    lightCtrl: 0x22,
  },
  {
    productId: 0x1bc5,
    model: 'K100 RGB Optical V2',
    size: 'full',
    payloadBytes: 64,
    lightCtrlReg: 0x5f,
    lightCtrl: 0x22,
  },
  {
    productId: 0x1b7d,
    model: 'K100 MX Red',
    size: 'full',
    payloadBytes: 64,
    lightCtrlReg: 0x5f,
    lightCtrl: 0x22,
  },
  {
    productId: 0x1bc4,
    model: 'K70 RGB PRO',
    size: 'full',
    payloadBytes: 128,
    lightCtrlReg: 0x5f,
    lightCtrl: 0x22,
  },
  {
    productId: 0x1bb3,
    model: 'K70 RGB PRO V2',
    size: 'full',
    payloadBytes: 1024,
    lightCtrlReg: 0x5f,
    lightCtrl: 0x22,
  },
  {
    productId: 0x1bd4,
    model: 'K70 PRO OPX White',
    size: 'full',
    payloadBytes: 1024,
    lightCtrlReg: 0x5f,
    lightCtrl: 0x22,
  },
  {
    productId: 0x1bfd,
    model: 'K70 Core RGB',
    size: 'full',
    payloadBytes: 64,
    lightCtrlReg: 0x5f,
    lightCtrl: 0x22,
  },
  {
    productId: 0x2b01,
    model: 'K70 Core RGB TKL',
    size: 'tkl',
    payloadBytes: 64,
    lightCtrlReg: 0x5f,
    lightCtrl: 0x22,
  },
  {
    productId: 0x1b73,
    model: 'K70 RGB TKL',
    size: 'tkl',
    payloadBytes: 64,
    lightCtrlReg: 0x5f,
    lightCtrl: 0x22,
  },
  {
    productId: 0x1bb9,
    model: 'K70 RGB TKL Champion Series',
    size: 'tkl',
    payloadBytes: 64,
    lightCtrlReg: 0x5f,
    lightCtrl: 0x22,
  },
  {
    productId: 0x1bb6,
    model: 'K70 PRO MINI WIRELESS Black',
    size: 'tkl',
    payloadBytes: 1024,
    lightCtrlReg: 0x5f,
    lightCtrl: 0x22,
  },
  {
    productId: 0x1bd3,
    model: 'K70 PRO MINI WIRELESS White',
    size: 'tkl',
    payloadBytes: 1024,
    lightCtrlReg: 0x5f,
    lightCtrl: 0x22,
  },
  {
    productId: 0x1b89,
    model: 'K95 RGB Platinum XT',
    size: 'full',
    payloadBytes: 64,
    lightCtrlReg: 0x5f,
    lightCtrl: 0x22,
  },
  {
    productId: 0x1baf,
    model: 'K65 RGB Mini',
    size: 'tkl',
    payloadBytes: 1024,
    lightCtrlReg: 0x6e,
    lightCtrl: 0x22,
  },
  {
    productId: 0x1ba0,
    model: 'K60 RGB PRO',
    size: 'full',
    payloadBytes: 64,
    lightCtrlReg: 0x5f,
    lightCtrl: 0x01,
  },
  {
    productId: 0x1b8d,
    model: 'K60 RGB PRO SE',
    size: 'full',
    payloadBytes: 64,
    lightCtrlReg: 0x5f,
    lightCtrl: 0x01,
  },
  {
    productId: 0x1bad,
    model: 'K60 RGB PRO Low Profile',
    size: 'full',
    payloadBytes: 64,
    lightCtrlReg: 0x5f,
    lightCtrl: 0x01,
  },
  {
    productId: 0x1bc7,
    model: 'K60 RGB PRO TKL Black',
    size: 'tkl',
    payloadBytes: 64,
    lightCtrlReg: 0x5f,
    lightCtrl: 0x22,
  },
  {
    productId: 0x1bed,
    model: 'K60 RGB PRO TKL White',
    size: 'tkl',
    payloadBytes: 64,
    lightCtrlReg: 0x5f,
    lightCtrl: 0x22,
  },
  {
    productId: 0x1ba4,
    model: 'K55 RGB PRO',
    size: 'full',
    payloadBytes: 64,
    lightCtrlReg: 0x5f,
    lightCtrl: 0x01,
  },
  {
    productId: 0x1b6e,
    model: 'K57 RGB (Wired)',
    size: 'full',
    payloadBytes: 64,
    lightCtrlReg: 0x5f,
    lightCtrl: 0x01,
    writeCmd: 0x80,
    skipReads: true,
  },
];

export function corsairCueModel(vendorId: number, productId: number): CorsairCueModel | undefined {
  if (vendorId !== CORSAIR_VID) return undefined;
  return CORSAIR_CUE_MODELS.find((m) => m.productId === productId);
}

export function corsairBragiModel(
  vendorId: number,
  productId: number,
): CorsairBragiModel | undefined {
  if (vendorId !== CORSAIR_VID) return undefined;
  return CORSAIR_BRAGI_MODELS.find((m) => m.productId === productId);
}

/**
 * Legacy CUE ANSI LED index map (key name in `ansiLayout` -> Corsair firmware LED index 0..141).
 * Extracted from ckb-next / OpenRGB CorsairPeripheralController (facts only).
 */
export const CORSAIR_CUE_LED_MAP: Readonly<Record<string, number>> = {
  Esc: 0,
  '`': 1,
  Tab: 2,
  Caps: 3,
  LShift: 4,
  LCtrl: 5,
  F12: 6,
  '=': 7,
  KP7: 9,
  F1: 12,
  '1': 13,
  Q: 14,
  A: 15,
  LWin: 17,
  PrtSc: 18,
  KP8: 21,
  F2: 24,
  '2': 25,
  W: 26,
  S: 27,
  Z: 28,
  LAlt: 29,
  ScrLk: 30,
  Backspace: 31,
  KP9: 33,
  F3: 36,
  '3': 37,
  E: 38,
  D: 39,
  X: 40,
  Pause: 42,
  Del: 43,
  F4: 48,
  '4': 49,
  R: 50,
  F: 51,
  C: 52,
  Space: 53,
  Ins: 54,
  End: 55,
  KP4: 57,
  F5: 60,
  '5': 61,
  T: 62,
  G: 63,
  V: 64,
  Home: 66,
  PgDn: 67,
  KP5: 69,
  F6: 72,
  '6': 73,
  Y: 74,
  H: 75,
  B: 76,
  PgUp: 78,
  RShift: 79,
  NumLock: 80,
  KP6: 81,
  F7: 84,
  '7': 85,
  U: 86,
  J: 87,
  N: 88,
  RAlt: 89,
  ']': 90,
  RCtrl: 91,
  'KP/': 92,
  KP1: 93,
  F8: 96,
  '8': 97,
  I: 98,
  K: 99,
  M: 100,
  RWin: 101,
  Fn: 101,
  '\\': 102,
  Up: 103,
  'KP*': 104,
  KP2: 105,
  F9: 108,
  '9': 109,
  O: 110,
  L: 111,
  ',': 112,
  Menu: 113,
  Left: 115,
  'KP-': 116,
  KP3: 117,
  F10: 120,
  '0': 121,
  P: 122,
  ';': 123,
  '.': 124,
  Enter: 126,
  Down: 127,
  'KP+': 128,
  KP0: 129,
  F11: 132,
  '-': 133,
  '[': 134,
  "'": 135,
  '/': 136,
  Right: 139,
  KPEnter: 140,
  'KP.': 141,
};

/**
 * Bragi V2 ANSI LED index map (key name in `ansiLayout` -> Bragi LED index 0..127).
 * Uses USB HID usages for standard keys and 105..122 for modifiers/Fn
 * (from OpenRGB CorsairPeripheralV2Devices `corsair_full_size_values`, facts only).
 */
export const CORSAIR_BRAGI_LED_MAP: Readonly<Record<string, number>> = {
  Esc: 41,
  F1: 58,
  F2: 59,
  F3: 60,
  F4: 61,
  F5: 62,
  F6: 63,
  F7: 64,
  F8: 65,
  F9: 66,
  F10: 67,
  F11: 68,
  F12: 69,
  PrtSc: 70,
  ScrLk: 71,
  Pause: 72,
  '`': 53,
  '1': 30,
  '2': 31,
  '3': 32,
  '4': 33,
  '5': 34,
  '6': 35,
  '7': 36,
  '8': 37,
  '9': 38,
  '0': 39,
  '-': 45,
  '=': 46,
  Backspace: 42,
  Ins: 73,
  Home: 74,
  PgUp: 75,
  NumLock: 83,
  'KP/': 84,
  'KP*': 85,
  'KP-': 86,
  Tab: 43,
  Q: 20,
  W: 26,
  E: 8,
  R: 21,
  T: 23,
  Y: 28,
  U: 24,
  I: 12,
  O: 18,
  P: 19,
  '[': 47,
  ']': 48,
  '\\': 49,
  Del: 76,
  End: 77,
  PgDn: 78,
  KP7: 95,
  KP8: 96,
  KP9: 97,
  'KP+': 87,
  Caps: 57,
  A: 4,
  S: 22,
  D: 7,
  F: 9,
  G: 10,
  H: 11,
  J: 13,
  K: 14,
  L: 15,
  ';': 51,
  "'": 52,
  Enter: 40,
  KP4: 92,
  KP5: 93,
  KP6: 94,
  LShift: 106,
  Z: 29,
  X: 27,
  C: 6,
  V: 25,
  B: 5,
  N: 17,
  M: 16,
  ',': 54,
  '.': 55,
  '/': 56,
  RShift: 110,
  Up: 82,
  KP1: 89,
  KP2: 90,
  KP3: 91,
  KPEnter: 88,
  LCtrl: 105,
  LWin: 108,
  LAlt: 107,
  Space: 44,
  RAlt: 111,
  Fn: 122,
  RWin: 122,
  Menu: 101,
  RCtrl: 109,
  Left: 80,
  Down: 81,
  Right: 79,
  KP0: 98,
  'KP.': 99,
};

export function ledArrayFromMap(
  map: Readonly<Record<string, number>>,
  totalSlots: number,
): string[] {
  const out = Array<string>(totalSlots).fill('');
  for (const [name, idx] of Object.entries(map)) {
    if (idx >= 0 && idx < totalSlots && !out[idx]) out[idx] = name;
  }
  return out;
}
