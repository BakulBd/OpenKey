import { u16le } from '@openkey/core';
import type { DeviceIdentity } from '@openkey/core';
import { MockHidDevice } from '@openkey/hid';
import type { MockContext } from '@openkey/hid';
import {
  MACRO_BYTES,
  SDCX_ASYNC_LIGHT,
  SDCX_BULK_DATA_AT,
  SDCX_GROUP,
  SDCX_KEY_BYTES,
  SDCX_LIGHT_BLOCK_BYTES,
  SDCX_REPLY_MARK,
  SDCX_REPORT_BYTES,
  SDCX_RGB_BYTES,
  SDCX_USAGE,
  SDCX_USAGE_PAGE,
  Sub,
} from './constants.js';
import { HCY_K006 } from './models.js';
import type { SdcxModel } from './models.js';
import { le16 } from './session.js';

/**
 * Simulated SDCX keypad exposing both a standard keyboard interface (0x0001:0x06) and the vendor
 * configuration channel (0xFF00:0x02, 64-byte report 0). Keeps device state, interleaves
 * unsolicited 0xAA 0xFA lighting notices, and supports fault injection for tests.
 */
export class SdcxKeypadSimulator {
  readonly device: MockHidDevice;
  version = 1;
  pid: number;
  firmware = 106;
  workMode = 0;
  linkStatus = 1;
  battery = 0;
  charge = 0;
  profileCnt = 3;
  profile = 0;
  layerCnt = 3;
  layer = 0;
  autoSleepTime = 300;
  /** When false, GET_CONFIG sets resp[2] to 14 and omits the auto-sleep field. */
  reportSleepField = true;
  /** Synthetic serial string to verify the driver never exposes serial bytes. */
  serial = 'SDCX-SERIAL-PRIVATE-99';

  /** 11-byte lighting config: [type, reserved, mode, bri, spd, dir, colorMode, swatch, h, s, v]. */
  lightBlock = Uint8Array.from([1, 0x3a, 1, 4, 2, 0, 1, 0, 0, 255, 255]);
  readonly modeDefaults = new Map<number, Uint8Array>();

  /** Per-layer keymaps (`keyIndexMax * 4` bytes each). */
  readonly keymaps: Uint8Array[];
  readonly factory = new Uint8Array(576);
  readonly macros = new Uint8Array(MACRO_BYTES).fill(255, 0, 64);
  /** Per-key RGB table (`keyIndexMax * 3` bytes). */
  readonly perKeyRgb: Uint8Array;

  /** Every sub-command received on the vendor channel. */
  readonly commands: number[] = [];
  /** Sub-commands that return no answer (simulate timeout or unsupported query). */
  readonly silent = new Set<number>();
  /** Write sub-commands that acknowledge without updating stored state. */
  readonly frozen = new Set<number>();
  /** Custom malformed replies keyed by sub-command. */
  readonly badReply = new Map<number, Uint8Array>();
  /** Emit an unsolicited AA FA frame before every Nth command (0 disables). */
  asyncLightEvery = 5;
  /** Optional raw frame emitted right before the next reply (simulates a mid-flight late reply). */
  nextPreamble: Uint8Array | null = null;

  /** A pad as it may come out of the box: numbers on the keys, volume and mute on the knobs. */
  static fresh(model: SdcxModel): SdcxKeypadSimulator {
    const sim = new SdcxKeypadSimulator(model);
    let number = 0x1e;
    for (const { slot, backlit, usage, id } of model.layout?.inputs ?? []) {
      const volume = id.endsWith('press') ? 0xe2 : /ccw|turn-a/.test(id) ? 0xea : 0xe9;
      const record = backlit ? [32, 0, usage || number++, 0] : [48, volume, 0, 0];
      sim.factory.set(record, slot * SDCX_KEY_BYTES);
    }
    for (const map of sim.keymaps) map.set(sim.factory.subarray(0, map.length));
    return sim;
  }

