export const BEQUIET_PROTOCOL_ID = 'bequiet';
export const SOURCE = 'bbossa/keyboard_bequiet_lightmount_rgb (GPL-2.0-or-later), protocol facts';
export const VERSION = '0200010100000302';
export const REPORT_BYTES = 64;
export const CUSTOM = 3;
export const EFFECT = 1;
export const BATCH = 40;

export const Op = Object.freeze({
  identify: 0x0301,
  inspect: 0x1001,
  select: 0x1002,
  effect: 0x1006,
  paint: 0x100d,
});
export const ALLOWED: readonly number[] = Object.freeze(Object.values(Op));
