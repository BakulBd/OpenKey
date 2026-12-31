import type { PerKeyRgb } from '@openkey/core';
import { MockHidDevice } from '@openkey/hid';
import type { MockContext } from '@openkey/hid';
import { CUSTOM, EFFECT, Op, REPORT_BYTES } from './constants.js';
import { intact, reports } from './codec.js';
import { LIGHT_MOUNT } from './models.js';

export class BeQuietSimulator {
  readonly device: MockHidDevice;
  readonly silent = new Set<number>();
  version = [2, 0, 1, 1, 0, 0, 3, 2];
  mode: number = EFFECT;
  frozen = false;
  colors: PerKeyRgb = {};
  /** Payload of the last stored effect. */
  stored: number[] = [];
  private buffer: number[] = [];
  private fragment = 0;
  private staged: PerKeyRgb = {};

  constructor() {
    const report = { reportId: 0, size: REPORT_BYTES };
    this.device = new MockHidDevice({ ...LIGHT_MOUNT }, [
      {
        info: {
          interfaceNumber: 2,
          collections: [
            {
              usagePage: 0xff00,
              usage: 1,
              inputReports: [report],
              outputReports: [report],
              featureReports: [],
            },
          ],
        },
        behavior: { onOutput: (id, data, ctx) => this.receive(id, data, ctx) },
      },
      {
        info: {
          interfaceNumber: 3,
          collections: [
            {
              usagePage: 0x59,
              usage: 1,
              inputReports: [],
              outputReports: [],
              featureReports: [],
            },
          ],
        },
        behavior: {},
      },
    ]);
  }

  private receive(id: number, data: Uint8Array, ctx: MockContext): void {
    if (id !== 0 || !intact(data)) return;
    const index = data[1]! & 127;
    if (!index) {
      this.fragment = 0;
      this.buffer = [];
    }
    if (index !== this.fragment++) return;
    this.buffer.push(...data.slice(3, data[0]! + 1));
    if (data[1]! & 128) return;
    const op = (this.buffer[2]! << 8) | this.buffer[3]!;
    if (this.silent.has(op) || data[2] !== (op === Op.identify ? 0 : 1)) return;
    if (op === Op.identify || op === Op.inspect) {
      const value = op === Op.identify ? this.version : [this.mode];
      ctx.emitInput(reports(op, this.buffer[1]!, value)[0]!);
    } else if (op === Op.select && !this.frozen) {
      this.mode = this.buffer[4]!;
      this.colors = {};
      this.staged = {};
    } else if (op === Op.effect && this.mode === EFFECT) {
      this.stored = this.buffer.slice(4);
      ctx.emitInput(reports(op, this.buffer[1]!)[0]!);
    } else if (op === Op.paint && this.mode === CUSTOM) {
      const payload = this.buffer.slice(5);
      const count = Math.floor(payload.length / 6);
      const last = payload.length % 6 === 1 && payload.at(-1) === 0;
      if (this.buffer[4] !== count + Number(last)) return;
      for (let i = 0; i < count * 6; i += 6) {
        if (payload[i] !== 3 || payload[i + 2] !== 0) return;
        this.staged[payload[i + 1]!] = {
          r: payload[i + 3]!,
          g: payload[i + 4]!,
          b: payload[i + 5]!,
        };
      }
      if (last) {
        Object.assign(this.colors, this.staged);
        this.staged = {};
      }
    }
  }
}
