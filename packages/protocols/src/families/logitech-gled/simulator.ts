import type { DeviceIdentity } from '@openkey/core';
import { MockHidDevice } from '@openkey/hid';
import {
  LOGITECH_GLED_REPORT_LONG,
  LOGITECH_GLED_REPORT_SHORT,
  LOGITECH_VID,
} from './constants.js';

/** Software simulator of a Logitech G810 Orion Spectrum (`046D:C331`) wired RGB keyboard. */
export class LogitechGledSimulator {
  readonly device: MockHidDevice;
  readonly packets: { reportId: number; data: Uint8Array }[] = [];

  constructor(
    identity: DeviceIdentity = {
      vendorId: LOGITECH_VID,
      productId: 0xc331,
      productName: 'Logitech Gaming Keyboard G810',
      manufacturer: 'Logitech',
    },
  ) {
    this.device = new MockHidDevice(
      identity,
      [
        {
          info: {
            collections: [
              {
                usagePage: 0xff43,
                usage: 0x0202,
                inputReports: [{ reportId: LOGITECH_GLED_REPORT_SHORT, size: 19 }],
                outputReports: [
                  { reportId: LOGITECH_GLED_REPORT_SHORT, size: 19 },
                  { reportId: LOGITECH_GLED_REPORT_LONG, size: 63 },
                ],
                featureReports: [],
              },
            ],
          },
          behavior: {
            onOutput: (reportId, data) => {
              this.packets.push({ reportId, data: data.slice() });
            },
          },
        },
      ],
      'usb',
    );
  }
}
