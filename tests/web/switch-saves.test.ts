import { describe, expect, it } from 'vitest';
import { diffValues, travelScale } from '@openkey/core';
import type { KeyTravel } from '@openkey/core';
import { DEMO_KINDS } from '../../apps/web/src/state/demo-kinds.js';
import { connectDemo } from './demo-driver.js';

interface Point {
  actuationPoint: number;
  rtDown: number;
  rtUp: number;
  continuous: boolean;
  locked?: boolean;
}
interface Host {
  getActuations(): Promise<Point[]>;
  setActuations(changes: Record<number, Point>): Promise<void>;
  travelMm?: KeyTravel;
  analogTravel?: { min: number; max: number; fromStep(n: number): number };
  continuousRt?: boolean;
  rtFixed?: boolean;
  sameRt?: boolean;
}

describe('the switch page can save both ends of every slider', () => {
  it.concurrent.each([...DEMO_KINDS])(
    '%s',
    async (kind) => {
      const driver = await connectDemo(kind);
      if (!driver?.getCapabilities().actuation.write) return;
      const host = driver as unknown as Host;
      const own = host.analogTravel && { ...host.analogTravel, rtMin: 1, rtMax: 39 };
      const scale = own ??
        (host.travelMm && travelScale(host.travelMm)) ?? {
          ...{ min: 1, max: 255, rtMin: 1, rtMax: 128 },
          fromStep: (n: number) => n,
        };
      const { min, max, rtMin, rtMax } = scale;
      const half = Math.round((min + max) / 2);
      const drawn = new Set(driver.getLayout().keys.map((k) => k.slot));
      const wrong: string[] = [];
      // Actuation point, then the two Rapid Trigger distances in steps of the slider; 0 is off.
      for (const [point, down, up] of [
        [min, 0, 0],
        [max, 0, 0],
        [half, rtMin, rtMin],
        [max, rtMax, rtMax],
        [min + 1, rtMin + 1, rtMax],
        [half, 0, 0],
      ] as const)
        for (const continuous of host.continuousRt && down ? [true, false] : [false]) {
          const now = await host.getActuations();
          const next = now.map((v, slot) => {
            if (!drawn.has(slot) || v.locked) return v;
            const keep = !down && host.rtFixed;
            const rtDown = keep ? v.rtDown : down && scale.fromStep(down);
            const rtUp = keep ? v.rtUp : host.sameRt ? rtDown : up && scale.fromStep(up);
            return { ...v, actuationPoint: scale.fromStep(point), rtDown, rtUp, continuous };
          });
          try {
            await host.setActuations(
              Object.fromEntries(
                next.flatMap((v, slot) => (diffValues(v, now[slot]).length ? [[slot, v]] : [])),
              ),
            );
            const off = diffValues(next, await host.getActuations());
            if (off.length)
              wrong.push(`${point}/${down}/${up}: ${JSON.stringify(off.slice(0, 2))}`);
          } catch (error) {
            wrong.push(`${point}/${down}/${up}: ${String(error)}`);
          }
        }
      expect(wrong).toEqual([]);
    },
    60_000,
  );
});
