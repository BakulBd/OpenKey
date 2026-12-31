import { describe, expect, it } from 'vitest';
import { actionsEqual, keycodeCatalog } from '@openkey/core';
import type { KeyAction } from '@openkey/core';
import { DEMO_KINDS } from '../../apps/web/src/state/demo-kinds.js';
import { connectDemo } from './demo-driver.js';

/**
 * Everything the key picker offers has to be storable. The picker shows what `getKeyActionKinds` and
 * `canAssign` allow, so each demo keyboard is given all of it, many keys per write, and is read back.
 */
describe('the key picker offers only what a keyboard can store', () => {
  it.concurrent.each([...DEMO_KINDS])(
    '%s',
    async (kind) => {
      const driver = await connectDemo(kind);
      if (!driver) return;
      const support = driver.getCapabilities().keymap;
      if (!support.write) return;
      const keys = driver.getLayout().keys.filter((k) => k.slot >= 0);
      const typed = keys.filter((k) => (k.usage ?? 0) >= 4 && (k.usage ?? 0) <= 0x1d);
      // The keys of a macro pad have no letters.
      const letters = keys.some((k) => k.usage) ? typed : keys;
      if (!letters.length) return;
      const layers = driver.getLayerIds();
      const wrong: string[] = [];
      for (const layer of layers.slice(0, 2)) {
        const kinds = driver.getKeyActionKinds(layer);
        const free = letters.filter((k) => layer !== 'fn' || !k.fnLocked);
        const slots = [...new Set(free.map((k) => k.slot))];
        const offered: KeyAction[] = [
          ...keycodeCatalog().map((e) => e.action),
          ...driver
            .getSpecialActions(layer)
            .map((s) => ({ kind: 'special' as const, code: s.code, label: s.label })),
        ].filter(
          (a) =>
            kinds.includes(a.kind) &&
            (a.kind !== 'layer' || a.layer < layers.length) &&
            slots.every((slot) => driver.canAssign(a, layer, slot)),
        );
        expect(offered.length).toBeGreaterThan(0);
        for (let at = 0; at < offered.length; at += slots.length) {
          const part = offered.slice(at, at + slots.length);
          const before = await driver.getKeymap(layer);
          const next = { ...before.slots };
          part.forEach((a, i) => (next[slots[i]!] = a));
          await driver.setKeymap({ ...before, slots: next });
          if (support.read !== 'device') continue;
          const after = await driver.getKeymap(layer);
          part.forEach((a, i) => {
            const got = after.slots[slots[i]!] ?? { kind: 'default' };
            if (got.kind !== 'default' && !actionsEqual(got, a))
              wrong.push(`${JSON.stringify(a)} came back as ${JSON.stringify(got)}`);
          });
        }
      }
      expect(wrong).toEqual([]);
    },
    60_000,
  );
});
