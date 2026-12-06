import type { DeviceIdentity } from '@openkey/core';
import { MockHidDevice } from '@openkey/hid';
import {
  ACTUATION_CMD,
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

/** The MK870 / AULA WIN60 HE interfaces; every packet is kept. */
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
  /** Per-key actuation travel in 0.01 mm units (0x21) for AULA HE boards. */
  readonly actuation = new Uint16Array(LED_COUNT).fill(40);
  /** Device info string returned by 0x0D on AULA HE boards. */
  infoString = 'W669,34,KB,SI,SI2825KZHEARGB,V3.17.08';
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
            const isAulaHe = identity.vendorId === AULA_HE_VENDOR_ID;
            if (d[0] === 0x07 && d[1] === 0x00) this.lighting = d.slice();
            if (isAulaHe && d[0] === 0x07 && d[1] === 0x01) {
              const r = this.lighting.slice();
              r[1] = 0x01;
              ctx.emitInput(r);
            }
            if (isAulaHe && d[0] === DEVICE_INFO_CMD) {
              const r = new Uint8Array(REPORT_BYTES);
              r[0] = DEVICE_INFO_CMD;
              r[4] = this.infoString.length;
              r.set(
                Array.from(this.infoString, (c) => c.charCodeAt(0)),
                5,
              );
              ctx.emitInput(r);
            }
            if (isAulaHe && d[0] === PER_KEY_CMD && d[1] === 0x00) {
              const chunk = d[3] ?? 0;
              const len = d[4] ?? 0;
              const off = chunk * LEDS_PER_PACKET * 3;
              if (off + len <= this.perKey.length) this.perKey.set(d.subarray(5, 5 + len), off);
            }
            if (isAulaHe && d[0] === PER_KEY_CMD && d[1] === 0x80) {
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
            if (isAulaHe && d[0] === ACTUATION_CMD) {
              if (d[5] === 0x05) {
                const row = d[6] ?? 0;
                const col = d[7] ?? 0;
                const idx = row * 22 + col;
                const val = idx < LED_COUNT ? this.actuation[idx]! : 40;
                const r = new Uint8Array(REPORT_BYTES);
                r.set([ACTUATION_CMD, 0x00, 0x00, 0x00, 0x0c, 0x05, 0x0c, val & 0xff]);
                r[11] = (val >> 8) & 0xff;
                ctx.emitInput(r);
              } else if (d[8] === 0x08) {
                const row = d[5] ?? 0;
                const col = d[6] ?? 0;
                const idx = row * 22 + col;
                if (idx < LED_COUNT) this.actuation[idx] = d[28] ?? 40;
                const ack = new Uint8Array(REPORT_BYTES);
                ack.set([ACTUATION_CMD, 0x00, 0x00, 0x00, 0x01]);
                ctx.emitInput(ack);
              }
            }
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
}
