import { describe, expect, it } from 'vitest';
import {
  Evidence,
  MemoryStateStore,
  ProtocolError,
  ReadbackMismatchError,
  TimeoutError,
  travelScale,
  withGaps,
} from '@openkey/core';
import type { KeyAction, LayerId, Macro } from '@openkey/core';
import { connectKeyboard, createDefaultRegistry, photonLink } from '@openkey/protocols';
import { noSleep } from '../helpers.js';

const {
  Cmd,
  EFFECT_OFF,
  PHOTONLINK_PROTOCOL_ID,
  PhotonLinkSession,
  PhotonLinkSimulator,
  Sub,
  WIN60_SE,
  bitStages,
  photonLinkProtocol,
  stageBits,
} = photonLink;

async function open(sim = new PhotonLinkSimulator()) {
  const res = await connectKeyboard(sim.device.group(), {
    registry: createDefaultRegistry(),
    level: 'handshake',
    store: new MemoryStateStore(),
    cmdDelayMs: 0,
    sleep: noSleep,
  });
  const driver = res.driver as photonLink.PhotonLinkDriver;
  const slot = (usage: number) => driver.getLayout().keys.find((k) => k.usage === usage)!.slot;
  const set = (key: number, action: KeyAction, layer: LayerId = 'base') =>
    driver.setKeymap({ layer, slots: { [key]: action }, provenance: 'device' });
  const get = async (key: number, layer: LayerId = 'base') =>
    (await driver.getKeymap(layer)).slots[key];
  return { sim, driver, res, slot, set, get };
}
const [A, B, C, D, S, W, SPACE] = [0x04, 0x05, 0x06, 0x07, 0x16, 0x1a, 0x2c];
const at = (slot: number) => Math.floor(slot / 14) * 16 + (slot % 14);
/** Every write command the keyboard got, without the reads. */
const writes = (sim: InstanceType<typeof PhotonLinkSimulator>) =>
  sim.device.traffic
    .filter((t) => t.op === 'output')
    .map((t) => t.data)
    .filter((d) => {
      if (d[1] === Cmd.KEY) return d[d[2] === Sub.KEY_DEFINE ? 6 : d[2] === Sub.KEY_SWITCH ? 5 : 3];
      return d[1] === Cmd.LIGHT ? d[4] : d[1] === Cmd.SWITCH ? d[3] : 0;
    });

