import type { DeviceIdentity } from '@openkey/core';
import { MockHidDevice } from '@openkey/hid';
import {
  Kb2Cmd,
  Kb2KeyField,
  Kb2Order,
  Kb2TouchMode,
  SPARKLINK_DEADZONE_QUERY,
  SPARKLINK_HEADER,
  SPARKLINK_POLLING_QUERY,
  SPARKLINK_PROFILE_QUERY,
  SPARKLINK_REPORT_SIZE,
  SPARKLINK_USAGE,
  SPARKLINK_USAGE_PAGE,
} from './constants.js';
import {
  decodeSparkLinkDb,
  decodeSparkLinkPrgb,
  encodeSparkLinkDb,
  encodeSparkLinkPrgb,
  sparkLinkChecksum,
} from './codec.js';
import type { SparkLinkGlobalDb, SparkLinkPrgb } from './codec.js';

/**
 * Software simulator of a Royal Kludge C87 HE (`1CA2:1607`, SparkLink KB2 protocol).
 * Emulates `SYNC`, `CMD` (version, travel, polling rate 125–8000 Hz, profiles 0–3, deadzone),
 * `DEFKEY`, `DB` (exact microns), `KEY` (FN0/FN1 + DB0 + MODE + RT press/release), `PRGB`, and `KRGB`.
 */
export class SparkLinkSimulator {
  readonly device: MockHidDevice;
  readonly writes: number[] = [];
  pollingRateCode = 0; // 8000 Hz
  profile = 0;
  topDeadZone = false;
  db: SparkLinkGlobalDb = { globalTouchTravelMm: 2.0, pressDeadMm: 0.2, releaseDeadMm: 0.2 };
  prgb: SparkLinkPrgb = {
    colors: [
      { r: 255, g: 0, b: 0 },
      { r: 0, g: 255, b: 0 },
      { r: 127, g: 127, b: 0 },
      { r: 0, g: 0, b: 255 },
      { r: 127, g: 0, b: 127 },
      { r: 0, g: 127, b: 127 },
      { r: 127, g: 127, b: 127 },
    ],
    lightSwitch: true,
    forward: true,
    superResponse: false,
    brightness: 3,
    mode: 1,
    speed: 3,
    sleepDelay: 2,
    staticLightMode: 0,
  };
  readonly keyFields = new Map<string, number>();
  readonly keyRgb = new Map<number, [number, number, number]>();
  lastSocd: Uint8Array | null = null;
  lastMt: Uint8Array | null = null;
  lastTgl: Uint8Array | null = null;
  lastDks: Uint8Array | null = null;

  constructor(
    identity: DeviceIdentity = {
      vendorId: 0x1ca2,
      productId: 0x1607,
      productName: 'RK-C87',
      manufacturer: 'Royal Kludge',
    },
  ) {
    // Seed default actuation / keycodes for standard HID keys 4..100.
    for (let k = 4; k <= 100; k++) {
      this.keyFields.set(`${k}:${Kb2KeyField.FN0}`, k);
      this.keyFields.set(`${k}:${Kb2KeyField.FN1}`, k);
      this.keyFields.set(`${k}:${Kb2KeyField.DB0}`, 2000);
      this.keyFields.set(`${k}:${Kb2KeyField.MODE}`, Kb2TouchMode.GLOBAL << 4);
      this.keyFields.set(`${k}:${Kb2KeyField.RT_PRESS}`, 200);
      this.keyFields.set(`${k}:${Kb2KeyField.RT_RELEASE}`, 200);
      this.keyRgb.set(k, [0x40, 0x80, 0xff]);
    }

    this.device = new MockHidDevice(
      identity,
      [
        {
          info: {
            collections: [
              {
                usagePage: 0x01,
                usage: 0x06,
                inputReports: [],
                outputReports: [],
                featureReports: [],
              },
            ],
          },
          behavior: {},
        },
        {
          info: {
            collections: [
              {
                usagePage: SPARKLINK_USAGE_PAGE,
                usage: SPARKLINK_USAGE,
                inputReports: [{ reportId: 0, size: SPARKLINK_REPORT_SIZE }],
                outputReports: [{ reportId: 0, size: SPARKLINK_REPORT_SIZE }],
                featureReports: [],
              },
            ],
          },
          behavior: {
            onOutput: (_id, d, ctx) => {
              if (d.length < 5 || d[0] !== SPARKLINK_HEADER) return;
              const cmd = d[2]!;
              const payload = d.subarray(4, 4 + d[1]!);
              const reply = this.handle(cmd, payload);
              if (reply) ctx.emitInput(reply);
            },
          },
        },
      ],
      'usb',
    );
  }

  protected reply(cmd: number, body: ArrayLike<number>): Uint8Array {
    const out = new Uint8Array(SPARKLINK_REPORT_SIZE);
    out[0] = SPARKLINK_HEADER;
    out[1] = body.length;
    out[2] = (cmd | 0x80) & 0xff;
    for (let i = 0; i < body.length; i++) out[4 + i] = body[i]! & 0xff;
    out[3] = sparkLinkChecksum(out);
    return out;
  }

