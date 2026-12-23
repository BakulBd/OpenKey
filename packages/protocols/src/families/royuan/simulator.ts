import type { DeviceIdentity } from '@openkey/core';
import { MockHidDevice } from '@openkey/hid';
import type { MockBehavior } from '@openkey/hid';
import type { RoyuanModel } from './boards.js';
import { Cmd, MagParam, REPORT_BYTES, USAGE_PAGE } from './constants.js';
import type { RoyuanFamily } from './driver.js';
import { SLOTS, SLOT_BYTES, bytesOf } from './keymap.js';
import { MACRO_BYTES } from './macros.js';

const LAYER_BYTES = SLOTS * SLOT_BYTES;

/** A ROYUAN firmware as far as OpenKey talks to it; unknown commands replay the last reply. */
export class RoyuanSimulator {
  readonly device: MockHidDevice;
  /** [mode, speed(wire), brightness, option<<4|flags, R, G, B] */
  led = [4, 3, 4, 0x07, 255, 0, 128];
  readonly sent: number[] = [];
  /** Every write packet, in order. */
  readonly writes: Uint8Array[] = [];
  private reply = new Uint8Array(REPORT_BYTES);
  /** Base slot table (128 × 4 bytes) of the active profile. */
  readonly base = new Uint8Array(LAYER_BYTES);
  private readonly fnTables = new Map<string, Uint8Array>();
  readonly macros = new Map<number, Uint8Array>();
  readonly picture = new Uint8Array(SLOTS * 3);
  /** Seconds: lights off on Bluetooth and 2.4 GHz, sleep on both. */
  sleep = [600, 600, 1800, 1800];
  debounce = 5;
  /** Some yc500 firmware drops single-slot writes; set to emulate it. */
  dropSlotWrites = false;
  /** gen2 key-map write packets, in order. */
  readonly gen2Writes: Uint8Array[] = [];
  /** Magnetic travel arrays (0xE5/0x65), as the keyboard stores them. */
  readonly mag = new Map<number, Uint8Array>();

  constructor(
    readonly family: RoyuanFamily = 'yc500',
    readonly deviceId = 3056,
    identity: DeviceIdentity = { vendorId: 0x3151, productId: 0x4015, productName: 'AK820 MAX HE' },
    readonly hallEffect = false,
  ) {
    if (hallEffect) {
      const gen2 = family === 'gen2';
      const all = (v: number) =>
        gen2
          ? new Uint8Array(new Uint16Array(SLOTS).fill(v).buffer)
          : new Uint8Array(SLOTS).fill(v);
      // 1.8 mm, and 0.3 mm for Rapid Trigger: hundredths, or tenths counted from 0.1 mm.
      this.mag.set(MagParam.ACTUATION, all(gen2 ? 180 : 17));
      this.mag.set(MagParam.RELEASE, all(gen2 ? 180 : 17));
      this.mag.set(MagParam.RT_PRESS, all(gen2 ? 30 : 3));
      this.mag.set(MagParam.RT_RELEASE, all(gen2 ? 30 : 3));
      this.mag.set(MagParam.KEY_MODE, new Uint8Array(SLOTS));
    }
    // A small board: slots 0..29 type A, B, C …; slot 30 is volume up; the rest are empty.
    for (let i = 0; i < 30; i++) this.base.set([0x00, 0x00, 0x04 + (i % 26), 0x00], i * 4);
    this.base.set([0x03, 0x00, 0xe9, 0x00], 30 * 4);
    const behavior: MockBehavior = {
      onFeatureSet: (_id, d) => {
        this.sent.push(d[0]!);
        this.answer(d);
      },
      onFeatureGet: () => this.reply.slice(),
    };
    this.device = new MockHidDevice(identity, [
      {
        info: {
          interfaceNumber: 0,
          collections: [
            {
              usagePage: 1,
              usage: 6,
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
              usagePage: USAGE_PAGE,
              usage: 2,
              inputReports: [],
              outputReports: [],
              featureReports: [{ reportId: 0, size: REPORT_BYTES }],
            },
          ],
        },
        behavior,
      },
    ]);
  }

  /** A listed board as it leaves the factory. */
  static of(b: RoyuanModel, identity?: DeviceIdentity): RoyuanSimulator {
    const sim = new RoyuanSimulator(
      b.gen2 ? 'gen2' : 'yc500',
      b.id,
      identity ?? { vendorId: 0x3151, productId: 0x4015, productName: b.name },
      !!b.travel || !!b.travelCode,
    );
    const fill = (table: Uint8Array, codes: ReadonlyMap<number, number>) => {
      table.fill(0);
      for (const [slot, code] of codes) table.set(bytesOf(code), slot * SLOT_BYTES);
    };
    fill(sim.base, b.base);
    fill(sim.fnLayer(0, 0), b.fn);
    fill(sim.fnLayer(1, 0), b.fnMac);
    if (b.effects.length) sim.led[0] = b.effects[0]![0];
    return sim;
  }

  /** An Fn layer; yc500 has system 0 only. */
  fnLayer(system = 0, index = 0): Uint8Array {
    const key = `${system}/${index}`;
    let table = this.fnTables.get(key);
    if (!table) this.fnTables.set(key, (table = new Uint8Array(LAYER_BYTES)));
    return table;
  }