describe('AULA WIN 60 SE (PhotonLink)', () => {
  it('is found by its USB number and not taken for the generic AULA family (issue #27)', async () => {
    const { driver, res } = await open();
    expect(res.detection.selected?.protocolId).toBe(PHOTONLINK_PROTOCOL_ID);
    const info = await driver.getDeviceInfo();
    expect(info.model).toBe('AULA WIN 60 SE');
    expect(info.firmware).toMatchObject({ version: '1.0.4.2', confidence: Evidence.OBSERVED });
    // The serial number and board number the keyboard also sends go nowhere.
    expect(JSON.stringify([info, res.detection])).not.toMatch(/0102030405060708|1,2,3,4,5,6,7,8/);
    await driver.disconnect();
  });

  it('leaves other keyboards of the maker alone', () => {
    for (const productId of [0x291b, 0x2920, 0x1234]) {
      const group = new PhotonLinkSimulator({
        vendorId: 0x38a6,
        productId,
        productName: '?',
      }).device.group();
      expect(photonLinkProtocol.match(group).applicable).toBe(false);
      expect(photonLinkProtocol.probePlan.autoConsent(group).auto).toBe(false);
    }
  });

  it('stops at a keyboard that waits for firmware or has other rows', async () => {
    const waiting = new PhotonLinkSimulator();
    waiting.running = false;
    await expect(open(waiting)).rejects.toThrow(/did not confirm|none passed/);
    // No other family tries its commands on it either.
    const detected = await createDefaultRegistry().detect(waiting.device.group(), {
      level: 'handshake',
      consent: ['sonix-aa55'],
    });
    expect(detected.candidates.filter((c) => c.match.applicable)).toHaveLength(1);
    expect(new Set(waiting.commands)).toEqual(new Set(['1/1']));
    const other = new PhotonLinkSimulator(undefined, { ...WIN60_SE, rows: 6 });
    await expect(open(other)).rejects.toThrow(/6 × 14/);
    expect(writes(other)).toHaveLength(0);
  });

  it('draws 61 keys, each with a place of its own', async () => {
    const { driver } = await open();
    const { keys } = driver.getLayout();
    expect(keys).toHaveLength(61);
    expect(new Set(keys.map((k) => k.slot)).size).toBe(61);
    expect(Math.min(...keys.map((k) => k.slot))).toBe(0);
    const { slots } = await driver.getKeymap();
    expect(Object.values(slots).every((a) => a.kind === 'default')).toBe(true);
  });

  it('never sends a command that is not on its list', async () => {
    const { sim } = await open();
    const s = new PhotonLinkSession(
      await sim.device.group().openInterface(sim.device.specs[0]!.info),
    );
    const before = sim.commands.length;
    for (const [cmd, sub, ...args] of [
      [1, 2],
      [1, 3],
      [1, 4],
      [2, 0],
      [2, 1],
      [0x50, 1],
      [0xff, 1],
      [7, 1, 1, 1, 1],
      [7, 1, 0, 1],
      [7, 1, 1, 3, 1],
    ] as [number, number, ...number[]][])
      await expect(s.request(cmd, sub, ...args)).rejects.toBeInstanceOf(ProtocolError);
    expect(sim.commands).toHaveLength(before);
  });

  it('gives up on a question without an answer and ignores the late one', async () => {
    const { sim } = await open();
    const t = await sim.device.group().openInterface(sim.device.specs[0]!.info);
    const s = new PhotonLinkSession(t, { timeoutMs: 20, id: 0xfe });
    sim.silent.add('3/2');
    await expect(s.request(3, 2)).rejects.toBeInstanceOf(TimeoutError);
    sim.silent.clear();
    const r = await s.request(3, 2);
    // FF is what the keyboard says by itself, so the number after FE is 1.
    expect([r[0], r[3]! * 256 + r[4]!]).toEqual([1, 100]);
  });

  describe('keys', () => {
    it('stores every kind of key and puts the factory key back', async () => {
      const { sim, slot, set, get } = await open();
      const [codes, key] = [sim.codes.slice(), slot(B)];
      const plain: KeyAction[] = [
        { kind: 'keyboard', usage: C, modifiers: 0 },
        { kind: 'keyboard', usage: 0xe4, modifiers: 0 },
        { kind: 'consumer', usage: 0x192 },
        { kind: 'mouse', action: 'back' },
        { kind: 'mouse', action: 'wheel-down' },
        { kind: 'special', code: 0xf30f, label: 'Rapid Trigger on or off' },
        { kind: 'macro', index: 2, mode: 'repeat', repeat: 5 },
        { kind: 'macro', index: 2, mode: 'once', repeat: 1 },
        { kind: 'macro', index: 3, mode: 'toggle', repeat: 1 },
        { kind: 'macro', index: 4, mode: 'while-held', repeat: 1 },
      ];
      const main: KeyAction[] = [
        { kind: 'disabled' },
        { kind: 'keyboard', usage: C, modifiers: 0x05 },
        { kind: 'keyboard', usage: 0, modifiers: 0x03 },
        { kind: 'tap-hold', tap: A, hold: 0xe0, ms: 200 },
        { kind: 'key-toggle', usage: W },
        {
          kind: 'dynamic',
          depths: [0.8, 2.5, 2.5, 0.8],
          keys: [
            { usage: A, stages: ['hold', 'hold', 'none', 'none'] },
            { usage: 0xe1, stages: ['none', 'tap', 'hold', 'tap'] },
          ],
        },
      ];
      for (const layer of ['base', 'fn', 'layer3'] as const)
        for (const action of [...plain, ...(layer === 'base' ? main : [])]) {
          await set(key, action, layer);
          expect(await get(key, layer), `${layer}: ${JSON.stringify(action)}`).toEqual(action);
        }
      for (const layer of ['base', 'fn', 'layer3'] as const)
        await set(key, { kind: 'default' }, layer);
      expect(sim.codes).toEqual(codes);
      expect(sim.records.size).toBe(0);
    });

    it('uses the byte order of the maker’s app', async () => {
      const { sim, slot, set } = await open();
      const key = slot(D);
      const record = async (action: KeyAction, length: number) => {
        await set(key, action);
        return sim.records.get(at(key))!.slice(0, length);
      };
      expect(await record({ kind: 'tap-hold', tap: A, hold: 0xe0, ms: 300 }, 7)).toEqual([
        0xe6, 0x10, 0xe0, 0x10, 0x04, 0x01, 0x2c,
      ]);
      expect(await record({ kind: 'keyboard', usage: C, modifiers: 1 }, 6)).toEqual([
        0xc0, 1, 0x10, 0xe0, 0x10, 0x06,
      ]);
      expect(
        await record(
          {
            kind: 'dynamic',
            depths: [1, 3, 3, 1],
            keys: [{ usage: A, stages: ['hold', 'hold', 'hold', 'none'] }],
          },
          13,
        ),
      ).toEqual([0xe3, 0x03, 0xe8, 0x0b, 0xb8, 0x10, 0x04, 0, 0xee, 0, 0, 0, 0]);
    });

    it('knows the bits of a dynamic keystroke both ways', () => {
      expect(stageBits(['tap', 'none', 'none', 'tap'])).toBe(0x09);
      expect(stageBits(['hold', 'tap', 'none', 'none'])).toBe(0x84);
      expect(stageBits(['none', 'hold', 'hold', 'tap'])).toBe(0x67);
      expect(() => stageBits(['none', 'none', 'none', 'hold'])).toThrow(ProtocolError);
      // Two holds that touch are not one long hold: OpenKey has no words for it and keeps the bytes.
      expect(bitStages(0xc0)).toBeNull();
      for (let bits = 0; bits < 256; bits++) {
        const stages = bitStages(bits);
        if (stages) expect(stageBits(stages)).toBe(bits);
      }
    });

    it('sends only the keys that change, and all of them or none', async () => {
      const { sim, driver, slot } = await open();
      const { slots } = await driver.getKeymap();
      sim.device.traffic.length = 0;
      await driver.setKeymap({ layer: 'base', slots, provenance: 'device' });
      expect(writes(sim)).toHaveLength(0);
      slots[slot(A)] = { kind: 'keyboard', usage: B, modifiers: 0 };
      await driver.setKeymap({ layer: 'base', slots, provenance: 'device' });
      expect(writes(sim)).toHaveLength(1);
      sim.device.traffic.length = 0;
      slots[slot(B)] = { kind: 'disabled' };
      slots[slot(C)] = { kind: 'consumer', usage: 0x2000 };
      await expect(
        driver.setKeymap({ layer: 'base', slots, provenance: 'device' }),
      ).rejects.toBeInstanceOf(ProtocolError);
      expect(writes(sim)).toHaveLength(0);
    });

    it('shows the functions on Fn and says what cannot go there', async () => {
      const { slot, set, get } = await open();
      expect(await get(slot(0x1e), 'fn')).toEqual({ kind: 'keyboard', usage: 0x3a, modifiers: 0 });
      expect(await get(slot(A), 'fn')).toEqual({
        kind: 'special',
        code: 0xf805,
        label: 'Next lighting effect',
      });
      expect(await get(slot(B), 'fn')).toEqual({ kind: 'default' });
      await expect(
        set(slot(B), { kind: 'keyboard', usage: C, modifiers: 1 }, 'fn'),
      ).rejects.toThrow(/main layer/);
    });

    it('never puts reset, restart or calibration on a key, and shows them when they are there', async () => {
      const { sim, slot, set, get } = await open();
      for (const code of [0xf300, 0xf301, 0xf305]) {
        const bytes = [code >> 8, code & 0xff];
        await expect(set(slot(A), { kind: 'raw', bytes })).rejects.toThrow(/never/);
        await expect(set(slot(A), { kind: 'special', code })).rejects.toThrow(ProtocolError);
        sim.codes[at(slot(A))] = code;
        expect(await get(slot(A))).toMatchObject({ kind: 'raw', bytes });
      }
    });

    it('keeps settings of the maker’s app byte for byte', async () => {
      const { sim, slot, set, get } = await open();
      const web = [0xeb, 3, 0x61, 0x2e, 0x62];
      sim.records.set(at(slot(A)), web);
      const now = await get(slot(A));
      expect(now).toEqual({ kind: 'raw', bytes: web, label: 'Web page' });
      await set(slot(B), now!);
      expect(sim.records.get(at(slot(B)))!.slice(0, 5)).toEqual(web);
    });

    it('says when a key was not kept', async () => {
      const { sim, slot, set } = await open();
      sim.frozen.add('4/1');
      await expect(set(slot(A), { kind: 'disabled' })).rejects.toBeInstanceOf(
        ReadbackMismatchError,
      );
    });

    it('arranges Alt and Win as the Mac switch says', async () => {
      const sim = new PhotonLinkSimulator();
      sim.settings[8] = 1;
      WIN60_SE.matrix.mac[4]!.forEach((u, col) => {
        if (u >= 224 && u < 232) sim.codes[64 + col] = 0x1000 | u;
      });
      const { driver, get } = await open(sim);
      expect(await get(57)).toEqual({ kind: 'default' });
      expect((await driver.getKeymap()).factory?.[57]).toMatchObject({ usage: 226 });
    });
  });

  describe('key pairs', () => {
    it('makes, changes and removes a pair', async () => {
      const { sim, driver, slot, get } = await open();
      await driver.setSocdPair(A, D, 'last-input');
      expect(await driver.getSocdPairs()).toEqual([{ a: A, b: D, mode: 'last-input' }]);
      expect(await get(slot(D))).toMatchObject({
        kind: 'raw',
        label: 'SOCD A + D (last key wins)',
      });
      const [first, second] = [slot(A), slot(D)].map((s) => [Math.floor(s / 14), s % 14]);
      expect(sim.records.get(at(slot(A)))!.slice(0, 13)).toEqual([
        ...[0xea, ...first!, ...second!],
        ...[0x10, 0x04, 0x10, 0x07, 0, 0, 0, 0],
      ]);
      // A waiting time set in the maker's app stays when only the mode changes.
      sim.records.get(at(slot(A)))![12] = 20;
      await driver.setSocdPair(A, D, 'neutral');
      expect(sim.records.get(at(slot(D)))!.slice(9, 13)).toEqual([0, 3, 0, 20]);
      await driver.setSocdPair(A, D, 'off');
      expect(await driver.getSocdPairs()).toEqual([]);
      expect(await get(slot(A))).toEqual({ kind: 'default' });
    });

    it('frees the partner of a key that gets another function', async () => {
      const { sim, driver, slot, set } = await open();
      await driver.setSocdPair(W, S, 'key-b');
      await set(slot(W), { kind: 'keyboard', usage: B, modifiers: 0 });
      expect(sim.records.size).toBe(0);
      await driver.setSocdPair(W, S, 'key-a');
      await driver.setSocdPair(A, S, 'key-a');
      expect(await driver.getSocdPairs()).toEqual([{ a: A, b: S, mode: 'key-a' }]);
      expect(sim.records.has(at(slot(W)))).toBe(false);
    });

    it('restores a pair from a backup, but never copies it to other keys', async () => {
      const { sim, driver, slot, set } = await open();
      await driver.setSocdPair(A, D, 'key-a');
      const backup = await driver.getKeymap();
      await driver.setSocdPair(A, D, 'off');
      await driver.setKeymap(backup);
      expect(await driver.getSocdPairs()).toEqual([{ a: A, b: D, mode: 'key-a' }]);
      sim.device.traffic.length = 0;
      await expect(set(slot(B), backup.slots[slot(A)]!)).rejects.toThrow(/cannot be copied/);
      expect(writes(sim)).toHaveLength(0);
    });
  });

  describe('macros', () => {
    const macro = (index: number, presses: number): Macro => ({
      index,
      name: `Macro ${index}`,
      events: Array.from({ length: presses }, (_, i) => [
        { type: 'key' as const, usage: i % 2 ? 0xe1 : A, down: true },
        { type: 'delay' as const, ms: 30 },
        { type: 'key' as const, usage: i % 2 ? 0xe1 : A, down: false },
        { type: 'delay' as const, ms: 400 },
      ]).flat(),
    });

    it('come back as they were sent, over more than one packet', async () => {
      const { sim, driver } = await open();
      const mouse: Macro = {
        index: 15,
        events: [
          { type: 'mouse', button: 'right', down: true },
          { type: 'delay', ms: 32767 },
          { type: 'mouse', button: 'right', down: false },
          { type: 'delay', ms: 10 },
        ],
      };
      await driver.setMacros([macro(0, 20), mouse]);
      expect(await driver.getMacros()).toEqual([macro(0, 20), mouse]);
      expect(sim.macroInfo[0]).toEqual([0, 0, 40, 0, 1]);
      expect([...sim.macroSteps.subarray(0, 8)]).toEqual([0x80, 30, 0x10, 4, 1, 0x90, 0x10, 4]);
      await driver.setMacros([mouse]);
      expect(await driver.getMacros()).toEqual([mouse]);
    });

    it('have the shortest wait after a key that gives none', async () => {
      const { driver } = await open();
      const { gapMs } = driver.getMacroLimits();
      const m: Macro = {
        index: 0,
        events: [
          { type: 'key', usage: A, down: true },
          { type: 'delay', ms: 20 },
          { type: 'delay', ms: 30 },
          { type: 'key', usage: A, down: false },
        ],
      };
      await driver.setMacros([m]);
      const [back] = await driver.getMacros();
      expect(back).toEqual(withGaps(m, gapMs));
      expect(back!.events.filter((e) => e.type === 'delay').map((e) => e.ms)).toEqual([50, 10]);
    });

    it('keep how they repeat, which all their keys share', async () => {
      const { sim, driver, slot, set, get } = await open();
      await set(slot(A), { kind: 'macro', index: 1, mode: 'toggle', repeat: 1 });
      await driver.setMacros([macro(1, 1)]);
      expect(await get(slot(A))).toMatchObject({ mode: 'toggle' });
      await expect(
        driver.setKeymap({
          layer: 'base',
          slots: {
            [slot(A)]: { kind: 'macro', index: 1, mode: 'toggle', repeat: 1 },
            [slot(B)]: { kind: 'macro', index: 1, mode: 'once', repeat: 1 },
          },
          provenance: 'device',
        }),
      ).rejects.toThrow(/two keys/);
      sim.macroInfo[1]![0] = 3;
      expect(await get(slot(A))).toMatchObject({
        kind: 'raw',
        label: expect.stringMatching(/^Macro 2/),
      });
    });

    it('are left alone where OpenKey cannot show them', async () => {
      const { sim, driver } = await open();
      sim.macroInfo[4] = [0, 0, 1, 0, 1];
      sim.macroSteps.set([0x80, 10, 0x24, 0], 4 * 80 * 4);
      const steps = sim.macroSteps.slice(4 * 80 * 4, 5 * 80 * 4);
      await driver.setMacros([macro(0, 1)]);
      expect(sim.macroSteps.slice(4 * 80 * 4, 5 * 80 * 4)).toEqual(steps);
      await expect(driver.setMacros([macro(0, 2), macro(4, 1)])).rejects.toThrow(/Macro 5/);
      expect(await driver.getMacros()).toEqual([macro(0, 1)]);
    });

    it('refuse what does not fit', async () => {
      const { driver } = await open();
      await expect(driver.setMacros([macro(0, 41)])).rejects.toThrow(/holds 80/);
      await expect(driver.setMacros([macro(16, 1)])).rejects.toThrow(/invalid/);
    });
  });

  describe('lighting', () => {
    it('reads and writes the effect with its two colours', async () => {
      const { sim, driver } = await open();
      expect(await driver.getRgbConfig()).toMatchObject({
        effect: 1,
        brightness: 80,
        speed: 60,
        color: { r: 255, g: 60, b: 30 },
        color2: { r: 30, g: 120, b: 255 },
      });
      sim.palette.push(1, 2, 3);
      sim.global[3] = 0x16;
      const next = {
        effect: 5,
        brightness: 40,
        speed: 100,
        direction: 'left' as const,
        colorful: false,
        color: { r: 9, g: 8, b: 7 },
        color2: { r: 6, g: 5, b: 4 },
      };
      await driver.setRgbConfig(next);
      expect(await driver.getRgbConfig()).toEqual(next);
      expect([...sim.effect]).toEqual([1, 5, 1, 40, 100]);
      // The third colour, the second light switch and the sleep time stay; the animation stops.
      expect(sim.palette).toEqual([9, 8, 7, 6, 5, 4, 1, 2, 3]);
      expect([...sim.global]).toEqual([0, 0, 0, 6, 0, 5]);
      await driver.setRgbConfig({ ...next, effect: EFFECT_OFF });
      expect((await driver.getRgbConfig()).effect).toBe(EFFECT_OFF);
      expect([...sim.effect]).toEqual([0, 5, 1, 40, 100]);
      await expect(driver.setRgbConfig({ ...next, effect: 20 })).rejects.toThrow(ProtocolError);
    });

    it('says when an effect was not kept', async () => {
      const { sim, driver } = await open();
      sim.frozen.add('6/2');
      const now = await driver.getRgbConfig();
      await expect(driver.setRgbConfig({ ...now, effect: 3 })).rejects.toBeInstanceOf(
        ReadbackMismatchError,
      );
    });

    it('colours single keys and all lights below Space', async () => {
      const { sim, driver, slot } = await open();
      const red = { r: 255, g: 0, b: 0 };
      await driver.setPerKeyRgb({ [slot(A)]: red, [slot(SPACE)]: red });
      expect([...sim.leds.keys()].sort()).toEqual(['2/1/1', '4/4/2', '4/6/1', '4/8/2']);
      expect(await driver.getPerKeyRgb()).toEqual({ [slot(A)]: red, [slot(SPACE)]: red });
      const all = Object.fromEntries(driver.getLayout().keys.map((k) => [k.light!, red]));
      await driver.setPerKeyRgb(all);
      expect(sim.leds.size).toBe(63);
      expect(driver.getCapabilities().perKeyRgb.read).toBe('mirror');
    });
  });

  it('reads and writes the settings, and sends only what changed', async () => {
    const { sim, driver } = await open();
    expect(await driver.getSystemSettings()).toEqual({
      disableWinKey: false,
      pollingRateHz: 1000,
      sleepTime: 5,
    });
    sim.device.traffic.length = 0;
    await driver.setSystemSettings({ disableWinKey: true, pollingRateHz: 1000, sleepTime: 5 });
    expect(writes(sim)).toHaveLength(1);
    await driver.setSystemSettings({ sleepTime: 0, pollingRateHz: 8000 });
    expect([sim.settings[2], sim.settings[6], sim.global[5]]).toEqual([1, 0, 0]);
    await expect(driver.setPollingRate(3000)).rejects.toThrow(ProtocolError);
    sim.frozen.add('7/1');
    await expect(driver.setPollingRate(500)).rejects.toBeInstanceOf(ReadbackMismatchError);
  });

  describe('switches', () => {
    const property = (sim: InstanceType<typeof PhotonLinkSimulator>, slot: number) => {
      const b = sim.switches.subarray(at(slot) * 32);
      return Array.from({ length: 12 }, (_, i) => (i ? b[i * 2 - 1]! * 256 + b[i * 2]! : b[0]!));
    };

    it('change one key and keep everything else of it', async () => {
      const { sim, driver, slot } = await open();
      const { fromStep, toStep, mm } = travelScale(driver.travelMm);
      const [key, other] = [slot(W), property(sim, slot(S))];
      expect(property(sim, key)).toEqual([0, 3, 1200, 100, 200, 0, 0, 1000, 300, 300, 3400, 900]);
      const all = await driver.getActuations();
      expect(all).toHaveLength(70);
      expect(all.filter((a) => a.locked)).toHaveLength(9);
      expect(mm(toStep(all[key]!.actuationPoint))).toBe(1.2);
      const next = {
        actuationPoint: fromStep(40),
        rtDown: fromStep(10),
        rtUp: fromStep(15),
        continuous: false,
      };
      await driver.setActuations({ [key]: next });
      expect((await driver.getActuations())[key]).toEqual(next);
      expect(property(sim, key)).toEqual([1, 3, 800, 100, 200, 0, 0, 800, 200, 300, 3400, 900]);
      expect(sim.switches[at(key) * 32 + 23]).toBe(7);
      expect(property(sim, slot(S))).toEqual(other);
      // Rapid Trigger off: the key goes on at the same distance.
      await driver.setActuations({ [key]: { ...next, rtDown: 0, rtUp: 0 } });
      expect(property(sim, key)[2]).toBe(800);
      await expect(driver.setActuations({ 57: next, 59: next })).rejects.toThrow(/no key 59/);
    });

    it('keep a distance finer than the steps shown', async () => {
      const { sim, driver, slot } = await open();
      sim.switches.set([0x04, 0xb7], at(slot(A)) * 32 + 3);
      const now = (await driver.getActuations())[slot(A)]!;
      await driver.setActuations({ [slot(A)]: { ...now, rtDown: 20, rtUp: 20 } });
      expect(property(sim, slot(A))[2]).toBe(1207);
    });

    it('have dead zones for all keys at once', async () => {
      const { sim, driver, slot } = await open();
      expect(await driver.getGlobalDb()).toEqual({
        globalTouchTravelMm: 1.2,
        pressDeadMm: 0.1,
        releaseDeadMm: 0.2,
      });
      await driver.setGlobalDb({ pressDeadMm: 0.3, releaseDeadMm: 0 });
      expect(property(sim, slot(SPACE)).slice(3, 5)).toEqual([300, 0]);
      await expect(driver.setGlobalDb({ pressDeadMm: 2, releaseDeadMm: 0 })).rejects.toThrow(
        ProtocolError,
      );
    });
  });

  it('works without the parts an older firmware does not answer for', async () => {
    const sim = new PhotonLinkSimulator();
    for (const command of ['4/2', '5/1', '3/2']) sim.silent.add(command);
    const group = sim.device.group();
    const driver = new photonLink.PhotonLinkDriver(group, group.interfaces[0]!, WIN60_SE, {
      store: new MemoryStateStore(),
      open: (i) => group.openInterface(i),
      timeoutMs: 20,
    });
    await driver.connect();
    const c = driver.getCapabilities();
    expect([c.keymap.write, c.actuation.write, c.pollingRate.write]).toEqual([true, true, true]);
    expect([c.macros.write, c.rgb.write, c.perKeyRgb.write, c.sleep.write]).toEqual(
      Array(4).fill(false),
    );
    expect(driver.getKeyActionKinds()).not.toContain('macro');
    expect(await driver.getSystemSettings()).toEqual({ disableWinKey: false, pollingRateHz: 1000 });
  });
});
