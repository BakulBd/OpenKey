import { describe, expect, it } from 'vitest';
import { MemoryStateStore, PacketLog, ProtocolError } from '@openkey/core';
import type { RgbConfig } from '@openkey/core';
import { MockHidDevice } from '@openkey/hid';
import {
  DirectEffect,
  FIRST_BUILT_IN,
  ProtocolRegistry,
  checkManifest,
  checkMatchPurity,
  checkProbeTraffic,
  openDriver,
} from '@openkey/protocols';
import type { DirectLightingDriver } from '@openkey/protocols';
import {
  EVGA_EFFECTS,
  EVGA_RAINBOW,
  EVGA_Z15_LEDS,
  EVGA_Z20_BAR_LEDS,
  EVGA_Z20_LEDS,
  evgaProtocol,
  evgaSimulator,
} from '../../packages/protocols/src/families/oem-direct/evga.js';
import {
  K500_DEFAULT_PALETTE,
  K500_EFFECTS,
  K500_LEDS,
  K510_EFFECTS,
  lenovoK500Protocol,
  lenovoK500Simulator,
  lenovoK510Protocol,
  lenovoK510Simulator,
} from '../../packages/protocols/src/families/oem-direct/lenovo-legion.js';
import {
  SKYLOONG_GK104_LEDS,
  SKYLOONG_SPACE_EXTRAS,
  skyloongGk104Protocol,
  skyloongGk104Simulator,
} from '../../packages/protocols/src/families/oem-direct/skyloong-gk104.js';
import {
  SAGARIS_EFFECTS,
  SAGARIS_RAINBOW,
  asusSagarisProtocol,
  asusSagarisSimulator,
} from '../../packages/protocols/src/families/oem-direct/asus-sagaris.js';
import {
  GZG_17_LEDS,
  GZG_20_LEDS,
  GZG_42_LEDS,
  GZG_68_LEDS,
  GZG_STRIP_EXTRAS,
  gaizhonggaiProtocol,
  gaizhonggaiSimulator,
} from '../../packages/protocols/src/families/oem-direct/gaizhonggai.js';

