import { MockHidDevice } from '@openkey/hid';
import type { MockContext } from '@openkey/hid';
import { check, NIZ_PAGE, NIZ_VENDOR, Op, packet } from './constants.js';
import { NIZ_MODELS, positions } from './models.js';

export class NizSimulator {
  readonly device: MockHidDevice;
  readonly silent = new Set<number>();
  readonly counts: Uint8Array;
  readonly colors: Uint8Array;
  frames: Uint8Array[] = [];
  version: string;
  frozen = false;
  private pending: Uint8Array[] = [];
  private paint: number[] = [];

  constructor(
    readonly model = NIZ_MODELS[0]!,
    productId = model.products[0]!,
    groups = 3,
  ) {
    const { size } = model;
    this.version = size === 66 ? '66EC(RGB)BLe;V1.5.1;V1.0;' : size + 'EC(S);';
    this.counts = new Uint8Array(size * 4);
    this.colors = new Uint8Array(size * 3);
    const codes = positions(model).flat();
    check(codes.length === size);
    for (let bank = 1; bank <= groups; bank++) {
      codes.forEach((code, i) => {
        const p = packet(Op.entry);
        p.set([bank, i + 1], 2);
        if (bank === 1 || code === 156 || code === 166) p.set([1, code], 5);
        this.frames.push(p);
      });
    }
    const report = { size: 64, reportId: 0 };
    this.device = new MockHidDevice(
      {
        vendorId: NIZ_VENDOR,
        productId,
        productName: 'NiZ ' + model.model,
      },
      [
        {
          info: {
            collections: [
              {
                usagePage: NIZ_PAGE,
                usage: 1,
                inputReports: [report],
                outputReports: [report],
                featureReports: [],
              },
            ],
          },
          behavior: { onOutput: (_, p, ctx) => this.respond(p, ctx) },
        },
      ],
    );
  }

  private respond(p: Uint8Array, ctx: MockContext) {
    const op = p[1]!;
    if (this.silent.has(op)) return;
    if (op === Op.identify) {
      const reply = packet(op);
      reply.set(new TextEncoder().encode(this.version), 2);
      ctx.emitInput(reply);
    } else if (op === Op.fetch) {
      // Yield between batches so the transport's bounded input queue can drain.
      let i = 0;
      const send = () => {
        const stop = Math.min(i + 128, this.frames.length);
        while (i < stop) ctx.emitInput(this.frames[i++]!.slice());
        if (i < this.frames.length) setTimeout(send, 0);
        else ctx.emitInput(new Uint8Array(64).fill(Op.finish));
      };
      send();
    } else if (op === Op.colors || op === Op.counts) {
      const data = op === Op.colors ? this.colors : this.counts;
      for (let offset = 0; offset < data.length; offset += 61) {
        const reply = packet(op === Op.colors ? Op.block : Op.counts);
        const chunk = data.slice(offset, offset + 61);
        reply[2] = chunk.length;
        reply.set(chunk, 3);
        ctx.emitInput(reply);
      }
      ctx.emitInput(new Uint8Array(64).fill(Op.end));
    } else if (op === Op.start) this.pending = [];
    else if (op === Op.entry) this.pending.push(p.slice());
    else if (op === Op.finish) {
      check(!p[0] && p.slice(1).every((v) => v === Op.finish));
      if (!this.frozen) this.frames = this.pending;
    } else if (op === Op.paint) this.paint = [];
    else if (op === Op.block) this.paint.push(...p.slice(3, 3 + p[2]!));
    else if (op === Op.end) {
      check(p.every((v) => v === Op.end) && this.paint.length === this.colors.length);
      if (!this.frozen) this.colors.set(this.paint);
    } else check(false);
  }
}