  constructor(
    readonly model: SdcxModel = HCY_K006,
    identity: DeviceIdentity = {
      vendorId: model.vendorId,
      productId: model.productId,
      productName: model.model,
      manufacturer: model.brand,
    },
  ) {
    this.pid = model.productId;
    const span = model.layout?.keyIndexMax ?? 19;

    for (const input of model.layout?.inputs ?? []) {
      this.factory.set([32, 0, input.usage || 4, 0], input.slot * 4);
    }
    this.keymaps = Array.from({ length: this.layerCnt }, (_, l) => {
      const buf = new Uint8Array(span * SDCX_KEY_BYTES);
      for (let i = 0; i < span; i++) {
        buf.set([0x20 + l, i, (i * 3) & 0xff, 0x55], i * SDCX_KEY_BYTES);
      }
      return buf;
    });

    this.perKeyRgb = new Uint8Array(span * SDCX_RGB_BYTES);
    for (let i = 0; i < span; i++) {
      this.perKeyRgb.set([(i * 11) & 0xff, (i * 23) & 0xff, (i * 37) & 0xff], i * SDCX_RGB_BYTES);
    }

    for (const e of model.effects) {
      this.modeDefaults.set(
        e.id,
        Uint8Array.from([
          1,
          0x3a,
          e.id,
          e.controls.brightness ? 4 : 0,
          e.controls.speed ? 2 : 0,
          0,
          e.controls.color ? 1 : 0,
          0,
          85,
          255,
          255,
        ]),
      );
    }

    const report = { reportId: 0, size: SDCX_REPORT_BYTES };
    this.device = new MockHidDevice(identity, [
      {
        info: {
          interfaceNumber: 0,
          collections: [
            {
              usagePage: 0x0001,
              usage: 0x0006,
              inputReports: [{ reportId: 0, size: 8 }],
              outputReports: [],
              featureReports: [],
            },
          ],
        },
        behavior: {},
      },
      {
        info: {
          interfaceNumber: 2,
          collections: [
            {
              usagePage: SDCX_USAGE_PAGE,
              usage: SDCX_USAGE,
              inputReports: [report],
              outputReports: [report],
              featureReports: [],
            },
          ],
        },
        behavior: { onOutput: (_id, data, ctx) => this.handle(data, ctx) },
      },
    ]);
  }

  /** Push a raw input report onto the vendor channel (e.g. a late answer after timeout). */
  emitLate(bytes: Uint8Array): void {
    this.device.transportFor(SDCX_USAGE_PAGE)?.queue.push(bytes.slice());
  }

