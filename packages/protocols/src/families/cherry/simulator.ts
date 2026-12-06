import type { DeviceIdentity } from '@openkey/core';
import { MockHidDevice } from '@openkey/hid';
import {
  CHERRY_COLOR_BYTES,
  CHERRY_REPORT_BYTES,
  CHERRY_REPORT_ID,
  CHERRY_USAGE_PAGE,
  CHERRY_VENDOR_ID,
  CherryCmd,
  CherryParam,
} from './constants.js';

export class CherrySimulator {
  readonly device: MockHidDevice;
  readonly packets: Uint8Array[] = [];
  lastModeEx: Uint8Array | null = null;
  pollingCode = 0x03;
  readonly colors = new Uint8Array(CHERRY_COLOR_BYTES);
  sessionDepth = 0;

  constructor(
    identity: DeviceIdentity = {
      vendorId: CHERRY_VENDOR_ID,
      productId: 0x0079,
      productName: 'CHERRY MX Board 3.0S RGB',
    },
  ) {
    this.device = new MockHidDevice(identity, [
      {
        info: {
          interfaceNumber: 1,
          collections: [
            {
              usagePage: CHERRY_USAGE_PAGE,
              usage: 0x01,
              inputReports: [{ reportId: CHERRY_REPORT_ID, size: CHERRY_REPORT_BYTES }],
              outputReports: [{ reportId: CHERRY_REPORT_ID, size: CHERRY_REPORT_BYTES }],
              featureReports: [],
            },
          ],
        },
        behavior: {
          onOutput: (_id, d, ctx) => {
            this.packets.push(d.slice());
            const cmd = d[2]!;
            if (cmd === CherryCmd.BEGIN) this.sessionDepth++;
            else if (cmd === CherryCmd.END) this.sessionDepth = Math.max(0, this.sessionDepth - 1);
            else if (cmd === CherryCmd.SET_PARAMETER) {
              const param = d[4]!;
              if (param === CherryParam.MODE_EX) this.lastModeEx = d.subarray(7, 16).slice();
              else if (param === CherryParam.POLLING_RATE) this.pollingCode = d[7]!;
            } else if (cmd === CherryCmd.WRITE_CUSTOM_COLOR) {
              const size = d[3]!;
              const off = d[4]! | (d[5]! << 8);
              if (off + size <= this.colors.length) {
                this.colors.set(d.subarray(7, 7 + size), off);
              }
            }
            ctx.emitInput(d.slice());
          },
        },
      },
    ]);
  }
}
