import { readFileSync } from 'node:fs';
import { describe, expect, it } from 'vitest';
import {
  MemoryStateStore,
  PacketLog,
  guardWrites,
  collectBackup,
  diffBackups,
  validateBackup,
  restoreBackup,
} from '@openkey/core';
import { CATALOG, VIA_PROFILES, viaProfileFor } from '@openkey/devices/catalog';
import { viaBoardsFor } from '@openkey/devices/via-index';
import { mockCorruptions } from '@openkey/hid';
import { createDefaultRegistry, openDriver, via } from '@openkey/protocols';

const { ViaSimulator, Cmd } = via;
const registry = createDefaultRegistry();
type Simulator = InstanceType<typeof ViaSimulator>;
const v1 = { vendorId: 0x3434, productId: 0x0913, productName: 'Keychron V1 Max' };
const profile = viaProfileFor(v1)!;

async function connect(sim: Simulator, store = new MemoryStateStore(), usb = true) {
  const group = sim.device.group();
  if (!usb) group.transportHint = 'bluetooth';
  const detection = await registry.detect(group, { level: 'handshake' });
  expect(detection.selected?.protocolId).toBe('qmk-via');
  const result = await openDriver(group, detection, { registry, store, log: new PacketLog() });
  return result.driver as InstanceType<typeof via.ViaDriver>;
}

function corrupt(sim: Simulator, mutate: (bytes: Uint8Array) => Uint8Array) {
  sim.device.inject({ kind: 'corrupt', op: 'input', mutate });
}