  private handle(q: Uint8Array, ctx: MockContext): void {
    if (q[0] !== SDCX_GROUP) return;
    const sub = q[1]!;
    this.commands.push(sub);

    if (this.nextPreamble) {
      ctx.emitInput(this.nextPreamble.slice());
      this.nextPreamble = null;
    }

    if (this.asyncLightEvery > 0 && this.commands.length % this.asyncLightEvery === 0) {
      const notice = new Uint8Array(SDCX_REPORT_BYTES);
      notice[0] = SDCX_REPLY_MARK;
      notice[1] = SDCX_ASYNC_LIGHT;
      notice.set(this.lightBlock, 5);
      ctx.emitInput(notice);
    }

    if (this.silent.has(sub)) return;

    const custom = this.badReply.get(sub);
    if (custom) {
      ctx.emitInput(custom.slice());
      return;
    }

    const r = new Uint8Array(SDCX_REPORT_BYTES);
    r[0] = SDCX_REPLY_MARK;
    r[1] = sub;

    switch (sub) {
      case Sub.GET_CONFIG:
        this.replyConfig(r);
        break;
      case Sub.GET_LIGHT:
        r[2] = SDCX_LIGHT_BLOCK_BYTES;
        r.set(this.lightBlock, 5);
        break;
      case Sub.SET_LIGHT:
        if (!this.frozen.has(sub)) {
          this.lightBlock.set(q.subarray(5, 5 + SDCX_LIGHT_BLOCK_BYTES));
        }
        break;
      case Sub.GET_MODE_DEFAULTS: {
        const mode = q[7]!;
        const def = this.modeDefaults.get(mode) ?? this.lightBlock;
        r[2] = SDCX_LIGHT_BLOCK_BYTES;
        r.set(def, 5);
        break;
      }
      case Sub.GET_FACTORY:
      case Sub.GET_MACROS: {
        const off = u16le(q, 3);
        const table = sub === Sub.GET_FACTORY ? this.factory : this.macros;
        r.set(table.subarray(off, off + q[2]!), 8);
        break;
      }
      case Sub.SET_MACROS:
        if (!this.frozen.has(sub)) this.macros.set(q.subarray(5, 5 + q[2]!), u16le(q, 3));
        break;
      case Sub.GET_KEYMAP: {
        const off = u16le(q, 3);
        const layer = q[6]!;
        const table = this.keymaps[layer];
        if (!table) return;
        const take = Math.min(56, Math.max(0, table.length - off));
        r.set(table.subarray(off, off + take), SDCX_BULK_DATA_AT);
        break;
      }
      case Sub.SET_KEYMAP_BULK: {
        const len = Math.max(0, q[2]! - 3);
        const off = u16le(q, 3);
        const layer = q[6]!;
        const table = this.keymaps[layer];
        if (!table) return;
        if (!this.frozen.has(sub) && off < table.length) {
          const take = Math.min(len, table.length - off);
          table.set(q.subarray(SDCX_BULK_DATA_AT, SDCX_BULK_DATA_AT + take), off);
        }
        break;
      }
      case Sub.SET_KEY_SINGLE: {
        const off = u16le(q, 3);
        const layer = q[6]!;
        const table = this.keymaps[layer];
        if (!table) return;
        if (!this.frozen.has(sub) && off + SDCX_KEY_BYTES <= table.length) {
          table.set(q.subarray(SDCX_BULK_DATA_AT, SDCX_BULK_DATA_AT + SDCX_KEY_BYTES), off);
        }
        break;
      }
      case Sub.GET_PER_KEY_RGB: {
        const off = u16le(q, 3);
        const take = Math.min(56, Math.max(0, this.perKeyRgb.length - off));
        r.set(this.perKeyRgb.subarray(off, off + take), SDCX_BULK_DATA_AT);
        break;
      }
      case Sub.SET_PER_KEY_RGB_BULK: {
        const len = Math.max(0, q[2]! - 3);
        const off = u16le(q, 3);
        if (!this.frozen.has(sub) && off < this.perKeyRgb.length) {
          const take = Math.min(len, this.perKeyRgb.length - off);
          this.perKeyRgb.set(q.subarray(SDCX_BULK_DATA_AT, SDCX_BULK_DATA_AT + take), off);
        }
        break;
      }
      case Sub.SET_PER_KEY_RGB_SINGLE: {
        const off = u16le(q, 3);
        if (!this.frozen.has(sub) && off + SDCX_RGB_BYTES <= this.perKeyRgb.length) {
          this.perKeyRgb.set(
            q.subarray(SDCX_BULK_DATA_AT, SDCX_BULK_DATA_AT + SDCX_RGB_BYTES),
            off,
          );
        }
        break;
      }
      case Sub.SET_AUTO_SLEEP:
        if (!this.frozen.has(sub)) {
          this.autoSleepTime = u16le(q, 5);
        }
        break;
      default:
        return;
    }

    ctx.emitInput(r);
  }

  private replyConfig(r: Uint8Array): void {
    r[2] = this.reportSleepField ? 40 : 14;
    r.set(le16(this.version), 5);
    r.set(le16(this.pid), 7);
    r.set(le16(this.firmware), 9);
    r[11] = this.workMode;
    r[12] = this.linkStatus;
    r[13] = this.battery;
    r[14] = this.charge;
    r[15] = this.profileCnt;
    r[16] = this.profile;
    r[17] = this.layerCnt;
    r[18] = this.layer;
    if (this.reportSleepField) {
      r.set(le16(this.autoSleepTime), 19);
      const bytes = [...this.serial].map((ch) => ch.charCodeAt(0) & 0x7f).slice(0, 22);
      r.set(bytes, 21);
    }
  }
}
