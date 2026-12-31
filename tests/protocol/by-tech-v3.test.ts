import { describe, expect, it } from 'vitest';
import {
  MemoryStateStore,
  ProtocolError,
  ReadbackMismatchError,
  TimeoutError,
} from '@openkey/core';
import { getLayout } from '@openkey/devices';
import { MockHidDevice, mockCorruptions } from '@openkey/hid';
import { byTechV3, connectKeyboard, createDefaultRegistry } from '@openkey/protocols';
import { noSleep } from '../helpers.js';

const {
  BY_TECH_V3_PROTOCOL_ID,
  ByTechV3Session,
  ByTechV3Simulator,
  CUSTOM_EFFECT,
  Cmd,
  POLLING_RATES,
  REPORT_BYTES,
  REPORT_ID,
  buildFrame,
  byTechV3Protocol,
  cool68Layout,
  decodeAction,
  encodeAction,
  encodeMacroBlob,
  findCommandChannel,
  frameChecksum,
  hzToPollingLevel,
  identityHex,
  pollingLevelToHz,
  rawToScale255,
  scale255ToRaw,
  uuidNumber,
  verifyFrameChecksum,
} = byTechV3;

async function openCool68(sim = new ByTechV3Simulator()) {
  const store = new MemoryStateStore();
  const res = await connectKeyboard(sim.device.group(), {
    registry: createDefaultRegistry(),
    level: 'handshake',
    store,
    cmdDelayMs: 0,
    sleep: noSleep,
  });
  return { sim, store, driver: res.driver as byTechV3.ByTechV3Driver, res };
}

describe('BY Tech v3 codec (Dareu COOL 68 / kb_by_v3_wired)', () => {
  it('computes the exact report-9 one’s-complement checksum', () => {
    const f = buildFrame({ cmd: Cmd.GET_INFO, sub: 1, lengthField: 6 });
    expect(f.length).toBe(REPORT_BYTES);
    expect([...f.subarray(0, 6)]).toEqual([0x82, 0x01, 0x00, 0x01, 0x00, 0x06]);
    // sum = 9 + 0x82 + 0x01 + 0x01 + 0x06 = 9 + 130 + 1 + 1 + 6 = 147; 255 - 147 = 108 (0x6C)
    expect(f[62]).toBe(0x6c);
    expect(frameChecksum(f, REPORT_ID)).toBe(0x6c);
    expect(verifyFrameChecksum(f, REPORT_ID)).toBe(true);
    const bad = f.slice();
    bad[62] = (bad[62] ?? 0) ^ 1;
    expect(verifyFrameChecksum(bad, REPORT_ID)).toBe(false);
  });

  it('decodes Dareu COOL 68 UUIDs matching driver.dareu.com/magnetic', () => {
    const id1 = Uint8Array.from([0x11, 0x00, 0x00, 0x00, 0x00, 0x1d]);
    const id2 = Uint8Array.from([0x11, 0x00, 0x00, 0x00, 0x00, 0x5a]);
    expect(uuidNumber(id1)).toBe(18691697672221);
    expect(uuidNumber(id2)).toBe(18691697672282);
    expect(identityHex(id1)).toBe('11 00 00 00 00 1d');
  });

  it('round-trips keyboard, modifier, media, mouse, macro, disabled, and special keycodes', () => {
    const cases: Parameters<typeof encodeAction>[0][] = [
      { kind: 'disabled' },
      { kind: 'keyboard', usage: 0x04, modifiers: 0 },
      { kind: 'keyboard', usage: 0x06, modifiers: 0x01 }, // LCtrl+C
      { kind: 'keyboard', usage: 0xe1, modifiers: 0 }, // LShift
      { kind: 'consumer', usage: 0x00e9 }, // Volume Up
      { kind: 'mouse', action: 'left' },
      { kind: 'mouse', action: 'forward' },
      { kind: 'macro', index: 2, mode: 'once', repeat: 1 },
      { kind: 'macro', index: 0, mode: 'repeat', repeat: 5 },
      { kind: 'macro', index: 3, mode: 'toggle', repeat: 1 },
      { kind: 'macro', index: 1, mode: 'while-held', repeat: 1 },
      { kind: 'special', code: 0x07000001, label: 'Win key lock' },
    ];
    for (const a of cases) {
      const code = encodeAction(a, 0);
      expect(decodeAction(code)).toEqual(a);
    }
    // Dareu combination preset encoding (0x00010600 = LCtrl + C)
    expect(decodeAction(0x00010600)).toEqual({ kind: 'keyboard', usage: 0x06, modifiers: 0x01 });
    // Fn key
    expect(decodeAction(0x0d000000)).toEqual({ kind: 'special', code: 0x0d000000, label: 'Fn' });
  });

  it('encodes the binary macro blob with little-endian index table and 4-byte events', () => {
    const blob = encodeMacroBlob([
      {
        index: 0,
        name: 'Hi',
        events: [
          { type: 'key', usage: 0xe1, down: true },
          { type: 'delay', ms: 20 },
          { type: 'key', usage: 0x0b, down: true },
          { type: 'delay', ms: 30 },
          { type: 'key', usage: 0x0b, down: false },
          { type: 'key', usage: 0xe1, down: false },
        ],
      },
    ]);
    // Header: offset=4 (04 00), len=1 + 2 ("Hi") + 4*4 = 19 (13 00)
    expect([...blob.subarray(0, 4)]).toEqual([4, 0, 19, 0]);
    // Name: len=2, 'H', 'i'
    expect([...blob.subarray(4, 7)]).toEqual([2, 0x48, 0x69]);
    // Event 0: LShift (mod) down (0x10), dur=20ms, code=0xE1
    expect([...blob.subarray(7, 11)]).toEqual([0x10, 0x00, 20, 0xe1]);
    // Event 1: H (normal) down (0x00), dur=30ms, code=0x0B
    expect([...blob.subarray(11, 15)]).toEqual([0x00, 0x00, 30, 0x0b]);
    // Event 2: H up (0x80), default dur=10ms, code=0x0B
    expect([...blob.subarray(15, 19)]).toEqual([0x80, 0x00, 10, 0x0b]);
    // Event 3: LShift up (0x90), default dur=10ms, code=0xE1
    expect([...blob.subarray(19, 23)]).toEqual([0x90, 0x00, 10, 0xe1]);
  });

  it('maps polling rate register levels accurately', () => {
    for (const { level, hz } of POLLING_RATES) {
      expect(pollingLevelToHz(level)).toBe(hz);
      expect(hzToPollingLevel(hz)).toBe(level);
    }
    // Known for the models that offer it; the COOL 68 driver refuses it (see the end of this file).
    expect(hzToPollingLevel(500)).toBe(1);
    expect(hzToPollingLevel(333)).toBeUndefined();
  });

  it('round-trips every 0..255 actuation value without loss at default 10 µm precision', () => {
    for (let v = 0; v <= 255; v++) {
      expect(rawToScale255(scale255ToRaw(v, 10), 10)).toBe(v);
    }
  });
});

