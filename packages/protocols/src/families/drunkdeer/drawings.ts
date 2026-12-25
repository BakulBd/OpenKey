import { capUsageName, fitKeys } from '@openkey/core';
import type { KeyboardLayout, PhysicalKey } from '@openkey/core';
import { tripleOf } from './keys.js';
import type { Triple } from './keys.js';

/**
 * Key drawings as the makers' apps draw them, one string per board:
 * `code@x,y[,w[,h[,angle]]]` separated by spaces, or `=other` for a board drawn like another one.
 * A code is a HID usage, or three key-table bytes when it is above FFFF. It is what the key does from
 * the factory, and that is how a drawn key finds its number in the keyboard: the numbers are not in
 * drawing order.
 */
export type Drawings = Record<string, string>;
export interface DrawnKey {
  code: number;
  x: number;
  y: number;
  w: number;
  h: number;
  angle: number;
}

/** Key numbers of the matrix; the G keys of NuPhy boards follow it in `G_KEYS` places. */
export const MATRIX_KEYS = 128;
export const G_KEYS = 16;

export function parseDrawing(all: Drawings, name: string): DrawnKey[] {
  const text = all[name];
  if (text === undefined) throw new Error(`No key drawing called ${name}.`);
  if (text.startsWith('=')) return parseDrawing(all, text.slice(1));
  return text.split(' ').map((k) => {
    const [code, place] = k.split('@') as [string, string];
    const [x, y, w = 1, h = 1, angle = 0] = place.split(',').map(Number) as [number, number];
    return { code: parseInt(code, 16), x, y, w, h, angle };
  });
}

let file: Promise<Drawings> | undefined;
export const loadDrawing = async (name: string): Promise<DrawnKey[]> =>
  parseDrawing(
    await (file ??= import('./drawings-data.js').then(
      (m: { default: unknown }) => m.default as Drawings,
    )),
    name,
  );

const isGKey = (code: number) => code >>> 16 === 0xe0;

/** Whether a key-table entry is the function a key is drawn with. */
function isDrawnAs(code: number, [type, a, b]: Triple): boolean {
  if (code > 0xffff) {
    if (type === code >>> 16 && a === ((code >> 8) & 0xff) && b === (code & 0xff)) return true;
    // Some boards name their second Fn key by the older code.
    return code === 0xf0ff02 && type === 0xe0 && a === 0;
  }
  if (type !== 0x10) return false;
  if (code >= 0xe0 && code <= 0xe7) return a === 1 << (code - 0xe0) && b === 0;
  return a === 0 && b === code;
}

const LABELS: Record<number, string> = {
  0xf0ff01: 'Fn',
  0xf0ff02: 'Fn2',
  0xf05300: 'Shot',
  0xf05500: 'Shot',
  0xf00200: 'WinLk',
  0x30ea00: 'Vol −',
  0x30e900: 'Vol +',
  0x30e200: 'Mute',
};
const labelOf = (code: number): string =>
  LABELS[code] ??
  (isGKey(code) ? `G${((code >> 8) & 0xff) + 1}` : code > 0xffff ? '•' : capUsageName(0x07, code));

/**
 * The drawing with the keyboard's own key numbers. `matrix` is the factory key table; a key it does
 * not hold is drawn, but cannot be chosen. Without a table every key is only drawn.
 */
export function drawnLayout(
  id: string,
  name: string,
  drawing: readonly DrawnKey[],
  matrix: Uint8Array | null,
  source: string,
): KeyboardLayout {
  const used = new Set<number>();
  const slotOf = (code: number): number => {
    if (!matrix) return -1;
    if (isGKey(code)) {
      const n = (code >> 8) & 0xff;
      return n < G_KEYS ? MATRIX_KEYS + n : -1;
    }
    for (let slot = 0; slot < MATRIX_KEYS; slot++)
      if (!used.has(slot) && isDrawnAs(code, tripleOf(matrix, slot))) {
        used.add(slot);
        return slot;
      }
    return -1;
  };
  const keys = drawing.map(({ code, x, y, w, h, angle }, i): PhysicalKey => {
    const slot = slotOf(code);
    return {
      id: slot < 0 ? `d${i}` : `s${slot}`,
      label: labelOf(code),
      slot,
      light: slot >= 0 && slot < MATRIX_KEYS ? slot : null,
      usage: code <= 0xff ? code : 0,
      x,
      y,
      w,
      h,
      ...(angle ? { angle } : {}),
    };
  });
  return { id, name, ...fitKeys(keys), source };
}
