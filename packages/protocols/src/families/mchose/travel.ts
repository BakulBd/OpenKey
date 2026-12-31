import { integer, check } from './constants.js';

export interface Point {
  actuationPoint: number;
  rtDown: number;
  rtUp: number;
  continuous: boolean;
  locked?: boolean;
}

export const travelMm = { full: 3.4, min: 0.1, max: 3.4, step: 0.01, rtMin: 0.02, rtMax: 3.4 };
const units = [10, 5, 1]; // micrometres
const show = (um: number) => Math.max(1, Math.round((um * 255) / 3400));

export function sensor(table: Uint8Array, slot: number) {
  const b = table.subarray(slot * 8, slot * 8 + 8);
  const mode = integer(b[1]! & 15, 2);
  const distance = (i: number) => 1 + b[i]! + ((b[i + 1]! & 1) << 8);
  const step = (i: number) => units[integer((b[3]! >> (i === 4 ? 3 : 1)) & 3, 2)]!;
  const point: Point = {
    actuationPoint: show(distance(2) * 10),
    rtDown: mode ? show(distance(4) * step(4)) : 0,
    rtUp: mode ? show(distance(6) * step(6)) : 0,
    continuous: false,
  };
  const put = (i: number, steps: number) => {
    b[i] = (steps - 1) & 255;
    b[i + 1] = (b[i + 1]! & 254) | ((steps - 1) >> 8);
  };
  return {
    point,
    mode,
    globalTouchTravelMm: distance(2) / 100,
    pressDeadMm: (b[5]! >> 1) / 100,
    releaseDeadMm: (b[7]! >> 1) / 100,
    exact() {
      return {
        mode,
        actuationMm: distance(2) / 100,
        downMm: (distance(4) * step(4)) / 1000,
        upMm: (distance(6) * step(6)) / 1000,
        pressDeadMm: (b[5]! >> 1) / 100,
        releaseDeadMm: (b[7]! >> 1) / 100,
      };
    },
    adjust(v: {
      mode?: number;
      actuationMm?: number;
      downMm?: number;
      upMm?: number;
      pressDeadMm?: number;
      releaseDeadMm?: number;
    }) {
      if (v.mode !== undefined) b[1] = (b[1]! & 240) | integer(v.mode, 2);
      for (const [i, mm] of [
        [2, v.actuationMm],
        [4, v.downMm],
        [6, v.upMm],
      ] as const) {
        if (mm === undefined) continue;
        const unit = i === 2 ? 10 : step(i);
        const n = (mm * 1000) / unit;
        check(Math.abs(n - Math.round(n)) < 1e-6);
        put(i, integer(Math.round(n), unit === 10 ? 340 : 500, i === 2 ? 10 : 2));
      }
      if (v.pressDeadMm !== undefined || v.releaseDeadMm !== undefined)
        this.zones(v.pressDeadMm ?? this.pressDeadMm, v.releaseDeadMm ?? this.releaseDeadMm);
    },
    change(next: Point) {
      check(!next.continuous && !next.locked);
      const um = (v: number) => (integer(v) * 3400) / 255;
      if (next.actuationPoint !== point.actuationPoint)
        put(2, integer(Math.round(um(next.actuationPoint) / 10), 340, 10));
      integer(next.rtDown);
      integer(next.rtUp);
      const rapid = next.rtDown || next.rtUp;
      b[1] = (b[1]! & 240) | (rapid ? mode || 1 : 0);
      if (!rapid) return;
      for (const i of [4, 6]) {
        const v = (i === 4 ? next.rtDown : next.rtUp) || rapid;
        if (v === (i === 4 ? point.rtDown : point.rtUp)) continue;
        const unit = step(i);
        put(i, integer(Math.max(2, Math.round(um(v) / unit)), unit === 10 ? 340 : 500));
      }
    },
    zones(top: number, bottom: number) {
      for (const [i, mm] of [
        [5, top],
        [7, bottom],
      ] as const) {
        const n = integer(Math.round(mm * 100), 50);
        check(Math.abs(mm * 100 - n) < 1e-6);
        b[i] = (b[i]! & 1) | (n << 1);
      }
    },
  };
}