describe('Dareu COOL 68 layout & descriptor matching', () => {
  it('has 68 non-overlapping keys with dense slots 0..67 and unique firmware positions', () => {
    const layout = cool68Layout();
    expect(layout.keys).toHaveLength(68);
    expect(layout.keys.map((k) => k.slot)).toEqual(Array.from({ length: 68 }, (_, i) => i));
    const lights = layout.keys.map((k) => k.light);
    expect(lights.every((l) => l !== null && l >= 1 && l <= 103)).toBe(true);
    expect(new Set(lights).size).toBe(68);
    // Verify no overlapping key rectangles
    for (let i = 0; i < layout.keys.length; i++) {
      const a = layout.keys[i]!;
      for (let j = i + 1; j < layout.keys.length; j++) {
        const b = layout.keys[j]!;
        const overlapX = a.x < b.x + b.w && b.x < a.x + a.w;
        const overlapY = a.y < b.y + b.h && b.y < a.y + a.h;
        expect(overlapX && overlapY, `${a.label} overlaps ${b.label}`).toBe(false);
      }
    }
  });

  it('auto-consents for listed Dareu COOL 68 IDs and never for unknown IDs', () => {
    const sim = new ByTechV3Simulator();
    expect(byTechV3Protocol.probePlan.autoConsent(sim.device.group()).auto).toBe(true);
    const foreign = new ByTechV3Simulator({
      identity: { vendorId: 0x1234, productId: 0x5678, productName: 'Other' },
    });
    expect(byTechV3Protocol.probePlan.autoConsent(foreign.device.group()).auto).toBe(false);
  });

  it('matches macOS/Windows node-hid groups where report sizes are unknown for listed IDs', () => {
    const dev = new MockHidDevice(
      { vendorId: 0x372e, productId: 0x1083, productName: 'DAREU COOL 68' },
      [
        {
          info: {
            sizesKnown: false,
            collections: [
              {
                usagePage: 0xff00,
                usage: 1,
                inputReports: [],
                outputReports: [],
                featureReports: [],
              },
            ],
          },
          behavior: {},
        },
      ],
    );
    expect(findCommandChannel(dev.group())).toBeDefined();
  });

  it('rejects a board that answers GET_INFO with a zero UUID', async () => {
    const sim = new ByTechV3Simulator({ uuid: new Uint8Array(6) });
    const report = await createDefaultRegistry().detect(sim.device.group(), {
      level: 'handshake',
    });
    expect(report.selected).toBeNull();
  });
});

