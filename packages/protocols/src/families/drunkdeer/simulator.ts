import type { DeviceIdentity } from '@openkey/core';
import { MockHidDevice } from '@openkey/hid';
import {
  DRUNKDEER_REPORT_BYTES,
  DRUNKDEER_REQ_PREFIX,
  DRUNKDEER_RES_PREFIX,
  DdCmd,
} from './constants.js';

/** Simulated DrunkDeer A75 Ultra (`19F5:FB3E`) on 0xFF00 64-byte Interrupt OUT/IN reports. */
export class DrunkDeerSimulator {
  readonly device: MockHidDevice;
  readonly func = new Uint8Array(64 * 4);
  readonly keyColors = new Uint8Array(512 * 4);
  readonly triggers = new Uint8Array(1024 * 4);
  activeProfile = 0;

  constructor(
    identity: DeviceIdentity = {
      vendorId: 0x19f5,
      productId: 0xfb3e,
      productName: 'DrunkDeer A75 Ultra',
    },
    usagePage = 0xff00,
    usage = 0x01,
  ) {
    // Initialize profile 0 defaults: Windows mode (1), 1000 Hz (4), Wave (6), bright 4, speed 2 (4-2=2), rainbow (1)
    this.func[1] = 1; // Windows
    this.func[4] = 4; // 1000 Hz
    this.func[6] = 0; // Win unlocked
    this.func[8] = 6; // Wave
    this.func[9] = 4; // Brightness 4
    this.func[10] = 2; // 4 - speed(2)
    this.func[11] = 0; // Right
    this.func[12] = 1; // Rainbow
    this.func[14] = 160;
    this.func[15] = 80;
    this.func[16] = 255;

    // Default white per-key RGB
    for (let i = 0; i < 82 * 3; i++) this.keyColors[i] = 255;

    // Default 2.00 mm actuation (raw = 199 -> +1 = 200), RT off (mode 0)
    for (let i = 0; i < 128; i++) {
      const b = i * 8;
      this.triggers[b] = 0xa0;
      this.triggers[b + 1] = 0;
      this.triggers[b + 2] = 199;
      this.triggers[b + 3] = 0;
      this.triggers[b + 4] = 19; // 0.20 mm
      this.triggers[b + 5] = 20 << 1;
      this.triggers[b + 6] = 19;
      this.triggers[b + 7] = 20 << 1;
    }

    this.device = new MockHidDevice(identity, [
      {
        info: {
          collections: [
            {
              usagePage,
              usage,
              inputReports: [{ reportId: 0, size: DRUNKDEER_REPORT_BYTES }],
              outputReports: [{ reportId: 0, size: DRUNKDEER_REPORT_BYTES }],
              featureReports: [],
            },
          ],
        },
        behavior: {
          onOutput: (_id, data, ctx) => {
            if (data[0] !== DRUNKDEER_REQ_PREFIX) return;
            const cmd = data[1]!;
            const reply = new Uint8Array(DRUNKDEER_REPORT_BYTES);
            reply[0] = DRUNKDEER_RES_PREFIX;
            reply[1] = cmd;

            if (cmd === DdCmd.GET_INFO) {
              // Firmware version 0x0121
              reply[8] = 0x21;
              reply[9] = 0x01;
              ctx.emitInput(reply);
              return;
            }
            if (cmd === DdCmd.GET_BASE) {
              reply[8] = this.activeProfile;
              ctx.emitInput(reply);
              return;
            }
            if (cmd === DdCmd.GET_FUNC) {
              const len = data[4]!;
              const addr = data[5]! | (data[6]! << 8);
              reply.set(this.func.subarray(addr, addr + len), 8);
              ctx.emitInput(reply);
              return;
            }
            if (cmd === DdCmd.SET_FUNC) {
              const len = data[4]!;
              const addr = data[5]! | (data[6]! << 8);
              this.func.set(data.subarray(8, 8 + len), addr);
              ctx.emitInput(reply);
              return;
            }
            if (cmd === DdCmd.GET_KEY_COLORS) {
              const len = data[4]!;
              const addr = data[5]! | (data[6]! << 8);
              reply.set(this.keyColors.subarray(addr, addr + len), 8);
              ctx.emitInput(reply);
              return;
            }
            if (cmd === DdCmd.SET_KEY_COLORS) {
              const len = data[4]!;
              const addr = data[5]! | (data[6]! << 8);
              this.keyColors.set(data.subarray(8, 8 + len), addr);
              ctx.emitInput(reply);
              return;
            }
            if (cmd === DdCmd.GET_TRIGGER) {
              const len = data[4]!;
              const addr = data[5]! | (data[6]! << 8);
              reply.set(this.triggers.subarray(addr, addr + len), 8);
              ctx.emitInput(reply);
              return;
            }
            if (cmd === DdCmd.SET_TRIGGER) {
              const len = data[4]!;
              const addr = data[5]! | (data[6]! << 8);
              this.triggers.set(data.subarray(8, 8 + len), addr);
              ctx.emitInput(reply);
              return;
            }
            ctx.emitInput(reply);
          },
        },
      },
    ]);
  }
}
