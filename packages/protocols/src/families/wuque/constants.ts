export const WUQUE_PROTOCOL_ID = 'wuque';
export const SOURCE =
  'OpenMouse keyboard-protocol notes (replies of a real BABAO60 HE) and Fried-toofuu/AEcontrol (MIT, real AE64 Max and Pro); facts only';
/** Brightness and speed run from 0 to 100, as in both projects; a real BABAO60 HE reported 80 and 40. */
export const LEVEL = { min: 0, max: 100 };
/** Effects whose look was recorded on a real AE64 Max. The keyboard has a few more without a known name. */
export const AE64_EFFECTS = new Map([
  [0, 'Static'],
  [1, 'Horizontal wave'],
  [2, 'Vertical wave'],
  [3, 'Ripple'],
  [4, 'Spiral'],
  [7, 'Breathing'],
  [9, 'Colour wipe'],
  [10, 'Arc wave'],
  [11, 'Sine wave'],
  [12, 'Random colours'],
  [13, 'Twinkle'],
  [14, 'Starlight'],
  [15, 'Bouncing glow'],
  [16, 'Reactive'],
  [17, 'Reactive spread'],
  [18, 'Reactive row'],
]);
export const PAGES = [0xffb0, 0xff80];
export const ROWS = 6;
export const COLS = 21;
export const HZ = [8000, 4000, 2000, 1000, 500, 250, 125];
export const groups = new Map([
  [0x0304, 4],
  [0x0402, 2],
  [0x0502, 3],
  [0x0602, 5],
]);

// Each entry gives the permitted request lengths and the number of address bytes echoed.
export const requests = new Map<number, [number[], number]>([
  [0x0101, [[2], 0]],
  [0x0102, [[2], 0]],
  [0x0103, [[2], 0]],
  [0x0202, [[3], 0]],
  [0x0205, [[3, 4], 1]],
  [0x020c, [[3], 1]],
  [0x020e, [[3], 1]],
  [0x0301, [[4], 2]],
  [0x0303, [[5], 3]],
  [0x0304, [[7], 3]],
  [0x0305, [[3], 1]],
  [0x0401, [[4], 2]],
  [0x0402, [[27], 2]],
  [0x0501, [[4], 2]],
  [0x0502, [[10], 2]],
  [0x0601, [[5], 2]],
  [0x0602, [[5, 21, 17, 11, 9], 2]],
  [0x0701, [[3], 1]],
  [0x0703, [[4], 2]],
]);
