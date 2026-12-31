/**
 * SparkLink KB2 Hall-effect keyboard protocol constants.
 *
 * Documented from Royal Kludge's official WebHID configurators (`drive.rkgaming.com` and
 * `drive2.rkgaming.com`): all RK C-series, M75/X87, and OEM SparkLink KB2 Hall-effect keyboards
 * communicate over vendor usage page `0xFFA0`, usage `0x0001` using 64-byte output/input reports
 * framed with `0x5C`.
 */
export const SPARKLINK_PROTOCOL_ID = 'sparklink';
export const SPARKLINK_VID = 0x1ca2;
export const SPARKLINK_USAGE_PAGE = 0xffa0;
export const SPARKLINK_USAGE = 0x0001;
export const SPARKLINK_REPORT_SIZE = 64;
export const SPARKLINK_HEADER = 0x5c;
export const SPARKLINK_CHECKSUM_SEED = 53;

/** KB2 packet command IDs (reply echoes `cmd | 0x80`). */
export const Kb2Cmd = {
  CMD: 0,
  SYNC: 1,
  PRGB: 24,
  MACRO: 32,
  MACRO_MODE: 33,
  KEY: 35,
  MT: 36,
  TGL: 37,
  TDKS: 38,
  DDKS: 39,
  END: 40,
  DB: 41,
  KRGB: 42,
  DEFKEY: 43,
  SOCD: 44,
} as const;

/** Commands OpenKey never transmits (bootloader flashing, screen DFU, calibration, factory wipe). */
export const SPARKLINK_FORBIDDEN_CMDS: readonly number[] = [
  8, 9, 10, 11, 12, 13, 14, 18, 50, 51, 52,
];

/** Sub-orders for `Kb2Cmd.CMD` (cmd 0). */
export const Kb2Order = {
  GET_PROTO_VER: 1,
  SAVE_PARAM: 2,
  RELOAD_PARAM: 3,
  QUERY_WIN_LOCK: 32,
  QUERY_WIN_MODE: 33,
  QUERY_MAC_MODE: 34,
  TRAVEL: 37,
  GET_KB_NAME: 38,
  SWITCH_WIN: 48,
  SWITCH_MAC: 49,
  SWITCH_DEAD_ZONE: 52,
  SET_REPORT_RATE: 80,
  SWITCH_PROFILE: 112,
  QUERY_SUPPORT_AXIS: 118,
} as const;

/** Sub-orders OpenKey never transmits on `Kb2Cmd.CMD`. */
export const SPARKLINK_FORBIDDEN_ORDERS: readonly number[] = [4, 12, 13, 14, 15, 16, 17];

/** Per-key field IDs (`bi` enum) for `Kb2Cmd.KEY` (cmd 35). */
export const Kb2KeyField = {
  FN0: 0,
  FN1: 1,
  FN2: 2,
  FN3: 3,
  DB0: 4,
  MODE: 8,
  RT_PRESS: 20,
  RT_RELEASE: 21,
  PRESS_DEADZONE: 22,
  RELEASE_DEADZONE: 23,
  KEY_RELEASE_TRAVEL: 24,
  KEY_AXIS: 25,
} as const;

/** Upper nibble of `Kb2KeyField.MODE` byte. */
export const Kb2TouchMode = {
  GLOBAL: 0,
  SINGLE: 1,
  RAPID_TRIGGER: 2,
} as const;

/** `Kb2Order.SET_REPORT_RATE` (80) values: 0 = 8000 Hz .. 6 = 125 Hz; 7 = query. */
export const SPARKLINK_POLLING_RATES: readonly { code: number; hz: number }[] = [
  { code: 0, hz: 8000 },
  { code: 1, hz: 4000 },
  { code: 2, hz: 2000 },
  { code: 3, hz: 1000 },
  { code: 4, hz: 500 },
  { code: 5, hz: 250 },
  { code: 6, hz: 125 },
];

export const SPARKLINK_POLLING_QUERY = 7;
export const SPARKLINK_PROFILE_QUERY = 4;
export const SPARKLINK_DEADZONE_QUERY = 2;

