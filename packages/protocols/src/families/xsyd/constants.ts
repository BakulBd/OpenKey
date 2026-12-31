export const XSYD_PROTOCOL_ID = 'xsyd';
export const XSYD_SOURCE =
  'the maker’s own web page (hub.xsyd.top): commands, key codes and distances; facts only';
export const PAGES: readonly number[] = [0xffb0, 0xff80];
export const REPORT_BYTES = 64;
/** The keyboard numbers its keys, switches and lights by row and column of this grid. */
export const ROWS = 6;
export const COLS = 21;
export const LAYERS = 4;

/** Group in the high byte, command in the low one. */
export const Op = {
  VERSION: 0x0101,
  INFO: 0x0102,
  FEATURES: 0x0103,
  SAVE: 0x0202,
  PROFILE: 0x0203,
  SYSTEM: 0x0204,
  POLLING: 0x0205,
  LIGHT_AREAS: 0x0208,
  SPACE_LIGHTS: 0x020b,
  PRECISION: 0x020c,
  MACRO_SPACE: 0x020e,
  KEY_ROW: 0x0301,
  KEY: 0x0303,
  SET_KEY: 0x0304,
  SHAPE: 0x0305,
  FACTORY_ROW: 0x0306,
  SWITCH: 0x0401,
  SET_SWITCH: 0x0402,
  LIGHT: 0x0501,
  SET_LIGHT: 0x0502,
  KEY_COLORS: 0x0503,
  SET_KEY_COLORS: 0x0504,
  RECORD: 0x0601,
  SET_RECORD: 0x0602,
  MACRO: 0x0701,
  SET_MACRO: 0x0702,
  STEPS: 0x0703,
  SET_STEPS: 0x0704,
} as const;

/** What `SAVE` keeps, by the group of the command that changed it. */
export const SAVE_PART: Record<number, number> = { 3: 4, 4: 2, 5: 3, 6: 5, 7: 6 };

/** Polling rates by the keyboard's number. */
export const HZ: readonly number[] = [8000, 4000, 2000, 1000, 500, 250, 125];
export const LEVEL = { min: 0, max: 100 };

export const MAIN_AREA = 0;
/** The side light of the AK680 V3: "Decorate1" of the maker's app, with the effects L1 to L6. */
export const SIDE_AREA = 1;
export const SIDE_MODES = 6;
/** Tables of `LIGHT`: the effect with its levels, and eight colours. */
export const LightTable = { EFFECT: 0, PALETTE: 1 } as const;
export const PALETTE_COLORS = 8;
export const COLORS_PER_PACKET = 15;
export const EFFECT_OFF = 0xff;
/** Colour number 0 runs through the rainbow; the maker's app lets people change numbers 1 to 7. */
export const RAINBOW = 0;

/** Effects by number: seen on a real keyboard with the same firmware family, others as in the app. */
export const EFFECT_NAMES: readonly string[] = [
  'Static',
  'Horizontal wave',
  'Vertical wave',
  'Ripple',
  'Spiral',
  'Lucky rainbow',
  'Shining rainbow',
  'Breathing',
  'Moving window',
  'Colour wipe',
  'Arc wave',
  'Sine wave',
  'Random colours',
  'Twinkle',
  'Starlight',
  'Bouncing glow',
  'Reactive',
  'Reactive spread',
  'Reactive row',
];
export const EFFECTS_MAX = 20;
