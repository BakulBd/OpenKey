import { readFileSync } from 'node:fs';
import path from 'node:path';
import { describe, expect, it } from 'vitest';
import {
  Evidence,
  MemoryStateStore,
  PacketLog,
  isDiagnosticsDriver,
  isOpenKeyError,
  travelScale,
  writeDecision,
} from '@openkey/core';
import type { Direction } from '@openkey/core';
import { createDefaultRegistry, openDriver, winbond } from '@openkey/protocols';

const { WinbondSimulator, lightingPacket } = winbond;

interface Capture {
  capture: string;
  set: Record<string, number | number[]>;
  packet: string;
}
const CAPTURES = JSON.parse(
  readFileSync(
    path.resolve(import.meta.dirname, '../../fixtures/rgb/mk870-lighting-captures-issue13.json'),
    'utf8',
  ),
) as { reportId: number; captures: Capture[] };
const hexBytes = (h: string) => h.split(' ').map((x) => parseInt(x, 16));
const byCode = (code: number) =>
  Object.entries(winbond.DIRECTION_CODES).find(([, c]) => c === code)![0] as Direction;

async function connect(sim = new WinbondSimulator(), consent: string[] = []) {
  const registry = createDefaultRegistry();
  const group = sim.device.group();
  const detection = await registry.detect(group, { level: 'handshake', consent });
  // Detection sends nothing: the model is identified from its USB identity and report layout.
  const detectionTraffic = sim.packets.length;
  const kb = await openDriver(group, detection, {
    registry,
    log: new PacketLog(),
    store: new MemoryStateStore(),
    allowExperimental: true,
  });
  // Connecting sends only the official read-only lighting query.
  const onConnect = sim.packets.map((p) => [...p.subarray(0, 2)]);
  sim.packets.length = 0;
  return { sim, detection, detectionTraffic, onConnect, driver: kb.driver };
}

