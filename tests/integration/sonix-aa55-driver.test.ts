import { describe, expect, it } from 'vitest';
import { Evidence, MemoryStateStore, isOpenKeyError } from '@openkey/core';
import type { KeyAction } from '@openkey/core';
import {
  connectKeyboard,
  createDefaultRegistry,
  sonixAa55,
  sonixFeature,
} from '@openkey/protocols';
import { pattern, prepareFrame } from '@openkey/tft';
import { noSleep } from '../helpers.js';

async function setup(allowExperimental = false) {
  const sim = new sonixAa55.SonixAa55Simulator();
  const kb = await connectKeyboard(sim.device.group(), {
    registry: createDefaultRegistry(),
    level: 'handshake',
    store: new MemoryStateStore(),
    sleep: noSleep,
    allowExperimental,
  });
  return { sim, ...kb };
}

const { Cmd } = sonixAa55;

async function open(sim: sonixAa55.SonixAa55Simulator) {
  const kb = await connectKeyboard(sim.device.group(), {
    registry: createDefaultRegistry(),
    level: 'handshake',
    store: new MemoryStateStore(),
    sleep: noSleep,
  });
  return { sim, detection: kb.detection, driver: kb.driver as sonixAa55.SonixAa55Driver };
}

const board = (productId: number, productName: string, opts: sonixAa55.SonixAa55SimOptions = {}) =>
  open(
    new sonixAa55.SonixAa55Simulator({ vendorId: 0x0c45, productId, productName }, undefined, opts),
  );

