import type { DeviceIdentity } from '@openkey/core';
import { MockHidDevice } from '@openkey/hid';
import { ANSWERS, Head, KEYS, REPORT_BYTES, REPORT_ID } from './codec.js';

/**
 * A DrunkDeer keyboard of the first series, answering as the maker's app expects. It keeps keys, colours
 * and distances the way the packets carry them, so tests can check what would reach a real one.
 */
export class DrunkDeerClassicSimulator {
  readonly device: MockHidDevice;
  readonly packets: Uint8Array[] = [];
  /** Five bytes for each key and layer, `layer:number`. */
  readonly keys = new Map<string, number[]>();
  readonly colors = new Map<number, number[]>();
  readonly distances = { 1: [] as number[], 4: [] as number[], 5: [] as number[] };
  light: number[] = [];
  strip: number[] = [];
  pairs: [number, number][] = [];
  /** Turbo, Rapid Trigger, key-pair byte. */
  switches = { turbo: 0, rapid: 0, pairs: 0, auto: 0 };
  /** Does not keep the switches. */
  frozen = false;

  constructor(
    readonly model: readonly [number, number, number] = [11, 4, 1],
    readonly firmware = 36,
    identity: DeviceIdentity = {
      vendorId: 0x352d,
      productId: 0x2383,
      productName: 'DrunkDeer A75',
    },
  ) {
    this.distances[1] = Array.from({ length: KEYS }, () => 400);
    this.distances[4] = Array.from({ length: KEYS }, () => 0);
    this.distances[5] = Array.from({ length: KEYS }, () => 0);
    const report = { reportId: REPORT_ID, size: REPORT_BYTES };
    this.device = new MockHidDevice(identity, [
      {
        info: {
          collections: [
            {
              usagePage: 0xff00,
              usage: 0,
              inputReports: [report],
              outputReports: [report],
              featureReports: [],
            },
          ],
        },
        behavior: {
          onOutput: (_id, data, ctx) => {
            this.packets.push(data.slice());
            for (const answer of this.answer(data)) {
              const r = new Uint8Array(REPORT_BYTES);
              r.set(answer);
              ctx.emitInput(r);
            }
          },
        },
      },
    ]);
  }

  private answer(d: Uint8Array): number[][] {
    const [head, a, b] = d as unknown as [number, number, number];
    if (head === Head.REMAP && a === 2 && b === 0) return [this.identity()];
    if (head === Head.REMAP && b === 4) {
      for (let i = 0; i < 9; i++) {
        const [slot, ...key] = d.subarray(6 + i * 6, 12 + i * 6);
        if (key[0]) this.keys.set(`${d[5]! - 1}:${slot}`, key);
      }
      return [[head, 2, 4, d[3]!]];
    }
    if (head === Head.LIGHT) {
      if (d[7] === 0xff)
        for (let i = 8; i + 3 < REPORT_BYTES && d[i] !== 0xff; i += 4)
          this.colors.set(d[i]! & 0x7f, [...d.subarray(i + 1, i + 4)]);
      else this.light = [...d.subarray(4, 8)];
      return [[head, 1]];
    }
    if (head === Head.SWITCHES) {
      if (!this.frozen) this.switches = { turbo: d[7]!, rapid: d[8]!, pairs: d[10]!, auto: d[11]! };
      const { turbo, rapid, pairs } = this.switches;
      return [[head, 0, 0, 0, 0, 0, 0, turbo, rapid, 0, pairs]];
    }
    if (head === Head.DISTANCE_BYTE) {
      const part = d[3]!;
      const at = this.distances[a as 1 | 4 | 5];
      for (let i = 0; i < (part < 2 ? 59 : 8); i++) at[part * 59 + i] = d[4 + i]!;
      return [[head, a]];
    }
    if (head === Head.DISTANCE_WORD && a === 7) {
      const from = this.distances[({ 1: 1, 3: 4, 4: 5 } as const)[b as 1 | 3 | 4]];
      const code = { 1: 8, 3: 10, 4: 11 }[b as 1 | 3 | 4];
      return Array.from({ length: ANSWERS }, (_, part) => [
        head,
        code,
        part,
        ...from.slice(part * 30, part * 30 + 30).flatMap((v) => [v & 0xff, v >> 8]),
      ]);
    }
    if (head === Head.DISTANCE_WORD) {
      const at = this.distances[a as 1 | 4 | 5];
      for (let i = 0; i < (b < 4 ? 30 : 6); i++)
        at[b * 30 + i] = d[3 + i * 2]! | (d[4 + i * 2]! << 8);
      return [[head, a, b]];
    }
    if (head === Head.PAIRS) {
      if (a === 5)
        return [[head, 6, this.pairs.length, 0, ...this.pairs.flatMap(([x, y]) => [0, x, y, 0])]];
      if (a === 10) this.pairs = [];
      if (a === 1)
        this.pairs = Array.from({ length: d[3]! }, (_, i) => [d[4 + i * 4]!, d[5 + i * 4]!]);
      return [[head, a]];
    }
    if (head === Head.STRIP) {
      this.strip = [...d.subarray(2, 6)];
      return [[head, a]];
    }
    return [];
  }

  private identity(): number[] {
    const r = new Array<number>(REPORT_BYTES).fill(0);
    r.splice(
      0,
      9,
      0xa0,
      2,
      0,
      1,
      ...this.model,
      this.firmware % 10,
      Math.trunc(this.firmware / 10),
    );
    r[15] = this.switches.turbo;
    r[16] = this.switches.rapid;
    r[18] = this.switches.pairs >> 1;
    r[19] = this.switches.pairs & 1;
    r[25] = 1;
    r[30] = this.switches.auto;
    return r;
  }
}
