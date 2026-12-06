import { describe, expect, it } from 'vitest';
import { MemoryStateStore } from '@openkey/core';
import { cherry, connectKeyboard, createDefaultRegistry } from '@openkey/protocols';

const {
  CHERRY_MODELS,
  CHERRY_PROTOCOL_ID,
  CherryCmd,
  CherrySimulator,
  cherryPacket,
  cherryProtocol,
} = cherry;

async function openCherry(sim = new CherrySimulator()) {
  const res = await connectKeyboard(sim.device.group(), {
    registry: createDefaultRegistry(),
    level: 'handshake',
    store: new MemoryStateStore(),
  });
  return { sim, driver: res.driver as cherry.CherryDriver, res };
}

describe('Cherry RGB protocol (0x046A, 0xFF1C report 4)', () => {
  it('lists 25 verified Cherry EU ISO, US ANSI, and Korean USB IDs', () => {
    expect(CHERRY_MODELS).toHaveLength(25);
  });

  it('computes the 16-bit LE checksum over bytes 2..62', () => {
    const begin = cherryPacket(CherryCmd.BEGIN);
    expect([...begin.subarray(0, 4)]).toEqual([0x01, 0x00, 0x01, 0x00]);
    const end = cherryPacket(CherryCmd.END);
    expect([...end.subarray(0, 4)]).toEqual([0x02, 0x00, 0x02, 0x00]);
  });

  it('identifies MX Board 3.0S and EU ISO G80-3000N, sets lighting, per-key RGB, and 125–1000 Hz polling rate', async () => {
    const { sim, driver, res } = await openCherry();
    expect(res.detection.selected?.protocolId).toBe(CHERRY_PROTOCOL_ID);
    expect(cherryProtocol.probePlan.autoConsent(sim.device.group()).auto).toBe(true);
    expect((await driver.getDeviceInfo()).model).toBe('Cherry MX Board 3.0S FL RGB');

    await driver.setRgbConfig({
      effect: 0x00, // Wave
      brightness: 4,
      speed: 3,
      direction: 'left',
      colorful: true,
      color: { r: 10, g: 200, b: 255 },
    });
    expect(sim.sessionDepth).toBe(0);
    expect(Array.from(sim.lastModeEx!)).toEqual([0, 0x00, 4, 1, 1, 1, 10, 200, 255]);

    await driver.setPerKeyRgb({ 0: { r: 255, g: 40, b: 0 }, 41: { r: 0, g: 255, b: 128 } });
    expect([...sim.colors.subarray(0, 3)]).toEqual([255, 40, 0]);
    expect([...sim.colors.subarray(41 * 3, 41 * 3 + 3)]).toEqual([0, 255, 128]);

    await driver.setPollingRate(500);
    expect(sim.pollingCode).toBe(2);
    expect(await driver.getPollingRate()).toBe(500);
    await driver.disconnect();

    // EU ISO TKL model
    const euSim = new CherrySimulator({
      vendorId: 0x046a,
      productId: 0x00dd,
      productName: 'CHERRY G80-3000N TKL RGB',
    });
    const eu = await openCherry(euSim);
    expect((await eu.driver.getDeviceInfo()).model).toBe('Cherry G80-3000N TKL RGB (EU ISO)');
    await eu.driver.disconnect();
  });
});
