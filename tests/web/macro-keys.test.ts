import { describe, expect, it } from 'vitest';
import { comparableKeys } from '@openkey/core';
import type { KeyAction } from '@openkey/core';
import { DEMO_KINDS } from '../../apps/web/src/state/demo-kinds.js';
import { connectDemo } from './demo-driver.js';

/**
 * A macro chosen in the key picker has to be the same after a write and a read. The picker sends
 * repeat 0 unless the macro plays a number of times; keyboards report that as 0 or 1.
 */
describe('a macro on a key reads back as it was chosen', () => {
  it.concurrent.each([...DEMO_KINDS])(
    '%s',
    async (kind) => {
      const driver = await connectDemo(kind);
      if (!driver) return;
      const support = driver.getCapabilities().keymap;
      if (!support.write || support.read !== 'device') return;
      if (!driver.getKeyActionKinds('base').includes('macro')) return;
      // Some keyboards keep the count in the macro, so it has to exist.
      if (driver.getCapabilities().macros.write) {
        const events = [
          { type: 'key' as const, usage: 4, down: true },
          { type: 'delay' as const, ms: 20 },
          { type: 'key' as const, usage: 4, down: false },
        ];
        await driver.setMacros([{ index: 0, events }]);
      }
      for (const mode of driver.getMacroPlayModes()) {
        const action: KeyAction = {
          kind: 'macro',
          index: 0,
          mode,
          repeat: mode === 'repeat' ? 2 : 0,
        };
        const key = driver
          .getLayout()
          .keys.find((k) => k.slot >= 0 && driver.canAssign(action, 'base', k.slot));
        if (!key) continue;
        const before = await driver.getKeymap('base');
        const next = { ...before, slots: { ...before.slots, [key.slot]: action } };
        await driver.setKeymap(next);
        const after = await driver.getKeymap('base');
        expect(comparableKeys(after.slots)[key.slot]).toEqual(
          comparableKeys({ [key.slot]: action })[key.slot],
        );
      }
    },
    60_000,
  );
});
