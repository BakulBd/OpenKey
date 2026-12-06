import type { DeviceIdentity } from '@openkey/core';
import { MockHidDevice } from '@openkey/hid';
import {
  GMK87_PAYLOAD_BYTES,
  GMK87_PID_WIRED,
  GMK87_REPORT_ID,
  GMK87_USAGE_PAGE,
  GMK87_VID,
  GmkCmd,
} from './codec.js';

/** Software simulator of a Zuoya GMK87 wired/wireless LCD keyboard (`320F:5055`). */
export class Gmk87Simulator {
  readonly device: MockHidDevice;
  readonly commands: number[] = [];
  lastConfig: Uint8Array | null = null;
  frameBytesReceived = 0;

  constructor(
    identity: DeviceIdentity = {
      vendorId: GMK87_VID,
      productId: GMK87_PID_WIRED,
      productName: 'GMK87 Keyboard',
      manufacturer: 'Zuoya',
    },
  ) {
    this.device = new MockHidDevice(
      identity,
      [
        {
          info: {
            collections: [
              {
                usagePage: GMK87_USAGE_PAGE,
                usage: 0x0092,
                inputReports: [{ reportId: GMK87_REPORT_ID, size: 7 }],
                outputReports: [{ reportId: GMK87_REPORT_ID, size: GMK87_PAYLOAD_BYTES }],
                featureReports: [],
              },
            ],
          },
          behavior: {
            onOutput: (id, d, ctx) => {
              if (id !== GMK87_REPORT_ID || d.length < 7) return;
              const cmd = d[2]!;
              const len = d[3]!;
              this.commands.push(cmd);
              if (cmd === GmkCmd.CONFIG) this.lastConfig = d.slice(7, 7 + len);
              if (cmd === GmkCmd.FRAME_DATA) this.frameBytesReceived += len;
              const ack = new Uint8Array(7);
              ack[0] = d[0]!;
              ack[1] = d[1]!;
              ack[2] = cmd;
              ctx.emitInput(ack);
            },
          },
        },
      ],
      'usb',
    );
  }
}
