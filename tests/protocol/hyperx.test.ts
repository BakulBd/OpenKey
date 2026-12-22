import { afterEach, describe, expect, it, vi } from 'vitest';
import { Evidence, MemoryStateStore, PacketLog } from '@openkey/core';
import type { Rgb } from '@openkey/core';
import { MockHidDevice } from '@openkey/hid';
import {
  DirectEffect,
  DirectLightingDriver,
  checkManifest,
  checkMatchPurity,
  checkProbeTraffic,
  createDefaultRegistry,
  oemDirect,
  openDriver,
} from '@openkey/protocols';

async function connect(
  sim: { device: MockHidDevice },
  sleep?: (ms: number) => Promise<void>,
  log = new PacketLog(),
) {
  const registry = createDefaultRegistry();
  const group = sim.device.group();
  const detection = await registry.detect(group, { level: 'handshake' });
  const kb = await openDriver(group, detection, {
    registry,
    log,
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

describe('HyperX direct-lighting protocols (OpenRGB facts)', () => {
  it('registers all four protocols and identifies all seven USB identities', async () => {
    const protocols = [
      oemDirect.hyperxAlloyElite2Protocol,
      oemDirect.hyperxAlloyOrigins60Protocol,
      oemDirect.hyperxOrigins265Protocol,
      oemDirect.hyperxAlloyFpsProtocol,
    ];
    expect(protocols.map((p) => p.id)).toEqual([
      'hyperx-alloy-elite-2',
      'hyperx-alloy-origins-60',
      'hyperx-origins-2-65',
      'hyperx-alloy-fps',
    ]);
    for (const p of protocols) {
      expect(checkManifest(p)).toEqual([]);
      expect(p.probePlan.identifiedBy).toBe('vendor-model-list');
      expect(p.manifest.safety).not.toMatch(/Keyboard’s own lighting/i);
      const notes = p.manifest.limitations.join(' ');
      expect(notes).toMatch(/OpenRGB/i);
      expect(notes).toMatch(/simulator/i);
      expect(notes).toMatch(/not run on hardware/i);
    }

    const cases = [
      [oemDirect.hyperxAlloyElite2Simulator(0x0951, 0x1711), 'hyperx-alloy-elite-2'],
      [oemDirect.hyperxAlloyElite2Simulator(0x03f0, 0x058f), 'hyperx-alloy-elite-2'],
      [oemDirect.hyperxAlloyOrigins60Simulator(0x0951, 0x1734), 'hyperx-alloy-origins-60'],
      [oemDirect.hyperxAlloyOrigins60Simulator(0x03f0, 0x0c8e), 'hyperx-alloy-origins-60'],
      [oemDirect.hyperxAlloyOrigins65Simulator(), 'hyperx-alloy-origins-60'],
      [oemDirect.hyperxOrigins265Simulator(), 'hyperx-origins-2-65'],
      [oemDirect.hyperxAlloyFpsSimulator(), 'hyperx-alloy-fps'],
    ] as const;

    const registry = createDefaultRegistry();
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
  });

  it('HyperX Alloy Elite 2: init without 0x09, 9 packets, 16 gaps, strip LEDs', async () => {
    const sim = oemDirect.hyperxAlloyElite2Simulator();
    const { driver } = await connect(sim);
    try {
      await driver.setRgbConfig(solid(255, 16, 32));
      expect(sim.reports).toHaveLength(10);
      const all64 = sim.reports.every(
        (r) => r.op === 'feature' && r.id === 0 && r.data.length === 64,
      );
      expect(all64).toBe(true);
      expect([...sim.reports[0]!.data.subarray(0, 10)]).toEqual([
        0x04, 0xf2, 0, 0, 0, 0, 0, 0, 0, 0,
      ]);
      expect([...sim.reports[1]!.data.subarray(0, 4)]).toEqual([0x81, 255, 16, 32]);

      const gaps = [23, 29, 41, 47, 70, 71, 76, 77, 87, 88, 93, 99, 100, 102, 108, 113];
      for (const g of gaps) {
        const pkt = 1 + Math.floor(g / 16);
        const off = (g % 16) * 4;
        expect([...sim.reports[pkt]!.data.subarray(off, off + 4)]).toEqual([0x81, 0, 0, 0]);
      }
      // The 18 light-strip LEDs sit at wire slots 126..143 and light up in Solid mode.
      for (let w = 126; w <= 143; w++) {
        const pkt = 1 + Math.floor(w / 16);
        const off = (w % 16) * 4;
        expect([...sim.reports[pkt]!.data.subarray(off, off + 4)]).toEqual([0x81, 255, 16, 32]);
      }

      sim.reports.length = 0;
      const f3 = driver.getLayout().keys.find((k) => k.id === 'F3')!.light!;
      expect(f3).toBe(23);
      await driver.setPerKeyRgb({ [f3]: { r: 10, g: 20, b: 30 } });
      // Gap at wire slot 23 stays black; F3 shifts to wire slot 24.
      expect([...sim.reports[2]!.data.subarray(28, 32)]).toEqual([0x81, 0, 0, 0]);
      expect([...sim.reports[2]!.data.subarray(32, 36)]).toEqual([0x81, 10, 20, 30]);
      const effects = driver.getRgbEffects().effects;
      expect(effects.some((e) => e.id === DirectEffect.KEYBOARD)).toBe(false);
    } finally {
      await driver.disconnect();
    }
  });

  it('HyperX Alloy Origins 60: 71 slots, init with 0x05, 5 packets, mirrored Space', async () => {
    expect(oemDirect.ORIGINS_60_LEDS).toHaveLength(71);
    expect([
      oemDirect.ORIGINS_60_LEDS[1],
      oemDirect.ORIGINS_60_LEDS[30],
      oemDirect.ORIGINS_60_LEDS[44],
      oemDirect.ORIGINS_60_LEDS[57],
      oemDirect.ORIGINS_60_LEDS[58],
      oemDirect.ORIGINS_60_LEDS[62],
      oemDirect.ORIGINS_60_LEDS[64],
      oemDirect.ORIGINS_60_LEDS[65],
      oemDirect.ORIGINS_60_LEDS[66],
      oemDirect.ORIGINS_60_LEDS[70],
    ]).toEqual([
      'Esc',
      'Caps',
      'LShift',
      'RShift',
      'LCtrl',
      'Space',
      'RAlt',
      'Menu',
      'RCtrl',
      'Fn',
    ]);

    const sim = oemDirect.hyperxAlloyOrigins60Simulator();
    const { driver } = await connect(sim);
    expect(driver.getLayout().width).toBe(15);
    await driver.setPerKeyRgb({ 1: { r: 1, g: 2, b: 3 }, 62: { r: 40, g: 50, b: 60 } });
    expect(sim.reports).toHaveLength(6);
    expect([...sim.reports[0]!.data.subarray(0, 9)]).toEqual([0x04, 0xf2, 0, 0, 0, 0, 0, 0, 0x05]);
    expect([...sim.reports[1]!.data.subarray(4, 8)]).toEqual([0x81, 1, 2, 3]);
    // Left space (61), Space (62), and right space (63) all sit in packet 4 (offsets 52..63).
    expect([...sim.reports[4]!.data.subarray(52, 64)]).toEqual([
      0x81, 40, 50, 60, 0x81, 40, 50, 60, 0x81, 40, 50, 60,
    ]);

    sim.reports.length = 0;
    await driver.setRgbConfig(solid(9, 8, 7));
    expect([...sim.reports[4]!.data.subarray(52, 64)]).toEqual([
      0x81, 9, 8, 7, 0x81, 9, 8, 7, 0x81, 9, 8, 7,
    ]);
    await driver.disconnect();
  });

  it('HyperX Alloy Origins 65: 77 slots, 65% layout, and mirrored Space LEDs', async () => {
    expect(oemDirect.ORIGINS_65_LEDS).toHaveLength(77);
    const sim = oemDirect.hyperxAlloyOrigins65Simulator();
    const { driver } = await connect(sim);
    expect(driver.getLayout().width).toBe(16);
    await driver.setPerKeyRgb({ 62: { r: 7, g: 8, b: 9 }, 76: { r: 100, g: 110, b: 120 } });
    expect(sim.reports).toHaveLength(6);
    expect([...sim.reports[0]!.data.subarray(0, 9)]).toEqual([0x04, 0xf2, 0, 0, 0, 0, 0, 0, 0x05]);
    expect([...sim.reports[4]!.data.subarray(52, 64)]).toEqual([
      0x81, 7, 8, 9, 0x81, 7, 8, 9, 0x81, 7, 8, 9,
    ]);
    // Right arrow is slot 76 -> packet 5, offset (76 - 64) * 4 = 48.
    expect([...sim.reports[5]!.data.subarray(48, 52)]).toEqual([0x81, 100, 110, 120]);
    await driver.disconnect();
  });

  it('HyperX Origins 2 65: output report 0x44, init + 4 seq packets, mirrored Space', async () => {
    expect(oemDirect.ORIGINS_2_65_LEDS).toHaveLength(74);
    const sim = oemDirect.hyperxOrigins265Simulator();
    const { driver } = await connect(sim);
    const esc = driver.getLayout().keys.find((k) => k.id === 'Esc')!.light!;
    const space = driver.getLayout().keys.find((k) => k.id === 'Space')!.light!;
    const right = driver.getLayout().keys.find((k) => k.id === 'Right')!.light!;
    expect([esc, space, right]).toEqual([0, 66, 73]);

    await driver.setPerKeyRgb({
      [esc]: { r: 11, g: 22, b: 33 },
      [space]: { r: 44, g: 55, b: 66 },
      [right]: { r: 77, g: 88, b: 99 },
    });
    expect(sim.reports).toHaveLength(5);
    const all44 = sim.reports.every(
      (r) => r.op === 'output' && r.id === 0x44 && r.data.length === 64,
    );
    expect(all44).toBe(true);
    expect([...sim.reports[0]!.data.subarray(0, 4)]).toEqual([0x01, 0x04, 0, 0]);
    expect(sim.reports.slice(1).map((r) => [...r.data.subarray(0, 3)])).toEqual([
      [0x02, 0, 0],
      [0x02, 1, 0],
      [0x02, 2, 0],
      [0x02, 3, 0],
    ]);
    expect([...sim.reports[1]!.data.subarray(3, 6)]).toEqual([11, 22, 33]);
    // Left space (65), Space (66), right space (67) in seq 3 -> offsets 18..26.
    expect([...sim.reports[4]!.data.subarray(18, 27)]).toEqual([
      44, 55, 66, 44, 55, 66, 44, 55, 66,
    ]);
    // Right arrow (73) in seq 3 -> offset 3 + 13 * 3 = 42..44.
    expect([...sim.reports[4]!.data.subarray(42, 45)]).toEqual([77, 88, 99]);

    sim.reports.length = 0;
    await driver.setRgbConfig(solid(3, 4, 5));
    expect([...sim.reports[4]!.data.subarray(18, 27)]).toEqual([3, 4, 5, 3, 4, 5, 3, 4, 5]);
    await driver.disconnect();
  });

  it('HyperX Alloy FPS RGB: feature 7 (263 B), 3 channels 10 ms apart, KEYS offsets', async () => {
    expect(oemDirect.FPS_KEYS).toHaveLength(106);
    expect(oemDirect.FPS_LEDS).toHaveLength(106);
    const delays: number[] = [];
    const sim = oemDirect.hyperxAlloyFpsSimulator();
    const { driver } = await connect(sim, async (ms) => {
      delays.push(ms);
    });
    try {
      const esc = driver.getLayout().keys.find((k) => k.id === 'Esc')!.light!;
      const space = driver.getLayout().keys.find((k) => k.id === 'Space')!.light!;
      const kpDot = driver.getLayout().keys.find((k) => k.id === 'KP.')!.light!;
      expect([esc, space, kpDot]).toEqual([0, 59, 105]);

      await driver.setPerKeyRgb({
        [esc]: { r: 10, g: 20, b: 30 },
        [space]: { r: 40, g: 50, b: 60 },
        [kpDot]: { r: 70, g: 80, b: 90 },
      });
      expect(delays).toEqual([10, 10]);
      expect(sim.reports).toHaveLength(3);
      const allFps = sim.reports.every(
        (r) => r.op === 'feature' && r.id === 7 && r.data.length === 263,
      );
      expect(allFps).toBe(true);
      expect(sim.reports.map((r) => [...r.data.subarray(0, 3)])).toEqual([
        [0x16, 0x01, 0xa0],
        [0x16, 0x02, 0xa0],
        [0x16, 0x03, 0xa0],
      ]);
      const rgbAt = (off: number) => sim.reports.map((r) => r.data[off]);
      expect(rgbAt(0x08 - 1)).toEqual([10, 20, 30]);
      expect(rgbAt(0x4d - 1)).toEqual([40, 50, 60]);
      expect(rgbAt(0x95 - 1)).toEqual([70, 80, 90]);
    } finally {
      await driver.disconnect();
    }
  });

  it('resolves every non-empty LED name to a key in the chosen layout', async () => {
    const boards = [
      [oemDirect.hyperxAlloyElite2Simulator(), oemDirect.ELITE2_LEDS],
      [oemDirect.hyperxAlloyOrigins60Simulator(), oemDirect.ORIGINS_60_LEDS],
      [oemDirect.hyperxAlloyOrigins65Simulator(), oemDirect.ORIGINS_65_LEDS],
      [oemDirect.hyperxOrigins265Simulator(), oemDirect.ORIGINS_2_65_LEDS],
      [oemDirect.hyperxAlloyFpsSimulator(), oemDirect.FPS_LEDS],
    ] as const;

    for (const [sim, leds] of boards) {
      const { driver } = await connect(sim, async () => undefined);
      try {
        const byId = new Map(driver.getLayout().keys.map((k) => [k.id, k]));
        const missing = leds.filter((name) => name !== '' && !byId.has(name));
        expect(missing).toEqual([]);
        for (const [i, name] of leds.entries()) {
          if (name !== '') expect(byId.get(name)!.light).toBe(i);
        }
      } finally {
        await driver.disconnect();
      }
    }
  });
});

describe('DirectLightingDriver keep-alive', () => {
  it('re-sends the identical last frame every 1000 ms and stops on disconnect', async () => {
    vi.useFakeTimers();
    const sim = oemDirect.hyperxAlloyElite2Simulator();
    const { driver } = await connect(sim);
    await driver.setRgbConfig(solid(12, 34, 56));
    expect(sim.reports).toHaveLength(10);
    const firstFrame = sim.reports.map((r) => [...r.data]);

    await vi.advanceTimersByTimeAsync(1000);
    expect(sim.reports).toHaveLength(20);
    expect(sim.reports.slice(10, 20).map((r) => [...r.data])).toEqual(firstFrame);

    await vi.advanceTimersByTimeAsync(1000);
    expect(sim.reports).toHaveLength(30);

    await driver.disconnect();
    await vi.advanceTimersByTimeAsync(5000);
    expect(sim.reports).toHaveLength(30);
  });

  it.each([
    ['Alloy Origins', oemDirect.hyperxOriginsSimulator],
    ['Alloy Origins 60', () => oemDirect.hyperxAlloyOrigins60Simulator()],
    ['Alloy Origins 65', oemDirect.hyperxAlloyOrigins65Simulator],
    ['Origins 2 65', oemDirect.hyperxOrigins265Simulator],
    ['Alloy FPS RGB', oemDirect.hyperxAlloyFpsSimulator],
  ])('re-sends the %s frame every 50 ms and stops on disconnect', async (_model, make) => {
    vi.useFakeTimers();
    const sim = make();
    const log = new PacketLog();
    const { driver } = await connect(sim, async () => undefined, log);
    await driver.setRgbConfig(solid(5, 6, 7));
    const firstFrame = sim.reports.map((r) => [...r.data]);
    const n = firstFrame.length;
    expect(n).toBeGreaterThan(0);

    await vi.advanceTimersByTimeAsync(50);
    expect(sim.reports.slice(n).map((r) => [...r.data])).toEqual(firstFrame);
    // Routine repeats would push everything useful out of the bounded traffic log.
    expect(log.all()).toHaveLength(n);

    await driver.disconnect();
    await vi.advanceTimersByTimeAsync(5000);
    expect(sim.reports).toHaveLength(2 * n);
  });

  it('serialises keep-alive refreshes so they never interleave with a user frame', async () => {
    vi.useFakeTimers();
    const sent: Uint8Array[] = [];
    let gate: Promise<void> | null = null;
    const device = new MockHidDevice(
      { vendorId: 0x0951, productId: 0x1711, productName: 'HyperX Alloy Elite 2' },
      [
        {
          info: {
            collections: [
              {
                usagePage: 0xff90,
                usage: 0x01,
                inputReports: [],
                outputReports: [],
                featureReports: [{ reportId: 0, size: 64 }],
              },
            ],
          },
          behavior: {
            onFeatureSet: async (_id, data) => {
              sent.push(data.slice());
              if (sent.length === 11 && gate) await gate;
            },
          },
        },
      ],
    );

    const { driver } = await connect({ device });
    try {
      await driver.setRgbConfig(solid(255, 0, 0));
      expect(sent).toHaveLength(10);

      let release!: () => void;
      gate = new Promise<void>((resolve) => {
        release = resolve;
      });
      vi.advanceTimersByTime(1000);
      for (let i = 0; i < 4; i++) await Promise.resolve();
      // Refresh sent its init packet (index 10) and is paused before its data packets.
      expect(sent).toHaveLength(11);

      const userFrame = driver.setRgbConfig(solid(0, 255, 0));
      for (let i = 0; i < 4; i++) await Promise.resolve();
      // User frame waits for the mutex; no packet interleaved.
      expect(sent).toHaveLength(11);

      release();
      await userFrame;
      expect(sent).toHaveLength(30);
      // Reports 10..19 are the complete red refresh; 20..29 are the complete green user frame.
      expect([...sent[10]!.subarray(0, 2)]).toEqual([0x04, 0xf2]);
      expect([...sent[11]!.subarray(0, 4)]).toEqual([0x81, 255, 0, 0]);
      expect([...sent[19]!.subarray(60, 64)]).toEqual([0x81, 255, 0, 0]);
      expect([...sent[20]!.subarray(0, 2)]).toEqual([0x04, 0xf2]);
      expect([...sent[21]!.subarray(0, 4)]).toEqual([0x81, 0, 255, 0]);
      expect([...sent[29]!.subarray(60, 64)]).toEqual([0x81, 0, 255, 0]);
    } finally {
      await driver.disconnect();
    }
  });

  it('stops the keep-alive timer on a failing refresh without unhandled rejections', async () => {
    vi.useFakeTimers();
    const unhandled: unknown[] = [];
    const onUnhandled = (reason: unknown) => {
      unhandled.push(reason);
    };
    process.on('unhandledRejection', onUnhandled);
    try {
      const sim = oemDirect.hyperxAlloyElite2Simulator();
      const { driver } = await connect(sim);
      await driver.setRgbConfig(solid(10, 20, 30));
      expect(sim.reports).toHaveLength(10);

      // One-shot fault: if the timer were not stopped, the next tick at 2000 ms would succeed.
      sim.device.inject({ kind: 'timeout', op: 'feature-set' });
      await vi.advanceTimersByTimeAsync(1000);
      await vi.advanceTimersByTimeAsync(5000);
      expect(sim.reports).toHaveLength(10);
      expect(unhandled).toEqual([]);
      await driver.disconnect();
    } finally {
      process.off('unhandledRejection', onUnhandled);
    }
  });

  it('stops the keep-alive timer when releasing control back to the keyboard', async () => {
    vi.useFakeTimers();
    class ReleasableKeepAliveDriver extends DirectLightingDriver {
      frames = 0;
      released = false;
      protected takeControl(): Promise<void> {
        return Promise.resolve();
      }
      protected sendFrame(_frame: Rgb[]): Promise<void> {
        this.frames++;
        return Promise.resolve();
      }
      protected override releaseControl(): Promise<void> {
        this.released = true;
        return Promise.resolve();
      }
    }

    const sim = oemDirect.hyperxAlloyElite2Simulator();
    const group = sim.device.group();
    const driver = new ReleasableKeepAliveDriver(
      group,
      group.interfaces[1]!,
      {
        protocolId: 'test-keepalive',
        protocolName: 'test',
        model: 'test',
        leds: ['Esc'],
        size: '60',
        source: 'test',
        evidence: Evidence.INFERRED,
        canRelease: true,
        keepAliveMs: 1000,
      },
      { store: new MemoryStateStore(), open: (i) => group.openInterface(i) },
    );
    await driver.connect();
    await driver.setRgbConfig(solid(1, 2, 3));
    await vi.advanceTimersByTimeAsync(1000);
    expect(driver.frames).toBe(2);

    await driver.setRgbConfig({ ...solid(0, 0, 0), effect: DirectEffect.KEYBOARD });
    expect(driver.released).toBe(true);
    await vi.advanceTimersByTimeAsync(5000);
    expect(driver.frames).toBe(2);
    await driver.disconnect();
  });

  it('snapshots per-key colours so caller mutations do not alter refreshes', async () => {
    vi.useFakeTimers();
    const sim = oemDirect.hyperxAlloyElite2Simulator();
    const { driver } = await connect(sim);
    try {
      const escColor: Rgb = { r: 10, g: 20, b: 30 };
      const colors: Record<number, Rgb> = { 0: escColor };
      await driver.setPerKeyRgb(colors);
      expect(sim.reports).toHaveLength(10);
      const initialFrame = sim.reports.map((r) => [...r.data]);

      escColor.r = 250;
      escColor.g = 251;
      escColor.b = 252;
      colors[0] = { r: 200, g: 201, b: 202 };

      await vi.advanceTimersByTimeAsync(1000);
      expect(sim.reports).toHaveLength(20);
      expect(sim.reports.slice(10, 20).map((r) => [...r.data])).toEqual(initialFrame);
    } finally {
      await driver.disconnect();
    }
  });

  it('keeps refreshing the last good frame when a new one fails', async () => {
    vi.useFakeTimers();
    const sim = oemDirect.hyperxAlloyElite2Simulator();
    const { driver } = await connect(sim);
    await driver.setRgbConfig(solid(1, 2, 3));
    const good = sim.reports.map((r) => [...r.data]);
    sim.device.inject({ kind: 'timeout', op: 'feature-set' });
    await expect(driver.setRgbConfig(solid(9, 9, 9))).rejects.toThrow();
    sim.reports.length = 0;
    await vi.advanceTimersByTimeAsync(1000);
    expect(sim.reports.map((r) => [...r.data])).toEqual(good);
    await driver.disconnect();
  });

  it('counts the refresh time from the end of a frame that crossed the previous deadline', async () => {
    vi.useFakeTimers();
    const sim = oemDirect.hyperxAlloyFpsSimulator();
    let gate = Promise.resolve();
    const { driver } = await connect(sim, () => gate);
    await driver.setRgbConfig(solid(1, 1, 1));
    let release = (): void => undefined;
    gate = new Promise((resolve) => (release = resolve));
    const second = driver.setRgbConfig(solid(2, 2, 2));
    await vi.advanceTimersByTimeAsync(75);
    expect(sim.reports).toHaveLength(4);
    gate = Promise.resolve();
    release();
    await second;
    await vi.advanceTimersByTimeAsync(49);
    expect(sim.reports).toHaveLength(6);
    await vi.advanceTimersByTimeAsync(1);
    expect(sim.reports).toHaveLength(9);
    await driver.disconnect();
  });

  it('refuses a change that was started on an earlier connection', async () => {
    const sim = oemDirect.hyperxAlloyElite2Simulator();
    const group = sim.device.group();
    const registry = createDefaultRegistry();
    const store = new MemoryStateStore();
    let answer = (): void => undefined;
    const slow = new Promise<void>((resolve) => (answer = resolve));
    const read = store.get.bind(store);
    store.get = async <T>(key: string) => {
      await slow;
      return read<T>(key);
    };
    const detection = await registry.detect(group, { level: 'handshake' });
    const kb = await openDriver(group, detection, { registry, log: new PacketLog(), store });
    const driver = kb.driver as DirectLightingDriver;
    const stale = driver.setRgbConfig(solid(1, 2, 3));
    await driver.disconnect();
    await driver.connect();
    answer();
    await expect(stale).rejects.toThrow('Not connected');
    expect(sim.reports).toEqual([]);
    await driver.disconnect();
  });

  it('keeps at most one connection, whatever overlaps', async () => {
    const sim = oemDirect.hyperxAlloyFpsSimulator();
    const group = sim.device.group();
    let open = 0;
    class PlainDriver extends DirectLightingDriver {
      protected takeControl = () => Promise.resolve();
      protected sendFrame = () => Promise.resolve();
    }
    const driver = new PlainDriver(
      group,
      group.interfaces[0]!,
      {
        ...{ protocolId: 'test', protocolName: 'test', model: 'test', leds: ['Esc'], size: '60' },
        ...{ source: 'test', evidence: Evidence.INFERRED, canRelease: false },
        keepAliveMs: 1000,
      },
      {
        store: new MemoryStateStore(),
        open: async (i) => {
          const inner = await group.openInterface(i);
          open++;
          const t = Object.create(inner) as typeof inner;
          t.close = () => (open--, inner.close());
          return t;
        },
      },
    );
    await Promise.all([driver.connect(), driver.connect()]);
    expect(open).toBe(1);
    await Promise.all([driver.connect(), driver.disconnect()]);
    expect(open).toBe(0);
    await driver.connect();
    await Promise.all([driver.disconnect(), driver.disconnect(), driver.connect()]);
    expect(open).toBe(1);
    await driver.disconnect();
    expect(open).toBe(0);
  });

  it('gives the lighting back as the last thing it sends, also when a change is waiting', async () => {
    const sent: string[] = [];
    class ReleasingDriver extends DirectLightingDriver {
      protected takeControl = () => Promise.resolve(void sent.push('take'));
      protected sendFrame = () => Promise.resolve(void sent.push('frame'));
      protected override releaseControl = () => Promise.resolve(void sent.push('release'));
    }
    const group = oemDirect.hyperxAlloyFpsSimulator().device.group();
    const driver = new ReleasingDriver(
      group,
      group.interfaces[0]!,
      {
        ...{ protocolId: 'test', protocolName: 'test', model: 'test', leds: ['Esc'], size: '60' },
        ...{ source: 'test', evidence: Evidence.INFERRED },
        ...{ canRelease: true, releaseOnDisconnect: true },
      },
      { store: new MemoryStateStore(), open: (i) => group.openInterface(i) },
    );
    await driver.connect();
    await driver.disconnect();
    expect(sent).toEqual([]); // nothing was taken, so nothing is given back
    await driver.connect();
    await driver.setRgbConfig(solid(1, 2, 3));
    const closing = driver.disconnect();
    const late = driver.setRgbConfig(solid(4, 5, 6));
    await expect(late).rejects.toThrow('Not connected');
    await closing;
    expect(sent).toEqual(['take', 'frame', 'release']);
  });

  it('drops an in-flight FPS refresh after disconnect and reconnect between planes', async () => {
    vi.useFakeTimers();
    const unhandled: unknown[] = [];
    const onUnhandled = (reason: unknown) => {
      unhandled.push(reason);
    };
    process.on('unhandledRejection', onUnhandled);
    let gate: Promise<void> | null = null;
    let releaseGate = (): void => undefined;
    const sim = oemDirect.hyperxAlloyFpsSimulator();
    const { driver } = await connect(sim, async () => {
      if (gate) await gate;
    });
    try {
      await driver.setRgbConfig(solid(10, 20, 30));
      expect(sim.reports).toHaveLength(3);

      // Pause the refresh after the red plane, before green and blue.
      gate = new Promise<void>((resolve) => {
        releaseGate = resolve;
      });
      vi.advanceTimersByTime(1000);
      for (let i = 0; i < 10; i++) await Promise.resolve();
      expect(sim.reports).toHaveLength(4);
      expect([...sim.reports[3]!.data.subarray(0, 3)]).toEqual([0x16, 0x01, 0xa0]);

      // Disconnect and reconnect while the old refresh is paused between planes. The new connection
      // opens once the old refresh has ended, which must not send its green and blue planes.
      await driver.disconnect();
      sim.reports.length = 0;
      const reconnected = driver.connect();
      gate = null;
      releaseGate();
      await reconnected;
      expect(sim.reports).toEqual([]);

      await vi.advanceTimersByTimeAsync(5000);
      expect(sim.reports).toEqual([]);

      // New frames on the reconnected driver work normally.
      await driver.setRgbConfig(solid(1, 2, 3));
      expect(sim.reports).toHaveLength(3);
      expect(sim.reports.map((r) => [...r.data.subarray(0, 3)])).toEqual([
        [0x16, 0x01, 0xa0],
        [0x16, 0x02, 0xa0],
        [0x16, 0x03, 0xa0],
      ]);
      expect(sim.reports.map((r) => r.data[0x08 - 1])).toEqual([1, 2, 3]);
      expect(unhandled).toEqual([]);
    } finally {
      releaseGate();
      await driver.disconnect();
      process.off('unhandledRejection', onUnhandled);
    }
  });

  it('drops a queued refresh when a user frame completes past the prior deadline', async () => {
    vi.useFakeTimers();
    let gate: Promise<void> | null = null;
    let releaseGate = (): void => undefined;
    let onSleep: (() => void) | null = null;
    const sim = oemDirect.hyperxAlloyFpsSimulator();
    const { driver } = await connect(sim, async () => {
      onSleep?.();
      if (gate) await gate;
    });
    try {
      await driver.setRgbConfig(solid(255, 0, 0));
      expect(sim.reports).toHaveLength(3);

      // Start frame B 5 ms before frame A's 50 ms deadline and pause between planes.
      await vi.advanceTimersByTimeAsync(45);
      const paused = new Promise<void>((resolve) => {
        onSleep = resolve;
      });
      gate = new Promise<void>((resolve) => {
        releaseGate = resolve;
      });
      const userFrame = driver.setRgbConfig(solid(0, 255, 0));
      await paused;
      expect(sim.reports).toHaveLength(4);
      expect(sim.reports[3]!.data[0x08 - 1]).toBe(0);

      // Advance past frame A's 50 ms deadline so A's refresh fires and queues behind B.
      vi.advanceTimersByTime(20);
      for (let i = 0; i < 10; i++) await Promise.resolve();
      expect(sim.reports).toHaveLength(4);

      // Complete frame B; the queued refresh from A must be dropped instead of re-sending B.
      onSleep = null;
      gate = null;
      releaseGate();
      await userFrame;
      for (let i = 0; i < 10; i++) await Promise.resolve();
      expect(sim.reports).toHaveLength(6);
      expect(sim.reports.slice(3, 6).map((r) => r.data[0x08 - 1])).toEqual([0, 255, 0]);

      // No refresh fires until a full 50 ms after frame B completed.
      await vi.advanceTimersByTimeAsync(49);
      expect(sim.reports).toHaveLength(6);

      await vi.advanceTimersByTimeAsync(1);
      expect(sim.reports).toHaveLength(9);
      expect(sim.reports.slice(6, 9).map((r) => r.data[0x08 - 1])).toEqual([0, 255, 0]);
    } finally {
      releaseGate();
      await driver.disconnect();
    }
  });
});
