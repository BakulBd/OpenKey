import { capUsageName, fitKeys } from '@openkey/core';
import type { PhysicalKey } from '@openkey/core';
import { series } from './models.js';
import type { Board } from './models.js';

// Plain usages imply type 1. Other entries carry the type in the high byte.
const X = 0xffff;
const compact = [
  41,
  58,
  59,
  60,
  61,
  62,
  63,
  64,
  65,
  66,
  67,
  68,
  69,
  70,
  0x302,
  X,
  X,
  X,
  X,
  X,
  53,
  30,
  31,
  32,
  33,
  34,
  35,
  36,
  37,
  38,
  39,
  45,
  46,
  42,
  76,
  X,
  X,
  X,
  X,
  X,
  43,
  20,
  26,
  8,
  21,
  23,
  28,
  24,
  12,
  18,
  19,
  47,
  48,
  49,
  75,
  X,
  X,
  X,
  X,
  X,
  57,
  4,
  22,
  7,
  9,
  10,
  11,
  13,
  14,
  15,
  51,
  52,
  50,
  40,
  78,
  X,
  X,
  X,
  X,
  X,
  0x2e1,
  100,
  29,
  27,
  6,
  25,
  5,
  17,
  16,
  54,
  55,
  56,
  0x2e5,
  82,
  77,
  X,
  X,
  X,
  X,
  X,
  0x2e0,
  0x2e3,
  0x2e2,
  X,
  X,
  44,
  X,
  X,
  0x2e6,
  160,
  0x2e4,
  X,
  80,
  81,
  79,
  X,
  X,
  X,
  X,
  X,
];
const extended = [
  41, 58, 59, 60, 61, 62, 63, 64, 65, 66, 67, 68, 69, 70, 76, 73, 75, 78, 255, 255, 53, 30, 31, 32,
  33, 34, 35, 36, 37, 38, 39, 45, 46, 42, 83, 84, 85, 86, 255, 255, 43, 20, 26, 8, 21, 23, 28, 24,
  12, 18, 19, 47, 48, 49, 95, 96, 97, 255, 255, 255, 57, 4, 22, 7, 9, 10, 11, 13, 14, 15, 51, 52,
  50, 40, 92, 93, 94, 87, 255, 255, 225, 100, 29, 27, 6, 25, 5, 17, 16, 54, 55, 56, 229, 82, 89, 90,
  91, 255, 255, 255, 224, 227, 226, 255, 255, 44, 255, 255, 255, 230, 160, 228, 80, 81, 79, 98, 99,
  88, 255, 255,
];
const full = [
  41,
  X,
  58,
  59,
  60,
  61,
  62,
  63,
  64,
  65,
  66,
  67,
  68,
  69,
  70,
  71,
  72,
  0x304,
  0x303,
  X,
  0x302,
  53,
  30,
  31,
  32,
  33,
  34,
  35,
  36,
  37,
  38,
  39,
  45,
  46,
  42,
  73,
  74,
  75,
  83,
  84,
  85,
  86,
  43,
  20,
  26,
  8,
  21,
  23,
  28,
  24,
  12,
  18,
  19,
  47,
  48,
  49,
  76,
  77,
  78,
  95,
  96,
  97,
  87,
  57,
  4,
  22,
  7,
  9,
  10,
  11,
  13,
  14,
  15,
  51,
  52,
  50,
  40,
  X,
  X,
  X,
  92,
  93,
  94,
  X,
  0x2e1,
  100,
  29,
  27,
  6,
  25,
  5,
  17,
  16,
  54,
  55,
  56,
  X,
  0x2e5,
  X,
  82,
  0xff5b,
  89,
  90,
  91,
  88,
  0x2e0,
  0x2e3,
  0x2e2,
  X,
  X,
  44,
  X,
  X,
  X,
  X,
  0x2e6,
  160,
  101,
  0x2e4,
  80,
  81,
  79,
  98,
  X,
  99,
  X,
];
const radio = [
  41, 41, 43, 57, 0x2e1, 58, 30, 20, 4, 0x2e0, 59, 31, 26, 22, 0x2e3, 60, 32, 8, 29, 0x2e2, 61, 33,
  21, 7, 27, 62, 34, 23, 9, 6, 63, 35, 28, 10, 25, 64, 36, 11, 5, 44, 65, 37, 24, 13, 17, 66, 38,
  12, 14, 16, 39, 18, 15, 54, 0x2e6, 67, 19, 51, 55, 0xfffe, 45, 47, 52, 56, 101, 68, 46, 48, 229,
  228, 69, 42, 49, 40, 80, 70, 73, 76, 82, 81, 72, 71, 74, 77, 79, 75, 78, 92, 89, 98, 83, 95, 93,
  90, 99, 84, 96, 94, 91, 88, 85, 97, 86, 87, 4, 0x100, 0x100, 0x100, 0x3a2, 3,
];
const pad = [83, 84, 85, 86, 95, 96, 97, 87, 92, 93, 94, 0x302, 89, 90, 91, 88, 98, 0x0, 0x0, 99];

