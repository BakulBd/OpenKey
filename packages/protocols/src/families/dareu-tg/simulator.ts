import type { DeviceIdentity, Rgb } from '@openkey/core';
import { MockHidDevice } from '@openkey/hid';
import {
  CmdClass,
  DAREU_VID,
  DEFAULT_TG_EFFECT_IDS,
  DeviceCmd,
  GET_CMD,
  Hdr,
  LightingCmd,
  PowerCmd,
  ProfileCmd,
  REPORT_BYTES,
  STATUS_OK_NIBBLE,
  TG_REPORT_ID,
} from './constants.js';

export interface DareuTgSimulatorOptions {
  identity?: DeviceIdentity;
  reportId?: number;
  firmwareVersion?: number;
  /** `0` = USB Full-Speed (up to 1000 Hz), `1` = USB High-Speed (up to 8000 Hz). */
  usbType?: 0 | 1;
  batteryLevel?: number;
}

/**
 * Simulated Dareu TG keyboard (`260D:0119` COOL 60 / EK60 HE by default):
 * 64-byte Feature Report 0 on `0x0C:0x01` + notify collection `0xFF00:0x01` input report 4.
 */
export class DareuTgSimulator {
  readonly device: MockHidDevice;
  readonly reportId: number;
  readonly firmwareVersion: number;
  profileId = 1;
  effect = 5; // Wave
  flag = 0;
  speed = 2;
  colors: Rgb[] = [];
  brightness = 255;
  usbType: 0 | 1;
  rateId: number;
  sleepSeconds = 300;
  batteryLevel: number;
  private lastReply: Uint8Array = new Uint8Array(REPORT_BYTES);

  constructor(opts: DareuTgSimulatorOptions = {}) {
    this.reportId = opts.reportId ?? TG_REPORT_ID;
    this.firmwareVersion = opts.firmwareVersion ?? 0x000300; // 0.3.0
    this.usbType = opts.usbType ?? 1;
    this.rateId = this.usbType === 1 ? 8 : 1; // 1000 Hz
    this.batteryLevel = opts.batteryLevel ?? 100;

    const identity = opts.identity ?? {
      vendorId: DAREU_VID,
      productId: 0x0119,
      productName: 'DAREU COOL 60 / EK60 HE',
    };

    this.device = new MockHidDevice(identity, [
      {
        info: {
          collections: [
            {
              usagePage: 0x0c,
              usage: 0x01,
              inputReports: [],
              outputReports: [],
              featureReports: [{ reportId: this.reportId, size: REPORT_BYTES }],
            },
          ],
        },
        behavior: {
          onFeatureSet: (id, data) => {
            if (id !== this.reportId) return;
            this.lastReply = this.handle(data);
          },
          onFeatureGet: (id) => {
            if (id !== this.reportId) return new Uint8Array(REPORT_BYTES);
            return this.lastReply.slice();
          },
        },
      },
      {
        info: {
          collections: [
            {
              usagePage: 0xff00,
              usage: 0x01,
              inputReports: [{ reportId: 0x04, size: 16 }],
              outputReports: [],
              featureReports: [],
            },
          ],
        },
        behavior: {},
      },
    ]);
  }

  private ok(
    req: Uint8Array,
    payload: readonly number[] = [],
    profile = req[Hdr.PROFILE]!,
  ): Uint8Array {
    const out = new Uint8Array(REPORT_BYTES);
    out[Hdr.STATUS] = STATUS_OK_NIBBLE;
    out[Hdr.SIZE] = payload.length;
    out[Hdr.CLASS] = req[Hdr.CLASS]!;
    out[Hdr.COMMAND] = req[Hdr.COMMAND]!;
    out[Hdr.PROFILE] = profile;
    for (let i = 0; i < Math.min(payload.length, REPORT_BYTES - Hdr.PAYLOAD); i++)
      out[Hdr.PAYLOAD + i] = payload[i]! & 0xff;
    return out;
  }

