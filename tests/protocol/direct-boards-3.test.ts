import { afterEach, expect, it, vi } from 'vitest';
import { MemoryStateStore, PacketLog, SafetyLevel } from '@openkey/core';
import type { RgbConfig } from '@openkey/core';
import { DirectEffect, ProtocolRegistry, openDriver } from '@openkey/protocols';
import type { DirectLightingDriver } from '@openkey/protocols';
import type { DirectSimulator } from '../../packages/protocols/src/families/oem-direct/simulator.js';
import * as steel from '../../packages/protocols/src/families/oem-direct/steelseries-zones.js';
import * as hx from '../../packages/protocols/src/families/oem-direct/hyperx-elite-rgb.js';
import * as msi from '../../packages/protocols/src/families/oem-direct/msi-gk30.js';
import * as corsair from '../../packages/protocols/src/families/oem-direct/corsair-k55-xt.js';
import * as aoc from '../../packages/protocols/src/families/oem-direct/aoc-gk500.js';
import * as cougar from '../../packages/protocols/src/families/oem-direct/cougar-700k.js';

const registry = new ProtocolRegistry()
  .register(steel.steelseriesApex3Protocol)
  .register(steel.steelseriesApex3TklProtocol)
  .register(steel.steelseriesApexOgProtocol)
  .register(steel.steelseriesM750Protocol)
  .register(hx.hyperxEliteRgbProtocol)
  .register(msi.msiGk30Protocol)
  .register(corsair.corsairK55XtProtocol)
  .register(aoc.aocGk500Protocol)
  .register(cougar.cougar700kProtocol);

const apex = steel.steelseriesZonesSimulator;
const color = { r: 8, g: 16, b: 24 };
const drivers: DirectLightingDriver[] = [];
afterEach(async () => {
  for (const driver of drivers.splice(0)) await driver.disconnect();
  vi.useRealTimers();
});

async function connect(sim: DirectSimulator) {
  const group = sim.device.group();
  const detection = await registry.detect(group, { level: 'handshake' });
  const delays: number[] = [];
  const kb = await openDriver(group, detection, {
    registry,
    log: new PacketLog(),
    store: new MemoryStateStore(),
    sleep: async (ms) => {
      delays.push(ms);
    },
  });
  const driver = kb.driver as DirectLightingDriver;
  drivers.push(driver);
  const set = async (name: string, opts: Partial<RgbConfig> = {}) => {
    const effect = driver.getRgbEffects().effects.find((e) => e.name === name)!.id;
    await driver.setRgbConfig({
      effect,
      color,
      colorful: false,
      direction: 'left',
      speed: 3,
      brightness: 2,
      ...opts,
    });
  };
  const data = () => sim.reports.map((r) => r.data);
  return { driver, set, data, delays, reports: sim.reports };
}

function packet(size: number, ...bytes: number[]) {
  const p = new Uint8Array(size);
  p.set(bytes);
  return p;
}

it('matches only listed identities without writing and offers release only on K55', async () => {
  for (const [sim, id] of [
    [apex(), 'steelseries-apex3'],
    [apex(0x1622), 'steelseries-apex3-tkl'],
    [apex(0x0616), 'steelseries-m750'],
    [apex(0x1202), 'steelseries-apex-og'],
    [apex(0x1206), 'steelseries-apex-og'],
    [hx.hyperxEliteRgbSimulator(), 'hyperx-elite-rgb'],
    [msi.msiGk30Simulator(), 'msi-gk30'],
    [corsair.corsairK55XtSimulator(), 'corsair-k55-xt'],
    [aoc.aocGk500Simulator(), 'aoc-gk500'],
    [aoc.aocGk500Simulator(0x1229), 'aoc-gk500'],
    [cougar.cougar700kSimulator(), 'cougar-700k'],
  ] as const) {
    const group = sim.device.group();
    const result = await registry.detect(group, { level: 'handshake' });
    expect(result.selected?.protocolId).toBe(id);
    expect(sim.device.traffic).toHaveLength(0);
    const wrong = { ...group, identity: { ...group.identity, productId: 0xffff } };
    expect(registry.get(id)!.match(wrong).applicable).toBe(false);
    const { driver } = await connect(sim);
    const release = driver.getRgbEffects().effects.some((e) => e.id === DirectEffect.KEYBOARD);
    expect(release).toBe(id === 'corsair-k55-xt');
    expect(sim.reports).toEqual([]);
  }
});

