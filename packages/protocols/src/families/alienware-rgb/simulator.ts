import type { DeviceIdentity } from '@openkey/core';
import { MockHidDevice } from '@openkey/hid';
import { ALIENWARE_REPORT_BYTES, ALIENWARE_VID } from './driver.js';

/** Software simulator of an Alienware AW410K (`04F2:1968`) RGB mechanical keyboard. */
export class AlienwareSimulator {
  readonly device: MockHidDevice;
  readonly outputs: Uint8Array[] = [];
  readonly features: Uint8Array[] = [];

  constructor(
    identity: DeviceIdentity = {
      vendorId: ALIENWARE_VID,
      productId: 0x1968,
      productName: 'Alienware AW410K',
      manufacturer: 'Alienware',
    },
  ) {
    this.device = new MockHidDevice(
      identity,
      [
        {
          info: {
            collections: [
              {
                usagePage: 0xff00,
                usage: 0x0001,
                inputReports: [{ reportId: 0, size: ALIENWARE_REPORT_BYTES }],
                outputReports: [{ reportId: 0, size: ALIENWARE_REPORT_BYTES }],
                featureReports: [{ reportId: 0, size: ALIENWARE_REPORT_BYTES }],
              },
            ],
          },
          behavior: {
            onOutput: (_id, d) => {
              this.outputs.push(d.slice());
            },
            onFeatureSet: (_id, d) => {
              this.features.push(d.slice());
            },
          },
        },
      ],
      'usb',
    );
  }
}