  private handle(req: Uint8Array): Uint8Array {
    const cls = req[Hdr.CLASS]!;
    const rawCmd = req[Hdr.COMMAND]!;
    const isGet = (rawCmd & GET_CMD) !== 0;
    const cmd = rawCmd & 0x7f;

    if (cls === CmdClass.DEVICE) {
      if (isGet && cmd === DeviceCmd.FW_VER)
        return this.ok(req, [
          (this.firmwareVersion >> 16) & 0xff,
          (this.firmwareVersion >> 8) & 0xff,
          this.firmwareVersion & 0xff,
        ]);
      if (isGet && cmd === DeviceCmd.POLLING_PERIOD)
        return this.ok(req, [this.usbType, this.rateId]);
      if (!isGet && cmd === DeviceCmd.POLLING_PERIOD) {
        this.usbType = req[Hdr.PAYLOAD] === 1 ? 1 : 0;
        this.rateId = req[Hdr.PAYLOAD + 1]!;
        return this.ok(req, [this.usbType, this.rateId]);
      }
    }

    if (cls === CmdClass.PROFILE && isGet && cmd === ProfileCmd.ACTIVE) {
      return this.ok(req, [], this.profileId);
    }

    if (cls === CmdClass.LIGHTING) {
      if (isGet && cmd === LightingCmd.ID_LIST) {
        // First call (size 1): total count = 1. Second call (size > 1): [total, offset, regionId=0].
        if (req[Hdr.SIZE] === 1) return this.ok(req, [1]);
        return this.ok(req, [1, 0, 0]);
      }
      if (isGet && cmd === LightingCmd.ATTRIBUTE) {
        return this.ok(req, [
          req[Hdr.PAYLOAD]!,
          1, // type
          60, // fps
          6, // rows
          16, // cols
          DEFAULT_TG_EFFECT_IDS.length,
          ...DEFAULT_TG_EFFECT_IDS,
        ]);
      }
      if (isGet && cmd === LightingCmd.EFFECT) {
        const p = [req[Hdr.PAYLOAD]!, this.effect, this.flag, this.speed, this.colors.length];
        for (const c of this.colors) p.push(c.r, c.g, c.b);
        return this.ok(req, p);
      }
      if (!isGet && cmd === LightingCmd.EFFECT) {
        this.effect = req[Hdr.PAYLOAD + 1]!;
        this.flag = req[Hdr.PAYLOAD + 2]!;
        this.speed = req[Hdr.PAYLOAD + 3]!;
        const cnt = req[Hdr.PAYLOAD + 4]!;
        this.colors = [];
        for (let i = 0; i < cnt; i++) {
          const b = Hdr.PAYLOAD + 5 + i * 3;
          this.colors.push({ r: req[b]!, g: req[b + 1]!, b: req[b + 2]! });
        }
        return this.ok(req);
      }
      if (isGet && cmd === LightingCmd.BRIGHTNESS)
        return this.ok(req, [req[Hdr.PAYLOAD]!, this.brightness]);
      if (!isGet && cmd === LightingCmd.BRIGHTNESS) {
        this.brightness = req[Hdr.PAYLOAD + 1]!;
        return this.ok(req);
      }
    }

    if (cls === CmdClass.POWER) {
      if (isGet && cmd === PowerCmd.BAT_STATUS) return this.ok(req, [0, this.batteryLevel, 100, 0]);
      if (isGet && cmd === PowerCmd.TIME_2_SLEEP)
        return this.ok(req, [
          this.sleepSeconds > 0 ? 1 : 0,
          (this.sleepSeconds >> 8) & 0xff,
          this.sleepSeconds & 0xff,
        ]);
      if (!isGet && cmd === PowerCmd.TIME_2_SLEEP) {
        this.sleepSeconds =
          req[Hdr.PAYLOAD] === 0 ? 0 : (req[Hdr.PAYLOAD + 1]! << 8) | req[Hdr.PAYLOAD + 2]!;
        return this.ok(req);
      }
    }

    return new Uint8Array(REPORT_BYTES);
  }
}
