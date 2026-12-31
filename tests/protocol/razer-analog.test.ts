import { describe, expect, it } from 'vitest';
import {
  Evidence,
  MemoryStateStore,
  ReadbackMismatchError,
  SafetyBlockedError,
  SafetyLevel,
  guardWrites,
  travelScale,
} from '@openkey/core';
import { ProtocolRegistry, connectKeyboard } from '@openkey/protocols';
import {
  HuntsmanDriver,
  RazerDriver,
  RazerSimulator,
  Switch,
  razerProtocol,
} from '../../packages/protocols/src/families/razer/index.js';
import { noSleep } from '../helpers.js';

const MODELS = [
  [0x02a6, 104, 1],
  [0x02cf, 104, 1],
  [0x02a7, 84, 1],
  [0x02d0, 84, 2.5],
  [0x02b0, 61, 1],
] as const;

const { fromStep } = travelScale({ full: 4, min: 0.1, max: 4, step: 0.1 });
const point = (mm10: number, down = 0, up = down) => ({
  actuationPoint: fromStep(mm10),
  rtDown: fromStep(down),
  rtUp: fromStep(up),
  continuous: false,
});
const A = 31;
const D = 33;

async function open(productId = 0x02d0) {
  const sim = new RazerSimulator({ vendorId: 0x1532, productId, productName: 'Razer' });
  const { driver } = await connectKeyboard(sim.device.group(), {
    registry: new ProtocolRegistry().register(razerProtocol),
    level: 'handshake',
    store: new MemoryStateStore(),
    sleep: noSleep,
  });
  sim.commands.length = 0;
  return { sim, driver: driver as HuntsmanDriver };
}
/** The argument bytes of the switch commands sent, by command. */
const sent = (sim: RazerSimulator, id: number) =>
  sim.commands.filter((c) => c[6] === 2 && c[7] === id).map((c) => [...c.slice(8, 8 + c[5]!)]);

