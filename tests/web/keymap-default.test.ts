/** What the Keys page sends and checks when a key goes back to its default, on every demo keyboard. */
import { describe, expect, it } from 'vitest';
import {
  MemoryStateStore,
  PacketLog,
  keyBySlot,
  runTransaction,
  slotsToSend,
  withoutDefaults,
  writeDecision,
} from '@openkey/core';
import type { KeyAction } from '@openkey/core';
import { createDefaultRegistry, openDriver } from '@openkey/protocols';
import { DEMO_KINDS } from '../../apps/web/src/state/demo-kinds.js';
import { demoDevice } from '../../apps/web/src/state/demo-devices.js';
import { noSleep } from '../helpers.js';

type Slots = Record<number, KeyAction>;

describe('Keys page: back to default', () => {
  for (const kind of DEMO_KINDS.filter((k) => !k.startsWith('via:')))
    it(kind, async () => {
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
      const allowed = writeDecision(caps.keymap, { simulated: false, experimentalEnabled: true });
      if (allowed.kind === 'blocked') return;
      const kinds = driver.getKeyActionKinds('base');
      if (!caps.keymap.write || !kinds.includes('default') || !kinds.includes('keyboard')) return;
      const layout = driver.getLayout();
      const slot = layout.keys.find((k) => k.label === 'G' && k.slot >= 0)?.slot;
      if (slot === undefined) return;
      const step = (before: Slots, after: Slots) =>
        runTransaction<Slots>(
          {
            label: kind,
            acknowledged: true,
            apply: (s) =>
              driver.setKeymap({
                layer: 'base',
                slots: slotsToSend(before, s),
                provenance: 'mirror',
              }),
            readbackFromDevice: async () => (await driver.getKeymap('base')).slots,
            normalize: withoutDefaults,
          },
          before,
          after,
        );
      const start = { ...(await driver.getKeymap('base')).slots };
      const changed = {
        ...start,
        [slot]: { kind: 'keyboard', usage: 0x05, modifiers: 0 } as const,
      };
      const first = await step(start, changed);
      // An unidentified board takes no writes until its model is confirmed.
      if (first.error?.title === 'Blocked by safety policy') return;
      expect(first.outcome, first.message).toBe('VERIFIED');
      const back: Slots = { ...changed };
      delete back[slot];
      const r = await step(changed, back);
      expect(r.outcome, `${keyBySlot(layout, slot)?.label}: ${r.message}`).toBe('VERIFIED');
    });
});
