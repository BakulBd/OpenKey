/**
 * MADLIONS / FGG 32-byte vendor HID protocol constants (VID 0x373B).
 *
 * Documented from the MIT-licensed `madlions-control` specification (hardware-verified on
 * MAD60 HE `373B:1053` and MAD68 HE RGB `373B:1058`, firmware protocol v9):
 * VIA-compatible raw-HID collection (`0xFF60 / 0x61`, 32-byte reports) extended with
 * `0x02/0x03 0x96` vendor Hall-effect sub-commands.
 */
export const MADLIONS_PROTOCOL_ID = 'madlions';
export const MADLIONS_VID = 0x373b;
export const MADLIONS_USAGE_PAGE = 0xff60;
export const MADLIONS_USAGE = 0x0061;
export const MADLIONS_REPORT_SIZE = 32;
export const MADLIONS_KNOWN_VERSION = 9;

export const MadCmd = {
  GET_PROTOCOL_VERSION: 0x01,
  GET_KEYBOARD_VALUE: 0x02,
  SET_KEYBOARD_VALUE: 0x03,
  GET_KEYCODE: 0x04,
  SET_KEYCODE: 0x05,
  CUSTOM_SET: 0x07,
  CUSTOM_GET: 0x08,
  CUSTOM_SAVE: 0x09,
  GET_LAYER_COUNT: 0x11,
} as const;

export const MAD_VENDOR_PREFIX = 0x96;

/** Sub-commands under `0x02/0x03 0x96 SUB ...`. */
export const MadSub = {
  DEAD_BAND: 0x0b,
  BULK_ACTUATION: 0x0d,
  BULK_RT: 0x0e,
  FEATURES: 0x11,
  SAVE_LIGHT: 0x12,
  BOTTOM_OUT: 0x1d,
  GAME_MODE: 0x1e,
} as const;

/** Custom lighting sub-commands under `0x07/0x08`. */
export const MadLightSub = {
  GLOBAL: 0x41,
  PER_KEY_SET: 0x42,
  PER_KEY_GET: 0x45,
} as const;

/** Commands OpenKey never sends (DFU / bootloader / calibration / EEPROM wipe). */
export const MADLIONS_FORBIDDEN_CMDS: readonly number[] = [0x0b, 0x10];

export const MADLIONS_BRIGHTNESS_MAX = 210;
export const MADLIONS_SPEED = { min: 1, max: 255 } as const;
/** The effect that shows the colour of every key. */
export const MADLIONS_PER_KEY_EFFECT = 1;
export const MADLIONS_MIN_TRAVEL_MM = 0.05;
export const MADLIONS_MAX_TRAVEL_MM = 3.4;

export interface MadlionsBoard {
  productId: number;
  name: string;
  rows: number;
  cols: number;
  layers: number;
  layout: '60' | '65';
  verified?: boolean;
}

/**
 * 25 MADLIONS / FGG magnetic keyboards sharing the 0x373B protocol. The MAD Smart (`373B:107D`, a
 * 5 × 6 macro pad) speaks it too, but nobody has published what its keys are: it is left out.
 */
export const MADLIONS_BOARDS: readonly MadlionsBoard[] = [
  // 60% family (5 × 14)
  {
    productId: 0x1053,
    name: 'MAD60 HE',
    rows: 5,
    cols: 14,
    layers: 4,
    layout: '60',
    verified: true,
  },
  { productId: 0x1054, name: 'MAD60 HE RGB', rows: 5, cols: 14, layers: 4, layout: '60' },
  { productId: 0x1055, name: 'MAD60 HE Ultra', rows: 5, cols: 14, layers: 4, layout: '60' },
  { productId: 0x1056, name: 'MAD60 HE Limited', rows: 5, cols: 14, layers: 4, layout: '60' },
  { productId: 0x105d, name: 'MAD60', rows: 5, cols: 14, layers: 4, layout: '60' },
  { productId: 0x10ad, name: 'MAD60 Pro', rows: 5, cols: 14, layers: 4, layout: '60' },
  { productId: 0x1120, name: 'MAD60 HE V2', rows: 5, cols: 14, layers: 4, layout: '60' },
  { productId: 0x10f6, name: 'MAD Light 60 HE', rows: 5, cols: 14, layers: 4, layout: '60' },
  { productId: 0x110b, name: 'MAD63 HE', rows: 5, cols: 14, layers: 4, layout: '60' },
  { productId: 0x112a, name: 'Z60 HE', rows: 5, cols: 14, layers: 4, layout: '60' },
  // 65% family (5 × 15)
  { productId: 0x1057, name: 'MAD68 HE', rows: 5, cols: 15, layers: 4, layout: '65' },
  {
    productId: 0x1058,
    name: 'MAD68 HE RGB',
    rows: 5,
    cols: 15,
    layers: 4,
    layout: '65',
    verified: true,
  },
  { productId: 0x1059, name: 'MAD68 HE Ultra', rows: 5, cols: 15, layers: 4, layout: '65' },
  { productId: 0x105a, name: 'MAD68 HE Limited', rows: 5, cols: 15, layers: 4, layout: '65' },
  { productId: 0x10a7, name: 'MAD68 R', rows: 5, cols: 15, layers: 4, layout: '65' },
  { productId: 0x10d6, name: 'MAD68 Pro', rows: 5, cols: 15, layers: 4, layout: '65' },
  { productId: 0x1123, name: 'MAD68 HE V2', rows: 5, cols: 15, layers: 4, layout: '65' },
  { productId: 0x1144, name: 'MAD Light 68 HE', rows: 5, cols: 15, layers: 4, layout: '65' },
  { productId: 0x1136, name: 'Z68 HE', rows: 5, cols: 15, layers: 4, layout: '65' },
  { productId: 0x1139, name: 'MAG68 HE', rows: 5, cols: 15, layers: 4, layout: '65' },
  { productId: 0x10a3, name: 'FIRE68 HE', rows: 5, cols: 15, layers: 4, layout: '65' },
  { productId: 0x10a9, name: 'FIRE68 HE (Rev 2)', rows: 5, cols: 15, layers: 4, layout: '65' },
  { productId: 0x10aa, name: 'FIRE68 Pro HE', rows: 5, cols: 15, layers: 4, layout: '65' },
  { productId: 0x10a4, name: 'FIRE68 Ultra HE', rows: 5, cols: 15, layers: 4, layout: '65' },
  {
    productId: 0x10ab,
    name: 'FIRE68 Ultra HE (Rev 2)',
    rows: 5,
    cols: 15,
    layers: 4,
    layout: '65',
  },
];

export function madlionsBoard(vendorId: number, productId: number): MadlionsBoard | undefined {
  if (vendorId !== MADLIONS_VID) return undefined;
  return MADLIONS_BOARDS.find((b) => b.productId === productId);
}
