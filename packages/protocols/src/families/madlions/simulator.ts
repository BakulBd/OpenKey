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

/** Key codes of the first layer, row by row; 0 where the matrix has no key. */
const FACTORY = [
  [41, 30, 31, 32, 33, 34, 35, 36, 37, 38, 39, 45, 46, 42, 73],
  [43, 20, 26, 8, 21, 23, 28, 24, 12, 18, 19, 47, 48, 49, 76],
  [57, 4, 22, 7, 9, 10, 11, 13, 14, 15, 51, 52, 0, 40, 75],
  [225, 0, 29, 27, 6, 25, 5, 17, 16, 54, 55, 56, 229, 82, 78],
  [224, 227, 226, 0, 0, 0, 44, 0, 0, 230, 0x5221, 228, 80, 81, 79],
];
const corrected = (v: number) => Math.round(255 * (v / 255) ** 2.2);

/**
 * Software simulator of a MADLIONS MAD68 HE RGB (`373B:1058`, protocol v9). It copies what
 * madlions-control found on the real one: empty places in the matrix, colours that read back
 * corrected for the LEDs, brightness above 210 ignored, and colours ignored while the light is off.
 */
export class MadlionsSimulator {
  readonly device: MockHidDevice;
  readonly cols = 15;
  readonly rows = 5;
  readonly actuation = new Uint16Array(75).fill(150); // 1.50 mm
  readonly rtEnabled = new Uint8Array(75).fill(0);
  readonly rtRelease = new Uint16Array(75).fill(20); // 0.20 mm
  readonly rtPress = new Uint16Array(75).fill(20);
  /** Places whose last write asked for storage. */
  readonly stored = new Set<string>();
  readonly keymap = new Map<string, number>(
    FACTORY.flatMap((row, r) => row.map((code, c): [string, number] => [`0:${r}:${c}`, code])),
  );
  /** What the LEDs were told to show, uncorrected. */
  readonly perKey = new Map<number, [number, number, number]>();
  light = { effect: 13, speed: 128, r: 0, g: 220, b: 255, brightness: 180 };
  /** Light area, WASD swap, Mac mode, Win lock, all keys at once. */
  features = [1, 0, 1, 0, 1];
  gameMode = 0;
  deadBand = [0, 10, 0, 10];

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
                const code = this.keymap.get(k) ?? 1;
                r[4] = (code >> 8) & 0xff;
                r[5] = code & 0xff;
              } else if (cmd === MadCmd.SET_KEYCODE) {
                const k = `${d[1]}:${d[2]}:${d[3]}`;
                this.keymap.set(k, (d[4]! << 8) | d[5]!);
              } else if (cmd === MadCmd.CUSTOM_GET && d[1] === MadLightSub.GLOBAL) {
                r[2] = this.light.effect;
                r[4] = this.light.speed;
                r[5] = corrected(this.light.r);
                r[6] = corrected(this.light.g);
                r[7] = corrected(this.light.b);
                r[8] = this.light.brightness;
              } else if (cmd === MadCmd.CUSTOM_SET && d[1] === MadLightSub.GLOBAL) {
                if (d[2] === 0) this.light.effect = 0;
                else
                  this.light = {
                    effect: d[2]!,
                    speed: d[4]!,
                    r: d[5]!,
                    g: d[6]!,
                    b: d[7]!,
                    brightness: d[8]! > 210 ? this.light.brightness : d[8]!,
                  };
              } else if (cmd === MadCmd.CUSTOM_GET && d[1] === MadLightSub.PER_KEY_GET) {
                const row = d[2]!;
                const col = d[3]!;
                const count = d[4]!;
                for (let i = 0; i < count; i++) {
                  const [cr, cg, cb] = this.perKey.get(row * this.cols + col + i) ?? [0, 0, 0];
                  r.set([cr, cg, cb].map(corrected), 5 + i * 3);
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
                } else {
                  r.fill(0, 3);
                  if (sub === MadSub.FEATURES) r.set(this.features, 3);
                  if (sub === MadSub.GAME_MODE) r[3] = this.gameMode;
                  if (sub === MadSub.DEAD_BAND) r.set(this.deadBand, 3);
                }
              } else if (cmd === MadCmd.SET_KEYBOARD_VALUE && d[1] === MAD_VENDOR_PREFIX) {
                const sub = d[2]!;
                const off = (d[5]! << 8) | d[6]!;
                for (let i = 0; i < d[7]! && off + i < 75; i++) {
                  if (sub === MadSub.BULK_ACTUATION)
                    this.actuation[off + i] = (d[9 + i * 2]! << 8) | d[10 + i * 2]!;
                  else if (sub === MadSub.BULK_RT) {
                    const at = 9 + i * 5;
                    this.rtEnabled[off + i] = d[at]!;
                    this.rtRelease[off + i] = (d[at + 1]! << 8) | d[at + 2]!;
                    this.rtPress[off + i] = (d[at + 3]! << 8) | d[at + 4]!;
                  } else break;
                  if (d[8] === 3) this.stored.add(`${sub}:${off + i}`);
                }
                if (sub === MadSub.FEATURES) this.features = [...d.subarray(3, 8)];
                if (sub === MadSub.GAME_MODE) this.gameMode = d[3]!;
                if (sub === MadSub.DEAD_BAND) this.deadBand = [...d.subarray(3, 7)];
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
