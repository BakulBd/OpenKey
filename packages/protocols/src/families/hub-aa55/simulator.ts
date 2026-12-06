import type { DeviceIdentity } from '@openkey/core';
import { MockHidDevice } from '@openkey/hid';
import { Cmd, HEADER, TABLE_BYTES } from './codec.js';
import { MAGNETIC_RT_SLOTS } from '../sonix-aa55/constants.js';
import { encodeMagneticAxisRt } from '../sonix-aa55/codecs.js';

/**
 * An AULA F87S 8K (or another listed board) as the public notes describe it: device info, the
 * 16-byte lighting block and the 128-slot colour table, each read and written in packets that are
 * acknowledged one by one. `lighting: false` models a board that ignores the lighting read.
 */
export class HubSimulator {
  readonly device: MockHidDevice;
  readonly writes: { cmd: number; data: Uint8Array }[] = [];
  effect = Uint8Array.from([15, 255, 255, 255, 255, 0, 0, 0, 1, 5, 3, 0, 0, 0, 0xaa, 0x55]);
  readonly table = new Uint8Array(TABLE_BYTES);
  /** Knob ring and side bars: mode byte 1, colour, then settings the keyboard keeps. */
  readonly zones = new Map<number, Uint8Array>([
    [
      Cmd.GET_RING_ZONE,
      Uint8Array.from({ length: 24 }, (_, i) => (i === 0 ? 1 : i < 4 ? 0x40 : i)),
    ],
    [
      Cmd.GET_SIDE_ZONE,
      Uint8Array.from({ length: 24 }, (_, i) => (i === 0 ? 2 : i < 4 ? 0x80 : i)),
    ],
  ]);
  /** Key tables (128 × 4 bytes): normal layer and Fn layer. */
  readonly keyTables = new Map<number, Uint8Array>([
    [Cmd.GET_KEY, new Uint8Array(512)],
    [Cmd.GET_FN_KEY, new Uint8Array(512)],
  ]);
  /** False models a keyboard that ignores key-table writes. */
  keepsKeys = true;
  /** Whether the keyboard has the zone commands (the F87S does). */
  hasZones = true;
  body: [number, number];
  private pending = new Map<number, Uint8Array>();
  /** Macro storage (index, then blocks), written packet by packet at its address. */
  readonly macros: Uint8Array;
  /** Optional Hall-effect actuation & Rapid Trigger table (1024 B) for magnetic boards (AK680 V2/MAX). */
  readonly magneticRt: Uint8Array | null;
  readonly rtPrecision: number;