export const SPARKLINK_CUSTOM_LIGHT_MODE = 21;
export const SPARKLINK_OFF_LIGHT_MODE = 99;
export const SPARKLINK_BRIGHTNESS_MAX = 5;
export const SPARKLINK_SPEED_MAX = 5;

export interface SparkLinkModel {
  vendorId: number;
  productId: number;
  brand: string;
  model: string;
  size: '60' | '65' | '75' | 'tkl' | 'full';
  maxTravelMm: number;
}

/** All 27 SparkLink KB2 Hall-effect USB IDs (`1CA2:1601..161B`) from `drive.rkgaming.com` & `drive2.rkgaming.com`. */
export const SPARKLINK_MODELS: readonly SparkLinkModel[] = [
  {
    vendorId: 0x1ca2,
    productId: 0x1601,
    brand: 'Royal Kludge',
    model: 'RK SparkLink HE (1601)',
    size: '75',
    maxTravelMm: 3.5,
  },
  {
    vendorId: 0x1ca2,
    productId: 0x1602,
    brand: 'Royal Kludge',
    model: 'RK SparkLink HE (1602)',
    size: '65',
    maxTravelMm: 3.5,
  },
  {
    vendorId: 0x1ca2,
    productId: 0x1603,
    brand: 'Royal Kludge',
    model: 'RK SparkLink HE (1603)',
    size: '75',
    maxTravelMm: 3.5,
  },
  {
    vendorId: 0x1ca2,
    productId: 0x160c,
    brand: 'Royal Kludge',
    model: 'RK SparkLink HE (160C)',
    size: '75',
    maxTravelMm: 3.5,
  },
  {
    vendorId: 0x1ca2,
    productId: 0x160d,
    brand: 'Royal Kludge',
    model: 'RK SparkLink HE (160D)',
    size: '65',
    maxTravelMm: 3.5,
  },
  {
    vendorId: 0x1ca2,
    productId: 0x1618,
    brand: 'Royal Kludge',
    model: 'RK SparkLink HE (1618)',
    size: '75',
    maxTravelMm: 3.5,
  },
  {
    vendorId: 0x1ca2,
    productId: 0x1607,
    brand: 'Royal Kludge',
    model: 'RK C87 HE',
    size: 'tkl',
    maxTravelMm: 3.5,
  },
  {
    vendorId: 0x1ca2,
    productId: 0x1609,
    brand: 'Royal Kludge',
    model: 'RK C61 HE',
    size: '60',
    maxTravelMm: 3.5,
  },
  {
    vendorId: 0x1ca2,
    productId: 0x1617,
    brand: 'Royal Kludge',
    model: 'RK C61 HE (ES)',
    size: '60',
    maxTravelMm: 3.5,
  },
  {
    vendorId: 0x1ca2,
    productId: 0x161a,
    brand: 'Royal Kludge',
    model: 'RK C61 HE (FR)',
    size: '60',
    maxTravelMm: 3.5,
  },
  {
    vendorId: 0x1ca2,
    productId: 0x1605,
    brand: 'Royal Kludge',
    model: 'RK C68 HE',
    size: '65',
    maxTravelMm: 3.5,
  },
  {
    vendorId: 0x1ca2,
    productId: 0x1616,
    brand: 'Royal Kludge',
    model: 'RK C68 HE V2',
    size: '65',
    maxTravelMm: 3.5,
  },
  {
    vendorId: 0x1ca2,
    productId: 0x1612,
    brand: 'Royal Kludge',
    model: 'RK C68 HE (FR)',
    size: '65',
    maxTravelMm: 3.5,
  },
  {
    vendorId: 0x1ca2,
    productId: 0x1613,
    brand: 'Royal Kludge',
    model: 'RK C68 HE (DE)',
    size: '65',
    maxTravelMm: 3.5,
  },
  {
    vendorId: 0x1ca2,
    productId: 0x1614,
    brand: 'Royal Kludge',
    model: 'RK C68 HE (ES)',
    size: '65',
    maxTravelMm: 3.5,
  },
  {
    vendorId: 0x1ca2,
    productId: 0x1615,
    brand: 'Royal Kludge',
    model: 'RK C68 HE (JP)',
    size: '65',
    maxTravelMm: 3.5,
  },
  {
    vendorId: 0x1ca2,
    productId: 0x1606,
    brand: 'Royal Kludge',
    model: 'RK C84 HE',
    size: '75',
    maxTravelMm: 3.5,
  },
  {
    vendorId: 0x1ca2,
    productId: 0x1604,
    brand: 'Royal Kludge',
    model: 'RK C98 HE',
    size: 'full',
    maxTravelMm: 3.5,
  },
  {
    vendorId: 0x1ca2,
    productId: 0x160e,
    brand: 'Royal Kludge',
    model: 'RK C98 HE (DE)',
    size: 'full',
    maxTravelMm: 3.5,
  },
  {
    vendorId: 0x1ca2,
    productId: 0x160f,
    brand: 'Royal Kludge',
    model: 'RK C98 HE (FR)',
    size: 'full',
    maxTravelMm: 3.5,
  },
  {
    vendorId: 0x1ca2,
    productId: 0x1610,
    brand: 'Royal Kludge',
    model: 'RK C98 HE (ES)',
    size: 'full',
    maxTravelMm: 3.5,
  },
  {
    vendorId: 0x1ca2,
    productId: 0x1611,
    brand: 'Royal Kludge',
    model: 'RK C98 HE (JP)',
    size: 'full',
    maxTravelMm: 3.5,
  },
  {
    vendorId: 0x1ca2,
    productId: 0x1608,
    brand: 'Royal Kludge',
    model: 'RK C96 HE',
    size: 'full',
    maxTravelMm: 3.5,
  },
  {
    vendorId: 0x1ca2,
    productId: 0x160b,
    brand: 'Royal Kludge',
    model: 'RK X87 HE',
    size: 'tkl',
    maxTravelMm: 3.5,
  },
  {
    vendorId: 0x1ca2,
    productId: 0x160a,
    brand: 'Royal Kludge',
    model: 'RK M75 HE',
    size: '75',
    maxTravelMm: 3.5,
  },
  {
    vendorId: 0x1ca2,
    productId: 0x1619,
    brand: 'Royal Kludge',
    model: 'RK M75 HE (UK)',
    size: '75',
    maxTravelMm: 3.5,
  },
  {
    vendorId: 0x1ca2,
    productId: 0x161b,
    brand: 'Royal Kludge',
    model: 'RK M75 HE (ES)',
    size: '75',
    maxTravelMm: 3.5,
  },
];

