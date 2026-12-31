import { describe, expect, it } from 'vitest';
import { MemoryStateStore, PacketLog, ProtocolError } from '@openkey/core';
import type { Macro } from '@openkey/core';
import { MockHidDevice } from '@openkey/hid';
import { ProtocolRegistry, connectKeyboard } from '@openkey/protocols';
import {
  GLORIOUS_MODELS,
  GloriousSession,
  GloriousSimulator,
  gloriousModel,
  gloriousProtocol,
} from '../../packages/protocols/src/families/glorious/index.js';

const registry = new ProtocolRegistry().register(gloriousProtocol);

describe('Glorious CORE', () => {
  it('connects every listed revision without asking for settings', async () => {
    const ids = new Set<string>();
    for (const board of GLORIOUS_MODELS) {
      ids.add(`${board.vendorId}:${board.productId}`);
      const { device } = new GloriousSimulator(board);
      const { driver, detection } = await connectKeyboard(device.group(), { registry });
      expect(detection.selected?.protocolId).toBe('glorious');
      expect((await driver.getDeviceInfo()).model).toBe(board.name);
      const caps = driver.getCapabilities();
      expect(caps.deviceInfo.read).toBe('device');
      expect(caps.rgb.read).toBe('none');
      expect(caps.perKeyRgb.read).toBe('none');
      expect(caps.keymap).toMatchObject({ read: 'mirror', write: true, acknowledged: false });
      const { keys } = driver.getLayout();
      expect(keys.length).toBeGreaterThan(16);
      expect(new Set(keys.map((k) => k.slot)).size).toBe(keys.length);
      for (const key of keys) {
        expect(driver.canAssign({ kind: 'disabled' }, 'base', key.slot)).toBe(!key.fnLocked);
      }
      await driver.disconnect();
      expect(device.traffic).toEqual([]);
    }
    expect(ids.size).toBe(31);
    expect(gloriousModel(0x342d, 0xe3ec)).toBeUndefined();
    expect(gloriousModel(0x3794, 0xb33b)).toBeUndefined();
  });

  it.each([
    { productId: 0xb010, layout: 'ANSI' },
    { productId: 0xb011, layout: 'ISO' },
  ])(
    'connects Eternal 96% $layout with a 63-byte output payload',
    async ({ productId, layout }) => {
      const collection = {
        usagePage: 0xff60,
        usage: 0x61,
        inputReports: [],
        featureReports: [],
        outputReports: [{ reportId: 9, size: 63 }],
      };
      const device = new MockHidDevice({ vendorId: 0x3794, productId, productName: 'Eternal' }, [
        { info: { collections: [collection] }, behavior: {} },
      ]);
      const { driver } = await connectKeyboard(device.group(), { registry });
      expect((await driver.getDeviceInfo()).model).toBe(`Glorious GMMK Eternal 96% ${layout}`);
      await driver.disconnect();
      expect(device.traffic).toEqual([]);
    },
  );

  it.each<[number, number, number, number, number, number]>([
    [0x320f, 0x5044, 0xff01, 1, 7, 63],
    [0x3794, 0xb001, 0xff01, 1, 7, 1023],
    [0x3794, 0xb010, 0xff60, 0x61, 9, 63],
    [0x3794, 0xb011, 0xff60, 0x61, 9, 63],
  ])('checks the settings report for %i/%i', (vid, pid, usagePage, usage, reportId, size) => {
    const group = new GloriousSimulator(gloriousModel(vid, pid), size).device.group();
    const iface = group.interfaces[0]!;
    const c = iface.collections[0]!;
    expect(c).toMatchObject({ usagePage, usage });
    const reports = reportId === 9 ? c.outputReports : c.featureReports;
    expect(reports).toEqual([{ reportId, size }]);
    const matches = () => gloriousProtocol.match(group).applicable;
    expect(matches()).toBe(true);
    reports[0]!.size = size === 63 ? 62 : size + 1;
    expect(matches()).toBe(false);
    if (reportId === 9) {
      reports[0]!.size = 64;
      expect(matches()).toBe(false);
    }
    reports[0]!.size = size;
    reports[0]!.reportId++;
    expect(matches()).toBe(false);
    reports[0]!.reportId = reportId;
    iface.sizesKnown = false;
    expect(matches()).toBe(false);
  });

  it('rejects holes in the HE ranges and other 320F boards', () => {
    for (const productId of [0x5041, 0x5055, 0x505b, 0x5084, 0x50f6]) {
      const group = new GloriousSimulator().device.group();
      group.identity.productId = productId;
      expect(gloriousProtocol.match(group).applicable).toBe(false);
    }
    expect(gloriousModel(0x342d, 0xe3e0)).toBeUndefined();
    expect(gloriousModel(0x3794, 0xb314)).toBeUndefined();
    expect(gloriousModel(0x3794, 0xe3d7)).toBeUndefined();
  });

  it('leaves a shared Numpad ID with an FF1C interface alone', async () => {
    const { device } = new GloriousSimulator(gloriousModel(0x320f, 0x5088));
    const group = device.group();
    group.interfaces.push({
      collections: [
        {
          usagePage: 0xff1c,
          usage: 1,
          inputReports: [],
          outputReports: [{ reportId: 4, size: 63 }],
          featureReports: [],
        },
      ],
    });
    expect(gloriousProtocol.match(group).applicable).toBe(false);
    await expect(connectKeyboard(group, { registry })).rejects.toThrow();
    expect(device.traffic).toEqual([]);
  });

  it('fails a fresh probe if the usage changed or the report is missing', async () => {
    const group = new GloriousSimulator().device.group();
    const c = group.interfaces[0]!.collections[0]!;
    const probe = () =>
      gloriousProtocol.probe({
        group,
        level: 'handshake',
        log: new PacketLog(),
        open: async () => {
          throw new Error('Unexpected probe I/O');
        },
      });
    c.usage = 2;
    expect((await probe()).identified).toBe(false);
    c.usage = 1;
    c.featureReports = [];
    expect((await probe()).status).toBe('fail');
  });

  it('refuses unlisted commands and never sends a default lighting frame', async () => {
    const board = GLORIOUS_MODELS[0]!;
    const { device } = new GloriousSimulator(board);
    const session = new GloriousSession(device.group(), board);
    for (let cmd = 0; cmd < 256; cmd++)
      if (![1, 3, 4, 5, 8].includes(cmd))
        expect(() => session.checkCommand(cmd)).toThrow(ProtocolError);
    const { driver } = await connectKeyboard(device.group(), { registry, allowExperimental: true });
    await expect(driver.getRgbConfig()).rejects.toThrow();
    await expect(driver.setPerKeyRgb({})).rejects.toThrow();
    await driver.disconnect();
    expect(device.traffic).toEqual([]);
  });

  async function open(pid: number, store = new MemoryStateStore(), size?: number) {
    const sim = new GloriousSimulator(
      GLORIOUS_MODELS.find((b) => b.productId === pid)!,
      size,
    );
    const waits: number[] = [];
    const { driver } = await connectKeyboard(sim.device.group(), {
      registry,
      store,
      allowExperimental: true,
      sleep: async (ms) => {
        waits.push(ms);
      },
    });
    return { driver, sim, waits };
  }

  function packet(...bytes: number[]) {
    const frame = new Uint8Array(264);
    frame.set(bytes);
    return frame;
  }

  const macro: Macro = {
    index: 2,
    events: [
      { type: 'key', usage: 4, down: true },
      { type: 'delay', ms: 300 },
      { type: 'key', usage: 4, down: false },
      { type: 'delay', ms: 1 },
    ],
  };

  it('places ISO Enter and draws only the keys the keyboard has', async () => {
    const { driver } = await open(0xe3d3);
    const { keys } = driver.getLayout();
    expect(keys.find((k) => k.slot === 76)).toMatchObject({ x: 13.5, y: 1, w: 1.5, h: 2 });
    expect(keys.find((k) => k.slot === 75)).toMatchObject({ x: 12.75, y: 2, w: 1 });
    expect(Math.max(...keys.map((k) => k.y))).toBe(4);
    const wireless = await open(0xe3cd);
    expect(Math.max(...wireless.driver.getLayout().keys.map((k) => k.y))).toBe(4);
  });

  it('trims only zero padding and rejects a lossy batch before sending', async () => {
    const board = GLORIOUS_MODELS[0]!;
    const sim = new GloriousSimulator(board, 63);
    const session = new GloriousSession(sim.device.group(), board, async () => {});
    await session.open();
    const select = packet(7, 1, 1, 1).slice(0, 64);
    const poll = packet(7, 8, 0, 0, 0, 0, 0, 0, 1, 1);
    const layer = packet(7, 3, 1, 1);
    layer[64] = 1;
    await expect(session.send([select, poll, layer])).rejects.toThrow(ProtocolError);
    expect(sim.device.traffic).toEqual([]);
    await session.send([select, poll]);
    expect(sim.frames).toEqual([select, poll.slice(0, 64)]);
    await session.close();
  });

  it('writes the modes, events, layer and two selections, then remembers them', async () => {
    const store = new MemoryStateStore();
    const { driver, sim, waits } = await open(0x5044, store);
    await driver.setMacros([macro]);
    expect(sim.frames).toHaveLength(0);
    const slots = { 0: { kind: 'macro', index: 2, mode: 'once', repeat: 0 } } as const;
    await driver.setKeymap({ layer: 'fn', slots, provenance: 'mirror' });
    expect(waits).toEqual([150, 150, 150, 550, 550, 550]);
    expect(sim.frames.map((f) => f[1])).toEqual([4, 5, 3, 1, 1, 1]);
    expect(sim.frames[0]).toEqual(packet(7, 4, 1, 2, 0, 0, 0, 0, 0, 1));
    expect(sim.frames[1]).toEqual(packet(7, 5, 3, 0, 0, 0, 0, 0, 129, 44, 4, 0, 1, 4));
    expect(sim.frames[3]).toEqual(packet(7, 1, 1, 2));
    expect(sim.frames[4]).toEqual(sim.frames[3]);
    // Back to layer 1: the keyboard types as before.
    expect(sim.active).toBe('1/1');
    const map = sim.layers.get('1/2')!;
    expect([...map.slice(0, 10)]).toEqual([7, 3, 1, 2, 0, 0, 0, 0, 5, 1]);
    expect([...map.slice(128, 130)]).toEqual([3, 58]);
    await driver.setPollingRate(500);
    expect(sim.frames[6]).toEqual(packet(7, 8, 0, 0, 0, 0, 0, 0, 1, 1));
    expect(sim.device.traffic.map((t) => t.data.length)).toEqual(Array(7).fill(263));
    await driver.disconnect();
    const next = await open(0x5044, store);
    expect((await next.driver.getFnLayer()).slots).toEqual(slots);
    expect(await next.driver.getMacros()).toEqual([macro]);
    expect(await next.driver.getPollingRate()).toBe(500);
    await next.driver.setMacros([{ ...macro, events: macro.events.slice(0, 3) }]);
    expect(next.sim.frames.map((f) => f[1])).toEqual([5]);
  });

  it('refuses a macro mode it cannot store and an empty macro', async () => {
    const { driver, sim } = await open(0x5044);
    await driver.setMacros([macro]);
    const key = (index: number, mode: 'once' | 'repeat' | 'toggle') =>
      ({ kind: 'macro', index, mode, repeat: 3 }) as const;
    expect(driver.getMacroPlayModes()).toEqual(['once', 'toggle']);
    expect(driver.canAssign(key(2, 'toggle'), 'base', 0)).toBe(true);
    for (const bad of [key(2, 'repeat'), key(1, 'once')]) {
      expect(driver.canAssign(bad, 'base', 0)).toBe(false);
      const map = { layer: 'base', slots: { 0: bad }, provenance: 'mirror' } as const;
      await expect(driver.setKeymap(map)).rejects.toThrow(ProtocolError);
    }
    expect(sim.frames).toHaveLength(0);
  });

  it('offers only the polling rate where the report is too short for a layer', async () => {
    const sim = new GloriousSimulator(GLORIOUS_MODELS[0]!, 63);
    const { driver } = await connectKeyboard(sim.device.group(), {
      registry,
      sleep: async () => {},
    });
    const caps = driver.getCapabilities();
    expect([caps.keymap.write, caps.fnLayer.write, caps.macros.write]).toEqual([
      false,
      false,
      false,
    ]);
    expect(driver.getKeyActionKinds()).toEqual([]);
    expect(caps.pollingRate.write).toBe(true);
    await driver.setPollingRate(250);
    expect(sim.frames).toHaveLength(1);
  });

  it('sends factory values too, because the keyboard may have others', async () => {
    const { driver, sim } = await open(0xb010);
    const all = { pollingRateHz: 1000, keyResponseTime: 8, sleepTime: 255 };
    await driver.setSystemSettings(all);
    expect(sim.frames).toHaveLength(3);
    // Now they are known: only the change goes out.
    await driver.setSystemSettings({ ...all, keyResponseTime: 5 });
    expect(sim.frames).toHaveLength(4);
  });

  it('commits macro removal once, on layer 1', async () => {
    const store = new MemoryStateStore();
    const { driver, sim, waits } = await open(0x5044, store);
    await driver.setMacros([macro]);
    const slots = { 0: { kind: 'macro', index: 2, mode: 'once', repeat: 1 } } as const;
    for (const layer of ['base', 'fn'] as const)
      await driver.setKeymap({ layer, slots, provenance: 'mirror' });
    expect(sim.active).toBe('1/1');
    sim.failAt = sim.frames.length + 3;
    await expect(driver.setMacros([])).rejects.toThrow();
    expect(await driver.getMacros()).toEqual([macro]);
    expect((await driver.getKeymap()).slots).toEqual(slots);
    expect((await driver.getFnLayer()).slots).toEqual(slots);
    await driver.disconnect();

    const retry = await open(0x5044, store);
    expect(await retry.driver.getMacros()).toEqual([macro]);
    await retry.driver.setMacros([]);
    expect(retry.sim.frames.map((f) => [...f.slice(1, 4)])).toEqual([
      [3, 1, 1],
      [3, 1, 2],
      [1, 1, 1],
      [1, 1, 1],
    ]);
    expect(retry.waits).toEqual([150, 150, 550, 550]);
    expect(waits.slice(-3)).toEqual([150, 150, 550]);
    expect(await retry.driver.getMacros()).toEqual([]);
    expect((await retry.driver.getKeymap()).slots).toEqual({});
    expect((await retry.driver.getFnLayer()).slots).toEqual({});
  });

  it('enforces macro slot, event, usage and delay limits before saving', async () => {
    const { driver, sim } = await open(0x5044);
    const tap = (usage: number, ms: number): Macro => ({
      index: 9,
      events: [
        { type: 'key', usage, down: true },
        { type: 'delay', ms },
        { type: 'key', usage, down: false },
      ],
    });
    const events = Array.from({ length: 41 }, () => tap(231, 32767).events).flat();
    const full = { index: 9, events };
    await driver.setMacros([full]);
    for (const invalid of [
      { ...full, index: -1 },
      { ...full, index: 10 },
      { index: 0, events: [] },
      { ...full, events: events.concat(macro.events) },
      tap(3, 1),
      tap(232, 1),
      tap(4, 0),
      tap(4, 32768),
    ])
      await expect(driver.setMacros([invalid])).rejects.toThrow();
    await expect(driver.setMacros([macro, macro])).rejects.toThrow();
    expect(await driver.getMacros()).toEqual([full]);
    expect(sim.frames).toEqual([]);
  });

  it('keeps the Numpad factory bytes and rolls back the mirror on a failed commit', async () => {
    const { sim, driver } = await open(0x5088);
    sim.failAt = 2;
    await expect(
      driver.setKeymap({ layer: 'base', slots: { 0: { kind: 'disabled' } }, provenance: 'mirror' }),
    ).rejects.toThrow();
    expect(sim.frames[0]).toEqual(
      packet(
        7,
        3,
        1,
        1,
        0,
        0,
        0,
        0,
        1,
        1,
        1,
        1,
        1,
        1,
        1,
        1,
        1,
        1,
        1,
        3,
        1,
        1,
        1,
        1,
        1,
        0,
        0,
        1,
        0,
        84,
        85,
        86,
        95,
        96,
        97,
        87,
        92,
        93,
        94,
        2,
        89,
        90,
        91,
        88,
        98,
        0,
        0,
        99,
      ),
    );
    expect((await driver.getKeymap()).slots).toEqual({});
    await expect(driver.setMacros([macro])).rejects.toThrow();
  });

  it('protects GMBK layer keys and encodes single modifiers as pair indices', async () => {
    const { sim, driver } = await open(0xb001, undefined, 1023);
    const action = { kind: 'keyboard', usage: 4, modifiers: 4 } as const;
    expect(driver.canAssign({ ...action, modifiers: 5 })).toBe(false);
    await expect(
      driver.setKeymap({ layer: 'fn', slots: { 115: action }, provenance: 'mirror' }),
    ).rejects.toThrow();
    await driver.setKeymap({ layer: 'fn', slots: { 1: action }, provenance: 'mirror' });
    expect(sim.frames.map((f) => f[1])).toEqual([3]);
    expect(sim.device.traffic.map((t) => t.data.length)).toEqual([1023]);
    const pairs = [
      0xffff, 0xe204, 0x013a, 0x013b, 0x013c, 0x013d, 0x013e, 0x013f, 0x0140, 0x0141, 0x0142,
      0x0143, 0x0144, 0x0145, 0x0146, 0x0147, 0x0148, 0x0304, 0x0303, 0x0302, 0xffff, 0x0135,
      0x011e, 0x011f, 0x0120, 0x0121, 0x0122, 0x0123, 0x0124, 0x0125, 0x0126, 0x0127, 0x012d,
      0x012e, 0x012a, 0x0149, 0x014a, 0x014b, 0x0153, 0x0154, 0x0155, 0x0156, 0x012b, 0x0114,
      0x011a, 0x0108, 0x0115, 0x0117, 0x011c, 0x0118, 0x010c, 0x0112, 0x0113, 0x012f, 0x0130,
      0x0131, 0x014c, 0x014d, 0x014e, 0x015f, 0x0160, 0x0161, 0x0157, 0x0139, 0x0104, 0x0116,
      0x0107, 0x0109, 0x010a, 0x010b, 0x010d, 0x010e, 0x010f, 0x0133, 0x0134, 0x0132, 0x0128,
      0xffff, 0xffff, 0xffff, 0x015c, 0x015d, 0x015e, 0xffff, 0x02e1, 0x0164, 0x011d, 0x011b,
      0x0106, 0x0119, 0x0105, 0x0111, 0x0110, 0x0136, 0x0137, 0x0138, 0xffff, 0x02e5, 0xffff,
      0x0152, 0xff5b, 0x0159, 0x015a, 0x015b, 0x0158, 0x02e0, 0x02e3, 0x02e2, 0xffff, 0xffff,
      0x012c, 0xffff, 0xffff, 0xffff, 0xffff, 0x0d02, 0x0d01, 0x0165, 0x02e4, 0x0150, 0x0151,
      0x014f, 0x0162, 0xffff, 0x0163, 0xffff,
    ];
    const frame = sim.frames[0]!;
    const expected = new Uint8Array(1024);
    expected.set([7, 3, 1, 2, ...pairs.flatMap((v) => [v >> 8, v & 255])]);
    expect(frame).toEqual(expected);
    expect([...frame.slice(0, 10)]).toEqual([7, 3, 1, 2, 255, 255, 226, 4, 1, 58]);
    expect([...frame.slice(234, 238)]).toEqual([13, 2, 13, 1]);
  });

  it('orders Eternal additions and restorations together by key name', async () => {
    const { driver, sim, waits } = await open(0xb010);
    const disabled = { kind: 'disabled' } as const;
    const map = { layer: 'base', provenance: 'mirror' } as const;
    await driver.setKeymap({ ...map, slots: { 1: disabled, 14: disabled } });
    await driver.setKeymap({ ...map, slots: { 27: disabled } });
    expect(sim.frames.map((f) => [f[8], f[12]])).toEqual([
      [14, 0],
      [1, 0],
      [14, 53],
      [27, 0],
      [1, 41],
    ]);
    expect(waits).toEqual([40, 40, 40, 40, 40]);
  });

  it('sends Eternal changes only, including ISO defaults and timers', async () => {
    const { sim, driver, waits } = await open(0xb011);
    const map = {
      layer: 'layer2',
      slots: { 105: { kind: 'disabled' } },
      provenance: 'mirror',
    } as const;
    await driver.setKeymap(map);
    await driver.setKeymap(map);
    expect(await driver.getKeymap('layer2')).toEqual(map);
    await driver.setKeymap({ ...map, slots: {} });
    await driver.setPollingRate(125);
    await driver.setKeyResponse(30);
    await driver.setSleepConfig({ sleepTime: 7 });
    expect(await driver.getSystemSettings()).toEqual({
      pollingRateHz: 125,
      keyResponseTime: 30,
      sleepTime: 7,
    });
    expect(waits).toEqual([40, 40, 40, 40, 40]);
    const expected = (sum: number, ...head: number[]) => {
      const frame = packet(9, ...head).slice(0, 64);
      frame[63] = sum;
      return frame;
    };
    expect(sim.frames).toEqual([
      expected(129, 3, 2, 0, 1, 0, 6, 0, 105),
      expected(29, 3, 2, 0, 1, 0, 6, 0, 105, 0, 0, 0, 100),
      expected(214, 4, 23, 0, 1, 0, 1, 3),
      expected(44, 4, 30, 0, 1, 0, 2, 117, 48),
      expected(39, 4, 35, 0, 1, 0, 2, 1, 164),
    ]);
    await expect(driver.setKeyResponse(31)).rejects.toThrow();
    await expect(driver.setSleepConfig({ sleepTime: 4 })).rejects.toThrow();
    await expect(driver.setPollingRate(8000)).rejects.toThrow();
  });

  it('preserves concurrent Eternal timer changes across reconnects', async () => {
    const store = new MemoryStateStore();
    const { driver, sim } = await open(0xb010, store);
    await Promise.all([driver.setKeyResponse(30), driver.setSleepConfig({ sleepTime: 7 })]);
    expect(sim.frames.map((frame) => frame[2])).toEqual([0x1e, 0x23]);
    const settings = { pollingRateHz: 1000, keyResponseTime: 30, sleepTime: 7 };
    expect(await driver.getSystemSettings()).toEqual(settings);
    await driver.disconnect();
    const next = await open(0xb010, store);
    expect(await next.driver.getSystemSettings()).toEqual(settings);
    expect(next.sim.frames).toEqual([]);
    await next.driver.disconnect();
  });

  it('preflights the entire batch and refuses forbidden or malformed packets', async () => {
    for (const board of GLORIOUS_MODELS) {
      const sim = new GloriousSimulator(board);
      const session = new GloriousSession(sim.device.group(), board, async () => {});
      await session.open();
      for (const cmd of [7, 0x11]) await expect(session.send([packet(7, cmd)])).rejects.toThrow();
      if (board.channel === 'eternal') {
        await expect(session.send([packet(9, 4, 23, 0, 1, 0, 1).slice(0, 64)])).rejects.toThrow();
      } else {
        const good = packet(7, 3, 1, 1).slice(0, board.vendorId === 0x3794 ? 256 : 264);
        await expect(session.send([good, good.slice(0, -1)])).rejects.toThrow();
      }
      expect(sim.device.traffic).toEqual([]);
      await session.close();
    }
  });
});
