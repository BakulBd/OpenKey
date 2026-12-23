import type { DeviceIdentity } from '@openkey/core';
import { MockHidDevice } from '@openkey/hid';
import { ACTUATION_CMD, GRID_COLUMNS, LOCKS_CMD, MODES_CMD, STATUS_CMD } from './hall-effect.js';
import type { TriggerRaw } from './hall-effect.js';
import {
  AULA_HE_VENDOR_ID,
  DEVICE_INFO_CMD,
  LED_COUNT,
  LEDS_PER_PACKET,
  PER_KEY_CMD,
  PER_KEY_PACKETS,
  REPORT_BYTES,
  REPORT_ID,
  USAGE,
  USAGE_PAGE,
} from './protocol.js';

/** USB identity of the AJAZZ × NACODEX AK820 MAX, for the constructor. */
export const NACODEX_IDENTITY: DeviceIdentity = {
  vendorId: 0x0416,
  productId: 0x7372,
  productName: 'AK820 MAX',
};

/** The MK870, AULA WIN60 HE and AK820 MAX (NACODEX) interfaces; every packet is kept. */
export class WinbondSimulator {
  readonly device: MockHidDevice;
  readonly packets: Uint8Array[] = [];
  /** Whether the simulated keyboard answers the model query (tests both outcomes). */
  answersQueries = true;
  /** What the simulated keyboard answers to the model query. */
  modelCode = 'K223RGB';
  /** Whether the simulated keyboard acknowledges macro packets. */
  acksMacros = true;
  /** Macro records received, by slot. */
  readonly macroRecords = new Map<number, Uint8Array>();
  /** Per-key RGB buffer (132 × 3 B) for AULA HE read-back (09 80). */
  readonly perKey = new Uint8Array(LED_COUNT * 3);
  /** Distances of every key of a magnetic board, in the keyboard's own steps. */
  readonly triggers: TriggerRaw[];
  /** Device info string returned by 0x0D on magnetic boards. */
  infoString: string;
  /** AK820 MAX (NACODEX): bytes 12–18 of the locks packet, polling-rate code and firmware features. */
  locks = [0, 0, 0, 0, 0, 0, 0];
  pollingRate = 8;
  /** What the status of a real AK820 MAX says (ajazz820ctl): neither of these. */
  hasCustomLight = false;
  hasPollingRate = false;
  /** How often the status still says "saving" after a change. */
  busyFor = 0;
  /** Last lighting record written (`07 00 …`); starts as static red at full brightness. */
  lighting = Uint8Array.from([
    0x07,
    0x00,
    0x00,
    0x00,
    0x0e,
    0x00,
    0x04,
    0x02,
    0xff,
    0x00,
    0x00,
    0x00,
    0x00,
    0xff,
    0x02,
    0x00,
    ...new Array(47).fill(0),
  ]);

  constructor(
    identity: DeviceIdentity = {
      vendorId: 0x0416,
      productId: 0xc345,
      productName: 'Gaming Keyboard',
    },
  ) {
    const nacodex = identity.productId === NACODEX_IDENTITY.productId;
    this.infoString = nacodex
      ? 'M484,24,KB,SG,SG8994HERGB,V1.13.17'
      : 'W669,34,KB,SI,SI2825KZHEARGB,V3.17.08';
    this.triggers = Array.from({ length: LED_COUNT }, () => ({
      mode: 0,
      travel: nacodex ? 15 : 40,
      press: 0,
      release: 0,
    }));
    this.device = new MockHidDevice(identity, [
      {
        info: {
          collections: [
            {
              usagePage: 0x0c,
              usage: 0x01,
              inputReports: [{ reportId: 2, size: 3 }],
              outputReports: [],
              featureReports: [],
            },
            {
              usagePage: 0x01,
              usage: 0x02,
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
              usagePage: USAGE_PAGE,
              usage: USAGE,
              inputReports: [{ reportId: REPORT_ID, size: REPORT_BYTES }],
              outputReports: [{ reportId: REPORT_ID, size: REPORT_BYTES }],
              featureReports: [],
            },
          ],
        },
        behavior: {
          onOutput: (_id, d, ctx) => {
            this.packets.push(d);
            const magnetic = nacodex || identity.vendorId === AULA_HE_VENDOR_ID;
            if (d[0] === 0x07 && d[1] === 0x00) this.lighting = d.slice();
            if (magnetic && d[0] === 0x07 && d[1] === 0x01) {
              const r = this.lighting.slice();
              r[1] = 0x01;
              ctx.emitInput(r);
            }
            if (magnetic && d[0] === DEVICE_INFO_CMD) {
              const r = new Uint8Array(REPORT_BYTES);
              r[0] = DEVICE_INFO_CMD;
              r[4] = this.infoString.length;
              r.set(
                Array.from(this.infoString, (c) => c.charCodeAt(0)),
                5,
              );
              ctx.emitInput(r);
            }
            if (magnetic && d[0] === PER_KEY_CMD && d[1] === 0x00) {
              const chunk = d[3] ?? 0;
              const len = d[4] ?? 0;
              const off = chunk * LEDS_PER_PACKET * 3;
              if (off + len <= this.perKey.length) this.perKey.set(d.subarray(5, 5 + len), off);
            }
            if (magnetic && d[0] === PER_KEY_CMD && d[1] === 0x80) {
              for (let n = 0; n < PER_KEY_PACKETS; n++) {
                const count = Math.min(LEDS_PER_PACKET, LED_COUNT - n * LEDS_PER_PACKET);
                const len = count * 3;
                const r = new Uint8Array(REPORT_BYTES);
                r.set([PER_KEY_CMD, 0x80, 0x00, n, len]);
                const off = n * LEDS_PER_PACKET * 3;
                r.set(this.perKey.subarray(off, off + len), 5);
                ctx.emitInput(r);
              }
            }
            if (magnetic && d[0] === ACTUATION_CMD) this.answerTrigger(d, nacodex, ctx.emitInput);
            if (nacodex) this.answerNacodex(d, ctx.emitInput);
            // Macro records are kept per slot (five packets each) and acknowledged.
            if (d[0] === 0x19 && this.acksMacros) {
              const record = this.macroRecords.get(d[1]!) ?? new Uint8Array(256);
              const offset = d[3]! * 0x3a;
              record.set(d.subarray(5, 5 + d[4]!), offset);
              this.macroRecords.set(d[1]!, record);
            }
            // Key-map and macro packets are acknowledged with an echo of the command.
            if (d[0] === 0x18 || (d[0] === 0x19 && this.acksMacros)) {
              const ack = new Uint8Array(REPORT_BYTES);
              ack.set(d.subarray(0, 5));
              ctx.emitInput(ack);
            }
            // Model query: answers with a model code (an assumption for tests; the real code is
            // what the protocol check is for).
            if (this.answersQueries && d[0] === 0x15) {
              const r = new Uint8Array(REPORT_BYTES);
              r[0] = 0x15;
              r.set(
                Array.from(this.modelCode, (c) => c.charCodeAt(0)),
                4,
              );
              ctx.emitInput(r);
            }
          },
        },
      },
    ]);
  }

