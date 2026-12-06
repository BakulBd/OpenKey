import { describe, expect, it } from 'vitest';
import { MemoryStateStore, ProtocolError, ReadbackMismatchError } from '@openkey/core';
import { MockHidDevice } from '@openkey/hid';
import { connectKeyboard, createDefaultRegistry, dareuTg } from '@openkey/protocols';
import { noSleep } from '../helpers.js';

const {
  CmdClass,
  DAREU_TG_MODELS,
  DAREU_TG_PROTOCOL_ID,
  DAREU_VID,
  DareuTgSession,
  DareuTgSimulator,
  DeviceCmd,
  HS_REPORT_ID,
  ProfileCmd,
  TG_REPORT_ID,
  dareuTgModel,
  dareuTgProtocol,
  findDareuTgChannel,
} = dareuTg;

async function openDareuTg(sim = new DareuTgSimulator()) {
  const store = new MemoryStateStore();
  const res = await connectKeyboard(sim.device.group(), {
    registry: createDefaultRegistry(),
    level: 'handshake',
    store,
    cmdDelayMs: 0,
    sleep: noSleep,
  });
  return { sim, store, driver: res.driver as dareuTg.DareuTgDriver, res };
}

describe('Dareu TG / HS protocol detection and model catalog', () => {
  it('lists 71 verified Dareu 0x260D keyboards with unique PIDs', () => {
    expect(DAREU_TG_MODELS.length).toBeGreaterThanOrEqual(70);
    expect(new Set(DAREU_TG_MODELS.map((m) => m.productId)).size).toBe(DAREU_TG_MODELS.length);
    expect(dareuTgModel(DAREU_VID, 0x0119)?.model).toBe('COOL 60 / EK60 HE');
    expect(dareuTgModel(DAREU_VID, 0x0136)?.model).toBe('A98 RT');
    expect(dareuTgModel(DAREU_VID, 0x0210)?.fwType).toBe(1);
    expect(dareuTgModel(0x1234, 0x0119)).toBeUndefined();
  });

  it('auto-consents only for listed Dareu 0x260D keyboards', () => {
    const listed = new DareuTgSimulator({
      identity: { vendorId: DAREU_VID, productId: 0x0119, productName: 'DAREU COOL 60' },
    });
    expect(dareuTgProtocol.probePlan.autoConsent(listed.device.group()).auto).toBe(true);

    const unlistedSameVid = new DareuTgSimulator({
      identity: { vendorId: DAREU_VID, productId: 0x9999, productName: 'Unknown Dareu' },
    });
    expect(dareuTgProtocol.probePlan.autoConsent(unlistedSameVid.device.group()).auto).toBe(false);
  });

  it('matches both TG (report 0) and HS (report 10) channels and unknown-size descriptors', () => {
    const tg = new DareuTgSimulator({ reportId: TG_REPORT_ID });
    expect(findDareuTgChannel(tg.device.group())?.reportId).toBe(TG_REPORT_ID);

    const hs = new DareuTgSimulator({
      identity: { vendorId: DAREU_VID, productId: 0x0210, productName: 'DAREU FLEX 87' },
      reportId: HS_REPORT_ID,
    });
    expect(findDareuTgChannel(hs.device.group())?.reportId).toBe(HS_REPORT_ID);

    const noSizes = new MockHidDevice(
      { vendorId: DAREU_VID, productId: 0x0119, productName: 'DAREU COOL 60' },
      [
        {
          info: {
            sizesKnown: false,
            collections: [
              {
                usagePage: 0x0c,
                usage: 0x01,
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
    expect(findDareuTgChannel(noSizes.group())?.reportId).toBe(TG_REPORT_ID);
  });
});

describe('DareuTgDriver end-to-end (COOL 60 / EK60 HE & FLEX 87 simulators)', () => {
  it('identifies Dareu COOL 60 and loads dynamic effects, firmware, and capabilities', async () => {
    const { driver, res } = await openDareuTg();
    expect(res.detection.selected?.protocolId).toBe(DAREU_TG_PROTOCOL_ID);
    expect(res.detection.selected?.identification).toBe('identified');

    const info = await driver.getDeviceInfo();
    expect(info.model).toBe('Dareu COOL 60 / EK60 HE');
    expect(info.firmware.version).toBe('0.3.0');

    const caps = driver.getCapabilities();
    expect(caps.rgb.write).toBe(true);
    expect(caps.pollingRate.write).toBe(true);
    expect(caps.sleep.write).toBe(true);

    const catalog = driver.getRgbEffects();
    expect(catalog.effects.length).toBeGreaterThanOrEqual(8);
    expect(catalog.brightness).toEqual({ min: 0, max: 100 });
    expect(catalog.speed).toEqual({ min: 1, max: 3 });
  });

  it('reads and writes RGB lighting (color, rainbow, brightness %, speed, wave direction)', async () => {
    const { driver } = await openDareuTg();
    const initial = await driver.getRgbConfig();
    expect(initial.effect).toBe(5); // Wave
    expect(initial.colorful).toBe(true);
    expect(initial.brightness).toBe(100);

    // Solid color on Breathing (0x04)
    const solid = {
      effect: 0x04,
      color: { r: 0x10, g: 0xc0, b: 0xff },
      colorful: false,
      brightness: 60,
      speed: 3,
      direction: 'right' as const,
    };
    await driver.setRgbConfig(solid);
    const readSolid = await driver.getRgbConfig();
    expect(readSolid.effect).toBe(0x04);
    expect(readSolid.colorful).toBe(false);
    expect(readSolid.color).toEqual({ r: 0x10, g: 0xc0, b: 0xff });
    expect(readSolid.brightness).toBe(60);
    expect(readSolid.speed).toBe(3);

    // Rainbow wave left
    const wave = {
      effect: 5,
      color: { r: 255, g: 255, b: 255 },
      colorful: true,
      brightness: 80,
      speed: 2,
      direction: 'left' as const,
    };
    await driver.setRgbConfig(wave);
    const readWave = await driver.getRgbConfig();
    expect(readWave.effect).toBe(5);
    expect(readWave.colorful).toBe(true);
    expect(readWave.direction).toBe('left');
    expect(readWave.brightness).toBe(80);
  });

  it('supports both 1000 Hz (usbType 0) and 8000 Hz (usbType 1) polling rate tables', async () => {
    // 8000 Hz high-speed (default usbType = 1)
    const { driver: hs8k } = await openDareuTg(new DareuTgSimulator({ usbType: 1 }));
    expect(hs8k.getSettingsSchema().pollingRateHz?.map((o) => o.value)).toEqual([
      125, 250, 500, 1000, 2000, 4000, 8000,
    ]);
    for (const hz of [2000, 4000, 8000, 500, 1000]) {
      await hs8k.setPollingRate(hz);
      expect(await hs8k.getPollingRate()).toBe(hz);
    }

    // 1000 Hz full-speed (usbType = 0)
    const { driver: fs1k } = await openDareuTg(new DareuTgSimulator({ usbType: 0 }));
    expect(fs1k.getSettingsSchema().pollingRateHz?.map((o) => o.value)).toEqual([
      125, 250, 500, 1000,
    ]);
    for (const hz of [125, 250, 500, 1000]) {
      await fs1k.setPollingRate(hz);
      expect(await fs1k.getPollingRate()).toBe(hz);
    }
    await expect(fs1k.setPollingRate(8000)).rejects.toThrow(ProtocolError);
  });

  it('reads and writes sleep timer and reads battery percentage', async () => {
    const { driver } = await openDareuTg(new DareuTgSimulator({ batteryLevel: 76 }));
    const sys = await driver.getSystemSettings();
    expect(sys.sleepTime).toBe(300);
    expect(await driver.getBattery()).toEqual({ level: 76, charging: false });

    await driver.setSystemSettings({ sleepTime: 900, pollingRateHz: 4000 });
    expect(await driver.getSystemSettings()).toEqual({ sleepTime: 900, pollingRateHz: 4000 });
  });

  it('operates identically over HiSilicon report ID 10 (FLEX 87)', async () => {
    const sim = new DareuTgSimulator({
      identity: { vendorId: DAREU_VID, productId: 0x0210, productName: 'DAREU FLEX 87' },
      reportId: HS_REPORT_ID,
      usbType: 0,
    });
    const { driver } = await openDareuTg(sim);
    expect((await driver.getDeviceInfo()).model).toBe('Dareu FLEX 87');
    await driver.setPollingRate(500);
    expect(await driver.getPollingRate()).toBe(500);
  });

  it('blocks forbidden DFU / TEST / FLASH classes and device/profile reset commands', async () => {
    const sim = new DareuTgSimulator();
    const t = await sim.device.group().openInterface(sim.device.group().interfaces[0]!);
    const session = new DareuTgSession(t, { reportId: TG_REPORT_ID, sleep: noSleep });

    await expect(session.command(CmdClass.DFU, 0x01)).rejects.toThrow(ProtocolError);
    await expect(session.command(CmdClass.TEST, 0x01)).rejects.toThrow(ProtocolError);
    await expect(session.command(CmdClass.FLASH, 0x01)).rejects.toThrow(ProtocolError);
    await expect(session.command(CmdClass.DEVICE, DeviceCmd.RESET)).rejects.toThrow(ProtocolError);
    await expect(session.command(CmdClass.PROFILE, ProfileCmd.RESET)).rejects.toThrow(
      ProtocolError,
    );
    await t.close();
  });

  it('detects readback mismatches when the keyboard refuses a write', async () => {
    const stubborn = new DareuTgSimulator();
    const { driver } = await openDareuTg(stubborn);
    Object.defineProperty(stubborn, 'sleepSeconds', { get: () => 300, set: () => undefined });
    await expect(driver.setSystemSettings({ sleepTime: 900 })).rejects.toThrow(
      ReadbackMismatchError,
    );
  });
});
