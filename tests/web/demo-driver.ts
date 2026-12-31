import { MemoryStateStore } from '@openkey/core';
import { connectKeyboard, createDefaultRegistry } from '@openkey/protocols';
import type { DEMO_KINDS } from '../../apps/web/src/state/demo-kinds.js';
import { demoDevice } from '../../apps/web/src/state/demo-devices.js';

/** The driver of a demo keyboard, ready to write; null for one with an editor of its own. */
export async function connectDemo(kind: (typeof DEMO_KINDS)[number]) {
  const demo = await demoDevice(kind);
  // ZMK Studio speaks over a serial channel and has an editor of its own.
  if (!demo || 'channel' in demo) return null;
  const result = await connectKeyboard(demo.group, {
    registry: createDefaultRegistry(),
    level: 'handshake',
    allowExperimental: true,
    store: new MemoryStateStore(),
    consent: demo.consent as never,
    sleep: async () => {},
  });
  const { driver } = result as Extract<typeof result, { driver: unknown }>;
  const info = await driver.getDeviceInfo();
  if (info.profileChoice) driver.confirmProfile?.(info.profileChoice.id);
  return driver;
}