it('reports volatile direct colours only on the full-size Apex 3', async () => {
  const { driver } = await connect(apex());
  const { rgb, perKeyRgb } = driver.getCapabilities();
  expect(rgb.safety).toBe(SafetyLevel.SAFE_VOLATILE);
  expect(rgb.note).not.toContain('Built-in effects');
  expect(perKeyRgb.note).toBe(rgb.note);
  const tkl = await connect(apex(0x1622));
  expect(tkl.driver.getCapabilities().rgb.safety).toBe(SafetyLevel.SAFE_PERSISTENT);
});

it('keeps custom brightness when editing colours on hardware brightness boards', async () => {
  for (const [sim, report, offset] of [
    [apex(), 0, 2],
    [apex(0x1622), 1, 1],
    [msi.msiGk30Simulator(), 0, 5],
  ] as const) {
    const { driver, set, reports } = await connect(sim);
    await set('Custom colours', { brightness: 1 });
    reports.length = 0;
    await driver.setPerKeyRgb({ 0: color });
    expect(reports[report]!.data[offset]).toBe(1);
    expect((await driver.getRgbConfig()).brightness).toBe(1);
  }
});

it('orders brightness, colours and Rainbow Wave for the two Apex 3 variants', async () => {
  const full = await connect(apex());
  await full.set('Solid colour', { brightness: 37 });
  expect(full.data()).toEqual([
    packet(32, 10, 0, 37),
    packet(32, 11, 0, ...Array(10).fill([8, 16, 24]).flat()),
  ]);
  const tkl = await connect(apex(0x1622));
  await tkl.driver.setPerKeyRgb({ 0: color });
  await tkl.set('Rainbow Wave');
  expect(tkl.data()).toEqual([
    packet(64, 33, 255, 8, 16, 24),
    packet(64, 35, 16),
    packet(64, 34, 255),
    packet(64, 35, 2),
  ]);
  const og = await connect(apex(0x1206));
  await og.driver.setPerKeyRgb({ 4: color });
  expect(og.data()).toEqual([
    packet(32, 7, 0, 0, 0, 0, 8, 0, 0, 0, 8, 0, 0, 0, 8, 0, 0, 0, 8, 8, 16, 24, 8),
  ]);
});

it('initializes M750 and fills only unused positions with orange', async () => {
  const { driver, data } = await connect(apex(0x0616));
  expect(driver.getLayout().keys.find((k) => k.id === 'KP0')?.light).toBe(19);
  await driver.setPerKeyRgb({ 19: color });
  const p = packet(512, 0, 0, 1, 142, 1, 3, 6, 22);
  for (const j of [
    3, 5, 6, 7, 8, 13, 14, 18, 20, 33, 35, 36, 37, 39, 56, 58, 59, 60, 61, 65, 79, 101, 115, 120,
    128, 129, 130, 131,
  ])
    p.set([255, 50, 0], 8 + j * 3);
  p.set([8, 16, 24], 65);
  expect(data()).toEqual([
    packet(512, 0, 0, 0, 1, 0, 133),
    packet(512, 0, 0, 0, 3, 1, 0, 255),
    packet(512, 0, 0, 0, 1, 0, 133, 255),
    p,
  ]);
});

it('packs MSI pairs, random breathing and rightward meteor', async () => {
  const { driver, set, data, delays } = await connect(msi.msiGk30Simulator());
  const palette = driver.getRgbEffects().palette!;
  expect(palette).toHaveLength(7);
  await driver.setPerKeyRgb({
    0: palette[1]!,
    1: palette[2]!,
    2: palette[3]!,
    3: color,
    4: palette[6]!,
  });
  await set('Breathing', { colorful: true });
  await set('Meteor', { direction: 'right' });
  expect(data()).toEqual([
    packet(7, 255, 112, 0x12, 0x34, 0x60, 3),
    packet(7, 255, 32, 0, 0, 3, 2),
    packet(7, 255, 64, 0, 1, 3, 2),
  ]);
  expect(delays).toEqual([10, 10, 10]);
});

