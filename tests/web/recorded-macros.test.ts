import { describe, expect, it } from 'vitest';
import { fitMacro, validateMacro } from '@openkey/core';
import type { MacroEvent } from '@openkey/core';
import { DEMO_KINDS } from '../../apps/web/src/state/demo-kinds.js';
import { connectDemo } from './demo-driver.js';

const key = (usage: number, down: boolean): MacroEvent => ({ type: 'key', usage, down });
const wait = (ms: number): MacroEvent => ({ type: 'delay', ms });
const click = (down: boolean): MacroEvent => ({ type: 'mouse', button: 'left', down });

/** Two keys rolled over each other, as people type, a capital letter and a click. */
const TYPED = [
  key(4, true),
  wait(63),
  key(5, true),
  wait(40),
  key(4, false),
  wait(50),
  key(5, false),
];
const CAPITAL = [key(0xe1, true), wait(90), key(4, true), wait(63), key(4, false), wait(30)];
CAPITAL.push(key(0xe1, false));
const CLICK = [click(true), wait(60), click(false)];

describe('a recorded macro can be saved as the macro page sends it', () => {
  it.concurrent.each([...DEMO_KINDS])(
    '%s',
    async (kind) => {
      const driver = await connectDemo(kind);
      const support = driver?.getCapabilities().macros;
      if (!driver || !support?.write) return;
      const limits = driver.getMacroLimits();
      let index = 0;
      while (limits.unreadableSlots?.includes(index)) index++;
      const waits = (events: readonly MacroEvent[] = []) =>
        events.filter((e) => e.type !== 'delay' || e.ms > 0);
      for (const events of [
        TYPED,
        ...(limits.tapsOnly ? [] : [CAPITAL]),
        ...(limits.keysOnly ? [] : [CLICK]),
      ]) {
        expect(validateMacro({ index, events }, limits)).toEqual([]);
        const macro = fitMacro({ index, events }, limits);
        const others = support.read === 'none' ? [] : await driver.getMacros();
        await driver.setMacros([...others.filter((m) => m.index !== index), macro]);
        if (support.read !== 'device') continue;
        const back = (await driver.getMacros()).find((m) => m.index === index);
        expect(waits(back?.events)).toEqual(waits(macro.events));
      }
    },
    60_000,
  );
});
