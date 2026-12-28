import { describe, expect, it } from 'vitest';
import { MemoryStateStore, withGaps } from '@openkey/core';
import type { Macro, MacroEvent } from '@openkey/core';
import {
  connectKeyboard,
  createDefaultRegistry,
  drunkDeer,
  nuPhyU1,
  royuan,
} from '@openkey/protocols';
import { noSleep } from '../helpers.js';

const down = (usage: number): MacroEvent => ({ type: 'key', usage, down: true });
const up = (usage: number): MacroEvent => ({ type: 'key', usage, down: false });
const wait = (ms: number): MacroEvent => ({ type: 'delay', ms });

describe('withGaps', () => {
  it('leaves one wait after each key', () => {
    const m: Macro = {
      index: 0,
      name: 'Hi',
      events: [down(4), up(4), wait(20), wait(30), down(5), up(5)],
    };
    expect(withGaps(m, 10)).toEqual({
      index: 0,
      name: 'Hi',
      events: [down(4), wait(10), up(4), wait(50), down(5), wait(10), up(5), wait(10)],
    });
    expect(withGaps(withGaps(m, 10), 10)).toEqual(withGaps(m, 10));
    expect(withGaps(m)).toBe(m);
  });

  it.each([
    ['DrunkDeer', async () => new drunkDeer.DrunkDeerSimulator().device],
    ['NuPhy U1', async () => new nuPhyU1.NuPhyU1Simulator().device],
    // Epomaker RT100: a board of ROYUAN's app whose macros OpenKey can read back.
    ['ROYUAN', async () => royuan.RoyuanSimulator.of((await royuan.loadRoyuanBoard(1379))!).device],
  ])('says what a %s keyboard keeps of a macro without a last wait', async (_name, device) => {
    const { driver } = await connectKeyboard((await device()).group(), {
      registry: createDefaultRegistry(),
      level: 'handshake',
      consent: ['royuan'],
      store: new MemoryStateStore(),
      cmdDelayMs: 0,
      sleep: noSleep,
    });
    const m: Macro = { index: 0, events: [down(4), wait(50), up(4)] };
    const { gapMs } = driver.getMacroLimits();
    expect(gapMs).toBe(10);
    await driver.setMacros([m]);
    expect((await driver.getMacros())[0]).toMatchObject(withGaps(m, gapMs));
    await driver.disconnect();
  });
});
