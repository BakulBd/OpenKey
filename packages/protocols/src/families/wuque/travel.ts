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

export function scaleFor(range: number): KeyTravel {
  const full = range / 1000;
  // Keep the editor scale within the resolution of its 0–255 representation.
  const step = Math.ceil(range / 200) / 1000;
  return { full, min: step, max: full, step, rtMax: full };
}

export function point(b: Uint8Array, scale: KeyTravel, ae64: boolean): Point {
  const { fromStep } = travelScale(scale);
  const show = (i: number) => fromStep(Math.round(word(b, i) / 1000 / scale.step));
  const rapid = ae64 && (b[4] === 1 || b[4] === 2);
  return {
    actuationPoint: show(rapid ? 9 : 5),
    rtDown: show(11),
    rtUp: show(13),
    continuous: false,
  };
}

export function adjust(b: Uint8Array, scale: KeyTravel, ae64: boolean, next: Point) {
  const old = point(b, scale, ae64);
  const { toStep, mm } = travelScale(scale);
  const changes: Partial<Distances> = {};
  if (next.locked || next.continuous !== false) throw new ProtocolError('Unsupported trigger.');
  for (const key of ['actuationPoint', 'rtDown', 'rtUp'] as const) {
    const v = next[key];
    if (v === old[key]) continue;
    if (!Number.isInteger(v) || v < 1 || v > 255 || !toStep(v))
      throw new ProtocolError('Invalid distance or trigger mode change.');
    const rapid = ae64 && (b[4] === 1 || b[4] === 2);
    const field = key === 'actuationPoint' ? (rapid ? 'firstTouch' : 'press') : key;
    changes[field] = mm(toStep(v));
  }
  return changes;
}

export function editTravel(
  b: Uint8Array,
  changes: Partial<Distances>,
  minimum: number | undefined,
  ae64: boolean,
) {
  const before = distances(b);
  const max = limit(b, ae64);
  update(b, changes, minimum);
  const after = distances(b);
  let changed = false;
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
