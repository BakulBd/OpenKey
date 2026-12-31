/**
 * Distances of magnetic switches. Editors and drivers exchange them as 0–255; a keyboard that says
 * what it accepts gets sliders in its own steps, so the number shown is the number written.
 */
export interface KeyTravel {
  /** Millimetres that 255 stands for. */
  full: number;
  min: number;
  max: number;
  /** Smallest change. Allow up to 200 steps across `full`, or 400 with `halfSteps`. */
  step: number;
  /**
   * Keep the integer codes of a coarser scale. Adding 0.5 to a code selects the next fine step.
   */
  halfSteps?: boolean;
  /** Shortest Rapid Trigger distance; one step when not given. */
  rtMin?: number;
  /** Longest Rapid Trigger distance; half the travel when not given. */
  rtMax?: number;
}

/** Whole steps, with a little room for binary fractions (0.3 / 0.1). */
const EDGE = 1e-6;

export function travelScale(t: KeyTravel) {
  const { halfSteps = false } = t;
  const max = Math.floor(t.max / t.step + EDGE);
  // With half steps, the old integer codes still represent every second step.
  const unit = halfSteps ? t.step * 2 : t.step;
  const toUnit = (v: number) => Math.round((v * t.full) / 255 / unit);
  const fromUnit = (n: number) => Math.round((n * unit * 255) / t.full);
  const toStep = (v: number) => {
    if (!halfSteps) return toUnit(v);
    // The last full step in an older profile may fall just short of the new maximum.
    const base = Math.min(toUnit(Math.floor(v)), Math.floor(max / 2));
    return 2 * base + (Number.isInteger(v) ? 0 : 1);
  };
  const fromStep = (n: number) => {
    const v = halfSteps ? fromUnit(Math.floor(n / 2)) + (n % 2) / 2 : fromUnit(n);
    return Math.max(0, Math.min(255, v));
  };
  return {
    min: Math.max(1, Math.ceil(t.min / t.step - EDGE)),
    max,
    rtMin: Math.max(1, Math.ceil((t.rtMin ?? 0) / t.step - EDGE)),
    rtMax: Math.min(max, Math.floor((t.rtMax ?? t.max / 2) / t.step + EDGE)),
    toStep,
    fromStep,
    /** Keep legacy integers. Accept a fractional code only if this scale can emit it. */
    valid(v: unknown): boolean {
      if (typeof v !== 'number' || !(v >= 0 && v <= 255)) return false;
      if (Number.isInteger(v)) return true;
      const n = toStep(v);
      return halfSteps && n <= max && fromStep(n) === v;
    },
    /** Millimetres of a number of steps, without the noise of binary fractions. */
    mm: (n: number) => Math.round(n * t.step * 1000) / 1000,
  };
}