// Eternal positions start at one and have no factory layer packet.
const positions = [
  0, 41, 58, 59, 60, 61, 62, 63, 64, 65, 66, 67, 68, 69, 53, 30, 31, 32, 33, 34, 35, 36, 37, 38, 39,
  45, 46, 42, 43, 20, 26, 8, 21, 23, 28, 24, 12, 18, 19, 47, 48, 49, 57, 4, 22, 7, 9, 10, 11, 13,
  14, 15, 51, 52, 40, 225, 29, 27, 6, 25, 5, 17, 16, 54, 55, 56, 229, 224, 227, 226, 44, 230, 160,
  228, 82, 81, 80, 79, 83, 84, 85, 86, 87, 88, 99, 98, 89, 90, 91, 92, 93, 94, 95, 96, 97, 70, 71,
  72, 73, 76, 74, 77, 75, 78, 101, 100, 50,
];

// Eternal orders edits by key name, independent of the printed legend.
export const eternalNames = [
  '',
  'Escape',
  ...Array.from({ length: 12 }, (_, i) => 'F' + (i + 1)),
  'Backquote',
  ...[...'1234567890'].map((n) => 'Digit' + n),
  'Minus',
  'Equal',
  'Backspace',
  'Tab',
  ...[...'QWERTYUIOP'].map((c) => 'Key' + c),
  'BracketLeft',
  'BracketRight',
  'Backslash',
  'CapsLock',
  ...[...'ASDFGHJKL'].map((c) => 'Key' + c),
  'Semicolon',
  'Quote',
  'Enter',
  'ShiftLeft',
  ...[...'ZXCVBNM'].map((c) => 'Key' + c),
  'Comma',
  'Period',
  'Slash',
  'ShiftRight',
  'ControlLeft',
  'MetaLeft',
  'AltLeft',
  'Space',
  'AltRight',
  'Fn',
  'ControlRight',
  'ArrowUp',
  'ArrowDown',
  'ArrowLeft',
  'ArrowRight',
  'NumLock',
  'NumpadDivide',
  'NumpadMultiply',
  'NumpadSubtract',
  'NumpadAdd',
  'NumpadEnter',
  'NumpadDecimal',
  ...Array.from({ length: 10 }, (_, i) => 'Numpad' + i),
  'PrintScreen',
  'ScrollLock',
  'Pause',
  'Insert',
  'Delete',
  'Home',
  'End',
  'PageUp',
  'PageDown',
  'ContextMenu',
  'Backslash',
  'Hashtag',
];

export function factory(board: Board, layer: number) {
  const { productId: pid, name } = board;
  const iso = name.endsWith('ISO');
  switch (series(board)) {
    case 'eternal':
      return positions.slice();
    case 'pad':
      return pad.slice();
    case 'pairs': {
      const words = full.slice();
      words.splice(0, 2, X, 41);
      words.splice(19, 2, 0x302, X);
      words.splice(115, 2, layer === 1 ? 0xd02 : 0x2c3, 0xd01);
      return words;
    }
    case 'third': {
      if (name.includes('Wireless')) {
        const words = radio.slice();
        if (!name.includes('65%')) words[1] = 53;
        if (iso) words[107] = 100;
        words[104] = 0x303;
        words[109] = 0x304;
        return words;
      }
      const words = full.slice();
      if (pid === 0xe3c5) words.fill(X, 17, 19);
      return words;
    }
    case 'second':
      if (name.includes('96%')) return extended.slice();
      return Object.assign(compact.slice(), { 0: 53, 20: 41 });
    case 'pro': {
      const words = compact.slice();
      if (!iso) words.splice(81, 12, ...words.slice(82, 93), 100);
      return words;
    }
  }
}

