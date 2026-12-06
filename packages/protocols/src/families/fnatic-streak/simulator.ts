import type { DeviceIdentity } from '@openkey/core';
import { MockHidDevice } from '@openkey/hid';
import { FNATIC_REPORT_BYTES, FNATIC_VID } from './constants.js';

export class FnaticStreakSimulator {
  readonly device: MockHidDevice;
  readonly packets: Uint8Array[] = [];

  constructor(
    identity: DeviceIdentity = {
      vendorId: FNATIC_VID,
      productId: 0x0102,
      productName: 'Fnatic miniSTREAK',
    },
  ) {
    this.device = new MockHidDevice(identity, [
      {
        info: {
          interfaceNumber: 1,
          collections: [
            {
              usagePage: 0xff00,
              usage: 0x01,
              inputReports: [{ reportId: 0, size: FNATIC_REPORT_BYTES }],
              outputReports: [{ reportId: 0, size: FNATIC_REPORT_BYTES }],
              featureReports: [],
            },
          ],
        },
        behavior: {
          onOutput: (_id, d) => {
            this.packets.push(d.slice());
          },
        },
      },
    ]);
  }
}
