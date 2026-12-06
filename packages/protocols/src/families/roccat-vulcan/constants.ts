import type { EffectDescriptor } from '@openkey/core';

export const ROCCAT_VULCAN_PROTOCOL_ID = 'roccat-vulcan';
export const ROCCAT_VID = 0x1e7d;
export const TURTLE_BEACH_VID = 0x10f5;

export const RoccatMode = {
  STATIC: 0x01,
  DEFAULT: 0x02,
  WAVE: 0x0a,
  DIRECT: 0x0b,
} as const;

export const ROCCAT_SPEED_MIN = 1;
export const ROCCAT_SPEED_MAX = 11;
export const ROCCAT_BRIGHTNESS_MIN = 1;
export const ROCCAT_BRIGHTNESS_MAX = 69;

export const ROCCAT_EFFECTS: readonly EffectDescriptor[] = [
  {
    id: RoccatMode.STATIC,
    name: 'Static',
    controls: { color: true, colorful: false, brightness: true, speed: false, direction: [] },
  },
  {
    id: RoccatMode.WAVE,
    name: 'Wave (Rainbow)',
    controls: { color: false, colorful: false, brightness: true, speed: true, direction: [] },
  },
  {
    id: RoccatMode.DEFAULT,
    name: 'Default (Onboard)',
    controls: { color: false, colorful: false, brightness: true, speed: false, direction: [] },
  },
  {
    id: RoccatMode.DIRECT,
    name: 'Direct (Per-key RGB)',
    controls: { color: false, colorful: false, brightness: false, speed: false, direction: [] },
  },
];

/** 69-slot hardware LED map for Roccat Vulcan II Mini (OpenRGB RoccatVulcanKeyboardController, facts only). */
export const VULCAN_II_MINI_SLOT_MAP: readonly number[] = [
  0, 1, 2, 3, 4, 5, 6, 7, 8, 9, 10, 11, 12, 13, 14, 15, 16, 18, 19, 20, 21, 23, 24, 25, 26, 27, 28,
  29, 30, 31, 32, 33, 34, 35, 36, 37, 38, 39, 40, 42, 43, 45, 46, 48, 49, 50, 51, 52, 53, 54, 55,
  56, 57, 58, 59, 60, 61, 62, 64, 65, 66, 68, 70, 71, 72, 73, 74, 75, 76,
];

export const ROCCAT_LAYOUT_NAMES: Readonly<Record<number, string>> = {
  0x00: 'US ANSI',
  0x01: 'DE ISO',
  0x02: 'UK ISO',
  0x03: 'FR ISO',
  0x04: 'Nordic ISO',
  0x05: 'ES / IT ISO',
  0x06: 'JP JIS',
};
