import { describe, expect, it } from 'vitest';
import { fitKeys, keyBounds, turnKey } from '@openkey/core';
import type { PhysicalKey } from '@openkey/core';
import { VIA_PROFILES } from '@openkey/devices/catalog';
import { via } from '@openkey/protocols';
import { buildBoard } from '../../packages/protocols/src/families/via/board-layouts.js';

const key = (x: number, y: number, w = 1, h = 1): PhysicalKey => ({
  id: `${x},${y}`,
  label: '',
  slot: 0,
  light: null,
  usage: 0,
  x,
  y,
  w,
  h,
});

/** Distance between two key centres. */
const gap = (a: PhysicalKey, b: PhysicalKey) =>
  Math.hypot(a.x + a.w / 2 - b.x - b.w / 2, a.y + a.h / 2 - b.y - b.h / 2);

describe('angled key geometry', () => {
  it('turns clockwise about a point and keeps the size', () => {
    // The centre (0.5, 0.5) goes a quarter turn about the origin to (-0.5, 0.5).
    expect(turnKey(key(0, 0), 90, 0, 0)).toMatchObject({ x: -1, y: 0, w: 1, h: 1, angle: 90 });
    const upright = key(3, 2);
    expect(turnKey(upright, 0, 0, 0)).toBe(upright);
  });

  it('keeps neighbours one unit apart when a cluster turns together', () => {
    const [a, b] = [key(5, 1), key(6, 1)].map((k) => turnKey(k, 12, 4, 4));
    expect(gap(a!, b!)).toBeCloseTo(1, 3);
  });

  it('measures the space a turned key covers', () => {
    const b = keyBounds({ ...key(0, 0, 2, 1), angle: 90 });
    expect([b.left, b.top, b.right, b.bottom].map((v) => Math.round(v * 1e6) / 1e6)).toEqual([
      0.5, -0.5, 1.5, 1.5,
    ]);
  });

  it('moves a board to 0,0 without clipping its angled corners', () => {
    const fitted = fitKeys([turnKey(key(1, 1), 30, 0, 0), key(4, 4)]);
    const boxes = fitted.keys.map(keyBounds);
    expect(Math.min(...boxes.map((b) => b.left))).toBeCloseTo(0);
    expect(Math.min(...boxes.map((b) => b.top))).toBeCloseTo(0);
    expect(Math.max(...boxes.map((b) => b.right))).toBeCloseTo(fitted.width);
    expect(Math.max(...boxes.map((b) => b.bottom))).toBeCloseTo(fitted.height);
    expect(fitKeys([])).toEqual({ keys: [], width: 1, height: 1 });
  });
});

describe('angled keys in definition files', () => {
  it('reads the same turn from VIA, compiled VIA and QMK files', () => {
    const base = { name: 'Alice', vendorId: '0x1', productId: '0x2', matrix: { rows: 1, cols: 3 } };
    const turned = { r: 10, rx: 2, ry: 1 };
    const files = [
      { ...base, layouts: { keymap: [['0,0'], [turned, '0,1', '0,2']] } },
      {
        ...base,
        layouts: {
          keys: [
            { row: 0, col: 0, x: 0, y: 0, w: 1, h: 1 },
            { row: 0, col: 1, x: 2, y: 1, w: 1, h: 1, ...turned },
            { row: 0, col: 2, x: 3, y: 1, w: 1, h: 1, ...turned },
          ],
        },
      },
      {
        keyboard_name: 'Alice',
        layouts: {
          LAYOUT: {
            layout: [
              { matrix: [0, 0], x: 0, y: 0 },
              { matrix: [0, 1], x: 2, y: 1, ...turned },
              { matrix: [0, 2], x: 3, y: 1, ...turned },
            ],
          },
        },
      },
    ];
    const layouts = files.map((f) => via.parseDefinition(JSON.stringify(f)).layout);
    for (const layout of layouts) {
      expect(layout.keys.map((k) => k.angle ?? 0)).toEqual([0, 10, 10]);
      expect(gap(layout.keys[1]!, layout.keys[2]!)).toBeCloseTo(1, 3);
      expect(layout.keys.map(({ x, y }) => [x, y])).toEqual(
        layouts[0]!.keys.map(({ x, y }) => [x, y]),
      );
    }
  });
});

describe('built-in board drawings', () => {
  it('keeps every key inside its board, for angled boards as well', () => {
    // Collected first: one `expect` for every edge of every key takes seconds on a busy machine.
    const outside: string[] = [];
    const angled = VIA_PROFILES.filter((p) => {
      const { layout } = buildBoard(p).definition;
      for (const k of layout.keys) {
        const { left, top, right, bottom } = keyBounds(k);
        const inside = left > -0.01 && top > -0.01;
        if (!inside || !(right < layout.width + 0.01) || !(bottom < layout.height + 0.01))
          outside.push(`${p.name} ${k.id}: ${[left, top, right, bottom].join(' ')}`);
      }
      return layout.keys.some((k) => k.angle);
    });
    expect(outside).toEqual([]);
    expect(angled).toHaveLength(23);
  });
});