describe('online-driver protocol (sonix-aa55)', () => {
  it('builds frames exactly like ht()', () => {
    const f = sonixAa55.buildFrame(
      0x23,
      16,
      0x1234,
      Uint8Array.of(1, 2),
      64,
      undefined,
      undefined,
      true,
    );
    expect(Array.from(f.subarray(0, 10))).toEqual([0xaa, 0x23, 16, 0x34, 0x12, 0, 1, 0, 1, 2]);
    expect(f.length).toBe(64);
  });

  it('decodes GET_DEVICE_INFO like _n()', () => {
    const n = new Uint8Array(48);
    n[8] = 0x07;
    n[9] = 1;
    n[17] = 55;
    n[22] = 30;
    expect(sonixAa55.decodeDeviceInfo(n)).toMatchObject({
      version: '1.07',
      batteryLevel: 55,
      tftMaxFrames: 30,
    });
  });

  it('draws a web-driver board with its own rows and name', async () => {
    const sim = new sonixAa55.SonixAa55Simulator({
      vendorId: 0x0c45,
      productId: 0x8043,
      productName: 'AK980 MAX',
    });
    const kb = await connectKeyboard(sim.device.group(), {
      registry: createDefaultRegistry(),
      level: 'handshake',
      store: new MemoryStateStore(),
      sleep: noSleep,
    });
    expect(kb.detection.selected?.protocolId).toBe('sonix-aa55');
    const layout = kb.driver.getLayout();
    expect(layout.id).toBe('ajazz-web-0c45-8043');
    expect(layout.keys.length).toBeGreaterThan(90);
    expect((await kb.driver.getDeviceInfo()).model).toBe('AJAZZ AK980 MAX');
    expect(kb.driver.getCapabilities().keymap.note).toMatch(/freejazz/);
  });

  it('is selected for an online-protocol AK820 Pro and confirmed by GET_DEVICE_INFO', async () => {
    const { detection, driver } = await setup();
    expect(detection.selected).toMatchObject({
      protocolId: 'sonix-aa55',
      confidence: Evidence.VERIFIED,
    });
    const sf = detection.candidates.find((c) => c.protocol.id === 'sonix-feature')!;
    expect(sf.match.applicable).toBe(false);
    const info = await driver.getDeviceInfo();
    expect(info.firmware.version).toBe('1.07');
    expect(info.battery).toEqual({ level: 87, charging: false });
  });

  it('is rejected for the AK820 MAX topology (4096-byte FF68 data pipe)', async () => {
    const sim = new sonixFeature.SonixFeatureSimulator();
    const r = await createDefaultRegistry().detect(sim.device.group(), { level: 'descriptor' });
    const aa = r.candidates.find((c) => c.protocol.id === 'sonix-aa55')!;
    expect(aa.match.applicable).toBe(false);
    expect(aa.match.rejections[0]).toMatch(/4096 bytes/);
    expect(r.selected?.protocolId).toBe('sonix-feature');
    expect(sim.device.traffic).toHaveLength(0);
  });

  it('reads and writes keymap, lighting, per-key colours and macros from the device', async () => {
    const { driver } = await setup();
    await driver.setKeymap({
      layer: 'base',
      provenance: 'mirror',
      slots: { 48: { kind: 'keyboard', usage: 0x29, modifiers: 0 } },
    });
    expect((await driver.getKeymap('base')).slots[48]).toEqual({
      kind: 'keyboard',
      usage: 0x29,
      modifiers: 0,
    });
    expect((await driver.getKeymap('base')).provenance).toBe('device');
    await driver.setRgbConfig({
      effect: 7,
      color: { r: 1, g: 2, b: 3 },
      colorful: true,
      brightness: 4,
      speed: 2,
      direction: 'right',
    });
    expect(await driver.getRgbConfig()).toEqual({
      effect: 7,
      color: { r: 1, g: 2, b: 3 },
      colorful: true,
      brightness: 4,
      speed: 2,
      direction: 'right',
    });
    await driver.setPerKeyRgb({ 0: { r: 9, g: 8, b: 7 } });
    expect((await driver.getPerKeyRgb())[0]).toEqual({ r: 9, g: 8, b: 7 });
    const macros = [
      {
        index: 3,
        events: [
          { type: 'key' as const, usage: 4, down: true },
          { type: 'delay' as const, ms: 20 },
          { type: 'key' as const, usage: 4, down: false },
        ],
      },
    ];
    await driver.setMacros(macros);
    expect(await driver.getMacros()).toEqual(macros);
  });

  it('refuses blocked commands such as factory reset and OTA', async () => {
    const sim = new sonixAa55.SonixAa55Simulator();
    const t = await sim.device.group().openInterface(sim.device.group().interfaces[0]!);
    const link = new sonixAa55.Aa55Link(t);
    for (const cmd of [15, 79, 130])
      await expect(link.transfer({ cmd })).rejects.toSatisfy(
        (e) => isOpenKeyError(e) && e.code === 'SAFETY_BLOCKED',
      );
    expect(sim.device.traffic).toHaveLength(0);
  });

  it('gates the unverified TFT upload behind experimental mode', async () => {
    const { driver } = await setup();
    const info = await driver.getTftInfo();
    await expect(
      driver.uploadTftImage(prepareFrame(pattern('red', 128, 128), info)),
    ).rejects.toThrow(/experimental/);
    const exp = await setup(true);
    await exp.driver.uploadTftImage(prepareFrame(pattern('red', 128, 128), info));
    expect(exp.sim.tftChunks).toHaveLength(9);
    expect(Array.from(exp.sim.tftChunks[0]!.subarray(0, 8))).toEqual([
      0xaa, 80, 0, 0, 9, 0, 0x50, 0x06,
    ]);
    expect(Array.from(exp.sim.tftChunks[0]!.subarray(8, 11))).toEqual([1, 0, 0xff]);
  });

  it('reads and writes the polling rates and the magnetic-switch settings of a Hall-effect board', async () => {
    const { driver } = await board(0x80b4, 'AJAZZ AK680 MAX', { hallEffect: true, rtPrecision: 1 });
    const caps = driver.getCapabilities();
    expect(caps.pollingRate.write).toBe(true);
    expect(caps.actuation.write).toBe(true);
    expect(caps.rapidTrigger.write).toBe(true);

    // Only the rates AJAZZ offers for this board.
    expect(driver.getSettingsSchema().pollingRateHz?.map((o) => o.value)).toEqual([
      1000, 4000, 8000,
    ]);
    for (const hz of [4000, 8000, 1000]) {
      await driver.setPollingRate(hz);
      expect(await driver.getPollingRate()).toBe(hz);
    }
    await expect(driver.setPollingRate(2000)).rejects.toThrow(/no polling rate 2000/);

    const { aa55MmToScale255: toStep, scale255ToAa55Mm: toMm } = sonixAa55;
    const before = await driver.getActuations();
    expect(before).toHaveLength(128);
    expect(before[0]).toEqual({
      actuationPoint: toStep(1.8),
      rtDown: 0,
      rtUp: 0,
      continuous: false,
    });
    await driver.setActuations({
      0: { actuationPoint: 32, rtDown: 13, rtUp: 19, continuous: true },
      1: { actuationPoint: 255, rtDown: 0, rtUp: 0, continuous: true },
    });
    const after = await driver.getActuations();
    expect(after[0]).toEqual({ actuationPoint: 32, rtDown: 13, rtUp: 19, continuous: true });
    // The board's travel ends at 3.4 mm, and Rapid Trigger is off without distances.
    expect(toMm(after[1]!.actuationPoint)).toBeCloseTo(3.4, 1);
    expect(after[1]!.continuous).toBe(false);
  });

  it('keeps the exact distances the user did not move, and the switch type', async () => {
    const { sim, driver } = await board(0x8043, 'AK980 MAX', { hallEffect: true, rtPrecision: 1 });
    const mem = sim.memory.get(Cmd.GET_MAGNETIC_AXIS_RT)!;
    // Slot 5: switch type 3, unknown flag bit 4, 1.23 mm, Rapid Trigger 0.123 / 0.234 mm.
    mem.set([3, 0x10, 123, 0, 123, 0, 234, 0], 5 * 8);
    const now = (await driver.getActuations())[5]!;
    await driver.setActuations({ 5: { ...now, continuous: true } });
    expect([...mem.subarray(40, 48)]).toEqual([3, 0x11, 123, 0, 123, 0, 234, 0]);
  });

  it('sets the dead zones where the web driver offers them', async () => {
    const { driver } = await board(0x8043, 'AK980 MAX', { hallEffect: true });
    expect(driver.deadZoneRangeMm).toEqual({ min: 0, max: 0.5 });
    await driver.setGlobalDb({ pressDeadMm: 0.15, releaseDeadMm: 0.9 });
    expect(await driver.getGlobalDb()).toMatchObject({ pressDeadMm: 0.15, releaseDeadMm: 0.5 });
    const plain = await board(0x8047, 'AJAZZ KEYBOARD');
    expect(plain.driver.deadZoneRangeMm).toBeUndefined();
    await expect(plain.driver.getActuations()).rejects.toThrow(/magnetic/);
  });

  describe('keys', () => {
    const FN: [number, [number, number, number, number]][] = [
      [33, [13, 0, 0, 2]], // Q: Bluetooth 1
      [16, [13, 0, 0, 1]], // `: factory reset
      [90, [13, 0, 0, 13]], // ↑: lights brighter
    ];

    it('shows factory entries as defaults, and what the Fn layer does from the factory', async () => {
      const { sim, driver } = await board(0x8047, 'AJAZZ KEYBOARD', { factoryFn: FN });
      // Some firmware spells out every key's own function instead of leaving zeros.
      sim.memory.get(Cmd.GET_KEY)!.set([2, 0, 0x04, 0], 49 * 4);
      sim.memory.get(Cmd.GET_KEY)!.set([2, 0, 0x05, 0], 50 * 4);
      const base = await driver.getKeymap('base');
      expect(base.slots[49]).toEqual({ kind: 'default' });
      expect(base.slots[50]).toEqual({ kind: 'keyboard', usage: 5, modifiers: 0 });
      const fn = await driver.getKeymap('fn');
      expect(fn.slots[33]).toEqual({ kind: 'default' });
      expect(fn.factory?.[33]).toMatchObject({ kind: 'special', label: 'Bluetooth 1' });
    });

    it('offers the board’s own functions, never a reset, and only on the layers that have them', async () => {
      const { driver } = await board(0x8047, 'AJAZZ KEYBOARD', { factoryFn: FN });
      const labels = driver.getSpecialActions('fn').map((f) => f.label);
      expect(labels).toEqual(expect.arrayContaining(['Bluetooth 1', 'Lights brighter']));
      expect(labels.join()).not.toMatch(/reset|pair/i);
      const reset = { kind: 'special' as const, code: 0x0d000001 };
      const put = (slot: number, action: KeyAction) =>
        driver.setKeymap({ layer: 'fn', slots: { [slot]: action }, provenance: 'mirror' });
      await expect(put(34, reset)).rejects.toThrow(/Factory reset.*not offered/);
      await expect(put(34, { kind: 'raw', bytes: [13, 0, 0, 1] })).rejects.toThrow(/not offered/);
      await expect(put(1, { kind: 'keyboard', usage: 4, modifiers: 0 })).rejects.toThrow(/fixed/);
      const next = driver.getSpecialActions('fn')[0]!;
      await put(34, { kind: 'special', ...next });
      expect((await driver.getKeymap('fn')).slots[34]).toEqual({ kind: 'special', ...next });
      // Back to the factory function of a changed key.
      await put(33, { kind: 'keyboard', usage: 4, modifiers: 0 });
      await driver.restoreDefaults('fnLayer');
      const fn = await driver.getKeymap('fn');
      expect(Object.values(fn.slots).every((a) => a.kind === 'default')).toBe(true);
    });

    it('names both functions of a newer-firmware key', async () => {
      // Tap: Bluetooth 1, hold: pair it.
      const { driver } = await board(0x8803, 'AJAZZ AK980 V2 PRO', {
        frameVersion: 1,
        factoryFn: [[33, [0xa0, 0x05, 0x20, 0x00]]],
      });
      const fn = await driver.getKeymap('fn');
      expect(fn.factory?.[33]).toMatchObject({ label: 'Bluetooth 1, hold: Pair Bluetooth 1' });
      expect(driver.getSpecialActions('fn').map((f) => f.label)).toEqual(['Bluetooth 1']);
    });

    it('writes tap/hold and toggle keys, combinations and disabled keys', async () => {
      const { sim, driver } = await board(0x800c, 'AJAZZ KEYBOARD');
      expect(driver.getKeyActionKinds()).toEqual(
        expect.arrayContaining(['tap-hold', 'key-toggle', 'disabled']),
      );
      const slots: Record<number, KeyAction> = {
        48: { kind: 'tap-hold', tap: 0x29, hold: 0xe0, ms: 200 },
        49: { kind: 'key-toggle', usage: 0x04 },
        50: { kind: 'keyboard', usage: 0x06, modifiers: 0x03 },
        51: { kind: 'disabled' },
        52: { kind: 'keyboard', usage: 0xe1, modifiers: 0 },
      };
      await driver.setKeymap({ layer: 'base', slots, provenance: 'mirror' });
      expect((await driver.getKeymap()).slots).toMatchObject(slots);
      expect([...sim.memory.get(Cmd.GET_KEY)!.subarray(48 * 4, 53 * 4)]).toEqual([
        9, 0xe0, 0x29, 20, 10, 4, 0, 0, 7, 0xe0, 0xe1, 6, 2, 0, 0, 0, 2, 0, 0xe1, 0,
      ]);
    });

    it('changes only the edited keys, and says which keys were not kept', async () => {
      const { sim, driver } = await board(0x8043, 'AK980 MAX');
      const table = sim.memory.get(Cmd.GET_KEY)!;
      table.set([8, 3, 0, 0], 49 * 4); // a dynamic keystroke OpenKey does not edit
      table.set([13, 0, 0, 99], 85 * 4); // the Fn key's own entry, outside the layout
      const before = await driver.getKeymap();
      before.slots[50] = { kind: 'keyboard', usage: 0x05, modifiers: 0 };
      await driver.setKeymap(before);
      expect([...table.subarray(49 * 4, 51 * 4)]).toEqual([8, 3, 0, 0, 2, 0, 5, 0]);
      expect([...table.subarray(85 * 4, 86 * 4)]).toEqual([13, 0, 0, 99]);
      sim.keeps = false;
      before.slots[50] = { kind: 'default' };
      await expect(driver.setKeymap(before)).rejects.toThrow(/did not keep 1 key/);
    });

    it('draws the knob as three keys', async () => {
      const { driver } = await board(0x800d, 'AJAZZ SK98');
      const knob = driver.getLayout().keys.filter((k) => k.id.startsWith('knob-'));
      expect(knob.map((k) => [k.label, k.slot])).toEqual([
        ['↺', 14],
        ['●', 15],
        ['↻', 13],
      ]);
    });
  });

  describe('dynamic keystrokes', () => {
    const walkRun: KeyAction = {
      kind: 'dynamic',
      depths: [1.6, 3, 3, 1.6],
      keys: [
        { usage: 0x1a, stages: ['hold', 'hold', 'hold', 'none'] },
        { usage: 0xe1, stages: ['none', 'hold', 'none', 'none'] },
        { usage: 0x08, stages: ['none', 'none', 'none', 'tap'] },
      ],
    };
    const he = () => board(0x8043, 'AK980 MAX', { hallEffect: true, rtPrecision: 1 });
    const put = (driver: sonixAa55.SonixAa55Driver, slots: Record<number, KeyAction>) =>
      driver.setKeymap({ layer: 'base', slots, provenance: 'mirror' });

    it('are stored as the maker’s driver stores them, and read back', async () => {
      const { sim, driver } = await he();
      expect(driver.getKeyActionKinds()).toContain('dynamic');
      expect(driver.getKeyActionKinds('fn')).not.toContain('dynamic');
      await put(driver, { 34: walkRun });
      expect([...sim.memory.get(Cmd.GET_KEY)!.subarray(34 * 4, 35 * 4)]).toEqual([8, 0, 0, 0]);
      expect([...sim.memory.get(Cmd.GET_MAGNETIC_AXIS_DKS)!.subarray(0, 32)]).toEqual([
        ...[16, 30, 30, 16, 0, 0x1a, 0, 0xe1, 0, 0x08, 0, 0, 0x10, 0x30, 0x10, 0x04],
        ...new Array<number>(16).fill(0),
      ]);
      expect((await driver.getKeymap()).slots[34]).toEqual(walkRun);
    });

    it('keep their record when edited, and empty it once the key is an ordinary key', async () => {
      const { sim, driver } = await he();
      const store = sim.memory.get(Cmd.GET_MAGNETIC_AXIS_DKS)!;
      store.set([9, 9, 9, 9, 0, 4, 0, 0, 0, 0, 0, 0, 1], 0); // someone else's record
      await put(driver, { 34: walkRun, 50: walkRun });
      const deeper: KeyAction = { ...walkRun, depths: [1, 2.5, 2.5, 1] };
      await put(driver, { 34: deeper });
      const now = (await driver.getKeymap()).slots;
      expect([now[34], now[50]]).toEqual([deeper, walkRun]);
      expect(store[0]).toBe(9);
      expect([store[16], store[32], store[48]]).toEqual([10, 16, 0]);
      sim.writes.length = 0;
      await put(driver, { 34: { kind: 'default' } });
      // The key first, its record after it: no key ever points at an empty record.
      const order = sim.writes.map((w) => w.cmd).filter((c, i, all) => c !== all[i - 1]);
      expect(order).toEqual([Cmd.SET_KEY, Cmd.SET_MAGNETIC_AXIS_DKS]);
      expect([store[0], store[16], store[32]]).toEqual([9, 0, 16]);
    });

    it('swap between keys in one go, and split when two keys share a record', async () => {
      const { sim, driver } = await he();
      const other: KeyAction = { ...walkRun, depths: [0.5, 1, 1, 0.5] };
      await put(driver, { 34: walkRun, 50: other });
      await put(driver, { 34: other, 50: walkRun });
      let now = (await driver.getKeymap()).slots;
      expect([now[34], now[50]]).toEqual([other, walkRun]);
      sim.memory.get(Cmd.GET_KEY)!.set([8, 0, 0, 0], 50 * 4); // both keys on record 0
      await put(driver, { 50: walkRun });
      now = (await driver.getKeymap()).slots;
      expect([now[34], now[50]]).toEqual([other, walkRun]);
    });

    it('leave a record alone that holds something OpenKey does not know', async () => {
      const { sim, driver } = await he();
      const store = sim.memory.get(Cmd.GET_MAGNETIC_AXIS_DKS)!;
      store.set([16, 30, 30, 16, 2, 0x1a, 0, 0, 0, 0, 0, 0, 1, 0, 0, 0], 32);
      sim.memory.get(Cmd.GET_KEY)!.set([8, 2, 0, 0], 34 * 4);
      const before = await driver.getKeymap();
      expect(before.slots[34]).toMatchObject({ kind: 'raw', label: 'Dynamic keystroke 3' });
      const kept = [...store];
      before.slots[50] = { kind: 'keyboard', usage: 5, modifiers: 0 };
      await driver.setKeymap(before);
      expect([...store]).toEqual(kept);
      expect(sim.memory.get(Cmd.GET_KEY)![34 * 4]).toBe(8);
    });

    it('refuse what the switches cannot do, before anything is sent', async () => {
      const { sim, driver } = await he();
      sim.writes.length = 0;
      const bad = (x: Partial<typeof walkRun>) =>
        put(driver, { 34: { ...walkRun, ...x } as KeyAction });
      await expect(bad({ depths: [3, 1.6, 1.6, 3] })).rejects.toThrow(/below the first/);
      await expect(bad({ depths: [1, 5, 5, 1] })).rejects.toThrow(/travel/);
      await expect(bad({ keys: [] })).rejects.toThrow(/one to four/);
      await expect(
        bad({ keys: [{ usage: 4, stages: ['tap', 'none', 'none', 'hold'] }] }),
      ).rejects.toThrow(/after the last depth/);
      expect(sim.writes).toEqual([]);
      const plain = await board(0x800c, 'AJAZZ KEYBOARD');
      expect(plain.driver.getKeyActionKinds()).not.toContain('dynamic');
      await expect(put(plain.driver, { 34: walkRun })).rejects.toThrow(/no dynamic keystrokes/);
    });

    it('say so when the keyboard forgets them', async () => {
      const { sim, driver } = await he();
      sim.keeps = false;
      await expect(put(driver, { 34: walkRun })).rejects.toThrow(/did not keep 1 key/);
    });
  });

  describe('SOCD pairs', () => {
    const [A, D] = [0x04, 0x07];

    it('gives both keys the same switch settings, then writes the pair', async () => {
      const { sim, driver } = await board(0x8043, 'AK980 MAX', { hallEffect: true });
      await driver.setActuations({
        49: { actuationPoint: 64, rtDown: 13, rtUp: 13, continuous: false },
      });
      await driver.setSocdPair(A, D, 'last-input');
      expect(await driver.getSocdPairs()).toEqual([{ a: A, b: D, mode: 'last-input' }]);
      const [a, d] = [(await driver.getActuations())[49], (await driver.getActuations())[51]];
      expect(d).toEqual(a);
      const table = sim.memory.get(Cmd.GET_KEY)!;
      expect([...table.subarray(49 * 4, 50 * 4)]).toEqual([11, 3, A, D]);
      expect([...table.subarray(51 * 4, 52 * 4)]).toEqual([11, 3, A, D]);
      await driver.setSocdPair(A, D, 'off');
      expect(await driver.getSocdPairs()).toEqual([]);
    });

    it('works without magnetic switches, and frees the old partner', async () => {
      const { driver } = await board(0x800c, 'AJAZZ KEYBOARD');
      await driver.setSocdPair(A, D, 'neutral');
      await driver.setSocdPair(A, 0x16, 'key-a');
      expect(await driver.getSocdPairs()).toEqual([{ a: A, b: 0x16, mode: 'key-a' }]);
      expect((await driver.getKeymap()).slots[51]).toEqual({ kind: 'default' });
    });

    it('refuses to change one key of a pair alone', async () => {
      const { driver } = await board(0x800c, 'AJAZZ KEYBOARD');
      await driver.setSocdPair(A, D, 'neutral');
      const set = (slots: Record<number, KeyAction>) =>
        driver.setKeymap({ layer: 'base', slots, provenance: 'mirror' });
      const b: KeyAction = { kind: 'keyboard', usage: 5, modifiers: 0 };
      await expect(set({ 49: b })).rejects.toThrow(/work as a pair/);
      await expect(set({ 52: { kind: 'raw', bytes: [11, 1, 9, 10] } })).rejects.toThrow(
        /second key of its pair/,
      );
      await set({ 49: b, 51: b });
      expect(await driver.getSocdPairs()).toEqual([]);
    });

    it('is not offered on a board without it', async () => {
      const { driver } = await board(0x8047, 'AJAZZ KEYBOARD');
      expect(driver.socdPairs).toBe(false);
      await expect(driver.setSocdPair(A, D, 'neutral')).rejects.toThrow(/no key pairs/);
    });
  });

  describe('lighting', () => {
    it('gives back the written colour when the firmware answers white and multicolour', async () => {
      const { driver } = await board(0x8043, 'AK980 MAX', { masksColor: true });
      const wrote = {
        effect: 2,
        color: { r: 10, g: 20, b: 30 },
        colorful: false,
        brightness: 4,
        speed: 2,
        direction: 'right' as const,
      };
      await driver.setRgbConfig(wrote);
      expect(await driver.getRgbConfig()).toEqual(wrote);
    });

    it('offers each board its own effects', async () => {
      const mk87 = (await board(0x8047, 'AJAZZ KEYBOARD')).driver;
      const ids = mk87.getRgbEffects().effects.map((e) => e.id);
      expect(ids).toEqual(expect.arrayContaining([1, 19]));
      await expect(
        mk87.setRgbConfig({ ...(await mk87.getRgbConfig()), effect: 200 }),
      ).rejects.toThrow(/not offered/);
    });

    it('changes single keys of the colour table and shows it', async () => {
      const { sim, driver } = await board(0x8043, 'AK980 MAX');
      sim.memory.get(Cmd.GET_CUSTOM_LED_DATA)!.set([49, 1, 2, 3], 49 * 4);
      await driver.setPerKeyRgb({ 50: { r: 9, g: 8, b: 7 } });
      const now = await driver.getPerKeyRgb();
      expect([now[49], now[50]]).toEqual([
        { r: 1, g: 2, b: 3 },
        { r: 9, g: 8, b: 7 },
      ]);
      expect((await driver.getRgbConfig()).effect).toBe(128);
    });

    it('sets the light box where a board has one', async () => {
      const { sim, driver } = await board(0x8019, 'AJAZZ KEYBOARD');
      expect(driver.getCapabilities().lightZones.write).toBe(true);
      await driver.setLightZones([{ id: 'light-box', color: { r: 200, g: 100, b: 50 } }]);
      expect((await driver.getLightZones())[0]!.color).toEqual({ r: 200, g: 100, b: 50 });
      const box = sim.memory.get(Cmd.GET_LIGHT_BOX)!;
      // Rainbow off; mode, brightness and speed as before.
      expect([box[0], box[8], box[9], box[10]]).toEqual([1, 0, 9, 10]);
    });

    it('offers no lighting on a board without lights', async () => {
      const caps = (await board(0x80b9, 'AK820 MAX Lightles')).driver.getCapabilities();
      expect([caps.rgb.write, caps.perKeyRgb.write, caps.keymap.write]).toEqual([
        false,
        false,
        true,
      ]);
    });
  });

  describe('2.4 GHz receivers', () => {
    const receiver = (productId: number, productName: string, relays: [number, number]) =>
      new sonixAa55.SonixAa55Simulator({ vendorId: 0x0c45, productId, productName }, undefined, {
        relays,
        page: 0xff60,
        reportSize: 32,
        settings: { 3: 10 },
      });

    it('asks the receiver which keyboard is behind it', async () => {
      const { detection, driver } = await open(receiver(0xfefe, '2.4G Dongle', [1, 18]));
      expect(detection.selected).toMatchObject({
        protocolId: 'sonix-aa55',
        identification: 'identified',
      });
      expect((await driver.getDeviceInfo()).model).toBe('AJAZZ MK87 (2.4 GHz receiver)');
      expect(driver.transport).toBe('2.4ghz');
      expect(driver.getLayout().keys).toHaveLength(87);
      await driver.setKeymap({
        layer: 'base',
        slots: { 48: { kind: 'keyboard', usage: 0x29, modifiers: 0 } },
        provenance: 'mirror',
      });
      expect((await driver.getKeymap()).slots[48]).toMatchObject({ usage: 0x29 });
      await driver.setSystemSettings({ sleepTime: 30 });
      expect((await driver.getSystemSettings()).sleepTime).toBe(30);
    });

    it('does not take a receiver whose keyboard AJAZZ does not list', async () => {
      const sim = receiver(0xfefe, '2.4G Dongle', [1, 999]);
      const r = await createDefaultRegistry().detect(sim.device.group(), { level: 'handshake' });
      const c = r.candidates.find((x) => x.protocol.id === 'sonix-aa55')!;
      expect(c.probe).toMatchObject({ status: 'fail', identified: false });
      expect(sim.writes).toEqual([]);
    });

    it('keeps the receiver’s own rate in hertz', async () => {
      const sim = new sonixAa55.SonixAa55Simulator(
        { vendorId: 0x0c45, productId: 0xfef9, productName: 'HS USB Dongle' },
        undefined,
        { relays: [1, 103], settings: { 18: 0xe8, 19: 0x03 } },
      );
      const { driver } = await open(sim);
      expect(await driver.getPollingRate()).toBe(1000);
      await driver.setPollingRate(8000);
      const g = sim.memory.get(Cmd.GET_GAME_MODE)!;
      expect([g[5], g[18]! | (g[19]! << 8)]).toEqual([3, 8000]);
    });
  });

  it('accepts keyboards that answer every packet with address 0', async () => {
    const { driver } = await board(0x8043, 'AK980 MAX', { noAddress: true, reportSize: 32 });
    expect(Object.keys((await driver.getKeymap()).slots).length).toBeGreaterThan(90);
  });

  it('offers nothing but its identity while the keyboard waits for a firmware update', async () => {
    const { sim, driver } = await board(0x8043, 'AK980 MAX', { firmwareStatus: 1 });
    const caps = driver.getCapabilities();
    expect(Object.values(caps).some((f) => f.write)).toBe(false);
    await expect(driver.getKeymap()).rejects.toThrow(/firmware update/);
    expect(sim.device.traffic.every((t) => t.data[1] === Cmd.GET_DEVICE_INFO)).toBe(true);
  });

  it('counts macro space like the web driver: 512 bytes unless the keyboard’s number is valid', async () => {
    const space = async (opts: sonixAa55.SonixAa55SimOptions) =>
      (await board(0x8047, 'AJAZZ KEYBOARD', opts)).driver.getMacroLimits().storageBytes - 400;
    expect(await space({ macroSpace: 37376 })).toBe(512);
    expect(await space({ macroSpace: 3072, macroSpaceValid: true })).toBe(3072);
  });

  it('knows the screen of each board, and that some units have none', async () => {
    const size = async (tftDirection: number) =>
      (await board(0x8029, 'AK980 PRO', { tftDirection })).driver.getTftInfo();
    expect(await size(0)).toMatchObject({ width: 240, height: 135 });
    expect(await size(1)).toMatchObject({ width: 135, height: 240 });
    await expect(size(255)).rejects.toThrow(/TFT/);
  });

  it('asks before talking to a board AJAZZ lists under another name', async () => {
    const sim = new sonixAa55.SonixAa55Simulator({
      vendorId: 0x0c45,
      productId: 0x8043,
      productName: 'Some keyboard',
    });
    const r = await createDefaultRegistry().detect(sim.device.group(), { level: 'handshake' });
    expect(r.candidates.find((c) => c.protocol.id === 'sonix-aa55')!.consent).toMatchObject({
      required: true,
      granted: false,
    });
    expect(sim.device.traffic).toEqual([]);
  });
});
