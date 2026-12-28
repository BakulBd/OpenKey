import { capUsageName } from '@openkey/core';
import type { KeyboardLayout } from '@openkey/core';
import { check } from './constants.js';

export const boards = {
  redragon: {
    name: 'Redragon K721WRB',
    prefix: 'M484,22,KB,FR,7272USZAXNHJHERGB,',
    version: 'V1_13_00',
    build: 'Aug 19 2024,13:42:28',
  },
  wraith: {
    name: 'Wraith W75 V1',
    prefix: 'M484,22,KB,ML,GM081XHERGB,',
    version: 'V1.13.12',
    build: 'Apr  9 2025,14:22:32',
  },
} as const;
export type Board = keyof typeof boards;

export function identify(first: string, build: string) {
  const board = (Object.keys(boards) as Board[]).find((k) => first.startsWith(boards[k].prefix));
  check(
    board && /^[A-Z][a-z]{2} [ 0-3]\d \d{4},[0-2]\d:[0-5]\d:[0-5]\d$/.test(build),
    'Unrecognised M484 identity.',
  );
  const model = boards[board];
  const version = first.slice(model.prefix.length);
  check(/^[A-Za-z0-9_.]+$/.test(version));
  return {
    board,
    model: model.name,
    version,
    build,
    writable: version === model.version && build === model.build,
  };
}

export const protectedFn = (mask: Uint8Array, slot: number) =>
  !!(mask[slot % 22]! & (1 << Math.floor(slot / 22)));

export function layout(board: Board, mask?: Uint8Array): KeyboardLayout {
  const w75 = board === 'wraith';
  const rows = [
    [41, -1, 58, 59, 60, 61, -1, 62, 63, 64, 65, 66, 67, 68, 69, w75 ? 76 : -1],
    [53, 30, 31, 32, 33, 34, 35, 36, 37, 38, 39, 45, 46, -1, 42, w75 ? 74 : 73],
    [43, 20, 26, 8, 21, 23, 28, 24, 12, 18, 19, 47, 48, -1, 49, w75 ? 75 : 76],
    [57, -1, 4, 22, 7, 9, 10, 11, 13, 14, 15, 51, 52, -1, 40, w75 ? 78 : 75],
    [225, -1, 29, 27, 6, 25, 5, 17, 16, 54, 55, 56, -1, 229, 82, w75 ? -1 : 78],
    [224, 227, 226, -1, -1, -1, 44, -1, -1, -1, 230, 0, 228, 80, 81, 79],
  ];
  const widths: Record<number, number> = {
    36: 2,
    44: 1.5,
    58: 1.5,
    66: 1.75,
    80: 2.25,
    88: 2.25,
    101: 1.75,
    110: 1.25,
    111: 1.25,
    112: 1.25,
    116: 6.25,
  };
  const keys: KeyboardLayout['keys'] = [];
  rows.forEach((row, r) => {
    let x = 0;
    row.forEach((usage, c) => {
      if (usage < 0) return;
      const slot = r * 22 + c;
      if (slot === 2) x += w75 ? 0.25 : 1;
      if (slot === 7 || slot === 11 || slot === 15) x += w75 ? 0.25 : 0.5;
      if (slot === 102 || slot === 123) x = slot === 102 ? 14.25 : 13.25;
      if (c === 15 && r) x = 15.5;
      const w = widths[slot] ?? 1;
      const y = r + (r ? 0.2 : 0) + (usage >= 79 && usage <= 82 ? 0.15 : 0);
      keys.push({
        id: String(slot),
        label: usage ? capUsageName(7, usage) : 'Fn',
        slot,
        usage,
        x,
        y,
        w,
        h: 1,
        light: null,
        fnLocked: !mask || protectedFn(mask, slot),
      });
      x += w;
    });
  });
  return {
    id: 'm484-' + board,
    name: boards[board].name,
    keys,
    width: 16.5,
    height: 6.35,
    extras: w75 ? [] : [{ id: 'dial', kind: 'knob', x: 15.5, y: 0, w: 1, h: 1 }],
    source: 'M484 product layouts, in key units',
  };
}
