import type { EffectDescriptor } from '@openkey/core';

/**
 * SDCX / SDINNOVATION macro pads and small keyboards. Packet facts come from the vendor's WebHID
 * configurator (sdcx-tech.com) and community notes.
 */
export const SDCX_PROTOCOL_ID = 'sdcx-keypad';
export const SDCX_SOURCE =
  'SDCX WebHID configurator (sdcx-tech.com) protocol documentation; facts only';
export const SDCX_USAGE_PAGE = 0xff00;
export const SDCX_USAGE = 0x0002;
export const SDCX_REPORT_BYTES = 64;

/** Command group byte for configuration transfers (wire byte 0). */
export const SDCX_GROUP = 0x06;
/** Leading byte of every device reply and unsolicited lighting notice. */
export const SDCX_REPLY_MARK = 0xaa;
/** Second byte of an unsolicited lighting change pushed by the device (AA FA …). */
export const SDCX_ASYNC_LIGHT = 0xfa;

/** Data payload bytes per chunk for keymap and per-key RGB transfers. */
export const SDCX_CHUNK_BYTES = 56;
/** Wire offset where chunk payload bytes begin in bulk keymap and per-key RGB frames. */
export const SDCX_BULK_DATA_AT = 8;
export const SDCX_KEY_BYTES = 4;
export const SDCX_RGB_BYTES = 3;
export const SDCX_LIGHT_BLOCK_BYTES = 11;

export const MACRO_BYTES = 4096;
export const PLAYABLE_SLOTS = 16;

export const Sub = {
  GET_CONFIG: 0x05,
  GET_FACTORY: 0x07,
  GET_KEYMAP: 0x08,
  SET_KEYMAP_BULK: 0x09,
  GET_LIGHT: 0x0a,
  SET_LIGHT: 0x0b,
  GET_MACROS: 0x0c,
  SET_MACROS: 0x0d,
  SET_KEY_SINGLE: 0x10,
  SET_PER_KEY_RGB_BULK: 0x12,
  GET_PER_KEY_RGB: 0x13,
  SET_PER_KEY_RGB_SINGLE: 0x14,
  GET_MODE_DEFAULTS: 0x16,
  SET_AUTO_SLEEP: 0xfc,
} as const;

/** Allow-list checked by SdcxSession before any packet leaves the host. */
export const ALLOWED_SUBS: ReadonlySet<number> = new Set(Object.values(Sub));

export const EFFECT_OFF = 0;

const mode = (
  id: number,
  name: string,
  opts: { brightness?: boolean; speed?: boolean; color?: boolean } = {},
): EffectDescriptor => ({
  id,
  name,
  controls: {
    color: opts.color ?? false,
    colorful: opts.color ?? false,
    brightness: opts.brightness ?? false,
    speed: opts.speed ?? false,
    direction: [],
  },
});

/** Modes shared at the same wire numbers across every documented SDCX keypad layout. */
export const COMMON_EFFECTS: readonly EffectDescriptor[] = [
  mode(0, 'Off'),
  mode(1, 'Steady on', { brightness: true, color: true }),
  mode(2, 'Breath', { brightness: true, speed: true, color: true }),
];

/** Six-mode table of HCY-K006 (0816:246F) and SD014-K007 (0816:2473). */
export const MCU951_EFFECTS: readonly EffectDescriptor[] = [
  ...COMMON_EFFECTS,
  mode(3, 'Press-lit', { brightness: true, speed: true, color: true }),
  mode(4, 'Tidal', { brightness: true, speed: true, color: true }),
  mode(5, 'Custom', { brightness: true }),
];

/** Six-mode table of SD-K4 (7DFA:DCFD). */
export const SDK4_EFFECTS: readonly EffectDescriptor[] = [
  ...COMMON_EFFECTS,
  mode(3, 'Press-lit', { brightness: true, speed: true, color: true }),
  mode(4, 'Rainbow gradient', { brightness: true, speed: true, color: true }),
  mode(5, 'Custom', { brightness: true }),
];

/** Thirteen-mode table declared for G-LRA k6_n1 (36AE:246F); unverified on hardware. */
export const K6N1_EFFECTS: readonly EffectDescriptor[] = [
  ...COMMON_EFFECTS,
  mode(3, 'Spectrum', { brightness: true, speed: true }),
  mode(4, 'Horizontal stream', { brightness: true, speed: true, color: true }),
  mode(5, 'Vertical stream', { brightness: true, speed: true, color: true }),
  mode(6, 'Raindrops', { brightness: true, speed: true, color: true }),
  mode(7, 'Meteor', { brightness: true, speed: true, color: true }),
  mode(8, 'Starry sky', { brightness: true, speed: true }),
  mode(9, 'Ripple steady', { brightness: true, speed: true }),
  mode(10, 'Ripple off', { brightness: true, speed: true }),
  mode(11, 'Press-lit', { brightness: true, speed: true, color: true }),
  mode(12, 'Custom', { brightness: true }),
];
