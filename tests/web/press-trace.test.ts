import { describe, expect, it } from 'vitest';
import { pressTrace } from '../../apps/web/src/features/actuation/press-trace.js';

const key = { point: 1.5, down: 0, up: 0, continuous: false, travel: 4 };

describe('the example press', () => {
  it('counts once without Rapid Trigger while the finger stays below the actuation point', () => {
    const { points, presses } = pressTrace(key);
    expect(presses).toBe(1);
    expect(points[0]).toEqual({ at: 0, depth: 0, on: false });
    expect(points.at(-1)).toMatchObject({ at: 1, on: false });
    expect(points.every((p) => p.on === p.depth >= 1.5)).toBe(true);
  });

  it('counts twice when the actuation point is so deep that letting go halfway passes it', () => {
    expect(pressTrace({ ...key, point: 3 }).presses).toBe(2);
  });

  it('counts twice with Rapid Trigger, because the key moved up and down again', () => {
    const { points, presses } = pressTrace({ ...key, down: 0.3, up: 0.3 });
    expect(presses).toBe(2);
    // It lets go on the way up, long before the actuation point.
    const off = points.find((p, i) => !p.on && points[i - 1]?.on)!;
    expect(off.depth).toBeGreaterThan(3);
  });

  it('uses the press distance for letting go when no own distance is set', () => {
    const on = (up: number) => pressTrace({ ...key, down: 0.4, up }).points.map((p) => p.on);
    expect(on(0)).toEqual(on(0.4));
  });

  it('ignores a movement that is shorter than the chosen distance', () => {
    expect(pressTrace({ ...key, down: 2, up: 2 }).presses).toBe(1);
  });

  it('keeps Rapid Trigger until the key is up when it is continuous', () => {
    const last = (continuous: boolean) =>
      pressTrace({ ...key, point: 3, down: 0.2, up: 0.2, continuous }).points.filter((p) => p.on);
    // The second press starts above the actuation point, so it counts earlier.
    const second = (continuous: boolean) => last(continuous).find((p) => p.at > 0.5)!.depth;
    expect(second(true)).toBeLessThan(second(false));
  });

  it('never counts when the point is below the reach of the finger', () => {
    expect(pressTrace({ ...key, point: 3.9 }).presses).toBe(0);
  });
});
