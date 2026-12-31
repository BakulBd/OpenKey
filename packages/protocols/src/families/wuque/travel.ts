import { ProtocolError, travelScale } from '@openkey/core';
import type { KeyTravel } from '@openkey/core';
import { distances, update, word } from './codec.js';
import type { Distances } from './codec.js';

export interface Point {
  actuationPoint: number;
  rtDown: number;
  rtUp: number;
  continuous: boolean;
  locked?: boolean;
}

export function limit(b: Uint8Array, ae64: boolean) {
  const range = word(b, 23);
  return ae64 ? Math.min(range || 4000, 4000) : range;
}

export function scaleFor(range: number, minimum = 0): KeyTravel {
  const full = range / 1000;
  // Keep the editor scale within the resolution of its 0–255 representation.
  const step = Math.ceil(range / 200) / 1000;
  return { full, min: step, max: full, step, rtMin: Math.max(step, minimum / 1000), rtMax: full };
}

/**
 * Whether the AE64 can let Rapid Trigger end above the actuation point: its firmware knows that since
 * protocol 1.3. Before, Rapid Trigger always goes on to the top. Modes: 0 off, 1 to the top, 2 not.
 */
export type Ae64 = { choosesEnd: boolean };

export function point(b: Uint8Array, scale: KeyTravel, ae64: Ae64 | null): Point {
  const { fromStep } = travelScale(scale);
  const show = (i: number) => fromStep(Math.round(word(b, i) / 1000 / scale.step));
  const rapid = ae64 && (b[4] === 1 || b[4] === 2);
  return {
    actuationPoint: show(rapid ? 9 : 5),
    rtDown: ae64 && !rapid ? 0 : show(11),
    rtUp: ae64 && !rapid ? 0 : show(13),
    continuous: !!ae64?.choosesEnd && b[4] === 1,
  };
}

export function adjust(b: Uint8Array, scale: KeyTravel, ae64: Ae64 | null, next: Point) {
  const old = point(b, scale, ae64);
  const { toStep, mm } = travelScale(scale);
  const changes: Partial<Distances> = {};
  if (next.locked || (next.continuous && !ae64?.choosesEnd))
    throw new ProtocolError('Unsupported trigger.');
  const was = b[4]!;
  let mode = was;
  if (ae64 && was <= 2) {
    if (!next.rtDown && !next.rtUp) mode = 0;
    else if (ae64.choosesEnd) mode = next.continuous ? 1 : 2;
    else mode = was || 1;
  }
  for (const key of ['actuationPoint', 'rtDown', 'rtUp'] as const) {
    const v = next[key];
    if (ae64 && !mode && key !== 'actuationPoint') continue;
    // Each mode has an actuation point of its own.
    if (v === old[key] && (key !== 'actuationPoint' || !mode === !was)) continue;
    if (!Number.isInteger(v) || v < 1 || v > 255 || !toStep(v))
      throw new ProtocolError('Invalid distance or trigger mode change.');
    const rapid = ae64 && (mode === 1 || mode === 2);
    const field = key === 'actuationPoint' ? (rapid ? 'firstTouch' : 'press') : key;
    changes[field] = mm(toStep(v));
  }
  return { changes, mode };
}

export function editTravel(
  b: Uint8Array,
  changes: Partial<Distances>,
  minimum: number | undefined,
  ae64: boolean,
  mode = b[4]!,
) {
  const before = distances(b);
  const max = limit(b, ae64);
  update(b, changes, minimum);
  const after = distances(b);
  let changed = b[4] !== mode;
  b[4] = mode;
  let rapid = false;
  for (const key of Object.keys(before) as (keyof Distances)[]) {
    if (before[key] === after[key]) continue;
    if ((max && after[key] > max / 1000) || (key === 'press' && !after.press))
      throw new ProtocolError('Distance outside switch range.');
    changed = true;
    if (key === 'firstTouch' || key === 'rtDown' || key === 'rtUp') rapid = true;
  }
  if (ae64 && (b[4]! > 2 || (b[4] && rapid && !(after.firstTouch && after.rtDown && after.rtUp))))
    throw new ProtocolError('Invalid trigger settings.');
  return changed;
}
