import { describe, expect, it } from 'vitest';
import {
  comparableKeys,
  Evidence,
  MemoryStateStore,
  ProtocolError,
  ReadbackMismatchError,
  TimeoutError,
  guardWrites,
  UnsupportedFeatureError,
} from '@openkey/core';
import type { KeyAction, LayerId, Macro } from '@openkey/core';
import { MockHidDevice } from '@openkey/hid';
import {
  ProtocolRegistry,
  checkManifest,
  checkMatchPurity,
  checkProbeTraffic,
  connectKeyboard,
} from '@openkey/protocols';
import {
  EFFECT_OFF,
  GLRA_K6_N1,
  HCY_K006,
  K009,
  SD014_K007,
  SDCX_GROUP,
  SDCX_MODELS,
  SDCX_PROTOCOL_ID,
  SDCX_REPLY_MARK,
  SDCX_REPORT_BYTES,
  SD_K4,
  SdcxKeypadDriver,
  SdcxKeypadSimulator,
  SdcxSession,
  Sub,
  sdcxKeypadProtocol,
} from '../../packages/protocols/src/families/sdcx-keypad/index.js';
import { noSleep } from '../helpers.js';

function registry(): ProtocolRegistry {
  return new ProtocolRegistry().register(sdcxKeypadProtocol);
}

async function open(sim = new SdcxKeypadSimulator()) {
  const res = await connectKeyboard(sim.device.group(), {
    registry: registry(),
    level: 'handshake',
    store: new MemoryStateStore(),
    cmdDelayMs: 0,
    sleep: noSleep,
  });
  const driver = res.driver as SdcxKeypadDriver;
  return { sim, driver, res };
}

const outPackets = (sim: SdcxKeypadSimulator, sub?: number) =>
  sim.device.traffic
    .filter((t) => t.op === 'output' && (sub === undefined || t.data[1] === sub))
    .map((t) => t.data);

