import type { DeviceIdentity } from '@openkey/core';
import { MockHidDevice } from '@openkey/hid';
import {
  DRUNKDEER_REPORT_BYTES,
  DRUNKDEER_REQ_PREFIX,
  DRUNKDEER_RES_PREFIX,
  DdCmd,
} from './constants.js';
import drawings from './drawings.json' with { type: 'json' };
import { MATRIX_KEYS, parseDrawing } from './drawings.js';
import { KeyType, LAYERS, LAYER_BYTES, keyTriple, slotAt } from './keys.js';
import type { Triple } from './keys.js';
import { MACRO_BYTES, encodeMacros } from './macros.js';
import { VENDOR, drunkDeerModel } from './models.js';

const PROFILES = 4;
/** Keys keep this many numbers per row in the simulated matrix, so the numbers skip and jump. */
const COLUMNS = 21;

/**
 * A simulated DrunkDeer or NuPhy HE keyboard. Like the real ones it numbers its keys by matrix column
 * and not as they are drawn, keeps its settings in one flat memory for each command, and sends reports
 * nobody asked for in between.
 */
export class DrunkDeerSimulator {
  readonly device: MockHidDevice;
  readonly func = new Uint8Array(64 * PROFILES);
  readonly keyColors = new Uint8Array(512 * PROFILES);
  readonly triggers = new Uint8Array(1024 * PROFILES);
  readonly factory = new Uint8Array(LAYERS * LAYER_BYTES * PROFILES);
  readonly keymap: Uint8Array;
  readonly macros = new Uint8Array(MACRO_BYTES * PROFILES);
  readonly dynamic = new Uint8Array(768 * PROFILES);
  readonly tapHold = new Uint8Array(256 * PROFILES);
  readonly toggle = new Uint8Array(128 * PROFILES);
  /** Every command the host sent. */
  readonly commands: number[] = [];
  /** Settings the keyboard silently does not keep. */
  frozen = new Set<Uint8Array>();
  profile = 0;

  constructor(
    identity: DeviceIdentity = {
      vendorId: VENDOR,
      productId: 0xfb3e,
      productName: 'DrunkDeer A75 Ultra',
    },
    readonly firmware = '121',
    usagePage = 0x0001,
    usage = 0x0000,
  ) {
    const model = drunkDeerModel(identity.vendorId, identity.productId);
    const old = model?.oldUntil !== undefined && Number(firmware) <= model.oldUntil;
    this.fillKeys(model?.drawing ?? 'a75');
    this.keymap = this.factory.slice();
    for (let p = 0; p < PROFILES; p++) {
      const f = this.func.subarray(p * 64);
      f[1] = 1;
      f[4] = 4;
      f[5] = 0x80 | 5;
      f[8] = 6;
      f[9] = model?.brand === 'NuPhy' ? 40 : 4;
      f[10] = 2;
      f[12] = 1;
      f.set([160, 80, 255], 14);
      f.set([1, 4, 2, 1, 0, 0, 120, 255], 24);
      f[44] = 10;
      for (let i = 0; i < MATRIX_KEYS; i++)
        // 2.00 mm, Rapid Trigger off with 0.20 mm on both sides, dead zones of 0.10 mm.
        this.triggers.set([old ? 0 : 0xa0, 0, 199, 0, 19, 20, 19, 20], p * 1024 + i * 8);
      this.macros.set(encodeMacros([], 16), p * MACRO_BYTES);
    }
    this.keyColors.fill(255);

    const report = { reportId: 0, size: DRUNKDEER_REPORT_BYTES };
    this.device = new MockHidDevice(identity, [
      {
        info: {
          collections: [
            {
              usagePage,
              usage,
              inputReports: [report],
              outputReports: [report],
              featureReports: [],
            },
          ],
        },
        behavior: {
          onOutput: (_id, data, ctx) => {
            if (data[0] !== DRUNKDEER_REQ_PREFIX) return;
            const cmd = data[1]!;
            this.commands.push(cmd);
            // A key moved while the command was under way.
            if (this.commands.length % 5 === 0) ctx.emitInput(new Uint8Array(64).fill(0xa0));
            const reply = new Uint8Array(DRUNKDEER_REPORT_BYTES);
            reply[0] = DRUNKDEER_RES_PREFIX;
            reply[1] = cmd;
            const sum = data.subarray(4, 64).reduce((s, v) => s + v, 0) & 0xff;
            const len = data[4]!;
            const addr = data[5]! | (data[6]! << 8);
            if (cmd === DdCmd.GET_INFO) {
              const v = parseInt(this.firmware, 16);
              reply.set([v & 0xff, v >> 8], 8);
            } else if (cmd === DdCmd.GET_BASE) reply[8 + (old ? 8 : 0)] = this.profile;
            else if (sum === data[3]) {
              const [memory, write] = this.memory(cmd);
              if (memory && write && !this.frozen.has(memory))
                memory.set(data.subarray(8, 8 + len), addr);
              if (memory && !write) reply.set(memory.subarray(addr, addr + len), 8);
            } else return;
            ctx.emitInput(reply);
          },
        },
      },
    ]);
  }

