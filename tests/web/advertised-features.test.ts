/** A feature a driver offers must have the functions its page in the app calls; else the page stays empty. */
import { describe, expect, it } from 'vitest';
import { MemoryStateStore, PacketLog } from '@openkey/core';
import { createDefaultRegistry, openDriver } from '@openkey/protocols';
import { DEMO_KINDS } from '../../apps/web/src/state/demo-kinds.js';
import { demoDevice } from '../../apps/web/src/state/demo-devices.js';
import { noSleep } from '../helpers.js';

const NEEDS = {
  actuation: ['getActuations', 'setActuations'],
  rapidTrigger: ['getActuations', 'setActuations'],
} as const;

describe('offered features work in the app', () => {
  it.each(DEMO_KINDS.filter((k) => !k.startsWith('via:')))('%s', async (kind) => {
    const demo = await demoDevice(kind);
    if (!demo || !('group' in demo)) return;
    const registry = createDefaultRegistry();
    const detection = await registry.detect(demo.group, {
      level: 'handshake',
      consent: demo.consent ?? [],
    });
    const { driver } = await openDriver(demo.group, detection, {
      registry,
      log: new PacketLog(),
      store: new MemoryStateStore(),
      cmdDelayMs: 0,
      sleep: noSleep,
    });
    const caps = driver.getCapabilities();
    for (const [id, methods] of Object.entries(NEEDS))
      if (caps[id as keyof typeof NEEDS].write)
        for (const m of methods)
          expect(typeof (driver as unknown as Record<string, unknown>)[m], `${id}: ${m}`).toBe(
            'function',
          );
    // The Lighting page draws its controls from this list; the per-key page asks only when it exists.
    if (caps.rgb.write || caps.rgb.read !== 'none')
      expect(driver.getRgbEffects().effects.length).toBeGreaterThan(0);
    await driver.disconnect();
  });
});
