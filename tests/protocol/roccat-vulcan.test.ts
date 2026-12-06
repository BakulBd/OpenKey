import { describe, expect, it } from 'vitest';
import { MemoryStateStore } from '@openkey/core';
import { connectKeyboard, createDefaultRegistry, roccatVulcan } from '@openkey/protocols';
import { noSleep } from '../helpers.js';

const {
  ROCCAT_VULCAN_MODELS,
  ROCCAT_VULCAN_PROTOCOL_ID,
  RoccatMode,
  RoccatVulcanSimulator,
  roccatVulcanProtocol,
} = roccatVulcan;

async function openVulcan(sim = new RoccatVulcanSimulator()) {
  const res = await connectKeyboard(sim.device.group(), {
    registry: createDefaultRegistry(),
    level: 'handshake',
    store: new MemoryStateStore(),
    sleep: noSleep,
  });
  return { sim, driver: res.driver as roccatVulcan.RoccatVulcanDriver, res };
}

describe('Roccat / Turtle Beach Vulcan protocol (v1 & v2)', () => {
  it('lists 14 verified Roccat & Turtle Beach Vulcan/Pyro/Magma USB IDs', () => {
    expect(ROCCAT_VULCAN_MODELS).toHaveLength(14);
  });

  it('detects Vulcan II (v2), reads firmware & DE ISO layout, sets hardware mode and direct per-key RGB, and restores hardware mode on disconnect', async () => {
    const { sim, driver, res } = await openVulcan();
    expect(res.detection.selected?.protocolId).toBe(ROCCAT_VULCAN_PROTOCOL_ID);
    expect(roccatVulcanProtocol.probePlan.autoConsent(sim.device.group()).auto).toBe(true);

    const info = await driver.getDeviceInfo();
    expect(info.model).toBe('Roccat Vulcan II');
    expect(info.firmware.version).toBe('1.22');
    expect(info.fields.find((f) => f.key === 'regionLayout')?.value).toBe('DE ISO');

    await driver.setRgbConfig({
      effect: RoccatMode.STATIC,
      brightness: 69,
      speed: 6,
      colorful: false,
      direction: 'right',
      color: { r: 0, g: 220, b: 255 },
    });
    expect(sim.lastModeReport).not.toBeNull();
    expect(sim.directEnabled).toBe(false);

    await driver.setPerKeyRgb({ 0: { r: 255, g: 0, b: 80 }, 5: { r: 0, g: 255, b: 120 } });
    expect(sim.directEnabled).toBe(true);
    expect(sim.ledPackets.length).toBeGreaterThanOrEqual(7);
    expect(sim.ledPackets[0]![0]).toBe(0xa1);

    await driver.disconnect();
    expect(sim.directEnabled).toBe(false);
  });

  it('supports v1 Vulcan 120 AIMO and Turtle Beach Vulcan II TKL Pro', async () => {
    const v1 = await openVulcan(
      new RoccatVulcanSimulator({
        vendorId: 0x1e7d,
        productId: 0x3098,
        productName: 'ROCCAT Vulcan 120 AIMO',
      }),
    );
    expect((await v1.driver.getDeviceInfo()).model).toBe('Roccat Vulcan 120 / 121 / 122 AIMO');
    await v1.driver.setPerKeyRgb({ 0: { r: 255, g: 255, b: 0 } });
    expect(v1.sim.directEnabled).toBe(true);
    await v1.driver.disconnect();
    expect(v1.sim.directEnabled).toBe(false);

    const tb = await openVulcan(
      new RoccatVulcanSimulator({
        vendorId: 0x10f5,
        productId: 0x5001,
        productName: 'Turtle Beach Vulcan II TKL Pro',
      }),
    );
    expect((await tb.driver.getDeviceInfo()).model).toBe('Turtle Beach Vulcan II TKL Pro');
    await tb.driver.setPerKeyRgb({ 0: { r: 0, g: 120, b: 255 } });
    expect(tb.sim.ledPackets.length).toBeGreaterThan(0);
    await tb.driver.disconnect();
  });
});
