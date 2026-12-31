import type { DeviceIdentity } from '@openkey/core';
import { MockHidDevice } from '@openkey/hid';
import { hasSwitchSettings, huntsmanLayout, Switch } from './analog.js';
import { Status, crc } from './driver.js';
import { REPORT_BYTES } from './models.js';

/**
 * A Razer keyboard's control collection: answers each 90-byte command with status 02 (or 01 busy
 * once, to exercise the retry), keeps brightness, the last effect command and the custom frame. A
 * Huntsman V3 Pro also keeps the switch settings of each key.
 */
export class RazerSimulator {
  readonly device: MockHidDevice;
  brightness = 200;
  reads = 0;
  activeProfile: number | null = 1;
  battery: number | null = 255;
  charging: boolean | null = false;
  effect: number[] = [];
  readonly frame = new Map<number, number[]>();
  readonly commands: Uint8Array[] = [];
  busyOnce = true;
  /** Huntsman V3 Pro: the record of each key (header, depths, what the key types). */
  readonly keys = new Map<number, number[]>();
  /** Rapid Trigger entries by key number; 255 is the switch for the whole keyboard. */
  readonly rapid = new Map<number, number[]>();
  /** Snap Tap: on or off, and the two key numbers. */
  pair = [0, 0, 0];
  /** Rapid Trigger packets it still accepts before it refuses one. */
  rapidPackets = Infinity;
  /** Keys that keep their depth whatever is written. */
  fixed: number[] = [];
  private answer: Uint8Array = new Uint8Array(REPORT_BYTES);

  constructor(
    identity: DeviceIdentity = {
      vendorId: 0x1532,
      productId: 0x024e,
      productName: 'Razer BlackWidow V3',
    },
  ) {
    if (identity.vendorId === 0x1532 && hasSwitchSettings(identity.productId))
      for (const k of huntsmanLayout(identity.productId, '', 22).keys)
        if (k.usage) this.keys.set(k.slot, [0, k.slot, 0, 76, 70, 2, 2, 0, k.usage]);
    this.device = new MockHidDevice(identity, [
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
              usagePage: 0x01,
              usage: 0x02,
              inputReports: [],
              outputReports: [],
              featureReports: [{ reportId: 0, size: REPORT_BYTES }],
            },
          ],
        },
        behavior: {
          onFeatureSet: (_id, d) => {
            this.commands.push(d.slice());
            this.answer = this.handle(d);
          },
          onFeatureGet: () => {
            this.reads++;
            if (this.busyOnce) {
              this.busyOnce = false;
              const busy = this.answer.slice();
              busy[0] = Status.BUSY;
              return busy;
            }
            return this.answer;
          },
        },
      },
    ]);
  }

  private handle(d: Uint8Array): Uint8Array {
    const r = d.slice();
    r[0] = d[88] === crc(d) ? Status.OK : Status.FAILED;
    const [cls, id] = [d[6]!, d[7]!];
    const args = [...d.subarray(8, 8 + d[5]!)];
    const key = this.keys.get(args[1]!);
    if (cls === 0x02 && this.keys.size) {
      // Only the working copy (profile 0) is modelled: anything else would be a write to flash.
      if (args[id === Switch.RAPID ? 1 : 0] !== 0) r[0] = Status.FAILED;
      else if (id === Switch.READ && key) r.set(key, 8);
      else if (id === Switch.WRITE && key) {
        if (!this.fixed.includes(args[1]!)) this.keys.set(args[1]!, args.slice(0, 7 + args[6]!));
      } else if (id === Switch.RAPID && this.rapidPackets-- <= 0) r[0] = Status.FAILED;
      else if (id === Switch.RAPID)
        for (let i = 2; i < args.length; i += 6) this.rapid.set(args[i]!, args.slice(i + 1, i + 6));
      else if (id === Switch.PAIR) this.pair = args.slice(1);
      else r[0] = Status.FAILED;
    } else if (cls === 0x00 && id === 0x81) r.set([1, 4], 8);
    else if (cls === 0x05 && id === 0x84) {
      if (this.activeProfile === null) r[0] = Status.FAILED;
      else r[8] = this.activeProfile;
    } else if (cls === 0x07 && (id === 0x80 || id === 0x84)) {
      const value = id === 0x80 ? this.battery : this.charging;
      if (value === null) r[0] = Status.FAILED;
      else r[9] = Number(value);
    } else if ((cls === 0x0f && id === 0x84) || (cls === 0x03 && id === 0x83))
      r[10] = this.brightness;
    else if ((cls === 0x0f && id === 0x04) || (cls === 0x03 && id === 0x03))
      this.brightness = args[2]!;
    else if ((cls === 0x0f && id === 0x02) || (cls === 0x03 && id === 0x0a)) this.effect = args;
    else if (cls === 0x0f && id === 0x03)
      this.frame.set(args[2]!, args.slice(5, 5 + 3 * (args[4]! + 1)));
    else if (cls === 0x03 && id === 0x0b)
      this.frame.set(args[1]!, args.slice(4, 4 + 3 * (args[3]! + 1)));
    else if (cls === 0x03 && id === 0x0c) this.frame.set(0, args.slice(2, 2 + 3 * (args[1]! + 1)));
    else r[0] = Status.UNSUPPORTED;
    r[88] = crc(r);
    return r;
  }
}
