import type { Direction, EffectDescriptor } from '@openkey/core';

export const DRUNKDEER_PROTOCOL_ID = 'drunkdeer';
export const USAGE_PAGE = 0x0001;
export const USAGE = 0x0000;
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
  GET_DYNAMIC: 0xa2,
  SET_DYNAMIC: 0xa3,
  GET_TAP_HOLD: 0xa4,
  SET_TAP_HOLD: 0xa5,
  GET_TOGGLE: 0xa6,
  SET_TOGGLE: 0xa7,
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

/** Places in the 64 bytes of settings each profile has. */
export const Func = {
  /** Low half: 1 Windows, 2 Mac. */
  SYSTEM: 1,
  /** Low half: polling rate. */
  RATE: 4,
  /** NuPhy: minutes until sleep, with bit 7 for "sleeps at all". */
  SLEEP: 5,
  /** Bit 0 Win key, bit 1 Alt + Tab, bit 2 Alt + F4 off. */
  LOCKS: 6,
  /** Bit 0 fast mode; bits 5–7 how much the keyboard steadies a key. */
  MODE: 7,
  EFFECT: 8,
  BRIGHTNESS: 9,
  /** Counted down from 4. */
  SPEED: 10,
  DIRECTION: 11,
  COLORFUL: 12,
  COLOR: 14,
  /** WH80: 1 = never sleeps, then the minutes. */
  SLEEP_OFF: 43,
  SLEEP_MINUTES: 44,
} as const;
/** In a block for one more light (logo, side …). */
export const Zone = { COLORFUL: 3, COLOR: 5 } as const;

export const SPEED_MAX = 4;
export const CUSTOM_EFFECT = 0;
export const EFFECT_OFF = 23;
/** DrunkDeer counts brightness in four steps, NuPhy in percent. */
export const BRIGHTNESS_MAX = { DrunkDeer: 4, NuPhy: 100 } as const;

/** Polling rates by the low half of `Func.RATE`. */
export const POLLING_RATES: readonly { code: number; hz: number }[] = [
  { code: 4, hz: 1000 },
  { code: 3, hz: 2000 },
  { code: 2, hz: 4000 },
  { code: 1, hz: 8000 },
];

/** The two directions of an effect; the first is stored as 0. */
const DIRECTIONS: Record<number, [Direction, Direction]> = {
  6: ['right', 'left'],
  7: ['down', 'up'],
  8: ['outwards', 'inwards'],
  10: ['clockwise', 'anticlockwise'],
};
export const directionsOf = (effect: number): readonly Direction[] => DIRECTIONS[effect] ?? [];

/** `[mode, name, own colour and rainbow, speed]` */
const EFFECTS: readonly [mode: number, name: string, colors: boolean, speed: boolean][] = [
  [1, 'Spectrum', false, true],
  [2, 'Gradient', true, true],
  [3, 'Static', true, false],
  [4, 'Breathing', true, true],
  [5, 'Flowers', false, true],
  [6, 'Wave', true, true],
  [7, 'Up and down wave', true, true],
  [8, 'Fountain', true, true],
  [9, 'Galaxy', true, true],
  [10, 'Spin', true, true],
  [11, 'Tide', true, true],
  [12, 'Swing', true, true],
  [13, 'Ripples', true, true],
  [14, 'Ripples on light', true, true],
  [15, 'Single key', true, true],
  [16, 'Cells', true, true],
  [17, 'Piano', true, true],
  [18, 'Streamer', true, true],
  [19, 'Rain', true, true],
  [20, 'Starlight', true, true],
  [21, 'Fireworks', true, true],
  [22, 'Wave bar', true, true],
];
const NONE = {
  color: false,
  colorful: false,
  brightness: false,
  speed: false,
  direction: [],
} satisfies EffectDescriptor['controls'];

/** NuPhy's app has no Off (it turns the brightness to 0) and leaves out three of the effects. */
export const effectsOf = (brand: keyof typeof BRIGHTNESS_MAX): EffectDescriptor[] => [
  ...(brand === 'DrunkDeer' ? [{ id: EFFECT_OFF, name: 'Off', controls: NONE }] : []),
  ...EFFECTS.filter(([id]) => brand === 'DrunkDeer' || ![3, 20, 21].includes(id)).map(
    ([id, name, colors, speed]) => ({
      id,
      name,
      controls: {
        color: colors,
        colorful: colors,
        brightness: true,
        speed,
        direction: [...directionsOf(id)],
      },
    }),
  ),
  { id: CUSTOM_EFFECT, name: 'Per-key', controls: { ...NONE, brightness: true } },
];