  constructor(
    identity: DeviceIdentity = { vendorId: 0x38a6, productId: 0x2908, productName: 'AULA F87S 8K' },
    opts: {
      reportSize?: number;
      lighting?: boolean;
      body?: [number, number];
      /** Usage page of the command channel (default FF68; FF60 on the receiver). */
      page?: number;
      /** Bytes of macro storage the device info reports (default 3072; 0 for none). */
      macroSpace?: number;
      /** Emulates a magnetic Hall-effect board answering 0x17 / 0x27. */
      hallEffect?: boolean;
      rtPrecision?: number;
    } = {},
  ) {
    const size = opts.reportSize ?? 64;
    const lighting = opts.lighting ?? true;
    this.body = opts.body ?? [0x38a6, 0x2908];
    this.macros = new Uint8Array(opts.macroSpace ?? 3072);
    this.rtPrecision = opts.rtPrecision ?? (opts.hallEffect ? 1 : 0);
    this.magneticRt = opts.hallEffect
      ? encodeMagneticAxisRt(
          Array.from({ length: MAGNETIC_RT_SLOTS }, () => ({
            axisType: 1,
            isWholeFast: false,
            isRampageMode: false,
            triggerKeyStroke: 1.8,
            pressRT: 0.2,
            releaseRT: 0.2,
          })),
          this.rtPrecision,
        )
      : null;
    for (let s = 0; s < 128; s++) this.table.set([s, 0x10, 0x20, s === 127 ? 0x7f : 0x30], s * 4);
    const page = opts.page ?? (identity.productId === 0xfef9 ? 0xff60 : 0xff68);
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
                usagePage: page,
                usage: 0x61,
                inputReports: [{ reportId: 0, size }],
                outputReports: [{ reportId: 0, size }],
                featureReports: [],
              },
            ],
          },
          behavior: {
            onOutput: (_id, d, ctx) => {
              if (d[0] !== 0xaa) return;
              const cmd = d[1]!;
              const len = d[2]!;
              const addr = d[3]! | (d[4]! << 8);
              const last = d[6] === 1;
              const reply = new Uint8Array(size);
              reply.set([0x55, cmd, len, d[3]!, d[4]!]);
              const source = this.readSource(cmd, lighting);
              if (source) reply.set(source.subarray(addr, addr + len), HEADER);
              else if (cmd === Cmd.SET_MACRO && this.macros.length) {
                this.macros.set(d.subarray(HEADER, HEADER + len), addr);
                this.writes.push({ cmd, data: d.slice(HEADER, HEADER + len) });
              } else if (cmd === Cmd.SET_MAGNETIC_AXIS_RT && this.magneticRt) {
                const buf = this.pending.get(cmd) ?? new Uint8Array(this.magneticRt.length);
                buf.set(d.subarray(HEADER, HEADER + len), addr);
                this.pending.set(cmd, buf);
                if (last) {
                  this.pending.delete(cmd);
                  this.writes.push({ cmd, data: buf });
                  this.magneticRt.set(buf);
                }
              } else if (cmd === Cmd.SET_KEY || cmd === Cmd.SET_FN_KEY) {
                const target = this.keyTables.get(cmd - 0x10)!;
                const buf = this.pending.get(cmd) ?? new Uint8Array(target.length);
                buf.set(d.subarray(HEADER, HEADER + len), addr);
                this.pending.set(cmd, buf);
                if (last) {
                  this.pending.delete(cmd);
                  this.writes.push({ cmd, data: buf });
                  if (this.keepsKeys) target.set(buf);
                }
              } else if (
                cmd === Cmd.SET_LED_EFFECT ||
                cmd === Cmd.SET_CUSTOM_LED ||
                (this.hasZones && (cmd === Cmd.SET_RING_ZONE || cmd === Cmd.SET_SIDE_ZONE))
              ) {
                const target =
                  cmd === Cmd.SET_LED_EFFECT
                    ? this.effect
                    : cmd === Cmd.SET_CUSTOM_LED
                      ? this.table
                      : this.zones.get(cmd - 0x10)!;
                const buf = this.pending.get(cmd) ?? new Uint8Array(target.length);
                buf.set(d.subarray(HEADER, HEADER + len), addr);
                this.pending.set(cmd, buf);
                if (last) {
                  this.pending.delete(cmd);
                  this.writes.push({ cmd, data: buf });
                  target.set(buf);
                }
              } else return;
              ctx.emitInput(reply);
            },
          },
        },
      ],
      identity.productId === 0xfef9 ? '2.4ghz' : 'usb',
    );
  }

  private readSource(cmd: number, lighting: boolean): Uint8Array | null {
    if (cmd === Cmd.DEVICE_INFO) {
      const d = new Uint8Array(56);
      d.set([this.body[0] & 0xff, this.body[0] >> 8, this.body[1] & 0xff, this.body[1] >> 8], 4);
      d.set([0x23, 0x01], 8);
      d[17] = 100;
      d.set([this.macros.length & 0xff, this.macros.length >> 8], 2);
      d[29] = this.rtPrecision;
      d[31] = 1;
      return d;
    }
    if (cmd === Cmd.GET_MAGNETIC_AXIS_RT && this.magneticRt) return this.magneticRt;
    if (cmd === Cmd.GET_KEY || cmd === Cmd.GET_FN_KEY) return this.keyTables.get(cmd)!;
    if (cmd === Cmd.GET_MACRO && this.macros.length) return this.macros;
    if (!lighting) return null;
    if (cmd === Cmd.GET_LED_EFFECT) return this.effect;
    if (cmd === Cmd.GET_CUSTOM_LED) return this.table;
    if (this.hasZones) return this.zones.get(cmd) ?? null;
    return null;
  }
}
