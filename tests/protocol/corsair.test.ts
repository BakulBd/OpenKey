import { describe, expect, it } from 'vitest';
import { MemoryStateStore } from '@openkey/core';
import { DirectEffect, connectKeyboard, corsair, createDefaultRegistry } from '@openkey/protocols';
import { noSleep } from '../helpers.js';

const {
  CORSAIR_BRAGI_LED_MAP,
  CORSAIR_BRAGI_MODELS,
  CORSAIR_BRAGI_PROTOCOL_ID,
  CORSAIR_CUE_LED_MAP,
  CORSAIR_CUE_MODELS,
  CORSAIR_CUE_PROTOCOL_ID,
  CORSAIR_VID,
  CorsairBragiSimulator,
  CorsairCueSimulator,
  corsairBragiProtocol,
  corsairCueProtocol,
} = corsair;

describe('Corsair Legacy CUE (0xFFC2) & Bragi V2 / AXON (0xFF42)', () => {
  it('covers 21 Legacy CUE and 21 Bragi V2 keyboards with unique PIDs', () => {
    expect(CORSAIR_CUE_MODELS).toHaveLength(21);
    expect(CORSAIR_BRAGI_MODELS).toHaveLength(21);
    const allPids = [
      ...CORSAIR_CUE_MODELS.map((m) => m.productId),
      ...CORSAIR_BRAGI_MODELS.map((m) => m.productId),
    ];
    expect(new Set(allPids).size).toBe(allPids.length);
  });

  it('auto-consents only for listed Corsair keyboard IDs', () => {
    const k70 = new CorsairCueSimulator();
    expect(corsairCueProtocol.probePlan.autoConsent(k70.device.group()).auto).toBe(true);
    const foreignCue = new CorsairCueSimulator({
      vendorId: CORSAIR_VID,
      productId: 0x9999,
      productName: 'Unknown Corsair',
    });
    expect(corsairCueProtocol.probePlan.autoConsent(foreignCue.device.group()).auto).toBe(false);

    const k100 = new CorsairBragiSimulator();
    expect(corsairBragiProtocol.probePlan.autoConsent(k100.device.group()).auto).toBe(true);
    const foreignBragi = new CorsairBragiSimulator({
      vendorId: CORSAIR_VID,
      productId: 0x9999,
      productName: 'Unknown Corsair V2',
    });
    expect(corsairBragiProtocol.probePlan.autoConsent(foreignBragi.device.group()).auto).toBe(
      false,
    );
  });

  it('connects to K70 RGB MK.2 (CUE), streams 24-bit per-key RGB, and releases on disconnect', async () => {
    const sim = new CorsairCueSimulator();
    const res = await connectKeyboard(sim.device.group(), {
      registry: createDefaultRegistry(),
      level: 'handshake',
      store: new MemoryStateStore(),
      cmdDelayMs: 0,
      sleep: noSleep,
    });
    expect(res.detection.selected?.protocolId).toBe(CORSAIR_CUE_PROTOCOL_ID);
    const info = await res.driver.getDeviceInfo();
    expect(info.model).toBe('Corsair K70 RGB MK.2');
    expect(info.firmware.version).toBe('3.24');

    const escIdx = CORSAIR_CUE_LED_MAP['Esc']!;
    const wIdx = CORSAIR_CUE_LED_MAP['W']!;
    await res.driver.setPerKeyRgb({
      [escIdx]: { r: 255, g: 16, b: 32 },
      [wIdx]: { r: 0, g: 200, b: 255 },
    });
    expect(sim.softwareControl).toBe(true);
    expect(sim.framesCommitted).toBe(1);
    expect([sim.red[escIdx], sim.green[escIdx], sim.blue[escIdx]]).toEqual([255, 16, 32]);
    expect([sim.red[wIdx], sim.green[wIdx], sim.blue[wIdx]]).toEqual([0, 200, 255]);

    await res.driver.disconnect();
    expect(sim.softwareControl).toBe(false);
  });

  it('connects to K100 RGB Optical (Bragi V2), streams RGB triplets, and restores HW mode', async () => {
    const sim = new CorsairBragiSimulator();
    const res = await connectKeyboard(sim.device.group(), {
      registry: createDefaultRegistry(),
      level: 'handshake',
      store: new MemoryStateStore(),
      cmdDelayMs: 0,
      sleep: noSleep,
    });
    expect(res.detection.selected?.protocolId).toBe(CORSAIR_BRAGI_PROTOCOL_ID);
    const info = await res.driver.getDeviceInfo();
    expect(info.model).toBe('Corsair K100 RGB Optical');

    const aIdx = CORSAIR_BRAGI_LED_MAP['A']!;
    await res.driver.setPerKeyRgb({
      [aIdx]: { r: 12, g: 220, b: 96 },
    });
    expect(sim.renderMode).toBe(2); // SW render mode
    expect(sim.framesCommitted).toBe(1);
    // Triplet mode prefix 0x0012 LE + (aIdx * 3)
    expect(sim.lastFrame[0]).toBe(0x12);
    expect(sim.lastFrame[1]).toBe(0x00);
    expect([
      sim.lastFrame[2 + aIdx * 3],
      sim.lastFrame[2 + aIdx * 3 + 1],
      sim.lastFrame[2 + aIdx * 3 + 2],
    ]).toEqual([12, 220, 96]);

    // Selecting "Keyboard's own lighting" releases control cleanly
    await res.driver.setRgbConfig({
      effect: DirectEffect.KEYBOARD,
      color: { r: 255, g: 255, b: 255 },
      colorful: false,
      brightness: 10,
      speed: 0,
      direction: 'right',
    });
    expect(sim.renderMode).toBe(1);
    await res.driver.disconnect();
  });

  it('chunks Bragi frames cleanly across 64-byte packets on K60 RGB PRO (planar mode)', async () => {
    const sim = new CorsairBragiSimulator(
      { vendorId: CORSAIR_VID, productId: 0x1ba0, productName: 'Corsair K60 RGB PRO' },
      64,
    );
    const res = await connectKeyboard(sim.device.group(), {
      registry: createDefaultRegistry(),
      level: 'handshake',
      store: new MemoryStateStore(),
      cmdDelayMs: 0,
      sleep: noSleep,
    });
    const wIdx = CORSAIR_BRAGI_LED_MAP['W']!;
    await res.driver.setPerKeyRgb({ [wIdx]: { r: 240, g: 120, b: 60 } });
    expect(sim.framesCommitted).toBe(1);
    expect(sim.lastFrame.length).toBe(128 * 3);
    expect([sim.lastFrame[wIdx], sim.lastFrame[128 + wIdx], sim.lastFrame[256 + wIdx]]).toEqual([
      240, 120, 60,
    ]);
    await res.driver.disconnect();
    expect(sim.renderMode).toBe(1);
  });
});
