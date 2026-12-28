import type { EffectDescriptor } from '@openkey/core';

/**
 * PhotonLink, the protocol of AULA's WIN 60 SE. Read as text from AULA's own web driver (A HUB,
 * hub.aulacn.com); docs/protocol/photonlink.md describes the packets.
 */
export const PHOTONLINK_PROTOCOL_ID = 'photonlink';
export const PHOTONLINK_SOURCE = 'AULA’s own web driver (A HUB, hub.aulacn.com)';
export const PHOTONLINK_USAGE_PAGE = 0xff00;
export const PHOTONLINK_USAGE = 0x0001;
export const PHOTONLINK_REPORT_BYTES = 64;

export const Cmd = {
  SYSTEM: 1,
  QUERY: 3,
  KEY: 4,
  LIGHT_QUERY: 5,
  LIGHT: 6,
  SWITCH: 7,
} as const;
/** Sub-commands, by command. */
export const Sub = {
  SYNC: 1,
  KEY_CODES: 1,
  SHORTEST_TRAVEL: 2,
  KEY_DEFINE: 1,
  KEY_MACRO: 2,
  KEY_SWITCH: 3,
  LIGHT_AREAS: 1,
  LIGHT_POSITIONS: 2,
  LIGHT_GLOBAL: 1,
  LIGHT_EFFECT: 2,
  LIGHT_COLORS: 3,
  LIGHT_SINGLE: 5,
  SWITCH: 1,
} as const;
export const READ = 0;
export const WRITE = 1;

/** Settings behind `Cmd.SWITCH`. */
export const Switch = { WIN_LOCK: 2, POLLING: 6, PROFILE: 7, SYSTEM: 8 } as const;

/**
 * The only commands OpenKey sends. Everything else is refused before it reaches the keyboard: the
 * firmware updater (2, all of it), restart, factory reset and reset of a function (1: 2, 3, 4),
 * calibration (7: function 1), and the maker's test commands (50, FF).
 */
export const ALLOWED: Readonly<Record<number, readonly number[]>> = {
  [Cmd.SYSTEM]: [Sub.SYNC],
  [Cmd.QUERY]: [Sub.KEY_CODES, Sub.SHORTEST_TRAVEL],
  [Cmd.KEY]: [Sub.KEY_DEFINE, Sub.KEY_MACRO, Sub.KEY_SWITCH],
  [Cmd.LIGHT_QUERY]: [Sub.LIGHT_AREAS, Sub.LIGHT_POSITIONS],
  [Cmd.LIGHT]: [Sub.LIGHT_GLOBAL, Sub.LIGHT_EFFECT, Sub.LIGHT_COLORS, Sub.LIGHT_SINGLE],
  [Cmd.SWITCH]: [Sub.SWITCH],
};
export const ALLOWED_SWITCHES: ReadonlySet<number> = new Set(Object.values(Switch));

export const POLLING_RATES = [8000, 4000, 2000, 1000, 500, 250, 125] as const;

/** The area with the key lights. */
export const MAIN_AREA = 0;
export const LEVEL_MAX = 100;
/** Not a number of the keyboard's: the light has its own switch. */
export const EFFECT_OFF = 0xff;
/** Bits of the light's global setting. */
export const Power = { MAIN: 2, GIF: 16 } as const;
/** Single lights in one packet. */
export const LEDS_PER_PACKET = 9;
export const SLEEP_MINUTES = [1, 2, 3, 5, 10, 15, 20, 25, 30, 45, 60, 120] as const;

/** In the keyboard's order. Its own list of areas says how many of them it has. */
const EFFECT_NAMES = [
  'Serene Eternity',
  'Dynamic Wave',
  'Wind Over Wheat',
  'Spectrum Breathing',
  'Steady Spectrum',
  'Brook Flow',
  'Rainbow Loop',
  'Grain of Light',
  'Chaos',
  'Downpour',
  'Dragonfly Touch',
  'Pinwheel Spin',
  'Tides',
  'Water Vortex',
  'Double Vortex',
  'Scan',
  'Color Block Slide',
  'Spark',
  'Snow Trail',
  'Ripple Touch',
] as const;
export const EFFECTS_MAX = EFFECT_NAMES.length;

/** The first effect stands still; the maker's app offers speed and direction for all others. */
export const effectsOf = (count: number, colors: number): EffectDescriptor[] => [
  {
    id: EFFECT_OFF,
    name: 'Off',
    controls: { color: false, colorful: false, brightness: false, speed: false, direction: [] },
  },
  ...EFFECT_NAMES.slice(0, count).map((name, id) => ({
    id,
    name,
    controls: {
      color: colors > 0,
      ...(colors > 1 ? { color2: true } : {}),
      colorful: false,
      brightness: true,
      speed: id > 0,
      direction: id > 0 ? (['right', 'left'] as EffectDescriptor['controls']['direction']) : [],
    },
  })),
];
