import type { EffectCatalog, EffectDescriptor, SettingOption } from '@openkey/core';

/**
 * BY Tech v3 wired Hall-effect keyboard protocol (`kb_by_v3_wired`).
 *
 * Derived from the official Dareu magnetic web driver (driver.dareu.com/magnetic; facts only):
 * - Interrupt OUT/IN reports on Report ID 9, 63-byte payload (64 bytes on the wire).
 * - Frame header: `[cmd, sub, sub2, total, index, dataLen, ...data (up to 56 B), checksum]`.
 * - Checksum (byte 62): `255 - ((reportId + sum(bytes[0..61])) & 0xFF)`.
 */
export const BY_TECH_V3_PROTOCOL_ID = 'by-tech-v3';
export const REPORT_ID = 9;
export const REPORT_BYTES = 63;
export const HEADER_BYTES = 6;
export const DATA_MAX = 56;
export const CHECKSUM_INDEX = 62;
export const DAREU_COOL68_VID = 0x372e;

export const REPLY_TIMEOUT_MS = 350;
export const CMD_RETRIES = 3;

export const Cmd = {
  SET_KEYS: 0x03,
  SET_PARAM: 0x04,
  SET_MACRO: 0x05,
  SET_CUSTOM_LIGHT: 0x06,
  SET_PROFILE: 0x10,
  RESET_LAYER: 0x11,
  SET_ADVANCED_KEY: 0x12,
  SET_DISTANCE: 0x13,
  SET_KEY_TYPE: 0x15,
  SET_SAFE_AREA: 0x16,
  SET_RT: 0x19,
  SET_PROFILE_NAME: 0x1a,

  GET_INFO: 0x82,
  GET_KEYS: 0x83,
  GET_PARAM: 0x84,
  GET_CUSTOM_LIGHT: 0x86,
  GET_BATTERY: 0x87,
  GET_PROFILE: 0x90,
  GET_ADVANCED_KEY: 0x92,
  GET_DISTANCE: 0x93,
  GET_CALIBRATE: 0x94,
  GET_KEY_TYPE: 0x95,
  GET_SAFE_AREA: 0x96,
  GET_CALIBRATE_DIST: 0x98,
  GET_RT: 0x99,
  GET_PROFILE_NAME: 0x9a,
} as const;

export const InfoSub = {
  UUID: 0x01,
  FIRMWARE_VERSION: 0x02,
  KEY_TYPE_FEATURE: 0x03,
  ADVANCED_FEATURE: 0x04,
  PRECISION_RT: 0x06,
  PRECISION_DISTANCE: 0x08,
  RHYTHM_SUPPORT: 0x09,
} as const;

export const ParamSub = {
  LIGHTING: 0x01,
  LIGHT_EDGE: 0x06,
  OS_MODE: 0x11,
  SLEEP_LEVEL: 0x13,
  WIN_LOCK: 0x15,
  POLLING_LEVEL: 0x17,
  DEBOUNCE: 0x18,
  AUTO_CALIBRATE: 0x19,
  OVERDRIVE: 0x1f,
} as const;

/** Unsolicited async notification command IDs emitted by the keyboard on input report 9. */
export const ASYNC_NOTIFY_CMDS = new Set<number>([0xfe, Cmd.GET_CALIBRATE, Cmd.GET_CALIBRATE_DIST]);

/** Commands OpenKey never sends (calibration / live sensor streaming). */
export const FORBIDDEN_CMDS = new Set<number>([Cmd.GET_CALIBRATE, Cmd.GET_CALIBRATE_DIST]);

export const BRIGHTNESS_MIN = 0;
export const BRIGHTNESS_MAX = 20;
export const SPEED_MIN = 0;
export const SPEED_MAX = 4;

/** The light strip beside the keys has its own effects and a shorter brightness scale. */
export const SIDE_LIGHT = { id: 'side', off: 0, neon: 2, steady: 3, brightest: 4 } as const;

export const OFF_EFFECT = 0;
export const CUSTOM_EFFECT = 19;
export const MIX_COLOR_FLAG = 7;

export const TRAVEL_MAX_UM = 4000;
export const DEFAULT_PRECISION_UM = 10;

export const LAYERS = { base: 0, fn: 1, layer2: 2 } as const;

/**
 * Polling rate register values for BY Tech v3 wired boards (from `KBFeatureV3` in
 * driver.dareu.com/magnetic): 0 = 1000 Hz, 6 = 2000 Hz, 5 = 4000 Hz, 4 = 8000 Hz. The three slower
 * ones are only offered by some models.
 */
export const POLLING_RATES: readonly { level: number; hz: number; slow?: true }[] = [
  { level: 3, hz: 125, slow: true },
  { level: 2, hz: 250, slow: true },
  { level: 1, hz: 500, slow: true },
  { level: 0, hz: 1000 },
  { level: 6, hz: 2000 },
  { level: 5, hz: 4000 },
  { level: 4, hz: 8000 },
];

export function pollingRateOptions(slow = false): SettingOption[] {
  return POLLING_RATES.filter((p) => slow || !p.slow).map((p) => ({
    value: p.hz,
    label: `${p.hz} Hz`,
  }));
}

export function pollingLevelToHz(level: number): number {
  return POLLING_RATES.find((p) => p.level === level)?.hz ?? 1000;
}

export function hzToPollingLevel(hz: number): number | undefined {
  return POLLING_RATES.find((p) => p.hz === hz)?.level;
}

/**
 * All built-in lighting effects of the Dareu COOL 68 (`ARM32_HID_68`, modes 0–18) plus Custom (19).
 * Brightness is 0–20 and speed is 0–4.
 */
const effect = (
  id: number,
  name: string,
  { color = true, colorful = true, brightness = true, speed = true } = {},
): EffectDescriptor => ({
  id,
  name,
  controls: { color, colorful, brightness, speed, direction: [] },
});

export const COOL68_EFFECTS: readonly EffectDescriptor[] = [
  effect(0, 'Off', { color: false, colorful: false, brightness: false, speed: false }),
  effect(1, 'Always On', { speed: false }),
  effect(2, 'Breathing'),
  effect(3, 'Neon', { color: false, colorful: false }),
  effect(4, 'Reactive Trigger'),
  effect(5, 'Raindrops'),
  effect(6, 'Rainbow Roulette'),
  effect(7, 'Key Ripples'),
  effect(8, 'Starry'),
  effect(9, 'Snow Trace'),
  effect(10, 'Continuous Flow'),
  effect(11, 'Go With the Flow'),
  effect(12, 'Shadow Follow'),
  effect(13, 'Sine Wave'),
  effect(14, 'Scan'),
  effect(15, 'Rotating Windmill'),
  effect(16, 'Colorful Waterfall'),
  effect(17, 'Blooming Flowers'),
  effect(18, 'Spinning Storm'),
];

export const COOL68_EFFECT_CATALOG: EffectCatalog = {
  effects: [...COOL68_EFFECTS],
  brightness: { min: BRIGHTNESS_MIN, max: BRIGHTNESS_MAX },
  speed: { min: SPEED_MIN, max: SPEED_MAX },
  offEffect: OFF_EFFECT,
  customEffect: CUSTOM_EFFECT,
};
