import { MockHidDevice } from '@openkey/hid';

/** Synthetic responses only. The two receiver interfaces follow the issue #20 descriptor summary. */
export class CrsSimulator {
  readonly device: MockHidDevice;
  battery = 65;
  mode: number;
  readonly leds = new Uint8Array(324);
  constructor(receiver = true) {
    this.mode = receiver ? 1 : 3;
    this.device = new MockHidDevice(
      {
        vendorId: 0x1a2c,
        productId: receiver ? 0x8fff : 0xa036,
        productName: receiver ? '2.4 Wireless Device' : 'AK820',
      },
      [
        {
          info: {
            collections: [
              {
                usagePage: 12,
                usage: 1,
                inputReports: [{ reportId: 3, size: 2 }],
                outputReports: [],
                featureReports: [],
              },
              {
                usagePage: 0xff01,
                usage: 0xff01,
                inputReports: [{ reportId: 6, size: 3 }],
                outputReports: [],
                featureReports: [],
              },
            ],
          },
          behavior: {},
        },
        {
          info: {
            collections: [
              {
                usagePage: 0xff02,
                usage: 2,
                inputReports: [{ reportId: 0, size: 64 }],
                outputReports: [{ reportId: 0, size: 64 }],
                featureReports: [],
              },
            ],
          },
          behavior: {
            onOutput: (id, data, ctx) => {
              if (
                id ||
                data.length !== 64 ||
                ![0xaa, 0x55, 0xcc, 0x33].every((v, i) => data[i] === v)
              )
                throw new Error('Invalid CRS report');
              const op = data[4]!;
              if (op === 0x0e) {
                const reply = new Uint8Array(64);
                reply.set([0xaa, 0x55, 0xcc, 0x33, 0x0e, this.battery, this.mode]);
                ctx.emitInput(reply);
              } else if (op >= 0xf6 && op <= 0xfb) {
                this.leds.set(data.subarray(5, 59), (op - 0xf6) * 54);
              } else if (![7, 9, 11].includes(op)) throw new Error('Unexpected CRS command');
            },
          },
        },
      ],
      receiver ? '2.4ghz' : 'usb',
    );
  }
}
