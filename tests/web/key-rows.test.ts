import { describe, expect, it } from 'vitest';
import type { KeyboardLayout, PhysicalKey } from '@openkey/core';
import ak820 from '../../packages/devices/src/layouts/ak820-max.json' with { type: 'json' };
import { keyRows } from '../../apps/web/src/components/key-rows.js';

const key = (id: string, x: number, y: number): PhysicalKey => ({
  ...{ id, label: id, slot: 0, light: null, usage: 0 },
  ...{ x, y, w: 1, h: 1 },
});
const ids = (rows: PhysicalKey[][]) => rows.map((r) => r.map((k) => k.id).join(''));

describe('key rows for assistive technology', () => {
  it('reads the AK820 as six rows, each from left to right, with every key once', () => {
    const { keys } = ak820 as KeyboardLayout;
    const rows = keyRows(keys);
    expect(rows).toHaveLength(6);
    expect(rows[0]![0]!.label).toBe('Esc');
    expect(
      rows
        .flat()
        .map((k) => k.id)
        .sort(),
    ).toEqual(keys.map((k) => k.id).sort());
    for (const r of rows)
      expect(r.map((k) => k.x)).toEqual(r.map((k) => k.x).sort((a, b) => a - b));
  });

  it('keeps column-staggered keys in one row and does not depend on the given order', () => {
    const keys = [key('d', 1, 1.1), key('b', 1, 0), key('c', 0, 1.35), key('a', 0, 0.25)];
    expect(ids(keyRows(keys))).toEqual(['ab', 'cd']);
  });

  it('has no rows without keys', () => {
    expect(keyRows([])).toEqual([]);
  });
});
