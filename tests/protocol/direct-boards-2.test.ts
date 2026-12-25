import { expect, it } from 'vitest';
import { MemoryStateStore, PacketLog, ProtocolError, TimeoutError } from '@openkey/core';
import type { MockHidDevice } from '@openkey/hid';
import { ProtocolRegistry, openDriver } from '@openkey/protocols';
import type { DirectLightingDriver } from '@openkey/protocols';
import {
  CoolerMasterSimulator,
  coolerMasterProtocol,
  coolerMasterV3Protocol,
  createCoolerMasterV3Simulator,
} from '../../packages/protocols/src/families/cooler-master/index.js';
import {
  createDasKeyboardSimulator,
  dasKeyboardProtocol,
} from '../../packages/protocols/src/families/oem-direct/das-keyboard.js';
import {
  createKeyroxSimulator,
  redSquareKeyroxProtocol,
} from '../../packages/protocols/src/families/oem-direct/red-square.js';

const registry = new ProtocolRegistry()
  .register(coolerMasterProtocol)
  .register(coolerMasterV3Protocol)
  .register(dasKeyboardProtocol)
  .register(redSquareKeyroxProtocol);
const color = { r: 1, g: 2, b: 3 };
const config = { color, colorful: false, speed: 5, brightness: 99, direction: 'down' as const };

async function connect(device: MockHidDevice, delays: number[] = []) {
  const group = device.group();
  const detection = await registry.detect(group, { level: 'handshake' });
  expect(device.traffic).toEqual([]);
  const kb = await openDriver(group, detection, {
    registry,
    log: new PacketLog(),
    store: new MemoryStateStore(),
    sleep: async (ms) => {
      delays.push(ms);
    },
  });
  return kb.driver as DirectLightingDriver;
}

function packet(length: number, ...bytes: number[]) {
  const data = new Uint8Array(length);
  data.set(bytes);
  return data;
}

it('detects only listed identities without traffic', async () => {
  const v3 = [0x16f, 0x1c3, 0x16d, 0x183, 0x1ee, 0x1f2, 0x14f];
  for (const [make, ids, protocol] of [
    [createCoolerMasterV3Simulator, v3, 'cooler-master-v3'],
    [createDasKeyboardSimulator, [0x2037, 0x2020, 0x209a], 'das-keyboard-rgb'],
    [createKeyroxSimulator, [0x1511, 0x2511], 'red-square-keyrox'],
  ] as const) {
    for (const pid of [...ids, 0xffff]) {
      const { device } = make(pid);
      const result = await registry.detect(device.group(), { level: 'handshake' });
      expect(result.selected?.protocolId).toBe(pid === 0xffff ? undefined : protocol);
      expect(device.traffic).toEqual([]);
    }
  }
});

it('uses the brightest channel for white frames and reverses descending speeds', async () => {
  const sim = new CoolerMasterSimulator(0x47);
  const driver = await connect(sim.device);
  await driver.setPerKeyRgb({ 0: color });
  expect(sim.writes[2]).toEqual(packet(64, 0xc0, 2, 0, 0, 3, 3, 3));
  await driver.setRgbConfig({ ...config, effect: 101, speed: 100 });
  const record = packet(64, 0x51, 0x2c, 0, 0, 1, 0x27, 0, 255, 255, 255, 3, 3, 3);
  record.fill(255, 16);
  expect(sim.writes.slice(-3)).toEqual([packet(64, 65, 1), packet(64, 81, 40, 0, 0, 1), record]);
  await driver.disconnect();
});

it.each([
  [0x16f, 64, 5, 62, 3],
  [0x1c3, 32, 15, 20, 20],
] as const)(
  'streams all custom bytes including the wheel LED on %i',
  async (pid, size, count, capacity, delay) => {
    const { device } = createCoolerMasterV3Simulator(pid);
    const delays: number[] = [];
    const driver = await connect(device, delays);
    const key = (id: string) => driver.getLayout().keys.find((k) => k.id === id);
    expect(key('Wheel')).toMatchObject({ y: 0, light: 14 });
    expect(key('Del')).toMatchObject({ y: 1, light: 29 });
    expect(key('PgUp')).toMatchObject({ y: 2, light: 43 });
    expect(key('Home')).toBeUndefined();
    await driver.setPerKeyRgb({ 14: color, 70: color });
    const writes = device.traffic.map((t) => t.data);
    expect(writes).toHaveLength(count + 3);
    expect(writes[0]).toEqual(packet(size, 2, 129, 36, 3, 1));
    expect(writes[1]).toEqual(packet(size, 1, 129, 200, 0, 1, 0, 4));
    expect(writes[2]).toEqual(packet(size, 1, 129, 40, 0, 10, 0, 255, 255, 2, 0, 0, 0, 0, 0, 0, 6));
    const stream = packet(288, 0, 0, 28, 1);
    for (let i = 7; i < 288; i += 4) stream[i] = 255;
    stream.set([1, 2, 3], 60);
    stream.set([1, 2, 3], 284);
    for (let i = 0; i < count; i++) {
      const chunk = stream.slice(i * capacity, (i + 1) * capacity);
      expect(writes[i + 3]).toEqual(packet(size, 10, i || 128 + count, ...chunk));
    }
    expect(delays).toEqual(Array(count + 3).fill(delay));
    await driver.disconnect();
  },
);

