import { describe, expect, it } from 'vitest';
import { MemoryStateStore, fitMacro, validateMacro, withGaps } from '@openkey/core';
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

describe('a keyboard whose macros only tap keys', () => {
  const limits = {
    slots: 1,
    storageBytes: 0,
    minDelayMs: 0,
    maxDelayMs: 100,
    tapsOnly: true,
    keysOnly: true,
  };
  const problems = (events: MacroEvent[]) => validateMacro({ index: 0, events }, limits);

  it('keeps the time from one key to the next', () => {
    const events = [
      down(4),
      wait(30),
      down(5),
      wait(20),
      up(4),
      wait(10),
      up(5),
      wait(90),
      down(6),
    ];
    expect(fitMacro({ index: 0, events: [...events, wait(5), up(6), wait(9)] }, limits)).toEqual({
      index: 0,
      events: [down(4), up(4), wait(30), down(5), up(5), wait(100), down(6), up(6)],
    });
  });

  it('says what it cannot hold', () => {
    expect(problems([down(4), wait(5), up(4)])).toEqual([]);
    expect(problems([down(0xe1), up(0xe1), down(4), up(4)])).toEqual([]);
    expect(problems([down(0xe1), down(4), up(4), up(0xe1)])).toEqual([
      'this keyboard cannot hold Ctrl, Shift, Alt or Win in a macro',
    ]);
    const click = (pressed: boolean) => ({ type: 'mouse', button: 'left', down: pressed }) as const;
    expect(problems([click(true), click(false)])).toEqual([
      'this keyboard only plays keys in a macro',
    ]);
  });
});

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
