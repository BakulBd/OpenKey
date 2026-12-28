import type { KeyboardLayout, PhysicalKey } from '@openkey/core';
import { FN_VK, vkUsage } from '../rk-classic/keytable.js';
import { MATRIX_KEYS } from './matrix.js';
import { vkCode } from './rkkeys.js';

const letters = (s: string) => Array.from(s, (c) => c.charCodeAt(0));

// Hive 65 LED coordinates, expressed as virtual keys. Zero leaves a column empty.
const rows = [
  [0x1b, ...letters('1234567890'), 0xbd, 0xbb, 0x08, 0, 0x24],
  [0x09, ...letters('QWERTYUIOP'), 0xdb, 0xdd, 0xdc, 0, 0x2e],
  [0x14, ...letters('ASDFGHJKL'), 0xba, 0xde, 0, 0x0d, 0, 0x21],
  [0xa0, ...letters('ZXCVBNM'), 0xbc, 0xbe, 0xbf, 0, 0, 0xa1, 0x26, 0x22],
  [0xa2, 0x5b, 0xa4, 0, 0, 0x20, 0, 0, 0xa5, FN_VK, 0xa3, 0, 0, 0x25, 0x28, 0x27],
];

/** No identity is known. Require every key and every gap, including the absent F row. */
export function hivePicture(codes: readonly number[]): KeyboardLayout | null {
  if (codes.length !== MATRIX_KEYS) return null;
  const keys: PhysicalKey[] = [];
  for (const [index, code] of codes.entries()) {
    const x = Math.floor(index / 6);
    const y = (index % 6) - 1;
    const vk = rows[y]?.[x];
    if (!vk) {
      if (code !== 0) return null;
      continue;
    }
    if (code !== vkCode(vk)) return null;
    const key = vkUsage(vk);
    keys.push({
      id: `k${index}`,
      label: key?.label ?? 'Fn',
      usage: key?.usage ?? 0,
      slot: vk === FN_VK ? -1 : index,
      light: index,
      x,
      y,
      w: 1,
      h: 1,
    });
  }
  return {
    id: 'kreo-hive65',
    name: 'Kreo Hive 65',
    width: rows[0]!.length,
    height: rows.length,
    keys,
    source: 'Hive 65 LED positions matched to the keys the keyboard holds.',
  };
}
