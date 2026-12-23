import { describe, expect, it } from 'vitest';
import { travelScale } from '@openkey/core';

describe('travelScale', () => {
  it('counts whole steps between the shortest and the longest distance', () => {
    const s = travelScale({ full: 3.4, min: 0.1, max: 3.3, step: 0.02 });
    expect([s.min, s.max, s.rtMax]).toEqual([5, 165, 82]);
    // 0.3 / 0.1 is 2.999… in binary; the third step must not get lost.
    expect(travelScale({ full: 4, min: 0.1, max: 0.3, step: 0.1 }).max).toBe(3);
  });

  it('gives every step its own place on the 0–255 scale, and its own millimetres back', () => {
    for (const travel of [
      { full: 3.4, min: 0.1, max: 3.3, step: 0.02 },
      { full: 4, min: 0.1, max: 4, step: 0.02 },
      { full: 4, min: 0.1, max: 4, step: 0.1, rtMax: 2.5 },
    ]) {
      const s = travelScale(travel);
      for (let n = 0; n <= s.max; n++) {
        expect(s.toStep(s.fromStep(n))).toBe(n);
        expect(Math.abs(s.mm(n) - n * travel.step)).toBeLessThan(1e-9);
      }
    }
  });

  it('keeps Rapid Trigger within the travel', () => {
    expect(travelScale({ full: 4, min: 0.1, max: 2, step: 0.1, rtMax: 2.5 }).rtMax).toBe(20);
  });
});
