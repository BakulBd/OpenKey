import { expect, it, vi } from 'vitest';
import { Evidence, MemoryStateStore, PacketLog, TimeoutError } from '@openkey/core';
import {
  DirectEffect,
  coolerMaster,
  createDefaultRegistry,
  openDriver,
} from '../../packages/protocols/src/index.js';
import type { DirectLightingDriver } from '../../packages/protocols/src/index.js';
import { mapping } from '../../packages/protocols/src/families/cooler-master/boards.js';
import facts from '../../packages/protocols/src/families/cooler-master/boards.json';

const registry = createDefaultRegistry();
const color = { r: 17, g: 34, b: 51 };

function packet(hex: string) {
  const p = new Uint8Array(64);
  p.set(hex.split(' ').map((s) => parseInt(s, 16)));
  return p;
}

const simulator = (...args: ConstructorParameters<typeof coolerMaster.CoolerMasterSimulator>) =>
  new coolerMaster.CoolerMasterSimulator(...args);

async function connect(sim: ReturnType<typeof simulator>) {
  const group = sim.device.group();
  const detection = await registry.detect(group, { level: 'handshake' });
  expect(detection.selected).toMatchObject({
    protocolId: 'cooler-master',
    identification: 'identified',
  });
  expect(sim.device.traffic).toEqual([]);
  const kb = await openDriver(group, detection, {
    registry,
    log: new PacketLog(),
    store: new MemoryStateStore(),
  });
  return kb.driver as DirectLightingDriver;
}

it('maps every listed ANSI and ISO key and identifies all 18 identities silently', async () => {
  expect(facts.boards).toHaveLength(16);
  const ids = new Set<number>();
  for (const board of facts.boards) {
    for (const id of board.productIds) {
      ids.add(Number(id));
      for (const iso of board.iso ? [false, true] : [false]) {
        const fw = board.gen === 2 ? 'V1.01.00' : iso ? '2.4.5' : '1.4.5';
        const driver = await connect(simulator(Number(id), iso ? 'KB EU' : 'KB', fw));
        const layout = driver.getLayout();
        const key = (name: string) => layout.keys.find((k) => k.id === name);
        for (const entry of (board.leds + (iso ? ' ' + board.iso : '')).split(' ')) {
          const [, name, led] = /^(.+)=(\d+)$/.exec(entry)!;
          if (iso && name === '\\') continue;
          expect(key(name!)?.light, board.model + ' ' + entry).toBe(Number(led));
        }
        if (iso) {
          expect(key('\\')).toBeUndefined();
          expect(key('Enter')).toMatchObject({ x: 13.75, y: key('Q')!.y, w: 1.25, h: 2 });
          expect(key('ISO#')).toMatchObject({ usage: 0x32, x: 12.75, y: key('A')!.y });
          expect(key('ISO\\')).toMatchObject({ usage: 0x64, x: 1.25, y: key('Z')!.y });
          expect(key('LShift')!.w).toBe(1.25);
        }
        if (board.size === '60') {
          expect(layout).toMatchObject({ width: 15, height: 5 });
          expect(key('\\')!.light).toBeNull();
          expect(key('Z')).toMatchObject({ x: 2, y: 3 });
          expect(key('Del')).toMatchObject({ x: 14, y: 3 });
          expect(key('Right')).toMatchObject({ x: 14, y: 4 });
        }
        if (['MK750', 'MK850'].includes(board.model)) expect(key('NumLock')!.light).toBeNull();
        await driver.disconnect();
      }
    }
  }
  expect(ids.size).toBe(18);
});

it('keeps ISO keys without a known LED unlit and unassigned', () => {
  const board = facts.boards.find((b) => b.model === 'MasterKeys Pro L RGB')!;
  const { layout } = mapping({ ...board, iso: 'ISO#=68' }, true);
  const key = layout.keys.find((k) => k.id === 'ISO\\');
  expect(key).toMatchObject({ light: null, slot: -1 });
});

it('rejects unlisted identities and mismatched channels', () => {
  const { device, channel } = simulator(0x67);
  const matches = () => coolerMaster.coolerMasterProtocol.match(device.group()).applicable;
  device.identity.vendorId++;
  expect(matches()).toBe(false);
  device.identity.vendorId--;
  device.identity.productId = 0xffff;
  expect(matches()).toBe(false);
  device.identity.productId = 0x67;
  for (const field of ['usagePage', 'usage'] as const) {
    channel[field]++;
    expect(matches()).toBe(false);
    channel[field]--;
  }
  for (const report of [...channel.inputReports, ...channel.outputReports]) {
    report.reportId++;
    expect(matches()).toBe(false);
    report.reportId--;
    report.size--;
    expect(matches()).toBe(false);
    report.size++;
  }
});

