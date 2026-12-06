import type { DeviceIdentity } from '@openkey/core';
import { MockHidDevice } from '@openkey/hid';
import { CORSAIR_BRAGI_USAGE_PAGE, CORSAIR_CUE_USAGE_PAGE, CORSAIR_VID } from './models.js';
import { CORSAIR_CUE_BYTES, CueCmd, CueProp } from './cue.js';
import { BRAGI_WRITE_WIRED, BragiCmd, BragiReg } from './bragi.js';

/** Simulated Corsair K70 RGB MK.2 (`1B1C:1B49`) on Legacy CUE `0xFFC2`. */
export class CorsairCueSimulator {
  readonly device: MockHidDevice;
  softwareControl = false;
  readonly red = new Uint8Array(168);
  readonly green = new Uint8Array(168);
  readonly blue = new Uint8Array(168);
  private staging = new Uint8Array(168);
  framesCommitted = 0;

  constructor(
    identity: DeviceIdentity = {
      vendorId: CORSAIR_VID,
      productId: 0x1b49,
      productName: 'Corsair K70 RGB MK.2',
    },
  ) {
    this.device = new MockHidDevice(identity, [
      {
        info: {
          collections: [
            {
              usagePage: CORSAIR_CUE_USAGE_PAGE,
              usage: 0x04,
              inputReports: [{ reportId: 0, size: CORSAIR_CUE_BYTES }],
              outputReports: [{ reportId: 0, size: CORSAIR_CUE_BYTES }],
              featureReports: [],
            },
          ],
        },
        behavior: {
          onOutput: (_id, data, ctx) => {
            const cmd = data[0];
            if (cmd === CueCmd.READ && data[1] === CueProp.FW_INFO) {
              const r = new Uint8Array(CORSAIR_CUE_BYTES);
              r[0] = CueCmd.READ;
              r[1] = CueProp.FW_INFO;
              r[0x08] = 24; // minor -> 3.24
              r[0x09] = 3; // major
              r[0x0e] = (identity.productId >> 8) & 0xff;
              r[0x0f] = identity.productId & 0xff;
              r[0x14] = 0xc0; // keyboard
              r[0x17] = 0x00; // ANSI
              ctx.emitInput(r);
            } else if (cmd === CueCmd.WRITE && data[1] === CueProp.LIGHTING_CTRL) {
              this.softwareControl = data[2] === 0x02;
            } else if (cmd === CueCmd.STREAM) {
              const pktId = data[1]!;
              const len = data[2]!;
              const off = (pktId - 1) * 60;
              this.staging.set(data.subarray(4, 4 + len), off);
            } else if (cmd === CueCmd.WRITE && data[1] === CueProp.SUBMIT_KB_24) {
              const ch = data[2]!;
              if (ch === 1) this.red.set(this.staging);
              else if (ch === 2) this.green.set(this.staging);
              else if (ch === 3) {
                this.blue.set(this.staging);
                this.framesCommitted++;
              }
            }
          },
        },
      },
    ]);
  }
}

/** Simulated Corsair K100 RGB Optical (`1B1C:1B7C`) on Bragi V2 `0xFF42`. */
export class CorsairBragiSimulator {
  readonly device: MockHidDevice;
  renderMode = 1; // 1 = HW, 2 = SW
  lastFrame = new Uint8Array(0);
  framesCommitted = 0;
  private rxBuf: number[] = [];
  private expectedLen = 0;

  constructor(
    identity: DeviceIdentity = {
      vendorId: CORSAIR_VID,
      productId: 0x1b7c,
      productName: 'Corsair K100 RGB Optical',
    },
    readonly payloadBytes = 1024,
  ) {
    this.device = new MockHidDevice(identity, [
      {
        info: {
          collections: [
            {
              usagePage: CORSAIR_BRAGI_USAGE_PAGE,
              usage: 0x01,
              inputReports: [{ reportId: 0, size: payloadBytes }],
              outputReports: [{ reportId: 0, size: payloadBytes }],
              featureReports: [],
            },
          ],
        },
        behavior: {
          onOutput: (_id, data, ctx) => {
            if (data[0] !== BRAGI_WRITE_WIRED) return;
            const cmd = data[1];
            const reply = new Uint8Array(payloadBytes);
            reply[0] = 0x00;
            reply[1] = cmd!;
            reply[2] = 0x00; // OK

            if (cmd === BragiCmd.GET && data[2] === BragiReg.LAYOUT) {
              reply[3] = 0x01; // ANSI
              ctx.emitInput(reply);
            } else if (cmd === BragiCmd.GET) {
              ctx.emitInput(reply);
            } else if (cmd === BragiCmd.SET && data[2] === BragiReg.MODE) {
              this.renderMode = data[4]!;
              ctx.emitInput(reply);
            } else if (cmd === BragiCmd.START_TX) {
              this.rxBuf = [];
              this.expectedLen = 0;
              ctx.emitInput(reply);
            } else if (cmd === BragiCmd.BLK_W1) {
              this.expectedLen = data[3]! | (data[4]! << 8);
              const take = Math.min(this.expectedLen, payloadBytes - 7);
              this.rxBuf.push(...data.subarray(7, 7 + take));
              ctx.emitInput(reply);
            } else if (cmd === BragiCmd.BLK_WN) {
              const rem = Math.max(0, this.expectedLen - this.rxBuf.length);
              const take = Math.min(rem, payloadBytes - 3);
              this.rxBuf.push(...data.subarray(3, 3 + take));
            } else if (cmd === BragiCmd.STOP_TX) {
              this.lastFrame = Uint8Array.from(this.rxBuf);
              this.framesCommitted++;
              ctx.emitInput(reply);
            }
          },
        },
      },
    ]);
  }
}
