export const NZXT_FUNCTION_PROTOCOL_ID = 'nzxt-function';
export const SOURCE =
  'WhirlwindFX SignalRGB lighting plugins for NZXT Function, TKL, TKL ISO and MiniTKL';
export const VENDOR = 0x1e71;
export const OUTPUT = 0x43;

// Payloads exclude the HID report ID. The first two writes are short.
export const ALLOWED = [
  [0x81, 0, 0x84],
  [0x81, 0, 0x86],
  [0xbd, 3, 0x10, 1],
  [0x3d, 2, 0, 0],
  [0x3d, 1, 0, 0],
  [0x26, 0, 0x1c, 0],
] as const;
