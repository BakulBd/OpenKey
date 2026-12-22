import { MockHidDevice } from '@openkey/hid';

/** A Cooler Master keyboard's vendor channel: answers every packet, the first with its firmware. */
export class CoolerMasterSimulator {
  readonly writes: Uint8Array[] = [];
  readonly channel = {
    usagePage: 0xff00,
    usage: 1,
    inputReports: [{ reportId: 0, size: 64 }],
    outputReports: [{ reportId: 0, size: 64 }],
    featureReports: [],
  };
  readonly device: MockHidDevice;

  constructor(productId = 0x0067, productName = 'Cooler Master keyboard', firmware = 'V1.01.00') {
    const firstGeneration = productId === 0x3b || productId === 0x3c;
    this.device = new MockHidDevice({ vendorId: 0x2516, productId, productName }, [
      {
        info: { collections: [this.channel] },
        behavior: {
          onOutput: (_id, data, ctx) => {
            this.writes.push(data.slice());
            const reply = new Uint8Array(64);
            if (this.writes.length === 1)
              for (let i = 0; i < firmware.length; i++)
                reply[firstGeneration ? 4 + i : 8 + i * 2] = firmware.charCodeAt(i);
            ctx.emitInput(reply);
          },
        },
      },
    ]);
  }
}
