import type { DeviceIdentity, Rgb } from '@openkey/core';
import { MockHidDevice } from '@openkey/hid';
import { ASUS_REPORT_BYTES, ASUS_USAGE_PAGE, ASUS_VID } from './models.js';

/** Simulated ASUS ROG Azoth USB (`0B05:1A83`) on 0xFF00 64-byte Output/Input reports. */
export class AsusRogSimulator {
  readonly device: MockHidDevice;
  mode = 4;
  speed = 30;
  brightness = 4;
  colorMode = 1;
  direction = 0;
  savedCount = 0;
  readonly perKey = new Map<number, Rgb>();

  constructor(
    identity: DeviceIdentity = {
      vendorId: ASUS_VID,
      productId: 0x1a83,
      productName: 'ROG AZOTH',
    },
  ) {
    this.device = new MockHidDevice(identity, [
      {
        info: {
          collections: [
            {
              usagePage: ASUS_USAGE_PAGE,
              usage: 0x01,
              inputReports: [{ reportId: 0, size: ASUS_REPORT_BYTES }],
              outputReports: [{ reportId: 0, size: ASUS_REPORT_BYTES }],
              featureReports: [],
            },
          ],
        },
        behavior: {
          onOutput: (_id, data, ctx) => {
            const reply = new Uint8Array(ASUS_REPORT_BYTES);
            reply[0] = data[0]!;
            reply[1] = data[1]!;

            if (data[0] === 0x12 && data[1] === 0x00) {
              // Firmware version 04.01.02 (reversed bytes at [5,4,3] for Azoth)
              reply[3] = 0x02;
              reply[4] = 0x01;
              reply[5] = 0x04;
              ctx.emitInput(reply);
            } else if (data[0] === 0x51 && data[1] === 0x2c) {
              this.mode = data[2]!;
              if (data[3] === 0x00 || data[3] === 0x02) {
                this.speed = data[4]!;
                this.brightness = data[5]!;
                this.colorMode = data[6]!;
                this.direction = data[7]!;
              }
              ctx.emitInput(reply);
            } else if (data[0] === 0x50 && data[1] === 0x55) {
              this.savedCount++;
              ctx.emitInput(reply);
            } else if (data[0] === 0xc0 && data[1] === 0x81) {
              const count = data[2]!;
              for (let j = 0; j < count; j++) {
                this.perKey.set(data[4 + j * 4]!, {
                  r: data[5 + j * 4]!,
                  g: data[6 + j * 4]!,
                  b: data[7 + j * 4]!,
                });
              }
              ctx.emitInput(reply);
            }
          },
        },
      },
    ]);
  }
}
