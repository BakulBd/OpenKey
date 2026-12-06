import { describe, expect, it } from 'vitest';
import { PER_KEY_PATTERNS, generatePerKeyPattern, hsvToRgb } from '@openkey/core';
import { getLayout } from '@openkey/devices';

describe('Per-key RGB pattern generator', () => {
  const cool68 = getLayout('dareu-cool68')!;
  const rkC60 = getLayout('rk-c60')!;

  it('converts HSV boundary hues accurately', () => {
    expect(hsvToRgb(0, 1, 1)).toEqual({ r: 255, g: 0, b: 0 });
    expect(hsvToRgb(120, 1, 1)).toEqual({ r: 0, g: 255, b: 0 });
    expect(hsvToRgb(240, 1, 1)).toEqual({ r: 0, g: 0, b: 255 });
    expect(hsvToRgb(360, 1, 1)).toEqual({ r: 255, g: 0, b: 0 });
    expect(hsvToRgb(0, 0, 0.5)).toEqual({ r: 128, g: 128, b: 128 });
  });

  it('populates every illuminated key with valid 0–255 RGB values for every preset', () => {
    const primary = { r: 79, g: 124, b: 255 };
    const secondary = { r: 255, g: 59, b: 129 };
    for (const layout of [cool68, rkC60]) {
      const expectedLights = layout.keys.map((k) => k.light).filter((l): l is number => l !== null);
      for (const pattern of PER_KEY_PATTERNS) {
        const result = generatePerKeyPattern(layout, pattern, primary, secondary);
        expect(Object.keys(result).length, `${layout.id} ${pattern}`).toBe(expectedLights.length);
        for (const l of expectedLights) {
          const c = result[l]!;
          expect(c.r).toBeGreaterThanOrEqual(0);
          expect(c.r).toBeLessThanOrEqual(255);
          expect(c.g).toBeGreaterThanOrEqual(0);
          expect(c.g).toBeLessThanOrEqual(255);
          expect(c.b).toBeGreaterThanOrEqual(0);
          expect(c.b).toBeLessThanOrEqual(255);
        }
      }
    }
  });

  it('creates distinct colour variation across keys for rainbow wave, spiral, gradient, and radial', () => {
    const primary = { r: 0, g: 200, b: 255 };
    const secondary = { r: 255, g: 0, b: 128 };
    for (const pattern of ['rainbow-wave', 'rainbow-spiral', 'gradient', 'radial'] as const) {
      const result = generatePerKeyPattern(cool68, pattern, primary, secondary);
      const unique = new Set(Object.values(result).map((c) => `${c.r},${c.g},${c.b}`));
      expect(unique.size, pattern).toBeGreaterThan(10);
    }
  });

  it('highlights WASD, arrows, Esc, and Space in Gaming WASD mode', () => {
    const primary = { r: 0, g: 255, b: 128 };
    const secondary = { r: 16, g: 16, b: 32 };
    const result = generatePerKeyPattern(cool68, 'gaming-wasd', primary, secondary);
    const keyW = cool68.keys.find((k) => k.usage === 0x1a)!;
    const keyEsc = cool68.keys.find((k) => k.usage === 0x29)!;
    const keyQ = cool68.keys.find((k) => k.usage === 0x14)!;
    expect(result[keyW.light!]).toEqual(primary);
    expect(result[keyEsc.light!]).toEqual(primary);
    expect(result[keyQ.light!]).toEqual(secondary);
  });
});
