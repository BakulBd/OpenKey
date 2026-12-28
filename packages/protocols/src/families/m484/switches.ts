import { travelScale } from '@openkey/core';
import { check, integer } from './constants.js';

export interface Actuation {
  actuationPoint: number;
  rtDown: number;
  rtUp: number;
  linked?: boolean;
  continuous: boolean;
  locked?: true;
}

export function travel(min: number) {
  return { full: 4, min: min / 10, max: 4, step: 0.1, rtMax: 2 };
}

export function display(b: Uint8Array): Actuation {
  const { fromStep } = travelScale(travel(1));
  const value = (i: number) => fromStep(b[i]! + 256 * b[i + 4]!);
  return {
    actuationPoint: value(1),
    rtDown: b[0] ? value(3) : 0,
    rtUp: b[0] ? value(4) : 0,
    linked: b[0] === 12,
    continuous: false,
  };
}

export function switchChange(slot: number, b: Uint8Array, a: Actuation, min: number) {
  const { toStep } = travelScale(travel(min));
  const step = (v: number) => toStep(integer(v, 1, 255));
  check(!a.continuous && !a.locked && (a.linked === undefined || typeof a.linked === 'boolean'));
  const next = b.slice();
  const point = integer(step(a.actuationPoint), min, 40);
  if (point !== b[1]! + 256 * b[5]!) {
    check(b[1] === b[2] && b[5] === b[6], 'Different actuation fields.');
    next[1] = next[2] = point;
    next[5] = next[6] = 0;
  }
  if (a.rtDown === 0 && a.rtUp === 0) next[0] = 0;
  else {
    next[3] = integer(step(a.rtDown), 1, 20);
    next[4] = integer(step(a.rtUp), 1, 20);
    const linked = a.linked ?? (b[0] === 12 && next[3] === next[4]);
    check(!linked || next[3] === next[4], 'Linked thresholds must match.');
    next[0] = linked ? 12 : 13;
    next[7] = next[8] = 0;
  }
  const mask = new Uint8Array(22);
  mask[slot % 22] = 1 << Math.floor(slot / 22);
  return { slot, next, request: [33, 0, 0, 0, 24, next[0]!, ...mask, ...next.slice(1)] };
}
