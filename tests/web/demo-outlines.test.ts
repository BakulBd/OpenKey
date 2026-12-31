import { readFileSync } from 'node:fs';
import { describe, expect, it } from 'vitest';
import { demoIds, demoOutlines, layoutOf } from '../../tools/demo-outlines/src/outlines.js';
import type { Outlines } from '../../tools/demo-outlines/src/outlines.js';

const FILE = 'apps/web/src/features/connect/demo-outlines.json';
const stored = JSON.parse(readFileSync(FILE, 'utf8')) as Outlines;

describe('demo keyboard drawings', () => {
  it('match the layouts the drivers report (run `pnpm demo:outlines`)', async () => {
    expect(await demoOutlines()).toEqual(stored);
  });

  it('exist for every demo keyboard; only the mice have none', () => {
    const missing = demoIds().filter((id) => !(id in stored.demos));
    expect(missing).toHaveLength(2);
    for (const id of missing) expect(id).toMatch(/^aj1/);
  });

  it('name every key: no raw usage numbers, no escaped backslashes', async () => {
    // The lamp array simulator has a lamp with a deliberately unknown usage.
    const ids = demoIds().filter((id) => id !== 'lamparray');
    const layouts = await Promise.all(ids.map(layoutOf));
    const odd = layouts.flatMap((l, i) =>
      (l?.keys ?? []).filter((k) => /^0x|\\\\/.test(k.label)).map((k) => `${ids[i]}: ${k.label}`),
    );
    expect(odd).toEqual([]);
  });

  it('has a body and at least four keys or light zones for each board', () => {
    for (const [w, h, keys] of stored.shapes) {
      expect(w).toBeGreaterThan(0);
      expect(h).toBeGreaterThan(0);
      expect(keys.match(/z/g)!.length).toBeGreaterThanOrEqual(4);
    }
  });
});