export function geometry(board: Board) {
  const group = series(board);
  const iso = board.name.endsWith('ISO');
  const small = board.name.includes('65%');
  const wide = board.name.includes('96%');
  const large = board.name.includes('100%');
  const modern = group === 'third' || group === 'pairs';
  const slots = new Map<number, number>();
  factory(board, 0).forEach((word, slot) => {
    if (word > 0 && word < 0x300) slots.set(word & 255, slot);
    if (word === 0x302 || word === 0x3a2) slots.set(0, slot);
    if (word === 0xfffe || word === 0xd01) slots.set(160, slot);
  });
  if (group === 'pairs') slots.set(230, 115);
  if (board.productId === 0x5092) slots.set(49, 90).set(56, 53);
  if (iso && board.name.includes('Wireless')) slots.set(50, 72);

  const keys: PhysicalKey[] = [];
  // Negative numbers are gaps. Tuples specify a non-unit key.
  type Cap = number | [number, number, number?];
  let y = 0;
  function row(...caps: Cap[]) {
    let x = 0;
    for (const cap of caps) {
      const [u, w, h = 1] = typeof cap === 'number' ? ([cap, 1, 1] as const) : cap;
      if (u < 0) {
        x -= u;
        continue;
      }
      const slot = slots.get(u);
      if (slot === undefined) throw new Error('Missing Glorious key position.');
      const label = u === 0 ? 'Knob' : u === 160 ? 'Fn' : capUsageName(7, u);
      const locked =
        !u || u === 160 || (group === 'pairs' && u === 230) || (group === 'eternal' && u >= 224);
      keys.push({
        id: 'key-' + slot,
        slot,
        label,
        usage: u === 160 ? 0 : u,
        light: null,
        x,
        y,
        w,
        h,
        fnLocked: locked,
      });
      x += w;
    }
    y++;
  }

  const numbers = [83, 84, 85, 86];
  const high: Cap[] = [95, 96, 97, [87, 1, 2]];
  const low: Cap[] = [89, 90, 91, [88, 1, 2]];
  if (group === 'pad') {
    row(...numbers, -0.5, 0);
    row(...high);
    row(92, 93, 94);
    row(...low);
    row([98, 2], 99);
    return fitKeys(keys);
  }

  if (!small) {
    const gap = large ? -0.5 : -0.25;
    const end = large
      ? [70, 71, 72, -3.25, 0]
      : wide
        ? [70, 76, 73, 75, 78]
        : modern
          ? [-1, 0]
          : [70, 0];
    row(
      41,
      large ? -1 : gap,
      58,
      59,
      60,
      61,
      gap,
      62,
      63,
      64,
      65,
      gap,
      66,
      67,
      68,
      69,
      -0.25,
      ...end,
    );
  }
  const nav = large ? [-0.25, 73, 74, 75, -0.25] : [];
  row(
    small ? 41 : 53,
    30,
    31,
    32,
    33,
    34,
    35,
    36,
    37,
    38,
    39,
    45,
    46,
    [42, 2],
    ...nav,
    ...(wide || large ? numbers : [small && modern ? 0 : 76]),
  );
  const right = large ? [-0.25, 76, 77, 78, -0.25] : [];
  // PhysicalKey has one rectangle per slot. Use the bounding box of both ISO Enter pieces.
  row(
    [43, 1.5],
    20,
    26,
    8,
    21,
    23,
    28,
    24,
    12,
    18,
    19,
    47,
    48,
    ...(iso ? ([[40, 1.5, 2]] as Cap[]) : ([[49, 1.5]] as Cap[])),
    ...right,
    ...(wide || large ? high : [small && modern ? -1 : 75]),
  );
  const enter: Cap[] = iso ? [50, -1.25] : [[40, 2.25]];
  row(
    [57, 1.75],
    4,
    22,
    7,
    9,
    10,
    11,
    13,
    14,
    15,
    51,
    52,
    ...enter,
    ...(large ? [-3.5] : []),
    ...(wide || large ? [92, 93, 94] : [small && modern ? 75 : 78]),
  );
  row(
    [225, iso ? 1.25 : 2.25],
    ...(iso ? [100] : []),
    29,
    27,
    6,
    25,
    5,
    17,
    16,
    54,
    55,
    56,
    [229, large ? 2.75 : 1.75],
    ...(large ? [-1.25, 82, -1.25] : [82]),
    ...(wide || large ? low : [small && modern ? 78 : 77]),
  );
  const bottom: Cap[] = large
    ? [[230, 1.25], [160, 1.25], [101, 1.25], [228, 1.25], -0.25]
    : modern
      ? [
          [230, 1.5],
          [160, 1.5],
        ]
      : [230, 160, small ? -1 : 228];
  const tail: Cap[] = large ? [-0.25, [98, 2], 99] : wide ? [98, 99] : [];
  row([224, 1.25], [227, 1.25], [226, 1.25], [44, 6.25], ...bottom, 80, 81, 79, ...tail);
  // The key table is shared by all sizes, so it also names keys that a smaller keyboard does not have.
  return fitKeys(keys);
}
