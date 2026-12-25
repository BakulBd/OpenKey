import { describe, expect, it } from 'vitest';
import { MemoryStateStore, ProtocolError, ReadbackMismatchError, travelScale } from '@openkey/core';
import type { KeyAction } from '@openkey/core';
import { connectKeyboard, createDefaultRegistry, drunkDeerClassic } from '@openkey/protocols';
import { noSleep } from '../helpers.js';

const {
  ALLOWED,
  CLASSIC_MODELS,
  CUSTOM_EFFECT,
  DrunkDeerClassicSimulator,
  drunkDeerClassicProtocol,
} = drunkDeerClassic;

async function open(sim = new DrunkDeerClassicSimulator(), store = new MemoryStateStore()) {
  const res = await connectKeyboard(sim.device.group(), {
    registry: createDefaultRegistry(),
    level: 'handshake',
    store,
    cmdDelayMs: 0,
    sleep: noSleep,
  });
  const driver = res.driver as drunkDeerClassic.DrunkDeerClassicDriver;
  const slot = (usage: number) => driver.getLayout().keys.find((k) => k.usage === usage)!.slot;
  const { fromStep } = travelScale(driver.travelMm);
  const dist = (mm: number) => fromStep(Math.round(mm / driver.travelMm.step));
  return { sim, store, driver, res, slot, dist };
}
const ULTRA = [11, 4, 4] as const;
const [A, B, D] = [0x04, 0x05, 0x07];

