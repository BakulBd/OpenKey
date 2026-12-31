import { capUsageName, fitKeys } from '@openkey/core';
import type { KeyboardLayout, PhysicalKey } from '@openkey/core';
import { SOURCE } from './constants.js';

export interface ArbiterModel {
  vendorId: number;
  productId: number;
  page: number;
  name: string;
  keys: number;
  travel: number;
  layers: number;
  superTap: boolean;
}

function board(
  vendorId: number,
  productId: number,
  page: number,
  name: string,
  superTap: boolean,
  keys = 68,
  layers = 1,
  travel = keys,
): ArbiterModel {
  return { vendorId, productId, page, name, keys, travel, layers, superTap };
}

export const ARBITER_MODELS = [
  board(0x1a81, 0x2072, 0xff02, 'Polar 65', true),
  board(0x1a81, 0x2072, 0xff01, 'Polar 65', false),
  board(0x1a81, 0x208e, 0xff02, 'Polar 65', true),
  board(0x1a81, 0x2077, 0xff01, 'Nimbus 65', false),
  board(0x371c, 0xa005, 0xff02, 'Polar 65', true),
  board(0x371c, 0xa006, 0xff01, 'Polar 65', true, 69),
  board(0x371c, 0xa003, 0xff02, 'Polar 65 PRO', true, 68, 2),
  board(0x371c, 0xa009, 0xff02, 'Polar 65+', true, 68, 2),
  board(0x371c, 0xa001, 0xff02, 'Polar 75 PRO', true, 81, 2, 82),
];

// HID usages in wire order. The ISO gap has no wire slot.
export function arbiterLayout(m: ArbiterModel): KeyboardLayout {
  const wide = m.productId === 0xa001;
  const iso = m.productId === 0xa006;
  const digits = [30, 31, 32, 33, 34, 35, 36, 37, 38, 39, 45, 46, 42];
  const rows = [
    wide ? [53, ...digits] : [41, ...digits, 53],
    [43, 20, 26, 8, 21, 23, 28, 24, 12, 18, 19, 47, 48, ...(iso ? [] : [49])],
    [57, 4, 22, 7, 9, 10, 11, 13, 14, 15, 51, 52, ...(iso ? [49] : []), 40],
    [225, ...(iso ? [100] : []), 29, 27, 6, 25, 5, 17, 16, 54, 55, 56, 229, 82],
    [224, 227, 226, 44, 230, 0, 228, 80, 81, 79],
  ];
  if (wide) rows.unshift([41, 58, 59, 60, 61, 62, 63, 64, 65, 66, 67, 68, 69]);
  else [76, 75, 78].forEach((usage, i) => rows[i + 1]!.push(usage));

  const keys: PhysicalKey[] = [];
  const widths = new Map([
    [42, 2],
    [43, 1.5],
    [57, 1.75],
    [40, iso ? 1.25 : 2.25],
    [225, iso ? 1.25 : 2.25],
    [229, 1.75],
    [44, 6.25],
    [224, 1.25],
    [227, 1.25],
    [226, 1.25],
  ]);
  function place(usage: number, x: number, y: number, w: number) {
    const slot = keys.length;
    keys.push({
      slot,
      usage,
      x,
      y,
      w,
      h: 1,
      light: null,
      id: 'key-' + slot,
      label: usage ? capUsageName(7, usage) : 'Fn',
      fnLocked: m.layers === 2 && !wide && usage === 41,
    });
  }
  rows.forEach((row, y) => {
    let x = 0;
    for (const u of row) {
      const width = u === 49 && !iso ? 1.5 : (widths.get(u) ?? 1);
      place(u, x, y, width);
      x += width;
    }
  });
  if (wide) [78, 75, 76, 74].forEach((u, i) => place(u, 15, 4 - i, 1));
  return {
    ...fitKeys(keys),
    id: 'arbiter-' + m.productId.toString(16),
    name: 'Arbiter ' + m.name,
    source: SOURCE + ' (approximate spacing)',
  };
}
