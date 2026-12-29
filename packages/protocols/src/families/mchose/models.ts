import { capUsageName } from '@openkey/core';
import type { KeyboardLayout } from '@openkey/core';
import { check, source } from './constants.js';
import { factoryLayout, glwBoards } from './glw.js';
import type { GlwBoard } from './glw.js';
import type { MchoseSession } from './session.js';

export const boards = [
  { vendorId: 0x41e4, productId: 0x2132, model: 'Ace 68 Air III' },
  { vendorId: 0x3837, productId: 0x3024, model: 'Ace 68 V2 III' },
  { vendorId: 0x3837, productId: 0x300d, model: 'Mix 87 III' },
];
export type Board = (typeof boards)[number];
export const allBoards: (Board | GlwBoard)[] = [...boards, ...glwBoards];

const numbers = [30, 31, 32, 33, 34, 35, 36, 37, 38, 39, 45, 46, 42];
const upper = [43, 20, 26, 8, 21, 23, 28, 24, 12, 18, 19, 47, 48, 49];
const home = [57, 4, 22, 7, 9, 10, 11, 13, 14, 15, 51, 52, 40];
const lower = [225, 29, 27, 6, 25, 5, 17, 16, 54, 55, 56, 229, 82];
const bottom = [224, 227, 226, 44, 230, 255];
export const airSlots = [
  26, 64, 22, 2, 60, 38, 78, 76, 27, 67, 65, 5, 28, 8, 55, 66, 4, 83, 0, 40, 18, 16, 47, 7, 25, 45,
  68, 48, 30, 70, 46, 81, 80, 82, 58, 36, 56, 3, 41, 12, 52, 72, 34, 10, 6, 44, 49, 29, 9, 69, 43,
  23, 21, 1, 32, 54, 53, 50, 11, 71, 31, 63, 61, 14, 74, 33, 73, 13,
];

export function drawing(board: Board) {
  const mix = board.productId === 0x300d;
  const rows = mix
    ? [
        [251, 252, 253],
        [41, 58, 59, 60, 61, 62, 63, 64, 65, 66, 67, 68, 69, 70, 71, 72],
        [53, ...numbers, 73, 74, 75],
        [...upper, 76, 77, 78],
        home,
        lower,
        [...bottom, 101, 228, 80, 81, 79],
      ]
    : [
        [41, ...numbers, 73],
        [...upper, 76],
        [...home, 75],
        [...lower, 78],
        [...bottom, 228, 80, 81, 79],
      ];
  const widths = new Map([
    [42, 2],
    [43, 1.5],
    [49, 1.5],
    [57, 1.75],
    [40, 2.25],
    [225, 2.25],
    [229, mix ? 2.75 : 1.75],
    [44, 6.25],
    [224, 1.25],
    [227, 1.25],
    [226, 1.25],
  ]);
  return rows.flatMap((row, y) => {
    let x = mix && !y ? 12 : 0;
    return row.map((usage) => {
      if (mix && [58, 62, 66, 70, 73, 76, 80].includes(usage)) x += 0.5;
      if (mix && usage === 82) x = 16.5;
      const w = widths.get(usage) ?? (mix && [230, 255, 101, 228].includes(usage) ? 1.25 : 1);
      const label = new Map([
        [251, 'G1'],
        [252, 'RT'],
        [253, 'Light'],
        [255, 'Fn'],
      ]).get(usage);
      const key = { usage, x, y, w, h: 1, label: label ?? capUsageName(7, usage) };
      x += w;
      return key;
    });
  });
}

/**
 * Places the drawn keys with the keyboard's own factory table. Entries that are not a key of the drawing
 * (unused places, a key that only a sister model has) are left out, never changed and no reason to refuse.
 */
export function layout(board: Board, factory: Uint8Array): KeyboardLayout {
  const slots = new Map<number, number>();
  const mix = board.productId === 0x300d;
  for (let slot = 0; slot < 128; slot++) {
    const [kind, a, b] = factory.subarray(slot * 3, slot * 3 + 3);
    let usage = 0;
    if (kind === 16 && !a) usage = b!;
    else if (kind === 16 && !b) usage = 224 + Math.log2(a!);
    else if (kind === 240 && mix && slot >= 92 && slot <= 94) usage = slot + 159;
    else if (kind === 240 && a === 255) usage = 255;
    if (usage && Number.isInteger(usage) && !slots.has(usage)) slots.set(usage, slot);
  }
  const keys = drawing(board).map((key) => {
    const slot = slots.get(key.usage);
    check(slot !== undefined, 'Unrecognised key matrix.');
    return { ...key, id: 'k' + slot, slot, light: slot };
  });
  return {
    keys,
    source,
    name: board.model,
    id: 'mchose-' + board.productId.toString(16),
    width: Math.max(...keys.map((k) => k.x + k.w)),
    height: mix ? 7 : 5,
  };
}

export async function identify(s: MchoseSession, board: Board | GlwBoard) {
  const info = await s.read('info');
  const version = info[0]! + 256 * info[1]!;
  check(version && version !== 65535 && (info.length === 22 || info.length === 31));
  const end = info.indexOf(0, 22);
  const controller = new TextDecoder().decode(info.subarray(22, end < 0 ? info.length : end));
  check(!controller || controller === 'GL8KH-PRO');
  const factory = await s.read('original');
  const shape = 'picture' in board ? factoryLayout(board, factory) : layout(board, factory);
  return { version: version.toString(16), shape, factory };
}
