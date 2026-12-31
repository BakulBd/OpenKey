import { fitKeys } from '@openkey/core';
import type { EffectDescriptor, KeyboardLayout, PhysicalKey } from '@openkey/core';
import { K6N1_EFFECTS, MCU951_EFFECTS, SDK4_EFFECTS } from './constants.js';

/** parsaj-dev/sdcx-keypad sends brightness and speed 0 to 4 to every model it knows. */
const LEVELS = 4;

export interface SdcxInputSpec {
  id: string;
  label: string;
  /** Sparse key_index addressed in keymap (slot * 4) and per-key RGB (slot * 3) tables. */
  slot: number;
  /** True for backlit keys (layout state 1); false for rotary encoder inputs (state 0). */
  backlit: boolean;
  /** Default HID Keyboard usage where the layout names a single key; 0 otherwise. */
  usage: number;
  x: number;
  y: number;
  w: number;
  h: number;
}

export interface SdcxModelLayout {
  rows: number;
  cols: number;
  /** Upper bound of key indices in keymap and per-key RGB buffers. */
  keyIndexMax: number;
  inputs: readonly SdcxInputSpec[];
}

export interface SdcxModel {
  id: string;
  vendorId: number;
  productId: number;
  brand: string;
  model: string;
  mcu: string;
  /** Number of physical rotary encoders reported in DEVICES.md. */
  encoders: number;
  /** Physical positions and sparse indices, or null when no reference layout exists. */
  layout: SdcxModelLayout | null;
  effects: readonly EffectDescriptor[];
  customEffect?: number;
  maxBrightness: number;
  maxSpeed: number;
  layoutSource: string;
}

/** `slots.length` keys in rows of `columns`, with the known factory usages where there are any. */
const grid = (slots: readonly number[], columns: number, usages: readonly number[] = []) =>
  slots.map((slot, i): SdcxInputSpec => ({
    id: `k${i + 1}`,
    label: `Key ${i + 1}`,
    slot,
    backlit: true,
    usage: usages[i] ?? 0,
    x: i % columns,
    y: Math.floor(i / columns),
    w: 1,
    h: 1,
  }));

/** The three inputs of a knob side by side: turn left, press, turn right. */
const knob = (
  id: string,
  [left, press, right]: readonly [number, number, number],
  x: number,
  y: number,
  turns: readonly [string, string] = ['ccw', 'cw'],
): SdcxInputSpec[] =>
  (
    [
      [left, turns[0], '↺ Turn'],
      [press, 'press', 'Press'],
      [right, turns[1], '↻ Turn'],
    ] as const
  ).map(([slot, part, label], i) => ({
    id: `${id}-${part}`,
    label,
    slot,
    backlit: false,
    usage: 0,
    x: x + i,
    y,
    w: 1,
    h: 1,
  }));

const count = (n: number) => Array.from({ length: n }, (_, i) => i);

/**
 * HCY-K006 (0816:246F): 6 keys plus 1 clickable rotary encoder.
 * Hardware keymap checks confirm index 17 is clockwise (volume up) and 18 is counter-clockwise
 * (volume down), opposite the captions in the vendor layout file.
 */
export const HCY_K006: SdcxModel = {
  id: 'sdcx-hcy-k006',
  vendorId: 0x0816,
  productId: 0x246f,
  brand: 'SDINNOVATION',
  model: 'HCY-K006',
  mcu: '951',
  encoders: 1,
  layout: {
    rows: 6,
    cols: 5,
    keyIndexMax: 19,
    inputs: [...grid(count(6), 3), ...knob('knob', [18, 16, 17], 3.5, 0.5)],
  },
  effects: MCU951_EFFECTS,
  customEffect: 5,
  maxBrightness: 4,
  maxSpeed: 4,
  layoutSource: 'SDCX layout 0816_246f and hardware knob direction check in PROTOCOL.md',
};

/** SD014-K007 (0816:2473): 12 keys plus 2 clickable rotary encoders. */
export const SD014_K007: SdcxModel = {
  id: 'sdcx-sd014-k007',
  vendorId: 0x0816,
  productId: 0x2473,
  brand: 'SDINNOVATION',
  model: 'SD014-K007',
  mcu: '951',
  encoders: 2,
  layout: {
    rows: 6,
    cols: 5,
    keyIndexMax: 22,
    inputs: [
      ...grid(count(12), 4),
      ...knob('knob1', [18, 16, 17], 4.5, 0),
      ...knob('knob2', [21, 19, 20], 4.5, 2),
    ],
  },
  effects: MCU951_EFFECTS,
  customEffect: 5,
  maxBrightness: LEVELS,
  maxSpeed: LEVELS,
  layoutSource: 'SDCX layout 0816_2473',
};

