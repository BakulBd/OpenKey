import { capUsageName } from '@openkey/core';
import type { KeyboardLayout } from '@openkey/core';
import { check, NIZ_SOURCE } from './constants.js';

export const NIZ_MODELS = [
  { model: 'Atom66', size: 66, products: [0x502a, 0x512a, 0x522a, 0x542a], extra: 9 },
  { model: 'Atom68', size: 68, products: [0x5032, 0x5132, 0x5232, 0x5332], extra: 6 },
  { model: 'Micro82', size: 82, products: [0x502f, 0x512f, 0x522f, 0x532f], extra: 3 },
  { model: 'Micro84', size: 84, products: [0x5029, 0x5129, 0x5229], extra: 3 },
];
export type NizModel = (typeof NIZ_MODELS)[number];

export function supportsRgb(m: NizModel, version: string) {
  const family = version.split(';')[0]!.replace('BLe', 'Ble');
  const suffix = family.slice(4);
  const variants = ['(S)', '(S)Ble', '(XRGB)Ble'];
  if (m.size === 66) variants.push('(RGB)Ble');
  if (m.size === 68 || m.size === 82) variants.push('(XRGB)');
  check(version.includes(';') && family.startsWith(m.size + 'EC') && variants.includes(suffix));
  return suffix.includes('RGB');
}

const series = (start: number, length: number) => Array.from({ length }, (_, i) => start + i);

// NiZ codes follow physical rows, including the modifiers on the bottom row.
export const usages = [
  0,
  41,
  ...series(58, 12),
  53,
  ...series(30, 10),
  45,
  46,
  42,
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
  40,
  225,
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
  229,
  224,
  227,
  226,
  44,
  230,
  231,
  101,
  228,
  0,
  0,
  0,
  70,
  71,
  0,
  0,
  74,
  75,
  76,
  77,
  78,
  82,
  80,
  81,
  79,
];

export function positions({ size }: NizModel) {
  const small = size === 66;
  const micro = size > 68;
  const bottom =
    size === 84
      ? [67, 68, 69, 166, 70, 156, 71, 73]
      : small
        ? [67, 68, 69, 166, 70, 71, 73]
        : [67, 68, 69, 70, 71, 156];
  return [
    ...(micro ? [[...series(1, 13), 84]] : []),
    [micro ? 14 : 1, ...series(15, 12), small ? 41 : 27, micro ? 82 : 14],
    [...series(28, 13), ...(small ? [27] : [41, 83])],
    [...series(42, 13), ...(small ? [] : [86])],
    [...series(55, 12), ...(small ? [156] : [87, 85])],
    [...bottom, 74, 88, 89, 90],
  ];
}

export function nizLayout(m: NizModel, rgb: boolean): KeyboardLayout {
  const keys: KeyboardLayout['keys'] = [];
  const rows = positions(m);
  const widths: Record<number, number> = {
    27: m.size === 66 ? 1.5 : 2,
    28: 1.5,
    41: m.size === 66 ? 1 : 1.5,
    42: 1.75,
    54: 2.25,
    55: 2.25,
    66: 1.75,
    67: m.size === 84 ? 1.5 : 1.25,
    68: m.size === 84 ? 1 : 1.25,
    69: m.size === 84 ? 1 : 1.25,
    166: m.size === 66 ? 1.25 : 1,
    70: m.size === 66 ? 4 : m.size === 84 ? 4.5 : 6.25,
  };
  rows.forEach((row, y) => {
    let x = 0;
    row.forEach((code, col) => {
      if (m.size > 68 && !y && col % 4 === 1) x += 0.5;
      const slot = keys.length;
      const usage = usages[code] ?? 0;
      const w = widths[code] ?? 1;
      const label =
        code === 156
          ? 'R Fn'
          : code === 166
            ? 'L Fn'
            : code === 66 && m.size === 66
              ? 'Shift / ↑'
              : capUsageName(7, usage);
      keys.push({ id: 'k' + slot, label, slot, usage, light: rgb ? slot : null, x, y, w, h: 1 });
      x += w;
    });
  });
  return {
    id: 'niz-' + m.model.toLowerCase(),
    name: 'NiZ ' + m.model,
    keys,
    width: m.size === 66 ? 15 : 16,
    height: rows.length,
    source: NIZ_SOURCE,
  };
}
