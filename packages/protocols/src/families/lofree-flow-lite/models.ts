import { usageName } from '@openkey/core';
import type { KeyboardLayout } from '@openkey/core';
import { MODEL, SOURCE } from './constants.js';

export const identity = {
  vendorId: 0x05ac,
  productId: 0x024f,
  productName: 'Air84@Lofree',
  manufacturer: 'Compx',
};

/** Legends that fit on the key caps. */
const CAPS: Record<number, string> = {
  57: 'Caps',
  70: 'PrtSc',
  73: 'Ins',
  74: 'Home',
  75: 'PgUp',
  76: 'Del',
  78: 'PgDn',
  79: '→',
  80: '←',
  81: '↓',
  82: '↑',
  224: 'Ctrl',
  225: 'Shift',
  226: 'Alt',
  227: 'Win',
  228: 'Ctrl',
  229: 'Shift',
  230: 'Alt',
};

export function flowLiteLayout(): KeyboardLayout {
  const keys: KeyboardLayout['keys'] = [];
  function run(y: number, x: number, slot: number, usages: number[], w = 1) {
    for (const usage of usages) {
      const label = usage ? (CAPS[usage] ?? usageName(7, usage)) : 'Fn';
      keys.push({ slot, id: 'key-' + slot, label, usage, x, y, w, h: 1, light: null });
      x += w;
      slot++;
    }
  }
  run(0, 0, 0, [41]);
  run(
    0,
    1.5,
    1,
    Array.from({ length: 12 }, (_, i) => 58 + i),
  );
  run(0, 14, 13, [70]);
  run(0, 15, 30, [73]);
  run(0, 16, 46, [76]);
  run(1.25, 0, 16, [53, 30, 31, 32, 33, 34, 35, 36, 37, 38, 39, 45, 46]);
  run(1.25, 13, 29, [42], 2);
  run(1.25, 16, 31, [74]);
  run(2.25, 0, 32, [43], 1.5);
  run(2.25, 1.5, 33, [20, 26, 8, 21, 23, 28, 24, 12, 18, 19, 47, 48]);
  run(2.25, 13.5, 45, [49], 1.5);
  run(2.25, 16, 62, [77]);
  run(3.25, 0, 48, [57], 1.75);
  run(3.25, 1.75, 49, [4, 22, 7, 9, 10, 11, 13, 14, 15, 51, 52]);
  run(3.25, 12.75, 60, [40], 2.25);
  run(3.25, 16, 47, [75]);
  run(4.25, 0, 64, [225], 2.25);
  run(4.25, 2.25, 65, [29, 27, 6, 25, 5, 17, 16, 54, 55, 56]);
  run(4.25, 12.25, 75, [229], 1.75);
  run(4.25, 14, 78, [82]);
  run(4.25, 16, 63, [78]);
  run(5.25, 0, 80, [224, 227, 226], 1.25);
  run(5.25, 3.75, 85, [44], 6.25);
  run(5.25, 10, 87, [230, 0], 1.25);
  run(5.25, 12.5, 90, [228], 1.25);
  run(5.25, 14, 93, [80, 81, 79]);
  return {
    id: 'lofree-flow-lite-84-ansi',
    name: MODEL,
    width: 17,
    height: 6.25,
    keys,
    source: SOURCE,
  };
}

export const physical = new Map(flowLiteLayout().keys.map((k) => [k.slot, k.usage]));
