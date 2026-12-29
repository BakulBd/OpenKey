import { MockHidDevice } from '@openkey/hid';
import { banks, CLOSE, OPEN, STRIDE } from './constants.js';
import type { Bank } from './constants.js';
import { FN, FW_PREFIX, MODELS, VENDOR_ID } from './models.js';
import type { RavenModel } from './models.js';
import { checksum } from './session.js';

export class Raven68Simulator {
  readonly device: MockHidDevice;
  readonly memory = new Map<Bank, Uint8Array>();
  readonly sent: Uint8Array[] = [];
  silent = new Set<number>();
  corrupt = new Set<number>();
  frozen = new Set<number>();
  private active = false;

  constructor(readonly model: RavenModel = MODELS[0]) {
    for (const name of Object.keys(banks) as Bank[]) {
      const size = name === 'factory' ? 2 * STRIDE : name === 'keys' ? 4 * STRIDE : banks[name][2];
      this.memory.set(name, new Uint8Array(size));
    }
    this.memory.get('firmware')!.set(new TextEncoder().encode(FW_PREFIX + 'Dec 26 2024'));
    this.memory.get('settings')!.set([4], 4);
    const base = this.memory.get('factory')!.fill(255);
    // The order of the places is made up. As on the real keyboard, one place (usage 135) has no key.
    const usages = model.rows.flatMap((row) => row.map(([usage]) => usage)).filter(Boolean);
    [...usages.sort((a, b) => a - b), 0, 135].forEach((usage, slot) => {
      const mod = usage >= 0xe0;
      const key = [16, mod ? 1 << (usage - 0xe0) : 0, mod ? 0 : usage];
      base.set(usage ? key : [FN >>> 16, (FN >>> 8) & 255, FN & 255], slot * 3);
    });
    this.memory.get('keys')!.fill(255).set(base);
    for (let i = 0; i < 10; i++) this.memory.get('macros')![2 * i] = 64;
    for (let i = 0; i < 68; i++) this.memory.get('travel')!.set([3, 0, 69], i * 8);

    const report = { reportId: 0, size: 64 };
    const identity = { vendorId: VENDOR_ID, productId: model.productId, productName: model.name };
    this.device = new MockHidDevice(identity, [
      {
        info: {
          collections: [
            {
              usagePage: 1,
              usage: 0,
              inputReports: [report],
              outputReports: [report],
              featureReports: [],
            },
          ],
        },
        behavior: {
          onOutput: (id, b, ctx) => {
            this.sent.push(b.slice());
            const cmd = b[1]!;
            const n = b[4]!;
            const at = b[5]! + 256 * b[6]!;
            if (
              id ||
              b.length !== 64 ||
              b[0] !== 85 ||
              b[2] ||
              b[7] ||
              b[3] !== checksum(b) ||
              n > 56 ||
              this.silent.has(cmd)
            )
              return;
            const r = new Uint8Array(64);
            r.set(b.subarray(0, 8));
            r[0] = 170;
            if (cmd === OPEN || cmd === CLOSE) {
              if (n || at) return;
              this.active = cmd === OPEN;
            } else {
              const bank = (Object.keys(banks) as Bank[]).find(
                (k) => banks[k][0] === cmd || banks[k][1] === cmd,
              );
              if (!bank || !this.active) return;
              const mem = this.memory.get(bank)!;
              if (at + n > mem.length || (bank === 'firmware' && n !== 35)) return;
              if (cmd === banks[bank][0]) r.set(mem.subarray(at, at + n), 8);
              else if (!this.frozen.has(cmd)) mem.set(b.subarray(8, 8 + n), at);
            }
            r[3] = checksum(r) ^ Number(this.corrupt.has(cmd));
            ctx.emitInput(r);
          },
        },
      },
    ]);
  }
}