describe('Manufacturer VIA profiles', () => {
  it('adds distinct USB identities with dedicated Linux access and no collision with VIA index entries', () => {
    const rules = readFileSync('udev/70-openkey.rules', 'utf8');
    expect(new Set(VIA_PROFILES.map((p) => p.name)).size).toBe(157);
    expect(new Set(VIA_PROFILES.map((p) => p.id)).size).toBe(VIA_PROFILES.length);
    for (const p of VIA_PROFILES) {
      const [vid, pid] = p.id.toLowerCase().split(':');
      expect(rules).toContain(`ATTRS{idVendor}=="${vid}", ATTRS{idProduct}=="${pid}"`);
      expect(viaBoardsFor(p.vendorId, p.productId), p.id).toHaveLength(0);
      const catalog = CATALOG.filter(
        (e) => e.vendorId === p.vendorId && e.productId === p.productId,
      );
      expect(catalog, p.name).toHaveLength(1);
      expect(catalog[0]).toMatchObject({ status: 'community', link: 'usb', family: 'qmk-via' });
    }
  });
  it.each(VIA_PROFILES)('detects, reads and edits $name ($id) over raw HID', async (p) => {
    const sim = await ViaSimulator.forProfile(p);
    const driver = await connect(sim);
    expect(driver.definition?.format).toBe('builtin');
    expect((await driver.getDeviceInfo()).model).toBe(p.name);
    expect(driver.getLayerIds().map((l) => driver.getLayerLabel(l))).toEqual(p.layers);
    expect(driver.getCapabilities().sleep.write).toBe(p.launcher);
    expect(sim.commands.includes(0xa0)).toBe(p.launcher || p.magnetic);
    const keys = driver.getLayout().keys;
    expect(keys.length).toBe(p.keys + (p.encoderSlot === null ? 0 : 2));
    expect(new Set(keys.map((k) => k.slot)).size).toBe(keys.length);
    expect(keys.every((k) => k.slot >= 0)).toBe(true);
    expect(keys.every((k) => k.x >= 0 && k.y >= 0 && k.w > 0 && k.h > 0)).toBe(true);
    // Numpads have no A key.
    const a = keys.find((k) => k.usage === 4) ?? keys.find((k) => k.usage === 95)!;
    const state = await driver.getKeymap('base');
    expect(state.slots[a.slot]).toEqual({ kind: 'keyboard', modifiers: 0, usage: a.usage });
    expect(Object.keys(state.slots)).toHaveLength(keys.length);
    expect(
      sim.commands.every((cmd) =>
        [
          1,
          2,
          4,
          8,
          12,
          13,
          17,
          18,
          20,
          0xa0,
          0xa2,
          0xa3,
          0xa7,
          ...(p.magnetic ? [0xa9] : []),
        ].includes(cmd),
      ),
    ).toBe(true);
    expect(sim.device.traffic.some((t) => t.data[0] === 0xa7 && t.data[1] === 12)).toBe(false);
    const fn = await driver.getKeymap('fn');
    fn.slots[a.slot] = { kind: 'keyboard', usage: 0x1d, modifiers: 0 };
    if (p.encoderSlot !== null) {
      if (p.encoderSlot >= 0) expect(keys.find((k) => k.slot === p.encoderSlot)?.label).toBe('●');
      fn.slots[p.rows * p.cols + 1] = { kind: 'consumer', usage: 0xe2 };
    }
    await driver.setKeymap(fn);
    expect((await driver.getKeymap('fn')).slots).toEqual(fn.slots);
    expect(sim.commands.filter((c) => c === Cmd.KEYMAP_SET_KEYCODE)).toHaveLength(1);
    expect(sim.commands.filter((c) => c === Cmd.KEYMAP_SET_ENCODER)).toHaveLength(
      p.encoderSlot === null ? 0 : 1,
    );
    const { effects } = driver.getRgbEffects();
    const modes =
      p.brand === 'NuPhy'
        ? p.model.startsWith('Air')
          ? 41
          : 43
        : p.model.startsWith('V3 Max') || (p.magnetic && !p.model.startsWith('K2 HE'))
          ? 25
          : 23;
    expect(effects).toHaveLength(modes);
    const rgb = await driver.getRgbConfig();
    await driver.setRgbConfig({ ...rgb, effect: modes - 1 });
    expect((await driver.getRgbConfig()).effect).toBe(modes - 1);
    await expect(driver.setRgbConfig({ ...rgb, effect: modes })).rejects.toThrow(/effect/);
    expect(sim.saved).toBe(1);
    await driver.setMacros([
      {
        index: 0,
        events: [
          { type: 'key', usage: 4, down: true },
          { type: 'key', usage: 4, down: false },
        ],
      },
    ]);
    expect((await driver.getMacros())[0]?.events).toHaveLength(2);
    if (p.launcher) {
      await driver.setSleepConfig({ sleepTime: 1800 });
      expect(await driver.getSleepConfig()).toEqual({ sleepTime: 1800 });
    }
    await driver.disconnect();
  });
  it.each([
    ['Keychron K8 HE', 0x3434, 0x0e80, 49, 86],
    ['Keychron K2 Pro', 0x3434, 0x0220, 49, 86],
    ['Keychron Q1 Max', 0x3434, 0x0810, 46, 81],
    ['Keychron V1 Max', 0x3434, 0x0913, 49, 86],
    ['Lemokey L3', 0x362d, 0x0130, 56, 97],
    ['NuPhy Air75 V2', 0x19f5, 0x3246, 52, 91],
  ] as const)(
    'uses the published matrix locations on %s',
    async (name, vendorId, productId, a, space) => {
      const p = viaProfileFor({ vendorId, productId })!;
      const driver = await connect(await ViaSimulator.forProfile(p));
      expect(driver.definition?.name).toBe(name);
      expect(driver.getLayout().keys.find((k) => k.slot === a)?.label).toBe('A');
      expect(driver.getLayout().keys.find((k) => k.slot === space)).toMatchObject({
        label: 'Space',
        w: 6.25,
      });
    },
  );
  it('assigns NuPhy lighting functions, preserves factory keys and rejects reset and radio update keys', async () => {
    const air = viaProfileFor({ vendorId: 0x19f5, productId: 0x3246 })!;
    const sim = await ViaSimulator.forProfile(air);
    const driver = await connect(sim);
    const actions = driver.getSpecialActions();
    const mode = actions.find((a) => a.label === 'Side light mode')!;
    expect(mode.code).toBe(0x7e0e);
    expect(actions.find((a) => a.label === 'Show battery level')?.code).toBe(0x7e14);
    // Existing factory codes survive edits on neighboring keys.
    sim.keymap.set([0x7e, 0x12, 0x7c, 0x00], 0);
    const state = await driver.getKeymap();
    state.slots[52] = { kind: 'special', ...mode };
    await driver.setKeymap(state);
    expect((await driver.getKeymap()).slots[52]).toEqual(state.slots[52]);
    expect(Array.from(sim.keymap.slice(0, 4))).toEqual([0x7e, 0x12, 0x7c, 0]);
    sim.commands.length = 0;
    for (const code of [0x7e00, 0x7e12, 0x7c00, 0x17c00]) {
      expect(actions.some((a) => a.code === code)).toBe(false);
      await expect(
        driver.setKeymap({ ...state, slots: { 52: { kind: 'special', code } } }),
      ).rejects.toThrow();
    }
    expect(sim.commands).not.toContain(Cmd.KEYMAP_SET_KEYCODE);
  });

  it('honours a local override until it is removed', async () => {
    const store = new MemoryStateStore();
    const sim = await ViaSimulator.forProfile(profile);
    const driver = await connect(sim, store);
    await driver.useGrid(6, 16);
    await driver.disconnect();
    sim.commands.length = 0;
    const again = await connect(sim, store);
    expect(again.definition?.format).toBe('grid');
    expect(sim.commands).not.toContain(0xa0);
    await again.forgetDefinition();
    await again.disconnect();
    expect((await connect(sim, store)).definition?.format).toBe('builtin');
  });
  it('leaves automatic setup off for different dimensions, layers, version, variant, Vial or wireless', async () => {
    const opts = { identity: v1, rows: 6, cols: 16 };
    for (const diff of [
      { cols: 15 },
      { layers: 5 },
      { protocolVersion: 11 },
      { identity: { ...v1, productId: 0x0914 } },
      { identity: { ...v1, serialNumber: via.VIAL_SERIAL_MAGIC } },
    ]) {
      const sim = new ViaSimulator({ ...opts, ...diff });
      expect((await connect(sim)).needsDefinition).toBe(true);
      expect(sim.commands).not.toContain(0xa0);
    }
    const wireless = await ViaSimulator.forProfile(profile);
    expect((await connect(wireless, undefined, false)).needsDefinition).toBe(true);
    expect(wireless.commands).not.toContain(0xa0);
  });
  it('suppresses unsupported knob turns and rejects matrix holes before writing any key', async () => {
    const sim = new ViaSimulator({ identity: v1, rows: 6, cols: 16 });
    const driver = await connect(sim);
    expect(driver.getCapabilities().encoder.write).toBe(false);
    expect(driver.getLayout().keys).toHaveLength(82);
    const base = await driver.getKeymap();
    const hole = Array.from({ length: 96 }, (_, i) => i).find((slot) => !(slot in base.slots))!;
    expect(hole).toBeDefined();
    for (const slot of [hole, 96]) {
      const edit = { kind: 'keyboard', usage: 5, modifiers: 0 } as const;
      await expect(driver.setKeymap({ ...base, slots: { 0: edit, [slot]: edit } })).rejects.toThrow(
        /slot/,
      );
    }
    expect(sim.commands).not.toContain(Cmd.KEYMAP_SET_KEYCODE);
    expect(sim.commands).not.toContain(Cmd.KEYMAP_SET_ENCODER);
  });
  it('rejects incompatible descriptors, echo-only versions, truncated and stale reports', async () => {
    const sim = await ViaSimulator.forProfile(profile);
    const group = sim.device.group();
    const transport = await group.openInterface(group.interfaces[0]!);
    const session = new via.ViaSession(transport);
    corrupt(sim, mockCorruptions.truncate(3));
    await expect(session.protocolVersion()).rejects.toThrow(/length/);
    corrupt(sim, (b) => {
      b[2] = 0;
      return b;
    });
    await expect(session.protocolVersion()).rejects.toThrow(/version/);
    corrupt(sim, mockCorruptions.flipByte(2));
    await expect(session.readKeymapBuffer(2, 28)).rejects.toThrow(/offset/);
    corrupt(sim, mockCorruptions.flipByte(3));
    await expect(session.getKeycode(1, 1, 1)).rejects.toThrow(/address/);
    group.interfaces[0]!.collections[0]!.inputReports[0]!.size = 64;
    expect(via.viaProtocol.match(group).applicable).toBe(false);
  });
});