describe('Razer Huntsman V3 Pro', () => {
  it.each(MODELS)(
    '%i: a real key picture, with a switch for every key but Fn',
    async (pid, n, rt) => {
      const { sim, driver } = await open(pid);
      expect(driver).toBeInstanceOf(HuntsmanDriver);
      const { keys } = driver.getLayout();
      expect(keys).toHaveLength(n);
      expect(keys.every((k) => k.slot > 0 && k.light !== null)).toBe(true);
      expect(new Set(keys.map((k) => k.slot)).size).toBe(n);
      expect(new Set(keys.map((k) => k.light)).size).toBe(n);
      expect(keys.find((k) => k.usage === 4)!.slot).toBe(A);
      expect(driver.travelMm.rtMax).toBe(rt);

      const values = await driver.getActuations();
      for (const k of keys) {
        if (k.label === 'Fn') expect(values[k.slot]!.locked).toBe(true);
        else expect(values[k.slot]!.actuationPoint).toBe(fromStep(12));
      }
      // Reading never writes.
      expect(new Set(sim.commands.map((c) => c[7]))).toEqual(new Set([Switch.READ]));
    },
  );

  it('has the lights where the full-size board has them', async () => {
    const { driver } = await open(0x02a6);
    const cell = (usage: number) => driver.getLayout().keys.find((k) => k.usage === usage)!.light!;
    const at = (row: number, col: number) => row * 22 + col;
    expect(cell(0x29)).toBe(at(0, 1));
    expect(cell(0x04)).toBe(at(3, 2));
    expect(cell(0x28)).toBe(at(3, 14));
    expect(cell(0x2c)).toBe(at(5, 7));
    expect(cell(0x62)).toBe(at(5, 19));
    expect(cell(0x58)).toBe(at(4, 21));
  });

  it('starts the Mini’s lights at the number row, with Esc in the corner', async () => {
    const { driver } = await open(0x02b0);
    const { keys } = driver.getLayout();
    expect(keys.find((k) => k.usage === 0x29)).toMatchObject({ slot: 110, light: 1, x: 0, y: 0 });
    expect(keys.find((k) => k.usage === 0x04)!.light).toBe(2 * 15 + 2);
    expect(keys.find((k) => k.label === 'Fn')).toMatchObject({ slot: 59, usage: 0 });
  });

  it('gives lights without a key the colour of the key beside them', async () => {
    const { sim, driver } = await open(0x02a6);
    const pause = driver.getLayout().keys.find((k) => k.usage === 0x48)!.light!;
    await driver.setPerKeyRgb({ [pause]: { r: 9, g: 8, b: 7 } });
    const top = sim.frame.get(0)!;
    expect(top).toHaveLength(22 * 3);
    // Pause is at column 17; the media keys to its right have no key number.
    for (const col of [17, 18, 21]) expect(top.slice(col * 3, col * 3 + 3)).toEqual([9, 8, 7]);
    expect(top.slice(48, 51)).toEqual([0, 0, 0]);
    expect((await driver.getPerKeyRgb())[pause]).toEqual({ r: 9, g: 8, b: 7 });
  });

  it('changes only the two depths of a key and reads them back', async () => {
    const { sim, driver } = await open();
    // A key that types something else keeps it.
    sim.keys.set(A, [0, A, 0, 76, 70, 0xab, 3, 1, 2, 3]);
    await driver.setActuations({ [A]: point(20) });
    expect(sim.commands.map((c) => c[7])).toEqual([Switch.READ, Switch.WRITE, Switch.READ]);
    expect(sim.commands.every((c) => c[1] === 0x1f && c[5] === 80)).toBe(true);
    expect(sim.keys.get(A)).toEqual([0, A, 0, 128, 122, 0xab, 3, 1, 2, 3]);
    expect((await driver.getActuations())[A]).toEqual(point(20));

    await driver.setActuations({ [A]: point(12) });
    expect(sim.keys.get(A)!.slice(3, 5)).toEqual([76, 70]);
    await driver.setActuations({ [A]: point(1) });
    expect(sim.keys.get(A)!.slice(3, 5)).toEqual([7, 1]);
    await driver.setActuations({ [A]: point(40) });
    expect(sim.keys.get(A)!.slice(3, 5)).toEqual([255, 249]);
  });

  it('shows every step of the slider as it was set', async () => {
    const { driver } = await open();
    for (let n = 1; n <= 40; n++) {
      await driver.setActuations({ [A]: point(n) });
      expect((await driver.getActuations())[A]).toEqual(point(n));
    }
  });

  it('sends Rapid Trigger for the whole keyboard: the main switch first, release before press', async () => {
    const { sim, driver } = await open();
    await driver.setActuations({ [A]: point(12, 1, 2) });
    const packets = sent(sim, Switch.RAPID);
    expect(packets.length).toBeGreaterThan(5);
    expect(packets.every((p) => p[0] === 0 && p[1] === 0 && p.length <= 80)).toBe(true);
    expect(packets[0]!.slice(2, 8)).toEqual([0xff, 1, 0, 0, 0, 0]);
    // 0.2 mm = 3276 for release, 0.1 mm = 1638 for press.
    expect(sim.rapid.get(A)).toEqual([1, 12, 204, 6, 102]);
    expect(sim.rapid.get(D)).toEqual([0, 0, 0, 0, 0]);
    // Every key but Fn and the six with a fixed depth, plus the main switch.
    expect(sim.rapid.size).toBe(84 - 1 - 6 + 1);
    expect((await driver.getActuations())[A]).toEqual(point(12, 1, 2));

    await driver.setActuations({ [D]: point(12, 3) });
    expect(sim.rapid.get(A)![0]).toBe(1);
    await driver.setActuations({ [A]: point(12) });
    expect(sim.rapid.get(255)![0]).toBe(1);
    await driver.setActuations({ [D]: point(12) });
    expect(sim.rapid.get(255)![0]).toBe(0);
    expect(sim.rapid.get(D)![0]).toBe(0);
  });

  it('sends every key again after a change that was cut off', async () => {
    const { sim, driver } = await open();
    const esc = 110;
    sim.rapidPackets = 1;
    await expect(driver.setActuations({ [esc]: point(12, 1) })).rejects.toThrow('refused');
    sim.rapidPackets = Infinity;
    expect(sim.rapid.get(255)![0]).toBe(1);
    // Back to off: OpenKey never recorded it as on, but the keyboard may have it.
    await driver.setActuations({ [esc]: point(12) });
    expect(sim.rapid.get(255)![0]).toBe(0);
    expect(sim.rapid.get(esc)![0]).toBe(0);
  });

  it('sends nothing for Rapid Trigger when only a depth changes', async () => {
    const { sim, driver } = await open();
    await driver.setActuations({ [A]: point(20) });
    expect(sent(sim, Switch.RAPID)).toEqual([]);
  });

  it('forgets Rapid Trigger and the pair when the keyboard is unplugged', async () => {
    const { driver } = await open();
    await driver.setActuations({ [A]: point(12, 1) });
    await driver.setSocdPair(4, 7, 'last-input');
    await driver.disconnect();
    await driver.connect();
    expect((await driver.getActuations())[A]).toEqual(point(12));
    expect(await driver.getSocdPairs()).toEqual([]);
  });

  it('sets and removes one Snap Tap pair', async () => {
    const { sim, driver } = await open();
    await driver.setSocdPair(4, 7, 'last-input');
    expect(sim.pair).toEqual([1, A, D]);
    expect(await driver.getSocdPairs()).toEqual([{ a: 4, b: 7, mode: 'last-input' }]);
    await driver.setSocdPair(4, 7, 'off');
    expect(sim.pair).toEqual([0, 0, 0]);
    expect(await driver.getSocdPairs()).toEqual([]);
    await expect(driver.setSocdPair(4, 4, 'last-input')).rejects.toThrow('two different keys');
    await expect(driver.setSocdPair(4, 0x65ff, 'last-input')).rejects.toThrow('two different keys');
  });

  it('locks the keys the TKL 8KHz keeps at 2.0 mm, and names keys that refuse a depth', async () => {
    const { sim, driver } = await open();
    const home = driver.getLayout().keys.find((k) => k.usage === 0x4a)!.slot;
    expect((await driver.getActuations())[home]!.locked).toBe(true);
    await expect(driver.setActuations({ [home]: point(20) })).rejects.toThrow('no switch setting');
    expect(sent(sim, Switch.WRITE)).toEqual([]);

    sim.fixed = [A];
    const change = driver.setActuations({ [A]: point(20), [D]: point(20) });
    await expect(change).rejects.toThrow(ReadbackMismatchError);
    await expect(change).rejects.toThrow('for: A.');
    expect(sim.keys.get(D)![3]).toBe(128);
  });

  it('checks every value before it sends the first one', async () => {
    const { sim, driver } = await open(0x02a6);
    for (const bad of [point(0), point(12, 11), { ...point(12, 1), rtUp: 0 }])
      await expect(driver.setActuations({ [D]: point(20), [A]: bad })).rejects.toThrow();
    await expect(driver.setActuations({ 14: point(20) })).rejects.toThrow('no switch setting');
    await expect(driver.setActuations({ 59: point(20) })).rejects.toThrow('no switch setting');
    expect(sim.commands).toEqual([]);
  });

  it('keeps a key locked when the keyboard refuses it, and refuses an answer for another key', async () => {
    const { sim, driver } = await open();
    sim.keys.delete(A);
    sim.keys.set(D, [0, A, 0, 76, 70, 2, 2, 0, 7]);
    const values = await driver.getActuations();
    expect(values[A]!.locked).toBe(true);
    expect(values[D]!.locked).toBe(true);
    expect(values[2]!.locked).toBeUndefined();
    await expect(driver.setActuations({ [D]: point(20) })).rejects.toThrow('Unexpected answer');
    sim.keys.clear();
    await expect(driver.getActuations()).rejects.toThrow();
  });

  it('is offered as an experiment that lasts until the keyboard is unplugged', async () => {
    const { sim, driver } = await open();
    const caps = driver.getCapabilities();
    for (const f of ['actuation', 'rapidTrigger', 'socd'] as const)
      expect(caps[f]).toMatchObject({
        confidence: Evidence.INFERRED,
        safety: SafetyLevel.SAFE_VOLATILE,
      });
    expect([caps.actuation.read, caps.rapidTrigger.read, caps.socd.read]).toEqual([
      'device',
      'mirror',
      'mirror',
    ]);
    const guarded = guardWrites(driver, () => ({ simulated: false, experimentalEnabled: false }));
    await expect(guarded.setActuations({ [A]: point(20) })).rejects.toThrow(SafetyBlockedError);
    await expect(guarded.setSocdPair(4, 7, 'last-input')).rejects.toThrow(SafetyBlockedError);
    expect(sim.commands).toEqual([]);
  });

  it('leaves other Razer keyboards as they were', async () => {
    const { driver } = await open(0x026c);
    expect(driver).toBeInstanceOf(RazerDriver);
    expect(driver).not.toBeInstanceOf(HuntsmanDriver);
    expect(driver.getLayout().keys).toHaveLength(6 * 22);
  });
});
