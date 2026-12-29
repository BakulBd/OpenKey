import { describe, expect, it } from 'vitest';
import { Evidence, ReadbackMismatchError } from '@openkey/core';
import { connectKeyboard, ProtocolRegistry } from '@openkey/protocols';
import {
  AulaReceiverSimulator,
  K686Simulator,
  aulaReceiverProtocol,
  buildWritePacket,
  request,
} from '../../packages/protocols/src/families/aula-receiver/index.js';

function open(sim: AulaReceiverSimulator) {
  return connectKeyboard(sim.device.group(), {
    registry: new ProtocolRegistry().register(aulaReceiverProtocol),
    consent: [aulaReceiverProtocol.id],
    allowExperimental: true,
  });
}

describe('K686 Eisa receiver', () => {
  it('confirms the pairing on open and offers only onboard lighting', async () => {
    const sim = new K686Simulator();
    const { driver } = await open(sim);
    expect(sim.sent).toEqual([5, 5, 0x44]);
    expect([...sim.packets[1]!]).toEqual([5, ...Array(17).fill(0), 0x18]);
    const caps = driver.getCapabilities();
    expect(caps.rgb).toMatchObject({ write: true, confidence: Evidence.INFERRED });
    expect(Object.keys(caps).filter((key) => caps[key as keyof typeof caps].write)).toEqual([
      'rgb',
    ]);
    expect(caps.keymap.read).toBe('none');
    expect('setLiveSolidColor' in driver).toBe(false);
    await expect(driver.restoreDefaults('lighting')).rejects.toThrow();
    await expect(driver.getPerKeyRgb()).rejects.toThrow();
    for (const cmd of [1, 3, 6, 7, 0x8e, 0x0a]) {
      expect(() => request(cmd)).toThrow();
      expect(() => buildWritePacket(cmd, 1, 0, 0, new Uint8Array())).toThrow();
    }
  });

  it('preserves unrelated bytes across every selection, including variant bits', async () => {
    const sim = new K686Simulator();
    const { driver } = await open(sim);
    const catalog = driver.getRgbEffects();
    expect(catalog.effects).toHaveLength(18);
    expect(catalog.palette).toHaveLength(7);
    const cfg = await driver.getRgbConfig();
    expect(cfg).toMatchObject({ effect: 2, brightness: 3, speed: 2 });
    sim.state.page[59] = 0xb1;
    for (const { id } of catalog.effects) {
      const offset = 56 + id * 2;
      if (id > 2) sim.state.page[offset + 1] = 0x0d;
      const expected = sim.state.page.slice();
      expected[10] = id;
      expected.set([4, id === 1 ? 0xb5 : id === 2 ? 0x35 : 0x3d], offset);
      await driver.setRgbConfig({ ...cfg, effect: id, brightness: 4, speed: 3 });
      expect(sim.state.page).toEqual(expected);
      expect(await driver.getRgbConfig()).toMatchObject({ effect: id, brightness: 4 });
    }
  });

  it('retries a lost echo, saves once, reads back and skips unchanged settings', async () => {
    const sim = new K686Simulator();
    const { driver } = await open(sim);
    const cfg = { ...(await driver.getRgbConfig()), brightness: 0 };
    sim.missingEchoes = 1;
    await driver.setRgbConfig(cfg);
    expect(sim.sent.slice(4)).toEqual([0x44, ...Array(11).fill(4), 10, 0x44]);
    expect([...sim.packets.at(-2)!]).toEqual([10, 1, 0, 4, 7, ...Array(13).fill(0), 0x29]);
    expect([...sim.packets.at(-3)!]).toEqual([4, 10, 9, 2, 0x5a, 0xa5, ...Array(12).fill(0), 0x2b]);
    await driver.setRgbConfig(cfg);
    expect(sim.sent.filter((c) => c === 10)).toHaveLength(1);
    sim.corruptSave = true;
    await expect(driver.setRgbConfig({ ...cfg, brightness: 1 })).rejects.toThrow(
      ReadbackMismatchError,
    );
  });

  it('round trips seven presets and refuses unsupported values before writing', async () => {
    const sim = new K686Simulator();
    const { driver } = await open(sim);
    const cfg = await driver.getRgbConfig();
    for (const color of driver.getRgbEffects().palette!) {
      await driver.setRgbConfig({ ...cfg, color });
      expect((await driver.getRgbConfig()).color).toEqual(color);
    }
    const start = sim.sent.length;
    for (const patch of [
      { effect: 19 },
      { effect: 0 },
      { brightness: 5 },
      { speed: -1 },
      { speed: 1.5 },
      { colorful: true },
      { color: { r: 1, g: 2, b: 3 } },
    ]) {
      await expect(driver.setRgbConfig({ ...cfg, ...patch })).rejects.toThrow();
    }
    expect(sim.sent.slice(start).every((c) => c === 0x44)).toBe(true);
  });

  it('rejects a short identity and leaves another code on the existing path', async () => {
    const sim = new K686Simulator();
    sim.badIdentity = true;
    await expect(open(sim)).rejects.toThrow();
    expect(sim.sent).toEqual([5]);
    const other = new AulaReceiverSimulator(Uint8Array.of(3, 0, 0, 0, 1, 0x21));
    expect((await open(other)).driver.getCapabilities().rgb.write).toBe(false);
  });

  it('does not identify a silent device', async () => {
    const sim = new K686Simulator();
    sim.silent = true;
    await expect(open(sim)).rejects.toThrow();
  }, 8000);

  it('works again after the keyboard was asleep for one request', async () => {
    const sim = new K686Simulator();
    const { driver } = await open(sim);
    const cfg = await driver.getRgbConfig();
    sim.silent = true;
    await expect(driver.setRgbConfig({ ...cfg, brightness: 1 })).rejects.toThrow(/wake it/);
    sim.silent = false;
    await driver.setRgbConfig({ ...cfg, brightness: 1 });
    expect((await driver.getRgbConfig()).brightness).toBe(1);
  }, 8000);

  it('never builds one page from two different answers', async () => {
    const sim = new K686Simulator();
    const { driver } = await open(sim);
    const cfg = await driver.getRgbConfig();
    // The first answer loses a part. Then the owner changes effect 5 with the keys.
    sim.afterLoss = () => {
      sim.state.page[10] = 5;
      sim.state.page.set([1, 0x15], 66);
    };
    await driver.setRgbConfig({ ...cfg, effect: 2, brightness: 4 });
    expect([...sim.state.page.slice(66, 68)]).toEqual([1, 0x15]);
  });

  it('retains device info but disables lighting for a damaged page', async () => {
    const sim = new K686Simulator();
    sim.state.page[127] = 0;
    const { driver } = await open(sim);
    expect(driver.getCapabilities().rgb.write).toBe(false);
    expect((await driver.getDeviceInfo()).model).toContain('K686');
  });
});