describe('Keychron Launcher wireless power settings', () => {
  it('keeps ordinary VIA working if the extension is absent or invalid', async () => {
    for (const launcher of [
      undefined,
      { defaultLayer: 99, backlight: 120, sleep: 600 },
      { defaultLayer: 0, backlight: 0, sleep: 600 },
    ]) {
      const sim = new ViaSimulator({ identity: v1, rows: 6, cols: 16, launcher });
      const driver = await connect(sim);
      expect(driver.needsDefinition).toBe(false);
      expect(driver.getCapabilities().sleep.write).toBe(false);
      await expect(driver.setSleepConfig({ sleepTime: 900 })).rejects.toThrow();
      expect(sim.device.traffic.filter((t) => t.data[0] === 0xa7 && t.data[1] === 12)).toHaveLength(
        0,
      );
    }
  });
  it('requires opt-in, reads the current backlight timer and checks both little-endian fields', async () => {
    const launcher = { defaultLayer: 2, backlight: 120, sleep: 724 };
    const sim = new ViaSimulator({ identity: v1, rows: 6, cols: 16, launcher });
    const driver = await connect(sim);
    expect(driver.initialLayer).toBe('layer2');
    expect(driver.getSettingsSchema().sleepTime).toContainEqual({ value: 724, label: '724 s' });
    const guarded = guardWrites(driver, () => ({ simulated: false, experimentalEnabled: false }));
    await expect(guarded.setSystemSettings({ sleepTime: 600 })).rejects.toThrow(/experimental/);
    await expect(driver.setSystemSettings({ sleepTime: 59 })).rejects.toThrow(/Unsupported/);
    launcher.backlight = 0x123;
    await driver.setSystemSettings({ sleepTime: 900 });
    const writes = sim.device.traffic.filter((t) => t.data[0] === 0xa7 && t.data[1] === 12);
    expect(writes).toHaveLength(1);
    expect(Array.from(writes[0]!.data.slice(0, 6))).toEqual([0xa7, 12, 0x23, 1, 0x84, 3]);
    expect(launcher).toEqual({ defaultLayer: 2, backlight: 291, sleep: 900 });
    expect(sim.device.traffic.at(-1)!.data[1]).toBe(11);
  });
  it('rejects a negative acknowledgment or readback mismatch without retrying the write', async () => {
    for (const ack of [true, false]) {
      const sim = await ViaSimulator.forProfile(profile);
      const driver = await connect(sim);
      corrupt(sim, (b) => b);
      if (!ack) corrupt(sim, (b) => b);
      corrupt(sim, mockCorruptions.flipByte(ack ? 2 : 3));
      await expect(driver.setSystemSettings({ sleepTime: 3600 })).rejects.toThrow(
        ack ? /rejected/ : /different/,
      );
      expect(sim.device.traffic.filter((t) => t.data[0] === 0xa7 && t.data[1] === 12)).toHaveLength(
        1,
      );
    }
  });
  it('does not retry a timed-out timer write or send after disconnect', async () => {
    const sim = await ViaSimulator.forProfile(profile);
    const driver = await connect(sim);
    corrupt(sim, (b) => b);
    sim.device.inject({ kind: 'timeout', op: 'input' });
    await expect(driver.setSystemSettings({ sleepTime: 300 })).rejects.toThrow(/No VIA reply/);
    sim.device.disconnect();
    await expect(driver.setSystemSettings({ sleepTime: 600 })).rejects.toThrow(/disconnected/);
    expect(sim.device.traffic.filter((t) => t.data[0] === 0xa7 && t.data[1] === 12)).toHaveLength(
      1,
    );
  });

  it('refuses unrelated Launcher, factory and update commands at the transport boundary', async () => {
    const sim = await ViaSimulator.forProfile(profile);
    const group = sim.device.group();
    const session = new via.ViaSession(await group.openInterface(group.interfaces[0]!));
    for (const cmd of [[0xaa], [0xab], [0xa7, 2], [0xa7, 12, 10, 0, 59, 0], [0xfe, 3]])
      await expect(session.command(cmd)).rejects.toThrow();
    expect(sim.commands).toHaveLength(0);
  });
});

