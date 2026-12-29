import { MockHidDevice } from '@openkey/hid';
import { regions } from './constants.js';
import type { Region } from './constants.js';
import { key } from './keys.js';
import { matrixLimit, picture } from './glw.js';
import type { GlwBoard } from './glw.js';
import type { Board } from './models.js';
import { airSlots, boards, drawing } from './models.js';
import { sum } from './session.js';

export class MchoseSimulator {
  readonly device: MockHidDevice;
  readonly memory = new Map<Region, Uint8Array>();
  readonly silent = new Set<number>();
  readonly frozen = new Set<number>();
  readonly traffic: Uint8Array[] = [];
  corrupt?: (b: Uint8Array) => Uint8Array;

  constructor(board: Board | GlwBoard = boards[0]!, rotation = 0, vendorPage = false) {
    for (const name of Object.keys(regions) as Region[]) {
      const [, , size, count] = regions[name];
      this.memory.set(name, new Uint8Array(size * count));
    }
    const info = this.memory.get('info')!;
    info.set([board.productId === 0x300d ? 34 : 22, 1]);
    info.set(new TextEncoder().encode('GL8KH-PRO'), 22);
    this.memory.get('profiles')!.set([0, 3, 0, 1, 2, 3]);
    const names = this.memory.get('names')!;
    names.fill(255);
    names.set(new TextEncoder().encode('["One","Two","Three",null]'));
    const bank = this.memory.get('macros')!;
    bank.set([129, 126], 32);
    bank[66] = 128;
    for (let i = 0; i < 16; i++) bank[2 * i] = 64;
    const factory = this.memory.get('original')!;
    const extended = 'picture' in board;
    if (extended) factory.fill(240);
    const keys = extended ? picture(board.picture) : drawing(board);
    let fnSlot: number | undefined;
    keys.forEach(({ usage }, i) => {
      // Only the three function slots are known for Mix. Give the fixture a dense matrix.
      const slot = extended
        ? (i + rotation) % matrixLimit(board)
        : board.productId !== 0x300d
          ? airSlots[i]!
          : i < 3
            ? 92 + i
            : i - 3;
      const action =
        !usage || usage === 255 ? [240, 255, 1] : usage >= 251 ? [240, 0, 0] : key(usage);
      if (extended && usage === 0) fnSlot = slot;
      factory.set(action, 3 * slot);
      for (let p = 0; p < 4; p++)
        this.memory
          .get('travel')!
          .set([160, 2, usage === 57 ? 249 : 149, 0, 9, 0, 9, 0], 1024 * p + 8 * slot);
    });
    for (let p = 0; p < 4; p++) {
      const map = this.memory.get('map')!;
      map.set(factory, 2048 * p);
      if (fnSlot !== undefined) map[2048 * p + 3 * fnSlot + 2] = 4 * p + 1;
      this.memory.get('config')!.set([0, p * 4, 0, 0, 1, 0, 0, 0, 6, 50, 0, 0, 1], 64 * p);
    }
    const reports = [{ reportId: 0, size: 64 }];
    this.device = new MockHidDevice({ ...board, productName: board.model }, [
      {
        info: {
          interfaceNumber: 1,
          collections: [
            {
              usagePage: vendorPage ? 0xff00 : 1,
              usage: vendorPage ? 1 : 0,
              inputReports: reports,
              outputReports: reports,
              featureReports: [],
            },
          ],
        },
        behavior: {
          onOutput: (id, q, ctx) => {
            this.traffic.push(q.slice());
            const cmd = q[1]!;
            if (id || q.length !== 64 || q[0] !== 85 || sum(q) !== q[3] || this.silent.has(cmd))
              return;
            for (const [name, data] of this.memory) {
              const [read, write] = regions[name];
              if (!cmd || (cmd !== read && cmd !== write)) continue;
              const offset = q[5]! + 256 * q[6]! - (name === 'names' ? 336 : 0);
              const length = name === 'info' ? 31 : q[4]!;
              if (length > 56 || offset < 0 || offset + length > data.length) return;
              const b = q.slice();
              b[0] = 170;
              b[4] = length;
              if (cmd === read) b.set(data.subarray(offset, offset + length), 8);
              else if (!this.frozen.has(cmd)) data.set(q.subarray(8, 8 + length), offset);
              b[3] = sum(b);
              ctx.emitInput(this.corrupt ? this.corrupt(b) : b);
              return;
            }
          },
        },
      },
    ]);
  }
}
