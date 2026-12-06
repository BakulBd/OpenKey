import { describe, expect, it } from 'vitest';
import { MemoryStateStore } from '@openkey/core';
import { connectKeyboard, createDefaultRegistry, mountain } from '@openkey/protocols';

const {
  MOUNTAIN_MODELS,
  MOUNTAIN_PROTOCOL_ID,
  MountainEffectId,
  MountainEverestSimulator,
  mountainEverestProtocol,
} = mountain;

describe('Mountain Everest & Everest 60 protocol (0x3282)', () => {
  it('lists Everest Core/Max and Everest 60 ANSI & ISO', () => {
    expect(MOUNTAIN_MODELS).toHaveLength(3);
  });

  it('connects Everest Max (0xFF00 output) and writes onboard lighting + per-key RGB', async () => {
    const sim = new MountainEverestSimulator();
    expect(mountainEverestProtocol.probePlan.autoConsent(sim.device.group()).auto).toBe(true);
    const res = await connectKeyboard(sim.device.group(), {
      registry: createDefaultRegistry(),
      level: 'handshake',
      store: new MemoryStateStore(),
    });
    expect(res.detection.selected?.protocolId).toBe(MOUNTAIN_PROTOCOL_ID);
    const driver = res.driver as mountain.MountainEverestDriver;
    expect((await driver.getDeviceInfo()).model).toBe('Mountain Everest Core / Max');

    await driver.setRgbConfig({
      effect: MountainEffectId.WAVE,
      brightness: 4,
      speed: 3,
      colorful: true,
      direction: 'right',
      color: { r: 0, g: 200, b: 255 },
    });
    expect(sim.packets.some((p) => p[0] === 0x14 && p[1] === 0x2c && p[2] === 0x04)).toBe(true);
    expect(sim.packets.some((p) => p[0] === 0x13 && p[1] === 0x55)).toBe(true);

    sim.packets.length = 0;
    await driver.setPerKeyRgb({ 0: { r: 255, g: 0, b: 128 } });
    expect(sim.packets.some((p) => p[0] === 0x14 && p[1] === 0x2c && p[2] === 0x0a)).toBe(true);
    expect(sim.packets.some((p) => p[0] === 0x14 && p[1] === 0xa0)).toBe(true);
    await driver.disconnect();
  });

  it('connects Everest 60 ISO (0xFFFF feature) and writes onboard lighting + per-key RGB', async () => {
    const sim = new MountainEverestSimulator({
      vendorId: 0x3282,
      productId: 0x0006,
      productName: 'Mountain Everest 60 ISO',
    });
    const res = await connectKeyboard(sim.device.group(), {
      registry: createDefaultRegistry(),
      level: 'handshake',
      store: new MemoryStateStore(),
    });
    const driver = res.driver as mountain.MountainEverestDriver;
    expect((await driver.getDeviceInfo()).model).toBe('Mountain Everest 60 (ISO)');

    await driver.setRgbConfig({
      effect: MountainEffectId.STATIC,
      brightness: 4,
      speed: 2,
      colorful: false,
      direction: 'right',
      color: { r: 100, g: 220, b: 255 },
    });
    expect(sim.packets.some((p) => p[0] === 0x17 && p[1] === 0x46 && p[2] === 0x23)).toBe(true);
    expect(sim.packets.some((p) => p[0] === 0x1a)).toBe(true);

    sim.packets.length = 0;
    await driver.setPerKeyRgb({ 0: { r: 255, g: 128, b: 0 } });
    expect(sim.packets.some((p) => p[0] === 0x34)).toBe(true);
    expect(sim.packets.some((p) => p[0] === 0x35)).toBe(true);
    expect(sim.packets.some((p) => p[0] === 0x36)).toBe(true);
    await driver.disconnect();
  });
});
