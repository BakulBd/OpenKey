import { MockHidDevice } from '@openkey/hid';
import { INTERFACE, MODEL, PAYLOAD_BYTES } from './constants.js';
import { ANNEPRO2_MODELS } from './models.js';

export class AnnePro2Simulator {
  readonly device: MockHidDevice;
  readonly pixels = new Uint8Array(210);
  silent = false;
  private readonly pending = new Uint8Array(210);
  private next = 0;

  constructor(model: { vendorId: number; productId: number } = ANNEPRO2_MODELS[0]) {
    this.device = new MockHidDevice({ ...model, productName: MODEL }, [
      {
        info: {
          interfaceNumber: INTERFACE,
          collections: [
            {
              // No usage is documented. These mock placeholders never select the interface.
              usagePage: 0,
              usage: 0,
              inputReports: [],
              featureReports: [],
              outputReports: [{ reportId: 0, size: PAYLOAD_BYTES }],
            },
          ],
        },
        behavior: {
          onOutput: (id, data) => {
            if (this.silent || id !== 0 || data.length !== 63) return;
            if (data[3] === 0x50) this.next = 0;
            const length = this.next === 4 ? 6 : 51;
            const header = [123, 16, 65, 0x50 + this.next, length + 4, 0, 0, 125, 32, 3, 255, 2];
            if (!header.every((v, i) => data[i] === v)) return;
            this.pending.set(data.subarray(12, 12 + length), this.next * 51);
            if (++this.next === 5) {
              this.pixels.set(this.pending);
              this.next = 0;
            }
          },
        },
      },
    ]);
  }
}