describe('multi-layer VIA backups', () => {
  it('round-trips all layers, verifies the changed layer and leaves extras intact for older backups', async () => {
    const sim = await ViaSimulator.forProfile(profile);
    const driver = await connect(sim);
    const original = await collectBackup(driver);
    const cloned = validateBackup(JSON.parse(JSON.stringify(original)));
    expect(cloned.errors).toEqual([]);
    const incoming = cloned.backup!;
    const extra = incoming.fnLayers!.additionalLayers!;
    expect(extra.map((l) => l.layer)).toEqual(['layer2', 'layer3']);
    const slot = driver.getLayout().keys.find((k) => k.usage === 4)!.slot;
    extra[1]!.slots[slot] = { kind: 'keyboard', usage: 0x1d, modifiers: 0 };
    expect(diffBackups(original, incoming).every((c) => c.path.includes('layer3'))).toBe(true);
    const result = await restoreBackup(driver, incoming, undefined, original);
    expect(result.filter((r) => r.section === 'fnLayers').map((r) => r.result.outcome)).toEqual([
      'NO_CHANGES',
      'NO_CHANGES',
      'VERIFIED',
    ]);
    expect((await driver.getKeymap('layer3')).slots[slot]).toEqual(extra[1]!.slots[slot]);
    delete original.fnLayers!.additionalLayers;
    expect(diffBackups(incoming, original)).toEqual([]);
    extra.push({ ...extra[1]!, layer: 'layer4' });
    const sent = sim.commands.length;
    await expect(restoreBackup(driver, incoming)).rejects.toThrow(/layer4/);
    expect(sim.commands.length).toBe(sent);
    extra[2]!.layer = 'layer2';
    expect(validateBackup(incoming).ok).toBe(false);
  });
});
