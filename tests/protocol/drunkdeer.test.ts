import { describe, expect, it } from 'vitest';
import { MemoryStateStore, ProtocolError, ReadbackMismatchError } from '@openkey/core';
import { getLayout } from '@openkey/devices';
import { connectKeyboard, createDefaultRegistry, drunkDeer } from '@openkey/protocols';
import { noSleep } from '../helpers.js';

const {
  DD_CUSTOM_EFFECT,
  DRUNKDEER_MODELS,
  DRUNKDEER_PROTOCOL_ID,
  DRUNKDEER_REQ_PREFIX,
  DdCmd,
  DrunkDeerSession,
  DrunkDeerSimulator,
  drunkDeerProtocol,
} = drunkDeer;

async function openDrunkDeer(sim = new DrunkDeerSimulator()) {
  const res = await connectKeyboard(sim.device.group(), {
    registry: createDefaultRegistry(),
    level: 'handshake',
    store: new MemoryStateStore(),
    cmdDelayMs: 0,
    sleep: noSleep,
  });
  return { sim, driver: res.driver as drunkDeer.DrunkDeerDriver, res };
}

describe('DrunkDeer Antler Hall-effect protocol (0x55/0xAA)', () => {
  it('lists 36 verified DrunkDeer & NuPhy U1 USB identities and has a non-overlapping 82-key A75 layout', () => {
    expect(DRUNKDEER_MODELS).toHaveLength(36);
    const layout = getLayout('drunkdeer-a75');
    expect(layout.keys).toHaveLength(82);
    for (let i = 0; i < layout.keys.length; i++) {
      const a = layout.keys[i]!;
      for (let j = i + 1; j < layout.keys.length; j++) {
        const b = layout.keys[j]!;
        const overlap =
          a.x < b.x + b.w - 0.01 &&
          b.x < a.x + a.w - 0.01 &&
          a.y < b.y + b.h - 0.01 &&
          b.y < a.y + a.h - 0.01;
        expect(overlap, `${a.label} overlaps ${b.label}`).toBe(false);
      }
    }
  });

  it('auto-consents only for listed DrunkDeer USB IDs', () => {
    const a75 = new DrunkDeerSimulator();
    expect(drunkDeerProtocol.probePlan.autoConsent(a75.device.group()).auto).toBe(true);
    const foreign = new DrunkDeerSimulator({
      vendorId: 0x19f5,
      productId: 0x9999,
      productName: 'Unknown',
    });
    expect(drunkDeerProtocol.probePlan.autoConsent(foreign.device.group()).auto).toBe(false);
  });

  it('identifies A75 Ultra, reads/writes RGB, per-key RGB, polling rate (1000–8000 Hz), Win lock, OS mode, and Hall-effect actuation', async () => {
    const { driver, sim, res } = await openDrunkDeer();
    expect(res.detection.selected?.protocolId).toBe(DRUNKDEER_PROTOCOL_ID);
    const info = await driver.getDeviceInfo();
    expect(info.model).toBe('DrunkDeer A75 Ultra');
    expect(info.firmware.version).toBe('121');

    // Hardware lighting read/write with read-back
    const nextRgb = {
      effect: 4, // Breathe
      color: { r: 20, g: 180, b: 255 },
      colorful: false,
      brightness: 3,
      speed: 4,
      direction: 'left' as const,
    };
    await driver.setRgbConfig(nextRgb);
    expect(await driver.getRgbConfig()).toEqual(nextRgb);

    // Per-key RGB switches mode to Custom (0) and reads back
    await driver.setPerKeyRgb({
      0: { r: 255, g: 0, b: 64 },
      31: { r: 0, g: 255, b: 128 },
    });
    expect(sim.func[8]).toBe(DD_CUSTOM_EFFECT);
    const backPk = await driver.getPerKeyRgb();
    expect(backPk[0]).toEqual({ r: 255, g: 0, b: 64 });
    expect(backPk[31]).toEqual({ r: 0, g: 255, b: 128 });

    // Polling rate (1000–8000 Hz), Win lock, and OS mode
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

    // Hall-effect actuation + Rapid Trigger
    const before = await driver.getActuations();
    expect(before).toHaveLength(82);
    expect(before[31]!.rtDown).toBe(0);

    await driver.setActuations({
      31: { actuationPoint: 32, rtDown: 16, rtUp: 20, continuous: false },
    });
    const after = await driver.getActuations();
    expect(after[31]).toEqual({ actuationPoint: 32, rtDown: 16, rtUp: 20, continuous: false });
    await driver.disconnect();
  });

  it('hard-blocks bootloader, ROM flashing, calibration, and factory-reset commands', async () => {
    const sim = new DrunkDeerSimulator();
    const t = await sim.device.group().openInterface(sim.device.group().interfaces[0]!);
    const session = new DrunkDeerSession(t, { sleep: noSleep });

    await expect(session.sendCommand(0x5f, [6, 0, 82])).rejects.toThrow(ProtocolError);
    await expect(session.sendCommand(0x80, [1])).rejects.toThrow(ProtocolError);
    await expect(session.sendCommand(0x81, [7])).rejects.toThrow(ProtocolError);
    await expect(
      session.sendCommand(DRUNKDEER_REQ_PREFIX, [DdCmd.START_CALIBRATION, 0, 0]),
    ).rejects.toThrow(ProtocolError);
    await expect(session.sendCommand(DRUNKDEER_REQ_PREFIX, [DdCmd.RESET, 0, 0])).rejects.toThrow(
      ProtocolError,
    );
    await expect(session.sendCommand(0x06, [0x0f, 0xff])).rejects.toThrow(ProtocolError);
    await t.close();
  });

  it('flags readback mismatches when firmware ignores a write', async () => {
    const sim = new DrunkDeerSimulator();
    const { driver } = await openDrunkDeer(sim);
    // Freeze func[6] (Win lock)
    const origSet = sim.func.set.bind(sim.func);
    sim.func.set = (arr: ArrayLike<number>, offset?: number) => {
      origSet(arr, offset);
      sim.func[6] = 0;
    };
    await expect(driver.setSystemSettings({ disableWinKey: true })).rejects.toThrow(
      ReadbackMismatchError,
    );
    await driver.disconnect();
  });

  it('detects and configures NuPhy Air60 HE (19F5:FEE0) on its 0x01:0x00 U1 channel', async () => {
    const sim = new DrunkDeerSimulator(
      { vendorId: 0x19f5, productId: 0xfee0, productName: 'NuPhy Air60 HE' },
      0x01,
      0x00,
    );
    expect(drunkDeerProtocol.probePlan.autoConsent(sim.device.group()).auto).toBe(true);
    const { driver, res } = await openDrunkDeer(sim);
    expect(res.detection.selected?.protocolId).toBe(DRUNKDEER_PROTOCOL_ID);
    const info = await driver.getDeviceInfo();
    expect(info.model).toBe('NuPhy Air60 HE');
    expect(driver.getLayout().keys).toHaveLength(61);

    await driver.setPollingRate(8000);
    expect(await driver.getPollingRate()).toBe(8000);

    const firstLight = driver.getLayout().keys[0]!.light!;
    await driver.setPerKeyRgb({ [firstLight]: { r: 255, g: 120, b: 0 } });
    expect((await driver.getPerKeyRgb())[firstLight]).toEqual({ r: 255, g: 120, b: 0 });

    await driver.setActuations({
      0: { actuationPoint: 20, rtDown: 12, rtUp: 16, continuous: false },
    });
    const act = await driver.getActuations();
    expect(act[0]).toEqual({ actuationPoint: 20, rtDown: 12, rtUp: 16, continuous: false });
    await driver.disconnect();
  });
});
