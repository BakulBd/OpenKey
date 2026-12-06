import type { DeviceIdentity } from '@openkey/core';
import { MockHidDevice } from '@openkey/hid';
import {
  MADLIONS_KNOWN_VERSION,
  MADLIONS_REPORT_SIZE,
  MADLIONS_USAGE,
  MADLIONS_USAGE_PAGE,
  MADLIONS_VID,
  MAD_VENDOR_PREFIX,
  MadCmd,
  MadLightSub,
  MadSub,
} from './constants.js';

/** Software simulator of a MADLIONS MAD68 HE RGB (`373B:1058`, protocol v9). */
export class MadlionsSimulator {
  readonly device: MockHidDevice;
  readonly cols = 15;
  readonly rows = 5;
  readonly actuation = new Uint16Array(75).fill(150); // 1.50 mm
  readonly rtEnabled = new Uint8Array(75).fill(0);
  readonly rtRelease = new Uint16Array(75).fill(20); // 0.20 mm
  readonly rtPress = new Uint16Array(75).fill(20);
  readonly keymap = new Map<string, number>();
  readonly perKey = new Map<number, [number, number, number]>();
  light = { effect: 3, speed: 2, r: 0, g: 220, b: 255, brightness: 180 };
  winLock = false;
  gameMode = false;

  constructor(
    identity: DeviceIdentity = {
      vendorId: MADLIONS_VID,
      productId: 0x1058,
      productName: 'MAD68 HE RGB',
      manufacturer: 'MADLIONS',
    },
  ) {
    this.device = new MockHidDevice(
      identity,
      [
        {
          info: {
            collections: [
              {
                usagePage: MADLIONS_USAGE_PAGE,
                usage: MADLIONS_USAGE,
                inputReports: [{ reportId: 0, size: MADLIONS_REPORT_SIZE }],
                outputReports: [{ reportId: 0, size: MADLIONS_REPORT_SIZE }],
                featureReports: [],
              },
            ],
          },
          behavior: {
            onOutput: (_id, d, ctx) => {
              const r = new Uint8Array(MADLIONS_REPORT_SIZE);
              r.set(d.subarray(0, 8));
              const cmd = d[0]!;
              if (cmd === MadCmd.GET_PROTOCOL_VERSION) {
                r[1] = 0;
                r[2] = MADLIONS_KNOWN_VERSION;
              } else if (cmd === MadCmd.GET_LAYER_COUNT) {
                r[1] = 4;
              } else if (cmd === MadCmd.GET_KEYCODE) {
                const k = `${d[1]}:${d[2]}:${d[3]}`;
                const code = this.keymap.get(k) ?? 4;
                r[4] = (code >> 8) & 0xff;
                r[5] = code & 0xff;
              } else if (cmd === MadCmd.SET_KEYCODE) {
                const k = `${d[1]}:${d[2]}:${d[3]}`;
                this.keymap.set(k, (d[4]! << 8) | d[5]!);
              } else if (cmd === MadCmd.CUSTOM_GET && d[1] === MadLightSub.GLOBAL) {
                r[2] = this.light.effect;
                r[4] = this.light.speed;
                r[5] = this.light.r;
                r[6] = this.light.g;
                r[7] = this.light.b;
                r[8] = this.light.brightness;
              } else if (cmd === MadCmd.CUSTOM_SET && d[1] === MadLightSub.GLOBAL) {
                this.light = {
                  effect: d[2]!,
                  speed: d[4]!,
                  r: d[5]!,
                  g: d[6]!,
                  b: d[7]!,
                  brightness: d[8]!,
                };
              } else if (cmd === MadCmd.CUSTOM_GET && d[1] === MadLightSub.PER_KEY_GET) {
                const row = d[2]!;
                const col = d[3]!;
                const count = d[4]!;
                for (let i = 0; i < count; i++) {
                  const [cr, cg, cb] = this.perKey.get(row * this.cols + col + i) ?? [0, 0, 0];
                  r[5 + i * 3] = cr;
                  r[5 + i * 3 + 1] = cg;
                  r[5 + i * 3 + 2] = cb;
                }
              } else if (cmd === MadCmd.CUSTOM_SET && d[1] === MadLightSub.PER_KEY_SET) {
                const row = d[2]!;
                const col = d[3]!;
                const count = d[4]!;
                for (let i = 0; i < count; i++) {
                  this.perKey.set(row * this.cols + col + i, [
                    d[5 + i * 3]!,
                    d[5 + i * 3 + 1]!,
                    d[5 + i * 3 + 2]!,
                  ]);
                }
              } else if (cmd === MadCmd.GET_KEYBOARD_VALUE && d[1] === MAD_VENDOR_PREFIX) {
                const sub = d[2]!;
                const off = (d[5]! << 8) | d[6]!;
                const count = d[7]!;
                if (sub === MadSub.BULK_ACTUATION) {
                  for (let i = 0; i < count && off + i < 75; i++) {
                    const v = this.actuation[off + i]!;
                    r[8 + i * 2] = (v >> 8) & 0xff;
                    r[8 + i * 2 + 1] = v & 0xff;
                  }
                } else if (sub === MadSub.BULK_RT) {
                  for (let i = 0; i < count && off + i < 75; i++) {
                    const b = 8 + i * 5;
                    r[b] = this.rtEnabled[off + i]!;
                    r[b + 1] = (this.rtRelease[off + i]! >> 8) & 0xff;
                    r[b + 2] = this.rtRelease[off + i]! & 0xff;
                    r[b + 3] = (this.rtPress[off + i]! >> 8) & 0xff;
                    r[b + 4] = this.rtPress[off + i]! & 0xff;
                  }
                }
              } else if (cmd === MadCmd.SET_KEYBOARD_VALUE && d[1] === MAD_VENDOR_PREFIX) {
                const sub = d[2]!;
                if (sub === MadSub.BULK_ACTUATION) {
                  const off = (d[5]! << 8) | d[6]!;
                  if (off < 75) this.actuation[off] = (d[9]! << 8) | d[10]!;
                } else if (sub === MadSub.BULK_RT) {
                  const off = (d[5]! << 8) | d[6]!;
                  if (off < 75) {
                    this.rtEnabled[off] = d[9]!;
                    this.rtRelease[off] = (d[10]! << 8) | d[11]!;
                    this.rtPress[off] = (d[12]! << 8) | d[13]!;
                  }
                } else if (sub === MadSub.FEATURES) {
                  this.winLock = d[6]! !== 0;
                } else if (sub === MadSub.GAME_MODE) {
                  this.gameMode = d[3]! !== 0;
                }
              }
              ctx.emitInput(r);
            },
          },
        },
      ],
      'usb',
    );
  }
}
