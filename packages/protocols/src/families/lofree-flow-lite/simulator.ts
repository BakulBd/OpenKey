import { MockHidDevice } from '@openkey/hid';
import { MAPS, MODES, OPTIONS, REPORT, bank, checkByte, header, record } from './constants.js';
import { baseKey } from './keys.js';
import { identity, physical } from './models.js';

export class FlowLiteSimulator {
  readonly memory = new Uint8Array(16384);
  readonly silent = new Set<number>();
  readonly frozen = new Set<number>();
  readonly device: MockHidDevice;
  model = 1;
  link = 2;
  minor = 0x66;
  mute = false;

  constructor() {
    for (const start of Object.values(MAPS))
      for (const key of physical.keys())
        this.memory.set(start % 1536 ? record(0, 0, 0) : baseKey(key), start + 4 * key);
    for (const mode of MODES.keys()) this.memory.set(record(0, 2, 3), header(mode));
    this.memory.set([...record(0), ...record(1)], 8496);
    for (const { at } of Object.values(OPTIONS)) this.memory.set(record(at === 9408 ? 1 : 0), at);
    for (let i = 0; i < 15; i++) {
      const at = bank(i);
      this.memory.fill(255, at, at + 384);
      this.memory.set([1, 65 + i], at);
      this.memory.set(record(0), at + 31);
    }
    const report = { reportId: REPORT, size: 16 };
    this.device = new MockHidDevice({ ...identity }, [
      {
        info: {
          collections: [
            {
              usagePage: 0xff02,
              usage: 2,
              inputReports: [report],
              outputReports: [{ ...report }],
              featureReports: [],
            },
          ],
        },
        behavior: {
          onOutput: (id, q, ctx) => {
            if (this.mute || id !== REPORT || q.length !== 16 || checkByte(q, id)) return;
            const r = q.slice();
            const at = q[2]! * 256 + q[3]!;
            const n = q[4]! & 127;
            if (q[0] === 1) r.set([1, this.model, this.link], 9);
            else if (q[0] === 0x12) r.set([1, this.minor], 5);
            else if (q[0] === 8 || q[0] === 7) {
              if (this.silent.has(at) || !n || n > 10) return;
              if (q[0] === 8) r.set(this.memory.slice(at, at + n), 5);
              else if (!this.frozen.has(at)) this.memory.set(q.subarray(5, 5 + n), at);
            } else return;
            r[15] = checkByte(r.subarray(0, 15), id);
            ctx.emitInput(r);
          },
        },
      },
    ]);
  }
}