it('checks AOC transactions, checksum including report ID and inverted speed', async () => {
  const { driver, set, reports, data, delays } = await connect(aoc.aocGk500Simulator());
  await driver.setPerKeyRgb({ 0: color, 16: color });
  await set('Radar', { colorful: true });
  const begin = packet(63, 33);
  const end = packet(63, 34);
  const direct = packet(116, 1, 0, 0, 0, 0, 9);
  direct.set([8, 16, 24, 0, 0, 0, 3], 87);
  direct.set([0xef, 0x4a], 114);
  const planes = packet(360, 8);
  planes[120] = 16;
  planes[240] = 24;
  const radar = packet(116, 1, 0, 0, 0, 0, 5);
  radar.set([8, 16, 24, 1, 1, 1, 2], 51);
  radar.set([0xed, 0x4a], 114);
  expect(data()).toEqual([begin, direct, end, begin, planes, end, begin, radar, end]);
  expect(reports.map((r) => r.id)).toEqual([9, 20, 9, 9, 32, 9, 9, 20, 9]);
  expect(delays).toEqual([5, 5, 10, 5, 5, 5, 5, 5, 10]);
});

it('configures AOC Direct only on entry or brightness changes', async () => {
  const { driver, set, reports } = await connect(aoc.aocGk500Simulator());
  await driver.setPerKeyRgb({ 0: color });
  reports.length = 0;
  await driver.setPerKeyRgb({ 1: color });
  expect(reports.map((r) => r.id)).toEqual([9, 32, 9]);
  reports.length = 0;
  await set('Custom colours', { brightness: 2 });
  expect(reports.map((r) => r.id)).toEqual([9, 20, 9, 9, 32, 9]);
  expect(reports[1]!.data[93]).toBe(2);
  reports.length = 0;
  await driver.setPerKeyRgb({ 0: color });
  expect(reports.map((r) => r.id)).toEqual([9, 32, 9]);
  expect((await driver.getRgbConfig()).brightness).toBe(2);
  await set('Radar', { brightness: 2 });
  reports.length = 0;
  await driver.setPerKeyRgb({ 0: color });
  expect(reports.map((r) => r.id)).toEqual([9, 20, 9, 9, 32, 9]);
  expect(reports[1]!.data[5]).toBe(9);
});

it('streams HyperX planes and zero-filled media data until Breathing takes over', async () => {
  vi.useFakeTimers();
  const { driver, set, data, delays } = await connect(hx.hyperxEliteRgbSimulator());
  await driver.setPerKeyRgb({ 7: color, 167: color });
  const ext = packet(263, 22, 4, 160);
  ext[145] = 8;
  ext[129] = 16;
  ext[113] = 24;
  const frame = [8, 16, 24].map((v, i) => packet(263, 22, i + 1, 160, 0, 0, 0, 0, v));
  expect(data().slice(1)).toEqual([...frame, ext]);
  expect(delays).toEqual([100, 5, 5, 5]);
  await vi.advanceTimersByTimeAsync(50);
  expect(data().slice(5)).toEqual([...frame, ext]);
  await set('Breathing', { color2: { r: 1, g: 2, b: 3 } });
  const effect = packet(263, 2, 1);
  effect.set([1, 2], 8);
  effect.fill(255, 26, 34);
  effect.set([8, 1], 41);
  effect.set([16, 2], 65);
  effect.set([24, 3], 89);
  effect.set([9, 9, 5, 5, 6, 5, 3, 9], 106);
  effect.fill(1, 114, 122);
  await vi.advanceTimersByTimeAsync(100);
  expect(data().slice(9)).toEqual([effect]);
  await set('Breathing', { color2: { ...color } });
  const single = effect.slice();
  single.fill(0, 40, 91);
  single[40] = 8;
  single[64] = 16;
  single[88] = 24;
  single.fill(0, 114, 122);
  expect(data().slice(10)).toEqual([single]);
});