it('reads ASCII firmware and sends eight gen 1 packets with = in slot 54', async () => {
  const sim = simulator(0x3b, 'Keyboard', '1.2.3');
  const driver = await connect(sim);
  expect((await driver.getDeviceInfo()).firmware).toMatchObject({
    version: '1.2.3',
    confidence: Evidence.OBSERVED,
  });
  const index = driver.getLayout().keys.find((k) => k.id === '=')!.light!;
  await driver.setPerKeyRgb({ [index]: color });
  const frame = Array.from({ length: 8 }, (_, i) => packet('c0 02 ' + (2 * i).toString(16)));
  frame[3]!.set([17, 34, 51], 22);
  expect(sim.writes).toEqual([packet('01 02'), packet('41 02'), ...frame]);
});

const magic = (p: string) => '56 81 00 00 01 00 00 00 ' + p + ' 00 00 00 bb bb bb bb';
const startup = ['12', '12 20', '12 01', '12 22', '42 00 00 00 01 00 00 01 01', '43 00 00 00 01'];

it.each([
  { model: 'SK622', id: 0x149, init: [...startup, magic('09')] },
  { model: 'CK530', id: 0x9f, init: ['51 00 00 00 05', magic('0a')] },
  { model: 'CK552', id: 0x7f, init: ['41 80', magic('01')] },
  { model: 'MK750', id: 0x67, init: [magic('0a')] },
])('initializes $model and waits for each answer through release', async ({ id, init }) => {
  const sim = simulator(id);
  const transport = sim.device.transportFor(0xff00)!;
  const read = vi.spyOn(transport, 'readInputReport');
  const write = vi.spyOn(transport, 'sendOutputReport');
  const driver = await connect(sim);
  expect((await driver.getDeviceInfo()).firmware).toMatchObject({
    version: 'V1.01.00',
    confidence: Evidence.OBSERVED,
  });
  await driver.setPerKeyRgb({});
  expect(sim.writes.slice(0, -11)).toEqual(['12 20', '41 05', ...init].map(packet));
  const config = await driver.getRgbConfig();
  await driver.setRgbConfig({ ...config, effect: DirectEffect.KEYBOARD });
  expect(sim.writes.at(-1)).toEqual(packet('41 00'));
  await driver.setPerKeyRgb({});
  await driver.disconnect();
  expect(sim.writes.at(-1)).toEqual(packet('41 00'));
  // 50 55 stores the lighting in the keyboard; OpenKey never sends it.
  expect(sim.writes.some((w) => w[0] === 0x50)).toBe(false);
  expect(read).toHaveBeenCalledTimes(sim.writes.length);
  read.mock.calls.forEach(([timeout], i) => {
    expect(timeout).toBe(200);
    const order = read.mock.invocationCallOrder[i]!;
    expect(order).toBeGreaterThan(write.mock.invocationCallOrder[i]!);
    expect(order).toBeLessThan(write.mock.invocationCallOrder[i + 1] ?? Infinity);
  });
});

it('splits CK552 key 1 across the header and first continuation, then applies', async () => {
  const sim = simulator(0x7f);
  const driver = await connect(sim);
  const index = driver.getLayout().keys.find((k) => k.id === '1')!.light!;
  await driver.setPerKeyRgb({ [index]: color });
  const head = packet('56 83 00 00 01 00 00 00 80 01 00 c1 00 00 00 00 ff ff ff ff 00 00 00 00');
  head[63] = 17;
  const rest = Array.from({ length: 9 }, (_, i) => packet('56 83 ' + (i + 1)));
  rest[0]!.set([34, 51], 4);
  expect(sim.writes.slice(4)).toEqual([head, ...rest, packet('51 28 00 00 ff')]);
});

it('lights MK750 edge slots only for solid colour', async () => {
  const sim = simulator(0x67);
  const driver = await connect(sim);
  const config = await driver.getRgbConfig();
  await driver.setRgbConfig({ ...config, effect: DirectEffect.SOLID, color });
  expect([...sim.writes.at(-11)!.slice(27, 30)]).toEqual([17, 34, 51]);
  await driver.setPerKeyRgb({ 1: color });
  expect([...sim.writes.at(-11)!.slice(27, 30)]).toEqual([0, 0, 0]);
});

it('continues after missing firmware and stops immediately on a lost frame reply', async () => {
  const sim = simulator(0x67);
  sim.device.inject({ op: 'input', kind: 'timeout' });
  const driver = await connect(sim);
  expect((await driver.getDeviceInfo()).firmware).toMatchObject({
    version: null,
    source: expect.stringContaining('failed'),
  });
  await driver.setPerKeyRgb({});
  const before = sim.writes.length;
  sim.device.transportFor(0xff00)!.queue.push(new Uint8Array(64));
  sim.device.inject({ op: 'input', kind: 'timeout' });
  await expect(driver.setPerKeyRgb({})).rejects.toBeInstanceOf(TimeoutError);
  expect(sim.writes).toHaveLength(before + 1);
});
