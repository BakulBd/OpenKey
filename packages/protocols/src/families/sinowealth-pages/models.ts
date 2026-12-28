import { capUsageName, fitKeys } from '@openkey/core';
import type { KeyboardLayout, PhysicalKey } from '@openkey/core';
import { SOURCE } from './constants.js';
import type { Variant } from './constants.js';

export const choices = {
  pages: [
    { id: 'k617', model: 'K617 Fizz (60%)' },
    { id: 'ks82-b', model: 'KS82-B (full size)' },
  ],
  stream: [{ id: 'k500', model: 'Machenike K500-B94 (Spanish ISO)' }],
};

export const familyName = (variant: Variant) =>
  variant === 'pages' ? 'Redragon (K617 family)' : 'SinoWealth (K500 family)';

const range = (first: number, n: number) => Array.from({ length: n }, (_, i) => first + i);
const letters = (s: string) => [...s].map((c) => c.charCodeAt(0) - 61);
const digits = [...range(30, 10), 45, 46, 42];
const tab = [43, ...letters('QWERTYUIOP'), 47, 48];
const caps = [57, ...letters('ASDFGHJKL'), 51, 52];
const lower = [...letters('ZXCVBNM'), 54, 55, 56];
const spanish: Record<number, string> = { 53: 'º', 51: 'Ñ', 50: 'Ç', 100: '<>' };

export function picture(variant: Variant, id: string | null): KeyboardLayout {
  const keys: PhysicalKey[] = [];
  const choice = choices[variant].find((m) => m.id === id);
  const full = id === 'ks82-b';
  const iso = id === 'k500';
  // A run starts at a physical x and a separate LED index. Gaps need no dummy keys.
  function run(y: number, x: number, led: number, usages: number[], widths: number[] = [], h = 1) {
    usages.forEach((usage, i) => {
      const w = widths[i] ?? 1;
      const light = led + i * (iso ? 6 : 1);
      const label = (iso && spanish[usage]) || (usage ? capUsageName(7, usage) : 'Fn');
      keys.push({ id: String(light), slot: light, light, label, usage, x, y, w, h });
      x += w;
    });
  }
  if (choice) {
    if (full || iso) {
      run(0, 0, 0, [41]);
      for (let i = 0; i < 3; i++)
        run(0, 2 + 4.5 * i, (2 + i * 4) * (iso ? 6 : 1), range(58 + 4 * i, 4));
      run(0, 15, iso ? 84 : 14, iso ? [70, 86, 87] : [70, 71, 72]);
    }
    run(1, 0, iso ? 1 : 21, [full || iso ? 53 : 41, ...digits], [...Array<number>(13).fill(1), 2]);
    run(2, 0, iso ? 2 : 42, tab, [1.5]);
    run(3, 0, iso ? 3 : 63, caps, [1.75]);
    run(5, 0, iso ? 5 : 105, [224, 227, 226], [1.25, 1.25, 1.25]);
    run(5, 3.75, iso ? 35 : 110, [44], [6.25]);
    if (iso) {
      run(2, 13.75, 81, [40], [1.25], 2);
      run(3, 12.75, 75, [50]);
      run(4, 0, 4, [225], [1.25]);
      run(4, 1.25, 76, [100]);
      run(4, 2.25, 10, lower);
      run(4, 12.25, 70, [229], [1.75]);
      run(4, 14, 82, [82]);
      run(5, 10, 53, [230, 228, 0]);
      run(5, 13, 77, [80, 81, 79, 98, 99]);
      run(1, 15, 85, [83, 84, 85]);
      for (let i = 0; i < 3; i++) run(2 + i, 15, 86 + i, range(95 - 3 * i, 3));
    } else {
      run(2, 13.5, 55, [49], [1.5]);
      run(3, 12.75, 76, [40], [2.25]);
      run(4, 0, 84, [225], [2.25]);
      run(4, 2.25, full ? 85 : 86, lower);
      run(4, 12.25, 97, [229], [2.75]);
      run(5, 10, 113, [230, 0], [1.25, 1.25]);
      run(5, 12.5, full ? 115 : 117, [101], [1.25]);
      run(5, 13.75, 118, [228], [1.25]);
      if (full) {
        run(1, 15, 35, range(73, 3));
        run(2, 15, 56, range(76, 3));
        run(4, 16, 99, [82]);
        run(5, 15, 119, [80, 81, 79]);
        run(1, 18.25, 38, range(83, 4));
        for (let i = 0; i < 3; i++) run(2 + i, 18.25, 59 + i * 21, range(95 - 3 * i, 3));
        run(2, 21.25, 62, [87], [1], 2);
        run(4, 21.25, 104, [88], [1], 2);
        run(5, 18.25, 122, [98], [2]);
        run(5, 20.25, 124, [99]);
      }
    }
  }
  return {
    id: choice?.id ?? variant,
    name: choice?.model ?? familyName(variant),
    source: iso ? 'AkumaRyujin/K500LEDCONTROLLER: key order and LED numbers' : SOURCE,
    ...fitKeys(keys),
  };
}
