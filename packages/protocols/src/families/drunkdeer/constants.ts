import type { EffectDescriptor } from '@openkey/core';

export const DRUNKDEER_PROTOCOL_ID = 'drunkdeer';
export const DRUNKDEER_REPORT_BYTES = 64;
export const DRUNKDEER_CHUNK_BYTES = 56;
export const DRUNKDEER_REQ_PREFIX = 0x55;
export const DRUNKDEER_RES_PREFIX = 0xaa;

export const DdCmd = {
  GET_INFO: 0x03,
  GET_BASE: 0x04,
  GET_FUNC: 0x05,
  SET_FUNC: 0x06,
  GET_DEFAULT_MATRIX: 0x07,
  GET_USER_MATRIX: 0x08,
  SET_USER_MATRIX: 0x09,
  GET_KEY_COLORS: 0x0a,
  SET_KEY_COLORS: 0x0b,
  GET_MACRO: 0x0c,
  SET_MACRO: 0x0d,
  SET_PROFILE: 0x0e,
  GET_TRIGGER: 0xa0,
  SET_TRIGGER: 0xa1,
  GET_PUBLIC_INFO: 0xb2,
  // Forbidden commands (never sent by OpenKey):
  START_CALIBRATION: 0xa8,
  END_CALIBRATION: 0xa9,
  RESET: 0xee,
} as const;

/** Command prefixes that enter bootloader or flash ROM (never sent by OpenKey). */
export const FORBIDDEN_PREFIXES = new Set<number>([0x5f, 0x80, 0x81, 0x82, 0x83, 0x84]);
/** `0x55` sub-commands that calibrate or factory-reset (never sent by OpenKey). */
export const FORBIDDEN_SUBCMDS = new Set<number>([
  DdCmd.START_CALIBRATION,
  DdCmd.END_CALIBRATION,
  DdCmd.RESET,
]);

export const DD_BRIGHTNESS_MIN = 0;
export const DD_BRIGHTNESS_MAX = 4;
export const DD_SPEED_MIN = 0;
export const DD_SPEED_MAX = 4;
export const DD_CUSTOM_EFFECT = 0;
export const DD_OFF_EFFECT = 23;

/** Polling rate register values (`func[4] & 0x0F`, from `drunkdeer-antler.com`). */
export const DD_POLLING_RATES: readonly { code: number; hz: number }[] = [
  { code: 4, hz: 1000 },
  { code: 3, hz: 2000 },
  { code: 2, hz: 4000 },
  { code: 1, hz: 8000 },
];

export function ddCodeToHz(code: number): number {
  return DD_POLLING_RATES.find((p) => p.code === code)?.hz ?? 1000;
}

export function ddHzToCode(hz: number): number | undefined {
  return DD_POLLING_RATES.find((p) => p.hz === hz)?.code;
}

/** 24 built-in DrunkDeer Antler lighting modes (`0` Custom, `1..22` effects, `23` Off). */
export const DD_EFFECTS: readonly EffectDescriptor[] = [
  {
    id: 23,
    name: 'Off',
    controls: { color: false, colorful: false, brightness: false, speed: false, direction: [] },
  },
  {
    id: 1,
    name: 'Spectrum',
    controls: { color: false, colorful: false, brightness: true, speed: true, direction: [] },
  },
  {
    id: 2,
    name: 'Ladder',
    controls: { color: true, colorful: true, brightness: true, speed: true, direction: [] },
  },
  {
    id: 3,
    name: 'Static',
    controls: { color: true, colorful: true, brightness: true, speed: false, direction: [] },
  },
  {
    id: 4,
    name: 'Breathe',
    controls: { color: true, colorful: true, brightness: true, speed: true, direction: [] },
  },
  {
    id: 5,
    name: 'Flowers',
    controls: { color: false, colorful: false, brightness: true, speed: true, direction: [] },
  },
  {
    id: 6,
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
    id: 7,
    name: 'Up & Down Waves',
    controls: {
      color: true,
      colorful: true,
      brightness: true,
      speed: true,
      direction: ['up', 'down'],
    },
  },
  {
    id: 8,
    name: 'Fountain',
    controls: {
      color: true,
      colorful: true,
      brightness: true,
      speed: true,
      direction: ['inwards', 'outwards'],
    },
  },
  {
    id: 9,
    name: 'Galaxy',
    controls: { color: true, colorful: true, brightness: true, speed: true, direction: [] },
  },
  {
    id: 10,
    name: 'Spin',
    controls: {
      color: true,
      colorful: true,
      brightness: true,
      speed: true,
      direction: ['clockwise', 'anticlockwise'],
    },
  },
  {
    id: 11,
    name: 'Tide',
    controls: { color: true, colorful: true, brightness: true, speed: true, direction: [] },
  },
  {
    id: 12,
    name: 'Swing',
    controls: { color: true, colorful: true, brightness: true, speed: true, direction: [] },
  },
  {
    id: 13,
    name: 'Ripples',
    controls: { color: true, colorful: true, brightness: true, speed: true, direction: [] },
  },
  {
    id: 14,
    name: 'Steady on Ripple',
    controls: { color: true, colorful: true, brightness: true, speed: true, direction: [] },
  },
  {
    id: 15,
    name: 'Single Order',
    controls: { color: true, colorful: true, brightness: true, speed: true, direction: [] },
  },
  {
    id: 16,
    name: 'Palace',
    controls: { color: true, colorful: true, brightness: true, speed: true, direction: [] },
  },
  {
    id: 17,
    name: 'Piano',
    controls: { color: true, colorful: true, brightness: true, speed: true, direction: [] },
  },
  {
    id: 18,
    name: 'Streamer',
    controls: { color: true, colorful: true, brightness: true, speed: true, direction: [] },
  },
  {
    id: 19,
    name: 'Rain',
    controls: { color: true, colorful: true, brightness: true, speed: true, direction: [] },
  },
  {
    id: 20,
    name: 'Starlight',
    controls: { color: true, colorful: true, brightness: true, speed: true, direction: [] },
  },
  {
    id: 21,
    name: 'Fireworks',
    controls: { color: true, colorful: true, brightness: true, speed: true, direction: [] },
  },
  {
    id: 22,
    name: 'Wave Zone',
    controls: { color: true, colorful: true, brightness: true, speed: true, direction: [] },
  },
  {
    id: 0,
    name: 'Per-key (Custom)',
    controls: { color: false, colorful: false, brightness: true, speed: false, direction: [] },
  },
];
