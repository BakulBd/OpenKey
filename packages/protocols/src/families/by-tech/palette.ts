import type { Rgb } from '@openkey/core';
import { PAGE_MARKER } from './constants.js';

/**
 * The colour page of the AULA and AJAZZ boards (read 0x8A, write 0x0A, 512 bytes): seven colours for
 * each effect, 21 bytes from 21 × effect. An effect's colour number in the settings page picks one of
 * its seven, so any colour is possible once it is stored there. Tested over the cable on an F75
 * (bakiakyol/aula-f75-hub) and an F87 PRO (Roserrosie/f87pro-web-driver); both MIT.
 */
export const PaletteCmd = { GET: 0x8a, SET: 0x0a } as const;
export const PALETTE_BYTES = 512;
const MARKER_AT = 506;
const COLORS = 7;
const EFFECTS = 22;

export const isValidPalette = (p: Uint8Array): boolean =>
  p.length === PALETTE_BYTES &&
  p[MARKER_AT] === PAGE_MARKER[0] &&
  p[MARKER_AT + 1] === PAGE_MARKER[1];

const at = (effect: number, color: number): number | null =>
  effect >= 1 && effect <= EFFECTS && color >= 0 && color < COLORS
    ? (effect * COLORS + color) * 3
    : null;

export function paletteColor(p: Uint8Array, effect: number, color: number): Rgb | null {
  const i = at(effect, color);
  return i === null ? null : { r: p[i]!, g: p[i + 1]!, b: p[i + 2]! };
}

/** A copy with one colour of one effect replaced; the same page when it already holds it. */
export function withPaletteColor(
  p: Uint8Array,
  effect: number,
  color: number,
  { r, g, b }: Rgb,
): Uint8Array {
  const i = at(effect, color);
  if (i === null || (p[i] === r && p[i + 1] === g && p[i + 2] === b)) return p;
  const out = p.slice();
  out.set([r, g, b], i);
  return out;
}