export function sparkLinkModel(vendorId: number, productId: number): SparkLinkModel | undefined {
  return SPARKLINK_MODELS.find((m) => m.vendorId === vendorId && m.productId === productId);
}

export const SLICE_SOURCE =
  'mMobiusStrip/slice75he-native (MIT; facts only): protocol notes, tested on a real Slice75 HE';

export const SLICE75: SparkLinkModel = {
  vendorId: 0x1ca3,
  productId: 0x0701,
  brand: 'Chilkey',
  model: 'Slice75 HE',
  size: '75',
  maxTravelMm: 4,
};
const SLICE_IDS: readonly (readonly [number, number])[] = [
  [0x1ca3, 0x0701],
  [0x1ca3, 0x0d01],
  [0x1ca3, 0x0703],
  [0x1ca5, 0x0701],
];
/** Keyboards of other makers with the same USB numbers. The maker's page turns them away as well. */
const OTHER_NAMES = /gaming keyboard pro|magforce|gateron|gt60|zynoo/i;
/** What the Slice75 HE answers when it is asked for its layout. */
export const SLICE_LAYOUT = 31;

/** Whether to ask the keyboard if it is a Slice75 HE. */
export function mayBeSlice75(id: { vendorId: number; productId: number; productName: string }) {
  return (
    SLICE_IDS.some(([v, p]) => v === id.vendorId && p === id.productId) &&
    !OTHER_NAMES.test(id.productName)
  );
}
