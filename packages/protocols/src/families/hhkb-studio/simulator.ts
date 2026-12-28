import { MockHidDevice } from '@openkey/hid';
import type { MockContext } from '@openkey/hid';
import {
  ACTIVE,
  PAGE,
  PROFILE_BYTES,
  READ,
  SELECT,
  SIZE,
  TYPE,
  USAGE,
  WRITE,
} from './constants.js';
import { US, studioLayout } from './models.js';

export class HhkbStudioSimulator {
  readonly device: MockHidDevice;
  readonly maps = Array.from({ length: 4 }, () => new Uint8Array(PROFILE_BYTES));
  active = 0;
  silent = false;
  silentProfile = false;
  frozen = false;
  type: string;

  constructor(model = US) {
    this.type = model.type;
    for (const data of this.maps) {
      const view = new DataView(data.buffer);
      for (const key of studioLayout(model).keys)
        if (key.slot >= 0) view.setUint16(key.slot * 2, key.slot === 59 ? 0x5101 : key.usage);
    }
    const report = { reportId: 0, size: SIZE };
    this.device = new MockHidDevice(
      { vendorId: 0x04fe, productId: model.pid, productName: 'HHKB-Studio' },
      [
        {
          info: {
            collections: [
              {
                usagePage: PAGE,
                usage: USAGE,
                featureReports: [],
                inputReports: [report],
                outputReports: [report],
              },
            ],
          },
          behavior: { onOutput: (_, q, ctx) => this.answer(q, ctx) },
        },
      ],
    );
  }

  private answer(q: Uint8Array, ctx: MockContext): void {
    if (this.silent || q.length !== SIZE) return;
    const matches = (prefix: readonly number[]) => prefix.every((b, i) => q[i] === b);
    const r = new Uint8Array(SIZE);
    if (matches(TYPE)) {
      r.set(TYPE.slice(0, 3));
      r.set(new TextEncoder().encode(this.type), 3);
    } else if (matches(ACTIVE)) {
      if (this.silentProfile) return;
      r.set([...ACTIVE, 0, this.active]);
    } else if (matches(SELECT)) {
      this.active = q[4]!;
      r.set([...ACTIVE, 0, this.active]);
      ctx.emitInput(r.slice());
      r.set(q);
    } else {
      const map = this.maps[this.active]!;
      const at = q[1]! * 256 + q[2]!;
      const n = q[3]!;
      if (q[0] === READ) {
        r.set(q.subarray(0, 4));
        r.set(map.subarray(at, at + n), 4);
      } else if (q[0] === WRITE) {
        if (!this.frozen) map.set(q.subarray(4, 4 + n), at);
      } else return;
    }
    ctx.emitInput(r);
  }
}
