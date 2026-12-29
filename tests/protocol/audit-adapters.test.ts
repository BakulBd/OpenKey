import { expect, it } from 'vitest';
import { MemoryStateStore, PacketLog } from '@openkey/core';
import { createDefaultRegistry, openDriver, royuan, via, winbond } from '@openkey/protocols';

const registry = createDefaultRegistry();

it('AK820 MAX HE: an answer cut short does not wipe the byte kept from the keyboard', async () => {
  const sim = new winbond.WinbondSimulator(winbond.NACODEX_IDENTITY);
  const group = sim.device.group();
  const detection = await registry.detect(group, { level: 'handshake' });
  const { driver } = await openDriver(group, detection, {
    registry,
    log: new PacketLog(),
    store: new MemoryStateStore(),
    allowExperimental: true,
    sleep: async () => {},
  });
  sim.lighting[17] = 9;
  const before = await driver.getRgbConfig();
  // The first answer is broken, the second attempt is not.
  sim.device.inject({ kind: 'corrupt', op: 'input', mutate: (r) => r.slice(0, 16) });
  await driver.setRgbConfig({ ...before, effect: 5 });
  expect([sim.lighting[5], sim.lighting[17]]).toEqual([5, 9]);
});

it('refuses a ROYUAN page cut short, which would be written back as zeroes', async () => {
  const sim = new royuan.RoyuanSimulator();
  const group = sim.device.group();
  const session = new royuan.RoyuanSession(await group.openInterface(group.interfaces[1]!), 0);
  sim.device.inject({ kind: 'corrupt', op: 'feature-get', mutate: (r) => r.slice(0, 8) });
  await expect(session.page([0x8b, 0, 0])).rejects.toThrow(/Incomplete/);
});

it('refuses a Vial answer cut short', async () => {
  const sim = new via.ViaSimulator();
  const group = sim.device.group();
  const session = new via.ViaSession(await group.openInterface(group.interfaces[0]!));
  sim.device.inject({ kind: 'corrupt', op: 'input', mutate: (r) => r.slice(0, 8) });
  await expect(session.vialRead([0xfe, 0])).rejects.toThrow(/Incomplete/);
});
