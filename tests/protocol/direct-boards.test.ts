import { afterEach, describe, expect, it, vi } from 'vitest';
import { MemoryStateStore, PacketLog } from '@openkey/core';
import { MockHidDevice } from '@openkey/hid';
import {
  DirectEffect,
  ProtocolRegistry,
  checkManifest,
  checkMatchPurity,
  checkProbeTraffic,
  openDriver,
} from '@openkey/protocols';
import type { DirectLightingDriver } from '@openkey/protocols';
import { ledSlots } from '../../packages/protocols/src/families/common/led-table.js';
import * as oemDirect from '../../packages/protocols/src/families/oem-direct/index.js';

function boardsRegistry(): ProtocolRegistry {
  return new ProtocolRegistry()
    .register(oemDirect.hyperxAlloyOriginsCoreProtocol)
    .register(oemDirect.xpgSummonerProtocol)
    .register(oemDirect.hyteKeebTklProtocol);
}

async function connect(sim: { device: MockHidDevice }, sleep?: (ms: number) => Promise<void>) {
  const registry = boardsRegistry();
  const group = sim.device.group();
  const detection = await registry.detect(group, { level: 'handshake' });
  const kb = await openDriver(group, detection, {
    registry,
    log: new PacketLog(),
    store: new MemoryStateStore(),
    ...(sleep ? { sleep } : {}),
  });
  return { detection, driver: kb.driver as DirectLightingDriver };
}

const solid = (r: number, g: number, b: number) => ({
  effect: DirectEffect.SOLID,
  color: { r, g, b },
  colorful: false,
  brightness: 10,
  speed: 0,
  direction: 'right' as const,
});

afterEach(() => {
  vi.useRealTimers();
});

describe('ledSlots', () => {
  it('parses key=index tables, handles ==54 and backslashes, and fills unused slots', () => {
    const slots = ledSlots('Esc=0 ==54 ISO\\=34 ISO#=77', 80);
    expect(slots).toHaveLength(80);
    expect(slots[0]).toBe('Esc');
    expect(slots[34]).toBe('ISO\\');
    expect(slots[54]).toBe('=');
    expect(slots[77]).toBe('ISO#');
    expect(slots[1]).toBe('');
    expect(ledSlots('', 3)).toEqual(['', '', '']);
  });

  it('throws on duplicate, out-of-range, and malformed indices', () => {
    expect(() => ledSlots('Esc=2 F1=2', 5)).toThrow(/duplicate/i);
    expect(() => ledSlots('Esc=5', 5)).toThrow(/out of range/i);
    expect(() => ledSlots('Esc=-1', 5)).toThrow(/out of range/i);
    expect(() => ledSlots('Esc=1.5', 5)).toThrow(/out of range/i);
    expect(() => ledSlots('Esc=', 5)).toThrow(/out of range/i);
    expect(() => ledSlots('=3', 5)).toThrow(/invalid/i);
    expect(() => ledSlots('Esc', 5)).toThrow(/invalid/i);
  });
});

