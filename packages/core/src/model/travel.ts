/**
 * Distances of magnetic switches. Editors and drivers exchange them as 0–255; a keyboard that says
 * what it accepts gets sliders in its own steps, so the number shown is the number written.
 */
export interface KeyTravel {
  /** Millimetres that 255 stands for. */
  full: number;
  min: number;
  max: number;
  /** Smallest change; at least 1/200 of `full`, so that every step has a place on the 0–255 scale. */
  step: number;
  /** Shortest Rapid Trigger distance; one step when not given. */
  rtMin?: number;
  /** Longest Rapid Trigger distance; half the travel when not given. */
  rtMax?: number;
}

/** Whole steps, with a little room for binary fractions (0.3 / 0.1). */
const EDGE = 1e-6;

export function travelScale(t: KeyTravel) {
  const max = Math.floor(t.max / t.step + EDGE);
  return {
    min: Math.max(1, Math.ceil(t.min / t.step - EDGE)),
    max,
    rtMin: Math.max(1, Math.ceil((t.rtMin ?? 0) / t.step - EDGE)),
    rtMax: Math.min(max, Math.floor((t.rtMax ?? t.max / 2) / t.step + EDGE)),
    /** 0–255 to whole steps, and back. */
    toStep: (v: number) => Math.round((v * t.full) / 255 / t.step),
    fromStep: (n: number) => Math.max(0, Math.min(255, Math.round((n * t.step * 255) / t.full))),
    /** Millimetres of a number of steps, without the noise of binary fractions. */
    mm: (n: number) => Math.round(n * t.step * 1000) / 1000,
  };
}
