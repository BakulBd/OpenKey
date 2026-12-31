import { MockHidDevice } from '@openkey/hid';
import { CLOSE, OPEN, region } from './constants.js';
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
    const { memory } = model;
    const banks = memory.banks;
    const names = Object.keys(banks) as Bank[];
    for (const name of names) {
      const r = region(memory, name)!;
      this.memory.set(name, new Uint8Array(r.stride * r.profiles));
    }
    this.memory.get('firmware')!.set(new TextEncoder().encode(FW_PREFIX + 'Dec 26 2024'));
    const identityBytes = this.memory.get('identity');
    identityBytes?.set([VENDOR_ID, VENDOR_ID >> 8, model.productId, model.productId >> 8]);
    const base = this.memory.get('factory')!.fill(255);
    const usages = model.rows.flatMap((row) => row.map(([usage]) => usage));
    if (!identityBytes) {
      usages.splice(usages.indexOf(0), 1);
      usages.sort((a, b) => a - b).push(0, 135);
    } else {
      for (let i = usages.length; i < 128; i++) base.set([16, 0, 0], i * 3);
    }
    usages.forEach((usage, slot) => {
      const mod = usage >= 0xe0;
      const key = [16, mod ? 1 << (usage - 0xe0) : 0, mod ? 0 : usage];
      base.set(usage ? key : [FN >>> 16, (FN >>> 8) & 255, FN & 255], slot * 3);
    });
    const keys = this.memory.get('keys')!.fill(255);
    for (let p = 0; p < memory.profiles; p++) {
      this.memory.get('settings')![p * banks.settings[2] + 4] = 3 + memory.rateBase;
      const start = p * region(memory, 'keys')!.stride;
      keys.set(base, start);
      if (identityBytes) keys[start + usages.indexOf(0) * 3 + 2] = p * 4 + 1;
      const macros = this.memory.get('macros')!.subarray(p * banks.macros[2]);
      for (let i = 0; i < memory.macros; i++) macros[2 * i] = 64;
      if (identityBytes) macros[66] = 128;
      const travel = this.memory.get('travel')!.subarray(p * banks.travel[2]);
      for (let i = 0; i < (identityBytes ? usages.length : 68); i++) travel.set([3, 0, 69], i * 8);
    }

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
              const bank = names.find((k) => {
                const r = region(memory, k)!;
                return r.get === cmd || r.set === cmd;
              });
              if (!bank || !this.active) return;
              const mem = this.memory.get(bank)!;
              if (at + n > mem.length || (bank === 'firmware' && n !== banks.firmware[2])) return;
              if (cmd === region(memory, bank)!.get) r.set(mem.subarray(at, at + n), 8);
              else {
                if (identityBytes) r.set(b.subarray(8, 8 + n), 8);
                if (!this.frozen.has(cmd)) mem.set(b.subarray(8, 8 + n), at);
              }
            }
            r[3] = checksum(r) ^ Number(this.corrupt.has(cmd));
            ctx.emitInput(r);
          },
        },
      },
    ]);
  }
}