describe('DrunkDeer, first series', () => {
  it('names every model by its answer and gives each a clean key drawing', async () => {
    for (const [bytes, model] of Object.entries(CLASSIC_MODELS)) {
      const sim = new DrunkDeerClassicSimulator(
        bytes.split('.').map(Number) as [number, number, number],
        40,
      );
      const { driver, res } = await open(sim);
      expect(res.detection.selected?.protocolId).toBe('drunkdeer-classic');
      const info = await driver.getDeviceInfo();
      expect(info.model).toBe(`DrunkDeer ${model.name}`);
      expect(info.firmware.version).toBe('0.40');
      const { keys } = driver.getLayout();
      expect(new Set(keys.map((k) => k.slot)).size).toBe(keys.length);
      for (const [i, a] of keys.entries())
        for (const b of keys.slice(i + 1)) {
          // The ISO Enter key is as tall as two rows and narrower at the bottom.
          const overlap =
            a.x < b.x + b.w - 0.01 &&
            b.x < a.x + a.w - 0.01 &&
            a.y < b.y + b.h - 0.01 &&
            b.y < a.y + a.h - 0.01;
          expect(overlap, `${model.name}: ${a.label} and ${b.label}`).toBe(false);
        }
      await driver.disconnect();
    }
  });

  it('asks a shared USB number only when the keyboard calls itself DrunkDeer', () => {
    const at = (productName: string) =>
      new DrunkDeerClassicSimulator([11, 4, 1], 36, {
        vendorId: 0x05ac,
        productId: 0x024f,
        productName,
      }).device.group();
    expect(drunkDeerClassicProtocol.probePlan.autoConsent(at('DrunkDeer G65')).auto).toBe(true);
    expect(drunkDeerClassicProtocol.probePlan.autoConsent(at('Gaming Keyboard')).auto).toBe(false);
    expect(drunkDeerClassicProtocol.match(at('Gaming Keyboard')).applicable).toBe(false);
  });

  it('remaps keys on all layers with the packets of the maker’s app', async () => {
    const { driver, sim, slot, store } = await open();
    const base: [KeyAction, number[]][] = [
      [{ kind: 'keyboard', usage: B, modifiers: 0 }, [0xfc, 0, B, 0, 0]],
      [{ kind: 'keyboard', usage: 0xe5, modifiers: 0 }, [0xfc, 32, 0, 0, 0]],
      [{ kind: 'keyboard', usage: 0xe3, modifiers: 0 }, [0xfc, 0, 0xe3, 0, 0]],
      [{ kind: 'disabled' }, [0xfc, 0, 0, 0, 0]],
      [{ kind: 'consumer', usage: 0xe9 }, [0x90, 0, 0, 0, 0]],
      [{ kind: 'mouse', action: 'middle' }, [0xb2, 0, 0, 0, 0]],
      [{ kind: 'layer', layer: 2, mode: 'momentary' }, [0xfe, 0, 0, 0, 0]],
      ...driver
        .getSpecialActions()
        .map((f): [KeyAction, number[]] => [
          { kind: 'special', ...f },
          [f.code >> 8, f.code & 0xff, 0, 0, 0],
        ]),
    ];
    for (const [n, layer] of (['base', 'fn', 'layer2'] as const).entries())
      for (const [action, bytes] of base) {
        await driver.setKeymap({ layer, slots: { [slot(A)]: action }, provenance: 'mirror' });
        expect(sim.keys.get(`${n}:${slot(A)}`)).toEqual(bytes);
        expect((await driver.getKeymap(layer)).slots[slot(A)]).toEqual(action);
      }
    // Fourteen packets for each layer, each closed with A5.
    expect(sim.packets.at(-1)!.length).toBe(63);
    expect(sim.packets.at(-1)![60]).toBe(0xa5);
    await driver.restoreDefaults('keymap');
    expect(sim.keys.get(`0:${slot(A)}`)).toEqual([0xfc, 0, A, 0, 0]);
    // The End key goes out under both of its numbers.
    expect(sim.keys.get('0:100')).toEqual(sim.keys.get('0:99'));
    // A second session shows what the first one wrote.
    await driver.disconnect();
    const again = await open(sim, store);
    expect((await again.driver.getKeymap('fn')).slots[slot(A)]).toMatchObject({ kind: 'special' });
    await again.driver.disconnect();
  });

  it('refuses what the keyboard cannot do before anything is sent', async () => {
    const { driver, sim, slot } = await open();
    const sent = sim.packets.length;
    for (const action of [
      { kind: 'keyboard', usage: A, modifiers: 1 },
      { kind: 'consumer', usage: 0x192 },
      { kind: 'macro', index: 0, mode: 'once', repeat: 1 },
      { kind: 'special', code: 0xfd05, label: 'Reset' },
      { kind: 'raw', bytes: [0xfd, 5] },
    ] as KeyAction[])
      await expect(
        driver.setKeymap({ layer: 'base', slots: { [slot(A)]: action }, provenance: 'mirror' }),
      ).rejects.toThrow(ProtocolError);
    const fn = driver.getLayout().keys.find((k) => k.label === 'Fn')!.slot;
    await expect(
      driver.setKeymap({
        layer: 'base',
        slots: { [fn]: { kind: 'disabled' } },
        provenance: 'mirror',
      }),
    ).rejects.toThrow(/Fn/);
    expect(sim.packets.length).toBe(sent);
    await driver.disconnect();
  });

  it('sets effects and colours for single keys', async () => {
    const { driver, sim, slot } = await open();
    const { effects, customEffect } = driver.getRgbEffects();
    const base = { ...(await driver.getRgbConfig()), brightness: 7, speed: 3 };
    for (const e of effects.filter((x) => x.id !== CUSTOM_EFFECT)) {
      await driver.setRgbConfig({ ...base, effect: e.id, color: { r: 10, g: 250, b: 5 } });
      expect(sim.light).toEqual([e.id, 3, 7, e.controls.color ? 2 : 0]);
      expect((await driver.getRgbConfig()).effect).toBe(e.id);
    }
    await driver.setPerKeyRgb({ [slot(A)]: { r: 1, g: 2, b: 3 } });
    expect(sim.colors.get(slot(A))).toEqual([1, 2, 3]);
    expect(sim.colors.get(slot(B))).toEqual([255, 255, 255]);
    expect(sim.colors.size).toBe(83);
    expect((await driver.getRgbConfig()).effect).toBe(customEffect);
    await driver.disconnect();
  });

  it('leaves colours for single keys out where the firmware has none', async () => {
    const { driver } = await open(new DrunkDeerClassicSimulator([11, 4, 1], 12));
    expect(driver.getRgbEffects().customEffect).toBeUndefined();
    await expect(driver.setPerKeyRgb({ 0: { r: 1, g: 1, b: 1 } })).rejects.toThrow(ProtocolError);
    await driver.disconnect();
  });

  it('writes distances in the steps of the model and firmware', async () => {
    for (const [model, firmware, units, longest] of [
      [[11, 4, 1], 12, 10, 3.1],
      [[11, 4, 1], 36, 100, 2],
      [ULTRA, 40, 200, 2],
    ] as const) {
      const { driver, sim, slot, dist } = await open(
        new DrunkDeerClassicSimulator(model, firmware),
      );
      const k = {
        actuationPoint: dist(1.2),
        rtDown: dist(0.4),
        rtUp: dist(0.6),
        continuous: false,
      };
      await driver.setActuations({ [slot(A)]: k });
      expect(sim.distances[1][slot(A)]).toBe(Math.round(1.2 * units));
      expect(sim.distances[4][slot(A)]).toBe(Math.round(0.4 * units));
      expect(sim.distances[5][slot(A)]).toBe(Math.round(0.6 * units));
      expect(sim.switches.rapid).toBe(1);
      // Rapid Trigger is one switch, so the other keys get the longest distance.
      expect(sim.distances[5][slot(B)]).toBe(Math.round(longest * units));
      const now = await driver.getActuations();
      expect(now[slot(A)]).toEqual(k);
      expect(now[slot(B)]).toMatchObject({ actuationPoint: dist(2), rtDown: 0, rtUp: 0 });
      await driver.setActuations({ [slot(A)]: { ...k, rtDown: 0, rtUp: 0 } });
      expect(sim.switches.rapid).toBe(0);
      expect((await driver.getActuations())[slot(A)]).toMatchObject({ rtDown: 0, rtUp: 0 });
      await driver.disconnect();
    }
  });

  it('reads what an A75 Ultra holds and notices a refused switch', async () => {
    const sim = new DrunkDeerClassicSimulator(ULTRA, 40);
    sim.distances[1][64] = 300;
    const { driver, dist } = await open(sim);
    expect((await driver.getActuations())[64]!.actuationPoint).toBe(dist(1.5));
    await driver.setGameMode(true);
    expect(await driver.getGameMode()).toBe(true);
    sim.frozen = true;
    await expect(driver.setGameMode(false)).rejects.toThrow(ReadbackMismatchError);
    await driver.disconnect();
  });

  it('sets key pairs on the models that have them', async () => {
    const { driver, sim, slot } = await open(new DrunkDeerClassicSimulator(ULTRA, 40));
    await driver.setSocdPair(A, D, 'last-input');
    expect(sim.pairs).toEqual([[slot(A), slot(D)]]);
    expect(sim.switches).toMatchObject({ pairs: 1, rapid: 1, turbo: 0 });
    expect(await driver.getSocdPairs()).toEqual([{ a: A, b: D, mode: 'last-input' }]);
    // The keys behave as before: no Rapid Trigger distance shows up.
    expect((await driver.getActuations())[slot(B)]).toMatchObject({ rtDown: 0, rtUp: 0 });
    await expect(driver.setSocdPair(A, D, 'neutral')).rejects.toThrow(ProtocolError);
    await driver.setSocdPair(A, D, 'off');
    expect(sim.switches.pairs).toBe(0);
    expect(await driver.getSocdPairs()).toEqual([]);
    await driver.disconnect();

    const a75 = await open();
    expect(a75.driver.socdPairs).toBe(false);
    await a75.driver.disconnect();
  });

  it('sends only the maker’s settings commands', async () => {
    expect([...ALLOWED].some((c) => [0xaa, 0xab, 0xa2, 0xa7, 0xa8].includes(c))).toBe(false);
  });

  it('sets the light strip of the X60', async () => {
    const { driver, sim } = await open(new DrunkDeerClassicSimulator([11, 6, 5], 20));
    await driver.setLightZones([{ id: 'strip', color: { r: 0, g: 0, b: 200 } }]);
    expect(sim.strip).toEqual([3, 9, 5, 2]);
    expect((await driver.getLightZones())[0]!.color).toEqual({ r: 0, g: 0, b: 255 });
    await driver.disconnect();
  });
});