describe('SDCX macro pads and small keyboards (sdcx-keypad)', () => {
  it('passes adapter manifest, matcher purity and probe traffic conformance checks', async () => {
    expect(checkManifest(sdcxKeypadProtocol)).toEqual([]);
    const sim = new SdcxKeypadSimulator(HCY_K006);
    const group = sim.device.group();
    expect(checkMatchPurity(sdcxKeypadProtocol, group)).toEqual([]);

    for (const level of ['descriptor', 'passive', 'handshake'] as const) {
      sim.device.traffic.length = 0;
      const report = await registry().detect(group, { level });
      expect(checkProbeTraffic(sdcxKeypadProtocol, sim.device.traffic, level)).toEqual([]);
      if (level === 'handshake') {
        expect(report.selected?.protocolId).toBe(SDCX_PROTOCOL_ID);
      } else {
        expect(sim.device.traffic).toHaveLength(0);
      }
    }
  });

  it('recognises and connects every documented keypad without leaking serial bytes', async () => {
    const expectedKeys: Record<string, { inputs: number; lights: number; effects: number }> = {
      [HCY_K006.id]: { inputs: 9, lights: 6, effects: 6 },
      [SD014_K007.id]: { inputs: 18, lights: 12, effects: 6 },
      [GLRA_K6_N1.id]: { inputs: 9, lights: 6, effects: 13 },
      [SD_K4.id]: { inputs: 4, lights: 4, effects: 6 },
      [K009.id]: { inputs: 15, lights: 9, effects: 6 },
    };

    for (const model of SDCX_MODELS) {
      const sim = new SdcxKeypadSimulator(model);
      const { driver, res } = await open(sim);
      expect(res.detection.selected?.protocolId).toBe(SDCX_PROTOCOL_ID);

      const info = await driver.getDeviceInfo();
      expect(info.model).toBe(`${model.brand} ${model.model}`);
      expect(info.firmware).toMatchObject({ version: '106', confidence: Evidence.OBSERVED });
      expect(JSON.stringify([info, res.detection])).not.toContain(sim.serial);

      const layout = driver.getLayout();
      const exp = expectedKeys[model.id]!;
      expect(layout.keys).toHaveLength(exp.inputs);
      expect(new Set(layout.keys.map((k) => k.slot)).size).toBe(exp.inputs);
      expect(layout.keys.filter((k) => k.light !== null)).toHaveLength(exp.lights);
      expect(driver.getRgbEffects().effects).toHaveLength(exp.effects);

      // Every writable capability must stay INFERRED (never VERIFIED).
      const caps = driver.getCapabilities();
      for (const support of Object.values(caps)) {
        if (support.write) expect(support.confidence).toBe(Evidence.INFERRED);
      }
      expect(caps.macros.write).toBe(true);
      expect(await driver.getMacros()).toEqual([]);

      await driver.disconnect();
    }
  });

  it('rejects unlisted USB IDs and devices without the FF00:0002 configuration channel', () => {
    const unlisted = new SdcxKeypadSimulator(HCY_K006, {
      vendorId: 0x0816,
      productId: 0x9999,
      productName: 'Unknown',
    }).device.group();
    expect(sdcxKeypadProtocol.match(unlisted).applicable).toBe(false);
    expect(sdcxKeypadProtocol.probePlan.autoConsent(unlisted).auto).toBe(false);

    const wrongChannel = new MockHidDevice(
      { vendorId: HCY_K006.vendorId, productId: HCY_K006.productId, productName: 'HCY-K006' },
      [
        {
          info: {
            collections: [
              {
                usagePage: 0xff00,
                usage: 0x0001,
                inputReports: [{ reportId: 0, size: 64 }],
                outputReports: [{ reportId: 0, size: 64 }],
                featureReports: [],
              },
            ],
          },
          behavior: {},
        },
      ],
    ).group();
    expect(sdcxKeypadProtocol.match(wrongChannel).applicable).toBe(false);
  });

  it('rejects a silent keypad or broken probe reply without guessing', async () => {
    const silentSim = new SdcxKeypadSimulator(HCY_K006);
    silentSim.silent.add(Sub.GET_CONFIG);
    const silentReport = await registry().detect(silentSim.device.group(), { level: 'handshake' });
    expect(silentReport.selected).toBeNull();
    expect(silentReport.candidates[0]?.probe?.identified).toBeFalsy();

    const wrongCases: Uint8Array[] = [
      new Uint8Array(SDCX_REPORT_BYTES), // all zeros
      Uint8Array.from([0x55, Sub.GET_CONFIG, 40, ...Array(61).fill(0)]), // wrong reply marker
      Uint8Array.from([SDCX_REPLY_MARK, Sub.GET_CONFIG, 10, ...Array(61).fill(0)]), // length < 14
      (() => {
        const wrongPid = new Uint8Array(SDCX_REPORT_BYTES);
        wrongPid.set([SDCX_REPLY_MARK, Sub.GET_CONFIG, 40, 0, 0, 1, 0, 0x99, 0x99, 106, 0]);
        wrongPid[17] = 3;
        return wrongPid;
      })(),
    ];

    for (const bad of wrongCases) {
      const sim = new SdcxKeypadSimulator(HCY_K006);
      sim.badReply.set(Sub.GET_CONFIG, bad);
      const report = await registry().detect(sim.device.group(), { level: 'handshake' });
      expect(report.selected).toBeNull();
      expect(report.candidates[0]?.probe?.identified).toBeFalsy();
    }

    const wrongPidSim = new SdcxKeypadSimulator(HCY_K006);
    wrongPidSim.badReply.set(Sub.GET_CONFIG, wrongCases[3]!);
    await expect(open(wrongPidSim)).rejects.toThrow();
  });

  it('refuses unexpected layer counts or profile states at connect with zero writes', async () => {
    const badLayers = new SdcxKeypadSimulator(HCY_K006);
    badLayers.layerCnt = 0;
    const g1 = badLayers.device.group();
    const d1 = new SdcxKeypadDriver(g1, g1.interfaces[1]!, HCY_K006, {
      store: new MemoryStateStore(),
      open: (i) => g1.openInterface(i),
      timeoutMs: 30,
    });
    await expect(d1.connect()).rejects.toThrow(/layers/);
    expect(badLayers.commands).toEqual([Sub.GET_CONFIG]);

    const badProfile = new SdcxKeypadSimulator(HCY_K006);
    badProfile.profileCnt = 2;
    badProfile.profile = 5;
    const g2 = badProfile.device.group();
    const d2 = new SdcxKeypadDriver(g2, g2.interfaces[1]!, HCY_K006, {
      store: new MemoryStateStore(),
      open: (i) => g2.openInterface(i),
      timeoutMs: 30,
    });
    await expect(d2.connect()).rejects.toThrow(/profile/);
    expect(badProfile.commands).toEqual([Sub.GET_CONFIG]);
  });

  it('closes a rejected reconnect and leaves no writable capabilities', async () => {
    const sim = new SdcxKeypadSimulator(HCY_K006);
    const group = sim.device.group();
    const driver = new SdcxKeypadDriver(group, group.interfaces[1]!, HCY_K006, {
      store: new MemoryStateStore(),
      open: (iface) => group.openInterface(iface),
    });
    await driver.connect();
    const map = await driver.getKeymap();
    map.slots[0] = { kind: 'keyboard', usage: 4, modifiers: 0 };
    expect(driver.getCapabilities().macros.write).toBe(true);
    await driver.disconnect();
    expect(driver.getKeyActionKinds()).toEqual([]);
    expect((await driver.getDeviceInfo()).firmware.version).toBeNull();

    sim.pid = SD_K4.productId;
    sim.commands.length = 0;
    await expect(driver.connect()).rejects.toThrow(/product ID/);
    expect(sim.device.transportFor(0xff00)?.opened).toBe(false);
    for (const capability of Object.values(driver.getCapabilities())) {
      expect(capability.write).toBe(false);
    }
    await expect(driver.setKeymap(map)).rejects.toThrow();
    await expect(driver.setMacros([])).rejects.toThrow();
    await expect(driver.setSystemSettings({ sleepTime: 60 })).rejects.toThrow();
    expect(sim.commands).toEqual([Sub.GET_CONFIG]);
  });

  it('refuses firmware, bootloader, reset, OEM and profile selection commands', async () => {
    const sim = new SdcxKeypadSimulator(HCY_K006);
    const group = sim.device.group();
    const transport = await group.openInterface(group.interfaces[1]!);
    const session = new SdcxSession(transport, { timeoutMs: 30 });

    const forbidden: [group: number, sub: number, payload: number[]][] = [
      [SDCX_GROUP, 0x55, [0xff, 0, 0]], // startUpdate
      [SDCX_GROUP, 0x55, [0xff, 1, 0]], // connectBootLoader
      [SDCX_GROUP, 0x55, [0xff, 2, 4, 0, 0, 0, 0]], // startWriteRom
      [SDCX_GROUP, 0x5a, [0xa0]], // startUpdateForArtery
      [0x55, 0xff, [0, 0]], // raw firmware update group
      [0x5a, 0xa0, []], // raw Artery update group
      [SDCX_GROUP, 0x0f, [0xff]], // restore factory settings
      [SDCX_GROUP, 0x0f, [4]], // reset macro area
      [SDCX_GROUP, 0xfb, [1]],
      [SDCX_GROUP, 0x40, [59, 0, 0]], // OEM/URL write
      [SDCX_GROUP, 0x41, [56, 0, 0]], // OEM/URL read
    ];

    for (const [grp, sub, payload] of forbidden) {
      await expect(session.request(sub, payload, grp)).rejects.toBeInstanceOf(ProtocolError);
    }
    expect(sim.device.traffic).toHaveLength(0);
    await transport.close();
  });

  it('ignores late answers after a timeout and unsolicited AA FA lighting notices', async () => {
    const sim = new SdcxKeypadSimulator(HCY_K006);
    sim.asyncLightEvery = 1;
    const group = sim.device.group();
    const transport = await group.openInterface(group.interfaces[1]!);
    const session = new SdcxSession(transport, { timeoutMs: 25 });

    // Timeout on GET_LIGHT.
    sim.silent.add(Sub.GET_LIGHT);
    await expect(session.getLightBlock()).rejects.toBeInstanceOf(TimeoutError);

    // Late answer to GET_LIGHT arrives after timeout, with distinct stale bytes.
    const lateLight = new Uint8Array(SDCX_REPORT_BYTES);
    lateLight.set([SDCX_REPLY_MARK, Sub.GET_LIGHT, 11, 0, 0, 1, 0, 4, 1, 1, 0, 0, 0, 99, 99, 99]);
    sim.emitLate(lateLight);

    sim.silent.clear();
    sim.nextPreamble = lateLight;
    await expect(session.getLightBlock()).rejects.toBeInstanceOf(TimeoutError);
    expect(outPackets(sim, Sub.GET_LIGHT)).toHaveLength(1);

    // Mid-flight late answer for another sub-command arriving before GET_CONFIG reply is skipped.
    sim.nextPreamble = lateLight;
    const cfg = await session.getConfig();
    expect(cfg.pid).toBe(HCY_K006.productId);
    expect(cfg.firmware).toBe(106);

    await transport.close();
  });

  describe('global lighting', () => {
    it('sends exact Off packet and keeps unknown bytes on active modes', async () => {
      const sim = new SdcxKeypadSimulator(HCY_K006);
      sim.lightBlock = Uint8Array.from([1, 0, 1, 4, 2, 0, 1, 0, 0, 255, 255]);
      const { driver } = await open(sim);

      sim.device.traffic.length = 0;
      await driver.setRgbConfig({
        effect: EFFECT_OFF,
        brightness: 4,
        speed: 2,
        direction: 'right',
        colorful: false,
        color: { r: 255, g: 0, b: 0 },
      });

      const offWrites = outPackets(sim, Sub.SET_LIGHT);
      expect(offWrites).toHaveLength(1);
      expect([...offWrites[0]!.subarray(0, 16)]).toEqual([
        0x06, 0x0b, 0x0b, 0x00, 0x00, 0x01, 0x00, 0x00, 0x00, 0x00, 0x00, 0x00, 0x00, 0x00, 0x00,
        0x00,
      ]);
      expect(offWrites[0]!.subarray(16).every((b) => b === 0)).toBe(true);
      expect((await driver.getRgbConfig()).effect).toBe(EFFECT_OFF);

      // Switching to Breath fetches mode defaults via [22] and preserves reserved byte 0x3a.
      sim.device.traffic.length = 0;
      await driver.setRgbConfig({
        effect: 2,
        brightness: 2,
        speed: 3,
        direction: 'right',
        colorful: false,
        color: { r: 0, g: 255, b: 0 },
      });

      const defQueries = outPackets(sim, Sub.GET_MODE_DEFAULTS);
      expect(defQueries).toHaveLength(1);
      expect([...defQueries[0]!.subarray(0, 8)]).toEqual([0x06, 0x16, 0, 0, 0, 1, 0, 2]);
      expect(sim.lightBlock[1]).toBe(0x3a);
      expect(sim.lightBlock[2]).toBe(2);
      expect(sim.lightBlock[3]).toBe(2);
      expect(sim.lightBlock[4]).toBe(3);
      expect(sim.lightBlock[6]).toBe(1);
      // Brightness-coupled V: floor(1 * 255 * 2 / 4) = 127.
      expect(sim.lightBlock[10]).toBe(127);

      const back = await driver.getRgbConfig();
      expect(back.effect).toBe(2);
      expect(back.brightness).toBe(2);
      expect(back.speed).toBe(3);
      expect(back.colorful).toBe(false);
      expect(back.color.g).toBeGreaterThanOrEqual(250);

      // Rainbow/palette flag sets wire color byte to 0; brightness=0 forces v=0.
      await driver.setRgbConfig({
        effect: 4,
        brightness: 0,
        speed: 4,
        direction: 'right',
        colorful: false,
        color: { r: 255, g: 255, b: 255 },
      });
      expect(sim.lightBlock[3]).toBe(0);
      expect(sim.lightBlock[10]).toBe(0);

      await driver.setRgbConfig({
        effect: 4,
        brightness: 4,
        speed: 1,
        direction: 'right',
        colorful: true,
        color: { r: 255, g: 0, b: 0 },
      });
      expect(sim.lightBlock[6]).toBe(0);
      expect((await driver.getRgbConfig()).colorful).toBe(true);

      // Refuses unsupported mode numbers and reports read-back mismatch when frozen.
      sim.device.traffic.length = 0;
      await expect(
        driver.setRgbConfig({
          effect: 99,
          brightness: 4,
          speed: 2,
          direction: 'right',
          colorful: false,
          color: { r: 255, g: 0, b: 0 },
        }),
      ).rejects.toBeInstanceOf(ProtocolError);
      expect(outPackets(sim, Sub.GET_MODE_DEFAULTS)).toHaveLength(0);
      expect(outPackets(sim, Sub.SET_LIGHT)).toHaveLength(0);

      sim.frozen.add(Sub.SET_LIGHT);
      await expect(
        driver.setRgbConfig({
          effect: 1,
          brightness: 3,
          speed: 1,
          direction: 'right',
          colorful: false,
          color: { r: 0, g: 0, b: 255 },
        }),
      ).rejects.toBeInstanceOf(ReadbackMismatchError);
    });
  });

  describe('per-key RGB', () => {
    it('writes single [20] and bulk [18] colours, keeps gaps and reads back', async () => {
      const sim = new SdcxKeypadSimulator(HCY_K006);
      // Record unmapped gap indices (6..15) and knob indices (16..18) before writing.
      const untouchedBefore = sim.perKeyRgb.slice(6 * 3, 19 * 3);
      const { driver } = await open(sim);

      // Single-key write uses command [20] with exact offset idx * 3 at wire offset 3..4.
      sim.device.traffic.length = 0;
      await driver.setPerKeyRgb({ 2: { r: 10, g: 20, b: 30 } });
      const single = outPackets(sim, Sub.SET_PER_KEY_RGB_SINGLE);
      expect(single).toHaveLength(1);
      expect([...single[0]!.subarray(0, 11)]).toEqual([
        0x06, 0x14, 0x03, 6, 0, 0, 0, 0, 10, 20, 30,
      ]);
      expect((await driver.getPerKeyRgb())[2]).toEqual({ r: 10, g: 20, b: 30 });

      // Multi-key write uses bulk [18]: 19 * 3 = 57 bytes -> 2 chunks (56 + 1), len bytes 59 and 4.
      sim.device.traffic.length = 0;
      await driver.setPerKeyRgb({
        0: { r: 255, g: 0, b: 0 },
        5: { r: 0, g: 128, b: 255 },
      });
      const bulk = outPackets(sim, Sub.SET_PER_KEY_RGB_BULK);
      expect(bulk).toHaveLength(2);
      expect([...bulk[0]!.subarray(0, 11)]).toEqual([0x06, 0x12, 59, 0, 0, 0, 0, 0, 255, 0, 0]);
      expect([...bulk[1]!.subarray(0, 8)]).toEqual([0x06, 0x12, 4, 56, 0, 0, 0, 0]);
      // Unmapped gap and knob indices must stay byte-for-byte identical.
      expect(sim.perKeyRgb.slice(6 * 3, 19 * 3)).toEqual(untouchedBefore);
      expect(await driver.getPerKeyRgb()).toMatchObject({
        0: { r: 255, g: 0, b: 0 },
        2: { r: 10, g: 20, b: 30 },
        5: { r: 0, g: 128, b: 255 },
      });

      // Knob slots (state 0) and unknown indices are refused without writing.
      await expect(driver.setPerKeyRgb({ 16: { r: 1, g: 2, b: 3 } })).rejects.toBeInstanceOf(
        ProtocolError,
      );
      await expect(driver.setPerKeyRgb({ 99: { r: 1, g: 2, b: 3 } })).rejects.toBeInstanceOf(
        ProtocolError,
      );

      // Frozen bulk write triggers ReadbackMismatchError.
      sim.frozen.add(Sub.SET_PER_KEY_RGB_BULK);
      await expect(
        driver.setPerKeyRgb({
          0: { r: 1, g: 1, b: 1 },
          1: { r: 2, g: 2, b: 2 },
        }),
      ).rejects.toBeInstanceOf(ReadbackMismatchError);
    });
  });

  describe('keymaps, knobs and layers', () => {
    it('reads and writes key and knob slots across layers, keeping gaps', async () => {
      const sim = new SdcxKeypadSimulator(HCY_K006);
      const gapBefore = sim.keymaps[1]!.slice(6 * 4, 16 * 4);
      const { driver } = await open(sim);

      expect(driver.getLayerIds()).toEqual(['base', 'fn', 'layer2']);
      expect(driver.getKeyActionKinds()).toContain('keyboard');

      const fnMap = await driver.getKeymap('fn');
      expect(
        Object.keys(fnMap.slots)
          .map(Number)
          .sort((a, b) => a - b),
      ).toEqual([0, 1, 2, 3, 4, 5, 16, 17, 18]);

      // Single knob slot update uses command [16] with offset 17 * 4 = 68 (0x44, 0x00).
      sim.device.traffic.length = 0;
      const knobAction: KeyAction = { kind: 'keyboard', modifiers: 3, usage: 22 };
      await driver.setKeymap({ layer: 'fn', slots: { 17: knobAction }, provenance: 'device' });
      const single = outPackets(sim, Sub.SET_KEY_SINGLE);
      expect(single).toHaveLength(1);
      expect([...single[0]!.subarray(0, 12)]).toEqual([
        0x06, 0x10, 7, 68, 0, 0, 1, 0, 32, 3, 22, 0,
      ]);
      expect((await driver.getKeymap('fn')).slots[17]).toEqual(knobAction);

      // Multi-slot update uses bulk [9]: 19 * 4 = 76 bytes -> 2 chunks (56 + 20), len 59 and 23.
      sim.device.traffic.length = 0;
      await driver.setKeymap({
        layer: 'fn',
        slots: {
          0: { kind: 'keyboard', modifiers: 64, usage: 4 },
          1: { kind: 'keyboard', modifiers: 0, usage: 229 },
          16: { kind: 'consumer', usage: 233 },
        },
        provenance: 'device',
      });
      const bulk = outPackets(sim, Sub.SET_KEYMAP_BULK);
      expect(bulk).toHaveLength(2);
      expect([...bulk[0]!.subarray(0, 12)]).toEqual([0x06, 0x09, 59, 0, 0, 0, 1, 0, 32, 64, 4, 0]);
      expect([...bulk[1]!.subarray(0, 8)]).toEqual([0x06, 0x09, 23, 56, 0, 0, 1, 0]);
      // Gap indices 6..15 must remain untouched.
      expect(sim.keymaps[1]!.slice(6 * 4, 16 * 4)).toEqual(gapBefore);
      expect((await driver.getKeymap('fn')).slots[16]).toEqual({
        kind: 'consumer',
        usage: 233,
      });

      expect([...sim.keymaps[1]!.slice(4, 8)]).toEqual([32, 0, 229, 0]);
      sim.device.traffic.length = 0;
      for (const bad of [
        { layer: 'base' as LayerId, slots: { 0: { kind: 'raw', bytes: [31, 99, 0, 0] } } },
        { layer: 'base' as LayerId, slots: { 0: { kind: 'raw', bytes: [1, 2] } } },
        { layer: 'base' as LayerId, slots: { 10: { kind: 'raw', bytes: [1, 2, 3, 4] } } },
        { layer: 'layer5' as LayerId, slots: { 0: { kind: 'raw', bytes: [1, 2, 3, 4] } } },
      ] as { layer: LayerId; slots: Record<number, KeyAction> }[]) {
        await expect(driver.setKeymap({ ...bad, provenance: 'device' })).rejects.toBeInstanceOf(
          ProtocolError,
        );
      }
      expect(outPackets(sim, Sub.SET_KEY_SINGLE)).toHaveLength(0);
      expect(outPackets(sim, Sub.SET_KEYMAP_BULK)).toHaveLength(0);

      sim.frozen.add(Sub.SET_KEY_SINGLE);
      await expect(
        driver.setKeymap({
          layer: 'base',
          slots: { 0: { kind: 'disabled' } },
          provenance: 'device',
        }),
      ).rejects.toBeInstanceOf(ReadbackMismatchError);
    });
  });

  describe('auto-sleep and profiles', () => {
    it('verifies auto-sleep and only reads the active profile', async () => {
      const sim = new SdcxKeypadSimulator(SD_K4);
      const { driver } = await open(sim);

      expect(await driver.getSystemSettings()).toEqual({ sleepTime: 300 });
      sim.device.traffic.length = 0;
      await driver.setSystemSettings({ sleepTime: 600 });
      const sleepPkt = outPackets(sim, Sub.SET_AUTO_SLEEP);
      expect(sleepPkt).toHaveLength(1);
      expect([...sleepPkt[0]!.subarray(0, 7)]).toEqual([0x06, 0xfc, 2, 0, 0, 0x58, 0x02]);
      expect(await driver.getSystemSettings()).toEqual({ sleepTime: 600 });

      await expect(driver.setSystemSettings({ sleepTime: -1 })).rejects.toBeInstanceOf(
        ProtocolError,
      );
      await expect(driver.setSystemSettings({ sleepTime: 70000 })).rejects.toBeInstanceOf(
        ProtocolError,
      );

      sim.frozen.add(Sub.SET_AUTO_SLEEP);
      await expect(driver.setSystemSettings({ sleepTime: 120 })).rejects.toBeInstanceOf(
        ReadbackMismatchError,
      );

      expect(await driver.getActiveProfile()).toBe(0);
      expect(driver.getCapabilities().profiles.write).toBe(false);
      expect('setActiveProfile' in driver).toBe(false);
    });

    it('omits sleep capability when GET_CONFIG length is below 16', async () => {
      const sim = new SdcxKeypadSimulator(SD_K4);
      sim.reportSleepField = false;
      const { driver } = await open(sim);
      expect(driver.getCapabilities().sleep.write).toBe(false);
      await expect(driver.getSystemSettings()).rejects.toBeInstanceOf(UnsupportedFeatureError);
    });
  });

  it.each([SD014_K007, SD_K4, K009])('sets brightness and speed on $model', async (model) => {
    const sim = new SdcxKeypadSimulator(model);
    const { driver } = await open(sim);
    const config = { ...(await driver.getRgbConfig()), effect: 2, brightness: 3, speed: 1 };
    await driver.setRgbConfig(config);
    expect([...sim.lightBlock.slice(2, 5)]).toEqual([2, 3, 1]);
    sim.device.traffic.length = 0;
    await expect(driver.setRgbConfig({ ...config, brightness: 5 })).rejects.toThrow();
    await expect(driver.setRgbConfig({ ...config, speed: 5 })).rejects.toThrow();
    expect(outPackets(sim, Sub.SET_LIGHT)).toHaveLength(0);
  });

  it('takes a macro as the key picker gives it', async () => {
    const sim = new SdcxKeypadSimulator();
    const { driver } = await open(sim);
    const action = { kind: 'macro', index: 0, mode: 'once', repeat: 0 } as const;
    expect(driver.canAssign(action, 'base', 0)).toBe(true);
    const before = await driver.getKeymap();
    await driver.setKeymap({ ...before, slots: { ...before.slots, 0: action } });
    expect([...sim.keymaps[0]!.slice(0, 4)]).toEqual([96, 0, 1, 0]);
    expect(comparableKeys((await driver.getKeymap()).slots)[0]).toEqual(action);
  });

  it('keeps a macro key when the keypad does not answer for macros', async () => {
    const sim = new SdcxKeypadSimulator();
    sim.keymaps[0]!.set([96, 0, 1, 0], 0);
    sim.silent.add(Sub.GET_MACROS);
    const { driver } = await open(sim);
    const kinds = driver.getKeyActionKinds();
    expect(kinds).not.toContain('macro');
    const before = await driver.getKeymap();
    expect(
      Object.values(before.slots).every((a) => a.kind === 'raw' || kinds.includes(a.kind)),
    ).toBe(true);
    const b = { kind: 'keyboard', usage: 5, modifiers: 0 } as const;
    await driver.setKeymap({ ...before, slots: { ...before.slots, 1: b } });
    expect([...sim.keymaps[0]!.slice(0, 8)]).toEqual([96, 0, 1, 0, 32, 0, 5, 0]);
  });

  it('does not write a sleep time the keypad has stopped reporting', async () => {
    const sim = new SdcxKeypadSimulator();
    const { driver } = await open(sim);
    sim.reportSleepField = false;
    sim.device.traffic.length = 0;
    const before = sim.autoSleepTime;
    await expect(driver.setSystemSettings({ sleepTime: 61 })).rejects.toThrow(/sleep time/);
    expect(sim.autoSleepTime).toBe(before);
    expect(driver.getCapabilities().sleep.write).toBe(false);
  });

  it('uses the documented K009 grid, knob assignments and mode table', async () => {
    const sim = new SdcxKeypadSimulator(K009);
    const { driver } = await open(sim);
    const caps = driver.getCapabilities();
    expect(caps.rgb.write).toBe(true);
    expect(caps.keymap.write).toBe(true);
    expect(caps.perKeyRgb.write).toBe(true);
    expect(caps.encoder).toMatchObject({ write: true, value: '2 knobs' });

    expect(driver.getLayout().keys.map((k) => k.slot)).toEqual([
      0, 1, 2, 3, 4, 5, 6, 7, 8, 18, 16, 17, 21, 19, 20,
    ]);
    expect(driver.getRgbEffects().customEffect).toBe(5);
    const config = await driver.getRgbConfig();
    sim.device.traffic.length = 0;
    await expect(driver.setRgbConfig({ ...config, effect: 12 })).rejects.toThrow();
    expect(outPackets(sim, Sub.GET_MODE_DEFAULTS)).toHaveLength(0);
    expect(outPackets(sim, Sub.SET_LIGHT)).toHaveLength(0);
  });

  it('keeps connecting when an optional query times out, leaving only that part out', async () => {
    const sim = new SdcxKeypadSimulator(SD014_K007);
    sim.silent.add(Sub.GET_PER_KEY_RGB);
    sim.silent.add(Sub.GET_KEYMAP);
    const group = sim.device.group();
    const driver = new SdcxKeypadDriver(group, group.interfaces[1]!, SD014_K007, {
      store: new MemoryStateStore(),
      open: (i) => group.openInterface(i),
      timeoutMs: 20,
    });
    await driver.connect();
    const caps = driver.getCapabilities();
    expect(caps.rgb.write).toBe(true);
    expect(caps.sleep.write).toBe(true);
    expect(caps.keymap.write).toBe(false);
    expect(caps.perKeyRgb.write).toBe(false);
    await driver.disconnect();
  });

  it('rejects malformed config reports even with valid identity fields', async () => {
    for (const [size, len] of [
      [19, 40],
      [65, 40],
      [64, 255],
      [64, 13],
    ] as const) {
      const sim = new SdcxKeypadSimulator();
      const reply = new Uint8Array(size);
      reply.set([170, 5, len, 0, 0, 1, 0, 111, 36, 106, 0]);
      reply[17] = 3;
      sim.badReply.set(Sub.GET_CONFIG, reply);
      expect(
        (await registry().detect(sim.device.group(), { level: 'handshake' })).selected,
      ).toBeNull();
    }
  });

  it('guards every supported setter before traffic', async () => {
    const { driver, sim } = await open();
    const d = guardWrites(driver, () => ({ simulated: false, experimentalEnabled: false }));
    const config = await d.getRgbConfig();
    const fn = await d.getKeymap('fn');
    sim.device.traffic.length = 0;
    for (const call of [
      () => d.setKeymap(fn),
      () => d.setFnLayer(fn),
      () => d.setFnLayers([fn]),
      () => d.setMacros([]),
      () => d.setRgbConfig(config),
      () => d.setPerKeyRgb({}),
      () => d.setSystemSettings({ sleepTime: 5 }),
    ])
      await expect(call()).rejects.toThrow(/experimental/);
    expect(outPackets(sim)).toHaveLength(0);
  });

  it('uses reported counts and the unsigned sleep field', async () => {
    const sim = new SdcxKeypadSimulator();
    sim.layerCnt = sim.profileCnt = 255;
    sim.profile = sim.layer = 254;
    sim.keymaps[254] = sim.keymaps[0]!.slice();
    const { driver } = await open(sim);
    expect(driver.getLayerIds()).toHaveLength(255);
    expect((await driver.getKeymap('layer254')).layer).toBe('layer254');
    const listed = () => driver.getSettingsSchema().sleepTime!.map((o) => o.value);
    expect(listed()).toContain(300);
    for (const sleepTime of [0, 37, 65535]) {
      await driver.setSystemSettings({ sleepTime });
      expect(sim.autoSleepTime).toBe(sleepTime);
      expect(listed()).toContain(sleepTime);
    }
  });

  it('does not reuse a timed out readback', async () => {
    const sim = new SdcxKeypadSimulator();
    const g = sim.device.group();
    const session = new SdcxSession(await g.openInterface(g.interfaces[1]!), { timeoutMs: 10 });
    const stale = new Uint8Array(64);
    stale.set([170, 10, 11]);
    stale.set(sim.lightBlock, 5);
    sim.silent.add(Sub.GET_LIGHT);
    await expect(session.getLightBlock()).rejects.toThrow();
    sim.silent.clear();
    await session.setLightBlock(new Uint8Array(11));
    sim.nextPreamble = stale;
    await expect(session.getLightBlock()).rejects.toBeInstanceOf(TimeoutError);
    expect(outPackets(sim, Sub.GET_LIGHT)).toHaveLength(1);
    await session.transport.close();
  });

  it('preserves opaque records, restores factory keys and checks assignment support', async () => {
    const sim = new SdcxKeypadSimulator();
    const unknown = [128, 1, 2, 3, 255, 5, 6, 7, 17, 0, 0, 0, 31, 250, 0, 0];
    sim.keymaps[0]!.set(unknown);
    sim.factory.set([48, 233, 0, 0], 16);
    const { driver } = await open(sim);
    const map = await driver.getKeymap();
    for (let i = 0; i < 4; i++) expect(map.slots[i]?.kind).toBe('raw');
    map.slots[4] = { kind: 'default' };
    map.slots[5] = { kind: 'mouse', action: 'wheel-down' };
    map.slots[16] = { kind: 'special', code: 0 };
    map.slots[17] = { kind: 'macro', index: 3, mode: 'once', repeat: 1 };
    map.slots[18] = { kind: 'keyboard', modifiers: 255, usage: 6 };
    await driver.setKeymap(map);
    expect([...sim.keymaps[0]!.slice(0, 24)]).toEqual([...unknown, 48, 233, 0, 0, 16, 0, 0, 255]);
    expect([...sim.keymaps[0]!.slice(64)]).toEqual([31, 0, 0, 0, 96, 3, 1, 0, 32, 255, 6, 0]);
    expect((await driver.getKeymap()).slots).toMatchObject(map.slots);
    for (const action of [
      { kind: 'raw', bytes: [19, 0, 0, 0] },
      { kind: 'special', code: 99 },
      { kind: 'macro', index: 16, mode: 'once', repeat: 1 },
      { kind: 'macro', index: 0, mode: 'toggle', repeat: 1 },
      { kind: 'keyboard', usage: 4, modifiers: 256 },
      { kind: 'consumer', usage: 999 },
      { kind: 'mouse', action: 'left+right' },
    ] satisfies KeyAction[])
      expect(driver.canAssign(action)).toBe(false);
  });

  it('rejects extra macro fields in both canAssign and the key encoder', async () => {
    const { driver } = await open();
    const action = { kind: 'macro', index: 0, mode: 'once', repeat: 1 } as const;
    const extended = { ...action, extra: true };
    expect(driver.canAssign(action)).toBe(true);
    expect(driver.canAssign(extended)).toBe(false);
    const map = await driver.getKeymap();
    map.slots[0] = extended;
    await expect(driver.setKeymap(map)).rejects.toThrow(/Unsupported keypad assignment/);
  });

  it('serializes disjoint bulk edits through verification', async () => {
    const { driver, sim } = await open();
    const color = { r: 1, g: 2, b: 3 };
    const edit = (slots: number[]) =>
      driver.setKeymap({
        layer: 'base',
        provenance: 'device',
        slots: Object.fromEntries(slots.map((i) => [i, { kind: 'disabled' } as const])),
      });
    await Promise.all([
      edit([0, 1, 2]),
      edit([3, 4, 5]),
      driver.setPerKeyRgb({ 0: color, 1: color }),
      driver.setPerKeyRgb({ 2: color, 3: color }),
    ]);
    expect([...sim.keymaps[0]!.slice(0, 24)]).toEqual(Array(6).fill([19, 0, 0, 0]).flat());
    expect(await driver.getPerKeyRgb()).toMatchObject({ 0: color, 1: color, 2: color, 3: color });
    expect(sim.commands).not.toContain(251);
  });

  it('removes omitted macros and clears the last one without touching reserved slots', async () => {
    const sim = new SdcxKeypadSimulator();
    sim.macros.set([80, 0], 32);
    sim.macros.set([0, 0, 66, 5, 0, 0, 130, 5], 80);
    const original = sim.macros.slice();
    const { driver } = await open(sim);
    const keep: Macro = {
      index: 2,
      events: [
        { type: 'key', usage: 6, down: true },
        { type: 'key', usage: 6, down: false },
      ],
    };
    await driver.setMacros([keep, { ...keep, index: 5 }]);
    expect([...sim.macros.slice(10, 12)]).toEqual([72, 0]);
    await driver.setMacros([keep]);
    const expected = original.slice();
    expected.set([64, 0], 4);
    expected.set([0, 0, 66, 6, 0, 0, 130, 6], 64);
    expect(sim.macros).toEqual(expected);
    expect(await driver.getMacros()).toEqual([keep]);
    await driver.setMacros([]);
    expect(sim.macros).toEqual(original);
    expect(await driver.getMacros()).toEqual([]);
  });

  it('protects a readable suffix shared with an unsupported wheel step', async () => {
    const sim = new SdcxKeypadSimulator();
    sim.macros.set([64, 0, 68, 0]);
    sim.macros.set([3, 0, 68, 255, 0, 0, 66, 6, 0, 0, 130, 6], 64);
    const original = sim.macros.slice();
    const { driver } = await open(sim);
    expect(await driver.getMacros()).toEqual([]);
    expect(driver.getMacroLimits().unreadableSlots).toEqual([0, 1]);
    await expect(driver.setMacros([{ index: 1, events: [] }])).rejects.toThrow();
    await driver.setMacros([]);
    expect(outPackets(sim, Sub.SET_MACROS)).toHaveLength(0);
    expect(sim.macros).toEqual(original);
    sim.macros.set([76, 0], 4);
    sim.macros.set([0, 0, 66, 7, 0, 0, 130, 7], 76);
    await driver.setMacros([]);
    expect(sim.macros).toEqual(original);
    expect(await driver.getMacros()).toEqual([]);
  });

  it('ignores a zero low byte even when the offset falls inside another list', async () => {
    const sim = new SdcxKeypadSimulator();
    sim.macros.set([0, 1, 252, 0]);
    sim.macros.set([0, 0, 66, 6, 0, 0, 130, 6], 252);
    const { driver } = await open(sim);
    const macros = await driver.getMacros();
    expect(macros.map((m) => m.index)).toEqual([1]);
    expect(driver.getMacroLimits().unreadableSlots).toEqual([]);
    const replacement = { ...macros[0]!, index: 0 };
    await driver.setMacros([replacement]);
    expect(await driver.getMacros()).toEqual([replacement]);
  });

  it('writes indexed macros, waits for acknowledgments and protects opaque lists', async () => {
    const sim = new SdcxKeypadSimulator();
    sim.macros.set([80, 0], 2);
    sim.macros.set([3, 0, 196, 255], 80);
    const { driver } = await open(sim);
    expect(driver.getMacroLimits()).toMatchObject({
      slots: 16,
      storageBytes: 4096,
      minDelayMs: 0,
      maxDelayMs: 65535,
      unreadableSlots: [1],
    });
    const first: Macro = {
      index: 0,
      events: [
        { type: 'key', usage: 6, down: true },
        { type: 'delay', ms: 10 },
        { type: 'key', usage: 6, down: false },
      ],
    };
    const last: Macro = {
      index: 15,
      events: [
        { type: 'mouse', button: 'middle', down: true },
        { type: 'delay', ms: 65535 },
        { type: 'mouse', button: 'middle', down: false },
      ],
    };
    await driver.setMacros([first, last]);
    expect([...sim.macros.slice(0, 4)]).toEqual([64, 0, 80, 0]);
    expect([...sim.macros.slice(64, 72)]).toEqual([10, 0, 66, 6, 0, 0, 130, 6]);
    expect([...sim.macros.slice(80, 84)]).toEqual([3, 0, 196, 255]);
    expect(await driver.getMacros()).toEqual([first, last]);
    const writes = outPackets(sim, Sub.SET_MACROS);
    expect(writes).toHaveLength(70);
    expect([...writes[69]!.slice(0, 5)]).toEqual([6, 13, 25, 231, 15]);
    expect([...outPackets(sim, Sub.GET_MACROS)[73]!.slice(0, 5)]).toEqual([6, 12, 8, 248, 15]);
    await expect(driver.setMacros([{ ...first, index: 1 }])).rejects.toThrow();
    await expect(driver.setMacros([{ ...first, index: 16 }])).rejects.toThrow();
    sim.frozen.add(Sub.SET_MACROS);
    await expect(driver.setMacros([{ index: 0, events: [] }])).rejects.toBeInstanceOf(
      ReadbackMismatchError,
    );
    sim.badReply.set(Sub.SET_MACROS, Uint8Array.of(170, 13));
    await expect(driver.setMacros([{ index: 0, events: [] }])).rejects.toThrow();
    expect(outPackets(sim, Sub.SET_MACROS)).toHaveLength(141);
    expect(sim.commands).not.toContain(15);
  });
});
