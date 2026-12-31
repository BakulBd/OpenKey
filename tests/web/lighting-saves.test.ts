import { describe, expect, it } from 'vitest';
import { usedRgbFields } from '@openkey/core';
import type { RgbConfig } from '@openkey/core';
import { via } from '@openkey/protocols';
import { DEMO_KINDS } from '../../apps/web/src/state/demo-kinds.js';
import { connectDemo } from './demo-driver.js';

const ORANGE = { r: 255, g: 96, b: 12 };
const DARK = { r: 18, g: 200, b: 77 };

describe('every lighting effect can be saved with what its controls allow', () => {
  it.concurrent.each([...DEMO_KINDS])(
    '%s',
    async (kind) => {
      const driver = await connectDemo(kind);
      const support = driver?.getCapabilities().rgb;
      if (!driver || !support?.write) return;
      const catalog = driver.getRgbEffects();
      const { brightness, speed } = catalog;
      const wrong: string[] = [];
      // The page keeps the settings of the effect before, such as a direction the next one lacks.
      let draft: RgbConfig = await driver.getRgbConfig();
      for (const { id, name, controls, palette = catalog.palette } of catalog.effects) {
        const colors = palette ? [palette[0]!, palette.at(-1)!] : [ORANGE, DARK];
        const directions = controls.direction.length ? controls.direction : [draft.direction];
        const looks: Partial<RgbConfig>[] = [
          { brightness: brightness.max, speed: speed.max, color: colors[0]!, colorful: false },
          { brightness: brightness.min, speed: speed.min, color: colors[1]!, colorful: false },
          ...(controls.colorful ? [{ colorful: true, brightness: brightness.max }] : []),
          ...directions.map((direction) => ({ direction })),
        ];
        draft = { ...draft, effect: id, direction: directions[0]!, color: colors[0]! };
        for (const look of looks) {
          draft = { ...draft, ...look, ...(controls.color2 ? { color2: colors[1]! } : {}) };
          try {
            await driver.setRgbConfig(draft);
            if (support.read !== 'device') continue;
            expect(usedRgbFields(await driver.getRgbConfig(), catalog)).toEqual(
              usedRgbFields(draft, catalog),
            );
          } catch (error) {
            wrong.push(`${name}: ${error instanceof Error ? error.message : String(error)}`);
          }
        }
      }
      expect(wrong).toEqual([]);
    },
    60_000,
  );

  it('compares QMK colours the way the keyboard rounds them', () => {
    for (let r = 0; r < 256; r += 15)
      for (let g = 0; g < 256; g += 17)
        for (let b = 0; b < 256; b += 5) {
          const readBack = via.hsToRgb(...via.rgbToHs({ r, g, b }));
          expect(via.storedColor(readBack)).toEqual(via.storedColor({ r, g, b }));
        }
  });
});
