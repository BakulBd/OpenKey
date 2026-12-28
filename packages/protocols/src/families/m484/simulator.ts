import { MockHidDevice } from '@openkey/hid';
import type { MockContext } from '@openkey/hid';
import { effects } from './lighting.js';
import { boards, layout } from './models.js';
import type { Board } from './models.js';

export class M484Simulator {
  readonly device: MockHidDevice;
  readonly mask = new Uint8Array(22);
  readonly slots = new Map<number, number[]>();
  readonly pages = new Map<string, Uint8Array>();
  readonly silent = new Set<number>();
  readonly frozen = new Set<number>();
  readonly light = new Uint8Array(12);
  product: string;
  build: string;
  highPrecision = false;
  steps = 40;
  rate = 8;
  shake: number;

  constructor(readonly board: Board = 'redragon') {
    const b = boards[board];
    const w = board === 'wraith';
    this.product = b.prefix + b.version;
    this.build = b.build;
    this.shake = w ? 2 : 3;
    this.light.set(w ? [0, 1, 0, 255, 255, 255] : [2, 0, 3, 255]);
    for (const k of layout(board).keys) {
      const fast = [46, 68, 69, 70].includes(k.slot);
      const point = w ? 20 : fast ? 1 : 5;
      this.slots.set(k.slot, [w ? 0 : 13, point, point, 1, fast ? 3 : 2, 0, 0, 0, 0]);
    }
    if (w) {
      for (const slot of [
        2, 3, 4, 5, 7, 8, 9, 10, 11, 12, 13, 14, 15, 33, 34, 36, 37, 58, 68, 69, 101, 102, 111, 116,
        121, 123, 124, 125,
      ]) {
        const col = slot % 22;
        this.mask[col] = this.mask[col]! | (1 << Math.floor(slot / 22));
      }
    }
    const report = { reportId: 1, size: 63 };
    this.device = new MockHidDevice(
      { vendorId: 0x0416, productId: 0x7372, productName: w ? 'Wraith W75' : b.name },
      [
        {
          info: {
            interfaceNumber: 2,
            collections: [
              {
                usagePage: 0xff1b,
                usage: 0x91,
                inputReports: [report],
                outputReports: [report],
                featureReports: [],
              },
            ],
          },
          behavior: {
            onOutput: (id, q, ctx) => {
              if (id === 1 && q.length === 63) this.respond(q, ctx);
            },
          },
        },
      ],
    );
  }

  private respond(q: Uint8Array, ctx: MockContext) {
    const op = q[0]!;
    const sub = q[5]!;
    if (this.silent.has(op)) return;
    const keep = !this.frozen.has(op);
    const emit = (...bytes: number[]) => {
      const r = new Uint8Array(63);
      r.set([op, 0, 0, ...bytes]);
      ctx.emitInput(r);
    };
    if (op === 13) {
      emit(0, 50, ...new TextEncoder().encode(this.product));
      emit(1, 50, ...new TextEncoder().encode(this.build));
    } else if (op === 1) {
      emit(
        0,
        6,
        0,
        0,
        0,
        0,
        0,
        0,
        0,
        0,
        0,
        Number(this.board === 'wraith'),
        0,
        0,
        0,
        Number(this.highPrecision),
      );
    } else if (op === 14) emit(0, 22, ...this.mask);
    else if (op === 10) emit(0, 18, ...effects, 165, 90, 4, 4);
    else if (op === 7) {
      if (q[1]) emit(0, 12, ...this.light);
      else if (keep) {
        const entering = this.light[0] !== q[5];
        this.light.set(q.slice(5, 17));
        if ([4, 15].includes(sub)) this.light[9] = this.light[9]! + 6;
        if (entering && sub === 0) this.light[10] = 0;
        if (entering && sub === 7 && !this.light[9]) this.light[9] = 4;
        if (entering && sub === 12) {
          this.light[2] = 2;
          if (!this.light[9]) this.light[9] = 2;
        }
      }
    } else if ([24, 25, 34].includes(op)) {
      this.pages.set([op, q[1], q[3]].join('/'), q.slice(5, 5 + q[4]!));
      emit(0);
    } else if (op === 33) {
      if (sub === 4) emit(0, 2, 4, this.steps, 10);
      else if (sub === 5) {
        const record = this.slots.get(q[6]! * 22 + q[7]!);
        if (record) emit(0, 4, 5, ...record);
      } else if (sub === 9 || sub === 10) {
        if (!q[6]) emit(0, 2, sub, sub === 9 ? this.rate : this.shake);
        else if (keep && sub === 9) this.rate = q[7]!;
        else if (keep) this.shake = q[7]!;
      } else if ([0, 12, 13].includes(sub)) {
        const col = q.slice(6, 28).findIndex(Boolean);
        const slot = Math.log2(q[6 + col]!) * 22 + col;
        if (keep) this.slots.set(slot, [sub, ...q.slice(28, 36)]);
        emit(0, 1, 0);
      }
    }
  }
}
