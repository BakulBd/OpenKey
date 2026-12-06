import { describe, expect, it } from 'vitest';
import { MemoryStateStore } from '@openkey/core';
import { asusRog, connectKeyboard, createDefaultRegistry } from '@openkey/protocols';
import { noSleep } from '../helpers.js';

const {
  ASUS_ANSI_LED_MAP,
  ASUS_ROG_MODELS,
  ASUS_ROG_PROTOCOL_ID,
  ASUS_VID,
  AsusRogSimulator,
  AuraMode,
  asusRogProtocol,
} = asusRog;

describe('ASUS ROG / TUF Aura USB protocol', () => {
  it('lists 29 verified ASUS ROG & TUF Aura keyboards with unique PIDs', () => {
    expect(ASUS_ROG_MODELS).toHaveLength(29);
    expect(new Set(ASUS_ROG_MODELS.map((m) => m.productId)).size).toBe(ASUS_ROG_MODELS.length);
  });

  it('auto-consents only for listed ASUS ROG / TUF USB IDs', () => {
    const azoth = new AsusRogSimulator();
    expect(asusRogProtocol.probePlan.autoConsent(azoth.device.group()).auto).toBe(true);
    const foreign = new AsusRogSimulator({
      vendorId: ASUS_VID,
      productId: 0x9999,
      productName: 'Unknown ASUS',
    });
    expect(asusRogProtocol.probePlan.autoConsent(foreign.device.group()).auto).toBe(false);
  });

  it('identifies ROG Azoth, reads firmware, sets hardware Aura effects + save, and writes per-key RGB', async () => {
    const sim = new AsusRogSimulator();
    const res = await connectKeyboard(sim.device.group(), {
      registry: createDefaultRegistry(),
      level: 'handshake',
      store: new MemoryStateStore(),
      cmdDelayMs: 0,
      sleep: noSleep,
    });
    expect(res.detection.selected?.protocolId).toBe(ASUS_ROG_PROTOCOL_ID);
    const info = await res.driver.getDeviceInfo();
    expect(info.model).toBe('ASUS ROG Azoth (USB)');
    expect(info.firmware.version).toBe('04.01.02');

    // Hardware Breathing effect + onboard save
    await res.driver.setRgbConfig({
      effect: AuraMode.BREATHING,
      color: { r: 255, g: 32, b: 96 },
      colorful: false,
      brightness: 3,
      speed: 4,
      direction: 'right',
    });
    expect(sim.mode).toBe(AuraMode.BREATHING);
    expect(sim.brightness).toBe(3);
    expect(sim.speed).toBe(0); // max UI speed -> fastest Aura wire value 0
    expect(sim.savedCount).toBe(1);

    // Multi-packet Scope II / Azoth Rainbow Wave
    await res.driver.setRgbConfig({
      effect: AuraMode.WAVE,
      color: { r: 0, g: 255, b: 128 },
      colorful: true,
      brightness: 4,
      speed: 2,
      direction: 'right',
    });
    expect(sim.mode).toBe(AuraMode.WAVE);
    expect(sim.savedCount).toBe(2);

    // Direct per-key RGB (0xC0 0x81, 15 keys/packet)
    const escId = ASUS_ANSI_LED_MAP['Esc']!;
    const wId = ASUS_ANSI_LED_MAP['W']!;
    await res.driver.setPerKeyRgb({
      [escId]: { r: 255, g: 0, b: 0 },
      [wId]: { r: 0, g: 255, b: 160 },
    });
    expect(sim.perKey.get(escId)).toEqual({ r: 255, g: 0, b: 0 });
    expect(sim.perKey.get(wId)).toEqual({ r: 0, g: 255, b: 160 });

    await res.driver.disconnect();
  });
});