it.each([
  [0x16d, 0x25a, 0x1ce, 6, 10],
  [0x14f, 0x1b2, 0x1a0, 14, 9],
] as const)(
  'ignores stray replies and writes only profile two Snowing registers on %i',
  async (pid, selector, address, mode, length) => {
    const { device } = createCoolerMasterV3Simulator(pid, 2);
    const { behavior } = device.specs[0]!;
    const respond = behavior.onOutput!;
    behavior.onOutput = (id, data, ctx) => {
      if (data[0] === 2) ctx.emitInput(packet(64, 2, 129, 0, 0, 1, 0, 1));
      return respond(id, data, ctx);
    };
    const driver = await connect(device);
    await driver.setRgbConfig({ ...config, effect: 106, color2: { r: 4, g: 5, b: 6 } });
    behavior.onOutput = respond;
    const record = [99, 99, 68, 1, 2, 3, 4, 5, 6, length === 10 ? 7 : 0];
    expect(device.traffic.map((t) => t.data)).toEqual([
      packet(64, 2, 129, ...(pid === 0x14f ? [68, 2] : [36, 3]), 1),
      packet(64, 1, 129, selector & 255, selector >> 8, 1, 0, mode),
      packet(64, 1, 129, address & 255, address >> 8, length, 0, ...record),
    ]);
    device.inject({ kind: 'timeout', op: 'input' });
    await expect(driver.setRgbConfig({ ...config, effect: 100 })).rejects.toThrow(TimeoutError);
    expect(device.traffic).toHaveLength(4);
    await driver.disconnect();
  },
);

it.each([false, true])('checks Das framing (traditional %s)', async (legacy) => {
  const { device } = createDasKeyboardSimulator(0x2037, legacy, legacy, legacy);
  const driver = await connect(device);
  const light = (id: string) => driver.getLayout().keys.find((k) => k.id === id)?.light;
  expect(light(legacy ? 'ISO\\' : '\\')).toBe(7);
  expect(light('ISO#')).toBe(legacy ? 81 : undefined);
  const writes = () => device.traffic.filter((t) => t.op === 'feature-set').map((t) => t.data);
  expect(writes()[0]).toEqual(packet(4, 234, 2, 176, 88));
  if (legacy) expect(writes()[1]).toEqual(packet(7, 234, 2, 176, 88));
  const start = writes().length;
  await driver.setRgbConfig({ ...config, effect: 100 });
  const frame = writes().slice(start);
  expect(frame).toHaveLength(legacy ? 263 : 132);
  if (legacy) {
    expect(frame.slice(0, 2)).toEqual([packet(7, 234, 8, 120, 8, 0, 31, 1), packet(7, 2, 3, 0x8d)]);
    expect(frame.slice(-3)).toEqual([
      packet(7, 234, 6, 120, 6, 1, 2, 3),
      packet(7, 0x92),
      packet(7, 234, 3, 120, 10, 155),
    ]);
  } else {
    expect(frame[0]).toEqual(packet(10, 234, 8, 120, 8, 0, 31, 1, 2, 3, 0x8d));
    expect(frame.slice(-2)).toEqual([
      packet(8, 234, 6, 120, 6, 1, 2, 3, 0x92),
      packet(5, 234, 3, 120, 10, 155),
    ]);
  }
  expect(device.traffic.at(-1)).toMatchObject({
    op: 'feature-get',
    reportId: 1,
    data: legacy ? packet(8, 1, 234, 3, 120, 10, 155) : packet(7, 234, 3, 120, 10, 155),
  });
  device.inject({ kind: 'corrupt', op: 'feature-get', mutate: () => packet(7, 234, 3, 120, 10) });
  await expect(driver.setPerKeyRgb({})).rejects.toThrow(ProtocolError);
  device.inject({ kind: 'corrupt', op: 'feature-get', mutate: () => new Uint8Array() });
  await expect(driver.setPerKeyRgb({})).rejects.toThrow(TimeoutError);
  await driver.disconnect();
});

it('keeps a Das checksum of 01 at the start of an unprefixed block', async () => {
  const { device } = createDasKeyboardSimulator();
  const driver = await connect(device);
  const blocks = [packet(8, 0xea, 7, 0x78, 10, 0x9e), packet(8, 1)];
  device.specs[0]!.behavior.onFeatureGet = () => blocks.shift() ?? new Uint8Array();
  await driver.setPerKeyRgb({ 0: color });
  expect(blocks).toHaveLength(0);
  await driver.disconnect();
});

it('encodes Keyrox flags and leaves holes dark in the full feature report', async () => {
  const { device } = createKeyroxSimulator();
  const driver = await connect(device);
  const cases = [
    [0, 0x34],
    [5, 0xb4],
    [2, 0x84],
  ] as const;
  for (const [mode, flags] of cases) {
    await driver.setRgbConfig({ ...config, effect: 100 + mode, colorful: true });
    expect(device.traffic.slice(-2).map((t) => t.data)).toEqual([
      packet(520, 0, 0, 0, 0, 1, 0, 4, 0, mode),
      packet(520, 0, 0, 0, 0, 9, 0, 5, mode, 99, 255, flags, 255),
    ]);
  }
  const light = (id: string) => driver.getLayout().keys.find((k) => k.id === id)!.light!;
  await driver.setPerKeyRgb({ [light('Enter')]: color, [light('LShift')]: { r: 4, g: 5, b: 6 } });
  expect(device.traffic.at(-2)?.data).toEqual(packet(520, 0, 0, 0, 0, 1, 0, 4, 0, 12));
  const frame = device.traffic.at(-1)!.data;
  expect(frame).toHaveLength(520);
  expect([...frame.slice(0, 8)]).toEqual([0, 0, 0, 0, 176, 1, 7, 0]);
  expect([...frame.slice(208, 212)]).toEqual([1, 2, 3, 255]);
  expect([...frame.slice(308, 316)]).toEqual([4, 5, 6, 255, 0, 0, 0, 0]);
  expect(frame.slice(436)).toEqual(new Uint8Array(84));
  expect(device.traffic.every((t) => t.reportId === 0 && t.op === 'feature-set')).toBe(true);
  await driver.disconnect();
});