describe('Winbond keyboards (FL Esports MK870)', () => {
  it('builds the packet keyboard-colour captured from the vendor software', () => {
    const p = lightingPacket({
      effect: 0x02,
      color: { r: 255, g: 0, b: 0 },
      color2: { r: 0, g: 0, b: 255 },
      colorful: true,
      brightness: 4,
      speed: 3,
      direction: 'left',
    });
    expect(p).toHaveLength(63);
    expect([...p.subarray(0, 16)]).toEqual([
      0x07, 0, 0, 0, 0x0e, 0x02, 4, 3, 255, 0, 0, 0, 0, 255, 0x01, 0x01,
    ]);
    expect(p.subarray(16).every((b) => b === 0)).toBe(true);
    expect(() => lightingPacket({ ...winbond.DEFAULT_CONFIG, effect: 0x05 })).toThrow(/not one/);
  });

  it('identifies the MK870 from its owner’s descriptors without sending anything', async () => {
    const { detection, driver, detectionTraffic, onConnect } = await connect();
    expect(detection.selected).toMatchObject({
      protocolId: 'winbond-lighting',
      identification: 'identified',
    });
    expect(detectionTraffic).toBe(0);
    // Nothing on connection: the lighting query blanked an owner's lights (issue #13).
    expect(onConnect).toEqual([]);
    expect((await driver.getDeviceInfo()).model).toBe('FL Esports MK870');
    expect(driver.getLayout().keys).toHaveLength(87);
    const caps = driver.getCapabilities();
    expect(caps.rgb.write).toBe(true);
    expect([
      caps.keymap.write,
      caps.perKeyRgb.write,
      caps.macros.write,
      caps.fnLayer.write,
    ]).toEqual([true, true, true, true]);
    expect(driver.getLayerIds()).toEqual(['base', 'fn']);
  });

  it('writes an effect with two colours and a rotating direction, and remembers it', async () => {
    const { driver, sim } = await connect();
    const spiral = driver.getRgbEffects().effects.find((e) => e.name === 'Spiral')!;
    expect(spiral.controls.direction).toEqual(['clockwise', 'anticlockwise']);
    const config = {
      effect: spiral.id,
      color: { r: 1, g: 2, b: 3 },
      color2: { r: 4, g: 5, b: 6 },
      colorful: false,
      brightness: 2,
      speed: 1,
      direction: 'anticlockwise' as const,
    };
    await driver.setRgbConfig(config);
    expect(sim.packets).toHaveLength(1);
    expect([...sim.packets[0]!.subarray(0, 16)]).toEqual([
      0x07, 0, 0, 0, 0x0e, 0x04, 2, 1, 1, 2, 3, 4, 5, 6, 0x07, 0,
    ]);
    expect(await driver.getRgbConfig()).toEqual(config);
  });

  it('gives an effect a direction it offers', async () => {
    const { driver, sim } = await connect();
    await driver.setRgbConfig({ ...winbond.DEFAULT_CONFIG, effect: 0x0f, direction: 'left' });
    expect(sim.packets[0]![14]).toBe(winbond.DIRECTION_CODES.clockwise);
  });

  it('asks before using another Winbond "Gaming Keyboard", and ignores other products', async () => {
    const other = new WinbondSimulator({
      vendorId: 0x0416,
      productId: 0xc999,
      productName: 'Gaming Keyboard',
    });
    const plan = winbond.winbondProtocol.probePlan;
    expect(plan.autoConsent?.(other.device.group()).auto).toBe(false);
    const { driver } = await connect(other, ['winbond-lighting']);
    expect((await driver.getDeviceInfo()).model).toBe('Winbond gaming keyboard');

    const stranger = new WinbondSimulator({
      vendorId: 0x0416,
      productId: 0x1234,
      productName: 'Something else',
    });
    const report = await createDefaultRegistry().detect(stranger.device.group());
    expect(report.selected).toBeNull();
  });

  it('refuses an unknown effect', async () => {
    const { driver, sim } = await connect();
    await expect(
      driver.setRgbConfig({ ...winbond.DEFAULT_CONFIG, effect: 0x05 }),
    ).rejects.toSatisfy((e) => isOpenKeyError(e));
    expect(sim.packets).toEqual([]);
  });

  it('numbers keys and LEDs by the official driver’s 6 × 22 matrix', async () => {
    const { driver } = await connect();
    const key = (id: string) => driver.getLayout().keys.find((k) => k.id === id)!;
    expect(key('Esc')).toMatchObject({ slot: 0, light: 0 });
    expect(key('W')).toMatchObject({ slot: 46, light: 46 });
    expect(key('\\')).toMatchObject({ slot: 58, light: 58 });
    expect(key('Right')).toMatchObject({ slot: 127, light: 127 });
    // The Fn key lights up but cannot be remapped.
    expect(key('Fn')).toMatchObject({ slot: -1, light: 121 });
  });

  it('writes per-key colours in eight packets, scaled to the vendor range, then shows them', async () => {
    const { driver, sim } = await connect();
    await driver.setPerKeyRgb({ 0: { r: 255, g: 0, b: 128 }, 127: { r: 0, g: 255, b: 0 } });
    const perKey = sim.packets.filter((p) => p[0] === winbond.PER_KEY_CMD);
    expect(perKey).toHaveLength(8);
    expect([...perKey[0]!.subarray(0, 8)]).toEqual([0x09, 0, 0, 0, 0x36, 0xc1, 0x00, 0x61]);
    // LED 127 is the second LED of packet 7 (126–131), which carries 6 LEDs.
    expect([...perKey[7]!.subarray(0, 5)]).toEqual([0x09, 0, 0, 7, 0x12]);
    expect([...perKey[7]!.subarray(8, 11)]).toEqual([0x00, 0xc1, 0x00]);
    const last = sim.packets.at(-1)!;
    expect([last[0], last[5]]).toEqual([0x07, winbond.CUSTOM_EFFECT]);
    expect(await driver.getPerKeyRgb()).toEqual({
      0: { r: 255, g: 0, b: 128 },
      127: { r: 0, g: 255, b: 0 },
    });
  });

  it('writes the default layer as the official driver does, with the Fn key kept', async () => {
    const { driver, sim } = await connect();
    // Caps Lock (slot 66) becomes Left Ctrl; F1 (slot 2) is disabled.
    await driver.setKeymap({
      layer: 'base',
      slots: { 66: { kind: 'keyboard', usage: 0xe0, modifiers: 0 }, 2: { kind: 'disabled' } },
      provenance: 'mirror',
    });
    const maps = sim.packets.filter((p) => p[0] === winbond.KEYMAP_CMD);
    expect(maps).toHaveLength(10);
    expect([...maps[0]!.subarray(0, 5)]).toEqual([0x18, 0, 0, 0, 56]);
    expect([...maps[0]!.subarray(5, 9)]).toEqual([0x00, 0x29, 0x00, 0x00]); // Esc, default
    expect([...maps[0]!.subarray(13, 17)]).toEqual([0, 0, 0, 0]); // F1, disabled
    // Slot 66 is the 10th key of packet 4 (56–69).
    expect([...maps[4]!.subarray(5 + 10 * 4, 5 + 11 * 4)]).toEqual([0x00, 0xe0, 0x00, 0x00]);
    // Slot 121 (Fn) is the 9th key of packet 8 (112–125).
    expect([...maps[8]!.subarray(5 + 9 * 4, 5 + 10 * 4)]).toEqual([0x01, 0x00, 0x00, 0x00]);
    expect([...maps[9]!.subarray(0, 5)]).toEqual([0x18, 0, 0, 9, 24]);
    expect((await driver.getKeymap('base')).slots[66]).toEqual({
      kind: 'keyboard',
      usage: 0xe0,
      modifiers: 0,
    });
  });

  it('encodes media keys and keys with modifiers as the official driver does', async () => {
    const { driver, sim } = await connect();
    expect(driver.getKeyActionKinds()).toContain('special');
    expect(driver.getSpecialActions().map((a) => a.label)).toContain('Calculator');
    await driver.setKeymap({
      layer: 'base',
      slots: {
        // F12 → volume up; F1 → Win+Tab; F2 → Ctrl+Shift+Esc.
        14: { kind: 'special', code: 0x10, label: 'Volume up' },
        2: { kind: 'keyboard', usage: 0x2b, modifiers: 0x08 },
        3: { kind: 'keyboard', usage: 0x29, modifiers: 0x03 },
      },
      provenance: 'mirror',
    });
    const maps = sim.packets.filter((p) => p[0] === winbond.KEYMAP_CMD);
    const entry = (slot: number) => {
      const p = maps[Math.floor(slot / 14)]!;
      const at = 5 + (slot % 14) * 4;
      return [...p.subarray(at, at + 4)];
    };
    expect(entry(14)).toEqual([0x07, 0x10, 0x00, 0x00]);
    expect(entry(2)).toEqual([0x13, 0xe3, 0x2b, 0x00]);
    expect(entry(3)).toEqual([0x13, 0xe0, 0xe1, 0x29]);
  });

  it('restores the key map from the driver’s default table', async () => {
    const { driver, sim } = await connect();
    await driver.restoreDefaults('keymap');
    const maps = sim.packets.filter((p) => p[0] === winbond.KEYMAP_CMD);
    expect(maps).toHaveLength(10);
    expect([...maps[0]!.subarray(13, 17)]).toEqual([0x00, 0x3a, 0x00, 0x00]); // F1
    expect((await driver.getKeymap('base')).slots).toEqual({});
    await expect(driver.restoreDefaults('lighting')).rejects.toSatisfy((e) => isOpenKeyError(e));
  });

  it('writes the sleep time as the official driver does, with its limits', async () => {
    const { driver, sim } = await connect();
    expect(driver.getSettingsSchema().sleepTime?.map((o) => o.value)).toEqual([
      300, 600, 900, 1800, 3600,
    ]);
    await driver.setSystemSettings({ sleepTime: 600 });
    const p = sim.packets.at(-1)!;
    expect([...p.subarray(0, 6)]).toEqual([0x01, 0, 0, 0, 0x01, 0x00]);
    expect([...p.subarray(13, 17)]).toEqual([0x02, 0x58, 0x02, 0x58]);
    expect(await driver.getSystemSettings()).toEqual({ sleepTime: 600 });
    expect(() => winbond.sleepPacket(0, 120)).toThrow(/300/);
    expect(() => winbond.sleepPacket(900, 600)).toThrow(/later/);
  });

  it('refuses key-map entries it cannot encode, sending nothing', async () => {
    const { driver, sim } = await connect();
    await expect(
      driver.setKeymap({
        layer: 'base',
        slots: { 45: { kind: 'keyboard', usage: 0x04, modifiers: 0x07 } },
        provenance: 'mirror',
      }),
    ).rejects.toSatisfy((e) => isOpenKeyError(e));
    await expect(
      driver.setKeymap({
        layer: 'base',
        slots: { 45: { kind: 'special', code: 0x99 } },
        provenance: 'mirror',
      }),
    ).rejects.toSatisfy((e) => isOpenKeyError(e));
    await expect(
      driver.setKeymap({ layer: 'layer2', slots: {}, provenance: 'mirror' }),
    ).rejects.toSatisfy((e) => isOpenKeyError(e));
    expect(sim.packets).toEqual([]);
  });

  it('offers only the model query as a check, and never the lighting query', async () => {
    const { driver, sim } = await connect();
    expect(isDiagnosticsDriver(driver)).toBe(true);
    if (!isDiagnosticsDriver(driver)) return;
    expect(driver.listProtocolChecks().map((c) => [c.id, c.command, c.effect])).toEqual([
      ['model-query', '15', 'read-only'],
    ]);
    await expect(driver.runProtocolCheck('lighting-query')).rejects.toThrow(
      /Unknown protocol check/,
    );
    await expect(driver.runProtocolCheck('bootloader')).rejects.toThrow(/Unknown protocol check/);
    expect(sim.packets).toEqual([]);
    sim.answersQueries = false;
    expect((await driver.runProtocolCheck('model-query')).status).toBe('no-answer');
  });

  it('marks the MK870 features its owner tested as verified, and only on the MK870', async () => {
    const { driver } = await connect();
    const caps = driver.getCapabilities();
    for (const f of [
      'rgb',
      'perKeyRgb',
      'keymap',
      'fnLayer',
      'macros',
      'factoryDefaults',
    ] as const) {
      expect(caps[f].confidence).toBe(Evidence.VERIFIED);
      expect(caps[f].source).toMatch(/owner test, OpenKey issue #13/);
      expect(writeDecision(caps[f], { simulated: false, experimentalEnabled: false })).toEqual({
        kind: 'allowed',
      });
    }
    // Not yet owner-tested: stays behind the experimental opt-in.
    for (const f of ['sleep'] as const) {
      expect(caps[f].confidence).toBe(Evidence.INFERRED);
      expect(writeDecision(caps[f], { simulated: false, experimentalEnabled: false }).kind).toBe(
        'experimental',
      );
    }
    expect(caps.rgb.read).toBe('mirror');
    const pulsar = (
      await connect(
        new WinbondSimulator({
          vendorId: 0x0416,
          productId: 0xb23c,
          productName: 'Gaming Keyboard',
        }),
      )
    ).driver.getCapabilities();
    expect(pulsar.keymap.confidence).toBe(Evidence.INFERRED);
    expect(pulsar.rgb.confidence).toBe(Evidence.OBSERVED);
  });

  it('declares the MK870 identity verified on hardware, with its evidence file', () => {
    const [v] = winbond.winbondProtocol.manifest.verifiedIdentities;
    expect(v).toMatchObject({ vendorId: 0x0416, productId: 0xc345, transport: 'usb' });
    const file = JSON.parse(
      readFileSync(path.resolve(import.meta.dirname, '../..', v!.evidence), 'utf8'),
    ) as {
      confidence: string;
      verified: { feature: string }[];
    };
    expect(file.confidence).toBe('VERIFIED');
    expect(file.verified.map((x) => x.feature)).toEqual([
      'rgb',
      'perKeyRgb',
      'keymap',
      'fnLayer',
      'macros',
      'factoryDefaults',
    ]);
  });

  it('offers the Pulsar PCMK only the effects both sources agree on', async () => {
    const { driver } = await connect(
      new WinbondSimulator({ vendorId: 0x0416, productId: 0xb23c, productName: 'Gaming Keyboard' }),
    );
    expect((await driver.getDeviceInfo()).model).toBe('Pulsar PCMK TKL / KT108');
    expect(driver.getRgbEffects().effects.map((e) => e.id)).toEqual([0, 1, 2, 3, 6, 7, 8, 0x0a]);
    await expect(
      driver.setRgbConfig({ ...winbond.DEFAULT_CONFIG, effect: 0x0f }),
    ).rejects.toSatisfy((e) => isOpenKeyError(e));
  });

  it('shows the lighting OpenKey last wrote (the keyboard cannot report it)', async () => {
    const { driver } = await connect();
    expect(await driver.getRgbConfig()).toEqual(winbond.DEFAULT_CONFIG);
    const config = {
      effect: 0x02,
      color: { r: 10, g: 20, b: 30 },
      color2: { r: 40, g: 50, b: 60 },
      colorful: true,
      brightness: 3,
      speed: 1,
      direction: 'outwards' as const,
    };
    await driver.setRgbConfig(config);
    expect(await driver.getRgbConfig()).toEqual(config);
  });

  describe('the 45 lighting captures from an MK870 (issue #13)', () => {
    it('has one capture per effect, direction, colour, brightness and speed step', () => {
      expect(CAPTURES.reportId).toBe(1);
      expect(CAPTURES.captures).toHaveLength(45);
    });

    for (const c of CAPTURES.captures)
      it(`reproduces ${c.capture} byte for byte`, () => {
        const bytes = hexBytes(c.packet);
        expect(bytes[0]).toBe(CAPTURES.reportId);
        const p = bytes.slice(1);
        // The settings the owner made, read from the capture with OpenKey's own names.
        const config = {
          effect: p[5]!,
          brightness: p[6]!,
          speed: p[7]!,
          color: { r: p[8]!, g: p[9]!, b: p[10]! },
          color2: { r: p[11]!, g: p[12]!, b: p[13]! },
          direction: byCode(p[14]!),
          colorful: p[15] === 1,
        };
        expect([...lightingPacket(config)]).toEqual(p);
        expect(winbond.MODES.some((m) => m.id === config.effect)).toBe(true);
      });

    it('names directions and effects as the captures do', () => {
      const dir = (name: string) =>
        CAPTURES.captures.find((c) => c.capture.endsWith(`/${name}.pcapng`))!.set.direction;
      expect(dir('outwards')).toBe(winbond.DIRECTION_CODES.outwards);
      expect(dir('inwards')).toBe(winbond.DIRECTION_CODES.inwards);
      expect(dir('anticlockwise')).toBe(winbond.DIRECTION_CODES.anticlockwise);
      const code = (file: string) =>
        CAPTURES.captures.find((c) => c.capture === `Lightning Mode/${file}.pcapng`)!.set.effect;
      const named = (name: string) => winbond.MODES.find((m) => m.name.startsWith(name))!.id;
      expect(code('static')).toBe(named('Static'));
      expect(code('auto-ripple')).toBe(named('Auto ripple'));
      expect(code('fireworks')).toBe(named('Fireworks'));
      expect(code('musical-response')).toBe(named('Music response'));
      expect(code('Typing Response/up')).toBe(named('Typing response'));
    });
  });

  describe('macros (official driver, command 19)', () => {
    const copyPaste = {
      index: 0,
      events: [
        { type: 'key' as const, usage: 0xe0, down: true },
        { type: 'delay' as const, ms: 20 },
        { type: 'key' as const, usage: 0x06, down: true },
        { type: 'key' as const, usage: 0x06, down: false },
        { type: 'delay' as const, ms: 300 },
        { type: 'key' as const, usage: 0xe0, down: false },
        { type: 'mouse' as const, button: 'left' as const, down: true },
        { type: 'mouse' as const, button: 'left' as const, down: false },
      ],
    };

    it('encodes a record: header, then code, flags and the following delay per event', () => {
      const r = winbond.macroRecord(copyPaste, { mode: 'once', repeat: 1 });
      expect(r).toHaveLength(256);
      expect([...r.subarray(0, 8)]).toEqual([0, 0, 0, 24, 0, 1, 0, 0]);
      expect([...r.subarray(8, 32)]).toEqual([
        0xe0, 0x10, 0x00, 0x14, 0x06, 0x10, 0x00, 0x00, 0x06, 0x00, 0x01, 0x2c, 0xe0, 0x00, 0x00,
        0x00, 0x01, 0x11, 0x00, 0x00, 0x01, 0x01, 0x00, 0x00,
      ]);
      expect(r.subarray(32).every((b) => b === 0)).toBe(true);
      const looped = winbond.macroRecord(copyPaste, { mode: 'repeat', repeat: 5 });
      expect([looped[1], looped[5]]).toEqual([1, 5]);
      expect(winbond.macroRecord(copyPaste, { mode: 'while-held', repeat: 9 })[1]).toBe(3);
    });

    it('splits a record into five packets of 58, 58, 58, 58 and 24 bytes', () => {
      const r = winbond.macroRecord(copyPaste, { mode: 'once', repeat: 1 });
      const ps = winbond.macroPackets(3, r);
      expect(ps.map((p) => [...p.subarray(0, 5)])).toEqual([
        [0x19, 3, 0, 0, 0x3a],
        [0x19, 3, 0, 1, 0x3a],
        [0x19, 3, 0, 2, 0x3a],
        [0x19, 3, 0, 3, 0x3a],
        [0x19, 3, 0, 4, 0x18],
      ]);
      expect([...ps[0]!.subarray(5, 63)]).toEqual([...r.subarray(0, 58)]);
      expect([...ps[4]!.subarray(5, 29)]).toEqual([...r.subarray(232, 256)]);
    });

    it('stores a macro on the keyboard when a key is bound to it, and clears unused slots', async () => {
      const { driver, sim } = await connect();
      expect(driver.getKeyActionKinds()).toContain('macro');
      expect(driver.getMacroLimits().slots).toBe(10);
      await driver.setMacros([copyPaste]);
      // F5 (slot 7) plays macro 1 three times.
      await driver.setKeymap({
        layer: 'base',
        slots: { 7: { kind: 'macro', index: 0, mode: 'repeat', repeat: 3 } },
        provenance: 'mirror',
      });
      const stored = sim.macroRecords.get(0)!;
      expect([...stored.subarray(0, 8)]).toEqual([0, 1, 0, 24, 0, 3, 0, 0]);
      expect(sim.macroRecords.get(1)!.every((b) => b === 0)).toBe(true);
      expect(sim.macroRecords.size).toBe(10);
      const maps = sim.packets.filter((p) => p[0] === winbond.KEYMAP_CMD);
      expect([...maps[0]!.subarray(5 + 7 * 4, 5 + 8 * 4)]).toEqual([0x10, 0x01, 0x00, 0x00]);
      // Macros go out before the key map, so no key points at a missing slot.
      expect(sim.packets.findIndex((p) => p[0] === 0x19)).toBeLessThan(
        sim.packets.findIndex((p) => p[0] === 0x18),
      );
      expect(await driver.getMacros()).toEqual([copyPaste]);
    });

    it('refuses macros it cannot store, before sending anything', async () => {
      const { driver, sim } = await connect();
      const long = {
        index: 1,
        events: Array.from({ length: 63 }, (_, i) => ({
          type: 'key' as const,
          usage: 0x04,
          down: i % 2 === 0,
        })),
      };
      await driver.setKeymap({
        layer: 'base',
        slots: { 7: { kind: 'macro', index: 1, mode: 'once', repeat: 1 } },
        provenance: 'mirror',
      });
      sim.packets.length = 0;
      await expect(driver.setMacros([long])).rejects.toThrow(/62/);
      await expect(
        driver.setKeymap({
          layer: 'base',
          slots: {
            7: { kind: 'macro', index: 0, mode: 'once', repeat: 1 },
            8: { kind: 'macro', index: 0, mode: 'toggle', repeat: 1 },
          },
          provenance: 'mirror',
        }),
      ).rejects.toThrow(/different play modes/);
      await expect(driver.setMacros([{ index: 12, events: [] }])).rejects.toThrow(/slots/);
      expect(sim.packets).toEqual([]);
    });

    it('stops when the keyboard does not confirm a macro packet', async () => {
      const { driver, sim } = await connect();
      sim.acksMacros = false;
      await driver
        .setKeymap({
          layer: 'base',
          slots: { 7: { kind: 'macro', index: 0, mode: 'once', repeat: 1 } },
          provenance: 'mirror',
        })
        .catch(() => undefined);
      sim.packets.length = 0;
      await expect(driver.setMacros([copyPaste])).rejects.toThrow(/did not confirm/);
      // Four attempts of the first packet, then nothing more.
      expect(sim.packets.map((p) => p[0])).toEqual([0x19, 0x19, 0x19, 0x19]);
    });
  });

  it('records the driver model code from the model query, and nothing that is not on its list', async () => {
    const { driver, sim } = await connect();
    if (!isDiagnosticsDriver(driver)) throw new Error('no checks');
    const r = await driver.runProtocolCheck('model-query');
    expect([...sim.packets.at(-1)!.subarray(0, 2)]).toEqual([0x15, 0x00]);
    expect(r).toMatchObject({ status: 'answered', facts: { driverModel: 'K223RGB' } });
    expect(r.detail).toMatch(/K223RGB/);
    sim.modelCode = 'SN20260123456';
    const other = await driver.runProtocolCheck('model-query');
    expect(other.facts).toBeUndefined();
    expect(JSON.stringify(other)).not.toContain('SN2026');
    expect(winbond.DRIVER_MODEL_CODES.size).toBeGreaterThan(150);
  });

  describe('Fn layers and onboard profiles', () => {
    it('writes the FN1 layer from the official default table, keeping the Fn key', async () => {
      const { driver, sim } = await connect();
      expect(driver.getLayerIds()).toEqual(['base', 'fn']);
      const fn = driver.getCapabilities().fnLayer;
      expect([fn.write, fn.blockedReason]).toEqual([true, undefined]);
      expect(fn.note).toMatch(/Fn\+Tab/);
      expect(fn.note).toMatch(/Fn\+Esc/);
      await driver.setKeymap({
        layer: 'fn',
        slots: {
          2: { kind: 'special', code: 0x10, label: 'Volume up' },
          45: { kind: 'keyboard', usage: 0x2b, modifiers: 0x08 },
        },
        provenance: 'mirror',
      });
      const maps = sim.packets.filter((p) => p[0] === winbond.KEYMAP_CMD);
      expect(maps).toHaveLength(10);
      expect(maps.every((p) => p[1] === 1)).toBe(true);
      const entry = (slot: number) => {
        const p = maps[Math.floor(slot / 14)]!;
        const at = 5 + (slot % 14) * 4;
        return [...p.subarray(at, at + 4)];
      };
      expect(entry(0)).toEqual([0x00, 0x29, 0x00, 0x00]); // Esc, default
      expect(entry(2)).toEqual([0x07, 0x10, 0x00, 0x00]); // F1 → volume up
      expect(entry(45)).toEqual([0x13, 0xe3, 0x2b, 0x00]); // Q → Win+Tab
      expect(entry(winbond.FN_SLOT)).toEqual([0x01, 0x00, 0x00, 0x00]); // Fn stays Fn
      expect((await driver.getKeymap('fn')).slots[2]).toMatchObject({ kind: 'special' });
      // The base layer is untouched.
      expect((await driver.getKeymap('base')).slots).toEqual({});
    });

    it('restores the FN1 layer to the default table', async () => {
      const { driver, sim } = await connect();
      await driver.restoreDefaults('fnLayer');
      const maps = sim.packets.filter((p) => p[0] === winbond.KEYMAP_CMD);
      expect(maps).toHaveLength(10);
      expect(maps.every((p) => p[1] === 1)).toBe(true);
      expect([...maps[0]!.subarray(13, 17)]).toEqual([0x00, 0x3a, 0x00, 0x00]); // F1
    });

    it('stores macros used on FN1, and needs one play mode per macro across layers', async () => {
      const { driver, sim } = await connect();
      await driver.setMacros([
        {
          index: 2,
          events: [
            { type: 'key', usage: 0x04, down: true },
            { type: 'key', usage: 0x04, down: false },
          ],
        },
      ]);
      await driver.setKeymap({
        layer: 'fn',
        slots: { 7: { kind: 'macro', index: 2, mode: 'repeat', repeat: 4 } },
        provenance: 'mirror',
      });
      expect([...sim.macroRecords.get(2)!.subarray(0, 8)]).toEqual([0, 1, 0, 8, 0, 4, 0, 0]);
      await expect(
        driver.setKeymap({
          layer: 'base',
          slots: { 8: { kind: 'macro', index: 2, mode: 'once', repeat: 1 } },
          provenance: 'mirror',
        }),
      ).rejects.toThrow(/different play modes/);
    });

    it('keeps a third layer blocked without its confirmed factory table', async () => {
      const { driver, sim } = await connect();
      await expect(
        driver.setKeymap({ layer: 'layer2', slots: {}, provenance: 'mirror' }),
      ).rejects.toSatisfy(
        (e) => isOpenKeyError(e) && e.code === 'SAFETY_BLOCKED' && /third/.test(e.message),
      );
      expect(sim.packets).toEqual([]);
      // The model is known only after the user runs the model check.
      expect((await driver.getDeviceInfo()).fields).toEqual([]);
      if (isDiagnosticsDriver(driver)) await driver.runProtocolCheck('model-query');
      expect((await driver.getDeviceInfo()).fields).toContainEqual(
        expect.objectContaining({ key: 'driverModel', value: 'K223RGB' }),
      );
    });

    it('shows no driver model when the keyboard reports none', async () => {
      const sim = new WinbondSimulator();
      sim.modelCode = 'NOT_A_MODEL';
      const { driver } = await connect(sim);
      if (isDiagnosticsDriver(driver)) await driver.runProtocolCheck('model-query');
      expect((await driver.getDeviceInfo()).fields).toEqual([]);
    });

    it('writes layer 1 with the factory table for every key the user leaves alone', async () => {
      const factory = Array.from(
        { length: 132 },
        (_, i) => [0x07, i % 2 ? 0x10 : 0x11, 0x00, 0x00] as [number, number, number, number],
      );
      winbond.FN_FACTORY_TABLES.set('K223RGB', { fn1: factory });
      try {
        const { driver, sim } = await connect();
        if (isDiagnosticsDriver(driver)) await driver.runProtocolCheck('model-query');
        sim.packets.length = 0;
        const fn = driver.getCapabilities().fnLayer;
        expect([fn.write, fn.blockedReason]).toEqual([true, undefined]);
        await driver.setKeymap({
          layer: 'fn',
          slots: { 2: { kind: 'keyboard', usage: 0x04, modifiers: 0 } },
          provenance: 'mirror',
        });
        const maps = sim.packets.filter((p) => p[0] === winbond.KEYMAP_CMD);
        expect(maps).toHaveLength(10);
        expect(maps.every((p) => p[1] === 1)).toBe(true);
        expect([...maps[0]!.subarray(5, 9)]).toEqual(factory[0]);
        expect([...maps[0]!.subarray(13, 17)]).toEqual([0x00, 0x04, 0x00, 0x00]);
        expect([...maps[9]!.subarray(5 + 4 * 4, 5 + 5 * 4)]).toEqual(factory[130]);
        expect((await driver.getKeymap('fn')).slots[2]).toEqual({
          kind: 'keyboard',
          usage: 0x04,
          modifiers: 0,
        });
      } finally {
        winbond.FN_FACTORY_TABLES.delete('K223RGB');
      }
    });

    it('explains the two onboard layouts and how to switch them', async () => {
      const { driver } = await connect();
      const p = driver.getCapabilities().profiles;
      expect(p.write).toBe(false);
      expect(p.blockedReason).toMatch(/default layer and FN1/);
      expect(p.blockedReason).toMatch(/Fn\+Tab/);
      const gate = writeDecision(p, { experimentalEnabled: true, simulated: false });
      expect(gate).toEqual({ kind: 'blocked', reason: p.blockedReason });
    });
  });

  describe('AULA WIN60 HE / WIN68 HE (2E3C:C365 Hall-effect)', () => {
    it('reads 0x0D model/firmware, live 0x07 lighting, live 0x09 per-key RGB, and 0x21 Hall-effect actuation with read-back', async () => {
      const sim = new WinbondSimulator({
        vendorId: 0x2e3c,
        productId: 0xc365,
        productName: 'AULA WIN60 HE',
      });
      const { driver, detection } = await connect(sim);
      expect(detection.selected?.protocolId).toBe('winbond-lighting');

      const info = await driver.getDeviceInfo();
      expect(info.model).toBe('AULA WIN60 HE');
      expect(info.firmware.version).toBe('V3.17.08');

      const caps = driver.getCapabilities();
      expect(caps.rgb.read).toBe('device');
      expect(caps.perKeyRgb.read).toBe('device');
      expect(caps.actuation.read).toBe('device');
      expect(caps.actuation.write).toBe(true);

      // Live lighting read/write (speed before brightness on AULA HE)
      await driver.setRgbConfig({
        effect: 0x02, // Wave
        speed: 3,
        brightness: 4,
        color: { r: 10, g: 200, b: 255 },
        color2: { r: 255, g: 0, b: 128 },
        direction: 'left',
        colorful: true,
      });
      const rgb = await driver.getRgbConfig();
      expect(rgb.effect).toBe(0x02);
      expect(rgb.speed).toBe(3);
      expect(rgb.brightness).toBe(4);
      expect(rgb.color).toEqual({ r: 10, g: 200, b: 255 });

      // Live per-key RGB read-back (0x09 0x80)
      await driver.setPerKeyRgb({ 0: { r: 255, g: 60, b: 0 }, 68: { r: 0, g: 255, b: 120 } });
      const pk = await driver.getPerKeyRgb();
      expect(pk[0]).toEqual({ r: 255, g: 60, b: 0 });
      expect(pk[68]).toEqual({ r: 0, g: 255, b: 120 });

      // Per-key Hall-effect actuation (0x21 read/write/read-back)
      const wb = driver as winbond.WinbondDriver;
      const before = await wb.getActuations();
      expect(before[68]).toEqual({ actuationPoint: 26, rtDown: 0, rtUp: 0, continuous: false });
      expect(before[7]!.locked).toBe(true); // no key at this place of the grid

      await wb.setActuations({
        68: { actuationPoint: 50, rtDown: 0, rtUp: 0, continuous: false },
      });
      const after = await wb.getActuations();
      expect(after[68]!.actuationPoint).toBe(50);
      expect(after[69]).toEqual(before[69]);
      await driver.disconnect();
    });

    it('writes the packet of the official web driver for one key, a group and Rapid Trigger', async () => {
      const { sim, driver } = await connect(
        new WinbondSimulator({
          vendorId: 0x2e3c,
          productId: 0xc365,
          productName: 'AULA WIN60 HE',
        }),
      );
      // The web driver's own write for key A (AulaControl capture aula_03_actuation_A_026):
      // 0.26 mm with Rapid Trigger at 0.24 mm.
      const golden = new Uint8Array(63);
      golden.set([0x21, 0, 0, 0, 0x18, 0x0c]);
      golden[6 + 2] = 1 << 3; // column 2, row 3: key A
      golden.set([0x1a, 0x1a, 0x18, 0x18], 28);
      expect(
        winbond.writeTriggerPacket([68], { mode: 0x0c, travel: 0x1a, press: 0x18, release: 0x18 }),
      ).toEqual(golden);

      const wb = driver as winbond.WinbondDriver;
      const writes = () => sim.packets.filter((p) => p[0] === 0x21 && p[5] !== 0x05);
      const { fromStep } = travelScale(wb.travelMm!);
      const at = (mm: number) => fromStep(Math.round(mm / wb.travelMm!.step));
      const rt = { actuationPoint: at(1.32), rtDown: at(0.26), rtUp: at(0.4), continuous: false };
      await wb.setActuations({ 45: rt, 46: rt, 68: { ...rt, rtUp: rt.rtDown } });
      // Keys with the same distances share one packet; Q and W are columns 1 and 2 of row 2.
      expect(writes().map((p) => [p[5], ...p.subarray(6, 9)])).toEqual([
        [0x0d, 0, 4, 4],
        [0x0c, 0, 0, 8],
      ]);
      // The millimetres on the slider are the hundredths in the packet, not a rounded neighbour.
      expect([...writes()[0]!.subarray(28, 32)]).toEqual([132, 132, 26, 40]);
      const back = await wb.getActuations();
      expect([back[45], back[46]]).toEqual([rt, rt]);
      expect(back[68]).toEqual({ ...rt, rtUp: rt.rtDown });
      expect(back[47]!.rtDown).toBe(0);
    });

    it('leaves keys with several actions alone', async () => {
      const sim = new WinbondSimulator({
        vendorId: 0x2e3c,
        productId: 0xc365,
        productName: 'AULA WIN60 HE',
      });
      sim.triggers[68]!.mode = 0x03;
      const wb = (await connect(sim)).driver as winbond.WinbondDriver;
      const before = await wb.getActuations();
      expect(before[68]!.locked).toBe(true);
      sim.packets.length = 0;
      await wb.setActuations({ 68: { ...before[68]!, actuationPoint: 90 } });
      expect(sim.packets).toEqual([]);
    });

    it('draws the 60% board with its own key indices and never offers a key-map write', async () => {
      const aula = (infoString: string) => {
        const sim = new WinbondSimulator({
          vendorId: 0x2e3c,
          productId: 0xc365,
          productName: 'AULA HE',
        });
        sim.infoString = infoString;
        return connect(sim);
      };
      const { driver, sim } = await aula('W669,34,KB,SI,SI2825KZHEARGB,V3.17.08');
      const { keys } = driver.getLayout();
      const at = Object.fromEntries(keys.map((k) => [k.id, k.light]));
      expect(keys).toHaveLength(61);
      // Table of the official web driver, read from a connected WIN60 HE (AulaControl).
      expect(at).toMatchObject({ Esc: 22, Backspace: 36, Enter: 80, RShift: 100, Space: 116 });
      expect(at).toMatchObject({ RAlt: 119, Menu: 120, RCtrl: 121, Fn: 122 });
      const caps = driver.getCapabilities();
      for (const f of ['keymap', 'fnLayer', 'macros', 'sleep', 'factoryDefaults'] as const)
        expect(caps[f].write, f).toBeFalsy();
      const sent = sim.packets.length;
      await expect(
        driver.setKeymap({ layer: 'base', slots: {}, provenance: 'mirror' }),
      ).rejects.toThrow(/not known/);
      expect(sim.packets).toHaveLength(sent);

      // A colour on an LED the picture does not show survives a per-key write.
      sim.perKey.set([9, 9, 9], 130 * 3);
      await driver.setPerKeyRgb({ 22: { r: 1, g: 2, b: 3 } });
      expect([...sim.perKey.subarray(130 * 3, 130 * 3 + 3)]).toEqual([9, 9, 9]);
      expect([...sim.perKey.subarray(22 * 3, 22 * 3 + 3)]).toEqual([1, 2, 3]);

      const win68 = (await aula('W669,34,KB,SI,SI2828KZHEARGB,V1.00.00')).driver.getLayout();
      expect(win68.keys).toHaveLength(68);
      const other = Object.fromEntries(win68.keys.map((k) => [k.id, k.light]));
      expect(other).toMatchObject({ Esc: 22, A: 68, RShift: null, Fn: null, PgUp: null });
    });
  });

  describe('AJAZZ × NACODEX AK820 MAX (0416:7372, magnetic)', () => {
    const nacodex = async (prepare?: (sim: InstanceType<typeof WinbondSimulator>) => void) => {
      const sim = new WinbondSimulator(winbond.NACODEX_IDENTITY);
      prepare?.(sim);
      const c = await connect(sim);
      return { ...c, driver: c.driver as winbond.WinbondDriver };
    };

    it('is told apart by one identity question and drawn with its own 82 keys', async () => {
      const { detection, detectionTraffic, driver } = await nacodex();
      expect(detection.selected?.protocolId).toBe('winbond-lighting');
      // The Redragon K721WRB and Wraith W75 have the same USB number, so detection asks for the name.
      expect(detectionTraffic).toBe(1);
      expect((await driver.getDeviceInfo()).firmware.version).toBe('V1.13.17');
      const { keys, width, height } = driver.getLayout();
      expect(keys).toHaveLength(82);
      expect(new Set(keys.map((k) => k.light)).size).toBe(82);
      keys.forEach((a, i) => {
        expect(a.x + a.w <= width && a.y + a.h <= height, a.label).toBe(true);
        for (const b of keys.slice(i + 1))
          expect(
            a.x < b.x + b.w && b.x < a.x + a.w && a.y < b.y + b.h && b.y < a.y + a.h,
            `${a.label} overlaps ${b.label}`,
          ).toBe(false);
      });
      const caps = driver.getCapabilities();
      for (const f of ['rgb', 'actuation', 'rapidTrigger', 'winLock', 'altLocks'] as const)
        expect(caps[f], f).toMatchObject({ read: 'device', write: true });
      // The status of a real one says that it has neither per-key colours nor a polling rate to set.
      for (const f of ['perKeyRgb', 'pollingRate', 'fnLayer'] as const)
        expect(caps[f].write, f).toBeFalsy();
    });

    it('refuses another keyboard with the same USB number', async () => {
      await expect(
        nacodex((sim) => {
          sim.infoString = 'M484,22,KB,XX,OTHERBOARD,V1.13.17';
        }),
      ).rejects.toThrow(/not an AK820 MAX/);
    });

    /** The 132 entries of the last base layer the keyboard received. */
    const written = (sim: InstanceType<typeof WinbondSimulator>) => {
      const pages = sim.packets.filter((p) => p[0] === 0x18).slice(-10);
      expect(pages.map((p) => [...p.subarray(1, 5)])).toEqual(
        Array.from({ length: 10 }, (_, n) => [0, 0, n, n < 9 ? 56 : 24]),
      );
      const bytes = pages.flatMap((p) => [...p.subarray(5, 5 + p[4]!)]);
      return Array.from({ length: 132 }, (_, i) => bytes.slice(i * 4, i * 4 + 4));
    };

    it('writes the whole base layer, every unchanged key spelled out', async () => {
      const { sim, driver } = await nacodex();
      expect(driver.getLayerIds()).toEqual(['base']);
      expect(driver.getKeyActionKinds()).not.toContain('disabled');
      await driver.setKeymap({
        layer: 'base',
        provenance: 'mirror',
        slots: {
          66: { kind: 'keyboard', usage: 0x29, modifiers: 0 },
          68: { kind: 'keyboard', usage: 0x06, modifiers: 0x01 },
          69: { kind: 'special', code: 0x13 },
          121: { kind: 'keyboard', usage: 0x04, modifiers: 0 },
        },
      });
      const entries = written(sim);
      expect(entries[66]).toEqual([0, 0x29, 0, 0]);
      expect(entries[68]).toEqual([0x13, 0xe0, 0x06, 0]);
      expect(entries[69]).toEqual([0x07, 0x13, 0, 0]);
      expect(entries[121]).toEqual([1, 0, 0, 0]);
      // The knob, as ajazz820ctl and the official desktop driver write it.
      expect(entries.slice(16, 22).map((e) => e.slice(0, 2))).toEqual([
        [7, 0x12],
        [7, 0x11],
        [7, 0x10],
        [2, 2],
        [3, 1],
        [3, 0],
      ]);
      const changed = [66, 68, 69, 121];
      for (const k of driver.getLayout().keys.filter((k) => !changed.includes(k.slot)))
        expect(entries[k.slot], k.label).toEqual([0, k.usage, 0, 0]);
      expect(entries.filter((e) => e.some(Boolean))).toHaveLength(82 + 6);
      await driver.restoreDefaults('keymap');
      expect(written(sim)[66]).toEqual([0, 0x39, 0, 0]);
      expect(sim.packets.some((p) => p[0] === 0x19)).toBe(false);
    });

    it('stores a macro with its slot number, before the key that plays it', async () => {
      const { sim, driver } = await nacodex();
      const tap = (usage: number) => [
        { type: 'key' as const, usage, down: true },
        { type: 'delay' as const, ms: 20 },
        { type: 'key' as const, usage, down: false },
      ];
      await driver.setMacros([{ index: 2, name: 'Hi', events: tap(0x0b) }]);
      sim.packets.length = 0;
      await driver.setKeymap({
        layer: 'base',
        provenance: 'mirror',
        slots: { 68: { kind: 'macro', index: 2, mode: 'repeat', repeat: 3 } },
      });
      expect([...sim.macroRecords.get(2)!.subarray(0, 16)]).toEqual([
        2, 1, 0, 8, 0, 3, 0, 0, 0x0b, 0x10, 0, 20, 0x0b, 0, 0, 0,
      ]);
      const a = driver.getLayout().keys.find((k) => k.slot === 68)!;
      expect(written(sim)[68]).toEqual([0x10, a.usage, 2, 0]);
      const order = sim.packets.map((p) => p[0]);
      expect(order.lastIndexOf(0x19)).toBeLessThan(order.indexOf(0x18));
      const long = Array.from({ length: 21 }, () => tap(4)).flat();
      await expect(driver.setMacros([{ index: 2, name: 'Long', events: long }])).rejects.toThrow(
        /at most 40/,
      );
    });

    it('refuses the Fn layer, a switched-off key and a place without a key', async () => {
      const { sim, driver } = await nacodex();
      sim.packets.length = 0;
      const state = { layer: 'base' as const, provenance: 'mirror' as const };
      await expect(driver.setKeymap({ ...state, layer: 'fn', slots: {} })).rejects.toThrow(/Fn/);
      await expect(
        driver.setKeymap({ ...state, slots: { 68: { kind: 'disabled' } } }),
      ).rejects.toThrow(/switched-off/);
      for (const slot of [1, 16])
        await expect(
          driver.setKeymap({
            ...state,
            slots: { [slot]: { kind: 'keyboard', usage: 4, modifiers: 0 } },
          }),
        ).rejects.toThrow(/no key/);
      expect(sim.packets).toEqual([]);
    });

    it('keeps the brightness before the speed, and the byte whose meaning is unknown', async () => {
      const { sim, driver } = await nacodex((s) => (s.lighting[17] = 7));
      const effects = driver.getRgbEffects().effects.map((e) => e.name);
      expect(effects).toContain('Rolling');
      expect(effects).not.toContain('Music response (needs the vendor app’s audio)');
      const config = {
        effect: 0x05,
        color: { r: 1, g: 2, b: 3 },
        color2: { r: 4, g: 5, b: 6 },
        colorful: false,
        brightness: 4,
        speed: 1,
        direction: 'right' as const,
      };
      await driver.setRgbConfig(config);
      expect([...sim.lighting.subarray(5, 8)]).toEqual([0x05, 4, 1]);
      expect(sim.lighting[17]).toBe(7);
      expect(await driver.getRgbConfig()).toMatchObject({ effect: 5, brightness: 4, speed: 1 });
    });

    it('sets switch points and Rapid Trigger within the range the keyboard reports', async () => {
      const { sim, driver } = await nacodex();
      const travel = driver.travelMm!;
      expect(travel.full).toBe(4);
      expect([travel.min, travel.max, travel.step]).toEqual([0.1, 4, 0.1]);
      // 1.5 mm, Rapid Trigger 0.3 mm down and 0.5 mm up, in steps of 0.1 mm.
      const key = { actuationPoint: 96, rtDown: 19, rtUp: 32, continuous: false };
      await driver.setActuations({ 68: key });
      expect(sim.triggers[68]).toEqual({ mode: 0x0d, travel: 15, press: 3, release: 5 });
      expect((await driver.getActuations())[68]).toEqual(key);
      await driver.setActuations({ 68: { ...key, actuationPoint: 255, rtDown: 0, rtUp: 0 } });
      expect(sim.triggers[68]).toEqual({ mode: 0, travel: 40, press: 0, release: 0 });
    });

    it('changes the polling rate and one lock, and leaves the other settings alone', async () => {
      const { sim, driver } = await nacodex((s) => {
        s.locks = [0, 1, 1, 0, 0, 1, 1];
        s.hasPollingRate = true;
      });
      expect(await driver.getSystemSettings()).toEqual({
        disableWinKey: false,
        disableAltF4: true,
        disableAltTab: false,
        pollingRateHz: 8000,
      });
      await driver.setSystemSettings({ disableWinKey: true, pollingRateHz: 1000 });
      expect(sim.locks).toEqual([1, 1, 1, 0, 0, 1, 1]);
      expect(sim.pollingRate).toBe(1);
      expect(driver.getSettingsSchema().pollingRateHz?.map((o) => o.value)).toEqual([
        1000, 2000, 4000, 8000,
      ]);
      sim.packets.length = 0;
      await driver.setSystemSettings({ disableWinKey: true });
      expect(sim.packets.some((p) => p[0] === 0x14)).toBe(false);
      await expect(driver.setPollingRate(500)).rejects.toThrow(/500 Hz/);
    });

    it('never sends the packets that reset or calibrate this keyboard', async () => {
      const { sim, driver } = await nacodex((s) => (s.hasCustomLight = true));
      await driver.setSystemSettings({ disableAltF4: true, disableAltTab: true });
      await driver.setPerKeyRgb({ 68: { r: 1, g: 2, b: 3 } });
      await driver.setKeymap({ layer: 'base', slots: {}, provenance: 'mirror' });
      await driver.setActuations({
        68: { actuationPoint: 90, rtDown: 0, rtUp: 0, continuous: false },
      });
      expect(await driver.getPerKeyRgb()).toMatchObject({ 68: { r: 1, g: 2, b: 3 } });
      for (const p of sim.packets) {
        if (p[0] === 0x14) expect([p[1], p[5]]).toEqual([0, 0]);
        if (p[0] === 0x21) expect([0x00, 0x04, 0x05, 0x09, 0x0c, 0x0d]).toContain(p[5]);
        expect([0x01, 0x07, 0x09, 0x0a, 0x0d, 0x14, 0x18, 0x21]).toContain(p[0]);
      }
    });

    it('hides per-key colours when the firmware has none', async () => {
      const { sim, driver } = await nacodex();
      expect(driver.getCapabilities().perKeyRgb.status).toBe('NOT_SUPPORTED');
      expect(driver.getRgbEffects().effects.some((e) => e.id === 0x0a)).toBe(false);
      sim.packets.length = 0;
      await expect(driver.setPerKeyRgb({})).rejects.toThrow();
      expect(sim.packets).toEqual([]);
    });
  });
});
