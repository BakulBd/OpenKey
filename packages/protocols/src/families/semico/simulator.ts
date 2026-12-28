import { MockHidDevice } from '@openkey/hid';
import { AK992, REPORT_BYTES, REPORT_ID } from './protocol.js';

/** The config channel of the AK992 (or the AK820): feature report 7 on FF01:0001; every packet is kept for tests. */
export class SemicoSimulator {
  readonly device: MockHidDevice;
  readonly packets: Uint8Array[] = [];
  /** Packets that came as output reports (the F2067). */
  readonly outputs: Uint8Array[] = [];

  constructor({ vendorId, productId }: { vendorId: number; productId: number } = AK992) {
    this.device = new MockHidDevice(
      {
        vendorId,
        productId,
        productName: 'Gaming Keyboard',
        manufacturer: 'SEMICO',
      },
      [
        {
          info: {
            collections: [
              {
                usagePage: 0x01,
                usage: 0x06,
                inputReports: [],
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
                usagePage: 0xff01,
                usage: 0x01,
                inputReports: [],
                outputReports: [{ reportId: REPORT_ID, size: REPORT_BYTES }],
                featureReports: [{ reportId: REPORT_ID, size: REPORT_BYTES }],
              },
            ],
          },
          behavior: {
            onFeatureSet: (_id, d) => void this.packets.push(d),
            onOutput: (_id, d) => void this.outputs.push(d),
          },
        },
      ],
    );
  }
}
