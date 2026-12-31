import { describe, expect, it } from 'vitest';
import { Evidence, PacketLog, ProtocolError } from '@openkey/core';
import { DirectEffect, ProtocolRegistry, connectKeyboard } from '@openkey/protocols';
import {
  NZXT_FUNCTION_MODELS,
  NzxtFunctionSession,
  NzxtFunctionSimulator,
  nzxtFunctionProtocol,
} from '../../packages/protocols/src/families/nzxt-function/index.js';

const registry = new ProtocolRegistry().register(nzxtFunctionProtocol);
const color = { r: 17, g: 34, b: 51 };

async function open(productId = 0x2103) {
  const sim = new NzxtFunctionSimulator(productId);
  const { driver, detection } = await connectKeyboard(sim.device.group(), {
    registry,
    allowExperimental: true,
  });
  expect(detection.selected).toMatchObject({
    protocolId: 'nzxt-function',
    identification: 'identified',
  });
  expect(sim.device.traffic).toEqual([]);
  return { sim, driver };
}

describe('NZXT Function', () => {
  it.each([
    [0x2103, 10, 1, 48, 96, 96],
    [0x2106, 10, 1, 48, 96, 96],
    [0x2104, 8, 1, 48, 96, 96],
    [0x2107, 8, 3, 48, 96, 112],
    [0x2105, 8, 1, 240, 224, 96],
    [0x2108, 8, 1, 240, 224, 96],
  ])('identifies product %i and preserves its masks', async (pid, count, shift, a, b, c) => {
    const { sim, driver } = await open(pid);
    const keys = driver.getLayout().keys;
    expect(keys.filter((k) => k.light !== null).map((k) => k.light)).toEqual(
      [0, 1, 9, 2, 3, 8, 7, 6, 5, 4].slice(0, count),
    );
    if (pid === 0x2104 || pid === 0x2107)
      expect(keys.find((k) => k.id === 'Enter')?.h).toBe(pid === 0x2107 ? 2 : 1);
    const caps = driver.getCapabilities();
    for (const cap of [caps.rgb, caps.perKeyRgb])
      expect(cap).toMatchObject({
        read: 'mirror',
        confidence: Evidence.INFERRED,
        acknowledged: false,
      });
    const solid = { ...(await driver.getRgbConfig()), effect: DirectEffect.SOLID, color };
    await driver.setRgbConfig(solid);
    expect(await driver.getRgbConfig()).toEqual(solid);
    const third = sim.frame[2]!;
    expect([sim.frame[0]![12], third[37], third[41], third[43]]).toEqual([shift, a, b, c]);
    expect([...third.slice(10, 13)]).toEqual([17, 34, 51]);
    await driver.setPerKeyRgb({ 9: color });
    expect(await driver.getPerKeyRgb()).toEqual({ 9: color });
    expect([...sim.frame[3]!.slice(37, 40)]).toEqual([17, 34, 51]);
    expect([...sim.frame[2]!.slice(10, 13)]).toEqual([0, 0, 0]);
    await driver.disconnect();
    expect(sim.device.traffic).toHaveLength(10);
  });

  it('sends two short outputs then four complete payloads in wire order', async () => {
    const { sim, driver } = await open();
    await driver.setPerKeyRgb({ 0: color, 1: color, 2: color, 7: color, 8: color });
    const traffic = sim.device.traffic;
    expect(traffic.every((t) => t.op === 'output' && t.reportId === 0x43)).toBe(true);
    expect(traffic.map((t) => t.data.length)).toEqual([9, 9, 64, 64, 64, 64]);
    expect([...traffic[0]!.data]).toEqual([129, 0, 132, 0, 0, 0, 0, 0, 0]);
    expect([...traffic[1]!.data]).toEqual([129, 0, 134, 0, 0, 0, 0, 0, 0]);
    expect([...sim.frame[0]!]).toEqual([
      189, 3, 16, 1, 1, 0, 3, 0, 3, 0, 3, 0, 1, 0, 3, 0, 0, 0, 0, 0, 0, 0, 17, 34, 51, 1, 6, 0, 12,
      0, 12, 0, 12, 0, 12, 0, 4, 0, 0, 0, 0, 0, 0, 0, 17, 34, 51, 1, 96, 0, 192, 0, 192, 0, 192, 0,
      192, 0, 32, 0, 0, 0, 0, 0,
    ]);
    expect([...sim.frame[1]!.slice(0, 10)]).toEqual([61, 2, 0, 0, 0, 17, 34, 51, 1, 128]);
    expect([...sim.frame[2]!.slice(54, 60)]).toEqual([17, 34, 51, 1, 0, 14]);
    expect([...sim.frame[3]!.slice(15, 20)]).toEqual([17, 34, 51, 1, 24]);
  });

  it('rejects unknown identities and wrong or ambiguous descriptors without I/O', async () => {
    const sim = new NzxtFunctionSimulator();
    const group = sim.device.group();
    const iface = group.interfaces[0]!;
    const matches = () => nzxtFunctionProtocol.match(group).applicable;
    group.identity.productId = 0;
    expect(matches()).toBe(false);
    group.identity.productId = 0x2103;
    iface.interfaceNumber = 0;
    expect(matches()).toBe(false);
    delete iface.interfaceNumber;
    expect(matches()).toBe(true);
    group.interfaces.push(iface);
    expect(matches()).toBe(false);
    group.interfaces.pop();
    const report = iface.collections[0]!.outputReports[0]!;
    report.size = 63;
    expect(matches()).toBe(false);
    report.size = 64;
    report.reportId = 0;
    const probe = await nzxtFunctionProtocol.probe({
      group,
      level: 'handshake',
      log: new PacketLog(),
      open: group.openInterface,
    });
    expect(probe).toMatchObject({ status: 'fail', identified: false });
    expect(sim.device.traffic).toEqual([]);
  });

  it('refuses unknown operations, absent zones, bad colours and release', async () => {
    const { sim, driver } = await open(0x2104);
    const session = new NzxtFunctionSession(() => {
      throw new Error('Unexpected transport access');
    }, NZXT_FUNCTION_MODELS[2]!);
    await expect(session.send('unknown' as 'start')).rejects.toThrow(ProtocolError);
    await expect(driver.setPerKeyRgb({ 4: color })).rejects.toThrow(ProtocolError);
    await expect(driver.setPerKeyRgb({ 1: { ...color, b: 256 } })).rejects.toThrow(ProtocolError);
    const config = await driver.getRgbConfig();
    await expect(
      driver.setRgbConfig({ ...config, effect: DirectEffect.KEYBOARD }),
    ).rejects.toThrow();
    expect(sim.device.traffic).toEqual([]);
  });

  it('keeps the previous mirror when the output times out', async () => {
    const { sim, driver } = await open();
    await driver.setPerKeyRgb({ 1: color });
    sim.device.inject({ kind: 'timeout', op: 'output' });
    await expect(driver.setPerKeyRgb({ 2: color })).rejects.toThrow();
    expect(await driver.getPerKeyRgb()).toEqual({ 1: color });
    expect([...sim.frame[0]!.slice(44, 47)]).toEqual([17, 34, 51]);
  });
});
