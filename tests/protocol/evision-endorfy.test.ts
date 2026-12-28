import { describe, expect, it } from 'vitest';
import {
  MemoryStateStore,
  PacketLog,
  collectBackup,
  restoreBackup,
  runTransaction,
} from '@openkey/core';
import type { KeyAction, Macro } from '@openkey/core';
import { ENDORFY_BOARDS, endorfyBoard, getLayout } from '@openkey/devices';
import type { EndorfyBoard } from '@openkey/devices';
import { createDefaultRegistry, evision, openDriver } from '@openkey/protocols';

const { V2Cmd, encodeCode, decodeCode, encodeMacros } = evision.v2;
type Driver = InstanceType<typeof evision.v2.EndorfyDriver>;
type Simulator = InstanceType<typeof evision.EVisionV2Simulator>;

const board = (vendorId: number, productId: number): EndorfyBoard =>
  endorfyBoard(vendorId, productId)!.board;
const WIRED = board(0x3299, 0x0041);
const V2 = board(0x3738, 0x00c4);
const CELERIS = board(0x3738, 0x00be);

async function connect(
  b: { vendorId: number; productId: number; model: string } = WIRED,
  prepare: (sim: Simulator) => void = () => undefined,
  store = new MemoryStateStore(),
) {
  const sim = new evision.EVisionV2Simulator(b);
  prepare(sim);
  const registry = createDefaultRegistry();
  const group = sim.device.group();
  const detection = await registry.detect(group, { level: 'handshake' });
  const kb = await openDriver(group, detection, { registry, log: new PacketLog(), store });
  const driver = kb.driver as Driver;
  const key = (label: string) => driver.getLayout().keys.find((k) => k.label === label)!;
  return { sim, detection, driver, key, store };
}