  private answerTrigger(d: Uint8Array, nacodex: boolean, emit: (r: Uint8Array) => void): void {
    const r = new Uint8Array(REPORT_BYTES);
    r.set(d.subarray(0, 6));
    if (d[4] === 0x18 && d[5] === 0x05) {
      const key = this.triggers[d[6]! * GRID_COLUMNS + d[7]!];
      if (!key) return;
      r[6] = key.mode;
      for (const [value, lo, hi] of [
        [key.travel, 7, 11],
        [key.press, 9, 13],
        [key.release, 10, 14],
      ] as const) {
        r[lo] = value & 0xff;
        r[hi] = value >> 8;
      }
    } else if (nacodex && d[4] === 0x18 && d[5] === 0x04) {
      // 0.1 mm steps up to 4 mm.
      r[6] = 40;
    } else if (nacodex && d[5] === 0x09) {
      if (d[4] === 0x01) r[6] = this.pollingRate;
      else {
        this.pollingRate = d[7]!;
        this.busyFor = 2;
      }
    } else if (d[4] === 0x18 && [0x00, 0x0c, 0x0d].includes(d[5]!)) {
      // One byte for each column, one bit for each row; every marked key gets the same distances.
      const word = (i: number) => (d[32 + i]! << 8) | d[28 + i]!;
      this.triggers.forEach((key, slot) => {
        const row = Math.floor(slot / GRID_COLUMNS);
        if (!((d[6 + (slot % GRID_COLUMNS)]! >> row) & 1)) return;
        Object.assign(key, { mode: d[5]!, travel: word(0), press: word(2), release: word(3) });
      });
      this.busyFor = 2;
    } else return;
    emit(r);
  }

  /** Status, effect list and key locks of the AK820 MAX (NACODEX). */
  private answerNacodex(d: Uint8Array, emit: (r: Uint8Array) => void): void {
    const r = new Uint8Array(REPORT_BYTES);
    r[0] = d[0]!;
    if (d[0] === STATUS_CMD) {
      const [win, shiftTab, altF4, altTab, , boost, sixKeys] = this.locks as [number, ...number[]];
      r[16] = boost!;
      r[17] = (this.hasCustomLight ? 2 : 0) | (this.hasPollingRate ? 8 : 0);
      r[20] = win | (shiftTab! << 1) | (altF4! << 2) | (altTab! << 3);
      r[22] = sixKeys! | (this.busyFor > 0 ? 2 : 0);
      this.busyFor = Math.max(0, this.busyFor - 1);
      emit(r);
    } else if (d[0] === MODES_CMD) {
      const ids = [0, 1, 2, 3, 4, 5, 6, 7, 8, 9, 10, 11, 12, 13, 14, 15, 16, 17, 18, 19, 20];
      r.set([ids.length + 4, ...ids, 0, 0, 4, 4], 4);
      emit(r);
    } else if (d[0] === LOCKS_CMD) {
      this.locks = [...d.subarray(12, 19)];
      this.busyFor = 2;
    }
  }
}
