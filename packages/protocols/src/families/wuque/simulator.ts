import { MockHidDevice } from '@openkey/hid';
import { COLS, groups, ROWS } from './constants.js';
import { pair, word } from './codec.js';
import { width, WUQUE_MODELS } from './models.js';

/** The normal layer of a real AE64 Max (AEcontrol), by sensor row and column. */
const AE64_KEYS = [
  [41, 30, 31, 32, 33, 34, 35, 36, 37, 38, 39, 45, 46, 42],
  [43, 20, 26, 8, 21, 23, 28, 24, 12, 18, 19, 47, 48, 49],
  [57, 4, 22, 7, 9, 10, 11, 13, 14, 15, 51, 52, 0, 40],
  [225, 0, 29, 27, 6, 25, 5, 17, 16, 54, 55, 56, 76, 82, 70],
  [224, 227, 226, 0, 0, 0, 44, 0, 0, 230, 0xf101, 0, 80, 81, 79],
];
/** Switch settings of a real AE64 Max: Rapid Trigger, 2 mm, a switch of 3.31 mm. */
const AE64_SWITCH = [
  1,
  ...[2000, 2000, 1000, 800, 300, 100, 100].flatMap(pair),
  ...[0, 1],
  ...[12432, 3310, 20500].flatMap(pair),
];

export class WuqueSimulator {
  readonly device: MockHidDevice;
  readonly keys = Array.from({ length: 4 }, () => new Uint16Array(ROWS * COLS));
  readonly tuning = new Uint8Array(ROWS * COLS * 23);
  readonly advanced = new Map<number, Uint8Array>();
  readonly light = Uint8Array.of(1, 17, 80, 40, 0, 7);
  readonly silent = new Set<number>();
  readonly frozen = new Set<number>();
  damage?: (reply: Uint8Array) => Uint8Array;
  rate = 3;
  running = true;
  protocol = [1, 2, 1, 0];

  constructor(model = WUQUE_MODELS[0]!, usagePage = 0xffb0) {
    const report = { reportId: 0, size: 64 };
    const staged = new Map<number, Uint8Array[]>();
    if (model.ae64) {
      AE64_KEYS.forEach((codes, row) => {
        this.keys[0]!.set(codes, (row + 1) * COLS);
        for (let col = 0; col < COLS; col++) {
          if (width(row + 1, col)) this.tuning.set(AE64_SWITCH, ((row + 1) * COLS + col) * 23);
        }
      });
    } else {
      this.keys[0]!.set([4, 5]);
      this.keys[0]![COLS + 2] = 6;
    }
    const { vendorId, productId } = model;
    this.device = new MockHidDevice({ vendorId, productId, productName: model.model }, [
      {
        info: {
          collections: [
            {
              usagePage,
              usage: 1,
              inputReports: [report],
              outputReports: [report],
              featureReports: [],
            },
          ],
        },
        behavior: {
          onOutput: (_, q, ctx) => {
            const op = q[0]! * 256 + q[1]!;
            if (this.silent.has(op)) return;
            const r = q.slice();
            const board = model.board ?? productId;
            const group = model.ae64 && groups.get(op);
            if (group) {
              if (!this.frozen.has(op)) staged.set(group, [...(staged.get(group) ?? []), r]);
            } else if (op === 0x0202) {
              const id = r[2]!;
              for (const data of staged.get(id) ?? [])
                this.respond(data, data[0]! * 256 + data[1]!, !this.frozen.has(op), board);
              staged.delete(id);
            } else this.respond(r, op, !this.frozen.has(op), board);
            ctx.emitInput(this.damage?.(r) ?? r);
          },
        },
      },
    ]);
  }

  private respond(r: Uint8Array, op: number, keep: boolean, board: number) {
    const a = r[2]!,
      b = r[3]!,
      c = r[4]!;
    const slot = a * COLS + b;
    const start = slot * 23;
    switch (op) {
      case 0x0101:
        r.set(this.protocol, 2);
        break;
      case 0x0102:
        r[2] = 1;
        new DataView(r.buffer).setUint32(4, board);
        r.set([2, 1, 1, 0, 1], 8);
        r[16] = this.running ? 0 : 255;
        break;
      case 0x0103:
        r.set([2, 1, 1, 0], 2);
        break;
      case 0x0305:
        for (let i = 0; i < COLS; i++) {
          const w = width(a, i);
          if (w) r[3 + 2 * i] = w === 6.25 ? 9 : w * 4 - 3;
        }
        break;
      case 0x0205:
        if (!a) r.set([6, 0, 1, 2, 3, 4, 5], 3);
        else if (a === 1) r[3] = this.rate;
        else if (keep) this.rate = b;
        break;
      case 0x020c:
        r[3] = 10;
        break;
      case 0x020e:
        r.set([16, 192, 3], 3);
        break;
      case 0x0301:
        for (let i = 0; i < COLS; i++) r.set(pair(this.keys[a]![b * COLS + i]!), 4 + 2 * i);
        break;
      case 0x0303:
        r.set(pair(this.keys[a]![b * COLS + c]!), 5);
        break;
      case 0x0304:
        if (keep) this.keys[a]![b * COLS + c] = word(r, 5);
        break;
      case 0x0401:
        r.set(this.tuning.slice(start, start + 23), 4);
        break;
      case 0x0402:
        if (!keep) break;
        this.tuning.set(r.slice(4, 27), start);
        // The AE64 stores the press point as release point too, whatever it was sent.
        if (WUQUE_MODELS.some((m) => m.ae64 && m.board === board))
          this.tuning.copyWithin(start + 3, start + 1, start + 3);
        break;
      case 0x0501:
        r.set(this.light, 4);
        break;
      case 0x0502:
        if (keep) this.light.set(r.slice(4, 10));
        break;
      case 0x0601:
        r.set(this.advanced.get(slot) ?? [0], 4);
        break;
      case 0x0602:
        if (keep) this.advanced.set(slot, r.slice(4));
        break;
      case 0x0701:
        if (!a) r.set([1, 1, 0, 1, 0, 0], 3);
        break;
      case 0x0703:
        if (!a && !b) r.set([4, 0, 10, 128], 4);
        break;
      default:
        r[1] = 255;
    }
  }
}
