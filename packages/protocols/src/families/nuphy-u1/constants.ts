import type { Direction, EffectDescriptor } from '@openkey/core';

export const NUPHY_U1_PROTOCOL_ID = 'nuphy-u1';
export const USAGE_PAGE = 0x0001;
export const USAGE = 0x0000;
export const REPORT_BYTES = 64;
/** Where data starts in a packet, and how much one packet carries. */
export const DATA_AT = 8;
export const DATA_BYTES = REPORT_BYTES - DATA_AT;

/** Commands of NuPhy's own web app that OpenKey uses. */
export const Cmd = {
  GET_BASE: 0xa0,
  GET_FIRMWARE: 0xa1,
  GET_DEFAULT_KEYS: 0xb1,
  GET_KEYS: 0xb2,
  SET_KEYS: 0xb3,
  GET_PAIRS: 0xb5,
  SET_PAIRS: 0xb6,
  GET_TAP: 0xb8,
  SET_TAP: 0xb9,
  GET_TOGGLE: 0xbb,
  SET_TOGGLE: 0xbc,
  GET_MACRO: 0xc2,
  SET_MACRO: 0xc3,
  GET_KEY_COLORS: 0xd2,
  GET_LIGHT: 0xd5,
  SET_LIGHT: 0xd6,
  SET_KEY_COLORS: 0xd8,
  GET_FUNC: 0xe1,
  SET_FUNC: 0xe2,
  SECRET_KEY: 0xee,
  GET_SLEEP: 0xf3,
  SET_SLEEP: 0xf5,
} as const;
/**
 * The only commands that may leave OpenKey. Everything else is refused, among them the ones that
 * restore the layers (B4), clear the keyboard (F1) and start the firmware updater (EF).
 */
export const ALLOWED: ReadonlySet<number> = new Set(Object.values(Cmd));

export const MODES = ['Mac', 'Windows'] as const;
export const MACROS = 32;
export const MACRO_BYTES = 2048;
export const SPEED_MAX = 4;
export const BRIGHTNESS_MAX = 100;

/** Places in the 17 (newer firmware 22) bytes of lighting each mode has. */
export const Light = {
  EFFECT: 0,
  BRIGHTNESS: 1,
  /** Counted down from 4. */
  SPEED: 2,
  DIRECTION: 3,
  COLORFUL: 4,
  COLOR: 6,
  SIDE_COLORFUL: 12,
  SIDE_COLOR: 14,
  SHAPE: 17,
  SHAPE_COLOR: 18,
  SHAPE_SPEED: 21,
} as const;
export const LIGHT_BYTES = 17;
export const LIGHT_BYTES_WITH_SHAPE = 22;

export const CUSTOM_EFFECT = 21;
const SHAPE_EFFECT = 22;
/** Drawn shapes are one effect of the keyboard with a number beside it; here each has its own. */
export const FIRST_SHAPE = 100;
export const SHAPES = [
  'Heart',
  'Smiley',
  'Crying face',
  'Butterfly',
  'Crescent moon',
  'Right arrow',
  'Left arrow',
  'Four-leaf clover',
] as const;

type Row = readonly [
  effect: number,
  name: string,
  color: boolean,
  colorful: boolean,
  speed: boolean,
];
const EFFECTS: readonly Row[] = [
  [1, 'Spectrum', true, true, true],
  [2, 'Gradient', true, true, false],
  [3, 'Static', true, true, false],
  [4, 'Breathing', true, true, true],
  [5, 'Flowers', true, true, true],
  [6, 'Wave', true, true, true],
  [7, 'Up and down wave', true, true, true],
  [8, 'Fountain', true, true, true],
  [9, 'Galaxy', true, true, true],
  [10, 'Spin', true, true, true],
  [11, 'Ripples', true, true, true],
  [12, 'Single key', true, true, true],
  [13, 'Cells', true, true, true],
  [14, 'Streamer', true, true, true],
  [15, 'Rain', true, true, true],
  [16, 'Wave bar', false, false, true],
  [17, 'Gaming', true, false, true],
  [18, 'Identify', true, false, true],
  [19, 'Windmill', true, false, true],
  [20, 'Diagonal', false, false, true],
];
const IDENTIFY = 18;
/** The two directions of an effect; the first is stored as 0. */
const DIRECTIONS: Record<number, [Direction, Direction]> = {
  6: ['right', 'left'],
  7: ['down', 'up'],
  8: ['outwards', 'inwards'],
  10: ['clockwise', 'anticlockwise'],
};
export const directionsOf = (effect: number): readonly Direction[] => DIRECTIONS[effect] ?? [];

/** Halo boards have no Identify effect, and the ones behind it move up. */
export function effectsOf(has: {
  identify: boolean;
  custom: boolean;
  shapes: boolean;
}): EffectDescriptor[] {
  const rows = has.identify
    ? EFFECTS
    : EFFECTS.filter(([id]) => id !== IDENTIFY).map(([id, ...rest]): Row => [
        id > IDENTIFY ? id - 1 : id,
        ...rest,
      ]);
  return [
    ...rows.map(([id, name, color, colorful, speed]) => ({
      id,
      name,
      controls: { color, colorful, brightness: true, speed, direction: [...directionsOf(id)] },
    })),
    ...(has.shapes
      ? SHAPES.map((name, i) => ({
          id: FIRST_SHAPE + i,
          name,
          controls: { color: true, colorful: false, brightness: true, speed: true, direction: [] },
        }))
      : []),
    ...(has.custom
      ? [
          {
            id: CUSTOM_EFFECT,
            name: 'Per-key',
            controls: {
              color: false,
              colorful: false,
              brightness: true,
              speed: false,
              direction: [],
            },
          },
        ]
      : []),
  ];
}
/** The effect number and shape the keyboard stores for one of the effects above. */
export const storedEffect = (id: number): { effect: number; shape?: number } =>
  id >= FIRST_SHAPE ? { effect: SHAPE_EFFECT, shape: id - FIRST_SHAPE } : { effect: id };
export const shownEffect = (effect: number, shape: number): number =>
  effect === SHAPE_EFFECT ? FIRST_SHAPE + (shape & 7) : effect;
