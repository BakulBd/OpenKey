import type { EffectDescriptor, SettingOption } from '@openkey/core';

/**
 * Dareu TG / HS keyboard protocol (`dr.dareu.com`, VID 0x260D).
 *
 * Derived from Dareu's official All-in-One WEB driver (`js/device/tgdevice.js`, `js/lighting.js`,
 * `pages/subpage/tg/module/ledregion.html`; facts only):
 * - 64-byte Feature Reports on Report ID 0 (`FwType 0/6`, TG wired & magnetic) or Report ID 10
 *   (`FwType 1`, HiSilicon) on Consumer Control (`0x0C:0x01`).
 * - Header: `[status/target, size, class, cmd | (0x80=GET | 0x00=SET), profileId, 0, ...payload]`.
 * - Reply status low nibble `(reply[0] & 0x0F) === 2` indicates success.
 */
export const DAREU_TG_PROTOCOL_ID = 'dareu-tg';
export const DAREU_VID = 0x260d;
export const REPORT_BYTES = 64;
export const TG_REPORT_ID = 0;
export const HS_REPORT_ID = 10;
export const STATUS_OK_NIBBLE = 2;

export const GET_CMD = 0x80;
export const SET_CMD = 0x00;

export const Hdr = {
  STATUS: 0,
  SIZE: 1,
  CLASS: 2,
  COMMAND: 3,
  PROFILE: 4,
  PAYLOAD: 6,
} as const;

export const CmdClass = {
  DEVICE: 0,
  KEY: 1,
  BUTTON: 2,
  LIGHTING: 3,
  SENSOR: 4,
  PROFILE: 5,
  MACRO: 6,
  POWER: 7,
  AUDIO: 8,
  DFU: 9,
  TEST: 10,
  LCD: 11,
  FLASH: 12,
  MAGNETIC_AXIS: 13,
} as const;

export const DeviceCmd = {
  FW_VER: 0,
  HW_VER: 1,
  SN: 2,
  DEVICE_MODE: 3,
  POLLING_PERIOD: 4,
  EDITION: 5,
  MID: 6,
  NAME: 7,
  RESET: 8,
} as const;

export const LightingCmd = {
  ID_LIST: 0,
  ATTRIBUTE: 1,
  EFFECT: 2,
  BRIGHTNESS: 3,
  FRAME: 4,
  CAL_DATA: 5,
  CHARGE_CTRL: 6,
  DPI_STAGE_COLOR: 7,
  CUSTOM: 8,
} as const;

export const ProfileCmd = {
  ID_LIST: 0,
  CREATE: 1,
  DELETE: 2,
  ACTIVE: 3,
  NAME: 4,
  RESET: 5,
} as const;

export const PowerCmd = {
  BAT_STATUS: 0,
  TIME_2_DIM: 1,
  TIME_2_SLEEP: 2,
} as const;

/** Command classes OpenKey never sends (firmware update, factory test, raw flash). */
export const FORBIDDEN_CLASSES = new Set<number>([CmdClass.DFU, CmdClass.TEST, CmdClass.FLASH]);

/**
 * Polling period tables indexed by `usbType` (`0` = USB Full-Speed up to 1000 Hz,
 * `1` = USB High-Speed up to 8000 Hz), from `POLLING_RATE_MAP` in `tgdevice.js`.
 */
export const POLLING_RATE_TABLES: readonly (readonly { id: number; hz: number }[])[] = [
  [
    { id: 8, hz: 125 },
    { id: 4, hz: 250 },
    { id: 2, hz: 500 },
    { id: 1, hz: 1000 },
  ],
  [
    { id: 64, hz: 125 },
    { id: 32, hz: 250 },
    { id: 16, hz: 500 },
    { id: 8, hz: 1000 },
    { id: 4, hz: 2000 },
    { id: 2, hz: 4000 },
    { id: 1, hz: 8000 },
  ],
];

export const SLEEP_OPTIONS: SettingOption[] = [
  { value: 0, label: 'Never' },
  { value: 60, label: '1 minute' },
  { value: 180, label: '3 minutes' },
  { value: 300, label: '5 minutes' },
  { value: 600, label: '10 minutes' },
  { value: 1800, label: '30 minutes' },
];

export const BRIGHTNESS_MIN = 0;
export const BRIGHTNESS_MAX = 100;
export const SPEED_MIN = 1;
export const SPEED_MAX = 3;

const ef = (
  id: number,
  name: string,
  { color = true, colorful = true, brightness = true, speed = true, dir = false } = {},
): EffectDescriptor => ({
  id,
  name,
  controls: {
    color,
    colorful,
    brightness,
    speed,
    direction: dir ? ['right', 'left'] : [],
  },
});

/** Named lighting effects from `TG_LIGHT_EFFECT_INDEX` in Dareu's `lighting.js`. */
export const TG_EFFECT_TABLE: ReadonlyMap<number, EffectDescriptor> = new Map(
  [
    ef(0, 'Off', { color: false, colorful: false, brightness: false, speed: false }),
    ef(1, 'Static', { speed: false }),
    ef(2, 'Breathing'),
    ef(3, 'Neon', { color: false, colorful: false }),
    ef(4, 'Reactive'),
    ef(5, 'Wave', { dir: true }),
    ef(6, 'Raindrop'),
    ef(7, 'Gather'),
    ef(8, 'Ripple'),
    ef(9, 'Running Light'),
    ef(10, 'Rotate'),
    ef(11, 'Starlit'),
    ef(12, 'Heatup'),
    ef(19, 'Lap'),
    ef(20, 'Rainbow Wave'),
    ef(21, 'Light Wave'),
    ef(22, 'Steady Stream'),
    ef(23, 'Start Up'),
    ef(24, 'Area Reactive'),
    ef(25, 'Line Reactive'),
    ef(26, 'Waterfall'),
    ef(27, 'Scanning'),
    ef(28, 'Heartbeat'),
    ef(29, 'Fluxay'),
    ef(30, 'Heart Breath'),
    ef(31, 'Moon Breath'),
    ef(32, 'Star Breath'),
  ].map((d) => [d.id, d]),
);

export const DEFAULT_TG_EFFECT_IDS = [0, 1, 2, 3, 4, 5, 6, 8, 9, 10, 11] as const;

export function pctToWireBrightness(pct: number): number {
  return Math.max(0, Math.min(255, Math.round((Math.max(0, Math.min(100, pct)) * 255) / 100)));
}

export function wireBrightnessToPct(raw: number): number {
  return Math.max(0, Math.min(100, Math.round((Math.max(0, Math.min(255, raw)) * 100) / 255)));
}
