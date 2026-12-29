import { describe, expect, it } from 'vitest';
import { Evidence, ReadbackMismatchError, SafetyLevel, travelScale } from '@openkey/core';
import { MockHidDevice } from '@openkey/hid';
import { connectKeyboard, ProtocolRegistry } from '@openkey/protocols';
import {
  allowedApexReport,
  steelSeriesProtocol,
} from '../../packages/protocols/src/families/oem-direct/index.js';
import type { SteelSeriesApexDriver } from '../../packages/protocols/src/families/oem-direct/index.js';

function fixture(pid = 0x161e, size = 512) {
  const mini = size === 512;
  const image = new Uint8Array(mini ? 11500 : 12500);
  if (mini) {
    const ids = [
      41, 30, 31, 32, 33, 34, 35, 36, 37, 38, 39, 45, 46, 137, 43, 20, 26, 8, 21, 23, 28, 24, 12,
      18, 19, 47, 48, 49, 57, 4, 22, 7, 9, 10, 11, 13, 14, 15, 51, 52, 50, 40, 225, 100, 29, 27, 6,
      25, 5, 17, 16, 54, 55, 56, 135, 229, 224, 227, 226, 139, 44, 138, 136, 230, 231, 240, 73, 42,
    ];
    ids.forEach((id, i) => (image[83 + i * 5] = id));
    image.fill(209, 786, 854);
    image.fill(2, 1136, 1204);
  } else {
    image[1080] = 8;
    image.fill(57, 1084, 1152);
    image.fill(52, 1154, 1222);
  }
  image[5000] = 123;
  function seal(data: Uint8Array = image) {
    const end = mini ? 11298 : 12320;
    let crc = 0xffffffff;
    for (let i = mini ? 2 : 0; i < end; i++) {
      const byte = data[i + 3 - 2 * ((i - (mini ? 2 : 0)) % 4)]!;
      crc ^= byte << 24;
      for (let j = 0; j < 8; j++) crc = (crc << 1) ^ ((crc >>> 31) * 0x04c11db7);
    }
    new DataView(data.buffer, data.byteOffset).setUint32(end, crc, true);
  }
  seal();

  const state = {
    silent: false,
    echo: 0x90,
    short: false,
    tap: false,
    starts: 0,
    failures: 0,
    corrupt: false,
    liveFailure: false,
    flicker: false,
    lateFirmware: false,
    eraseSilent: false,
  };
  let reads = 0;
  const outputs: Uint8Array[] = [];
  const frames: Uint8Array[] = [];
  let last = new Uint8Array(size);
  const device = new MockHidDevice({ vendorId: 0x1038, productId: pid, productName: 'Apex' }, [
    {
      info: {
        collections: [
          {
            usagePage: 0xffc0,
            usage: 1,
            inputReports: [{ reportId: 0, size: 64 }],
            outputReports: [{ reportId: 0, size: 64 }],
            featureReports: [{ reportId: 0, size }],
          },
        ],
      },
      behavior: {
        onOutput(_id, p, ctx) {
          outputs.push(p.slice());
          if (mini && [2, 0xb1, 0xb2, 0x34].includes(p[0]!)) {
            if (p[0] === 2) {
              state.starts++;
              image.fill(0xff);
            }
            if (p[0] === 0x34 && state.corrupt) {
              state.corrupt = false;
              image[11499] = 1;
            }
            if (state.lateFirmware)
              ctx.emitInput(Uint8Array.from({ length: 64 }, (_, i) => (i ? 0 : 0x90)));
            if (p[0] !== 2 || !state.eraseSilent) ctx.emitInput(p.slice());
          } else if (p[0] === 0x38 && p[1] === 0x66) state.tap = p[2] === 1;
          else if (p[0] === 0x90 && !state.silent) {
            const reply = new Uint8Array(64);
            reply[0] = state.echo;
            reply.set(new TextEncoder().encode('1.19.7'), 2);
            ctx.emitInput(reply);
          } else if (!state.silent) throw new Error('Unexpected output');
        },
        onFeatureSet(_id, p) {
          frames.push(p);
          if (p[0] === 3) {
            const pos = p[5]! + 256 * p[6]!;
            if (pos === 500 && state.failures > 0) {
              state.failures--;
              throw new Error('Chunk failed');
            }
            image.set(p.subarray(7, 507), pos);
          }
          if (p[0] === 0x38 && state.liveFailure) throw new Error('Live send failed');
          last = p.slice();
        },
        onFeatureGet() {
          if (state.short) return new Uint8Array(1);
          if (last[0] !== 0x83) return last;
          const pos = last[5]! + last[6]! * 256;
          const reply = new Uint8Array(size);
          if (!mini) reply.set([0x83, pos === 12000 ? 255 : 0]);
          reply.set(image.subarray(pos, pos + 500), mini ? 0 : 2);
          // Byte 11,400 is outside the checksum.
          if (state.flicker && pos === 11000) reply[400] = ++reads;
          return reply;
        },
      },
    },
  ]);
  const open = async (allowExperimental = true) => {
    const result = await connectKeyboard(device.group(), {
      registry: new ProtocolRegistry().register(steelSeriesProtocol),
      level: 'handshake',
      allowExperimental,
      sleep: async () => {},
    });
    return result.driver as SteelSeriesApexDriver;
  };
  return { open, frames, image, state, outputs, seal };
}

