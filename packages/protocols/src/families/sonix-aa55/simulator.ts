import { MockHidDevice } from '@openkey/hid';
import type { DeviceIdentity } from '@openkey/core';
import {
  Cmd,
  CUSTOM_LED_BYTES,
  DEVICE_INFO_BYTES,
  DKS_BYTES,
  GAME_MODE_BYTES,
  HEADER_BYTES,
  IN_MAGIC,
  KEY_TABLE_BYTES,
  LED_EFFECT_BYTES,
  LIGHT_BOX_BYTES,
  MAGNETIC_RT_BYTES,
  MAGNETIC_RT_SLOTS,
  OUT_MAGIC,
} from './constants.js';
import { encodeMagneticAxisRt } from './codecs.js';

export interface SonixAa55SimOptions {
  hallEffect?: boolean;
  rtPrecision?: number;
  /** Maker and product number of the keyboard (a receiver answers with its keyboard's). */
  relays?: [number, number];
  /** Report size of the command pipe: 64, or 32 on receivers and older keyboards. */
  reportSize?: 32 | 64;
  /** Usage page of the command pipe (usage 0x61). */
  page?: number;
  /** 1 = newer firmware with two-part function codes. */
  frameVersion?: number;
  /** 1 = waiting for a firmware update. */
  firmwareStatus?: number;
  /** Factory table of the Fn layer: [slot, entry]. */
  factoryFn?: [number, [number, number, number, number]][];
  /** Macro space the keyboard reports, and whether it marks it as real. */
  macroSpace?: number;
  macroSpaceValid?: boolean;
  /** Settings bytes to start with, by offset. */
  settings?: Record<number, number>;
  /** The keyboard answers a lighting read with white and multicolour after any change. */
  masksColor?: boolean;
  /** The keyboard answers every packet with address 0. */
  noAddress?: boolean;
  battery?: number;
  sensor?: number;
  /** Screen: 255 = none fitted, 1 = mounted on its side. */
  tftDirection?: number;
  tftColorByteOrder?: number;
}

/**
 * Behavioural model of the AJAZZ web-driver firmware for tests: a command pipe (FF68 or FF60, 32 or
 * 64 bytes) and an FF67 4104-byte TFT pipe. Memory regions are addressed like the firmware does
 * (addr = byte offset).
 */
export class SonixAa55Simulator {
  readonly memory = new Map<number, Uint8Array>();
  readonly device: MockHidDevice;
  readonly writes: { cmd: number; addr: number; data: Uint8Array }[] = [];
  tftChunks: Uint8Array[] = [];
  /** False models a keyboard that acknowledges writes and forgets them. */
  keeps = true;

