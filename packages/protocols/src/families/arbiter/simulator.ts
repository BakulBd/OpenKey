import { MockHidDevice } from '@openkey/hid';
import { FRAME_BYTES, Op, PAGE_BYTES } from './constants.js';
import { defaults } from './keys.js';
import { ARBITER_MODELS, arbiterLayout } from './models.js';
import { checksum } from './session.js';

export class ArbiterSimulator {
  readonly device: MockHidDevice;
  readonly distances: Uint8Array;
  readonly bindings: Uint8Array;
  readonly lighting = Uint8Array.from([
    1, 2, 80, 60, 0, 255, 255, 255, 255, 0, 0, 0, 255, 0, 0, 0, 255, 255, 255, 0, 255, 0, 255, 0,
    255, 255,
  ]);
  readonly silent = new Set<number>();
  readonly frozen = new Set<number>();
  alter?: (op: number, reply: Uint8Array) => Uint8Array;

  constructor(readonly model = ARBITER_MODELS[0]!) {
    const layout = arbiterLayout(model);
    this.distances = new Uint8Array(2 * model.travel).fill(10);
    const codes = defaults(model, layout, 'base');
    if (model.layers === 2) codes.push(...defaults(model, layout, 'fn'));
    this.bindings = Uint8Array.from(codes.flatMap((code) => [code ?? 224, 0]));
    const report = { reportId: 0, size: FRAME_BYTES };
    this.device = new MockHidDevice(
      { vendorId: model.vendorId, productId: model.productId, productName: model.name },
      [
        {
          info: {
            collections: [
              {
                usagePage: model.page,
                usage: 1,
                featureReports: [],
                inputReports: [report],
                outputReports: [report],
              },
            ],
          },
          behavior: {
            onOutput: (id, data, ctx) => {
              const op = data[1]!;
              if (id || this.silent.has(op)) return;
              const answer = this.answer(data);
              if (answer) ctx.emitInput(this.alter?.(op, answer) ?? answer);
            },
          },
        },
      ],
    );
  }

  private answer(q: Uint8Array) {
    if (q.length !== 64 || q[0] || q[2] || q[63] !== checksum(q)) return;
    const op = q[1]!;
    const size = q[3]!;
    let body: number[];
    if (op === Op.version && !size) body = [1, 0, 0, 0, 0, 0, 0, 1];
    else if (op === Op.lighting && !size) body = [...this.lighting];
    else if (op === Op.saveLighting && size === 26) {
      if (!this.frozen.has(op)) this.lighting.set(q.subarray(4, 30));
      body = [0, 0, 0, 0];
    } else {
      const table =
        op === Op.distances || op === Op.saveDistances
          ? this.distances
          : op === Op.bindings || op === Op.saveBindings
            ? this.bindings
            : undefined;
      if (!table) return;
      const tag = q[4]!;
      const start = (tag & 15) * PAGE_BYTES;
      if (tag >> 4 !== Math.ceil(table.length / PAGE_BYTES) || start >= table.length) return;
      const page = table.subarray(start, start + PAGE_BYTES);
      if (op & 1) {
        if (size !== 1) return;
        body = [tag, ...page];
      } else {
        if (size !== page.length + 1) return;
        if (!this.frozen.has(op)) page.set(q.subarray(5, 4 + size));
        body = [0, 0, 0, 0];
      }
    }
    const reply = new Uint8Array(64);
    reply.set([0, op & 63, 0, body.length, ...body]);
    reply[63] = checksum(reply);
    return reply;
  }
}