describe('ENDORFY keyboards with EVision firmware', () => {
  it('has one entry for every USB identity', () => {
    const ids = ENDORFY_BOARDS.flatMap((b) =>
      [b.productId, ...(b.receiverId ? [b.receiverId] : [])].map((p) => `${b.vendorId}:${p}`),
    );
    expect(new Set(ids).size).toBe(ids.length);
    expect(new Set(ENDORFY_BOARDS.map((b) => b.model)).size).toBe(ENDORFY_BOARDS.length - 1);
  });

  it.each(ENDORFY_BOARDS.map((b) => [`${b.model} ${b.productId.toString(16)}`, b] as const))(
    'connects the %s and draws every key it has',
    async (_name, b) => {
      const { driver, detection, sim } = await connect(b);
      expect(detection.selected).toMatchObject({
        protocolId: 'evision-v2',
        identification: 'identified',
      });
      const { keys, width, height } = driver.getLayout();
      const picture = getLayout(b.layout).keys.filter(
        (k) => b.generation === 'v2' || k.label !== 'Mute',
      );
      expect(keys.map((k) => k.id)).toEqual(picture.map((k) => k.id));
      const lights = keys.flatMap((k) => (k.light === null ? [] : [k.light]));
      expect(new Set(lights).size).toBe(lights.length);
      const slots = keys.filter((k) => k.slot >= 0).map((k) => k.slot);
      expect(new Set(slots).size).toBe(slots.length);
      expect(slots, 'only Fn cannot be changed').toHaveLength(keys.length - 1);
      for (const k of keys) {
        expect(k.x + k.w).toBeLessThanOrEqual(width + 0.01);
        expect(k.y + k.h).toBeLessThanOrEqual(height + 0.01);
      }
      expect(sim.open).toBe(false);
    },
  );

  it('numbers the lights by the keyboard’s own table, on the Thock V2 by the key matrix', async () => {
    const wired = await connect();
    const w = wired.key('W');
    expect(w.light).toBe(wired.sim.leds[w.slot]);
    expect(w.light).not.toBe(w.slot);
    const v2 = await connect(V2);
    expect(v2.key('W').light).toBe(v2.key('W').slot);
    const celeris = await connect(CELERIS);
    expect(celeris.key('W').light).toBe(celeris.sim.leds[celeris.key('W').slot]);
    expect(celeris.key('Vol+').light, 'the volume wheel has no light').toBeNull();
  });

  it('sends the settings of the maker’s program for a lighting effect', async () => {
    const effect = {
      effect: 2,
      color: { r: 10, g: 20, b: 30 },
      colorful: true,
      brightness: 3,
      speed: 4,
      direction: 'left' as const,
    };
    const wired = await connect();
    await wired.driver.setRgbConfig(effect);
    expect([...wired.sim.config.subarray(0x41, 0x49)]).toEqual([2, 3, 0, 1, 0xff, 10, 20, 30]);
    expect(await wired.driver.getRgbConfig()).toEqual(effect);
    const v2 = await connect(V2);
    await v2.driver.setRgbConfig(effect);
    expect([...v2.sim.config.subarray(0x41, 0x49)]).toEqual([2, 3, 0, 0xff, 0xff, 10, 20, 30]);
    expect(await v2.driver.getRgbConfig()).toEqual(effect);
    expect(v2.driver.getRgbEffects().effects.at(-1)).toMatchObject({ id: 0x14, name: 'Off' });
    expect(wired.driver.getRgbEffects().customEffect).toBe(0x14);
    expect(v2.driver.getRgbEffects().customEffect).toBe(0x13);
  });

  it('colours single keys', async () => {
    for (const [b, custom] of [
      [WIRED, 0x14],
      [V2, 0x13],
    ] as const) {
      const { sim, driver, key } = await connect(b);
      const light = key('W').light!;
      await driver.setPerKeyRgb({ [light]: { r: 9, g: 8, b: 7 } });
      expect((await driver.getPerKeyRgb())[light]).toEqual({ r: 9, g: 8, b: 7 });
      expect(sim.config[0x41]).toBe(custom);
    }
  });

  it('keeps to effects when the keyboard does not say where its keys are', async () => {
    for (const cmd of [V2Cmd.READ_FACTORY_KEYS, V2Cmd.READ_LED_MAP]) {
      const { driver } = await connect(WIRED, (sim) => sim.refuse.add(cmd));
      const caps = driver.getCapabilities();
      expect([caps.rgb.write, caps.perKeyRgb.write, caps.keymap.write, caps.macros.write]).toEqual([
        true,
        false,
        false,
        false,
      ]);
      await expect(driver.setKeymap({ layer: 'base', slots: {}, provenance: 'device' }))
        .rejects //
        .toThrow(/did not say/);
      await expect(driver.setPerKeyRgb({})).rejects.toThrow(/did not say/);
    }
    // The LED numbers of the Omnis are public.
    const omnis = await connect(board(0x3299, 0x0012), (sim) =>
      sim.refuse.add(V2Cmd.READ_FACTORY_KEYS),
    );
    expect(omnis.driver.getCapabilities().perKeyRgb.write).toBe(true);
    expect(omnis.driver.getCapabilities().keymap.write).toBe(false);
    expect(omnis.key('W').light).toBe(44);
  });

  describe('keys', () => {
    const ctrlC: KeyAction = { kind: 'keyboard', usage: 0x06, modifiers: 0x01 };

    it('says every action as the maker’s programs do', () => {
      const cases: [KeyAction, number[]][] = [
        [{ kind: 'disabled' }, [0x20, 0, 0]],
        [ctrlC, [0x20, 1, 6]],
        [{ kind: 'keyboard', usage: 0xe5, modifiers: 0 }, [0x20, 0x20, 0]],
        [{ kind: 'consumer', usage: 0x192 }, [0x30, 0x92, 1]],
        [{ kind: 'mouse', action: 'back' }, [0x10, 8, 0]],
        [{ kind: 'mouse', action: 'wheel-down' }, [0x12, 0, 0xff]],
        [{ kind: 'macro', index: 15, mode: 'while-held', repeat: 0 }, [0x70, 15, 3]],
        [{ kind: 'macro', index: 0, mode: 'toggle', repeat: 0 }, [0x70, 0, 2]],
        [{ kind: 'raw', bytes: [0xa0, 0x13, 0], label: 'Keyboard function 13' }, [0xa0, 0x13, 0]],
      ];
      for (const [action, code] of cases) {
        expect(encodeCode(action, true)).toEqual(code);
        expect(decodeCode(code)).toEqual(action);
      }
      expect(() =>
        encodeCode({ kind: 'macro', index: 0, mode: 'repeat', repeat: 3 }, true),
      ).toThrow(/plays a macro once/);
      expect(() => encodeCode({ kind: 'mouse', action: 'wheel-up' }, false)).toThrow(/wheel/);
      expect(() => encodeCode({ kind: 'system', usage: 0x82 }, true)).toThrow(/cannot store/);
    });

    it('changes one key of a wired board and leaves the rest as they were', async () => {
      const { sim, driver, key } = await connect();
      const [caps, a] = [key('Caps').slot, key('A').slot];
      expect((await driver.getKeymap()).provenance).toBe('assumed-default');
      await driver.setKeymap({ layer: 'base', slots: { [caps]: ctrlC }, provenance: 'device' });
      const wanted = sim.factory.slice();
      wanted.set([0x20, 1, 6], caps * 3);
      expect(sim.keys.subarray(0, sim.factory.length)).toEqual(wanted);
      await driver.setKeymap({
        layer: 'base',
        slots: { [a]: { kind: 'disabled' } },
        provenance: 'mirror',
      });
      expect(await driver.getKeymap()).toMatchObject({
        provenance: 'mirror',
        slots: { [caps]: ctrlC, [a]: { kind: 'disabled' } },
      });
      await driver.setKeymap({
        layer: 'base',
        slots: { [caps]: { kind: 'default' } },
        provenance: 'mirror',
      });
      expect(sim.codeOf(key('Caps'))).toEqual([0x20, 0, 0x39]);
      expect(sim.codeOf(key('A'))).toEqual([0x20, 0, 0]);
      expect(driver.getLayerIds()).toEqual(['base']);
    });

    it('reads and changes all four layers of a Thock V2', async () => {
      const { sim, driver, key, store } = await connect(V2);
      expect(driver.getLayerIds().map((l) => driver.getLayerLabel(l))).toEqual([
        'Windows',
        'Windows Fn',
        'Mac Fn',
        'Mac',
      ]);
      const up = key('↑');
      const fn = await driver.getKeymap('fn');
      expect(fn.provenance).toBe('device');
      expect(fn.slots[up.slot]).toEqual({ kind: 'default' });
      expect(fn.factory![up.slot]).toMatchObject({ kind: 'raw', label: 'Keyboard function 04' });
      for (const [layer, table, page] of [
        ['base', sim.keys, 0],
        ['layer3', sim.keys, 1],
        ['fn', sim.fnKeys, 0],
        ['layer2', sim.fnKeys, 1],
      ] as const) {
        const before = table.slice();
        await driver.setKeymap({ layer, slots: { [up.slot]: ctrlC }, provenance: 'device' });
        expect(sim.codeOf(up, table, page)).toEqual([0x20, 1, 6]);
        expect(table.filter((v, i) => v !== before[i]).length).toBeLessThanOrEqual(3);
        expect((await driver.getKeymap(layer)).slots[up.slot]).toEqual(ctrlC);
      }
      // A new connection still knows what the Fn key did before.
      await driver.setKeymap({
        layer: 'fn',
        slots: { [up.slot]: { kind: 'default' } },
        provenance: 'device',
      });
      expect(sim.codeOf(up, sim.fnKeys)).toEqual([0xa0, 0x04, 0]);
      expect(await store.keys()).toHaveLength(3);
    });

    it('never touches Fn, and writes nothing when nothing changes', async () => {
      const { sim, driver, key } = await connect(V2);
      expect(key('Fn').slot).toBe(-1);
      const fnSlot = [...Array(128).keys()].find((s) => sim.factory[s * 3] === 0xa0)!;
      const change = { layer: 'base' as const, provenance: 'device' as const };
      await expect(driver.setKeymap({ ...change, slots: { [fnSlot]: ctrlC } }))
        .rejects //
        .toThrow(/cannot be changed/);
      await driver.setKeymap({ ...change, slots: { [key('A').slot]: { kind: 'default' } } });
      expect(sim.commands).not.toContain(V2Cmd.WRITE_KEYS);
    });
  });

  describe('macros', () => {
    const hello: Macro = {
      index: 0,
      events: [
        { type: 'key', usage: 0x04, down: true },
        { type: 'delay', ms: 120 },
        { type: 'key', usage: 0x04, down: false },
        { type: 'delay', ms: 300 },
      ],
    };
    const click: Macro = {
      index: 2,
      events: [
        { type: 'mouse', button: 'left', down: true },
        { type: 'mouse', button: 'left', down: false },
        { type: 'key', usage: 0xe1, down: true },
        { type: 'key', usage: 0xe1, down: false },
      ],
    };

    it('stores them as ENDORFY’s program does', () => {
      // Two key events, an empty macro, then four events: 16 + 6 + 3 × 4 + 6 × 4 bytes.
      expect([...encodeMacros([hello, click], 1024)]).toEqual([
        ...[0xaa, 0x55, 58, 0, 3, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0],
        ...[22, 0, 34, 0, 38, 0],
        ...[2, 0, 0, 0, 120, 0, 0x8a, 0x04, 0x2c, 1, 0x0a, 0x04],
        ...[0, 0, 0, 0],
        ...[4, 0, 0, 0, 10, 0, 0x81, 1, 10, 0, 0x01, 1, 10, 0, 0x89, 2, 10, 0, 0x09, 2],
      ]);
    });

    it('writes them in one go, remembers them, and refuses what does not fit', async () => {
      const { sim, driver } = await connect();
      expect(await driver.getMacros()).toEqual([]);
      await driver.setMacros([hello, click]);
      expect([...sim.macros.subarray(0, 4)]).toEqual([0xaa, 0x55, 58, 0]);
      expect(await driver.getMacros()).toEqual([hello, click]);
      const long = Array.from({ length: 21 }, () => hello.events.filter((e) => e.type === 'key'));
      await expect(driver.setMacros([{ index: 1, events: long.flat() }])).rejects.toThrow(
        /Macro 2 has 42 key presses and releases/,
      );
      const many = Array.from({ length: 16 }, (_, index) => ({
        index,
        events: long.slice(0, 20).flat(),
      }));
      await expect(driver.setMacros(many)).rejects.toThrow(/has room for 1024/);
      expect(await driver.getMacros()).toEqual([hello, click]);
      sim.failWrite = 0xff;
      await expect(driver.setMacros([hello])).rejects.toThrow(/refused command 21/);
    });
  });

  describe('settings', () => {
    it('changes only the switch that was changed', async () => {
      for (const [b, on] of [
        [WIRED, 1],
        [V2, 0xff],
      ] as const) {
        const { sim, driver } = await connect(b);
        const before = sim.config.slice();
        await driver.setWinLock(true);
        expect([...sim.config.entries()].filter(([i, v]) => v !== before[i])).toEqual([
          [0x41 + 20, on],
        ]);
        await driver.setSystemSettings({ nKeyRollover: true, swapArrows: true });
        expect([sim.config[0x41 + 18], sim.config[0x41 + 19]]).toEqual([1, 0xff]);
        expect(await driver.getSystemSettings()).toMatchObject({
          disableWinKey: true,
          nKeyRollover: true,
          swapArrows: true,
        });
      }
    });

    it('offers the report rate only where its numbers are known', async () => {
      const wired = await connect();
      await wired.driver.setPollingRate(500);
      expect(wired.sim.config[0x41 + 21]).toBe(1);
      expect(await wired.driver.getPollingRate()).toBe(500);
      await expect(wired.driver.setPollingRate(8000)).rejects.toThrow(/not a setting/);
      const v2 = await connect(V2);
      expect(v2.driver.getCapabilities().pollingRate.write).toBe(false);
      await expect(v2.driver.setPollingRate(500)).rejects.toThrow(/not a setting/);
      expect((await v2.driver.getSystemSettings()).pollingRateHz).toBeUndefined();
    });
  });

  it('speaks to a receiver in small packets and through it to the same keyboard', async () => {
    const receiver = { ...V2, productId: V2.receiverId! };
    const store = new MemoryStateStore();
    const cable = await connect(V2, undefined, store);
    await cable.driver.setMacros([
      { index: 0, events: [{ type: 'key', usage: 4, down: true }, { type: 'key', usage: 4, down: false }] }, // prettier-ignore
    ]);
    const { sim, driver, key } = await connect(receiver, undefined, store);
    expect(driver.transport).toBe('2.4ghz');
    await driver.setKeymap({
      layer: 'base',
      slots: { [key('A').slot]: { kind: 'disabled' } },
      provenance: 'device',
    });
    expect(sim.codeOf(key('A'))).toEqual([0x20, 0, 0]);
    expect(Math.max(...sim.sizes.map(([, size]) => size))).toBe(24);
    expect(await driver.getMacros()).toHaveLength(1);
  });

  it('explains a sleeping keyboard behind its receiver', async () => {
    const sim = new evision.EVisionV2Simulator({ ...V2, productId: V2.receiverId! });
    sim.mute = V2Cmd.CAPABILITIES;
    const detection = await createDefaultRegistry().detect(sim.device.group(), {
      level: 'handshake',
    });
    expect(detection.selected).toBeFalsy();
    expect(JSON.stringify(detection)).toMatch(/asleep or switched off/);
  });

  it('waits for a busy keyboard, and gives up when it stays busy', async () => {
    const { sim, driver } = await connect();
    sim.busy = 2;
    expect((await driver.getSystemSettings()).disableWinKey).toBe(false);
    sim.busy = 99;
    await expect(driver.getSystemSettings()).rejects.toThrow(/busy/);
  });

  it('reads battery and firmware of the wireless boards', async () => {
    const { driver } = await connect(V2, (sim) => (sim.firmware = [0x23, 0x01]));
    expect(await driver.getBattery()).toEqual({ level: 91, charging: null });
    expect((await driver.getDeviceInfo()).firmware.version).toBe('V0.1.2.3');
    const cable = await connect(V2);
    expect(
      (await cable.driver.getDeviceInfo()).firmware.version,
      'zeros are no version',
    ).toBeNull();
    const wired = await connect();
    expect(wired.driver.getCapabilities().battery.read).toBe('none');
    await expect(wired.driver.getBattery()).rejects.toThrow();
  });

  it('puts a backup back, layer by layer', async () => {
    for (const b of [WIRED, V2]) {
      const { driver, key, sim } = await connect(b);
      await driver.setKeymap({
        layer: 'base',
        slots: { [key('A').slot]: { kind: 'disabled' } },
        provenance: 'device',
      });
      await driver.setWinLock(true);
      const backup = await collectBackup(driver);
      expect(backup.fnLayers?.additionalLayers?.length ?? 0).toBe(b === V2 ? 2 : 0);
      const fresh = await connect(b);
      const results = await restoreBackup(fresh.driver, backup);
      expect(results.filter((r) => r.result.outcome === 'FAILED')).toEqual([]);
      expect(fresh.sim.keys).toEqual(sim.keys);
      expect(fresh.sim.config).toEqual(sim.config);
    }
  });

  it('shows the effect of the backup again, not the colours of single keys', async () => {
    const { driver, key } = await connect(V2);
    const backup = await collectBackup(driver);
    await driver.setPerKeyRgb({ [key('A').light!]: { r: 1, g: 2, b: 3 } });
    // The effect is the same as in the backup before the restore: it still has to be written.
    await driver.setRgbConfig(backup.rgb!);
    const results = await restoreBackup(driver, backup, undefined, await collectBackup(driver));
    expect((await driver.getRgbConfig()).effect).toBe(backup.rgb!.effect);
    expect(results.filter((r) => r.result.outcome === 'VERIFIED').map((r) => r.section)).toEqual([
      'perKeyRgb',
      'rgb',
    ]);
    // Colours of single keys that were on come back on.
    await driver.setPerKeyRgb({ [key('A').light!]: { r: 1, g: 2, b: 3 } });
    const painted = await collectBackup(driver);
    await driver.setRgbConfig(backup.rgb!);
    await restoreBackup(driver, painted);
    expect(await driver.getPerKeyRgb()).toEqual(painted.perKeyRgb);
    expect((await driver.getRgbConfig()).effect).toBe(0x13);
  });

  it('counts a change as done only when the keyboard shows it', async () => {
    const { sim, driver, key } = await connect(V2);
    const slot = key('A').slot;
    const write = () =>
      runTransaction(
        {
          label: 'Keys',
          acknowledged: true,
          apply: (slots: Record<number, KeyAction>) =>
            driver.setKeymap({ layer: 'base', slots, provenance: 'device' }),
          readbackFromDevice: async () => ({ [slot]: (await driver.getKeymap()).slots[slot]! }),
        },
        undefined,
        { [slot]: { kind: 'disabled' } as KeyAction },
      );
    sim.failWrite = 3;
    expect((await write()).outcome).toBe('FAILED');
    expect(sim.open).toBe(false);
    expect((await write()).outcome).toBe('VERIFIED');
  });

  it('never sends a command that resets or updates the keyboard', async () => {
    const seen = new Set<number>();
    for (const b of [WIRED, V2]) {
      const { sim, driver, key } = await connect(b);
      const backup = await collectBackup(driver);
      await driver.setKeymap({
        layer: 'base',
        slots: { [key('A').slot]: { kind: 'disabled' } },
        provenance: 'device',
      });
      await driver.setPerKeyRgb({});
      await driver.setMacros([]);
      await restoreBackup(driver, backup);
      sim.commands.forEach((c) => seen.add(c));
    }
    const known = new Set<number>(Object.values(V2Cmd));
    expect([...seen].filter((c) => !known.has(c))).toEqual([]);
    for (const c of [0x0d, 0x14, 0x17, 0x1c, 0x21, 0x30, 0xcc]) expect(known.has(c)).toBe(false);
  });
});
