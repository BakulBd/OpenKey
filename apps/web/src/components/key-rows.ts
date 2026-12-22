import type { PhysicalKey } from '@openkey/core';

/**
 * The keys in reading order, one list per physical row, for assistive technology. Keys belong to the
 * same row while their tops are at most half a key apart, which keeps column-staggered boards together.
 */
export function keyRows(keys: readonly PhysicalKey[]): PhysicalKey[][] {
  const rows: PhysicalKey[][] = [];
  let top = -Infinity;
  for (const k of [...keys].sort((a, b) => a.y - b.y)) {
    if (k.y - top > 0.5) {
      rows.push([]);
      top = k.y;
    }
    rows.at(-1)!.push(k);
  }
  for (const row of rows) row.sort((a, b) => a.x - b.x);
  return rows;
}
