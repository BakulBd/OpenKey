import { ansiKeys } from '@openkey/devices';
import type { KeyboardLayout } from '@openkey/core';
import { check } from './constants.js';

type Picture = '60' | 'iso' | '65' | '75' | 'tkl' | 'compact99';

// devices.tsv. Use the coarsest listed precision when several are possible.
function model(vendorId: number, productId: number, name: string, picture: Picture) {
  const step = productId === 0x2101 ? 0.02 : 0.01;
  return { vendorId, productId, model: name, picture, step };
}

export type GlwBoard = ReturnType<typeof model>;
export const glwBoards = [
  model(0x41e4, 0x2101, 'Ace 60', '60'),
  model(0x41e4, 0x2103, 'Ace 60 Pro', '60'),
  model(0x3837, 0x3002, 'Ace 60 Pro Nordic', 'iso'),
  model(0x41e4, 0x2112, 'Ace 60X (Esports)', '60'),
  model(0x41e4, 0x2126, 'Ace 60X', '60'),
  model(0x41e4, 0x2114, 'Ace 68', '65'),
  model(0x41e4, 0x2116, 'Ace 68 Pro', '65'),
  model(0x3837, 0x3003, 'Ace 68 (Super)', '65'),
  model(0x41e4, 0x2120, 'Ace 68 Air (Esports)', '65'),
  model(0x3837, 0x300a, 'Ace 68 Air 2', '65'),
  model(0x3837, 0x3007, 'Ace 68 GT', '65'),
  model(0x3837, 0x3026, 'Ace 68 Turbo (16K)', '65'),
  model(0x3837, 0x3028, 'Ace 68 Turbo (8K)', '65'),
  model(0x3837, 0x303c, 'Ace 75', '75'),
  model(0x3837, 0x2021, 'G75 V2 (8K)', '75'),
  model(0x3837, 0x2015, 'G87 V2 (8K)', 'tkl'),
  model(0x41e4, 0x2118, 'Jet 75', '75'),
  model(0x41e4, 0x211a, 'Jet 75 (Esports)', '75'),
  model(0x3837, 0x200e, 'K87S', 'tkl'),
  model(0x3837, 0x2020, 'K99 V3', 'compact99'),
  model(0x41e4, 0x2122, 'Mix 87', 'tkl'),
  model(0x41e4, 0x211c, 'ZERO 75X', '75'),
];

export const glwSource = 'open-he-mchose (CC BY-SA 4.0), hardware checks on Jet75-II V116';

export function isJet(board: GlwBoard) {
  return board.vendorId === 0x41e4 && (board.productId === 0x2118 || board.productId === 0x211a);
}

export function matrixLimit(board: GlwBoard) {
  return isJet(board) ? 80 : 128;
}

export function picture(size: Picture) {
  const keys = ansiKeys(size === 'iso' ? '60' : size === '75' ? 'compact99' : size);
  if (size === 'iso') {
    Object.assign(
      keys.find((k) => k.name === 'Enter')!,
      { x: 13.75, y: 1, w: 1.25, h: 2 },
    );
    Object.assign(
      keys.find((k) => k.usage === 49)!,
      { x: 12.75, y: 2, w: 1, usage: 50 },
    );
    keys.find((k) => k.name === 'LShift')!.w = 1.25;
    keys.push({ name: 'ISO', label: '<>', usage: 100, x: 1.25, y: 3 });
  }
  if (size === '75') {
    // Jet 75 II has a navigation column and two modifiers after Space.
    for (const k of keys) {
      const row = [74, 75, 78].indexOf(k.usage);
      if (row >= 0) Object.assign(k, { x: 15, y: row + 1.25 });
      if (k.usage === 76) k.x = 15;
      if (k.name === 'Fn') k.x = 10;
      if (k.name === 'RCtrl') k.x = 11;
    }
    return keys.filter((k) => k.x < 16 && k.usage !== 230);
  }
  return keys;
}

export function factoryLayout(board: GlwBoard, bytes: Uint8Array): KeyboardLayout {
  const caps = picture(board.picture);
  const slots = new Map<number, number | null>();
  const limit = matrixLimit(board);
  for (let slot = 0; slot < limit; slot++) {
    const [kind, mask, code] = bytes.subarray(3 * slot, 3 * slot + 3);
    let usage: number | undefined;
    if (kind === 16 && !mask && code && code < 224) usage = code;
    if (kind === 16 && !code && Number.isInteger(Math.log2(mask!))) usage = 224 + Math.log2(mask!);
    if (kind === 240 && mask === 255 && code === 1) usage = 0;
    // Other entries (a knob, a light key) are not keys of the picture. The same key at two places
    // names neither of them.
    if (usage !== undefined) slots.set(usage, slots.has(usage) ? null : slot);
  }
  const keys = caps.flatMap(({ name, label, usage, x, y, w = 1, h = 1 }) => {
    const slot = slots.get(usage) ?? null;
    return slot === null ? [] : [{ id: name, label, usage, x, y, w, h, slot, light: slot }];
  });
  check(keys.length, 'No factory keys found.');
  // A few keys may be missing on a sister model; more than that means that the picture is wrong.
  const fits = keys.length >= 0.9 * caps.length;
  return {
    id: 'mchose-' + board.productId.toString(16),
    name: board.model,
    source: glwSource,
    keys: fits ? keys : [],
    width: Math.max(...caps.map((k) => k.x + (k.w ?? 1))),
    height: Math.max(...caps.map((k) => k.y + (k.h ?? 1))),
  };
}