/**
 * G-LRA k6_n1 (36AE:246F): 6 keys plus 1 clickable rotary encoder on MCU 9520.
 * Turn labels follow the layout positions and await hardware confirmation.
 */
export const GLRA_K6_N1: SdcxModel = {
  id: 'sdcx-glra-k6-n1',
  vendorId: 0x36ae,
  productId: 0x246f,
  brand: 'G-LRA',
  model: 'k6_n1',
  mcu: '9520',
  encoders: 1,
  layout: {
    rows: 4,
    cols: 7,
    keyIndexMax: 28,
    inputs: [
      ...grid([0, 1, 2, 7, 8, 9], 3, [0x5c, 0x5d, 0x5e, 0x59, 0x5a, 0x5b]),
      ...knob('knob', [5, 4, 6], 3.5, 0.5, ['turn-a', 'turn-b']),
    ],
  },
  effects: K6N1_EFFECTS,
  customEffect: 12,
  // Vendor JSON declares brightnessLevel 5 (0..4) and speedLevel 3 (0..2).
  maxBrightness: 4,
  maxSpeed: 2,
  layoutSource: 'SDCX layout 36ae_246f (unverified on hardware)',
};

/** SD-K4 / HCY-004 (7DFA:DCFD): 4 keys in a row, no rotary encoder. */
export const SD_K4: SdcxModel = {
  id: 'sdcx-sd-k4',
  vendorId: 0x7dfa,
  productId: 0xdcfd,
  brand: 'SDCXinnovation',
  model: 'SD-K4',
  mcu: '9800',
  encoders: 0,
  layout: {
    rows: 1,
    cols: 8,
    keyIndexMax: 4,
    inputs: [...grid(count(4), 4, [0x14, 0x09, 0x0b, 0x2c])],
  },
  effects: SDK4_EFFECTS,
  customEffect: 5,
  maxBrightness: LEVELS,
  maxSpeed: LEVELS,
  layoutSource: 'SDCX layout 7dfa_dcfd',
};

/**
 * K009 (0816:2471): 9 keys in a 3x3 grid plus 2 clickable rotary encoders.
 */
export const K009: SdcxModel = {
  id: 'sdcx-k009',
  vendorId: 0x0816,
  productId: 0x2471,
  brand: 'SDINNOVATION',
  model: 'K009',
  mcu: '951',
  encoders: 2,
  layout: {
    rows: 6,
    cols: 5,
    keyIndexMax: 22,
    inputs: [
      ...grid(count(9), 3),
      ...knob('knob1', [18, 16, 17], 3.5, 0),
      ...knob('knob2', [21, 19, 20], 3.5, 2),
    ],
  },
  effects: MCU951_EFFECTS,
  customEffect: 5,
  maxBrightness: LEVELS,
  maxSpeed: LEVELS,
  layoutSource: 'K009 physical rows and encoder assignments in the SDCX layout table',
};

/**
 * Only the five keypads documented in DEVICES.md are matched. Other USB IDs in the vendor WebHID
 * filter list have not been verified on hardware and include shared vendor IDs.
 */
export const SDCX_MODELS: readonly SdcxModel[] = [HCY_K006, SD014_K007, GLRA_K6_N1, SD_K4, K009];

export const sdcxModel = (vendorId: number, productId: number): SdcxModel | undefined =>
  SDCX_MODELS.find((m) => m.vendorId === vendorId && m.productId === productId);

export function sdcxLayout(m: SdcxModel): KeyboardLayout {
  const name = `${m.brand} ${m.model}`;
  if (!m.layout) {
    return { id: m.id, name, width: 1, height: 1, keys: [], source: m.layoutSource };
  }
  const raw: PhysicalKey[] = m.layout.inputs.map((k) => ({
    id: k.id,
    label: k.label,
    slot: k.slot,
    light: k.backlit ? k.slot : null,
    usage: k.usage,
    x: k.x,
    y: k.y,
    w: k.w,
    h: k.h,
  }));
  const fitted = fitKeys(raw);
  return {
    id: m.id,
    name,
    width: fitted.width,
    height: fitted.height,
    keys: fitted.keys,
    source: m.layoutSource,
  };
}