  private memory(cmd: number): [memory: Uint8Array | undefined, write: boolean] {
    const all: [get: number, set: number, memory: Uint8Array][] = [
      [DdCmd.GET_FUNC, DdCmd.SET_FUNC, this.func],
      [DdCmd.GET_USER_MATRIX, DdCmd.SET_USER_MATRIX, this.keymap],
      [DdCmd.GET_KEY_COLORS, DdCmd.SET_KEY_COLORS, this.keyColors],
      [DdCmd.GET_MACRO, DdCmd.SET_MACRO, this.macros],
      [DdCmd.GET_TRIGGER, DdCmd.SET_TRIGGER, this.triggers],
      [DdCmd.GET_DYNAMIC, DdCmd.SET_DYNAMIC, this.dynamic],
      [DdCmd.GET_TAP_HOLD, DdCmd.SET_TAP_HOLD, this.tapHold],
      [DdCmd.GET_TOGGLE, DdCmd.SET_TOGGLE, this.toggle],
    ];
    if (cmd === DdCmd.GET_DEFAULT_MATRIX) return [this.factory, false];
    const hit = all.find(([get, set]) => cmd === get || cmd === set);
    return hit ? [hit[2], cmd === hit[1]] : [undefined, false];
  }

  private fillKeys(drawing: string): void {
    const keys = parseDrawing(drawings, drawing);
    const rows = [...new Set(keys.map((k) => Math.round(k.y)))].sort((a, b) => a - b);
    const used = new Set<number>();
    for (const k of keys) {
      const gKey = k.code >>> 16 === 0xe0;
      let slot = gKey
        ? MATRIX_KEYS + ((k.code >> 8) & 0xff)
        : (rows.indexOf(Math.round(k.y)) * COLUMNS + Math.round(k.x)) % MATRIX_KEYS;
      while (used.has(slot)) slot = (slot + 1) % MATRIX_KEYS;
      used.add(slot);
      const t: Triple =
        k.code > 0xffff ? [k.code >>> 16, (k.code >> 8) & 0xff, k.code & 0xff] : keyTriple(k.code);
      const fn: Triple =
        t[0] === KeyType.FUNCTION
          ? t
          : k.code === 0x52
            ? [KeyType.FUNCTION, 0x32, 1]
            : k.code === 0x51
              ? [KeyType.FUNCTION, 0x33, 1]
              : [0, 0, 0];
      for (let p = 0; p < PROFILES; p++) {
        const at = p * LAYERS * LAYER_BYTES;
        this.factory.set(t, at + slotAt(slot, 0));
        for (let layer = 1; layer < LAYERS; layer++) this.factory.set(fn, at + slotAt(slot, layer));
      }
    }
  }
}
