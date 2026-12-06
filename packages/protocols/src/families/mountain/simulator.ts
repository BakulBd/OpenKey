import type { DeviceIdentity } from '@openkey/core';
import { MockHidDevice } from '@openkey/hid';
import { MOUNTAIN_REPORT_BYTES, MOUNTAIN_VID, mountainModel } from './constants.js';

export class MountainEverestSimulator {
  readonly device: MockHidDevice;
  readonly packets: Uint8Array[] = [];

  constructor(
    identity: DeviceIdentity = {
      vendorId: MOUNTAIN_VID,
      productId: 0x0001,
      productName: 'Mountain Everest Max',
    },
  ) {
    const m = mountainModel(identity.productId);
    const is60 = m?.generation === 'everest60';
    this.device = new MockHidDevice(identity, [
      {
        info: {
          interfaceNumber: is60 ? 2 : 3,
          collections: [
            {
              usagePage: m?.usagePage ?? 0xff00,
              usage: 0x01,
              inputReports: [{ reportId: 0, size: MOUNTAIN_REPORT_BYTES }],
              outputReports: is60 ? [] : [{ reportId: 0, size: MOUNTAIN_REPORT_BYTES }],
              featureReports: is60 ? [{ reportId: 0, size: MOUNTAIN_REPORT_BYTES }] : [],
            },
          ],
        },
        behavior: {
          onOutput: (_id, d) => {
            this.packets.push(d.slice());
          },
          onFeatureSet: (_id, d) => {
            this.packets.push(d.slice());
          },
          onFeatureGet: () => new Uint8Array(MOUNTAIN_REPORT_BYTES),
        },
      },
    ]);
  }
}