describe('ByTechV3Driver end-to-end (Dareu COOL 68 simulator)', () => {
  it('identifies Dareu COOL 68 automatically and reports full capabilities', async () => {
    const { driver, res } = await openCool68();
    expect(res.detection.selected?.protocolId).toBe(BY_TECH_V3_PROTOCOL_ID);
    expect(res.detection.selected?.identification).toBe('identified');

    const info = await driver.getDeviceInfo();
    expect(info.model).toBe('Dareu COOL 68');
    expect(info.identity.vendorId).toBe(0x372e);
    expect(info.identity.productId).toBe(0x1083);
    expect(info.firmware.version).toBe('1.04');

    const caps = driver.getCapabilities();
    expect(caps.rgb.write).toBe(true);
    expect(caps.perKeyRgb.write).toBe(true);
    expect(caps.keymap.write).toBe(true);
    expect(caps.fnLayer.write).toBe(true);
    expect(caps.macros.write).toBe(true);
    expect(caps.pollingRate.write).toBe(true);
    expect(caps.winLock.write).toBe(true);
    expect(caps.actuation.write).toBe(true);
    expect(caps.rapidTrigger.write).toBe(true);
  });

  it('reads and writes RGB lighting config with read-back verification', async () => {
    const { driver } = await openCool68();
    const initial = await driver.getRgbConfig();
    expect(initial.effect).toBe(3);
    expect(initial.brightness).toBe(20);

    const next = {
      effect: 15, // Rotating Windmill
      color: { r: 0x20, g: 0x80, b: 0xff },
      colorful: false,
      brightness: 14,
      speed: 4,
      direction: 'left' as const,
    };
    await driver.setRgbConfig(next);
    expect(await driver.getRgbConfig()).toEqual(next);
  });

  it('reads and writes per-key RGB for all 68 keys and switches to Custom mode (19)', async () => {
    const { driver, sim } = await openCool68();
    const before = await driver.getPerKeyRgb();
    expect(Object.keys(before)).toHaveLength(68);
    expect(before[1]).toEqual({ r: 255, g: 255, b: 255 }); // Esc pos=1

    const next = {
      ...before,
      1: { r: 255, g: 0, b: 64 }, // Esc
      30: { r: 0, g: 255, b: 128 }, // W
      70: { r: 32, g: 64, b: 255 }, // Space
    };
    await driver.setPerKeyRgb(next);
    expect(sim.lighting.mode).toBe(CUSTOM_EFFECT);
    const back = await driver.getPerKeyRgb();
    expect(back[1]).toEqual({ r: 255, g: 0, b: 64 });
    expect(back[30]).toEqual({ r: 0, g: 255, b: 128 });
    expect(back[70]).toEqual({ r: 32, g: 64, b: 255 });
  });

  it('reads and writes Base, FN1, and FN2 keymaps, protects Fn, and restores layer defaults', async () => {
    const { driver } = await openCool68();
    expect(driver.getLayerIds()).toEqual(['base', 'fn', 'layer2']);

    const base = await driver.getKeymap('base');
    expect(base.slots[0]).toEqual({ kind: 'default' }); // Esc, which does what it says
    expect(base.slots[63]).toEqual({ kind: 'default' }); // Fn

    // Changing slot 0 (Esc) and slot 14 (Ins -> Volume Up) works and reads back
    await driver.setKeymap({
      layer: 'base',
      provenance: 'device',
      slots: {
        0: { kind: 'keyboard', usage: 0x35, modifiers: 0 }, // `~
        14: { kind: 'consumer', usage: 0x00e9 }, // Vol+
      },
    });
    const after = await driver.getKeymap('base');
    expect(after.slots[0]).toEqual({ kind: 'keyboard', usage: 0x35, modifiers: 0 });
    expect(after.slots[14]).toEqual({ kind: 'consumer', usage: 0x00e9 });

    // FN1 layer editing
    await driver.setKeymap({
      layer: 'fn',
      provenance: 'device',
      slots: { 1: { kind: 'keyboard', usage: 58, modifiers: 0 } }, // F1
    });
    expect((await driver.getKeymap('fn')).slots[1]).toEqual({
      kind: 'keyboard',
      usage: 58,
      modifiers: 0,
    });

    // Fn key (slot 63) is protected
    await expect(
      driver.setKeymap({
        layer: 'base',
        provenance: 'device',
        slots: { 63: { kind: 'disabled' } },
      }),
    ).rejects.toThrow(ProtocolError);

    // Restore base layer defaults
    await driver.restoreDefaults('keymap');
    expect((await driver.getKeymap('base')).slots[0]).toEqual({ kind: 'default' });
  });

  it('writes macros in 56-byte chunks and mirrors them in the local store', async () => {
    const { driver, sim } = await openCool68();
    const macros = [
      {
        index: 0,
        name: 'GG',
        events: [
          { type: 'key' as const, usage: 0x0a, down: true },
          { type: 'delay' as const, ms: 15 },
          { type: 'key' as const, usage: 0x0a, down: false },
          { type: 'delay' as const, ms: 15 },
          { type: 'key' as const, usage: 0x0a, down: true },
          { type: 'delay' as const, ms: 15 },
          { type: 'key' as const, usage: 0x0a, down: false },
        ],
      },
    ];
    await driver.setMacros(macros);
    expect(sim.macroBlob.length).toBeGreaterThan(0);
    expect(await driver.getMacros()).toEqual(macros);
  });

  it('reads and writes polling rate (1000–8000 Hz), Win lock, and OS mode', async () => {
    const { driver } = await openCool68();
    expect(await driver.getPollingRate()).toBe(1000);
    for (const hz of [2000, 4000, 8000, 1000]) {
      await driver.setPollingRate(hz);
      expect(await driver.getPollingRate()).toBe(hz);
    }
    await expect(driver.setPollingRate(125)).rejects.toThrow(ProtocolError);

    await driver.setSystemSettings({ disableWinKey: true, fnSwitch: 1, pollingRateHz: 8000 });
    expect(await driver.getSystemSettings()).toEqual({
      disableWinKey: true,
      fnSwitch: 1,
      pollingRateHz: 8000,
    });
  });

  it('reads and writes Hall-effect actuation point and Rapid Trigger per key', async () => {
    const { driver } = await openCool68();
    const before = await driver.getActuations();
    expect(before).toHaveLength(68);
    expect(before[17]!.rtDown).toBe(0); // W starts with RT off

    await driver.setActuations({
      17: { actuationPoint: 32, rtDown: 12, rtUp: 16, continuous: false }, // W
      31: { actuationPoint: 20, rtDown: 8, rtUp: 8, continuous: false }, // A
    });
    const after = await driver.getActuations();
    expect(after[17]).toEqual({ actuationPoint: 32, rtDown: 12, rtUp: 16, continuous: false });
    expect(after[31]).toEqual({ actuationPoint: 20, rtDown: 8, rtUp: 8, continuous: false });
  });

  it('blocks forbidden calibration and factory-reset commands', async () => {
    const sim = new ByTechV3Simulator();
    const t = await sim.device.group().openInterface(sim.device.group().interfaces[0]!);
    const session = new ByTechV3Session(t, { timeoutMs: 50, retries: 1 });
    await expect(session.exchange(buildFrame({ cmd: Cmd.GET_CALIBRATE }))).rejects.toThrow(
      ProtocolError,
    );
    await expect(session.exchange(buildFrame({ cmd: Cmd.RESET_LAYER, data: [] }))).rejects.toThrow(
      ProtocolError,
    );
    await t.close();
  });

  it('rejects corrupted checksums, handles timeouts, and flags readback mismatches', async () => {
    const sim = new ByTechV3Simulator();
    const t = await sim.device.group().openInterface(sim.device.group().interfaces[0]!);
    const session = new ByTechV3Session(t, { timeoutMs: 30, retries: 1 });

    sim.device.inject({ kind: 'corrupt', op: 'input', mutate: mockCorruptions.flipByte(-1) });
    await expect(session.getLighting()).rejects.toThrow(ProtocolError);

    sim.device.inject({ kind: 'timeout', op: 'input' });
    await expect(session.getLighting()).rejects.toThrow(TimeoutError);
    await t.close();

    // Readback mismatch if firmware ignores a Win lock write
    const stubborn = new ByTechV3Simulator();
    const { driver } = await openCool68(stubborn);
    Object.defineProperty(stubborn, 'winLock', { get: () => false, set: () => undefined });
    await expect(driver.setSystemSettings({ disableWinKey: true })).rejects.toThrow(
      ReadbackMismatchError,
    );
  });

  it('supports RK C60 / C61 HE (61-key ARM32_HID_61) on the same BY Tech v3 protocol', async () => {
    const layout = getLayout('rk-c60')!;
    expect(layout.keys).toHaveLength(61);
    expect(layout.keys.map((k) => k.slot)).toEqual(Array.from({ length: 61 }, (_, i) => i));
    expect(new Set(layout.keys.map((k) => k.light)).size).toBe(61);
    for (let i = 0; i < layout.keys.length; i++) {
      const a = layout.keys[i]!;
      for (let j = i + 1; j < layout.keys.length; j++) {
        const b = layout.keys[j]!;
        const overlapX = a.x < b.x + b.w && b.x < a.x + a.w;
        const overlapY = a.y < b.y + b.h && b.y < a.y + a.h;
        expect(overlapX && overlapY, `${a.label} overlaps ${b.label}`).toBe(false);
      }
    }

    const sim = new ByTechV3Simulator({
      identity: { vendorId: 0x372e, productId: 0x1058, productName: 'RK C60 HE' },
      uuid: Uint8Array.from([0x11, 0x00, 0x00, 0x00, 0x00, 0x01]),
    });
    const { driver } = await openCool68(sim);
    const info = await driver.getDeviceInfo();
    expect(info.model).toBe('RK C60 / C61 HE');
    expect(driver.getLayout().keys).toHaveLength(61);

    const perKey = await driver.getPerKeyRgb();
    expect(Object.keys(perKey)).toHaveLength(61);
    const act = await driver.getActuations();
    expect(act).toHaveLength(61);
    await driver.setActuations({
      16: { actuationPoint: 40, rtDown: 10, rtUp: 10, continuous: false },
    });
    expect((await driver.getActuations())[16]).toEqual({
      actuationPoint: 40,
      rtDown: 10,
      rtUp: 10,
      continuous: false,
    });
  });
});