  get fn(): Uint8Array {
    return this.fnLayer();
  }

  private answer(d: Uint8Array): void {
    const op = d[0]!;
    const gen2 = this.family === 'gen2';
    let r = this.reply.slice();
    const reply = (...bytes: number[]) => {
      r.fill(0);
      r.set(bytes);
    };
    const page = (from: Uint8Array, n: number) => {
      const at = n * REPORT_BYTES;
      r = new Uint8Array(REPORT_BYTES);
      r.set(from.subarray(at, at + REPORT_BYTES));
    };
    const store = (to: Uint8Array, at: number, n: number) => {
      this.writes.push(d.slice());
      if (!this.dropSlotWrites && at < to.length)
        to.set(d.subarray(8, 8 + Math.min(n, to.length - at)), at);
    };
    const words = (at: number) =>
      this.sleep.forEach((t, i) => r.set([t & 0xff, t >> 8], at + i * 2));
    const macro = (index: number) => {
      let m = this.macros.get(index);
      if (!m) this.macros.set(index, (m = new Uint8Array(MACRO_BYTES)));
      return m;
    };
    switch (op) {
      case Cmd.IDENTIFY: {
        const id = this.deviceId;
        reply(op, id & 0xff, (id >> 8) & 0xff, (id >> 16) & 0xff, id >>> 24);
        if (gen2) r.set([0x13, 0x01], 7);
        break;
      }
      case Cmd.REVISION:
        if (gen2) reply();
        else reply(op, 0x13, 0x01);
        break;
      case Cmd.GET_LEDPARAM:
        reply(op, ...this.led);
        break;
      case Cmd.SET_LEDPARAM:
        this.led = Array.from(d.subarray(1, 8));
        break;
      case Cmd.GET_PROFILE_YC500:
      case Cmd.GET_PROFILE_GEN2:
        reply(op, 1);
        break;
      case Cmd.GET_KEYMAP_YC500:
        if (!gen2) page(this.base, d[2]!);
        break;
      case Cmd.GET_KEYMAP_GEN2:
        if (gen2) page(this.base, d[3]!);
        else r.fill(0xff);
        break;
      case Cmd.GET_FN:
        if (gen2) page(this.fnLayer(d[1], d[2]), d[4]!);
        else page(this.fnLayer(0, d[1]), d[2]!);
        break;
      case Cmd.SET_KEYMAP_GEN2:
        // [0A, profile, FF, page, length, last, layer, ck] + data from byte 8
        if (!gen2 || d[6] !== 0) break;
        this.gen2Writes.push(d.slice());
        store(this.base, d[3]! * 56, d[4]!);
        break;
      case Cmd.SET_FN_GEN2:
        if (gen2) store(this.fnLayer(d[1], d[2]), d[4]! * 56, d[5]!);
        break;
      case Cmd.SET_KEY_YC500:
        if (!gen2) store(this.base, d[2]! * 4, 4);
        break;
      case Cmd.SET_FN_KEY_YC500:
        if (!gen2) store(this.fnLayer(0, d[1]), d[2]! * 4, 4);
        break;
      case Cmd.GET_MACRO:
        page(macro(d[1]!), d[2]!);
        break;
      case Cmd.SET_MACRO_GEN2:
      case Cmd.SET_MACRO_YC500:
        if (gen2 === (op === Cmd.SET_MACRO_GEN2)) store(macro(d[1]!), d[2]! * 56, d[3]!);
        break;
      case Cmd.GET_PICTURE:
        page(this.picture, gen2 ? d[3]! : d[2]!);
        break;
      case Cmd.SET_PICTURE:
        if (gen2) store(this.picture, d[3]! * 56, d[4]!);
        else store(this.picture, d[4]! * 56, 56);
        break;
      // The two command sets use 0x91 and 0x11 for different things.
      case Cmd.GET_SLEEP_YC500:
        if (gen2) break;
        reply(op);
        words(1);
        break;
      case Cmd.GET_SLEEP_GEN2:
        if (gen2) {
          reply(op);
          words(8);
        } else reply(op, 0, this.debounce);
        break;
      case Cmd.SET_SLEEP_YC500:
      case Cmd.SET_SLEEP_GEN2:
        this.writes.push(d.slice());
        if (gen2 === (op === Cmd.SET_SLEEP_GEN2))
          this.sleep = [8, 10, 12, 14].map((i) => d[i]! | (d[i + 1]! << 8));
        else if (!gen2) this.debounce = d[2]!;
        break;
      case Cmd.GET_DEBOUNCE_GEN2:
        if (gen2) reply(op, this.debounce);
        break;
      case Cmd.SET_DEBOUNCE_GEN2:
        if (!gen2) break;
        this.writes.push(d.slice());
        this.debounce = d[1]!;
        break;
      case Cmd.GET_MAGNETISM:
        if (this.hallEffect) page(this.mag.get(d[1]!) ?? new Uint8Array(SLOTS), d[3]!);
        break;
      case Cmd.SET_MAGNETISM: {
        const array = this.mag.get(d[1]!);
        if (array) store(array, d[3]! * 56, 56);
        break;
      }
      default:
        // Unknown command: the previous reply stays.
        break;
    }
    this.reply = r;
  }
}
