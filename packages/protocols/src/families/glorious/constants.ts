export const GLORIOUS_PROTOCOL_ID = 'glorious';
export const SOURCE = 'Glorious CORE 2.1.23 via Wheelguard e34953e (MIT), USB descriptors';
export const LIMIT = 'The keyboard cannot report settings. Lighting controls are undocumented.';

export const ALLOWED = {
  pro: [1, 3, 4, 5, 8],
  second: [3, 4, 5, 8],
  pad: [1, 3, 8],
  third: [3, 4, 5],
  pairs: [3],
  eternal: [3, 4],
} as const;

export const rates = [1000, 500, 250, 125];
export const timers = [3, 7, 15, 30, 255];

export const CHANNELS = {
  standard: { page: 0xff01, usage: 1, report: 7, kind: 'featureReports' },
  eternal: { page: 0xff60, usage: 0x61, report: 9, kind: 'outputReports' },
} as const;