describe('Direct-lighting boards (Origins Core, XPG Summoner, HYTE Keeb TKL)', () => {
  it('identifies all four USB identities on their channels without sending packets', async () => {
    const protocols = [
      oemDirect.hyperxAlloyOriginsCoreProtocol,
      oemDirect.xpgSummonerProtocol,
      oemDirect.hyteKeebTklProtocol,
    ];
    expect(protocols.map((p) => p.id)).toEqual([
      'hyperx-alloy-origins-core',
      'xpg-summoner',
      'hyte-keeb-tkl',
    ]);
    expect(protocols.map((p) => p.evidence)).toEqual([
      [oemDirect.OPENRGB('HyperXKeyboardController/HyperXAlloyOriginsCoreController')],
      [oemDirect.OPENRGB('XPGSummonerKeyboardController')],
      [oemDirect.OPENRGB('HYTEKeyboardController')],
    ]);
    for (const p of protocols) {
      expect(checkManifest(p)).toEqual([]);
      expect(p.probePlan.identifiedBy).toBe('vendor-model-list');
      expect(p.manifest.safety).not.toMatch(/Keyboard’s own lighting/i);
      const notes = p.manifest.limitations.join(' ');
      expect(notes).toMatch(/OpenRGB/i);
      expect(notes).toMatch(/simulator/i);
      expect(notes).toMatch(/not run on hardware/i);
      expect(notes).toMatch(/unplug|when updates stop/i);
    }
    const coreNotes = oemDirect.hyperxAlloyOriginsCoreProtocol.manifest.limitations.join(' ');
    expect(coreNotes).toMatch(/ABNT2/i);

    const cases = [
      [oemDirect.hyperxAlloyOriginsCoreSimulator(0x0951, 0x16e6), 'hyperx-alloy-origins-core'],
      [oemDirect.hyperxAlloyOriginsCoreSimulator(0x03f0, 0x098f), 'hyperx-alloy-origins-core'],
      [oemDirect.xpgSummonerSimulator(), 'xpg-summoner'],
      [oemDirect.hyteKeebTklSimulator(), 'hyte-keeb-tkl'],
    ] as const;

    const registry = boardsRegistry();
    for (const [sim, expectedId] of cases) {
      const group = sim.device.group();
      const detection = await registry.detect(group, { level: 'handshake' });
      expect(detection.selected).toMatchObject({
        protocolId: expectedId,
        identification: 'identified',
      });
      expect(sim.reports).toEqual([]);
      const def = registry.get(expectedId)!;
      expect(checkMatchPurity(def, group)).toEqual([]);
      expect(checkProbeTraffic(def, sim.device.traffic, 'handshake')).toEqual([]);
    }

    // Wrong channels are rejected even when the USB identity matches.
    const wrongCore = new MockHidDevice(
      { vendorId: 0x0951, productId: 0x16e6, productName: 'HyperX Alloy Origins Core' },
      [
        {
          info: {
            collections: [
              {
                usagePage: 0x01,
                usage: 0x06,
                inputReports: [],
                outputReports: [{ reportId: 0, size: 64 }],
                featureReports: [],
              },
            ],
          },
          behavior: {},
        },
      ],
    );
    const coreMatch = oemDirect.hyperxAlloyOriginsCoreProtocol.match(wrongCore.group());
    expect(coreMatch.applicable).toBe(false);

    const wrongXpg = new MockHidDevice(
      { vendorId: 0x125f, productId: 0x9418, productName: 'XPG Summoner' },
      [
        {
          info: {
            collections: [
              {
                usagePage: 0xff01,
                usage: 0x0002,
                inputReports: [],
                outputReports: [{ reportId: 7, size: 264 }],
                featureReports: [],
              },
            ],
          },
          behavior: {},
        },
      ],
    );
    expect(oemDirect.xpgSummonerProtocol.match(wrongXpg.group()).applicable).toBe(false);

    const wrongHyte = new MockHidDevice(
      { vendorId: 0x3402, productId: 0x0300, productName: 'HYTE Keeb TKL' },
      [
        {
          info: {
            collections: [
              {
                usagePage: 0xff11,
                usage: 0x0001,
                inputReports: [],
                outputReports: [{ reportId: 0, size: 64 }],
                featureReports: [{ reportId: 0, size: 8 }],
              },
            ],
          },
          behavior: {},
        },
      ],
    );
    expect(oemDirect.hyteKeebTklProtocol.match(wrongHyte.group()).applicable).toBe(false);
  });

  it('HyperX Alloy Origins Core: 7 reports, pos formula, last packet, keep-alive', async () => {
    vi.useFakeTimers();
    expect(oemDirect.ORIGINS_CORE_LEDS).toHaveLength(93);
    const sim = oemDirect.hyperxAlloyOriginsCoreSimulator();
    const { driver } = await connect(sim);
    try {
      const lightOf = (id: string) => driver.getLayout().keys.find((k) => k.id === id)!.light!;
      const esc = lightOf('Esc');
      const f7 = lightOf('F7');
      const eq = lightOf('=');
      const rshift = lightOf('RShift');
      const right = lightOf('Right');
      expect([esc, f7, eq, rshift, right]).toEqual([0, 7, 59, 84, 92]);

      await driver.setPerKeyRgb({
        [esc]: { r: 10, g: 20, b: 30 },
        [f7]: { r: 40, g: 50, b: 60 },
        [eq]: { r: 70, g: 80, b: 90 },
        [rshift]: { r: 11, g: 22, b: 33 },
        [right]: { r: 101, g: 102, b: 103 },
      });
      expect(sim.reports).toHaveLength(7);
      const allOut = sim.reports.every(
        (r) => r.op === 'output' && r.id === 0 && r.data.length === 64,
      );
      expect(allOut).toBe(true);
      expect(sim.reports.map((r) => [...r.data.subarray(0, 4)])).toEqual([
        [0xa2, 0, 0, 0x3c],
        [0xa2, 1, 0, 0x3c],
        [0xa2, 2, 0, 0x3c],
        [0xa2, 3, 0, 0x3c],
        [0xa2, 4, 0, 0x3c],
        [0xa2, 5, 0, 0x3c],
        [0xa2, 6, 0, 0x14],
      ]);
      expect([...sim.reports[6]!.data.subarray(24)]).toEqual(new Array<number>(40).fill(0));

      // Segment 0 first half: Esc (i=0) -> pos=0 (G=0, R=16, B=32) in packet 0.
      const p0 = sim.reports[0]!.data;
      expect([p0[4 + 0], p0[4 + 16], p0[4 + 32]]).toEqual([20, 10, 30]);
      // Segment 0 second half: F7 (i=7) -> pos=9 (G=9, R=25, B=41) in packet 0.
      expect([p0[4 + 9], p0[4 + 25], p0[4 + 41]]).toEqual([50, 40, 60]);
      // Segment 4 second half: '=' (i=59) -> pos=205 (G=205, R=221, B=237) in packet 3.
      const p3 = sim.reports[3]!.data;
      expect([p3[4 + 25], p3[4 + 41], p3[4 + 57]]).toEqual([80, 70, 90]);
      // Segment 7 first half: RShift (i=84) -> pos=336 (G=336, R=352 in pkt 5; B=368 in pkt 6).
      const p5 = sim.reports[5]!.data;
      const p6 = sim.reports[6]!.data;
      expect([p5[4 + 36], p5[4 + 52], p6[4 + 8]]).toEqual([22, 11, 33]);
      // Segment 7 second half: Right (i=92) -> pos=346 (G=346 in pkt 5; R=362, B=378 in pkt 6).
      expect([p5[4 + 46], p6[4 + 2], p6[4 + 18]]).toEqual([102, 101, 103]);

      const firstFrame = sim.reports.map((r) => [...r.data]);
      await vi.advanceTimersByTimeAsync(1000);
      expect(sim.reports).toHaveLength(14);
      expect(sim.reports.slice(7, 14).map((r) => [...r.data])).toEqual(firstFrame);

      const effects = driver.getRgbEffects().effects;
      expect(effects.some((e) => e.id === DirectEffect.KEYBOARD)).toBe(false);
    } finally {
      await driver.disconnect();
    }
    await vi.advanceTimersByTimeAsync(5000);
    expect(sim.reports).toHaveLength(14);
  });

  it('XPG Summoner: take-control, 2 zones 2 ms apart, 0x64 only on keyed slots', async () => {
    expect(oemDirect.XPG_SUMMONER_LEDS).toHaveLength(126);
    const delays: number[] = [];
    const sim = oemDirect.xpgSummonerSimulator();
    const { driver } = await connect(sim, async (ms) => {
      delays.push(ms);
    });
    try {
      const lightOf = (id: string) => driver.getLayout().keys.find((k) => k.id === id)!.light!;
      const esc = lightOf('Esc');
      const eq = lightOf('=');
      const pKey = lightOf('P');
      const fn = lightOf('Fn');
      expect([esc, eq, pKey, fn]).toEqual([11, 54, 64, 125]);

      await driver.setPerKeyRgb({
        [esc]: { r: 11, g: 12, b: 13 },
        [eq]: { r: 21, g: 22, b: 23 },
        [pKey]: { r: 31, g: 32, b: 33 },
        [fn]: { r: 41, g: 42, b: 43 },
      });
      expect(delays).toEqual([2]);
      expect(sim.reports).toHaveLength(3);
      const allXpg = sim.reports.every(
        (r) => r.op === 'output' && r.id === 7 && r.data.length === 264,
      );
      expect(allXpg).toBe(true);

      // Report 0: take-control [EA 00 00 ...].
      expect(sim.reports[0]!.data[0]).toBe(0xea);
      expect([...sim.reports[0]!.data.subarray(1)]).toEqual(new Array<number>(263).fill(0));

      // Reports 1 and 2: zone 0 and zone 1 headers.
      const z0 = sim.reports[1]!.data;
      const z1 = sim.reports[2]!.data;
      expect([...z0.subarray(0, 5)]).toEqual([0xa3, 0x08, 0x00, 0x00, 0x00]);
      expect([...z1.subarray(0, 5)]).toEqual([0xa3, 0x08, 0x00, 0x01, 0x00]);
      expect([...z0.subarray(261)]).toEqual([0, 0, 0]);
      expect([...z1.subarray(253)]).toEqual(new Array<number>(11).fill(0));

      // Zone 0 keys: Esc (slot 11) and '=' (slot 54).
      expect([...z0.subarray(5 + 11 * 4, 5 + 12 * 4)]).toEqual([0x64, 11, 12, 13]);
      expect([...z0.subarray(5 + 54 * 4, 5 + 55 * 4)]).toEqual([0x64, 21, 22, 23]);
      // Zone 1 keys: P (slot 64) and Fn (slot 125).
      expect([...z1.subarray(5, 9)]).toEqual([0x64, 31, 32, 33]);
      expect([...z1.subarray(5 + 61 * 4, 5 + 62 * 4)]).toEqual([0x64, 41, 42, 43]);

      // Brightness byte 0x64 appears only for slots that have a key; unused slots are all zero.
      for (let i = 0; i < 126; i++) {
        const buf = i < 64 ? z0 : z1;
        const off = 5 + (i < 64 ? i : i - 64) * 4;
        if (oemDirect.XPG_SUMMONER_LEDS[i]) {
          expect(buf[off]).toBe(0x64);
        } else {
          expect([...buf.subarray(off, off + 4)]).toEqual([0, 0, 0, 0]);
        }
      }

      // Subsequent frame does not re-send take-control.
      sim.reports.length = 0;
      delays.length = 0;
      await driver.setRgbConfig(solid(5, 6, 7));
      expect(delays).toEqual([2]);
      expect(sim.reports).toHaveLength(2);
      expect([...sim.reports[0]!.data.subarray(0, 5)]).toEqual([0xa3, 0x08, 0x00, 0x00, 0x00]);
      expect([...sim.reports[1]!.data.subarray(0, 5)]).toEqual([0xa3, 0x08, 0x00, 0x01, 0x00]);
      for (let i = 0; i < 126; i++) {
        const buf = i < 64 ? sim.reports[0]!.data : sim.reports[1]!.data;
        const off = 5 + (i < 64 ? i : i - 64) * 4;
        const expected = oemDirect.XPG_SUMMONER_LEDS[i] ? [0x64, 5, 6, 7] : [0, 0, 0, 0];
        expect([...buf.subarray(off, off + 4)]).toEqual(expected);
      }
      const effects = driver.getRgbEffects().effects;
      expect(effects.some((e) => e.id === DirectEffect.KEYBOARD)).toBe(false);
    } finally {
      await driver.disconnect();
    }
  });

  it('HYTE Keeb TKL: feature headers, boundary triplet, Space, media, and surround', async () => {
    expect(oemDirect.HYTE_KEEB_LEDS).toHaveLength(192);
    const sim = oemDirect.hyteKeebTklSimulator();
    const { driver } = await connect(sim);
    const kbRgb = (slot: number) => {
      const byteAt = (pos: number) => sim.reports[1 + Math.floor(pos / 64)]!.data[pos % 64];
      return [byteAt(slot * 3), byteAt(slot * 3 + 1), byteAt(slot * 3 + 2)];
    };
    const surroundRgb = (idx: number) => {
      const byteAt = (pos: number) => sim.reports[8 + Math.floor(pos / 64)]!.data[pos % 64];
      return [byteAt(idx * 3), byteAt(idx * 3 + 1), byteAt(idx * 3 + 2)];
    };
    try {
      const lightOf = (id: string) => driver.getLayout().keys.find((k) => k.id === id)!.light!;
      const grave = lightOf('`');
      const tab = lightOf('Tab');
      const space = lightOf('Space');
      expect([grave, tab, space]).toEqual([21, 42, 111]);

      await driver.setPerKeyRgb({
        [grave]: { r: 11, g: 22, b: 33 },
        [tab]: { r: 44, g: 55, b: 66 },
        [space]: { r: 77, g: 88, b: 99 },
        // Lights without a key stay off, even when a colour map names them.
        77: { r: 1, g: 2, b: 3 },
        128: { r: 1, g: 2, b: 3 },
      });
      expect(sim.reports).toHaveLength(11);
      expect(sim.reports[0]!.op).toBe('feature');
      expect(sim.reports[0]!.id).toBe(0);
      expect([...sim.reports[0]!.data]).toEqual([0x04, 0xf0, 0, 0, 0, 0, 0, 0]);
      for (let i = 1; i <= 6; i++) {
        expect(sim.reports[i]!.op).toBe('output');
        expect(sim.reports[i]!.id).toBe(0);
        expect(sim.reports[i]!.data).toHaveLength(64);
      }
      expect(sim.reports[7]!.op).toBe('feature');
      expect(sim.reports[7]!.id).toBe(0);
      expect([...sim.reports[7]!.data]).toEqual([0x04, 0xf1, 0, 0, 0, 0, 0, 0]);
      for (let i = 8; i <= 10; i++) {
        expect(sim.reports[i]!.op).toBe('output');
        expect(sim.reports[i]!.id).toBe(0);
        expect(sim.reports[i]!.data).toHaveLength(64);
      }

      // Triplet crossing report boundary: '`' (slot 21, byte 63) spans output reports 0 and 1.
      expect(sim.reports[1]!.data[63]).toBe(11);
      expect([...sim.reports[2]!.data.subarray(0, 2)]).toEqual([22, 33]);
      // Tab (slot 42, byte 126) spans output reports 1 and 2.
      expect([...sim.reports[2]!.data.subarray(62, 64)]).toEqual([44, 55]);
      expect(sim.reports[3]!.data[0]).toBe(66);

      // Space bar LEDs 109, 110, 112, 113 always mirror Space (111).
      for (const s of [109, 110, 111, 112, 113]) {
        expect(kbRgb(s)).toEqual([77, 88, 99]);
      }
      // Media keys and surround LEDs are off in per-key mode.
      for (const m of [77, 78, 79, 98, 100]) {
        expect(kbRgb(m)).toEqual([0, 0, 0]);
      }
      for (let s = 0; s < 64; s++) {
        expect(surroundRgb(s)).toEqual([0, 0, 0]);
      }

      // Solid mode lights keys, Space mirrors, media keys, and all 64 surround LEDs.
      sim.reports.length = 0;
      await driver.setRgbConfig(solid(12, 34, 56));
      expect(sim.reports).toHaveLength(11);
      for (const s of [109, 110, 111, 112, 113]) {
        expect(kbRgb(s)).toEqual([12, 34, 56]);
      }
      for (const m of [77, 78, 79, 98, 100]) {
        expect(kbRgb(m)).toEqual([12, 34, 56]);
      }
      for (let s = 0; s < 64; s++) {
        expect(surroundRgb(s)).toEqual([12, 34, 56]);
      }
      expect(kbRgb(1)).toEqual([0, 0, 0]);

      const effects = driver.getRgbEffects().effects;
      expect(effects.some((e) => e.id === DirectEffect.KEYBOARD)).toBe(false);
    } finally {
      await driver.disconnect();
    }
  });

  it('resolves every LED name to a layout key except ISO# and ISO\\', async () => {
    const isoOnly = new Set(['ISO#', 'ISO\\']);
    const boards = [
      [oemDirect.hyperxAlloyOriginsCoreSimulator(), oemDirect.ORIGINS_CORE_LEDS],
      [oemDirect.xpgSummonerSimulator(), oemDirect.XPG_SUMMONER_LEDS],
      [oemDirect.hyteKeebTklSimulator(), oemDirect.HYTE_KEEB_LEDS],
    ] as const;

    for (const [sim, leds] of boards) {
      const { driver } = await connect(sim, async () => undefined);
      try {
        const layout = driver.getLayout();
        const byId = new Map(layout.keys.map((k) => [k.id, k]));
        expect(layout.keys.every((k) => k.light !== null)).toBe(true);
        for (const [i, name] of leds.entries()) {
          if (!name) continue;
          if (isoOnly.has(name)) {
            expect(byId.has(name)).toBe(false);
          } else {
            expect(byId.get(name)?.light).toBe(i);
          }
        }
      } finally {
        await driver.disconnect();
      }
    }
  });
});
