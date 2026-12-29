import { MockHidDevice } from '@openkey/hid';
import type { MockContext } from '@openkey/hid';
import { allowedApply, Apply, PAGE, Read, SIZE, USAGE } from './constants.js';
import { rows } from './codec.js';
import { TOPRE_MODELS, hasChart, isRc } from './models.js';
import type { TopreModel } from './models.js';

export class TopreSimulator {
  readonly device: MockHidDevice;
  readonly silent = new Set<number>();
  readonly identity: Uint8Array;
  readonly switches = new Uint8Array(12);
  readonly layers = Array.from({ length: 4 }, () => new Uint8Array(128));
  mode = 0;
  sleep = 60;
  shortcuts = true;
  late?: Uint8Array;
  private pending?: Uint8Array[];
  private target = 0;
  private offset = 0;
  corrupt?: (report: Uint8Array) => void;

  constructor(readonly model: TopreModel = TOPRE_MODELS[2]) {
    const rc = isRc(model);
    // Reuse the captured JIS response for PFU IDs without a model-specific sample.
    this.identity = new Uint8Array(rc ? 12 : 57);
    const encode = new TextEncoder();
    if (rc) {
      this.identity.set(encode.encode(model.tag + '0000'));
      this.identity.set([10, 0, 1, 2], 8);
    } else {
      this.identity.set(encode.encode('PD-KB820BS'));
      this.identity.set(encode.encode('A7'), 20);
      this.identity.set([10, 2, 4, 9], 40);
      this.identity.set([11, 2, 2, 6], 48);
      this.layers[0]!.set(rows.flat().reverse(), 1);
      this.layers[1]!.set(
        [
          41, 58, 59, 60, 61, 62, 63, 64, 65, 66, 67, 68, 69, 73, 76, 57, 0, 26, 8, 21, 23, 28, 24,
          70, 71, 72, 82, 48, 88, 0, 4, 22, 7, 9, 10, 85, 84, 74, 75, 80, 79, 50, 225, 29, 27, 6,
          25, 5, 87, 86, 77, 78, 81, 135, 229, 0, 2, 53, 227, 226, 139, 44, 138, 136, 230, 1, 76,
          231, 228,
        ].reverse(),
        1,
      );
    }
    const report = { reportId: 0, size: SIZE };
    const collection = {
      usagePage: PAGE,
      usage: USAGE,
      inputReports: [report],
      outputReports: [report],
      featureReports: [],
    };
    this.device = new MockHidDevice(
      { vendorId: model.vendorId, productId: model.productId, productName: model.name },
      [
        {
          info: { collections: [collection], interfaceNumber: 2 },
          behavior: {
            onOutput: (id, q, ctx) => {
              if (
                id === 0 &&
                q.length === SIZE &&
                q[0] === 170 &&
                q[1] === 170 &&
                (!q[3] || q[2] === Apply.layer)
              )
                this.respond(q, ctx);
            },
          },
        },
      ],
    );
  }

  private respond(q: Uint8Array, ctx: MockContext) {
    const op = q[2]!;
    if (this.late) {
      ctx.emitInput(this.late);
      this.late = undefined;
    }
    if (this.silent.has(op)) return;
    const emit = (data: Uint8Array, part = 0) => {
      const r = new Uint8Array(SIZE);
      r.set([0x55, 0x55, op, 0, part, data.length, ...data]);
      this.corrupt?.(r);
      ctx.emitInput(r);
    };
    if (op === Read.identity && !q[4]) return emit(this.identity);
    if (isRc(this.model)) {
      if (op === Read.romBlock && q[4] === 1 && q[5] === 0) emit(new Uint8Array(32));
      return;
    }
    const marker = q[3]!;
    const args = [...q.slice(5, 5 + q[4]!)];
    if (hasChart(this.model) && allowedApply(op, marker, args)) {
      if (op === Apply.app) {
        this.pending = args[0] === 0 ? [] : undefined;
        this.offset = 0;
      } else if (!this.pending) return;
      else if (op === Apply.layer) {
        if (marker === 0x41) {
          if (this.offset || (args[0]! & 15) !== this.mode) return;
          this.target = args[1]! + (args[0]! >= 16 ? 2 : 0);
          this.pending[this.target] = new Uint8Array(128);
          args.splice(0, 2);
        } else if (this.offset !== (marker === 0x82 ? 57 : 116)) return;
        this.pending[this.target]!.set(args, this.offset);
        this.offset = marker === 0xc3 ? 0 : this.offset + args.length;
      } else if (op === Apply.sleep) this.sleep = args[0]!;
      else if (op === Apply.mode) this.mode = args[0]!;
      else if (op === Apply.commit) {
        const maps = this.pending;
        if (this.offset || this.layers.some((_, i) => !maps[i])) return;
        this.layers.forEach((data, i) => data.set(maps[i]!));
      }
      return emit(new Uint8Array(0));
    }
    if (op === Read.sleep && !q[4]) emit(Uint8Array.of(this.sleep));
    if (op === Read.switches && !q[4]) emit(this.switches);
    if (op === Read.profile && !q[4]) emit(Uint8Array.of(this.mode));
    if (op === Read.layer && q[4] === 2 && (q[5]! & 15) === this.mode && q[6]! <= 1) {
      if (!this.shortcuts && q[5]! >= 16) {
        const refusal = new Uint8Array(SIZE);
        refusal.set([0x55, 0x55, op, 1]);
        return ctx.emitInput(refusal);
      }
      const data = this.layers[q[6]! + (q[5]! & 16 ? 2 : 0)]!;
      emit(data.slice(0, 58), 0x41);
      emit(data.slice(58, 116), 0x82);
      emit(data.slice(116), 0xc3);
    }
  }
}
