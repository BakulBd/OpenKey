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

  it.each([1, 3.4, 3.5, 3.505, 3.55, 3.99, 4])(
    'puts 0.01 mm steps between the whole numbers of a %s mm switch',
    (full) => {
      const old = travelScale({ full, min: 0.1, max: full, step: 0.02 });
      const s = travelScale({ full, min: 0.01, max: full, step: 0.01, halfSteps: true });
      expect([s.min, s.rtMin]).toEqual([1, 1]);
      expect([s.toStep(0), s.fromStep(0), s.fromStep(1)]).toEqual([0, 0, 0.5]);
      expect(s.mm(s.max)).toBeLessThanOrEqual(full);
      let last = 0;
      for (let n = 1; n <= s.max; n++) {
        const v = s.fromStep(n);
        expect(v).toBeGreaterThan(last);
        expect(s.valid(v)).toBe(true);
        expect(s.toStep(v)).toBe(n);
        expect(s.mm(n)).toBeCloseTo(n / 100, 9);
        if (n % 2 === 0) expect(v).toBe(old.fromStep(n / 2));
        last = v;
      }
      // Profiles from before keep their distances.
      for (let v = 0; v <= 255; v++)
        expect(s.mm(s.toStep(v))).toBe(old.mm(Math.min(old.toStep(v), old.max)));
    },
  );

  it('takes halves only on a scale that has them', () => {
    const plain = { full: 3.5, min: 0.1, max: 3.5, step: 0.02 };
    const whole = travelScale(plain);
    const half = travelScale({ ...plain, min: 0.01, step: 0.01, halfSteps: true });
    for (const v of [0, 1, 255]) expect([whole.valid(v), half.valid(v)]).toEqual([true, true]);
    for (const v of [0.5, 254.5]) expect([whole.valid(v), half.valid(v)]).toEqual([false, true]);
    for (const v of [-0.5, -1, 0.25, 1.3, 2.5, 255.5, 256, NaN, Infinity, '1', null, undefined])
      expect([whole.valid(v), half.valid(v)], String(v)).toEqual([false, false]);
  });

  it('keeps Rapid Trigger within the travel', () => {
    expect(travelScale({ full: 4, min: 0.1, max: 2, step: 0.1, rtMax: 2.5 }).rtMax).toBe(20);
  });
});