describe('Apex switch profiles', () => {
  it('applies 60 Mini switches once in layout order and skips unchanged settings', async () => {
    const sim = fixture();
    const driver = await sim.open();
    expect(driver.getCapabilities().actuation).toMatchObject({ read: 'device', write: true });
    expect(driver.getCapabilities().socd.write).toBe(false);
    const keys = driver.getLayout().keys;
    const points = await driver.getActuations!();
    expect(points).toHaveLength(keys.length);
    const { fromStep } = travelScale(driver.travelMm!);
    const changes = Object.fromEntries(
      keys.slice(0, 60).map((key, i) => {
        expect(key.slot).toBe(i);
        expect(points[i]?.actuationPoint).toBe(fromStep(37));
        return [
          i,
          {
            actuationPoint: fromStep(i === 0 ? 10 : 20),
            rtDown: fromStep(9),
            rtUp: fromStep(9),
            continuous: false,
          },
        ] as const;
      }),
    );
    sim.image[5001] = 17;
    sim.seal();
    await driver.setActuations!(changes);
    expect(sim.state.starts).toBe(1);
    expect(sim.frames.filter((p) => p[0] === 3)).toHaveLength(23);
    expect(sim.frames.filter((p) => p[0] === 56).map((p) => p[1])).toEqual([101, 98]);
    expect(sim.image[5001]).toBe(17);
    expect(sim.image[786]).toBe(57);
    expect(sim.image[813]).toBe(209);
    expect(sim.image[826]).toBe(113);
    const after = await driver.getActuations!();
    expect(after.slice(0, 60)).toEqual(Object.values(changes));
    expect(after.slice(60)).toEqual(points.slice(60));
    const count = sim.frames.length;
    await driver.setActuations!(changes);
    expect(sim.frames.slice(count).every((p) => p[0] === 0x83)).toBe(true);
    expect(sim.state.starts).toBe(1);
    await driver.disconnect();
  });

  it('validates the batch before writing and restores on a tail mismatch', async () => {
    const sim = fixture();
    const driver = await sim.open();
    const original = sim.image.slice();
    const point = { actuationPoint: 255, rtDown: 0, rtUp: 0, continuous: false };
    await expect(driver.setActuations!({ 0: point, 1: { ...point, rtUp: 13 } })).rejects.toThrow();
    expect(sim.state.starts).toBe(0);
    sim.state.corrupt = true;
    await expect(driver.setActuations!({ 0: point })).rejects.toBeInstanceOf(ReadbackMismatchError);
    expect(sim.image).toEqual(original);
    await driver.disconnect();
  });

  it.each([0x1628, 0x1642])('mirrors only successful live TKL changes on %i', async (pid) => {
    const sim = fixture(pid, 644);
    const driver = await sim.open();
    expect(driver.getCapabilities().actuation.read).toBe('mirror');
    const keys = driver.getLayout().keys;
    const slot = keys.find((key) => key.usage === 4)!.slot;
    const before = await driver.getActuations!();
    expect(before[keys.find((key) => key.usage === 41)!.slot]?.locked).toBe(true);
    const point = { actuationPoint: 255, rtDown: 9, rtUp: 9, continuous: false };
    sim.state.liveFailure = true;
    await expect(driver.setActuations!({ [slot]: point })).rejects.toThrow();
    expect(await driver.getActuations!()).toEqual(before);
    sim.state.liveFailure = false;
    await driver.setActuations!({ [slot]: point });
    expect((await driver.getActuations!())[slot]).toEqual(point);
    expect(sim.state.starts).toBe(0);
    expect(sim.image[1084 + 29]).toBe(57);
    await driver.disconnect();
  });

  it.each([
    [0x161e, 512, 0x40],
    [0x161e, 642, 0x40],
    [0x1626, 642, 0x21],
  ])('routes Mini %i with %i bytes', async (pid, size, cmd) => {
    const sim = fixture(pid, size);
    const driver = await sim.open();
    const esc = driver.getLayout().keys.find((k) => k.usage === 41)!;
    await driver.setPerKeyRgb({ [esc.light!]: { r: 1, g: 2, b: 3 } });
    const frame = sim.frames.at(-1)!;
    expect(frame.length).toBe(size);
    expect([...frame.slice(0, 14)]).toEqual([cmd, 63, 100, 0, 0, 0, 50, 0, 0, 0, 41, 1, 2, 3]);
    if (size === 642) expect(driver.analog).toBeUndefined();
    await driver.disconnect();
  });

  it('rewrites only the selected Mini settings and verifies all profile bytes', async () => {
    const sim = fixture();
    sim.image[83] = 4;
    sim.seal();
    const driver = await sim.open();
    const analog = driver.analog!;
    expect(sim.frames).toHaveLength(23);
    expect([...sim.frames[22]!.slice(0, 7)]).toEqual([131, 1, 128, 244, 1, 248, 42]);
    expect(driver.getCapabilities().rapidTrigger).toMatchObject({
      confidence: Evidence.INFERRED,
      safety: SafetyLevel.HIGH_RISK,
      read: 'device',
    });
    expect(analog.getKeys().find((k) => k.usage === 4)?.tenths).toBe(37);
    expect(analog.getKeys()).toHaveLength(62);
    expect(() => analog.setActuation(4, 0)).toThrow();
    expect(() => analog.setSensitivity(4, 41)).toThrow();
    await expect(analog.setRapidTrigger(255, true)).rejects.toThrow();
    sim.image[5001] = 17;
    sim.seal();
    const expected = sim.image.slice();
    sim.outputs.length = 0;
    sim.frames.length = 0;
    await Promise.all([analog.setActuation(228, 10), driver.setPerKeyRgb({})]);
    expected[852] = 57;
    expected[922] = 54;
    expect(analog.getKeys().find((k) => k.usage === 228)?.tenths).toBe(10);
    expect(sim.outputs.map((p) => p[0])).toEqual([2, 177, 178, 52, 144]);
    for (const p of sim.outputs) {
      const out = new Uint8Array(64);
      out.set(p[0] === 2 ? [2, 1, 128] : [p[0]!]);
      expect(p).toEqual(out);
    }
    for (let i = 0; i < 23; i++) {
      const pos = i * 500;
      const chunk = new Uint8Array(512);
      chunk.set([3, 1, 128, 244, 1, pos & 255, pos >> 8]);
      chunk.set(sim.image.subarray(pos, pos + 500), 7);
      // 23 frames each: refresh, second read, write, check.
      expect(sim.frames[23 + i]![0]).toBe(131);
      expect(sim.frames[46 + i]).toEqual(chunk);
      expect(sim.frames[69 + i]![0]).toBe(131);
    }
    expect(sim.frames[92]![0]).toBe(64);
    await analog.setRapidTrigger(4, true);
    await analog.setSensitivity(4, 9);
    await analog.setRapidTap(true);
    const live = sim.frames.filter((p) => p[0] === 56);
    expect([...live[0]!.slice(0, 7)]).toEqual([56, 98, 68, 4, 2, 5, 0]);
    expect([...live[1]!.slice(0, 7)]).toEqual([56, 101, 68, 4, 9, 5, 2]);
    expect(analog.getKeys().find((k) => k.usage === 4)).toMatchObject({ mode: 2, sensitivity: 9 });
    expect(sim.state.tap && analog.getRapidTap()).toBe(true);
    expected[1095] = 2;
    expected[1165] = 9;
    expected[1680] = 1;
    sim.seal(expected);
    expect(sim.image).toEqual(expected);
    await driver.disconnect();
    await expect(analog.setRapidTap(false)).rejects.toThrow();
  });

  it('plans against the profile as it is now, not as it was on opening', async () => {
    const sim = fixture();
    const driver = await sim.open();
    const slot = driver.getLayout().keys.find((k) => k.usage === 4)!.slot;
    // Another program switches Rapid Trigger on, 0.9 mm, for A.
    sim.image[1066 + 29] = 2;
    sim.image[1136 + 29] = 9;
    sim.seal();
    const { fromStep } = travelScale(driver.travelMm!);
    await driver.setActuations!({
      [slot]: { actuationPoint: fromStep(20), rtDown: 0, rtUp: 0, continuous: false },
    });
    expect(sim.image[1066 + 29]).toBe(0);
    expect(driver.analog!.getKeys().find((k) => k.usage === 4)).toMatchObject({
      tenths: 20,
      mode: 0,
    });
    await driver.disconnect();
  });

  it('writes nothing when two reads differ, also outside the checksum', async () => {
    const sim = fixture();
    const driver = await sim.open();
    sim.state.flicker = true;
    await expect(driver.analog!.setRapidTap(true)).rejects.toThrow(/Two reads.*Nothing was/);
    expect(sim.state.starts).toBe(0);
    sim.state.flicker = false;
    await driver.analog!.setRapidTap(true);
    expect(sim.state.starts).toBe(1);
    await driver.disconnect();
  });

  it('does not take a late firmware reply for the end of an erase', async () => {
    const sim = fixture();
    const driver = await sim.open();
    sim.state.lateFirmware = true;
    await driver.analog!.setRapidTap(true);
    expect(sim.state.starts).toBe(1);
    sim.state.eraseSilent = true;
    await expect(driver.analog!.setRapidTap(false)).rejects.toThrow(/may be empty/);
    expect(sim.frames.filter((p) => p[0] === 3)).toHaveLength(23);
    await driver.disconnect();
  }, 8000);

  it('says that the profile is saved when only the live command fails', async () => {
    const sim = fixture();
    const driver = await sim.open();
    sim.state.liveFailure = true;
    await expect(driver.analog!.setRapidTrigger(4, true)).rejects.toThrow(/saved and checked/);
    expect(sim.state.starts).toBe(1);
    expect(driver.analog!.getKeys().find((k) => k.usage === 4)?.mode).toBe(2);
    await driver.disconnect();
  });

  it('refuses a corrupt fresh profile before starting a write', async () => {
    const sim = fixture();
    const driver = await sim.open();
    sim.image[5000] = 0;
    await expect(driver.analog!.setRapidTap(true)).rejects.toThrow(/checksum/);
    expect(sim.state.starts).toBe(0);
    await driver.disconnect();
  });

  it.each([1, 2])('attempts one restore after a chunk failure (%i faults)', async (failures) => {
    const sim = fixture();
    const driver = await sim.open();
    const original = sim.image.slice();
    sim.state.failures = failures;
    await expect(driver.analog!.setRapidTap(true)).rejects.toThrow(
      failures === 1 ? /restored and verified/ : /Restoring the previous profile failed/,
    );
    expect(sim.state.starts).toBe(2);
    if (failures === 1) {
      expect(sim.image).toEqual(original);
      expect(driver.analog!.getRapidTap()).toBe(false);
    } else expect(driver.analog).toBeUndefined();
    await driver.disconnect();
  });

  it('detects a changed byte beyond the checksum and restores the original', async () => {
    const sim = fixture();
    const driver = await sim.open();
    const original = sim.image.slice();
    sim.state.corrupt = true;
    await expect(driver.analog!.setRapidTap(true)).rejects.toBeInstanceOf(ReadbackMismatchError);
    expect(sim.state.starts).toBe(2);
    expect(sim.image).toEqual(original);
    await driver.disconnect();
  });

  it('keeps TKL controls usable after a failed live send', async () => {
    const sim = fixture(0x1628, 644);
    const driver = await sim.open();
    sim.state.liveFailure = true;
    await expect(driver.analog!.setRapidTrigger(4, true)).rejects.toThrow();
    expect(driver.analog!.getKeys().find((k) => k.usage === 4)?.mode).toBe(0);
    sim.state.liveFailure = false;
    await driver.analog!.setRapidTrigger(4, true);
    await driver.disconnect();
  });

  it.each([0x1628, 0x1642])('preserves other TKL thresholds on %i', async (pid) => {
    const sim = fixture(pid, 644);
    const driver = await sim.open();
    const analog = driver.analog!;
    expect(sim.frames).toHaveLength(25);
    await analog.setActuation(4, 13);
    expect([...sim.frames[25]!.slice(0, 10)]).toEqual([56, 97, 68, 0, 4, 30, 27, 5, 57, 52]);
    expect(analog.getKeys().find((k) => k.usage === 4)?.tenths).toBe(13);
    await analog.setRapidTrigger(4, true);
    await analog.setSensitivity(4, 255);
    await analog.setRapidTap(true);
    expect(analog.getKeys().find((k) => k.usage === 4)).toMatchObject({
      mode: 2,
      sensitivity: 255,
    });
    expect(sim.state.tap).toBe(true);
    await driver.disconnect();
  });

  it('keeps lighting when a profile is short or corrupt', async () => {
    for (const short of [true, false]) {
      const sim = fixture();
      sim.state.short = short;
      sim.image[5000] = 0;
      const driver = await sim.open();
      expect(driver.analog).toBeUndefined();
      await driver.setPerKeyRgb({});
      expect(sim.frames.at(-1)![0]).toBe(64);
      await driver.disconnect();
    }
  });

  it('requires consent and rejects unlisted commands', async () => {
    const driver = await fixture().open(false);
    await expect(driver.analog!.setRapidTap(true)).rejects.toThrow();
    expect(allowedApexReport(new Uint8Array(512).fill(255), 512)).toBe(false);
    expect(allowedApexReport(Uint8Array.of(56, 97, 68, 0), 512)).toBe(false);
    const chunk = new Uint8Array(512);
    chunk.set([3, 1, 128, 244, 1, 248, 42]);
    expect(allowedApexReport(chunk, 512)).toBe(true);
    expect(allowedApexReport(chunk, 644)).toBe(false);
    chunk[5] = 249;
    expect(allowedApexReport(chunk, 512)).toBe(false);
    chunk.set([3, 1, 128, 244, 1, 236, 44]);
    expect(allowedApexReport(chunk, 512)).toBe(false);
    await driver.disconnect();
  });

  it('rejects silence and a wrong echo before profile access', async () => {
    for (const silent of [true, false]) {
      const sim = fixture();
      sim.state.silent = silent;
      sim.state.echo = 0;
      await expect(sim.open()).rejects.toThrow();
      expect(sim.frames).toHaveLength(0);
    }
  });
});
