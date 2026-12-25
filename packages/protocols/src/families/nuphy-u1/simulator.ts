import type { DeviceIdentity } from '@openkey/core';
import { MockHidDevice } from '@openkey/hid';
import boards from './boards.json' with { type: 'json' };
import { Cmd, DATA_AT, MACRO_BYTES, REPORT_BYTES } from './constants.js';
import { encodeMacros } from './macros.js';
import { VENDOR, nuPhyU1Model, parseBoard } from './models.js';

const ROWS = 6;
const COLS = 21;
const LAYERS = 4;
const KEYS = ROWS * COLS + 2;

/**
 * A simulated NuPhy keyboard. Like the real ones it numbers its keys by matrix column and not as they
 * are drawn, understands nothing before the computer sent a scramble key, and reports changes nobody
 * asked for in between.
 */
export class NuPhyU1Simulator {
  readonly device: MockHidDevice;
  readonly factory = new Uint8Array(KEYS * 2 * LAYERS * 2);
  readonly keymap: Uint8Array;
  readonly pairs = new Uint8Array(256);
  readonly tapHold = new Uint8Array(512);
  readonly toggle = new Uint8Array(256);
  readonly macros = new Uint8Array(MACRO_BYTES * 2);
  readonly colors = new Uint8Array(512).fill(255);
  readonly light = [0, 1].map(() =>
    // Rainbow wave, half as bright, speed 2; the side light follows with its own rainbow.
    Uint8Array.of(6, 50, 2, 0, 1, 0, 255, 80, 0, 0, 60, 1, 1, 0, 0, 120, 255, 3, 255, 0, 0, 1),
  );
  readonly func = [0, 1].map(() => Uint8Array.of(2, 0, 0, 0));
  readonly sleep = Uint8Array.of(1, 10, 30, 0);
  /** Every command the host sent. */
  readonly commands: number[] = [];
  /** Settings the keyboard silently does not keep. */
  frozen = new Set<Uint8Array>();
  mode = 1;
  key = 0;

  constructor(
    identity: DeviceIdentity = {
      vendorId: VENDOR,
      productId: 0x1028,
      productName: 'Air75 V3',
    },
    readonly firmware = '1.0.18.6',
  ) {
    this.fillKeys(nuPhyU1Model(identity.vendorId, identity.productId)?.board ?? 'Air75V3');
    this.keymap = this.factory.slice();
    for (const mode of [0, 1]) this.macros.set(encodeMacros([]), mode * MACRO_BYTES);

    const report = { reportId: 0, size: REPORT_BYTES };
    this.device = new MockHidDevice(identity, [
      {
        info: {
          collections: [
            {
              usagePage: 1,
              usage: 0,
              inputReports: [report],
              outputReports: [report],
              featureReports: [],
            },
          ],
        },
        behavior: {
          onOutput: (_id, frame, ctx) => {
            const cmd = frame[1]!;
            if (frame[0] !== 0x55) return;
            if ((frame.subarray(4, 64).reduce((sum, v) => sum + v, 0) & 0xff) !== frame[3]) return;
            this.commands.push(cmd);
            // The light changed while the command was under way.
            if (this.commands.length % 5 === 0) ctx.emitInput(new Uint8Array(64).fill(0xd7));
            const reply = new Uint8Array(REPORT_BYTES);
            reply.set([0xaa, cmd]);
            if (cmd === Cmd.SECRET_KEY) this.key = frame[28] || 0xaa;
            else {
              const [len, lo, hi, mode] = frame
                .subarray(4, 8)
                .map((v) => v ^ this.key) as unknown as [number, number, number, number];
              const at = lo | (hi << 8);
              if (len > REPORT_BYTES - DATA_AT) return;
              const data = frame.subarray(DATA_AT, DATA_AT + len).map((v) => v ^ this.key);
              const answer = this.answer(cmd, at, len, mode & 1, data);
              if (!answer) return;
              reply.set(
                answer.map((v) => v ^ this.key),
                DATA_AT,
              );
            }
            ctx.emitInput(reply);
          },
        },
      },
    ]);
  }

  private answer(
    cmd: number,
    at: number,
    len: number,
    mode: number,
    data: Uint8Array,
  ): Uint8Array | null {
    if (cmd === Cmd.GET_BASE)
      return Uint8Array.of(this.mode, LAYERS * 2, LAYERS, ROWS, COLS, 0x82, 0, 0);
    if (cmd === Cmd.GET_FIRMWARE) {
      const [a = 0, b = 0, c = 0, d] = this.firmware.split('.').map(Number);
      return Uint8Array.of(
        c,
        b,
        a,
        d === undefined ? 0 : 0xaa,
        (d ?? 0) & 0xff,
        (d ?? 0) >> 8,
        0,
        0,
      );
    }
    if (cmd === Cmd.SET_KEY_COLORS) {
      for (let i = 0; i + 4 <= len; i += 4)
        if (!this.frozen.has(this.colors))
          this.colors.set(data.subarray(i + 1, i + 4), data[i]! * 3);
      return new Uint8Array(0);
    }
    const all: [get: number, set: number, memory: Uint8Array][] = [
      [Cmd.GET_DEFAULT_KEYS, -1, this.factory],
      [Cmd.GET_KEYS, Cmd.SET_KEYS, this.keymap],
      [Cmd.GET_PAIRS, Cmd.SET_PAIRS, this.pairs],
      [Cmd.GET_TAP, Cmd.SET_TAP, this.tapHold],
      [Cmd.GET_TOGGLE, Cmd.SET_TOGGLE, this.toggle],
      [Cmd.GET_MACRO, Cmd.SET_MACRO, this.macros],
      [Cmd.GET_KEY_COLORS, -1, this.colors],
      [Cmd.GET_LIGHT, Cmd.SET_LIGHT, this.light[mode]!],
      [Cmd.GET_FUNC, Cmd.SET_FUNC, this.func[mode]!],
      [Cmd.GET_SLEEP, Cmd.SET_SLEEP, this.sleep],
    ];
    const hit = all.find(([get, set]) => get === cmd || set === cmd);
    if (!hit) return null;
    const [get, , memory] = hit;
    if (cmd === get) return memory.slice(at, at + len);
    if (!this.frozen.has(memory)) memory.set(data, at);
    return new Uint8Array(0);
  }

  private fillKeys(board: string): void {
    const used = new Set<number>();
    const drawing = parseBoard(boards as Record<string, string>, board);
    const rows = [...new Set(drawing.map((k) => Math.round(k.y)))].sort((a, b) => a - b);
    for (const { code, x, y } of drawing) {
      // Turning the knob comes after the matrix.
      const turn = code === 0xaa ? KEYS - 2 : code === 0xa9 ? KEYS - 1 : -1;
      let slot =
        turn >= 0 ? turn : (rows.indexOf(Math.round(y)) * COLS + Math.round(x)) % (KEYS - 2);
      while (used.has(slot)) slot = (slot + 1) % (KEYS - 2);
      used.add(slot);
      const fn = { 0x3a: 0xbe, 0x3b: 0xbd, 0x52: 0x7827, 0x51: 0x7828 }[code] ?? 1;
      for (let layer = 0; layer < LAYERS * 2; layer++) {
        const value = layer % LAYERS === 0 || code === 0x5221 ? code : fn;
        this.factory.set([value >> 8, value & 0xff], (layer * KEYS + slot) * 2);
      }
    }
  }
}