describe('AULA HERO 68 HE on the same driver', () => {
  const open = () => openCool68(new ByTechV3Simulator(byTechV3.HERO_68));

  it('is known by its USB number and model ID, on its own collection', async () => {
    const { driver, res } = await open();
    expect(res.detection.selected?.identification).toBe('identified');
    expect((await driver.getDeviceInfo()).model).toBe('AULA HERO 68 HE');
    const caps = driver.getCapabilities();
    for (const f of ['rgb', 'perKeyRgb', 'keymap', 'macros', 'actuation', 'lightZones'] as const)
      expect(caps[f].write, f).toBe(true);
  });

  it('sends the model request of the published capture', () => {
    const f = buildFrame({ cmd: 0x82, sub: 1, lengthField: 6, reportId: 9 });
    expect([...f.subarray(0, 6)]).toEqual([0x82, 1, 0, 1, 0, 6]);
    expect(f[62]).toBe(0x6c);
  });

  it('takes a polling rate that the keyboard answers with a restart', async () => {
    const { driver, sim } = await open();
    expect(driver.getSettingsSchema().pollingRateHz?.map((o) => o.value)).toEqual([
      125, 250, 500, 1000, 2000, 4000, 8000,
    ]);
    await driver.setPollingRate(8000);
    expect(sim.pollingLevel).toBe(4);
    expect(await driver.getPollingRate()).toBe(8000);
    const sent = sim.commands.length;
    await driver.setPollingRate(8000);
    expect(sim.commands.length, 'only the read').toBe(sent + 1);
  });

  it('shows a side light colour that an effect was hiding', async () => {
    const { driver, sim } = await open();
    await driver.setLightZones([{ id: 'side', color: { r: 9, g: 80, b: 200 } }]);
    expect(sim.sideLight).toEqual({
      mode: 3,
      colorful: false,
      color: { r: 9, g: 80, b: 200 },
      brightness: 4,
      speed: 2,
    });
    expect((await driver.getLightZones())[0]?.color).toEqual({ r: 9, g: 80, b: 200 });
    expect(sim.lighting.mode, 'the keys keep their effect').toBe(3);
    await expect(
      driver.setLightZones([{ id: 'logo', color: { r: 0, g: 0, b: 0 } }]),
    ).rejects.toThrow();
  });

  it('leaves the COOL 68 as it was', async () => {
    const { driver } = await openCool68();
    expect(driver.getCapabilities().lightZones.write).toBe(false);
    await expect(driver.setPollingRate(500)).rejects.toThrow(/1000, 2000, 4000, 8000/);
  });
});