function boardsRegistry(): ProtocolRegistry {
  return new ProtocolRegistry()
    .register(evgaProtocol)
    .register(lenovoK500Protocol)
    .register(lenovoK510Protocol)
    .register(skyloongGk104Protocol)
    .register(asusSagarisProtocol)
    .register(gaizhonggaiProtocol);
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

const cfg = (effect: number, overrides: Partial<RgbConfig> = {}): RgbConfig => ({
  effect,
  color: { r: 0x10, g: 0x20, b: 0x30 },
  colorful: false,
  brightness: 10,
  speed: 0,
  direction: 'right',
  ...overrides,
});

/** Independent reference EVGA checksum (negative sum mod 256 of bytes 7..end). */
function refEvgaChecksum(payload: Uint8Array): number {
  let sum = 0;
  for (let i = 7; i < payload.length; i++) sum = (sum + payload[i]!) & 0xff;
  return (256 - sum) & 0xff;
}

/** Independent table-driven CRC-16/CCITT-FALSE reference for Skyloong tests. */
function refCrc16CcittFalse(bytes: Uint8Array): number {
  let crc = 0xffff;
  for (const b of bytes) {
    crc ^= b << 8;
    for (let i = 0; i < 8; i++) {
      crc = (crc & 0x8000) !== 0 ? ((crc << 1) ^ 0x1021) & 0xffff : (crc << 1) & 0xffff;
    }
  }
  return crc;
}

function refSkyloongCrc(payload64: Uint8Array): number {
  const raw = new Uint8Array(65);
  raw.set(payload64, 1);
  raw[7] = 0;
  raw[8] = 0;
  return refCrc16CcittFalse(raw);
}

describe('Direct-lighting boards batch 4 (EVGA, Lenovo, Skyloong, Sagaris, GaiZhongGai)', () => {
  it('detects all 13 listed USB identities without sending packets and rejects others', async () => {
    const protocols = [
      evgaProtocol,
      lenovoK500Protocol,
      lenovoK510Protocol,
      skyloongGk104Protocol,
      asusSagarisProtocol,
      gaizhonggaiProtocol,
    ];
    expect(protocols.map((p) => p.id)).toEqual([
      'evga-z',
      'lenovo-k500',
      'lenovo-k510',
      'skyloong-gk104',
      'asus-sagaris',
      'gaizhonggai',
    ]);
    for (const p of protocols) {
      expect(checkManifest(p)).toEqual([]);
      expect(p.probePlan.identifiedBy).toBe('vendor-model-list');
    }

    const cases = [
      [evgaSimulator(0x260e), 'evga-z'],
      [evgaSimulator(0x2608), 'evga-z'],
      [evgaSimulator(0x260a), 'evga-z'],
      [evgaSimulator(0x2610), 'evga-z'],
      [lenovoK500Simulator(), 'lenovo-k500'],
      [lenovoK510Simulator(), 'lenovo-k510'],
      [skyloongGk104Simulator(), 'skyloong-gk104'],
      [asusSagarisSimulator(), 'asus-sagaris'],
      [gaizhonggaiSimulator(0x4700), 'gaizhonggai'],
      [gaizhonggaiSimulator(0x4701), 'gaizhonggai'],
      [gaizhonggaiSimulator(0x4770), 'gaizhonggai'],
      [gaizhonggaiSimulator(0x4771), 'gaizhonggai'],
      [gaizhonggaiSimulator(0x4772), 'gaizhonggai'],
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

    // Unlisted PIDs (including GaiZhongGai Dial 4720 and LightBoard 4710) are rejected.
    const rejectedIds: [number, number][] = [
      [0x3842, 0x9999],
      [0x17ef, 0x60ff],
      [0x1ea7, 0x0908],
      [0x0b05, 0x1836],
      [0x3061, 0x4720],
      [0x3061, 0x4710],
    ];
    for (const [vendorId, productId] of rejectedIds) {
      const dev = new MockHidDevice({ vendorId, productId, productName: 'Unlisted' }, [
        {
          info: {
            collections: [
              {
                usagePage: 0xff00,
                usage: 0x0001,
                inputReports: [],
                outputReports: [{ reportId: 0, size: 64 }],
                featureReports: [
                  { reportId: 0, size: 8 },
                  { reportId: 6, size: 791 },
                  { reportId: 7, size: 135 },
                ],
              },
            ],
          },
          behavior: {},
        },
      ]);
      const det = await registry.detect(dev.group(), { level: 'handshake' });
      expect(det.selected).toBeNull();
    }

    // Matching VID:PID on the standard keyboard collection (01:06) is rejected.
    const kbOnlyK500 = new MockHidDevice(
      { vendorId: 0x17ef, productId: 0x60d5, productName: 'Lenovo Legion K500' },
      [
        {
          info: {
            collections: [
              {
                usagePage: 0x01,
                usage: 0x06,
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
    expect(lenovoK500Protocol.match(kbOnlyK500.group()).applicable).toBe(false);

    // Wrong report size on EVGA is rejected.
    const wrongEvga = new MockHidDevice(
      { vendorId: 0x3842, productId: 0x2608, productName: 'EVGA Z15 ANSI' },
      [
        {
          info: {
            collections: [
              {
                usagePage: 0x0008,
                usage: 0x004b,
                inputReports: [],
                outputReports: [],
                featureReports: [{ reportId: 6, size: 64 }],
              },
            ],
          },
          behavior: {},
        },
      ],
    );
    expect(evgaProtocol.match(wrongEvga.group()).applicable).toBe(false);
  });

  it('EVGA Z15/Z20: direct frame, checksum, Z20 macros/bars, release, effects', async () => {
    expect(EVGA_Z15_LEDS).toHaveLength(196);
    expect(EVGA_Z20_LEDS).toHaveLength(196);
    expect(EVGA_Z20_BAR_LEDS).toHaveLength(18);
    expect(EVGA_EFFECTS).toHaveLength(9);

    // Z15 direct frame & checksum + all built-in effect layouts.
    const sim = evgaSimulator(0x2608);
    const { driver } = await connect(sim);
    try {
      const esc = driver.getLayout().keys.find((k) => k.id === 'Esc')!.light!;
      const mute = driver.getLayout().keys.find((k) => k.id === 'Mute')!.light!;
      expect([esc, mute]).toEqual([1, 118]);

      await driver.setPerKeyRgb({ [esc]: { r: 10, g: 20, b: 30 } });
      expect(sim.reports).toHaveLength(1);
      const frame = sim.reports[0]!;
      expect(frame.op).toBe('feature');
      expect(frame.id).toBe(0x06);
      expect(frame.data).toHaveLength(791);
      expect([...frame.data.subarray(0, 6)]).toEqual([0xea, 0x02, 0x01, 0x00, 0x00, 0x00]);
      // 108 mapped keys carry 0xFF (108*255 ≡ 148 mod 256) + 10+20+30 = 208 -> checksum 48 (0x30).
      expect(frame.data[6]).toBe(0x30);
      expect(frame.data[6]).toBe(refEvgaChecksum(frame.data));
      expect([...frame.data.subarray(7 + 1 * 4, 7 + 2 * 4)]).toEqual([0xff, 10, 20, 30]);
      // Slot 0 is unused on Z15 and stays zero.
      expect([...frame.data.subarray(7, 11)]).toEqual([0, 0, 0, 0]);

      // Release returns hardware modes with F06 [EA 02 00...].
      sim.reports.length = 0;
      await driver.setRgbConfig(cfg(DirectEffect.KEYBOARD));
      expect(sim.reports).toHaveLength(1);
      expect(sim.reports[0]!.id).toBe(0x06);
      expect([...sim.reports[0]!.data.subarray(0, 4)]).toEqual([0xea, 0x02, 0x00, 0x00]);
      expect(sim.reports[0]!.data.subarray(2).every((b) => b === 0)).toBe(true);

      const effectByName = (name: string) =>
        driver.getRgbEffects().effects.find((e) => e.name === name)!;

      // 1. Static (cmd 0D)
      sim.reports.length = 0;
      await driver.setRgbConfig(
        cfg(effectByName('Static').id, { brightness: 200, color: { r: 0x10, g: 0x20, b: 0x30 } }),
      );
      expect(sim.reports).toHaveLength(3);
      expect(sim.reports[0]!.id).toBe(0x06);
      expect([...sim.reports[1]!.data.subarray(0, 9)]).toEqual([
        0xea, 0x02, 0x0c, 0, 0, 0, 0xff, 0x01, 0x00,
      ]);
      const st = sim.reports[2]!.data;
      expect([...st.subarray(0, 8)]).toEqual([0xea, 0x02, 0x0d, 0, 0, 0, 0x58, 0x80]);
      expect([...st.subarray(23, 27)]).toEqual([200, 0x10, 0x20, 0x30]);
      expect(st[6]).toBe(refEvgaChecksum(st));

      // 2. Breathing (cmd 0E, 2 colours, speed inverted: 100 fastest -> wire 5 -> 500 = F4 01)
      sim.reports.length = 0;
      await driver.setRgbConfig(
        cfg(effectByName('Breathing').id, {
          brightness: 180,
          speed: 100,
          color: { r: 1, g: 2, b: 3 },
          color2: { r: 4, g: 5, b: 6 },
        }),
      );
      const br = sim.reports[2]!.data;
      expect([...br.subarray(0, 3)]).toEqual([0xea, 0x02, 0x0e]);
      expect(br[7]).toBe(0x80);
      expect([...br.subarray(23, 35)]).toEqual([
        0xf4, 0x01, 0x0a, 180, 1, 2, 3, 0x0a, 180, 4, 5, 6,
      ]);
      expect(br[6]).toBe(refEvgaChecksum(br));

      // 3. Flashing (cmd 0F, speed 5 slowest -> wire 100 -> 10000 = 10 27)
      sim.reports.length = 0;
      await driver.setRgbConfig(
        cfg(effectByName('Flashing').id, {
          brightness: 255,
          speed: 5,
          color: { r: 0xaa, g: 0xbb, b: 0xcc },
          color2: { r: 0x11, g: 0x22, b: 0x33 },
        }),
      );
      const fl = sim.reports[2]!.data;
      expect([...fl.subarray(0, 3)]).toEqual([0xea, 0x02, 0x0f]);
      expect([...fl.subarray(23, 40)]).toEqual([
        0x10, 0x27, 2, 0x0a, 0x0a, 0xff, 0, 0, 0, 255, 0xaa, 0xbb, 0xcc, 255, 0x11, 0x22, 0x33,
      ]);
      expect(fl[6]).toBe(refEvgaChecksum(fl));

      // 4. Spiral (cmd 10, direction left -> 1 at [10], colorful -> 7 rainbow colours)
      sim.reports.length = 0;
      await driver.setRgbConfig(
        cfg(effectByName('Spiral').id, {
          brightness: 128,
          speed: 55,
          direction: 'left',
          colorful: true,
        }),
      );
      expect([...sim.reports[1]!.data.subarray(7, 9)]).toEqual([0x04, 0x01]);
      const sp = sim.reports[2]!.data;
      expect([...sp.subarray(0, 3)]).toEqual([0xea, 0x02, 0x10]);
      expect(sp[10]).toBe(1);
      expect([...sp.subarray(23, 26)]).toEqual([0x88, 0x13, 7]); // (105-55)*100 = 5000 = 0x1388
      for (let i = 0; i < 7; i++) {
        const c = EVGA_RAINBOW[i]!;
        expect([...sp.subarray(26 + i * 4, 30 + i * 4)]).toEqual([128, c.r, c.g, c.b]);
      }
      expect(sp[6]).toBe(refEvgaChecksum(sp));

      // 5. Rainbow Wave (cmd 11, direction down -> 1 at [11], speed 5 -> wire 62 -> 6200 = 38 18)
      sim.reports.length = 0;
      await driver.setRgbConfig(
        cfg(effectByName('Rainbow Wave').id, {
          brightness: 255,
          speed: 5,
          direction: 'down',
          color: { r: 9, g: 8, b: 7 },
          color2: { r: 6, g: 5, b: 4 },
        }),
      );
      expect([...sim.reports[1]!.data.subarray(7, 9)]).toEqual([0x05, 0x01]);
      const rw = sim.reports[2]!.data;
      expect([...rw.subarray(0, 3)]).toEqual([0xea, 0x02, 0x11]);
      expect(rw[11]).toBe(1);
      expect([...rw.subarray(23, 26)]).toEqual([0x38, 0x18, 3]);
      expect([...rw.subarray(26, 38)]).toEqual([255, 9, 8, 7, 255, 6, 5, 4, 255, 9, 8, 7]);
      expect(rw[6]).toBe(refEvgaChecksum(rw));

      // 6. Star Shining (cmd 13, brightness at [25], no colours)
      sim.reports.length = 0;
      await driver.setRgbConfig(
        cfg(effectByName('Star Shining').id, { brightness: 99, speed: 55 }),
      );
      const star = sim.reports[2]!.data;
      expect([...star.subarray(0, 3)]).toEqual([0xea, 0x02, 0x13]);
      expect([...star.subarray(23, 26)]).toEqual([0x88, 0x13, 99]);
      expect(star[6]).toBe(refEvgaChecksum(star));

      // 7. Trigger variants (cmd 12, speed multiplier 10)
      sim.reports.length = 0;
      await driver.setRgbConfig(
        cfg(effectByName('Typing Lighting').id, {
          brightness: 210,
          speed: 5, // wire 100 * 10 = 1000 = E8 03
          color: { r: 50, g: 60, b: 70 },
        }),
      );
      expect([...sim.reports[1]!.data.subarray(7, 9)]).toEqual([0x07, 0x00]);
      const trig = sim.reports[2]!.data;
      expect([...trig.subarray(0, 3)]).toEqual([0xea, 0x02, 0x12]);
      expect(trig[11]).toBe(0);
      expect([...trig.subarray(23, 30)]).toEqual([0xe8, 0x03, 1, 210, 50, 60, 70]);
      expect(trig[6]).toBe(refEvgaChecksum(trig));

      // Reactive 3x3: fixed direction 2 and fixed wire speed 50 * 10 = 500 (F4 01).
      sim.reports.length = 0;
      expect(effectByName('Reactive 3×3').controls.speed).toBe(false);
      await driver.setRgbConfig(cfg(effectByName('Reactive 3×3').id, { brightness: 255 }));
      expect([...sim.reports[1]!.data.subarray(7, 9)]).toEqual([0x07, 0x02]);
      expect(sim.reports[2]!.data[11]).toBe(2);
      expect([...sim.reports[2]!.data.subarray(23, 25)]).toEqual([0xf4, 0x01]);

      // Neither manual save (F04) nor sleep config (F07 1B/03) was ever sent.
      expect(sim.reports.some((r) => r.id === 0x04)).toBe(false);
    } finally {
      await driver.disconnect();
    }

    // Z20: macro keys sit left of Esc, and 18 bar LEDs follow solid colour.
    const z20Sim = evgaSimulator(0x260a);
    const { driver: z20 } = await connect(z20Sim);
    try {
      const keys = z20.getLayout().keys;
      const escKey = keys.find((k) => k.id === 'Esc')!;
      const macro1 = keys.find((k) => k.id === 'Macro1')!;
      expect(macro1.x).toBeLessThan(escKey.x);
      expect(macro1.x).toBeGreaterThanOrEqual(0);
      expect(macro1.light).toBe(21);

      await z20.setRgbConfig(
        cfg(DirectEffect.SOLID, { brightness: 255, color: { r: 7, g: 8, b: 9 } }),
      );
      const solidPkt = z20Sim.reports[0]!.data;
      expect(solidPkt[6]).toBe(refEvgaChecksum(solidPkt));
      for (const bar of EVGA_Z20_BAR_LEDS) {
        expect([...solidPkt.subarray(7 + bar * 4, 7 + (bar + 1) * 4)]).toEqual([0xff, 7, 8, 9]);
      }
      expect([...solidPkt.subarray(7 + 21 * 4, 7 + 22 * 4)]).toEqual([0xff, 7, 8, 9]);
    } finally {
      await z20.disconnect();
    }
  });

  it('Lenovo Legion K500: reports, mask bits, single-colour rule, effects', async () => {
    expect(K500_LEDS).toHaveLength(128);
    expect(K500_EFFECTS).toHaveLength(10);
    expect(lenovoK500Protocol.manifest.limitations.join(' ')).toMatch(/one colour/i);

    const sim = lenovoK500Simulator();
    const { driver } = await connect(sim);
    try {
      expect(driver.getRgbEffects().effects.some((e) => e.id === DirectEffect.KEYBOARD)).toBe(
        false,
      );
      const aKey = driver.getLayout().keys.find((k) => k.id === 'A')!.light!;
      const kpEnter = driver.getLayout().keys.find((k) => k.id === 'KPEnter')!.light!;
      expect([aKey, kpEnter]).toEqual([49, 115]);
      expect(driver.getRgbEffects().keysShareColor).toBe(true);

      await driver.setPerKeyRgb({
        [aKey]: { r: 0x12, g: 0x34, b: 0x56 },
        [kpEnter]: { r: 0x12, g: 0x34, b: 0x56 },
      });
      expect(sim.reports).toHaveLength(2);
      expect(sim.reports[0]!.op).toBe('feature');
      expect(sim.reports[0]!.id).toBe(0);
      expect([...sim.reports[0]!.data]).toEqual([0x14, 0x00, 0x5a, 0, 0, 0, 0, 0]);

      const out = sim.reports[1]!;
      expect(out.op).toBe('output');
      expect(out.id).toBe(0);
      expect(out.data).toHaveLength(64);
      expect([...out.data.subarray(0, 4)]).toEqual([0x01, 0x06, 0x02, 0x03]);
      expect([...out.data.subarray(16, 19)]).toEqual([0x12, 0x34, 0x56]);
      expect([...out.data.subarray(19, 46)]).toEqual([...K500_DEFAULT_PALETTE.slice(3)]);
      // A = bit 49 -> byte 54 bit 1 (0x02); KPEnter = bit 115 -> byte 62 bit 3 (0x08).
      expect(out.data[54]).toBe(0x02);
      expect(out.data[62]).toBe(0x08);
      for (let b = 48; b < 64; b++) {
        if (b !== 54 && b !== 62) expect(out.data[b]).toBe(0);
      }

      // Two distinct non-black colours must throw a ProtocolError without sending reports.
      sim.reports.length = 0;
      await expect(
        driver.setPerKeyRgb({
          [aKey]: { r: 255, g: 0, b: 0 },
          [kpEnter]: { r: 0, g: 0, b: 255 },
        }),
      ).rejects.toThrow(ProtocolError);
      expect(sim.reports).toEqual([]);

      // All-black produces zero colour and empty mask.
      await driver.setPerKeyRgb({});
      expect(sim.reports).toHaveLength(2);
      expect([...sim.reports[1]!.data.subarray(16, 19)]).toEqual([0, 0, 0]);
      expect([...sim.reports[1]!.data.subarray(48, 64)]).toEqual(new Array<number>(16).fill(0));

      // Built-in Starlight Dual Colors writes both colours at offsets 16 and 20.
      sim.reports.length = 0;
      const dual = driver.getRgbEffects().effects.find((e) => e.name === 'Starlight Dual Colors')!;
      expect(dual.controls.color2).toBe(true);
      await driver.setRgbConfig(
        cfg(dual.id, {
          brightness: 1,
          speed: 2,
          color: { r: 10, g: 20, b: 30 },
          color2: { r: 40, g: 50, b: 60 },
        }),
      );
      expect(sim.reports).toHaveLength(2);
      const dOut = sim.reports[1]!.data;
      expect([...dOut.subarray(0, 4)]).toEqual([0x01, 0x0a, 0x01, 0x02]);
      expect([...dOut.subarray(16, 23)]).toEqual([10, 20, 30, 0, 40, 50, 60]);
    } finally {
      await driver.disconnect();
    }
  });

  it('Lenovo Legion K510: effectsOnly, Keyboard zone, O04 packet, inverted speed', async () => {
    expect(K510_EFFECTS).toHaveLength(18);
    const sim = lenovoK510Simulator();
    const { driver } = await connect(sim);
    try {
      const catalog = driver.getRgbEffects();
      expect(catalog.effects).toHaveLength(18);
      expect(catalog.customEffect).toBeUndefined();
      expect(catalog.effects.every((e) => e.id >= FIRST_BUILT_IN)).toBe(true);
      expect(driver.getLayout().keys.map((k) => k.id)).toEqual(['Keyboard']);
      await expect(driver.setPerKeyRgb({ 0: { r: 1, g: 2, b: 3 } })).rejects.toThrow(ProtocolError);

      // Corrugated (01): speed 4 (fastest) -> wire 0, direction left -> 1, RGB specified -> mode 0.
      await driver.setRgbConfig(
        cfg(FIRST_BUILT_IN, {
          brightness: 2,
          speed: 4,
          direction: 'left',
          colorful: false,
          color: { r: 0xaa, g: 0xbb, b: 0xcc },
        }),
      );
      expect(sim.reports).toHaveLength(1);
      const p0 = sim.reports[0]!;
      expect(p0.op).toBe('output');
      expect(p0.id).toBe(0x04);
      expect(p0.data).toHaveLength(63);
      expect([...p0.data.subarray(0, 16)]).toEqual([
        0, 0, 0x06, 0x38, 0, 0, 0, 0, 0x01, 0x02, 0x00, 0x01, 0x00, 0xaa, 0xbb, 0xcc,
      ]);

      // Corrugated slowest speed 0 -> wire 4, right -> 0, colourful -> auto mode 1 & zero RGB.
      sim.reports.length = 0;
      await driver.setRgbConfig(
        cfg(FIRST_BUILT_IN, {
          brightness: 1,
          speed: 0,
          direction: 'right',
          colorful: true,
          color: { r: 0xaa, g: 0xbb, b: 0xcc },
        }),
      );
      expect([...sim.reports[0]!.data.subarray(8, 16)]).toEqual([
        0x01, 0x01, 0x04, 0x00, 0x01, 0x00, 0x00, 0x00,
      ]);

      // Rainbow Wave (0C): direction up -> 1.
      const wave = catalog.effects.find((e) => e.name === 'Rainbow Wave')!;
      expect(wave.controls.direction).toEqual(['up', 'down']);
      sim.reports.length = 0;
      await driver.setRgbConfig(cfg(wave.id, { brightness: 2, speed: 3, direction: 'up' }));
      expect([...sim.reports[0]!.data.subarray(8, 13)]).toEqual([0x0c, 0x02, 0x01, 0x01, 0x01]);
    } finally {
      await driver.disconnect();
    }
  });

  it('Skyloong GK104 Pro: 65-byte CRC, init, 10 chunks, apply, space, release', async () => {
    expect(refCrc16CcittFalse(new TextEncoder().encode('123456789'))).toBe(0x29b1);
    expect(SKYLOONG_GK104_LEDS).toHaveLength(132);
    expect(SKYLOONG_GK104_LEDS[78]).toBe('');
    expect(SKYLOONG_GK104_LEDS[89]).toBe('');
    expect(SKYLOONG_GK104_LEDS[79]).toBe('Enter');
    expect(SKYLOONG_GK104_LEDS[58]).toBe('\\');
    expect(SKYLOONG_GK104_LEDS[116]).toBe('Space');
    expect(SKYLOONG_SPACE_EXTRAS).toEqual([114, 118]);

    const sim = skyloongGk104Simulator();
    const { driver } = await connect(sim);
    try {
      const enter = driver.getLayout().keys.find((k) => k.id === 'Enter')!.light!;
      expect(enter).toBe(79);

      await driver.setPerKeyRgb({ [enter]: { r: 0x11, g: 0x22, b: 0x33 } });
      // 3 init + 10 data chunks + 1 apply = 14 packets.
      expect(sim.reports).toHaveLength(14);
      for (const r of sim.reports) {
        expect(r.op).toBe('output');
        expect(r.id).toBe(0);
        expect(r.data).toHaveLength(64);
        const crc = refSkyloongCrc(r.data);
        expect([r.data[6], r.data[7]]).toEqual([crc & 0xff, (crc >> 8) & 0xff]);
      }

      // Init sequence: 0C 00, 0B 05, 0C 00.
      expect(sim.reports.slice(0, 3).map((r) => [r.data[0], r.data[1]])).toEqual([
        [0x0c, 0x00],
        [0x0b, 0x05],
        [0x0c, 0x00],
      ]);

      // 10 chunks: 9 x 56 bytes (addresses 0..448) + 1 x 24 bytes (address 504).
      for (let i = 0; i < 10; i++) {
        const d = sim.reports[3 + i]!.data;
        const addr = i * 56;
        const len = i === 9 ? 24 : 56;
        expect([d[0], d[1], d[2], d[3], d[4], d[5]]).toEqual([
          0x1a,
          0x01,
          addr & 0xff,
          (addr >> 8) & 0xff,
          0,
          len,
        ]);
      }

      // Enter is slot 79 -> byte offset 79*4 = 316 -> chunk 5 (addr 280), local offset 36.
      const chunk5 = sim.reports[3 + 5]!.data;
      expect([...chunk5.subarray(8 + 36, 8 + 40)]).toEqual([0x11, 0x22, 0x33, 127]);

      // Final packet is apply (1A 02).
      expect([...sim.reports[13]!.data.subarray(0, 6)]).toEqual([0x1a, 0x02, 0, 0, 0, 0]);

      // Solid mode lights side space LEDs 114 and 118 without re-sending init.
      sim.reports.length = 0;
      await driver.setRgbConfig(
        cfg(DirectEffect.SOLID, { brightness: 127, color: { r: 4, g: 5, b: 6 } }),
      );
      expect(sim.reports).toHaveLength(11);
      // Slot 114 -> byte 456 -> chunk 8 (addr 448), local offset 8.
      // Slot 118 -> byte 472 -> chunk 8 (addr 448), local offset 24.
      const chunk8 = sim.reports[8]!.data;
      expect([...chunk8.subarray(8 + 8, 8 + 12)]).toEqual([4, 5, 6, 127]);
      expect([...chunk8.subarray(8 + 24, 8 + 28)]).toEqual([4, 5, 6, 127]);

      // Release sends 0B 04 with valid CRC.
      sim.reports.length = 0;
      await driver.setRgbConfig(cfg(DirectEffect.KEYBOARD));
      expect(sim.reports).toHaveLength(1);
      const rel = sim.reports[0]!.data;
      expect([...rel.subarray(0, 6)]).toEqual([0x0b, 0x04, 0, 0, 0, 0]);
      const relCrc = refSkyloongCrc(rel);
      expect([rel[6], rel[7]]).toEqual([relCrc & 0xff, (relCrc >> 8) & 0xff]);
    } finally {
      await driver.disconnect();
    }
  });

  it('ASUS Sagaris GK1100: effectsOnly, 4-bit palette, mode write, timeout', async () => {
    expect(SAGARIS_EFFECTS).toHaveLength(8);
    const sim = asusSagarisSimulator({ replyToMode: true });
    const { driver } = await connect(sim);
    try {
      const catalog = driver.getRgbEffects();
      expect(catalog.effects).toHaveLength(8);
      expect(catalog.customEffect).toBeUndefined();
      expect(driver.getLayout().keys.map((k) => k.id)).toEqual(['Keyboard']);

      // Static (01): 1 palette write (4-bit RGB) + mode write with colorIndex 0.
      const staticEff = catalog.effects.find((e) => e.name === 'Static')!;
      await driver.setRgbConfig(
        cfg(staticEff.id, { brightness: 3, color: { r: 0xf5, g: 0x80, b: 0x1f } }),
      );
      expect(sim.reports).toHaveLength(2);
      expect(sim.reports[0]!.id).toBe(0x06);
      expect([...sim.reports[0]!.data.subarray(0, 7)]).toEqual([
        0x0b, 0x04, 0x00, 0x00, 0x0f, 0x08, 0x01,
      ]);
      expect([...sim.reports[1]!.data.subarray(0, 6)]).toEqual([
        0x0b, 0x01, 0x01, 0x03, 0x00, 0x00,
      ]);

      // Starry Night (06) with colorful: 7 rainbow palette writes + mode write with colorIndex 7.
      sim.reports.length = 0;
      const starry = catalog.effects.find((e) => e.name === 'Starry Night')!;
      await driver.setRgbConfig(cfg(starry.id, { brightness: 2, speed: 3, colorful: true }));
      expect(sim.reports).toHaveLength(8);
      for (let i = 0; i < 7; i++) {
        const c = SAGARIS_RAINBOW[i]!;
        expect([...sim.reports[i]!.data.subarray(0, 7)]).toEqual([
          0x0b,
          0x04,
          0x00,
          i,
          c.r >> 4,
          c.g >> 4,
          c.b >> 4,
        ]);
      }
      expect([...sim.reports[7]!.data.subarray(0, 6)]).toEqual([
        0x0b, 0x01, 0x06, 0x02, 0x03, 0x07,
      ]);

      // Starry Night without colorful fills all 7 palette entries with the chosen colour.
      sim.reports.length = 0;
      await driver.setRgbConfig(
        cfg(starry.id, {
          brightness: 1,
          speed: 2,
          colorful: false,
          color: { r: 0x30, g: 0x70, b: 0xb0 },
        }),
      );
      expect(sim.reports).toHaveLength(8);
      for (let i = 0; i < 7; i++) {
        expect([...sim.reports[i]!.data.subarray(0, 7)]).toEqual([0x0b, 0x04, 0x00, i, 3, 7, 11]);
      }

      // Off (00): no palette writes, only mode write.
      sim.reports.length = 0;
      await driver.setRgbConfig(cfg(catalog.effects.find((e) => e.name === 'Off')!.id));
      expect(sim.reports).toHaveLength(1);
      expect([...sim.reports[0]!.data.subarray(0, 6)]).toEqual([0x0b, 0x01, 0x00, 0, 0, 0]);
    } finally {
      await driver.disconnect();
    }

    // Missing mode reply times out cleanly without throwing.
    const silentSim = asusSagarisSimulator({ replyToMode: false });
    const { driver: silentDriver } = await connect(silentSim);
    try {
      await silentDriver.setRgbConfig(cfg(FIRST_BUILT_IN + 1, { brightness: 2 }));
      expect(silentSim.reports).toHaveLength(2);
    } finally {
      await silentDriver.disconnect();
    }
  });

  it('GaiZhongGai: GRB order, 68/42/17/20 packet splits, strip extras, release', async () => {
    expect(GZG_68_LEDS).toHaveLength(68);
    expect(GZG_42_LEDS).toHaveLength(42);
    expect(GZG_17_LEDS).toHaveLength(17);
    expect(GZG_20_LEDS).toHaveLength(20);
    expect(GZG_STRIP_EXTRAS).toEqual([17, 18, 19]);

    // 4700: 68 LEDs -> 4 packets (10, 11, 12, 13), 2 ms delays between packets.
    const delays68: number[] = [];
    const sim68 = gaizhonggaiSimulator(0x4700);
    const { driver: d68 } = await connect(sim68, async (ms) => void delays68.push(ms));
    try {
      await d68.setPerKeyRgb({
        0: { r: 10, g: 20, b: 30 }, // LCtrl -> packet 0, offset 1
        67: { r: 40, g: 50, b: 60 }, // PgUp -> packet 3, LED 4, offset 13
      });
      expect(delays68).toEqual([2, 2, 2]);
      expect(sim68.reports).toHaveLength(4);
      expect(sim68.reports.map((r) => r.data[0])).toEqual([0x10, 0x11, 0x12, 0x13]);
      // GRB order!
      expect([...sim68.reports[0]!.data.subarray(1, 4)]).toEqual([20, 10, 30]);
      expect([...sim68.reports[3]!.data.subarray(13, 16)]).toEqual([50, 40, 60]);
      expect([...sim68.reports[3]!.data.subarray(16)]).toEqual(new Array<number>(48).fill(0));
    } finally {
      await d68.disconnect();
    }
    // Disconnect releases with 0xFF.
    expect(sim68.reports).toHaveLength(5);
    expect(sim68.reports[4]!.data[0]).toBe(0xff);
    expect(sim68.reports[4]!.data.subarray(1).every((b) => b === 0)).toBe(true);

    // 4701: 42 LEDs -> 2 packets (10, 11), one 2 ms delay, 12-column layout.
    const delays42: number[] = [];
    const sim42 = gaizhonggaiSimulator(0x4701);
    const { driver: d42 } = await connect(sim42, async (ms) => void delays42.push(ms));
    try {
      expect(d42.getLayout().width).toBe(12);
      await d42.setPerKeyRgb({ 41: { r: 1, g: 2, b: 3 } }); // Esc -> pkt 1, LED 20, offset 61
      expect(delays42).toEqual([2]);
      expect(sim42.reports).toHaveLength(2);
      expect(sim42.reports.map((r) => r.data[0])).toEqual([0x10, 0x11]);
      expect([...sim42.reports[1]!.data.subarray(61, 64)]).toEqual([2, 1, 3]);
    } finally {
      await d42.disconnect();
    }

    // 4771: 17 LEDs -> 1 packet (10), no delay, offsets 1..51.
    const delays17: number[] = [];
    const sim17 = gaizhonggaiSimulator(0x4771);
    const { driver: d17 } = await connect(sim17, async (ms) => void delays17.push(ms));
    try {
      expect(d17.getLayout().width).toBe(4);
      expect(d17.getLayout().height).toBe(5);
      await d17.setRgbConfig(cfg(DirectEffect.SOLID, { color: { r: 7, g: 8, b: 9 } }));
      expect(delays17).toEqual([]);
      expect(sim17.reports).toHaveLength(1);
      expect(sim17.reports[0]!.data[0]).toBe(0x10);
      expect([...sim17.reports[0]!.data.subarray(49, 52)]).toEqual([8, 7, 9]);
      expect([...sim17.reports[0]!.data.subarray(52)]).toEqual(new Array<number>(12).fill(0));
    } finally {
      await d17.disconnect();
    }

    // 4770 and 4772: 20 LEDs -> 1 packet (10), strip LEDs 17–19 lit in solid mode, off in per-key.
    for (const pid of [0x4770, 0x4772] as const) {
      const sim20 = gaizhonggaiSimulator(pid);
      const { driver: d20 } = await connect(sim20);
      try {
        await d20.setRgbConfig(cfg(DirectEffect.SOLID, { color: { r: 3, g: 4, b: 5 } }));
        expect(sim20.reports).toHaveLength(1);
        expect([...sim20.reports[0]!.data.subarray(52, 61)]).toEqual([4, 3, 5, 4, 3, 5, 4, 3, 5]);
        expect([...sim20.reports[0]!.data.subarray(61)]).toEqual([0, 0, 0]);

        sim20.reports.length = 0;
        await d20.setPerKeyRgb({ 0: { r: 1, g: 2, b: 3 } });
        expect([...sim20.reports[0]!.data.subarray(1, 4)]).toEqual([2, 1, 3]);
        expect([...sim20.reports[0]!.data.subarray(52, 61)]).toEqual(new Array<number>(9).fill(0));
      } finally {
        await d20.disconnect();
      }
    }
  });

  it('resolves every non-empty LED entry to a layout key across all boards', async () => {
    const boards = [
      [evgaSimulator(0x2608), EVGA_Z15_LEDS],
      [evgaSimulator(0x260a), EVGA_Z20_LEDS],
      [lenovoK500Simulator(), K500_LEDS],
      [skyloongGk104Simulator(), SKYLOONG_GK104_LEDS],
      [gaizhonggaiSimulator(0x4700), GZG_68_LEDS],
      [gaizhonggaiSimulator(0x4701), GZG_42_LEDS],
      [gaizhonggaiSimulator(0x4771), GZG_17_LEDS],
      [gaizhonggaiSimulator(0x4772), GZG_20_LEDS],
    ] as const;

    for (const [sim, leds] of boards) {
      const { driver } = await connect(sim, async () => undefined);
      try {
        const layout = driver.getLayout();
        const byId = new Map(layout.keys.map((k) => [k.id, k]));
        expect(layout.keys.every((k) => k.light !== null)).toBe(true);
        for (const [i, name] of leds.entries()) {
          if (!name) continue;
          expect(byId.get(name)?.light).toBe(i);
        }
      } finally {
        await driver.disconnect();
      }
    }
  });
});
