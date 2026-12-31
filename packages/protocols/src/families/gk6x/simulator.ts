import { MockHidDevice } from '@openkey/hid';
import { Cmd, USB } from './constants.js';
import { crc, seal, valid, view } from './session.js';

/** Model and firmware number. */
export const GK61 = [655491085, 0x02103701] as const;
export const GK64 = [655491084, 34617601] as const;

export class Gk6xSimulator {
  readonly device: MockHidDevice;
  /** What is stored, as `layer/kind of data`. */
  readonly sections = new Map<string, number[]>();
  /** Layers that were made active, in order. */
  readonly layers: number[] = [];
  model: number;
  firmware: number;
  dimensions = [8, 16];
  silent = false;
  /** Changes it still takes before it is unplugged. */
  packets = Infinity;
  /** Sends an unasked report before each answer. */
  chatty = false;
  fault = '';
  private target = '';

  constructor([model, firmware]: readonly [number, number] = GK61) {
    this.model = model;
    this.firmware = firmware;
    const reports = [{ reportId: 0, size: 64 }];
    this.device = new MockHidDevice({ ...USB, productName: 'GK6X' }, [
      {
        info: {
          collections: [
            {
              usagePage: 0xff00,
              usage: 1,
              inputReports: reports,
              outputReports: reports,
              featureReports: [],
            },
          ],
        },
        behavior: {
          onOutput: (id, q, ctx) => {
            if (id || this.silent || !valid(q)) return;
            const [cmd, page] = q;
            const r = new Uint8Array(64);
            r.set([cmd!, page!, 1]);
            if (cmd === Cmd.ASK) {
              if (page === 9) r.set(this.dimensions, 8);
              else if (page === 1) {
                view(r).setUint32(8, this.firmware, true);
                r[13] = 1;
              } else if (page === 8) {
                view(r).setUint32(8, this.model, true);
                view(r).setUint16(14, crc(r.slice(8, 14)), true);
                if (this.fault === 'model') r[14] = r[14]! ^ 1;
              } else return;
            } else if (this.packets-- <= 0) {
              return;
            } else if (cmd === Cmd.LAYER) {
              this.layers.push(page!);
            } else if (cmd === Cmd.CLEAR) {
              this.target = page + '/' + q[2];
              this.sections.set(this.target, []);
            } else {
              const part = this.sections.get(this.target);
              const size = q[cmd === Cmd.LIGHTS ? 5 : 4]!;
              if (!part || view(q).getUint16(2, true) !== part.length || size > 56) return;
              part.push(...q.slice(8, 8 + size));
            }
            if (this.chatty) ctx.emitInput(new Uint8Array(64).fill(0x0c));
            if (this.fault === 'echo') r[1] = 0;
            if (this.fault === 'status') r[2] = 0;
            seal(r);
            if (this.fault === 'crc') r[6] = r[6]! ^ 1;
            ctx.emitInput(this.fault === 'short' ? r.slice(0, 63) : r);
          },
        },
      },
    ]);
  }
}