  protected handle(cmd: number, p: Uint8Array): Uint8Array | null {
    if (cmd === Kb2Cmd.SYNC) {
      const body = new Uint8Array(54);
      body[0] = 0; // errCode = Success
      body.set([0x07, 0x16, 0xa2, 0x1c], 1); // boardId
      body[5] = 0x64; // hwVersion 100 -> V1.0.0
      body[6] = 0x00;
      body[7] = 0; // App mode
      const enc = new TextEncoder();
      body.set(enc.encode('RKC87HE00001'), 9);
      body.set(enc.encode('App V1.0.8 2025/09/12'), 26);
      return this.reply(cmd, body);
    }

    if (cmd === Kb2Cmd.CMD) {
      const order = p[0]!;
      const arg = p[1]!;
      const body = new Uint8Array(12);
      body[0] = 0;
      body[1] = order;
      if (order === Kb2Order.GET_PROTO_VER) {
        body[2] = 0x06; // minor 0, patch 6 -> 1.0.6
        body[3] = 0x01;
      } else if (order === Kb2Order.TRAVEL) {
        body[2] = 10; // precision 0.01 mm
        body[3] = 50; // min 0.05 mm
        body[4] = 0;
        body[5] = 0xac; // max 3.50 mm (3500 = 0x0DAC)
        body[6] = 0x0d;
      } else if (order === Kb2Order.SET_REPORT_RATE) {
        if (arg !== SPARKLINK_POLLING_QUERY) {
          this.pollingRateCode = arg;
          this.writes.push(cmd);
        }
        body[2] = this.pollingRateCode;
      } else if (order === Kb2Order.SWITCH_PROFILE) {
        if (arg !== SPARKLINK_PROFILE_QUERY) {
          this.profile = arg;
          this.writes.push(cmd);
        }
        body[2] = this.profile;
      } else if (order === Kb2Order.SWITCH_DEAD_ZONE) {
        if (arg !== SPARKLINK_DEADZONE_QUERY) {
          this.topDeadZone = arg > 0;
          this.writes.push(cmd);
        }
        body[2] = this.topDeadZone ? 1 : 0;
      }
      return this.reply(cmd, body);
    }

    if (cmd === Kb2Cmd.DEFKEY) {
      const body = new Uint8Array(23);
      body[0] = 0;
      body[1] = p[1] ?? 0;
      const base = (p[1] ?? 0) * 14 + 4;
      for (let i = 0; i < 14; i++) body[2 + i] = base + i;
      return this.reply(cmd, body);
    }

    if (cmd === Kb2Cmd.DB) {
      const rw = p[0]!;
      if (rw === 1) {
        this.db = decodeSparkLinkDb(p);
        this.writes.push(cmd);
      }
      const body = encodeSparkLinkDb(this.db);
      body[0] = 0; // errCode = Success
      return this.reply(cmd, body);
    }

    if (cmd === Kb2Cmd.PRGB) {
      const rw = p[0]!;
      if (rw === 1) {
        this.prgb = decodeSparkLinkPrgb(p);
        this.writes.push(cmd);
      }
      const body = encodeSparkLinkPrgb(this.prgb);
      body[0] = 0;
      return this.reply(cmd, body);
    }

    if (cmd === Kb2Cmd.KRGB) {
      const rw = p[0]!;
      const body = new Uint8Array(57);
      body[0] = 0;
      for (let i = 0; i < 14; i++) {
        const off = 1 + i * 4;
        const keyId = p[off] ?? 0xff;
        body[off] = keyId;
        if (keyId === 0 || keyId === 0xff) {
          body[off + 1] = 0xff;
          body[off + 2] = 0xff;
          body[off + 3] = 0xff;
          continue;
        }
        if (rw === 1) {
          this.keyRgb.set(keyId, [p[off + 1]!, p[off + 2]!, p[off + 3]!]);
          this.writes.push(cmd);
        }
        const [r, g, b] = this.keyRgb.get(keyId) ?? [0, 0, 0];
        body[off + 1] = r;
        body[off + 2] = g;
        body[off + 3] = b;
      }
      return this.reply(cmd, body);
    }

    if (cmd === Kb2Cmd.KEY) {
      const rw = p[0]!;
      const body = new Uint8Array(57);
      body[0] = 0;
      for (let i = 0; i < 14; i++) {
        const off = 1 + i * 4;
        const keyId = p[off] ?? 0xff;
        const field = p[off + 1] ?? 0xff;
        body[off] = keyId;
        body[off + 1] = field;
        if (keyId === 0 || keyId === 0xff || field === 0xff) {
          body[off + 2] = 0xff;
          body[off + 3] = 0xff;
          continue;
        }
        const k = `${keyId}:${field}`;
        if (rw === 1) {
          const val = p[off + 2]! | (p[off + 3]! << 8);
          this.keyFields.set(k, val);
          this.writes.push(cmd);
        }
        const cur = this.keyFields.get(k) ?? 0;
        body[off + 2] = cur & 0xff;
        body[off + 3] = (cur >> 8) & 0xff;
      }
      return this.reply(cmd, body);
    }

    if (cmd === Kb2Cmd.SOCD || cmd === Kb2Cmd.MT || cmd === Kb2Cmd.TGL || cmd === Kb2Cmd.TDKS) {
      if (p[0] === 1) {
        this.writes.push(cmd);
        if (cmd === Kb2Cmd.SOCD) this.lastSocd = p.slice();
        if (cmd === Kb2Cmd.MT) this.lastMt = p.slice();
        if (cmd === Kb2Cmd.TGL) this.lastTgl = p.slice();
        if (cmd === Kb2Cmd.TDKS) this.lastDks = p.slice();
      }
      const body = new Uint8Array(Math.max(4, p.length + 1));
      body[0] = 0; // errCode = Success
      body.set(p, 1);
      return this.reply(cmd, body);
    }

    return null;
  }
}