it('splits the Corsair bank, refreshes it and programs Color Wave in hardware', async () => {
  vi.useFakeTimers();
  const { driver, set, data, reports } = await connect(corsair.corsairK55XtSimulator());
  await driver.setPerKeyRgb({ 0: color, 132: color });
  const p = (...bytes: number[]) => packet(64, 8, ...bytes);
  const acquire = [p(1, 3, 0, 2), p(2, 95), p(13, 0, 1)];
  const frame = [p(6, 0, 155, 1), ...Array.from({ length: 6 }, () => p(7))];
  frame[0]![11] = 8;
  frame[2]![21] = 8;
  frame[2]![26] = 16;
  frame[4]![36] = 16;
  frame[4]![41] = 24;
  frame[6]![51] = 24;
  expect(data()).toEqual([...acquire, ...frame]);
  await vi.advanceTimersByTimeAsync(45000);
  expect(data().slice(10)).toEqual(frame);
  reports.length = 0;
  await set('Color Wave', { color2: { r: 1, g: 2, b: 3 } });
  expect(data().slice(0, 5)).toEqual([...acquire, p(13, 1, 97, 109), p(9, 1)]);
  const filler = [
    112, 110, 78, 77, 76, 101, 111, 44, 75, 74, 73, 72, 71, 70, 69, 5, 25, 6, 27, 29, 100, 106, 52,
    107, 108, 105, 56, 55, 54, 16, 17, 22, 4, 57, 47, 19, 18, 12, 24, 51, 15, 14, 13, 11, 10, 9, 7,
    39, 122, 38, 37, 36, 35, 34, 33, 32, 28, 23, 21, 8, 26, 20, 43, 45, 63, 62, 61, 60, 59, 58, 41,
    31, 30, 53, 68, 67, 66, 65, 64, 98, 0, 91, 90, 89, 94, 93, 92, 136, 135, 134, 133, 132, 131, 99,
    83, 79, 97, 96, 95, 88, 87, 86, 85, 84, 42, 46, 40, 50, 48, 81, 80, 82, 109,
  ];
  expect(data().slice(5, 7)).toEqual([
    p(
      6,
      1,
      128,
      0,
      0,
      0,
      255,
      123,
      1,
      3,
      5,
      0,
      2,
      255,
      24,
      16,
      8,
      255,
      3,
      2,
      1,
      ...filler.slice(0, 42),
    ),
    p(7, 1, ...filler.slice(42, 103)),
  ]);
  expect(data().slice(7)).toEqual([
    p(7, 1, 84, 42, 46, 40, 50, 48, 81, 80, 82, 109),
    p(5, 1, 1),
    p(1, 3, 0, 1),
  ]);
});

it('sends nine Cougar reports then a five-stop wave without saving', async () => {
  const { driver, set, data, delays } = await connect(cougar.cougar700kSimulator());
  await driver.setPerKeyRgb({ 0: color, 151: color });
  expect(data()).toHaveLength(9);
  expect(delays).toEqual(Array(9).fill(1));
  const rows = [
    [0, 9, 18, 27, 36, 45, 54, 63, 72, 81, 90, 99, 108, 117],
    [126, 15, 135, 140, 141, 142, 1, 10, 19, 28, 37, 46, 55, 64],
    [73, 82, 91, 100, 109, 127, 128, 24, 33, 42, 51, 60, 69, 2],
    [11, 20, 29, 38, 47, 56, 65, 74, 83, 92, 101, 110, 119, 129],
    [78, 87, 96, 105, 16, 25, 3, 12, 21, 30, 39, 48, 57, 66],
    [75, 84, 93, 102, 120, 34, 43, 52, 4, 22, 31, 40, 49, 58],
    [67, 76, 85, 94, 103, 121, 130, 70, 79, 88, 106, 5, 14, 23],
    [50, 86, 95, 104, 113, 122, 131, 132, 133, 97, 147, 148, 149, 150],
    [151],
  ];
  const expected = rows.map((row, i) => {
    const flag = i === 0 ? 1 : i === 8 ? 3 : 2;
    const records = row.flatMap((id) => (id === 0 || id === 151 ? [id, 8, 16, 24] : [id, 0, 0, 0]));
    return packet(64, 20, 44, 11, 0, 255, 100, 0, flag, ...records);
  });
  expect(data()).toEqual(expected);
  await set('Wave', { speed: 10 });
  expect(data().slice(9)).toEqual([
    packet(
      64,
      20,
      44,
      4,
      0,
      1,
      2,
      0,
      4,
      2,
      5,
      20,
      8,
      16,
      24,
      40,
      4,
      8,
      12,
      60,
      1,
      2,
      3,
      80,
      4,
      8,
      12,
      100,
      8,
      16,
      24,
    ),
  ]);
});