  constructor(
    identity: DeviceIdentity = { vendorId: 0x0c45, productId: 0x8009, productName: 'AK820' },
    firmware = { major: 1, minor: 7 },
    opts: SonixAa55SimOptions = {},
  ) {
    const size = opts.reportSize ?? 64;
    const info = new Uint8Array(DEVICE_INFO_BYTES);
    const word = (at: number, v: number) => info.set([v & 0xff, v >> 8], at);
    info[1] = opts.macroSpaceValid ? 1 : 0;
    word(2, opts.macroSpace ?? 3072);
    word(4, identity.vendorId);
    word(6, identity.productId);
    info[8] = ((Math.floor(firmware.minor / 10) & 15) << 4) | (firmware.minor % 10);
    info[9] = firmware.major;
    word(10, opts.sensor ?? 0);
    if (opts.relays) {
      word(12, opts.relays[0]);
      word(14, opts.relays[1]);
      info[16] = 2;
    }
    info[17] = opts.battery ?? 87;
    info[22] = 255; // tft max frames
    info[28] = opts.tftDirection ?? 0;
    info[29] = opts.rtPrecision ?? (opts.hallEffect ? 1 : 0);
    info[30] = opts.frameVersion ?? 0;
    info[32] = opts.firmwareStatus ?? 0;
    info[35] = opts.tftColorByteOrder ?? 0;
    this.memory.set(Cmd.GET_DEVICE_INFO, info);
    const gm = new Uint8Array(GAME_MODE_BYTES);
    gm[4] = 1; // key response
    gm[5] = 3; // 1000 Hz default reportRate
    for (const [at, v] of Object.entries(opts.settings ?? {})) gm[Number(at)] = v;
    this.memory.set(Cmd.GET_GAME_MODE, gm);
    this.memory.set(Cmd.GET_KEY, new Uint8Array(KEY_TABLE_BYTES));
    const factoryFn = new Uint8Array(KEY_TABLE_BYTES);
    for (const [slot, entry] of opts.factoryFn ?? []) factoryFn.set(entry, slot * 4);
    this.memory.set(Cmd.GET_DEFAULT_FN_KEY_MATRIX, factoryFn);
    this.memory.set(Cmd.GET_FN_KEY, factoryFn.slice());
    const light = new Uint8Array(LED_EFFECT_BYTES);
    light.set([1, 255, 0, 0]);
    light.set([0, 3, 3, 0, 0, 0, 0xaa, 0x55], 8);
    this.memory.set(Cmd.GET_LED_EFFECT, light);
    this.memory.set(Cmd.GET_CUSTOM_LED_DATA, new Uint8Array(CUSTOM_LED_BYTES));
    this.memory.set(
      Cmd.GET_LIGHT_BOX,
      Uint8Array.from({ length: LIGHT_BOX_BYTES }, (_, i) => (i === 0 || i === 8 ? 1 : i)),
    );
    this.memory.set(Cmd.GET_MACRO, new Uint8Array(4096));
    this.memory.set(
      Cmd.GET_MAGNETIC_AXIS_RT,
      opts.hallEffect
        ? encodeMagneticAxisRt(
            Array.from({ length: MAGNETIC_RT_SLOTS }, () => ({
              axisType: 1,
              isWholeFast: false,
              isRampageMode: false,
              triggerKeyStroke: 1.8,
              pressRT: 0,
              releaseRT: 0,
            })),
            opts.rtPrecision ?? 1,
          )
        : new Uint8Array(MAGNETIC_RT_BYTES),
    );
    if (opts.hallEffect) this.memory.set(Cmd.GET_MAGNETIC_AXIS_DKS, new Uint8Array(DKS_BYTES));
    const SET_TO_GET: Record<number, number> = {
      [Cmd.SET_GAME_MODE]: Cmd.GET_GAME_MODE,
      [Cmd.SET_KEY]: Cmd.GET_KEY,
      [Cmd.SET_FN_KEY]: Cmd.GET_FN_KEY,
      [Cmd.SET_LED_EFFECT]: Cmd.GET_LED_EFFECT,
      [Cmd.SET_CUSTOM_LED_DATA]: Cmd.GET_CUSTOM_LED_DATA,
      [Cmd.SET_MACRO]: Cmd.GET_MACRO,
      [Cmd.SET_MAGNETIC_AXIS_RT]: Cmd.GET_MAGNETIC_AXIS_RT,
      [Cmd.SET_LIGHT_BOX]: Cmd.GET_LIGHT_BOX,
    };
    if (opts.hallEffect) SET_TO_GET[Cmd.SET_MAGNETIC_AXIS_DKS] = Cmd.GET_MAGNETIC_AXIS_DKS;
    const respond = (frame: Uint8Array, data?: Uint8Array, cmd = frame[1]!) => {
      const r = new Uint8Array(size);
      r.set([IN_MAGIC, cmd, frame[2]!, ...(opts.noAddress ? [0, 0] : [frame[3]!, frame[4]!])]);
      if (data) r.set(data.subarray(0, size - HEADER_BYTES), HEADER_BYTES);
      return r;
    };
    this.device = new MockHidDevice(identity, [
      {
        info: {
          collections: [
            {
              usagePage: opts.page ?? 0xff68,
              usage: 0x61,
              inputReports: [{ reportId: 0, size }],
              outputReports: [{ reportId: 0, size }],
              featureReports: [],
            },
          ],
        },
        behavior: {
          onOutput: (_id, f, ctx) => {
            if (f[0] !== OUT_MAGIC) return;
            const cmd = f[1]!;
            const len = f[2]!;
            const addr = f[3]! | (f[4]! << 8);
            if (SET_TO_GET[cmd] !== undefined) {
              const data = f.slice(HEADER_BYTES, HEADER_BYTES + len);
              this.writes.push({ cmd, addr, data });
              if (this.keeps) this.memory.get(SET_TO_GET[cmd])!.set(data, addr);
              if (this.keeps && opts.masksColor && cmd === Cmd.SET_LED_EFFECT) {
                const m = this.memory.get(Cmd.GET_LED_EFFECT)!;
                m.set([255, 255, 255, 0], 1);
                m[8] = 1;
              }
              ctx.emitInput(respond(f));
              return;
            }
            const mem = this.memory.get(cmd);
            if (mem) ctx.emitInput(respond(f, mem.subarray(addr, addr + len)));
            else if (cmd === Cmd.SET_TEMPORARY_COMMAND_DATA) ctx.emitInput(respond(f));
          },
        },
      },
      {
        info: {
          collections: [
            {
              usagePage: 0xff67,
              usage: 0x01,
              inputReports: [{ reportId: 0, size: 64 }],
              outputReports: [{ reportId: 0, size: 4104 }],
              featureReports: [],
            },
          ],
        },
        behavior: {
          onOutput: (_id, f, ctx) => {
            this.tftChunks.push(f.slice());
            ctx.emitInput(respond(f, undefined, Cmd.SET_LED_USER_ANIMATION));
          },
        },
      },
    ]);
  }
}
